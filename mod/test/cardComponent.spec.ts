// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The reusable card component of the gallery (mod/src/card): a pure view over a `CardSpec`.
// For every card of every data set, language, surface, width (40, 77, 120) and place (band, pane,
// chat, gallery): the role icon and the colour of the role, a rule iff there is a title, the meta
// line, the key-value rows, the details, every button in the order given with the state it is in
// (disabled, in progress), the queue navigation, a compact form of one line, no line wider than the
// band, no secret.
import { describe, expect, it } from 'vitest';

import { visibleWidth } from '../../mcp/src/render/primitives.js';
import { STORIES, storyById } from '../stories/catalog.js';
import { seeded, type Deck } from '../src/card/deck.js';
import { safe } from '../src/card/safe.js';
import { layoutLines, measure } from '../src/card/layout.js';
import { componentTexts } from '../stories/component/texts.js';
import {
  ROLE_COLOUR,
  ROLE_ICON,
  TONE_COLOUR,
  tierOf,
  type CardRole,
  allButtons,
  type CardSpec,
  type ComponentButton,
  type ComponentNode,
  type Place,
  type RenderContext,
} from '../src/card/types.js';
import { componentTree, RULE } from '../src/card/view.js';

const CANARY = 'CANARY-SECRET-7f3a';
const NOW = 1_700_000_000_000;
const WIDTHS = [40, 77, 120] as const;
const LOCALES = ['en', 'pl'] as const;
const SURFACES = ['terminal', 'desktop', 'vscode'] as const;
const PLACES: readonly Place[] = ['band', 'pane', 'chat', 'gallery'];
const ROLES: readonly CardRole[] = ['success', 'failure', 'warning', 'info', 'neutral'];
/** Rows a collapsed card may take, frame included: the band is shared with the rows of other plugins. */
const MAX_ROWS = 14;
/** What a card the person opened may take. */
const MAX_ROWS_OPEN = 20;

const story = storyById('card-component');
if (story === undefined) throw new Error('the catalog has no card-component story');

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  locale: 'en',
  width: 77,
  tier: tierOf(over.width ?? 77),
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
});

function* walk(node: ComponentNode): Generator<ComponentNode> {
  yield node;
  if (node.type === 'Box') for (const child of node.children) yield* walk(child);
}

/** Columns a node needs on one line (the layout of `layout.ts`). */
const widthOf = measure;

function rowsOf(node: ComponentNode): number {
  if (node.type !== 'Box') return 1;
  const parts = node.children.map(rowsOf);
  const inner =
    node.props.flexDirection === 'row' ? Math.max(1, ...parts) : parts.reduce((s, r) => s + r, 0);
  return inner + (node.props.borderStyle === undefined ? 0 : 2);
}

const buttonsOf = (node: ComponentNode): ComponentButton[] =>
  [...walk(node)].flatMap((item) => (item.type === 'Button' ? [item] : []));

/** The buttons of the spec, not the built-in ones (`@prev`, `@next`, `@more`). */
const specButtons = (node: ComponentNode): ComponentButton[] =>
  buttonsOf(node).filter((item) => !item.id.startsWith('@'));

const textsOf = (node: ComponentNode): string[] =>
  [...walk(node)].flatMap((item) => (item.type === 'Text' ? [item.children.join('')] : []));

/** The inside of the card as lines of text at `width` (the frame cut off). */
const body = (card: CardSpec, width: number, over: Partial<RenderContext> = {}): string[] =>
  layoutLines(componentTree(card, ctx({ width, ...over })), width)
    .slice(1, -1)
    .map((line) => line.slice(2, -2).trimEnd());

/** Every colour the tree names: the border, the texts, and the tone of the buttons. */
function coloursOf(node: ComponentNode): string[] {
  return [...walk(node)].flatMap((item) => {
    if (item.type === 'Text') return item.props.color === undefined ? [] : [item.props.color];
    if (item.type === 'Box')
      return item.props.borderColor === undefined ? [] : [item.props.borderColor];
    return item.tone === undefined
      ? []
      : [TONE_COLOUR[item.tone]].flatMap((c) => (c === undefined ? [] : [c]));
  });
}

/** Buttons that change the state of the deck: a card in the conversation is a record, it has none. */
const STATEFUL = new Set(['expand', 'dismiss', 'snooze']);

const decks = (locale: 'en' | 'pl'): { id: string; deck: Deck }[] =>
  story.datasets.map((set) => ({ id: set.id, deck: set.build(locale, NOW) }));

describe('the card component story', () => {
  it('is the only element of the catalog, with the asked data sets', () => {
    expect(STORIES.map((item) => item.id)).toEqual(['card-component']);
    expect(story.site).toBe('AbovePrompt');
    const ids = story.datasets.map((set) => set.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'test-passed',
        'test-failed',
        'operation-failed',
        'check-repair',
        'old-docs',
        'uncertain-fields',
        'no-title',
        'one-button',
        'six-buttons',
        'long-title',
        'secret-masked',
        'narrow-40',
      ]),
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(story.datasets.find((set) => set.id === 'narrow-40')?.columns).toBe(40);
  });

  it('covers every role', () => {
    const roles = new Set(decks('en').flatMap(({ deck }) => deck.cards.map((card) => card.role)));
    for (const role of ROLES) expect(roles, role).toContain(role);
  });

  it('maps each role to its own theme colour and its own icon', () => {
    expect(new Set(Object.values(ROLE_COLOUR)).size).toBe(ROLES.length);
    for (const colour of Object.values(ROLE_COLOUR)) {
      expect(['success', 'error', 'warning', 'suggestion', 'inactive']).toContain(colour);
    }
    expect(ROLE_ICON.success).toBe('✓');
    expect(ROLE_ICON.failure).toBe('✗');
    expect(ROLE_ICON.warning).toBe('⚠');
    expect(ROLE_ICON.info).toBe('ℹ');
    expect(Object.values(ROLE_ICON).every((icon) => visibleWidth(icon) === 1)).toBe(true);
  });
});

describe('every card of every data set, language, surface, width and place (full form)', () => {
  for (const locale of LOCALES) {
    for (const { id, deck } of decks(locale)) {
      for (const card of deck.cards) {
        for (const surface of SURFACES) {
          for (const width of WIDTHS) {
            for (const place of PLACES) {
              it(`${id}/${card.key} · ${locale} · ${surface} · ${String(width)} · ${place}`, () => {
                const tree = componentTree(
                  card,
                  ctx({
                    locale,
                    surface,
                    width,
                    place,
                    position: { index: 0, total: deck.cards.length },
                  }),
                );
                const room = width - 4;

                // The frame is the colour of the role.
                expect(tree.props.borderStyle).toBe('round');
                expect(tree.props.borderColor).toBe(ROLE_COLOUR[card.role]);

                // The icon of the role stands first, so the card reads without colour.
                const lines = textsOf(tree);
                expect(lines[0]?.startsWith(ROLE_ICON[card.role])).toBe(true);

                // A title is set off from the body by a rule, and only a title is.
                const rules = lines.filter((line) => /^─+$/u.test(line));
                if (card.title === undefined) {
                  expect(rules).toEqual([]);
                } else {
                  expect(rules).toHaveLength(1);
                  expect(lines.indexOf(rules[0] ?? '')).toBeGreaterThanOrEqual(1);
                  expect(lines[0]).toContain(card.title.slice(0, 8));
                  expect([...(rules[0] ?? '')].every((ch) => ch === RULE)).toBe(true);
                  expect(visibleWidth(rules[0] ?? '')).toBe(room);
                }

                // The buttons of the spec are drawn each under its own key and once; what does not fit
                // is behind "More…" (the layout tests say which). The main one comes first, the closing
                // one last, and a card in the conversation drops those that change the state of the deck.
                const shown = card.buttons.filter(
                  (item) => place !== 'chat' || !STATEFUL.has(item.action.kind),
                );
                const own = new Set(allButtons(card).map((item) => item.id));
                const buttons = specButtons(tree);
                for (const item of buttons) expect(own.has(item.id), item.id).toBe(true);
                expect(new Set(buttons.map((item) => item.id)).size).toBe(buttons.length);
                const all = buttonsOf(tree);
                expect(new Set(all.map((item) => item.key)).size).toBe(all.length);
                const primary = shown.find(
                  (item) => item.tone === 'primary' || item.rank === 'primary',
                );
                if (primary !== undefined)
                  expect(buttons.map((item) => item.id)).toContain(primary.id);
                const closer = shown.find(
                  (item) =>
                    item.rank === 'closing' ||
                    item.action.kind === 'dismiss' ||
                    item.action.kind === 'snooze',
                );
                if (closer !== undefined)
                  expect(buttons.map((item) => item.id)).toContain(closer.id);
                // The ring starts on one button.
                expect(all.filter((item) => item.autoFocus === true)).toHaveLength(
                  all.length === 0 ? 0 : 1,
                );

                // A disabled button is dim, its reason is in the data. So is a button that sends the marks of a
                // list while nothing is marked (this context marks nothing).
                for (const item of buttons) {
                  const spec = allButtons(card).find((candidate) => candidate.id === item.id);
                  expect(item.dimColor === true, item.id).toBe(
                    spec?.disabled !== undefined || spec?.requires !== undefined,
                  );
                }
                // Colours are the keys of the theme, nothing else.
                for (const colour of coloursOf(tree)) {
                  expect(
                    ['success', 'error', 'warning', 'suggestion', 'inactive'],
                    colour,
                  ).toContain(colour);
                }

                // No line is wider than the card; the card is not taller than the band can hold.
                const drawn = layoutLines(tree, width);
                for (const line of drawn) expect(visibleWidth(line)).toBe(width);
                expect(drawn.length).toBeLessThanOrEqual(MAX_ROWS);

                // The secret is not on the card.
                expect(JSON.stringify(tree)).not.toContain(CANARY);
              });
            }
          }
        }
      }
    }
  }
});

describe('the compact form', () => {
  const failed = seeded([
    {
      key: 'end:e-1',
      role: 'failure',
      title: safe('Test failed: the target answered 503 to every request in the first minute'),
      body: [{ kind: 'line', text: safe('A line') }],
      buttons: [{ id: 'a', label: safe('Open'), action: { kind: 'pane', tab: 'run' } }],
    },
  ]).cards[0] as CardSpec;

  for (const width of WIDTHS) {
    for (const locale of LOCALES) {
      it(`is one row: the icon, the title cut, and "more" (${locale}, ${String(width)})`, () => {
        const tree = componentTree(failed, ctx({ compact: true, width, locale }));
        expect(rowsOf(tree)).toBe(1);
        expect(tree.props.borderStyle).toBeUndefined();
        const lines = textsOf(tree);
        expect(lines[0]?.startsWith(ROLE_ICON.failure)).toBe(true);
        const buttons = buttonsOf(tree);
        expect(buttons.map((item) => item.id)).toEqual(['@more']);
        expect(buttons[0]?.label).toBe(componentTexts(locale)('card.ui.more'));
        expect(buttons[0]?.autoFocus).toBe(true);
        expect(widthOf(tree)).toBeLessThanOrEqual(width);
        expect(coloursOf(tree).every((c) => c === ROLE_COLOUR.failure)).toBe(true);
      });
    }
  }

  it('says where the card stands in the queue', () => {
    const tree = componentTree(failed, ctx({ compact: true, position: { index: 1, total: 3 } }));
    expect(textsOf(tree).join(' ')).toContain('2/3');
  });

  it('reads the first line of the body when the card has no title', () => {
    const untitled: CardSpec = {
      key: failed.key,
      role: failed.role,
      body: failed.body,
      buttons: failed.buttons,
    };
    const tree = componentTree(untitled, ctx({ compact: true }));
    expect(textsOf(tree)[0]).toContain('A line');
  });

  it('is the form the gallery picks at narrow widths and in VS Code, not elsewhere', () => {
    const set = story.datasets.find((item) => item.id === 'narrow-40');
    expect(set?.columns).toBe(40);
    for (const [surface, width, compact] of [
      ['terminal', 40, true],
      ['desktop', 40, true],
      ['vscode', 77, true],
      ['vscode', 120, true],
      ['terminal', 77, false],
      ['desktop', 120, false],
    ] as const) {
      const deck = seeded([failed]);
      const tree = story.render(deck, failed, {
        locale: 'en',
        width,
        surface,
        place: 'band',
        now: NOW,
        autoFocus: true,
      });
      expect(rowsOf(tree) === 1, `${surface} ${String(width)}`).toBe(compact);
    }
  });

  it('opens to the full form once the person pressed "more"', () => {
    const deck = { ...seeded([failed]), expanded: [failed.key] };
    const tree = story.render(deck, failed, {
      locale: 'en',
      width: 40,
      surface: 'vscode',
      place: 'band',
      now: NOW,
      autoFocus: true,
    });
    expect(tree.props.borderStyle).toBe('round');
    // A card with no details still has the way back to the one line.
    const back = buttonsOf(tree).find((item) => item.id === '@more');
    expect(back?.label).toBe('less');
  });

  it('keeps a card in the conversation in full, at any width', () => {
    const tree = story.render(seeded([failed]), failed, {
      locale: 'en',
      width: 40,
      surface: 'vscode',
      place: 'chat',
      now: NOW,
      autoFocus: true,
    });
    expect(tree.props.borderStyle).toBe('round');
  });
});

describe('the content', () => {
  const base: CardSpec = {
    key: 'end:e-1',
    role: 'success',
    title: safe('Done'),
    meta: {
      context: [safe('Checkout'), safe('qa')],
      id: { text: safe('e-3f9a'), cut: 'never' },
      at: NOW - 12 * 60_000,
    },
    body: [
      { kind: 'line', text: safe('A plain line') },
      {
        kind: 'rows',
        rows: [
          { label: safe('p95'), value: safe('412 ms') },
          { label: safe('errors'), value: safe('0.6%') },
        ],
      },
      {
        kind: 'details',
        summary: safe('3 steps failed'),
        full: safe(
          'step 1 failed because of a very long reason that does not fit in a row. '.repeat(6),
        ),
      },
    ],
    buttons: [],
  };

  it('puts the time in the title row, the context and the handle in the row under it', () => {
    const lines = body(base, 77);
    expect(lines[0]).toMatch(/^✓ Done +12 min ago$/u);
    expect(lines[1]).toMatch(/^Checkout · qa +e-3f9a$/u);
    expect(body(base, 77, { locale: 'pl' })[0]).toMatch(/^✓ Done +12 min temu$/u);
    // The old single line of parts is read as the context.
    const old = body({ ...base, meta: { parts: [safe('Checkout'), safe('qa')] } }, 77);
    expect(old[1]).toBe('Checkout · qa');
  });

  it('says how long ago in the words of the language, the short forms of the units', () => {
    const at = (minutes: number, locale: 'en' | 'pl'): string =>
      body({ ...base, meta: { at: NOW - minutes * 60_000 } }, 77, { locale })[0] ?? '';
    const tail = (line: string): string => line.replace(/^✓ Done +/u, '');
    expect(tail(at(1, 'en'))).toBe('1 min ago');
    expect(tail(at(5, 'pl'))).toBe('5 min temu');
    expect(tail(at(0, 'pl'))).toBe('przed chwilą');
    expect(tail(at(0, 'en'))).toBe('just now');
    expect(tail(at(120, 'en'))).toBe('2 h ago');
    expect(tail(at(120, 'pl'))).toBe('2 godz. temu');
    expect(tail(at(60 * 24 * 5, 'pl'))).toBe('5 dn. temu');
  });

  it('draws no context row for a card with no meta', () => {
    const { meta, ...noMeta } = base;
    void meta;
    const lines = body(noMeta, 77);
    expect(lines[1]).toMatch(/^─+$/u);
    expect(lines[2]).toBe('A plain line');
  });

  it('reads the old rows as a grid: the labels dim, the values plain, the columns lined up', () => {
    const lines = body(base, 77);
    const line = lines.find((item) => item.includes('p95')) ?? '';
    expect(line).toMatch(/^p95 +412 ms +errors +0\.6%$/u);
    const texts = [...walk(componentTree(base, ctx()))].flatMap((item) =>
      item.type === 'Text' ? [item] : [],
    );
    const named = (content: string) => texts.find((item) => item.children.join('') === content);
    expect(named('412 ms')?.props.dimColor).toBeUndefined();
    expect(named('p95')?.props.dimColor).toBe(true);
  });

  it('shows the short form of the details and a "more" button; the full text after "more"', () => {
    const closed = componentTree(base, ctx());
    expect(textsOf(closed).join('\n')).toContain('3 steps failed');
    expect(textsOf(closed).join('\n')).not.toContain('step 1 failed');
    expect(buttonsOf(closed).map((item) => item.id)).toContain('@more');
    expect(buttonsOf(closed).find((item) => item.id === '@more')?.label).toBe('more');

    const open = componentTree(base, ctx({ expanded: true }));
    expect(textsOf(open).join('\n')).toContain('step 1 failed');
    expect(buttonsOf(open).find((item) => item.id === '@more')?.label).toBe('less');
    expect(rowsOf(open)).toBeLessThanOrEqual(MAX_ROWS_OPEN);
  });

  it('has no "more" button on a card with no details', () => {
    const plain = { ...base, body: [{ kind: 'line', text: safe('x') }] } as const;
    expect(buttonsOf(componentTree(plain, ctx())).map((item) => item.id)).toEqual([]);
  });

  it('draws the details of a card in the conversation open: it has no way to open them', () => {
    const tree = componentTree(base, ctx({ place: 'chat' }));
    expect(textsOf(tree).join('\n')).toContain('step 1 failed');
    expect(buttonsOf(tree).map((item) => item.id)).not.toContain('@more');
  });

  it('wraps a long line to a few rows and cuts the last with an ellipsis', () => {
    const long = { ...base, body: [{ kind: 'line', text: safe('word '.repeat(200)) }] } as const;
    const tree = componentTree(long, ctx({ width: 40 }));
    expect(rowsOf(tree)).toBeLessThanOrEqual(MAX_ROWS);
    expect(textsOf(tree).some((line) => line.endsWith('…'))).toBe(true);
  });
});

describe('the buttons', () => {
  const card = (buttons: CardSpec['buttons']): CardSpec => ({
    key: 'k',
    role: 'warning',
    body: [],
    buttons,
  });
  const act = { kind: 'dismiss' } as const;

  it('wrap to a second row when they do not fit, and stay in order', () => {
    const six = card(
      ['one', 'two', 'three', 'four', 'five', 'six'].map((id) => ({
        id,
        label: safe(`button ${id}`),
        action: act,
      })),
    );
    const rowsAt = (width: number): number =>
      body(six, width).filter((line) => line.includes('[ ')).length;
    expect(rowsAt(120)).toBe(1);
    expect(rowsAt(40)).toBeGreaterThan(1);
    expect(buttonsOf(componentTree(six, ctx({ width: 40 }))).map((item) => item.id)).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
      'six',
    ]);
  });

  it('cut a label that is wider than the band instead of overflowing', () => {
    const tree = componentTree(
      card([
        {
          id: 'long',
          label: safe('A label that is far wider than a band of thirty columns'),
          action: act,
        },
      ]),
      ctx({ width: 30 }),
    );
    const [only] = buttonsOf(tree);
    expect(widthOf(only as ComponentNode)).toBeLessThanOrEqual(26);
    expect(only?.label.endsWith('…')).toBe(true);
  });

  it('draw no buttons row for a card with none', () => {
    const tree = componentTree(
      { ...card([]), body: [{ kind: 'line', text: safe('Only text.') }] },
      ctx(),
    );
    expect(buttonsOf(tree)).toEqual([]);
    expect(tree.children).toHaveLength(1);
  });

  it('colour a button by its tone: primary by the accent of the surface, danger red, neutral none', () => {
    const tree = componentTree(
      card([
        { id: 'p', label: safe('primary'), tone: 'primary', action: act },
        { id: 'd', label: safe('danger'), tone: 'danger', action: act },
        { id: 'n', label: safe('neutral'), action: act },
      ]),
      ctx(),
    );
    expect(buttonsOf(tree).map((item) => item.tone)).toEqual(['primary', 'danger', undefined]);
    expect(TONE_COLOUR.danger).toBe('error');
    expect(TONE_COLOUR.primary).toBeUndefined();
  });

  it('show a button that runs as "label …", dim and not pressable twice', () => {
    const tree = componentTree(
      card([
        {
          id: 'go',
          label: safe('Check'),
          action: { kind: 'custom', name: 'demo.slow', params: {} },
        },
        { id: 'other', label: safe('Other'), action: act },
      ]),
      ctx({ busy: ['go'] }),
    );
    const [go, other] = buttonsOf(tree);
    expect(go?.label).toBe('Check …');
    expect(go?.dimColor).toBe(true);
    expect(go?.busy).toBe(true);
    expect(other?.label).toBe('Other');
    // While one button of a card runs, the others of it wait: they are dim.
    expect(other?.dimColor).toBe(true);
    expect(other?.busy).toBeUndefined();
  });

  it('keeps a disabled button on the card: dim, its reason a press away', () => {
    const tree = componentTree(
      card([
        {
          id: 'off',
          label: safe('Run again'),
          disabled: { reason: safe('The target is unreachable') },
          action: { kind: 'pane', tab: 'run' },
        },
      ]),
      ctx(),
    );
    const [off] = buttonsOf(tree);
    expect(off?.dimColor).toBe(true);
    // Dim, and marked, so that it reads without colour.
    expect(off?.label).toBe('Run again ⊘');
  });

  it('give a button with a shortcut a hotkey and show it, except in VS Code, which has none', () => {
    const shortcut = card([
      { id: 'go', label: safe('Open'), shortcut: 'o', action: { kind: 'pane', tab: 'run' } },
    ]);
    const terminal = buttonsOf(componentTree(shortcut, ctx()))[0];
    expect(terminal?.hotkey).toBe('o');
    expect(terminal?.label).toBe('Open (o)');
    const vscode = buttonsOf(componentTree(shortcut, ctx({ surface: 'vscode' })))[0];
    expect(vscode?.hotkey).toBeUndefined();
    expect(vscode?.label).toBe('Open');
  });

  it('scope the key of a button to its card when several cards share one site', () => {
    const one = card([{ id: 'a', label: safe('A'), action: act }]);
    expect(buttonsOf(componentTree(one, ctx()))[0]?.key).toBe('component-a');
    expect(buttonsOf(componentTree(one, ctx({ scope: 'k1' })))[0]?.key).toBe('component-k1:a');
  });

  it('start the ring on the first button of the first card only', () => {
    const one = card([{ id: 'a', label: safe('A'), action: act }]);
    expect(buttonsOf(componentTree(one, ctx({ autoFocus: false })))[0]?.autoFocus).toBeUndefined();
  });
});

describe('a choice made on a card of the conversation', () => {
  const card: CardSpec = {
    key: 'k',
    role: 'info',
    title: safe('T'),
    body: [],
    buttons: [{ id: 'a', label: safe('Open'), action: { kind: 'pane', tab: 'run' } }],
  };

  it('says what was chosen and leaves the buttons inactive (dim)', () => {
    const tree = componentTree(card, ctx({ place: 'chat', chosen: 'Open' }));
    expect(textsOf(tree)).toContain('chosen: Open');
    expect(buttonsOf(tree).every((item) => item.dimColor === true)).toBe(true);
    expect(
      textsOf(componentTree(card, ctx({ place: 'chat', chosen: 'Open', locale: 'pl' }))),
    ).toContain('wybrano: Open');
    expect(textsOf(componentTree(card, ctx({ place: 'chat' }))).join()).not.toContain('chosen');
  });
});

describe('the queue navigation', () => {
  const card: CardSpec = { key: 'k', role: 'info', title: safe('T'), body: [], buttons: [] };

  it('draws ‹ 1/3 › in the footer, and no sentence about how many wait', () => {
    const tree = componentTree(card, ctx({ position: { index: 0, total: 3 } }));
    expect(body(card, 77, { position: { index: 0, total: 3 } }).at(-1)).toMatch(/‹ 1\/3 ›$/u);
    expect(textsOf(tree).join(' ')).not.toContain('waiting');
    const nav = buttonsOf(tree);
    expect(nav.map((item) => item.id)).toEqual(['@prev', '@next']);
    expect(nav.map((item) => item.label)).toEqual(['‹', '›']);
    expect(nav.every((item) => item.plain)).toBe(true);
  });

  it('draws nothing of it for one card, in the conversation, or in a list of cards', () => {
    expect(buttonsOf(componentTree(card, ctx())).map((item) => item.id)).toEqual([]);
    expect(
      buttonsOf(componentTree(card, ctx({ place: 'chat', position: { index: 0, total: 3 } }))),
    ).toEqual([]);
    expect(
      buttonsOf(componentTree(card, ctx({ place: 'pane', position: { index: 0, total: 3 } }))),
    ).toEqual([]);
  });

  it('has no sentence about the queue in Polish either: the counter says it', () => {
    const text = body(card, 77, { locale: 'pl', position: { index: 0, total: 6 } }).join('\n');
    expect(text).toContain('1/6');
    expect(text).not.toContain('w kolejce');
  });
});

describe('the secret', () => {
  it('stays masked in the data set that carries a masked one', () => {
    const set = story.datasets.find((item) => item.id === 'secret-masked');
    const lines = (set?.build('en', NOW).cards ?? []).flatMap((card) =>
      textsOf(componentTree(card, ctx())),
    );
    expect(lines.join('\n')).toContain('[redacted]');
    expect(lines.join('\n')).not.toContain(CANARY);
  });
});

describe('the open card', () => {
  it('stays within MAX_ROWS_OPEN for every card of every data set at the widths of a band', () => {
    for (const locale of LOCALES) {
      for (const { id, deck } of decks(locale)) {
        for (const card of deck.cards) {
          for (const width of WIDTHS) {
            const rows = rowsOf(
              componentTree(
                card,
                ctx({
                  locale,
                  width,
                  expanded: true,
                  position: { index: 0, total: deck.cards.length },
                }),
              ),
            );
            expect(rows, `${id}/${card.key} ${locale} ${String(width)}`).toBeLessThanOrEqual(
              MAX_ROWS_OPEN,
            );
          }
        }
      }
    }
  });
});
