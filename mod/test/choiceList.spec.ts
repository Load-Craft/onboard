// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The list to choose from of the card component, with marks: a press on a row marks it (the deck keeps the
// mark, not the card), the window shows 5 rows on a wide card and 3 on a narrow one and the rest is paged,
// at most `max` rows are marked, a button that sends the marks is off while nothing is marked and counts
// them in its label, and a deck that comes back from storage keeps the marks of rows that are still there.
import { describe, expect, it } from 'vitest';

import { press, type Effects, type PressHost } from '../src/card/actions.js';
import { clampPage, pagesOf, rowsOnPage, windowOf } from '../src/card/choice.js';
import { contextOf } from '../src/card/context.js';
import {
  dismiss,
  EMPTY_DECK,
  expire,
  marksOf,
  pageOf,
  reviveDeck,
  seeded,
  toggleExpanded,
  toggleMark,
  type Deck,
} from '../src/card/deck.js';
import { layoutLines } from '../src/card/layout.js';
import { LIMIT, reviveCard, safe } from '../src/card/safe.js';
import { cardTexts } from '../src/card/texts.js';
import {
  allButtons,
  CHOICE_MARK,
  CHOICE_MARK_ALL,
  type ButtonSpec,
  type CardSpec,
  type ChoiceItem,
} from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';

const NOW = 1_700_000_000_000;
const CHOICE = 'journeys';
const NAMES = [
  'Checkout',
  'Browse',
  'Login',
  'Cart CRUD',
  'Rejected',
  'Search',
  'Profile',
  'Orders',
  'Return',
];

const row = (name: string, at: number): ChoiceItem => ({
  key: name,
  button: {
    id: `j-${String(at + 1)}`,
    label: safe(name, LIMIT.label),
    action: { kind: 'custom', name: CHOICE_MARK, params: { choice: CHOICE } },
  },
  cells: [safe('journey', LIMIT.cell)],
  narrowCells: [],
});

const BUILD: ButtonSpec = {
  id: 'build',
  label: safe('Build {count}'),
  rank: 'primary',
  tone: 'primary',
  requires: { choice: CHOICE, need: safe('Mark at least one.') },
  action: { kind: 'custom', name: 'flows.journeys', params: {} },
};

const card = (names: readonly string[] = NAMES, max = 3): CardSpec => ({
  key: 'next:journeys:aaaa0001',
  role: 'info',
  title: safe('Next step: pick the journeys'),
  body: [
    {
      kind: 'choice',
      id: CHOICE,
      max,
      window: 5,
      counter: safe('Marked {marked} of {total} · at most {limit}'),
      items: names.map(row),
    },
  ],
  buttons: [
    BUILD,
    {
      id: 'shown',
      label: safe('Mark shown'),
      action: { kind: 'custom', name: CHOICE_MARK_ALL, params: { choice: CHOICE } },
    },
    {
      id: 'later',
      label: safe('Later'),
      rank: 'closing',
      action: { kind: 'snooze', minutes: 120 },
    },
  ],
});

interface World {
  readonly host: PressHost;
  readonly deck: () => Deck;
  readonly toasts: string[];
  readonly sent: string[][];
}

function world(initial: Deck, width = 77): World {
  let deck = initial;
  const toasts: string[] = [];
  const sent: string[][] = [];
  const effects: Effects = {
    ask: () => Promise.resolve(undefined),
    pane: () => Promise.resolve(undefined),
    command: () => Promise.resolve(undefined),
    copy: () => Promise.resolve(false),
    custom: {
      'flows.journeys': (_params, context) => {
        sent.push([...context.marks(CHOICE)]);
        return Promise.resolve(undefined);
      },
    },
  };
  const host: PressHost = {
    read: () => Promise.resolve(deck),
    update: (change) => {
      deck = change(deck);
      return Promise.resolve(deck);
    },
    now: () => NOW,
    toast: (text) => toasts.push(text),
    t: cardTexts('en'),
    effects,
    width,
  };
  return { host, deck: () => deck, toasts, sent };
}

const drawn = (deck: Deck, spec: CardSpec, width = 77, locale: 'en' | 'pl' = 'en'): string =>
  layoutLines(
    componentTree(
      spec,
      contextOf(deck, spec, { locale, width, surface: 'terminal', place: 'band', now: NOW }),
    ),
    width,
  ).join('\n');

describe('the window and the pages of a list', () => {
  const block = (): Extract<CardSpec['body'][number], { kind: 'choice' }> => {
    const found = card().body[0];
    if (found?.kind !== 'choice') throw new Error('no list');
    return found;
  };

  it('shows 5 rows of nine on a wide card and 3 on a narrow one', () => {
    expect(windowOf(block(), 77)).toBe(5);
    expect(windowOf(block(), 59)).toBe(3);
    expect(windowOf(block(), 40)).toBe(3);
    expect(pagesOf(block(), 77)).toBe(2);
    expect(pagesOf(block(), 40)).toBe(3);
    expect(rowsOnPage(block(), 77, 1).map((item) => item.key)).toEqual(NAMES.slice(5));
  });

  it('holds the page between the first and the last', () => {
    expect(clampPage(block(), 77, -4)).toBe(0);
    expect(clampPage(block(), 77, 9)).toBe(1);
    expect(clampPage(block(), 40, 9)).toBe(2);
  });

  it('draws `☑`/`☐`, the counter and the pager; the key of a row is never drawn', () => {
    let deck = seeded([card()]);
    deck = toggleMark(deck, card(), CHOICE, 'Browse').deck;
    const text = drawn(deck, card());
    expect(text).toContain('Marked 1 of 9 · at most 3');
    expect(text).toContain('☑ Browse');
    expect(text).toContain('☐ Checkout');
    expect(text).toContain('1–5 of 9');
    expect(text).not.toContain('Orders');
    // A card of 40 columns is one row until it is opened.
    const open = toggleExpanded(deck, card().key);
    expect(drawn(open, card(), 40)).toContain('1–3 of 9');
    expect(drawn(open, card(), 40)).not.toContain('Cart CRUD');
  });

  it('a list of one page has no pager', () => {
    expect(drawn(seeded([card(NAMES.slice(0, 3))]), card(NAMES.slice(0, 3)))).not.toMatch(
      /\d–\d of 3/u,
    );
  });
});

describe('marks', () => {
  it('a press on a row marks it, a second press unmarks it; the card is not changed and stays', async () => {
    const w = world(seeded([card()]));
    expect(await press(w.host, card().key, 'j-2')).toBe('done');
    expect(marksOf(w.deck(), card(), CHOICE)).toEqual(['Browse']);
    expect(w.deck().cards).toEqual([card()]);
    expect(w.deck().closed).toEqual([]);
    expect(await press(w.host, card().key, 'j-2')).toBe('done');
    expect(marksOf(w.deck(), card(), CHOICE)).toEqual([]);
    expect(w.deck().marks).toBeUndefined();
  });

  it('keeps the order the rows were marked in', async () => {
    const w = world(seeded([card()]));
    for (const id of ['j-3', 'j-1', 'j-2']) await press(w.host, card().key, id);
    expect(marksOf(w.deck(), card(), CHOICE)).toEqual(['Login', 'Checkout', 'Browse']);
  });

  it('refuses a mark past the limit, with the reason, and leaves the marks as they were', async () => {
    const w = world(seeded([card()]));
    for (const id of ['j-1', 'j-2', 'j-3']) await press(w.host, card().key, id);
    expect(await press(w.host, card().key, 'j-4')).toBe('refused');
    expect(marksOf(w.deck(), card(), CHOICE)).toEqual(['Checkout', 'Browse', 'Login']);
    expect(w.toasts).toEqual(['One build takes 3: unmark one to mark another.']);
    // An unmark is still allowed at the limit.
    expect(await press(w.host, card().key, 'j-1')).toBe('done');
    expect(marksOf(w.deck(), card(), CHOICE)).toEqual(['Browse', 'Login']);
  });

  it('"mark shown" marks the rows of the page, up to the limit, and not twice', async () => {
    const w = world(seeded([card(NAMES, 4)]));
    await press(w.host, card().key, 'shown');
    expect(marksOf(w.deck(), card(NAMES, 4), CHOICE)).toEqual(NAMES.slice(0, 4));
    expect(w.toasts).toEqual(['One build takes 4: unmark one to mark another.']);
    await press(w.host, card().key, 'shown');
    expect(marksOf(w.deck(), card(NAMES, 4), CHOICE)).toEqual(NAMES.slice(0, 4));
  });

  it('the pager turns the page, never past the first or the last, and "mark shown" takes the page that is drawn', async () => {
    const w = world(seeded([card(NAMES, 20)]));
    const key = card().key;
    await press(w.host, key, '@page:journeys:-1');
    expect(pageOf(w.deck(), key, CHOICE)).toBe(0);
    await press(w.host, key, '@page:journeys:1');
    await press(w.host, key, '@page:journeys:1');
    expect(pageOf(w.deck(), key, CHOICE)).toBe(1);
    await press(w.host, key, 'shown');
    expect(marksOf(w.deck(), card(NAMES, 20), CHOICE)).toEqual(NAMES.slice(5));
    expect(drawn(w.deck(), card(NAMES, 20))).toContain('6–9 of 9');
  });

  it('at 40 columns the window is 3 and the pages follow it', async () => {
    const w = world(seeded([card(NAMES, 20)]), 40);
    const key = card().key;
    await press(w.host, key, '@page:journeys:1');
    await press(w.host, key, 'shown');
    expect(marksOf(w.deck(), card(NAMES, 20), CHOICE)).toEqual(NAMES.slice(3, 6));
  });

  it('a mark of a row that is gone from the card is no mark', () => {
    const marked = toggleMark(seeded([card()]), card(), CHOICE, 'Orders').deck;
    expect(marksOf(marked, card(NAMES.slice(0, 5)), CHOICE)).toEqual([]);
    expect(marksOf(marked, card(), CHOICE)).toEqual(['Orders']);
  });

  it('a card that is closed or expires takes its marks and its page with it', async () => {
    const w = world(seeded([card()]));
    await press(w.host, card().key, 'j-1');
    await press(w.host, card().key, '@page:journeys:1');
    expect(dismiss(w.deck(), card().key).marks).toBeUndefined();
    expect(dismiss(w.deck(), card().key).pages).toBeUndefined();
    const timed = { ...card(), expiresAt: NOW + 1 };
    const kept = { ...w.deck(), cards: [timed] };
    expect(expire(kept, NOW + 5).marks).toBeUndefined();
  });
});

describe('a button that sends the marks', () => {
  it('is off while nothing is marked: the press says why and the function is not called', async () => {
    const w = world(seeded([card()]));
    expect(await press(w.host, card().key, 'build')).toBe('refused');
    expect(w.toasts).toEqual(['Mark at least one.']);
    expect(w.sent).toEqual([]);
    expect(w.deck().cards).toHaveLength(1);
  });

  it('calls its function with the marks and closes the card (the marks go with it)', async () => {
    const w = world(seeded([card()]));
    await press(w.host, card().key, 'j-3');
    await press(w.host, card().key, 'j-1');
    expect(await press(w.host, card().key, 'build')).toBe('done');
    expect(w.sent).toEqual([['Login', 'Checkout']]);
    expect(w.deck().cards).toEqual([]);
    expect(w.deck().closed).toContain(card().key);
    expect(w.deck().marks).toBeUndefined();
  });

  it('counts the marks in its label, and is dim with the reason while there are none', () => {
    const empty = drawn(seeded([card()]), card());
    expect(empty).toContain('Build ⊘');
    expect(empty).not.toContain('{count}');
    const two = toggleMark(
      toggleMark(seeded([card()]), card(), CHOICE, 'Login').deck,
      card(),
      CHOICE,
      'Cart CRUD',
    ).deck;
    expect(drawn(two, card())).toContain('Build 2');
    expect(drawn(two, card())).not.toContain('Build 2 ⊘');
  });
});

describe('a deck that comes back from storage', () => {
  it('keeps the marks and the page of a card that is there, for rows that are there', async () => {
    const w = world(seeded([card()]));
    await press(w.host, card().key, 'j-6');
    await press(w.host, card().key, '@page:journeys:1');
    const revived = reviveDeck(JSON.parse(JSON.stringify(w.deck())));
    expect(marksOf(revived, card(), CHOICE)).toEqual(['Search']);
    expect(pageOf(revived, card().key, CHOICE)).toBe(1);
  });

  it('drops marks and pages that name no card, no list, a number that is not one, or a key too long', () => {
    const revived = reviveDeck({
      ...EMPTY_DECK,
      cards: [card()],
      marks: {
        [card().key]: { [CHOICE]: ['Login', 'Nope', 5, 'x'.repeat(300)], other: ['Login'] },
        'end:gone': { [CHOICE]: ['Login'] },
      },
      pages: { [card().key]: { [CHOICE]: -3, other: 1 }, 'end:gone': { [CHOICE]: 1 } },
    });
    expect(revived.marks).toEqual({ [card().key]: { [CHOICE]: ['Login'] } });
    expect(revived.pages).toBeUndefined();
    expect(reviveDeck({ cards: [card()], marks: 'x', pages: [1] }).marks).toBeUndefined();
  });

  it('refuses a marked list whose rows have no key, and a limit that is not a whole number', () => {
    const raw = JSON.parse(JSON.stringify(card())) as Record<string, unknown>;
    expect(reviveCard(raw)).toEqual(card());
    const keyless = JSON.parse(JSON.stringify(card())) as {
      body: { items: Record<string, unknown>[] }[];
    };
    delete keyless.body[0]?.items[0]?.['key'];
    expect(reviveCard(keyless)).toBeUndefined();
    const bad = JSON.parse(JSON.stringify(card())) as { body: Record<string, unknown>[] };
    if (bad.body[0] !== undefined) bad.body[0]['max'] = 2.5;
    expect(reviveCard(bad)).toBeUndefined();
    const hostile = JSON.parse(JSON.stringify(card())) as { body: { items: { key: string }[] }[] };
    const first = hostile.body[0]?.items[0];
    if (first !== undefined) first.key = 'two\nlines';
    expect(reviveCard(hostile)).toBeUndefined();
  });

  it('the buttons of the rows are buttons of the card (a press finds them)', () => {
    expect(allButtons(card()).filter((item) => item.id.startsWith('j-'))).toHaveLength(
      NAMES.length,
    );
  });
});
