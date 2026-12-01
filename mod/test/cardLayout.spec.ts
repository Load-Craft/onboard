// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The layout system of the card component (mod/src/card): the anatomy N / K / rule / S / D /
// Sz / St laid out with rows that share their width, columns of a fixed width and content pushed to
// the end of a box, never aligned with spaces. The tests read the pure tree as text through
// `layoutLines` (a small flex layout), so the alignment is checked at every width without an engine:
// no overflow, the right edges, the grid, the cuts, the numbers, the colour rules, the buttons.
import { describe, expect, it } from 'vitest';

import { decimal, num, percent, visibleWidth } from '../../mcp/src/render/primitives.js';
import { storyById } from '../stories/catalog.js';
import { seeded, type Deck } from '../src/card/deck.js';
import { formatNum, middle } from '../src/card/format.js';
import { layoutLines } from '../src/card/layout.js';
import { reviveCard, safe } from '../src/card/safe.js';
import { contextOf } from '../src/card/context.js';
import {
  ROLE_ICON,
  tierOf,
  type ButtonSpec,
  type CardSpec,
  type ComponentButton,
  type ComponentNode,
  type Num,
  type Place,
  type RenderContext,
} from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';

const NOW = 1_700_000_000_000;
const MINUTE = 60_000;
const WIDTHS = [40, 50, 60, 77, 100, 120] as const;
const LOCALES = ['en', 'pl'] as const;
const THEME_KEYS = ['success', 'error', 'warning', 'suggestion', 'inactive', 'claude'];

const story = storyById('card-component');
if (story === undefined) throw new Error('the catalog has no card-component story');

const ctx = (over: Partial<RenderContext> = {}): RenderContext => {
  const width = over.width ?? 77;
  return {
    locale: 'en',
    width,
    tier: tierOf(width),
    surface: 'terminal',
    place: 'band',
    now: NOW,
    compact: false,
    expanded: false,
    collapsible: false,
    busy: [],
    position: { index: 0, total: 1 },
    autoFocus: true,
    ...over,
  };
};

function* walk(node: ComponentNode): Generator<ComponentNode> {
  yield node;
  if (node.type === 'Box') for (const child of node.children) yield* walk(child);
}

const textsOf = (node: ComponentNode): { content: string; props: Record<string, unknown> }[] =>
  [...walk(node)].flatMap((item) =>
    item.type === 'Text' ? [{ content: item.children.join(''), props: { ...item.props } }] : [],
  );

const buttonsOf = (node: ComponentNode): ComponentButton[] =>
  [...walk(node)].flatMap((item) => (item.type === 'Button' ? [item] : []));

/** The inside of a framed line: the text between `│ ` and ` │`. */
const inner = (line: string): string => line.slice(2, -2);

/** The lines of the card drawn at `width`, the frame stripped. */
const body = (card: CardSpec, width: number, over: Partial<RenderContext> = {}): string[] =>
  layoutLines(componentTree(card, ctx({ width, ...over })), width)
    .slice(1, -1)
    .map(inner);

const decks = (locale: 'en' | 'pl'): { id: string; deck: Deck }[] =>
  story.datasets.map((set) => ({ id: set.id, deck: set.build(locale, NOW) }));

const data = (id: string, locale: 'en' | 'pl' = 'pl'): Deck => {
  const set = story.datasets.find((item) => item.id === id);
  if (set === undefined) throw new Error(`no data set ${id}`);
  return set.build(locale, NOW);
};

const card = (over: Partial<CardSpec> = {}): CardSpec => ({
  key: 'k',
  role: 'info',
  title: safe('Test running'),
  body: [],
  buttons: [],
  ...over,
});

const button = (id: string, label: string, over: Partial<ButtonSpec> = {}): ButtonSpec => ({
  id,
  label: safe(label),
  action: { kind: 'pane', tab: 'run' },
  ...over,
});

const num$ = (value: number | null, format: Num['format'], more: Partial<Num> = {}): Num => ({
  value,
  format,
  ...more,
});

describe('tier: one function of the width', () => {
  it('draws compact under 50, narrow to 59, standard to 99, wide from 100', () => {
    expect(
      [39, 40, 49, 50, 59, 60, 77, 99, 100, 120].map((width) => [width, tierOf(width)]),
    ).toEqual([
      [39, 'compact'],
      [40, 'compact'],
      [49, 'compact'],
      [50, 'narrow'],
      [59, 'narrow'],
      [60, 'standard'],
      [77, 'standard'],
      [99, 'standard'],
      [100, 'wide'],
      [120, 'wide'],
    ]);
  });

  it('is what the story puts in the context, and the compact form follows it (VS Code: always)', () => {
    const deck = seeded([card()]);
    const base = { locale: 'en', place: 'band', now: NOW, autoFocus: true } as const;
    for (const [surface, width, compact] of [
      ['terminal', 49, true],
      ['terminal', 50, false],
      ['desktop', 40, true],
      ['vscode', 120, true],
    ] as const) {
      const made = contextOf(deck, deck.cards[0] as CardSpec, { ...base, surface, width });
      expect(made.tier, `${surface} ${String(width)}`).toBe(tierOf(width));
      expect(made.compact, `${surface} ${String(width)}`).toBe(compact);
    }
  });
});

describe('1 · no row is wider than the card, in any state', () => {
  for (const locale of LOCALES) {
    for (const { id, deck } of decks(locale)) {
      it(`${id} · ${locale}`, () => {
        for (const width of WIDTHS) {
          for (const place of ['band', 'chat'] as const satisfies readonly Place[]) {
            for (const expanded of [false, true]) {
              for (const cardSpec of deck.cards) {
                const first = cardSpec.buttons[0]?.id;
                const tree = componentTree(
                  cardSpec,
                  ctx({
                    locale,
                    width,
                    place,
                    expanded,
                    busy: first === undefined ? [] : [first],
                    position: { index: 0, total: deck.cards.length },
                  }),
                );
                for (const line of layoutLines(tree, width)) {
                  expect(
                    visibleWidth(line),
                    `${cardSpec.key} ${String(width)} ${place} ${String(expanded)}: ${line}`,
                  ).toBe(width);
                }
              }
            }
          }
        }
      });
    }
  }
});

describe('2 · the right side of the title row and of the context row ends at the right edge', () => {
  const meta = {
    context: [safe('Checkout as a guest'), safe('qa')],
    id: { text: safe('e-3f9a12c4'), cut: 'never' as const },
  };

  for (const width of WIDTHS) {
    it(`at ${String(width)} columns: the count, the time and the handle are flush right`, () => {
      const counted = body(card({ meta: { ...meta, count: safe('3 fields') } }), width);
      expect(counted[0]?.endsWith('3 fields')).toBe(true);
      expect(counted.find((line) => line.includes('e-3f9a12c4'))?.endsWith('e-3f9a12c4')).toBe(
        true,
      );

      const timed = body(card({ meta: { ...meta, at: NOW - 7 * MINUTE } }), width);
      const last = timed[0] ?? '';
      expect(last.endsWith(' ')).toBe(false);
      expect(visibleWidth(last)).toBe(width - 4);
      expect(last).toMatch(/\d+ min(?: ago)?$/u);
    });
  }
});

describe('3 · the right side of the title row is never cut: the title gives way', () => {
  it('cuts an 80-character title, keeps the icon and the whole time', () => {
    const long = card({
      title: safe('A title that goes on and on, '.repeat(5)),
      meta: { at: NOW - 7 * MINUTE },
    });
    for (const width of WIDTHS) {
      const [head] = body(long, width);
      expect(head?.startsWith(ROLE_ICON.info), String(width)).toBe(true);
      expect(head?.includes('…'), String(width)).toBe(true);
      expect(head, String(width)).toMatch(/\d+ min(?: ago)?$/u);
    }
  });

  it('takes the shorter form of the time before it cuts the title', () => {
    const title = safe('A test that is still running');
    const at = NOW - 7 * MINUTE;
    const wide = body(card({ title, meta: { at, atLabel: 'start' } }), 77)[0];
    expect(wide).toContain('started 7 min ago');
    const tight = body(card({ title, meta: { at, atLabel: 'start' } }), 40)[0] ?? '';
    expect(tight).toContain('A test that is still running');
    expect(tight).not.toContain('started');
    expect(tight).not.toContain('ago');
    expect(tight.endsWith('7 min')).toBe(true);
  });
});

describe('4 · the grid: pairs per row by the width, the values flush right in their column', () => {
  const pairs = [
    { label: safe('rate'), value: num$(1284, 'rate') },
    { label: safe('p95'), value: num$(412, 'ms') },
    { label: safe('total'), value: num$(770_400, 'int') },
    { label: safe('errors'), value: num$(0.6, 'pct') },
    { label: safe('time'), value: num$(600, 'clock') },
    { label: safe('users'), value: num$(5, 'int') },
  ];
  const shown = ['1,284', '412 ms', '770,400', '0.6%', '10:00', '5'];
  const grid = card({ body: [{ kind: 'grid', pairs }] });

  for (const [width, perRow] of [
    [40, 2],
    [50, 2],
    [60, 3],
    [77, 3],
    [99, 3],
    [100, 4],
    [120, 4],
  ] as const) {
    it(`${String(perRow)} pairs to a row at ${String(width)} columns, the columns line up`, () => {
      const lines = body(grid, width);
      const rows = Array.from({ length: Math.ceil(pairs.length / perRow) }, (_, index) => {
        const first = pairs[index * perRow]?.label ?? '';
        return lines.find((line) => line.startsWith(first)) ?? '';
      });
      expect(rows.every((row) => row !== '')).toBe(true);
      // The first row holds `perRow` labels and not the next one.
      expect(pairs.slice(0, perRow).every((pair) => rows[0]?.includes(pair.label))).toBe(true);
      const next = pairs[perRow];
      if (next !== undefined) expect(rows[0]?.includes(next.label)).toBe(false);
      // The right edge of the value of one column is the same in every row.
      for (let column = 0; column < perRow; column += 1) {
        const edges = rows.flatMap((row, index) => {
          const at = index * perRow + column;
          const label = pairs[at]?.label;
          const value = shown[at];
          if (label === undefined || value === undefined) return [];
          const from = row.indexOf(label);
          return [row.indexOf(value, from) + value.length];
        });
        expect(new Set(edges).size, `column ${String(column)}: ${edges.join(',')}`).toBe(1);
      }
    });
  }
});

describe('5 · nothing is aligned with spaces', () => {
  for (const locale of LOCALES) {
    it(`no text of any card holds two spaces in a row (${locale})`, () => {
      for (const { id, deck } of decks(locale)) {
        for (const cardSpec of deck.cards) {
          for (const width of [40, 77, 120]) {
            for (const item of textsOf(
              componentTree(
                cardSpec,
                ctx({ locale, width, expanded: true, position: { index: 0, total: 2 } }),
              ),
            )) {
              expect(item.content, `${id}/${cardSpec.key}`).not.toMatch(/ {2}/u);
            }
          }
        }
      }
    });
  }
});

describe('6 · chips: short labels, then a second row, never overflow', () => {
  const chips = card({
    body: [
      {
        kind: 'stats',
        chips: [
          { label: safe('requests/s'), short: safe('/s'), value: num$(1284, 'rate') },
          { label: safe('p95'), value: num$(910, 'ms', { approx: true }) },
          { label: safe('errors'), short: safe('err.'), value: num$(0.6, 'pct') },
        ],
      },
    ],
  });

  it('uses the full labels when they fit', () => {
    const line = body(chips, 77).find((item) => item.includes('p95')) ?? '';
    expect(line).toContain('requests/s 1,284');
    expect(line).toContain('p95 ≈910 ms');
    expect(line).toContain('errors 0.6%');
  });

  it('takes the short labels at 40 columns with a four-digit rate', () => {
    const line = body(chips, 40).find((item) => item.includes('p95')) ?? '';
    expect(line).toContain('/s 1,284');
    expect(line).not.toContain('requests/s');
    expect(line).toContain('p95 ≈910 ms');
  });

  it('wraps to a second row when even the short labels do not fit', () => {
    const many = card({
      body: [
        {
          kind: 'stats',
          chips: ['alpha', 'bravo', 'charlie', 'delta', 'echo'].map((label) => ({
            label: safe(label),
            value: num$(123_456, 'int'),
          })),
        },
      ],
    });
    const lines = body(many, 40);
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of layoutLines(componentTree(many, ctx({ width: 40 })), 40)) {
      expect(visibleWidth(line)).toBe(40);
    }
  });
});

describe('7 · the footer: one row from 60 columns, the main and the closing button always there', () => {
  const buttons = [
    button('ask', 'Ask Claude', { rank: 'primary', tone: 'primary' }),
    button('report', 'Report'),
    button('compare', 'Compare with the baseline run'),
    button('others', 'Other runs…'),
    button('close', 'Close', { rank: 'closing' }),
  ];
  const queued = (width: number, over: Partial<RenderContext> = {}): string[] =>
    body(card({ buttons }), width, { position: { index: 0, total: 3 }, ...over });
  const rowOf = (lines: string[], label: string): number =>
    lines.findIndex((line) => line.includes(`[ ${label} ]`));

  it('puts everything on one row when it fits, the counter at the right edge', () => {
    const lines = queued(120);
    expect(lines.filter((line) => line.includes('[ ')).length).toBe(1);
    expect(lines.at(-1)).toMatch(/^\[ Ask Claude \] \[ Report \] .* \[ Close \] +‹ 1\/3 ›$/u);
  });

  it('moves what does not fit behind "More…", from the end of the list, at 77 columns', () => {
    const lines = queued(77);
    const rows = lines.filter((line) => line.includes('[ '));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('[ Ask Claude ]');
    expect(rows[0]).toContain('[ More… ]');
    expect(rows[0]).toContain('[ Close ]');
    expect(rows[0]).not.toContain('Other runs');
    // The counter stands in the last row of buttons, not in a row of its own.
    expect(rows[0]?.endsWith('‹ 1/3 ›')).toBe(true);
    expect(lines.at(-1)).toBe(rows[0]);
  });

  it('keeps the order: the main one first, "More…" before the closing one', () => {
    const [row] = queued(77).filter((line) => line.includes('[ '));
    const order = ['Ask Claude', 'More…', 'Close'].map(
      (label) => row?.indexOf(`[ ${label} ]`) ?? -1,
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBe(0);
  });

  it('shows the rest of the buttons in a row of their own once the card is open', () => {
    const closed = queued(77);
    expect(closed.join('\n')).not.toContain('Other runs');
    const open = queued(77, { expanded: true });
    expect(open.join('\n')).toContain('[ Other runs… ]');
    expect(rowOf(open, 'Other runs…')).toBeGreaterThan(rowOf(open, 'Ask Claude'));
  });

  it('takes the short label of a button before it moves it', () => {
    const tight = card({
      buttons: [
        button('a', 'Open the report', { rank: 'primary', tone: 'primary' }),
        button('b', 'Compare with the baseline run', { short: safe('Baseline') }),
        button('c', 'Close', { rank: 'closing' }),
      ],
    });
    const lines = body(tight, 60);
    expect(lines.at(-1)).toContain('[ Baseline ]');
    expect(lines.join('\n')).not.toContain('More…');
  });

  it('allows two rows under 60 columns, the counter in the last', () => {
    const lines = queued(40);
    const rows = lines.filter((line) => line.includes('[ ') || line.includes('1/3'));
    expect(rows.length).toBeLessThanOrEqual(2);
    expect(rows.at(-1)).toContain('1/3');
    expect(lines.join('\n')).toContain('[ Ask Claude ]');
    expect(lines.join('\n')).toContain('[ Close ]');
  });
});

describe('8 · the height: 8 rows at 77 (9 with a list to choose from), 10 at 40', () => {
  for (const locale of LOCALES) {
    it(`every card of every data set (${locale})`, () => {
      for (const { id, deck } of decks(locale)) {
        for (const cardSpec of deck.cards) {
          const listed = cardSpec.body.some((block) => block.kind === 'choice');
          for (const [width, limit] of [
            [77, listed ? 9 : 8],
            [40, 10],
          ] as const) {
            const rows = body(cardSpec, width, {
              locale,
              position: { index: 0, total: deck.cards.length },
            }).length;
            expect(rows, `${id}/${cardSpec.key} ${String(width)}`).toBeLessThanOrEqual(limit);
          }
        }
      }
    });
  }
});

describe('9 · the handle of a run is never cut', () => {
  const run = (context: string[]): CardSpec =>
    card({
      meta: {
        context: context.map((part) => safe(part)),
        id: { text: safe('e-3f9a12c4'), cut: 'never' },
      },
    });

  it('is whole at every width', () => {
    for (const width of WIDTHS) {
      expect(body(run(['Checkout as a guest', 'qa']), width).join('\n')).toContain('e-3f9a12c4');
    }
  });

  it('has a row of its own when the context leaves it no room', () => {
    const lines = body(run(['Checkout as a guest', 'an-environment-with-a-long-name']), 40);
    const at = lines.findIndex((line) => line.includes('e-3f9a12c4'));
    expect(lines[at]?.trim()).toBe('e-3f9a12c4');
    expect(lines[at]?.endsWith('e-3f9a12c4')).toBe(true);
    expect(at).toBeGreaterThan(0);
  });
});

describe('10 · the id of an operation is cut in the middle', () => {
  it('keeps the start of the kind and the last 8 characters, within the room', () => {
    const id = 'scenario_generation:7c1e9a40';
    for (const room of [14, 16, 22, 26]) {
      const cut = middle(id, room);
      expect(visibleWidth(cut), String(room)).toBeLessThanOrEqual(room);
      expect(cut.endsWith('7c1e9a40')).toBe(true);
      expect(cut.startsWith('scen')).toBe(true);
      expect(cut).toContain('…');
    }
    expect(middle(id, 40)).toBe(id);
    expect(middle(id, 22)).toBe('scenario_gen…:7c1e9a40');
  });

  it('is what a card shows at 40 columns', () => {
    const lines = body(
      card({
        meta: { id: { text: safe('scenario_generation:7c1e9a40'), cut: 'middle' } },
      }),
      40,
    );
    expect(lines.some((line) => line.endsWith('scenario_gen…:7c1e9a40'))).toBe(true);
    // The id of an operation is drawn at most 22 columns wide, at any width of the card.
    expect(
      body(
        card({ meta: { id: { text: safe('scenario_generation:7c1e9a40'), cut: 'middle' } } }),
        120,
      ).join('\n'),
    ).toContain('scenario_gen…:7c1e9a40');
  });
});

describe('11 · the environment and the protected mark are not cut; the name of the target is', () => {
  const protectedEnv = card({
    meta: {
      context: [safe('Checkout as a guest with a very long name of the target'), safe('qa')],
      protectedEnv: true,
      id: { text: safe('e-3f9a12c4'), cut: 'never' },
    },
  });

  it('keeps ` · qa ⚠` whole and cuts the target before it', () => {
    for (const width of [40, 50, 77]) {
      const row = body(protectedEnv, width)[1] ?? '';
      expect(row, String(width)).toContain(' · qa ⚠');
      expect(row, String(width)).toMatch(/…(?: · qa ⚠)/u);
    }
  });

  it('writes "⚠ protected" in full when there is room, "⚠" alone when there is not', () => {
    const short = card({
      meta: { context: [safe('Checkout'), safe('qa')], protectedEnv: true },
    });
    expect(body(short, 77)[1]).toContain('qa ⚠ protected');
    const crowded = card({
      meta: {
        context: [safe('Checkout as a guest'), safe('qa')],
        protectedEnv: true,
        id: { text: safe('e-3f9a12c4'), cut: 'never' },
      },
    });
    const row = body(crowded, 40)[1] ?? '';
    expect(row).toContain('qa ⚠');
    expect(row).not.toContain('protected');
  });
});

describe('12 · a cut title ends with … and keeps the icon', () => {
  it('at every width', () => {
    const long = card({
      role: 'failure',
      title: safe('Failed: ' + 'generation of scenarios '.repeat(8)),
    });
    for (const width of WIDTHS) {
      const [head] = body(long, width);
      expect(head?.startsWith(ROLE_ICON.failure)).toBe(true);
      expect(head?.trimEnd().endsWith('…')).toBe(true);
    }
  });
});

describe('13 · numbers are written by the primitives of the server views', () => {
  it('uses the thousands separator and the decimal mark of the language', () => {
    expect(formatNum(num$(1284, 'rate'), 'pl')).toBe(num(1284, 'pl'));
    expect(formatNum(num$(1284, 'rate'), 'en')).toBe('1,284');
    expect(formatNum(num$(770_400, 'int'), 'pl')).toBe(num(770_400, 'pl'));
    expect(num(770_400, 'pl')).toContain(' ');
    expect(formatNum(num$(0.6, 'pct'), 'pl')).toBe(percent(0.6, 1, 'pl'));
    expect(formatNum(num$(0.6, 'pct'), 'pl')).toBe('0,6%');
    expect(formatNum(num$(0.6, 'pct'), 'en')).toBe('0.6%');
    expect(formatNum(num$(42.5, 'rate'), 'pl')).toBe(decimal(42.5, 1, 'pl'));
  });

  it('draws them with those characters on the card', () => {
    const grid = card({
      body: [{ kind: 'grid', pairs: [{ label: safe('rate'), value: num$(1284, 'rate') }] }],
    });
    expect(body(grid, 77, { locale: 'pl' }).join('\n')).toContain(`1${' '}284`);
    expect(body(grid, 77, { locale: 'en' }).join('\n')).toContain('1,284');
  });
});

describe('14 · a fixed number of decimals by kind; no value is a dash and a question mark', () => {
  it('follows the table of the design', () => {
    const at = (value: number | null, format: Num['format']): string =>
      formatNum(num$(value, format), 'pl');
    expect([at(1284, 'rate'), at(42.5, 'rate'), at(0, 'rate'), at(100, 'rate')]).toEqual([
      num(1284, 'pl'),
      '42,5',
      '0',
      '100',
    ]);
    expect([at(412, 'ms'), at(12_400, 'ms')]).toEqual(['412 ms', '12,4 s']);
    expect([at(0.6, 'pct'), at(2.4, 'pct'), at(0, 'pct'), at(0.04, 'pct')]).toEqual([
      '0,6%',
      '2,4%',
      '0%',
      '<0,1%',
    ]);
    expect([at(770_400, 'int'), at(1_200_000, 'int')]).toEqual([num(770_400, 'pl'), '1,2 mln']);
    expect([at(400, 'clock'), at(3730, 'clock')]).toEqual(['6:40', '1:02:10']);
    expect(at(null, 'ms')).toBe('—');
  });

  it('marks a missing value with ?, not with ✓ or ✗', () => {
    const table = card({
      body: [
        {
          kind: 'table',
          columns: [
            { align: 'left', max: 10 },
            { align: 'right', max: 12 },
            { align: 'left', max: 2 },
          ],
          rows: [[safe('errors'), num$(null, 'pct'), { sign: 'unknown' }]],
        },
      ],
    });
    const row = body(table, 77).find((line) => line.startsWith('errors')) ?? '';
    expect(row).toContain('—');
    expect(row).toContain('?');
    expect(row).not.toMatch(/[✓✗]/u);
  });
});

describe('15 · an approximation is written ≈412 ms', () => {
  it('puts the sign at the number, without a space', () => {
    expect(formatNum(num$(412, 'ms', { approx: true }), 'pl')).toBe('≈412 ms');
    expect(formatNum(num$(0.6, 'pct', { approx: true }), 'en')).toBe('≈0.6%');
  });
});

describe('16 · one badge in reverse video and at most two bold runs on a card', () => {
  for (const locale of LOCALES) {
    it(`every card of every data set (${locale})`, () => {
      for (const { id, deck } of decks(locale)) {
        for (const cardSpec of deck.cards) {
          for (const width of [40, 77, 120]) {
            const tree = componentTree(
              cardSpec,
              ctx({ locale, width, expanded: true, position: { index: 0, total: 3 } }),
            );
            const texts = textsOf(tree);
            const where = `${id}/${cardSpec.key} ${String(width)}`;
            expect(
              texts.filter((item) => item.props['inverse'] === true).length,
              where,
            ).toBeLessThanOrEqual(1);
            expect(
              texts.filter((item) => item.props['bold'] === true).length,
              where,
            ).toBeLessThanOrEqual(2);
          }
        }
      }
    });
  }

  it('draws the result as the badge of the status block, with room around the words', () => {
    const lines = body(
      card({
        body: [
          { kind: 'status', badge: safe('SLA not met'), tone: 'failure', aside: safe('2 of 4 ✗') },
        ],
      }),
      77,
    );
    expect(lines.find((line) => line.includes('SLA not met'))).toMatch(
      /^⟦SLA not met⟧ +2 of 4 ✗$/u,
    );
  });
});

describe('17 · a value is never dim', () => {
  it('draws the numbers of the chips, the grid and the table in the plain colour', () => {
    const rich = card({
      body: [
        { kind: 'stats', chips: [{ label: safe('rate'), value: num$(1284, 'rate') }] },
        {
          kind: 'grid',
          pairs: [
            { label: safe('p95'), value: num$(412, 'ms') },
            { label: safe('text'), value: safe('plain value') },
          ],
        },
        {
          kind: 'table',
          columns: [
            { align: 'left', max: 8, dim: true },
            { align: 'right', max: 12 },
          ],
          rows: [[safe('errors'), num$(2.4, 'pct')]],
        },
      ],
    });
    for (const locale of LOCALES) {
      const texts = textsOf(componentTree(rich, ctx({ locale })));
      const values = ['1,284', '1 284', '412 ms', 'plain value', '2.4%', '2,4%'];
      const found = texts.filter((item) => values.includes(item.content));
      expect(found.length).toBeGreaterThanOrEqual(4);
      for (const item of found) expect(item.props['dimColor'], item.content).toBeUndefined();
      // The labels are the dim ones.
      for (const label of ['rate', 'p95', 'text', 'errors']) {
        expect(texts.find((item) => item.content === label)?.props['dimColor'], label).toBe(true);
      }
    }
  });
});

describe('18 · nothing is told by the colour alone', () => {
  it('has the icon of the role first on the card and a sign at every threshold', () => {
    for (const role of ['success', 'failure', 'warning', 'info', 'neutral'] as const) {
      expect(body(card({ role }), 77)[0]?.startsWith(ROLE_ICON[role])).toBe(true);
    }
    const lines = data('k2-unmet', 'pl').cards.flatMap((item) => body(item, 77, { locale: 'pl' }));
    const text = lines.join('\n');
    expect(text).toContain('✗');
    expect(text).toContain('✓');
    // Every threshold row ends with a sign.
    const rows = lines.filter((line) => /próg/u.test(line));
    expect(rows.length).toBeGreaterThanOrEqual(3);
    for (const row of rows) expect(row).toMatch(/[✓✗?]/u);
  });

  it('puts a role colour only on an icon, a title, a rule, a badge or a sign', () => {
    for (const { id, deck } of decks('pl')) {
      for (const cardSpec of deck.cards) {
        const tree = componentTree(cardSpec, ctx({ locale: 'pl', expanded: true }));
        for (const item of textsOf(tree)) {
          if (item.props['color'] === undefined) continue;
          const content = item.content.trim();
          const ok =
            /^[✓✗⚠ℹ•⊘?]/u.test(content) ||
            /^─+$/u.test(content) ||
            item.props['inverse'] === true ||
            content === '…';
          expect(ok, `${id}/${cardSpec.key}: ${content}`).toBe(true);
        }
      }
    }
  });
});

describe('19 · only the keys of the theme are colours', () => {
  it('in every text and frame of every card', () => {
    for (const { id, deck } of decks('pl')) {
      for (const cardSpec of deck.cards) {
        for (const width of [40, 77]) {
          for (const item of walk(componentTree(cardSpec, ctx({ width, expanded: true })))) {
            const colour =
              item.type === 'Text'
                ? item.props.color
                : item.type === 'Box'
                  ? item.props.borderColor
                  : undefined;
            if (colour !== undefined) expect(THEME_KEYS, `${id}: ${colour}`).toContain(colour);
          }
        }
      }
    }
  });
});

describe('20 · the buttons: the main one first and focused, a disabled one marked, busy stops the rest', () => {
  const buttons = [
    button('close', 'Close', { rank: 'closing', action: { kind: 'dismiss' } }),
    button('go', 'Run', { tone: 'primary' }),
    button('off', 'Compare', { disabled: { reason: safe('Pick a run first') } }),
    button('other', 'Report'),
  ];

  it('orders the main one first and the closing one last, whatever the order of the spec', () => {
    const drawn = buttonsOf(componentTree(card({ buttons }), ctx({ width: 120 })))
      .filter((item) => !item.id.startsWith('@'))
      .map((item) => item.id);
    expect(drawn).toEqual(['go', 'off', 'other', 'close']);
  });

  it('gives the ring to the main button', () => {
    const [first] = buttonsOf(componentTree(card({ buttons }), ctx({ width: 120 })));
    expect(first?.id).toBe('go');
    expect(first?.autoFocus).toBe(true);
  });

  it('marks a disabled one with ⊘ and dim', () => {
    const off = buttonsOf(componentTree(card({ buttons }), ctx({ width: 120 }))).find(
      (item) => item.id === 'off',
    );
    expect(off?.label).toBe('Compare ⊘');
    expect(off?.dimColor).toBe(true);
  });

  it('dims every other button while one runs, and shows the running one as "label …"', () => {
    const tree = componentTree(card({ buttons }), ctx({ width: 120, busy: ['go'] }));
    const all = buttonsOf(tree);
    expect(all.find((item) => item.id === 'go')?.label).toBe('Run …');
    for (const item of all) expect(item.dimColor, item.id).toBe(true);
  });
});

describe('21 · the reason a main button is off stands right in the footer', () => {
  it('is on the row of the buttons, not in a row of its own', () => {
    for (const locale of LOCALES) {
      const [runs] = data('k10-runs', locale).cards;
      for (const width of [77, 120]) {
        const lines = body(runs as CardSpec, width, { locale });
        const row = lines.find((line) => line.includes('⊘')) ?? '';
        const reason = locale === 'pl' ? 'zaznacz jeszcze 1' : 'pick 1 more';
        expect(row, `${locale} ${String(width)}`).toContain(reason);
        expect(row.endsWith(reason)).toBe(true);
        expect(lines.filter((line) => line.includes(reason))).toHaveLength(1);
      }
    }
  });
});

describe('the queue counter carries the icon of the most urgent card that waits', () => {
  it('draws ‹ 1/2 ✗ › in the footer, and no line of its own for it', () => {
    const deck = data('k1-running', 'pl');
    const [running] = deck.cards;
    const lines = body(running as CardSpec, 77, {
      locale: 'pl',
      position: { index: 0, total: 2, urgent: 'failure' },
    });
    expect(lines.at(-1)).toMatch(/\[ Zatrzymaj test \] \[ Ukryj \] +‹ 1\/2 ✗ ›$/u);
    expect(lines.join('\n')).not.toContain('w kolejce');
  });

  it('comes from the deck: the story names the role of the most urgent waiting card', () => {
    const deck = data('k1-running', 'pl');
    const made = contextOf(deck, deck.cards[0] as CardSpec, {
      locale: 'pl',
      width: 77,
      surface: 'terminal',
      place: 'band',
      now: NOW,
    });
    expect(made.position.urgent).toBe('failure');
    expect(made.position.total).toBe(2);
  });

  it('drops the arrows before it drops the icon when the row is short', () => {
    const lines = body(
      card({
        buttons: [
          button('a', 'Stop the test', { tone: 'primary' }),
          button('b', 'Hide', { rank: 'closing' }),
        ],
      }),
      40,
      { position: { index: 0, total: 2, urgent: 'failure' } },
    );
    expect(lines.at(-1)).toMatch(/1\/2 ✗/u);
  });
});

describe('the owner’s decisions', () => {
  it('K1 says how long is left, and falls back to when it started', () => {
    const left = data('k1-running', 'pl').cards[0] as CardSpec;
    expect(body(left, 77, { locale: 'pl' })[0]).toMatch(/^ℹ Test trwa +zostało 3:20$/u);
    const unknown = data('k1-no-duration', 'pl').cards[0] as CardSpec;
    expect(body(unknown, 77, { locale: 'pl' })[0]).toMatch(/^ℹ Test trwa +start 7 min temu$/u);
  });

  it('closes with a button of the footer, never a × in a corner', () => {
    for (const { deck } of decks('pl')) {
      for (const cardSpec of deck.cards) {
        for (const line of body(cardSpec, 77, { locale: 'pl' })) {
          expect(line).not.toMatch(/×/u);
        }
      }
    }
  });

  it('shows the compact form of one row at 49 columns, the full card at 50', () => {
    const deck = data('k2-unmet', 'pl');
    const cardSpec = deck.cards[0] as CardSpec;
    const base = { locale: 'pl', surface: 'terminal', place: 'band', now: NOW } as const;
    const at = (width: number): number =>
      layoutLines(story.render(deck, cardSpec, { ...base, width }), width).length;
    expect(at(49)).toBe(1);
    expect(at(50)).toBeGreaterThan(4);
  });
});

describe('a mark of a threshold stands in a cell of its own', () => {
  it('keeps the values of the rows above and below where they are', () => {
    const grid = card({
      body: [
        {
          kind: 'grid',
          perRow: 1,
          pairs: [
            { label: safe('p95'), value: num$(912, 'ms', { mark: 'bad' }) },
            { label: safe('rate'), value: num$(1284, 'rate', { mark: 'ok' }) },
            { label: safe('users'), value: num$(5, 'int') },
          ],
        },
      ],
    });
    const lines = body(grid, 77);
    const edges = ['p95', 'rate', 'users'].map((label) => {
      const line = lines.find((item) => item.startsWith(label)) ?? '';
      const value = /\d[\d,]*(?: ms)?/u.exec(line.slice(label.length))?.[0] ?? '';
      return line.indexOf(value, label.length) + value.length;
    });
    expect(new Set(edges).size).toBe(1);
    expect(lines.find((item) => item.startsWith('p95'))?.trimEnd()).toMatch(/912 ms ✗$/u);
    expect(lines.find((item) => item.startsWith('rate'))?.trimEnd()).toMatch(/1,284 ✓$/u);
  });
});

describe('a card comes back whole from storage', () => {
  for (const locale of LOCALES) {
    it(`every card of every data set survives JSON and the sieve (${locale})`, () => {
      for (const { id, deck } of decks(locale)) {
        for (const cardSpec of deck.cards) {
          const back = reviveCard(JSON.parse(JSON.stringify(cardSpec)) as unknown);
          expect(back, `${id}/${cardSpec.key}`).toEqual(cardSpec);
        }
      }
    });
  }

  it('refuses a block of a kind it does not know and a number of a format it does not know', () => {
    const made = card({ body: [{ kind: 'line', text: safe('x') }] });
    const json = JSON.parse(JSON.stringify(made)) as { body: unknown[] };
    expect(reviveCard({ ...json, body: [{ kind: 'sparkles' }] })).toBeUndefined();
    expect(
      reviveCard({
        ...json,
        body: [{ kind: 'grid', pairs: [{ label: 'a', value: { value: 1, format: 'furlongs' } }] }],
      }),
    ).toBeUndefined();
  });
});
