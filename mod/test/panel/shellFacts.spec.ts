// Vitest file (*.spec.ts: see series.spec.ts).
//
// The shell with blocks of facts (key to value, no list to choose from) and the layout of the Project
// group in two columns on a wide panel: what a facts block draws, the one row of it that Enter opens,
// the footer there, and where each block stands at 65, 73, 116 and 156 columns.
import { describe, expect, it } from 'vitest';

import { SECTIONS, TWO_COLUMNS, blockColumns, isWide } from '../../src/panel/place.js';
import {
  shellTree,
  type Block,
  type Detail,
  type ListRow,
  type ShellInput,
} from '../../src/panel/shell.js';
import {
  buttonsOf,
  minWidth,
  textOfPanel,
  type PanelBox,
  type PanelNode,
} from '../../src/panel/tree.js';

const detail = (label: string, value: string, color?: Detail['color']): Detail => ({
  label,
  value,
  ...(color === undefined ? {} : { color }),
});

const teamRow: ListRow = {
  key: 'all',
  cells: 'Zespół: 2 · Enter pokaż',
  details: [detail('owner', 'u-1 · 2026-11-20'), detail('editor', 'u-2 · 2026-11-21')],
  actions: [],
};

const settings: Block = {
  section: 'settings',
  title: 'Ustawienia projektu',
  summary: '',
  alert: '⚠ ograniczone uprawnienia',
  state: 'facts',
  facts: [
    detail('Aplikacja', 'spa · rest'),
    detail('Uwierzytelnianie', 'bearer_jwt · pewność 95%'),
    detail('Twoja rola', '⚠ editor · edycja', 'warning'),
  ],
  rows: [teamRow],
};
const http: Block = {
  section: 'http',
  title: 'Ustawienia HTTP',
  summary: '',
  state: 'facts',
  facts: [detail('Adres bazowy', 'https://***.example.com'), detail('Proxy', 'brak')],
};
const docs: Block = {
  section: 'docs',
  title: 'Dokumentacja API',
  summary: '2 wersje',
  state: 'rows',
  header: 'WERSJA  STAN',
  rows: [{ key: 'v1', cells: '2.4  ✓ aktualna', details: [detail('Flowy', '3')], actions: [] }],
};
const envs: Block = {
  section: 'envs',
  title: 'Środowiska',
  summary: '1',
  state: 'rows',
  header: 'NAZWA  SPRAWDZONE',
  rows: [
    {
      key: 'local',
      cells: 'local  ✓',
      details: [detail('Adres', 'https://***.example.com')],
      actions: [],
    },
  ],
};

const input = (over: Partial<ShellInput> = {}): ShellInput => ({
  locale: 'pl',
  columns: 65,
  rows: 40,
  place: { group: 'p', section: 1 },
  scope: { project: 'acme-shop' },
  blocks: [settings, docs, envs, http],
  ...over,
});

const lines = (over: Partial<ShellInput> = {}): string[] =>
  textOfPanel(shellTree(input(over))).split('\n');

const blocksIn = (node: PanelNode): PanelBox[] =>
  node.type !== 'Box'
    ? []
    : node.props['key'] !== undefined && String(node.props['key']).startsWith('block:')
      ? [node]
      : node.children.flatMap(blocksIn);

describe('a block of facts', () => {
  it('draws one line for each fact, the label padded so that the values stand in one column, no indent', () => {
    const text = lines();
    expect(text).toContain('Aplikacja         spa · rest');
    expect(text).toContain('Uwierzytelnianie  bearer_jwt · pewność 95%');
    expect(text).toContain('Twoja rola        ⚠ editor · edycja');
  });

  it('draws a fact in its colour', () => {
    const tree = JSON.stringify(shellTree(input()));
    expect(tree).toContain('"color":"warning"');
  });

  it('has a title with the alert, like a block of rows', () => {
    expect(
      lines().some((line) => line.startsWith('Ustawienia projektu ⚠ ograniczone uprawnienia')),
    ).toBe(true);
  });

  it('draws its one row after the facts, as the line that says what Enter shows, with the marker', () => {
    const text = lines();
    const at = text.findIndex((line) => line.includes('Twoja rola'));
    expect(text[at + 1]).toBe('▸Zespół: 2 · Enter pokaż');
    expect(text.some((line) => line.includes('u-1 · 2026-11-20'))).toBe(false);
  });

  it('marks the row › when the focus is in another section', () => {
    const text = lines({ place: { group: 'p', section: 2 } });
    expect(text.some((line) => line === '›Zespół: 2 · Enter pokaż')).toBe(true);
  });

  it('shows the lines of the row when Enter opened it, and says Enter folds', () => {
    const text = lines({ open: { settings: true } });
    expect(text).toContain('▸Enter zwiń');
    expect(text.some((line) => line.includes('owner') && line.includes('u-1 · 2026-11-20'))).toBe(
      true,
    );
    expect(text.some((line) => line.includes('editor') && line.includes('u-2 · 2026-11-21'))).toBe(
      true,
    );
  });

  it('keys the row by its section so that the ring finds it, and starts the ring there when focused', () => {
    const buttons = buttonsOf(shellTree(input()));
    const row = buttons.find((button) => button.props.key === 'row:settings:all');
    expect(row).toBeDefined();
    expect(row?.props.autoFocus).toBe(true);
    expect(buttons.find((b) => b.props.key === 'row:docs:v1')?.props.autoFocus).toBeUndefined();
  });

  it('has no row, and no marker, when it has nothing under Enter', () => {
    const text = lines({ place: { group: 'p', section: 4 }, blocks: [http] });
    expect(text.some((line) => /^[▸›]/u.test(line))).toBe(false);
  });

  it('keeps its facts under an error, says the reason and that older data follows', () => {
    const text = lines({ blocks: [{ ...settings, state: 'error', reason: 'read' }] });
    const at = text.findIndex((line) => line.includes('Nie udało się odświeżyć'));
    expect(text[at]).toContain('read');
    expect(text[at + 1]).toBe('Niżej dane sprzed błędu.');
    expect(text.some((line) => line.startsWith('Aplikacja'))).toBe(true);
  });

  it('shows the old facts under a dim "refreshing" while refreshing, loading as one dim line', () => {
    const tree = shellTree(input({ blocks: [{ ...settings, refreshing: true }] }));
    expect(JSON.stringify(tree)).not.toContain('"type":"Progress"');
    expect(textOfPanel(tree)).toContain('odświeżam…');
    expect(textOfPanel(tree)).toContain('Aplikacja');
    const loading = lines({
      blocks: [
        { section: 'settings', title: 'Ustawienia projektu', summary: '', state: 'loading' },
      ],
    });
    expect(loading.some((line) => line.includes('Wczytuję: Ustawienia projektu'))).toBe(true);
  });

  it('in English too', () => {
    const english: Block = { ...settings, facts: [detail('Application', 'spa')] };
    expect(
      lines({ locale: 'en', blocks: [english] }).some((line) => line.startsWith('Application')),
    ).toBe(true);
  });
});

describe('the footer of a block of facts', () => {
  const footer = (over: Partial<ShellInput> = {}): string =>
    textOfPanel(shellTree(input(over)).children.at(-1) as PanelNode);

  it('offers Enter to show all when the row has lines, and to fold when it is open', () => {
    expect(footer()).toContain('Enter pokaż wszystkie');
    expect(footer({ open: { settings: true } })).toContain('Enter zwiń');
    expect(footer({ open: { settings: true } })).not.toContain('Enter pokaż');
  });

  it('has no move keys when the focused block of facts has no row', () => {
    const text = footer({ place: { group: 'p', section: 4 } });
    expect(text).not.toContain('↑↓');
    expect(text).not.toContain('Enter');
    expect(text).toContain('p b u w grupy');
  });
});

describe('the layout of the group', () => {
  it('is wide from 110 columns, and a block gets half of it less the gap there', () => {
    expect(isWide(109)).toBe(false);
    expect(isWide(110)).toBe(true);
    expect(blockColumns(65, 'p')).toBe(65);
    expect(blockColumns(109, 'p')).toBe(109);
    expect(blockColumns(116, 'p')).toBe(57);
    expect(blockColumns(156, 'p')).toBe(77);
  });

  it('is the full width for a group with no columns, and when a section holds the whole panel', () => {
    expect(blockColumns(156, 'b')).toBe(156);
    expect(blockColumns(156, 'p', true)).toBe(156);
  });

  it('puts the facts on the left and the tables on the right, every block of the group once', () => {
    expect(TWO_COLUMNS.p).toEqual([
      ['settings', 'http'],
      ['docs', 'envs'],
    ]);
    const placed = [...(TWO_COLUMNS.p?.[0] ?? []), ...(TWO_COLUMNS.p?.[1] ?? [])].sort();
    expect(placed).toEqual([...SECTIONS.p].sort());
  });

  for (const columns of [65, 73]) {
    it(`at ${String(columns)}: the blocks stand one under another, in the order of the group`, () => {
      const tree = shellTree(input({ columns }));
      expect(
        tree.children.some((node) => node.type === 'Box' && node.props['key'] === 'columns'),
      ).toBe(false);
      expect(blocksIn(tree).map((one) => one.props['key'])).toEqual([
        'block:settings',
        'block:docs',
        'block:envs',
        'block:http',
      ]);
    });
  }

  for (const columns of [116, 156]) {
    it(`at ${String(columns)}: two columns side by side that share the width, settings and HTTP on the left, docs and environments on the right`, () => {
      const tree = shellTree(input({ columns }));
      const grid = tree.children.find(
        (node): node is PanelBox => node.type === 'Box' && node.props['key'] === 'columns',
      );
      expect(grid?.props['flexDirection']).toBe('row');
      const [left, right] = (grid?.children ?? []) as PanelBox[];
      expect(grid?.children).toHaveLength(2);
      expect(blocksIn(left as PanelBox).map((one) => one.props['key'])).toEqual([
        'block:settings',
        'block:http',
      ]);
      expect(blocksIn(right as PanelBox).map((one) => one.props['key'])).toEqual([
        'block:docs',
        'block:envs',
      ]);
      for (const side of [left, right]) expect(side?.props['flexDirection']).toBe('column');
      // Fixed widths that add up to the panel with the gap between: the engine refuses flexBasis.
      const widths = [left, right].map((side) => side?.props['width']);
      expect(widths).toEqual([
        blockColumns(columns, 'p'),
        columns - 1 - blockColumns(columns, 'p'),
      ]);
      for (const node of tree.children) {
        expect(minWidth(node), textOfPanel(node)).toBeLessThanOrEqual(columns);
      }
    });
  }

  it('draws the whole of one block, full width, when a section holds the panel', () => {
    const tree = shellTree(input({ columns: 156, full: 'docs' }));
    expect(
      tree.children.some((node) => node.type === 'Box' && node.props['key'] === 'columns'),
    ).toBe(false);
    expect(blocksIn(tree).map((one) => one.props['key'])).toEqual(['block:docs']);
  });

  it('does not split a group that has no columns, nor a group of one block', () => {
    const soon: Block = { section: 'flows', title: 'Budowa', summary: '', state: 'soon' };
    const tree = shellTree(
      input({ columns: 156, place: { group: 'b', section: 1 }, blocks: [soon] }),
    );
    expect(
      tree.children.some((node) => node.type === 'Box' && node.props['key'] === 'columns'),
    ).toBe(false);
  });

  it('keeps the footer last and the growing space before it in both layouts', () => {
    for (const columns of [65, 156]) {
      const tree = shellTree(input({ columns }));
      expect((tree.children.at(-2) as PanelBox).props['flexGrow']).toBe(1);
      expect(textOfPanel(tree.children.at(-1) as PanelNode).endsWith('Esc ✕')).toBe(true);
    }
  });
});
