// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
// K10 "the runs to compare": the card made from the list of runs the panel holds (loading, failed, none,
// one, many), its rows, the exactness of its two buttons, the pages over a long list, the masking of a
// name, a card that comes back from storage, the opening from K2, and the pair a comparison names.
// Pure makers; the life in the mod is tests/compareLife.test.ts.
import { describe, expect, it } from 'vitest';

import { cardEn, cardPl } from '../../mcp/src/render/i18n/card.js';
import { press, type Effects, type PressHost } from '../src/card/actions.js';
import { contextOf } from '../src/card/context.js';
import {
  EMPTY_DECK,
  marksOf,
  openCard,
  reviveDeck,
  seeded,
  toggleExpanded,
  toggleMark,
  type Deck,
} from '../src/card/deck.js';
import { layoutLines } from '../src/card/layout.js';
import { reviveCard } from '../src/card/safe.js';
import {
  COMPARE_CHOICE,
  COMPARE_PREFIX,
  OPEN_COMPARE,
  compareCard,
  compareKey,
  resultCard,
  whenLabel,
  type CompareRead,
} from '../src/card/specs.js';
import { cardTexts } from '../src/card/texts.js';
import { allButtons, type CardSpec } from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';
import { pairOf } from '../src/pane/lists.js';
import type { RunRow } from '../src/pane/tabs.js';

// 29 November 2026, 09:00 local time: "today", "yesterday" and "28.11" are counted from here.
const NOW = new Date(2026, 10, 29, 9, 0).getTime();
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const KEY = compareKey(PROJECT);
const CANARY = 'CANARY-SECRET-7f3a';

const at = (day: number, hour: number, minute: number): string =>
  new Date(2026, 10, day, hour, minute).toISOString();
const handle = (n: number): string => `e-${n.toString(16).padStart(8, '0')}`;

const runs = (count: number, over: (n: number) => Partial<RunRow> = () => ({})): RunRow[] =>
  Array.from({ length: count }, (_, i) => ({
    handle: handle(0x3f9a12c4 - i),
    target: i % 2 === 0 ? 'Checkout as a guest' : 'Browse catalog',
    verdict: i % 3 === 2 ? 'sla_failed' : 'sla_passed',
    when: at(29 - Math.floor(i / 2), 14, 2),
    ...over(i),
  }));

const loaded = (list: readonly RunRow[], more = 0): CompareRead => ({
  state: 'loaded',
  runs: list,
  more,
});

const made = (read: CompareRead, locale: 'en' | 'pl' = 'en'): CardSpec =>
  compareCard(PROJECT, read, { locale, now: NOW });

const drawn = (
  spec: CardSpec,
  options: {
    width?: number;
    locale?: 'en' | 'pl';
    deck?: Deck;
    open?: boolean;
    surface?: string;
  } = {},
): string => {
  const width = options.width ?? 77;
  let deck = options.deck ?? seeded([spec]);
  if (options.open === true) deck = toggleExpanded(deck, spec.key);
  return layoutLines(
    componentTree(
      spec,
      contextOf(deck, spec, {
        locale: options.locale ?? 'en',
        width,
        surface: options.surface ?? 'terminal',
        place: 'band',
        now: NOW,
      }),
    ),
    width,
  ).join('\n');
};

const mark = (deck: Deck, spec: CardSpec, ...keys: string[]): Deck =>
  keys.reduce((known, key) => toggleMark(known, spec, COMPARE_CHOICE, key).deck, deck);

const button = (spec: CardSpec, id: string) => allButtons(spec).find((item) => item.id === id);

interface World {
  readonly host: PressHost;
  readonly deck: () => Deck;
  readonly toasts: string[];
  readonly called: string[];
}

function world(initial: Deck, width = 77): World {
  let deck = initial;
  const toasts: string[] = [];
  const called: string[] = [];
  const effects: Effects = {
    ask: () => Promise.resolve(undefined),
    pane: () => Promise.resolve(undefined),
    command: () => Promise.resolve(undefined),
    copy: () => Promise.resolve(false),
    custom: {
      'compare.send': (_params, context) => {
        called.push(`send ${context.marks(COMPARE_CHOICE).join(',')}`);
        return Promise.resolve(undefined);
      },
      'compare.baseline': (_params, context) => {
        called.push(`baseline ${context.marks(COMPARE_CHOICE).join(',')}`);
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
  return { host, deck: () => deck, toasts, called };
}

describe('K10: the states of the card', () => {
  it('is the key compare:<project>, priority 0 while it reads (the person asked now), then 3, and goes after 15 minutes', () => {
    const reading = made({ state: 'loading' });
    expect(reading.key).toBe(`${COMPARE_PREFIX}${PROJECT}`);
    expect(reading.priority).toBe(0);
    expect(reading.expiresAt).toBe(NOW + 15 * 60_000);
    expect(reading.pinned).toBeUndefined();
    for (const read of [loaded(runs(3)), loaded([]), { state: 'failed' } as const]) {
      expect(made(read).priority).toBe(3);
    }
  });

  it('says it reads the list while it does, with Close only', () => {
    const text = drawn(made({ state: 'loading' }));
    expect(text).toContain('Pick the runs to compare');
    expect(text).toContain('Reading the list of runs…');
    expect(text).toContain('Close');
    expect(text).not.toContain('Compare');
    expect(drawn(made({ state: 'loading' }, 'pl'), { locale: 'pl' })).toContain(
      'Czytam listę runów…',
    );
  });

  it('a read that failed is a warning that says so and offers "Try again" (it keeps the card open)', () => {
    const spec = made({ state: 'failed' });
    expect(spec.role).toBe('warning');
    const text = drawn(spec);
    expect(text).toContain('Could not read the list of runs.');
    expect(text).toContain('Try again');
    const retry = button(spec, 'retry');
    expect(retry?.action).toMatchObject({ kind: 'custom', name: 'compare.reload', keepOpen: true });
  });

  it('with no run it says there is nothing to compare, and offers no comparison', () => {
    const spec = made(loaded([]));
    expect(drawn(spec)).toContain('No test run yet: nothing to compare.');
    expect(allButtons(spec).map((item) => item.id)).toEqual(['close']);
  });

  it('with one run it says so and still offers the baseline (never a comparison of two)', () => {
    const spec = made(loaded(runs(1)));
    const text = drawn(spec);
    expect(text).toContain('Only one run so far');
    expect(text).toContain('e-3f9a12c4');
    // The buttons of the footer come first, then the rows; one run is no pair, so there is no Compare.
    expect(allButtons(spec).map((item) => item.id)).toEqual(['baseline', 'close', 'r-1']);
    expect(drawn(made(loaded(runs(1)), 'pl'), { locale: 'pl' })).toContain(
      'Jest dopiero jeden run',
    );
  });

  it('with two or more it is a list to mark: counter, rows, Compare, With baseline, Close', () => {
    const spec = made(loaded(runs(5), 3));
    const text = drawn(spec);
    expect(text).toContain('Marked 0 · two runs, or one');
    expect(text).toContain('1–4 of 5');
    expect(text).toContain('3 older runs not listed.');
    for (const label of ['Compare', 'With baseline', 'Close']) expect(text, label).toContain(label);
    expect(allButtons(spec).map((item) => item.id)).toEqual([
      'compare',
      'baseline',
      'close',
      'r-1',
      'r-2',
      'r-3',
      'r-4',
      'r-5',
    ]);
    const pl = drawn(made(loaded(runs(5), 3), 'pl'), { locale: 'pl' });
    expect(pl).toContain('Zaznaczone 0 · dwa runy lub jeden');
    expect(pl).toContain('Porównaj');
    expect(pl).toContain('Z bazą');
  });
});

describe('K10: the rows', () => {
  it('a row is the handle with the target, the verdict and the time beside it', () => {
    const spec = made(
      loaded([
        {
          handle: 'e-3f9a12c4',
          target: 'Checkout as a guest',
          verdict: 'sla_passed',
          when: at(29, 8, 2),
        },
        {
          handle: 'e-91bc0d17',
          target: 'Checkout as a guest',
          verdict: 'sla_failed',
          when: at(28, 14, 0),
        },
        {
          handle: 'e-0a77e5f2',
          target: 'Browse catalog',
          verdict: 'sla_passed',
          when: at(27, 10, 0),
        },
      ]),
    );
    const text = drawn(spec);
    expect(text).toContain('☐ e-3f9a12c4');
    expect(text).toContain('Checkout as a guest · SLA met · today 08:02');
    expect(text).toContain('Checkout as a guest · SLA not met · yesterday');
    expect(text).toContain('Browse catalog · SLA met · 27.11');
    const pl = drawn(
      made(
        loaded([
          { handle: 'e-3f9a12c4', target: 'Zakup', verdict: 'sla_passed', when: at(29, 8, 2) },
          { handle: 'e-91bc0d17', target: 'Zakup', verdict: 'sla_failed', when: at(28, 14, 0) },
        ]),
        'pl',
      ),
      { locale: 'pl' },
    );
    expect(pl).toContain('Zakup · SLA spełnione · dziś 08:02');
    expect(pl).toContain('Zakup · SLA niespełnione · wczoraj');
  });

  it('a verdict the card has no word for is left out, a run with no target or time is its handle alone', () => {
    const text = drawn(
      made(
        loaded([
          { handle: 'e-00000001', target: 'Search', verdict: 'something_new', when: at(29, 8, 0) },
          { handle: 'e-00000002', target: '' },
        ]),
      ),
    );
    expect(text).toContain('Search · today 08:00');
    expect(text).not.toContain('something_new');
    expect(text).toContain('e-00000002');
  });

  it('whenLabel counts the days from the local midnight; a time that does not read is nothing', () => {
    expect(whenLabel(at(29, 0, 5), NOW, 'en')).toBe('today 00:05');
    expect(whenLabel(at(28, 23, 59), NOW, 'en')).toBe('yesterday');
    expect(whenLabel(at(28, 23, 59), NOW, 'pl')).toBe('wczoraj');
    expect(whenLabel(at(7, 9, 0), NOW, 'pl')).toBe('07.11');
    expect(whenLabel(at(29, 14, 2), NOW, 'pl')).toBe('dziś 14:02');
    expect(whenLabel('not a time', NOW, 'en')).toBe('');
    expect(whenLabel(undefined, NOW, 'en')).toBe('');
  });

  it('a name that looks like a credential is masked on the card, wherever it is cut', () => {
    const spec = made(
      loaded(runs(2, (i) => (i === 0 ? { target: `Authorization: Bearer ${CANARY}` } : {}))),
    );
    expect(JSON.stringify(spec)).not.toContain(CANARY);
    expect(drawn(spec)).not.toContain(CANARY);
    expect(drawn(spec, { width: 40, open: true })).not.toContain(CANARY);
  });

  it('draws at 40 columns: three rows, the time beside the handle, no line past the width', () => {
    const spec = made(loaded(runs(7)));
    const text = drawn(spec, { width: 40, open: true });
    expect(text).toContain('1–3 of 7');
    expect(text).toContain('☐ e-3f9a12c4');
    expect(text).toContain('today 14:02');
    expect(text).not.toContain('Checkout as a guest');
    expect(text.split('\n').every((line) => [...line].length <= 40)).toBe(true);
    // Closed (the card of a narrow bar is one row until it is opened): the title only.
    expect(drawn(spec, { width: 40 })).toContain('Pick the runs to compare');
  });
});

describe('K10: the height', () => {
  const rowsOf = (spec: CardSpec, width: number): number =>
    drawn(spec, { width, open: true }).split('\n').length - 2;

  it('is at most 9 rows at 77 columns, with the pager, the line of older runs and the reason beside the buttons', () => {
    expect(rowsOf(made(loaded(runs(20), 5)), 77)).toBeLessThanOrEqual(9);
    expect(rowsOf(made(loaded(runs(3))), 77)).toBeLessThanOrEqual(9);
  });

  it('is at most 10 rows at 40 columns (11 when older runs are not listed)', () => {
    expect(rowsOf(made(loaded(runs(20))), 40)).toBeLessThanOrEqual(10);
    expect(rowsOf(made(loaded(runs(20), 5)), 40)).toBeLessThanOrEqual(11);
  });
});

describe('K10: the pages show every run of the list, not the last few', () => {
  it('seven runs are two pages of 4 and 3; twenty are five pages; the key of every row is its handle', () => {
    const seven = made(loaded(runs(7)));
    const block = seven.body.find((item) => item.kind === 'choice');
    expect(block?.kind === 'choice' && block.items.map((item) => item.key)).toEqual(
      runs(7).map((run) => run.handle),
    );
    const first = drawn(seven);
    expect(first).toContain('1–4 of 7');
    expect(first).not.toContain(handle(0x3f9a12c4 - 4));
    const twenty = made(loaded(runs(20)));
    expect(drawn(twenty)).toContain('1–4 of 20');
    expect(drawn(twenty, { width: 40, open: true })).toContain('1–3 of 20');
  });

  it('a press on the pager turns to the run that was out of sight, and the mark stays across pages', async () => {
    const spec = made(loaded(runs(7)));
    const w = world(seeded([spec]));
    await press(w.host, KEY, 'r-1');
    await press(w.host, KEY, '@page:runs:1');
    const page = drawn(w.deck().cards[0] ?? spec, { deck: w.deck() });
    expect(page).toContain('5–7 of 7');
    expect(page).toContain(handle(0x3f9a12c4 - 6));
    await press(w.host, KEY, 'r-7');
    expect(marksOf(w.deck(), spec, COMPARE_CHOICE)).toEqual([
      handle(0x3f9a12c4),
      handle(0x3f9a12c4 - 6),
    ]);
  });
});

describe('K10: marks and the two buttons', () => {
  const spec = made(loaded(runs(5)));
  const state = (marked: number, width = 77): string => {
    let deck = seeded([spec]);
    deck = mark(
      deck,
      spec,
      ...runs(5)
        .slice(0, marked)
        .map((run) => run.handle),
    );
    return drawn(spec, { deck, width });
  };

  it('Compare needs exactly two marks, With baseline exactly one; the card says what is missing', async () => {
    const w0 = world(seeded([spec]));
    expect(await press(w0.host, KEY, 'compare')).toBe('refused');
    expect(w0.toasts.at(-1)).toBe('Mark two runs.');
    expect(await press(w0.host, KEY, 'baseline')).toBe('refused');
    expect(w0.toasts.at(-1)).toBe('Mark one run.');
    expect(w0.called).toEqual([]);

    const w1 = world(mark(seeded([spec]), spec, handle(0x3f9a12c4)));
    expect(await press(w1.host, KEY, 'compare')).toBe('refused');
    expect(w1.toasts.at(-1)).toBe('Mark one more run.');
    expect(await press(w1.host, KEY, 'baseline')).toBe('done');
    expect(w1.called).toEqual([`baseline ${handle(0x3f9a12c4)}`]);
    // A choice closes the card.
    expect(w1.deck().cards).toEqual([]);

    const w2 = world(mark(seeded([spec]), spec, handle(0x3f9a12c4), handle(0x3f9a12c3)));
    expect(await press(w2.host, KEY, 'baseline')).toBe('refused');
    expect(w2.toasts.at(-1)).toBe('Only one run goes against the baseline: unmark the other.');
    expect(await press(w2.host, KEY, 'compare')).toBe('done');
    expect(w2.called).toEqual([`send ${handle(0x3f9a12c4)},${handle(0x3f9a12c3)}`]);
    expect(w2.deck().cards).toEqual([]);
    expect(w2.deck().closed).toEqual([KEY]);
  });

  it('draws the counter with the marks and dims the button that cannot be pressed', () => {
    expect(state(0)).toContain('Marked 0');
    expect(state(1)).toContain('Marked 1');
    expect(state(2)).toContain('Marked 2');
    expect(state(2)).toContain('☑ ' + handle(0x3f9a12c4));
  });

  it('a third mark is refused with "Two runs at most.", the two first stay', async () => {
    const w = world(seeded([spec]));
    for (const id of ['r-1', 'r-2', 'r-3']) await press(w.host, KEY, id);
    expect(w.toasts).toEqual(['Two runs at most.']);
    expect(marksOf(w.deck(), spec, COMPARE_CHOICE)).toEqual([
      handle(0x3f9a12c4),
      handle(0x3f9a12c3),
    ]);
    // Unmarking one makes room again.
    await press(w.host, KEY, 'r-1');
    await press(w.host, KEY, 'r-3');
    expect(marksOf(w.deck(), spec, COMPARE_CHOICE)).toEqual([
      handle(0x3f9a12c3),
      handle(0x3f9a12c2),
    ]);
  });

  it('a close leaves the card and its marks (the key is closed here; the mod does not keep it for the next session)', async () => {
    const w = world(mark(seeded([spec]), spec, handle(0x3f9a12c4)));
    expect(await press(w.host, KEY, 'close')).toBe('done');
    expect(w.deck().cards).toEqual([]);
    expect(w.deck().marks).toBeUndefined();
  });
});

describe('K10: the card comes back as it was, and opens again', () => {
  it('survives the state (a card and the marks of its list)', () => {
    const spec = made(loaded(runs(7), 2), 'pl');
    expect(reviveCard(JSON.parse(JSON.stringify(spec)))).toEqual(spec);
    const deck = mark(seeded([spec]), spec, handle(0x3f9a12c4), handle(0x3f9a12c2));
    const back = reviveDeck(JSON.parse(JSON.stringify(deck)));
    expect(marksOf(back, spec, COMPARE_CHOICE)).toEqual([handle(0x3f9a12c4), handle(0x3f9a12c2)]);
  });

  it('the buttons carry the exactness through the storage; a broken exactness is refused', () => {
    const spec = made(loaded(runs(3)));
    const back = reviveCard(JSON.parse(JSON.stringify(spec)));
    expect(button(back as CardSpec, 'compare')?.requires).toMatchObject({ exactly: 2 });
    expect(button(back as CardSpec, 'baseline')?.requires).toMatchObject({ exactly: 1 });
    const broken = JSON.parse(JSON.stringify(spec)) as {
      buttons: { requires?: { exactly: unknown } }[];
    };
    for (const exactly of [0, 1.5, 'two', 51]) {
      const copy = JSON.parse(JSON.stringify(broken)) as typeof broken;
      const target = copy.buttons.find((item) => item.requires !== undefined);
      if (target?.requires !== undefined) target.requires.exactly = exactly;
      expect(reviveCard(copy), String(exactly)).toBeUndefined();
    }
  });

  it("asking again opens a card that was closed (on demand is not a matter that stays closed) and leaves another project's card", () => {
    const spec = made(loaded(runs(3)));
    let deck = seeded([spec]);
    deck = { ...deck, closed: [KEY] };
    const other = compareCard('other-project', loaded(runs(2)), { locale: 'en', now: NOW });
    deck = { ...deck, cards: [other] };
    const opened = openCard(deck, spec, COMPARE_PREFIX);
    expect(opened.cards.map((item) => item.key)).toEqual([KEY]);
    expect(opened.closed).toEqual([]);
    expect(opened.at).toBe(KEY);
    // The same key again updates in place.
    const again = openCard(opened, made({ state: 'loading' }), COMPARE_PREFIX);
    expect(again.cards).toHaveLength(1);
    expect(again.cards[0]?.priority).toBe(0);
    expect(openCard(EMPTY_DECK, spec, COMPARE_PREFIX).at).toBe(KEY);
  });
});

describe('K10: it opens from the card of a test (K2)', () => {
  const snapshot = {
    operation: 'test_run:3f9a12c4-8d4a-4f6b-9c3e-2a7f0d9e4b61',
    kind: 'test_run',
    phase: 'completed',
  } as const;

  it('K2 has "Compare with another run", which keeps the card and names the run (only a handle)', () => {
    const spec = resultCard(snapshot as never, { state: 'checking' }, { locale: 'en', now: NOW });
    const other = spec === undefined ? undefined : button(spec, 'other');
    expect(other?.label).toBe('Compare with another run');
    expect(other?.short).toBe('Other run');
    expect(other?.action).toEqual({
      kind: 'custom',
      name: OPEN_COMPARE,
      params: { run: 'e-3f9a12c4' },
      keepOpen: true,
    });
    // It does not wait for the verdict: it only opens a list.
    expect(other?.disabled).toBeUndefined();
  });

  it('a test that failed has no such button (nothing to compare)', () => {
    const failed = resultCard({ ...snapshot, phase: 'failed' } as never, undefined, {
      locale: 'en',
      now: NOW,
    });
    expect(failed === undefined ? [] : allButtons(failed).map((item) => item.id)).not.toContain(
      'other',
    );
  });
});

describe('K10: the pair a comparison names', () => {
  const list = ['e-00000005', 'e-00000004', 'e-00000003', 'e-00000002', 'e-00000001'];

  it('is the older and the newer by the order of the list (newest first), whatever the order of the marks', () => {
    expect(pairOf(list, ['e-00000002', 'e-00000004'])).toEqual({
      older: 'e-00000002',
      newer: 'e-00000004',
    });
    expect(pairOf(list, ['e-00000004', 'e-00000002'])).toEqual({
      older: 'e-00000002',
      newer: 'e-00000004',
    });
  });

  it('is nothing unless exactly two marked runs are still in the list', () => {
    expect(pairOf(list, [])).toBeUndefined();
    expect(pairOf(list, ['e-00000002'])).toBeUndefined();
    expect(pairOf(list, ['e-00000002', 'e-00000004', 'e-00000001'])).toBeUndefined();
    expect(pairOf(list, ['e-00000002', 'e-00000099'])).toBeUndefined();
    expect(pairOf(list, ['e-00000002', 'e-00000002'])).toBeUndefined();
  });
});

describe('K10: the texts', () => {
  it('every text of K10 is in both languages, the same keys, none empty', () => {
    const own = (dictionary: Record<string, unknown>): string[] =>
      Object.keys(dictionary)
        .filter((key) => /^card\.(compare\.|action\.(compare|retry))/u.test(key))
        .sort();
    expect(own(cardPl)).toEqual(own(cardEn));
    expect(own(cardEn).length).toBeGreaterThan(15);
    for (const dictionary of [cardEn, cardPl] as Record<string, unknown>[]) {
      for (const key of own(dictionary)) expect(dictionary[key], key).not.toBe('');
    }
  });

  it('the card carries no word of the project but the targets of the list, and no question of its own', () => {
    const text = JSON.stringify(made(loaded(runs(3))));
    expect(text).not.toContain('results_get_report');
    expect(text).not.toContain('not consent');
    expect(text).not.toContain('"kind":"ask"');
  });
});
