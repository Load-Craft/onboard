// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
// K9 "Next step" from the data of the status: the way to build the flows (four rows with their short
// description), then the journeys to build (a list to mark, paged); the facts the card needs, the keys,
// the buttons, what is never on it. Pure makers; the life in the mod is tests/nextLife.test.ts.
import { describe, expect, it } from 'vitest';

import { cardEn, cardPl } from '../../mcp/src/render/i18n/card.js';
import { contextOf } from '../src/card/context.js';
import {
  marksOf,
  seeded,
  toggleExpanded,
  toggleMark,
  upsert,
  type Deck,
} from '../src/card/deck.js';
import { layoutLines } from '../src/card/layout.js';
import { NOT_CONSENT, reviveCard, safe } from '../src/card/safe.js';
import {
  JOURNEY_CHOICE,
  SEND_JOURNEYS,
  SEND_METHOD,
  journeysCard,
  journeysToBuild,
  methodCard,
  methodOff,
  nextCards,
} from '../src/card/specs.js';
import { allButtons, CHOICE_MARK, CHOICE_MARK_ALL, type CardSpec } from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';
import { FLOW_METHODS, pathFacts } from '../src/pane/tabs.js';
import { MAX_SUGGESTIONS } from '../../mcp/src/tools/flows/limits.js';

const NOW = 1_700_000_000_000;
const CANARY = 'CANARY-SECRET-7f3a';

const journey = (name: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name,
  pattern: 'semantic',
  steps: ['open', 'add', 'pay'],
  ...over,
});
const NAMES = [
  'Checkout as a guest',
  'Browse catalog',
  'Login and view orders',
  'Cart CRUD',
  'Login rejected',
  'Search',
  'Profile',
  'Orders',
  'Returns',
];
const JOURNEYS = NAMES.map((name, at) =>
  journey(
    name,
    at === 3
      ? { pattern: 'crud', steps: ['a', 'b', 'c', 'd'] }
      : at === 4
        ? { pattern: 'auth_rejection', steps: ['a', 'b'] }
        : {},
  ),
);

const status = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  environments: [{ name: 'qa', isDefault: true, protected: false, active: true, caps: {} }],
  path: { docs: true, recording: false, frontend: true, journeys: [] },
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
  ...over,
});
const withJourneys = (journeys: readonly unknown[], over: Record<string, unknown> = {}) =>
  status({
    path: { docs: true, recording: false, frontend: true, journeys },
    next: { step: 'flows_generate_from_suggestions', hint: 'no_flows' },
    ...over,
  });

const drawn = (
  spec: CardSpec | undefined,
  options: {
    width?: number;
    locale?: 'en' | 'pl';
    deck?: Deck;
    open?: boolean;
    surface?: string;
  } = {},
): string => {
  if (spec === undefined) return '';
  const width = options.width ?? 77;
  let deck = options.deck ?? seeded([spec]);
  if (options.open === true) deck = toggleExpanded(deck, spec.key);
  const base = {
    locale: options.locale ?? 'en',
    width,
    surface: options.surface ?? 'terminal',
    place: 'band',
    now: NOW,
  } as const;
  return layoutLines(componentTree(spec, contextOf(deck, spec, base)), width).join('\n');
};

describe('K9: the way to build the flows', () => {
  it('shows when the next step is the first proposal of journeys and nothing is proposed', () => {
    const card = methodCard(status(), 'en');
    expect(card?.key).toBe('next:method:5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61');
    expect(card?.role).toBe('info');
    expect(card?.priority).toBe(6);
    expect(card?.pinned).toBeUndefined();
    expect(card?.expiresAt).toBeUndefined();
    expect(card?.title).toBe('Next step: build the flows');
  });

  it('is four rows, in the order of the skill, each a call of one function with the way as its parameter', () => {
    const card = methodCard(status(), 'en') as CardSpec;
    const list = card.body.find((block) => block.kind === 'choice');
    expect(list?.kind === 'choice' && list.id).toBeUndefined();
    const rows = list?.kind === 'choice' ? list.items : [];
    expect(rows.map((row) => row.button.action)).toEqual(
      FLOW_METHODS.map((method) => ({ kind: 'custom', name: SEND_METHOD, params: { method } })),
    );
    expect(rows.map((row) => row.button.id)).toEqual(['m-docs', 'm-describe', 'm-har', 'm-manual']);
    expect(rows.every((row) => row.button.disabled === undefined)).toBe(true);
    expect(rows.every((row) => row.narrowCells?.length === 0)).toBe(true);
    expect(card.buttons.map((button) => button.id)).toEqual(['later']);
    expect(card.buttons[0]?.action).toEqual({ kind: 'snooze', minutes: 120 });
  });

  it('draws the question, four rows with a short description, and Later (wide); at 40 columns only the labels', () => {
    const card = methodCard(status(), 'en');
    const wide = drawn(card);
    expect(wide).toContain('How to build the flows?');
    for (const text of [
      'From the API documentation',
      'From a description (browser)',
      'From a HAR recording',
      'By hand, from endpoints',
      'you record a session',
      'Later',
    ]) {
      expect(wide, text).toContain(text);
    }
    const narrow = drawn(card, { width: 40, open: true });
    expect(narrow).toContain('From a HAR recording');
    expect(narrow).not.toContain('you record a session');
    expect(narrow.split('\n').every((line) => [...line].length <= 40)).toBe(true);
    expect(drawn(methodCard(status(), 'pl'), { locale: 'pl' })).toContain('Z nagrania HAR');
  });

  it('a way the project cannot use yet is off, with the reason under the list', () => {
    const none = status({ path: { docs: false, recording: false, frontend: false, journeys: [] } });
    const card = methodCard(none, 'en') as CardSpec;
    const off = allButtons(card)
      .filter((button) => button.disabled !== undefined)
      .map((button) => button.id);
    expect(off).toEqual(['m-docs', 'm-describe', 'm-manual']);
    expect(drawn(card)).toContain('From the API documentation: no API documentation yet');
    const frontend = status({
      path: { docs: true, recording: false, frontend: false, journeys: [] },
    });
    const only = methodCard(frontend, 'en') as CardSpec;
    expect(
      allButtons(only)
        .filter((b) => b.disabled !== undefined)
        .map((b) => b.id),
    ).toEqual(['m-describe']);
    expect(drawn(only)).toContain('From a description (browser): no frontend address');
    expect(
      methodOff(
        'har',
        pathFacts(none) ?? { docs: false, recording: false, frontend: false, journeys: [] },
      ),
    ).toBeUndefined();
  });

  it('is not there when the way was picked, the next step is another, an older server tells no path, a proposal waits, or the project has no usable id', () => {
    expect(methodCard(status(), 'en', true)).toBeUndefined();
    expect(
      methodCard(status({ next: { step: 'run_start', hint: 'no_runs' } }), 'en'),
    ).toBeUndefined();
    expect(methodCard(status({ next: undefined }), 'en')).toBeUndefined();
    expect(methodCard(status({ path: undefined }), 'en')).toBeUndefined();
    expect(methodCard(withJourneys([journey('A')]), 'en')).toBeUndefined();
    expect(methodCard(withJourneys([journey('A', { built: true })]), 'en')).toBeDefined();
    expect(methodCard(status({ project: undefined }), 'en')).toBeUndefined();
    expect(methodCard(status({ project: { id: 'a b/../c' } }), 'en')).toBeUndefined();
    for (const bad of [undefined, null, 5, 'x', []]) expect(methodCard(bad, 'en')).toBeUndefined();
  });

  it('carries no text of the project and no question: its words are the card texts', () => {
    const card = methodCard(
      status({ environments: [{ name: CANARY, active: true }] }),
      'en',
    ) as CardSpec;
    expect(JSON.stringify(card)).not.toContain(CANARY);
    expect(JSON.stringify(card)).not.toContain(NOT_CONSENT);
    expect(allButtons(card).some((button) => button.action.kind === 'ask')).toBe(false);
  });
});

describe('K9: the journeys to build', () => {
  const card = journeysCard(withJourneys(JOURNEYS), 'en') as CardSpec;
  const list = card.body[0];

  it('is one card with a marked list of the journeys that are not built', () => {
    expect(card.key).toMatch(/^next:journeys:[0-9a-f]{8}$/u);
    expect(card.title).toBe('Next step: pick the journeys');
    expect(card.priority).toBe(6);
    expect(list?.kind === 'choice' && list.id).toBe(JOURNEY_CHOICE);
    expect(list?.kind === 'choice' && list.max).toBe(MAX_SUGGESTIONS);
    expect(list?.kind === 'choice' && list.window).toBe(5);
    expect(list?.kind === 'choice' && list.items.map((item) => item.key)).toEqual(NAMES);
    const built = journeysCard(withJourneys([...JOURNEYS, journey('Done', { built: true })]), 'en');
    const rows = built?.body[0];
    expect(rows?.kind === 'choice' && rows.items.map((item) => item.key)).toEqual(NAMES);
  });

  it('a row is a press that marks (the component carries it out), with the type and the steps beside it', () => {
    const rows = list?.kind === 'choice' ? list.items : [];
    expect(rows[0]?.button.action).toEqual({
      kind: 'custom',
      name: CHOICE_MARK,
      params: { choice: JOURNEY_CHOICE },
    });
    expect(rows[0]?.cells).toEqual(['journey', '3 steps']);
    expect(rows[3]?.cells).toEqual(['CRUD', '4 steps']);
    expect(rows[4]?.cells).toEqual(['rejected login', '2 steps']);
    expect(rows[0]?.button.label).toBe('Checkout as a guest');
    const plain = journeysCard(withJourneys([journey('No steps', { steps: [] })]), 'en');
    const only = plain?.body[0];
    expect(only?.kind === 'choice' && only.items[0]?.cells).toEqual(['journey']);
    const polish = journeysCard(
      withJourneys([
        journey('A', { steps: ['x', 'y'] }),
        journey('B', { steps: ['x', 'y', 'z', 'w', 'v'] }),
      ]),
      'pl',
    );
    const pl = polish?.body[0];
    expect(pl?.kind === 'choice' && pl.items.map((item) => item.cells?.[1])).toEqual([
      '2 kroki',
      '5 kroków',
    ]);
  });

  it('has Build (off with the reason while nothing is marked), Mark shown, Full list (leaves the card) and Later', () => {
    expect(card.buttons.map((button) => button.id)).toEqual(['build', 'shown', 'full', 'later']);
    const [build, shown, full, later] = card.buttons;
    expect(build?.tone).toBe('primary');
    expect(build?.requires).toEqual({ choice: JOURNEY_CHOICE, need: 'Mark at least one.' });
    expect(build?.label).toBe('Build {count}');
    expect(build?.action).toEqual({ kind: 'custom', name: SEND_JOURNEYS, params: {} });
    expect(shown?.action).toEqual({
      kind: 'custom',
      name: CHOICE_MARK_ALL,
      params: { choice: JOURNEY_CHOICE },
    });
    expect(full?.action).toEqual({ kind: 'pane', tab: 'path', keepOpen: true });
    expect(later?.action).toEqual({ kind: 'snooze', minutes: 120 });
  });

  it('the key is the print of ALL the proposed names: building some does not make a new card, a new proposal does', () => {
    const key = card.key;
    const sometimesBuilt = JOURNEYS.map((item, at) => (at < 2 ? { ...item, built: true } : item));
    expect(journeysCard(withJourneys(sometimesBuilt), 'en')?.key).toBe(key);
    expect(journeysCard(withJourneys([...JOURNEYS].reverse()), 'en')?.key).toBe(key);
    expect(journeysCard(withJourneys([...JOURNEYS, journey('New one')]), 'en')?.key).not.toBe(key);
    expect(journeysCard(withJourneys(JOURNEYS), 'pl')?.key).toBe(key);
  });

  it('is not there without a proposal that is not built, or with an older server (no path)', () => {
    expect(journeysCard(status(), 'en')).toBeUndefined();
    expect(journeysCard(withJourneys([journey('A', { built: true })]), 'en')).toBeUndefined();
    expect(journeysCard(status({ path: undefined }), 'en')).toBeUndefined();
    expect(journeysCard(undefined, 'en')).toBeUndefined();
  });

  it('keeps only a name the sieve leaves as it is (the name goes to the agent word for word)', () => {
    const secret =
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop';
    expect(safe(secret, 200)).not.toBe(secret);
    const made = journeysCard(withJourneys([journey(secret), journey('Fine')]), 'en');
    const rows = made?.body[0];
    expect(rows?.kind === 'choice' && rows.items.map((item) => item.key)).toEqual(['Fine']);
    expect(JSON.stringify(made)).not.toContain('eyJhbGci');
    const only = journeysCard(withJourneys([journey(secret)]), 'en');
    expect(only).toBeUndefined();
  });

  it('keeps 100 of 200 journeys (the rest is in the full list); the key of every row is its name', () => {
    const many = Array.from({ length: 200 }, (_, at) => journey(`Journey number ${String(at)}`));
    const made = journeysCard(withJourneys(many), 'en');
    const rows = made?.body[0];
    expect(rows?.kind === 'choice' && rows.items).toHaveLength(100);
    expect(rows?.kind === 'choice' && rows.items[99]?.key).toBe('Journey number 99');
  });

  it('draws five rows of nine with the counter and the pager (wide) and three at 40 columns', () => {
    const wide = drawn(card);
    expect(wide).toContain('Marked 0 of 9 · at most 50');
    expect(wide).toContain('☐ Checkout as a guest');
    expect(wide).toContain('journey');
    expect(wide).toContain('3 steps');
    expect(wide).toContain('Login rejected');
    expect(wide).not.toContain('Search');
    expect(wide).toContain('1–5 of 9');
    expect(wide).toContain('Build');
    expect(wide).toContain('Full list');
    expect(wide).toContain('Mark shown');
    const marked = toggleMark(
      toggleMark(seeded([card]), card, JOURNEY_CHOICE, NAMES[0] ?? '').deck,
      card,
      JOURNEY_CHOICE,
      NAMES[2] ?? '',
    ).deck;
    const two = drawn(card, { deck: marked });
    expect(two).toContain('Marked 2 of 9');
    expect(two).toContain('☑ Checkout as a guest');
    expect(two).toContain('Build 2');
    const narrow = drawn(card, { width: 40, open: true });
    expect(narrow).toContain('1–3 of 9');
    expect(narrow).not.toContain('Cart CRUD');
    expect(narrow.split('\n').every((line) => [...line].length <= 40)).toBe(true);
    expect(drawn(card, { width: 40 })).toContain('Next step: pick the journeys');
    expect(drawn(journeysCard(withJourneys(JOURNEYS), 'pl'), { locale: 'pl' })).toContain(
      'Zaznaczone 0 z 9 · najwyżej 50',
    );
  });

  it('a card comes back from storage as it was (a name with spaces, polish letters, 100 rows)', () => {
    const many = Array.from({ length: 100 }, (_, at) =>
      journey(`Zakup nr ${String(at)} — płatność`),
    );
    const made = journeysCard(withJourneys(many), 'pl') as CardSpec;
    expect(reviveCard(JSON.parse(JSON.stringify(made)))).toEqual(made);
    const asMethod = methodCard(status(), 'pl') as CardSpec;
    expect(reviveCard(JSON.parse(JSON.stringify(asMethod)))).toEqual(asMethod);
  });

  it('the same card made again is the same (the deck does not write it again)', () => {
    const again = journeysCard(withJourneys(JOURNEYS), 'en') as CardSpec;
    expect(JSON.stringify(again)).toBe(JSON.stringify(card));
    expect(upsert(seeded([card]), again).cards).toEqual([card]);
  });
});

describe('K9: what a "Build" sends', () => {
  const path = pathFacts(withJourneys([...JOURNEYS, journey('Done', { built: true })]));

  it('is the marked journeys the status still lists as proposed and not built, by the names of the status, in its order', () => {
    expect(journeysToBuild(path, ['Cart CRUD', 'Checkout as a guest'])).toEqual([
      'Checkout as a guest',
      'Cart CRUD',
    ]);
  });

  it('leaves out a mark that names a journey that is built, a name the status never listed, and repeats', () => {
    expect(journeysToBuild(path, ['Done', 'Never listed', 'Search', 'Search'])).toEqual(['Search']);
    expect(journeysToBuild(path, [])).toEqual([]);
    expect(journeysToBuild(undefined, ['Search'])).toEqual([]);
  });

  it('never more than one build takes', () => {
    const many = Array.from({ length: 80 }, (_, at) => journey(`J ${String(at)}`));
    const names = many.map((item) => String(item['name']));
    expect(journeysToBuild(pathFacts(withJourneys(many)), names)).toHaveLength(MAX_SUGGESTIONS);
  });

  it('the marks of the deck are the keys of the rows (a list that is gone sends nothing)', () => {
    const marked = toggleMark(seeded([card0()]), card0(), JOURNEY_CHOICE, 'Search').deck;
    expect(marksOf(marked, card0(), JOURNEY_CHOICE)).toEqual(['Search']);
    function card0(): CardSpec {
      return journeysCard(withJourneys(JOURNEYS), 'en') as CardSpec;
    }
  });
});

describe('K9: the cards of the next step together, and the texts', () => {
  it('a way to build, or journeys, never both; none otherwise', () => {
    expect(nextCards(status(), 'en').map((card) => card.key.split(':')[1])).toEqual(['method']);
    expect(nextCards(withJourneys(JOURNEYS), 'en').map((card) => card.key.split(':')[1])).toEqual([
      'journeys',
    ]);
    expect(nextCards(status({ next: { step: 'run_start', hint: 'no_runs' } }), 'en')).toEqual([]);
    expect(nextCards(status(), 'en', true)).toEqual([]);
  });

  it('every text of K9 is in both languages, the same keys, none empty', () => {
    const keys = Object.keys(cardEn).filter((key) =>
      /^card\.(next|choice)\.|^card\.ui\.pager|card\.action\.(build|markShown|fullList)/u.test(key),
    );
    expect(keys.length).toBeGreaterThan(25);
    for (const key of keys) {
      expect(Object.hasOwn(cardPl, key), key).toBe(true);
      expect(JSON.stringify(cardEn[key as keyof typeof cardEn]).length, key).toBeGreaterThan(2);
    }
  });
});
