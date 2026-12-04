// Vitest file (*.spec.ts: see series.spec.ts).
//
// The shell of the panel: the header, one row of group tabs, the sections as framed blocks (title and
// summary, header, rows, the details of the current row), the markers of focus and current item, the
// full and short details, the footer of each place, the height, and the states. At the widths the
// panel is seen at: 50, 65, 73, 116, 156.
import { describe, expect, it } from 'vitest';

import { KEY } from '../../src/panel/keys.js';
import { SECTIONS } from '../../src/panel/place.js';
import {
  SHORT_LINES,
  currentOf,
  parseRowKey,
  rowKey,
  shellTree,
  type Block,
  type Detail,
  type ListRow,
  type ShellInput,
} from '../../src/panel/shell.js';
import {
  buttonsOf,
  drawnLines,
  hotkeysOf,
  minWidth,
  textOfPanel,
  type PanelBox,
  type PanelNode,
} from '../../src/panel/tree.js';

const WIDTHS = [50, 65, 73, 116, 156] as const;

const detail = (label: string, value: string): Detail => ({ label, value });

const docsRows: ListRow[] = [
  {
    key: 'v1',
    cells: '2.21.2  ✓ aktualna',
    details: [detail('Flowy', '3 przypięte'), detail('Endpointy', '48')],
    actions: [{ act: 'importDocs', hotkey: 'i', text: 'wpisze „zaimportuj”' }],
  },
  { key: 'v0', cells: '2.20.0  ○ zastąpiona', details: [detail('Flowy', 'żaden')], actions: [] },
];

const envRows: ListRow[] = [
  {
    key: 'local',
    cells: 'local  ✓ 2 h temu',
    details: [detail('Sprawdzone', '✓ 2 h temu')],
    actions: [],
  },
  {
    key: 'staging',
    cells: 'staging  ⚠ nigdy',
    details: [detail('Ochrona', 'wymaga zgody'), detail('Powód', 'nie było sondy')],
    actions: [
      {
        act: 'checkEnv',
        hotkey: 's',
        text: 'wpisze „sprawdź środowisko staging”',
      },
    ],
  },
];

const docs: Block = {
  section: 'docs',
  title: 'Dokumentacja API',
  summary: '2 wersje',
  state: 'rows',
  header: 'WERSJA  STAN',
  rows: docsRows,
};
const envs: Block = {
  section: 'envs',
  title: 'Środowiska',
  summary: '2',
  alert: '⚠ 1 niesprawdzone',
  state: 'rows',
  header: 'NAZWA  SPRAWDZONE',
  rows: envRows,
};

const input = (over: Partial<ShellInput> = {}): ShellInput => ({
  locale: 'pl',
  columns: 65,
  rows: 30,
  place: { group: 'p', section: 2 },
  scope: { project: 'acme-shop', environment: { name: 'local', protected: false } },
  attention: 1,
  blocks: [docs, envs],
  ...over,
});

const lines = (over: Partial<ShellInput> = {}): string[] =>
  textOfPanel(shellTree(input(over))).split('\n');

const find = (over: Partial<ShellInput>, needle: string): string => {
  const found = lines(over).find((line) => line.includes(needle));
  if (found === undefined) throw new Error(`no line with ${needle}`);
  return found;
};

describe('the header and the tabs', () => {
  it('is one line: the product, the project and the environment, and the count of what needs attention at the right', () => {
    const tree = shellTree(input());
    expect(drawnLines(tree)[0]).toBe('LoadCraft  acme-shop · local ⚠ 1');
    const head = tree.children[0] as PanelBox;
    expect(head.props['justifyContent']).toBe('space-between');
  });

  it('draws a protected environment with ⚠ in red', () => {
    const tree = shellTree(
      input({ scope: { project: 'p', environment: { name: 'prod', protected: true } } }),
    );
    expect(JSON.stringify(tree.children[0])).toContain('"color":"error"');
    expect(drawnLines(tree)[0]).toContain('⚠ prod');
  });

  it('keeps an empty line between the header, the tabs and the blocks', () => {
    const rows = drawnLines(shellTree(input()));
    expect(rows[1]).toBe('');
    expect(rows[3]).toBe('');
  });

  for (const columns of WIDTHS) {
    it(`at ${String(columns)}: one row of tabs, the active one in brackets, the names apart from one another`, () => {
      const tree = shellTree(input({ columns }));
      const tabs = tree.children[2] as PanelBox;
      const row = textOfPanel(tabs);
      expect(row.startsWith('[ Projekt ]')).toBe(true);
      expect(row).not.toMatch(/\]\S/u);
      expect(row).not.toMatch(/Projekt\S*Bud|Bud\S*Uru/u);
      expect(row.split('\n')).toHaveLength(1);
      expect(minWidth(tabs)).toBeLessThanOrEqual(columns);
    });
  }

  it('shortens the names of the other groups below 56 columns, and never the active one', () => {
    const narrow = textOfPanel(shellTree(input({ columns: 50 })).children[2] as PanelNode);
    expect(narrow).toBe('[ Projekt ]   Bud   Uru   Wyn');
    const wide = textOfPanel(shellTree(input({ columns: 65 })).children[2] as PanelNode);
    expect(wide).toBe('[ Projekt ]   Budowa   Uruchamianie   Wyniki');
  });

  it('draws the other groups plain and dim, with no key drawn before their names, and holds their letters apart', () => {
    const tree = shellTree(input());
    const buttons = buttonsOf(tree);
    const tab = (group: string) => buttons.find((b) => b.props.key === `group:${group}`);
    expect(tab('b')?.props).toMatchObject({ plain: true, dimColor: true });
    expect(tab('b')?.props.hotkey).toBeUndefined();
    expect(tab('p')?.props.hotkey).toBe('p');
    expect(tab('p')?.props.plain).toBeUndefined();
    const hidden = (tree.children[2] as PanelBox).children.find(
      (node) => node.type === 'Box' && node.props['display'] === 'none',
    );
    expect(hidden && buttonsOf(hidden).map((b) => b.props.hotkey)).toEqual(['b', 'u', 'w']);
  });

  it('uses no hotkey twice', () => {
    const keys = hotkeysOf(shellTree(input()));
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(['b', 'f', 'i', 'o', 'p', 'u', 'w']);
  });
});

describe('the section blocks', () => {
  it('are bordered Boxes one under another, each a title with its summary, not one row of tabs', () => {
    const tree = shellTree(input());
    const blocks = tree.children.filter(
      (node): node is PanelBox => node.type === 'Box' && node.props['borderStyle'] === 'round',
    );
    expect(blocks).toHaveLength(2);
    for (const one of blocks) {
      expect(one.props['borderStyle']).toBe('round');
      const title = one.children[0] as PanelBox;
      expect(title.props['justifyContent']).toBe('space-between');
    }
    expect(drawnLines(tree).some((row) => row.startsWith('Dokumentacja API 2 wersje'))).toBe(true);
    expect(textOfPanel(blocks[1] as PanelNode)).toContain('Środowiska 2 ⚠ 1 niesprawdzone');
  });

  it('draws the focused block with a full border and the others dim', () => {
    const blocks = shellTree(input({ place: { group: 'p', section: 3 } })).children.filter(
      (node): node is PanelBox => node.type === 'Box' && node.props['borderStyle'] === 'round',
    );
    expect(blocks.map((one) => one.props['borderDimColor'])).toEqual([true, false]);
  });

  it('writes the titles in bold and the summary after them, with no glued text', () => {
    const tree = shellTree(input());
    expect(JSON.stringify(tree)).toContain('"bold":true');
    for (const row of lines()) expect(row).not.toMatch(/Dokumentacja API2|Środowiska2/u);
  });

  for (const columns of WIDTHS) {
    it(`at ${String(columns)}: no row is wider than the panel`, () => {
      const tree = shellTree(input({ columns }));
      for (const node of tree.children) {
        expect(minWidth(node), textOfPanel(node)).toBeLessThanOrEqual(columns);
      }
    });
  }
});

describe('the focus and the current item', () => {
  it('marks the current row of the focused section ▸ and of the other sections ›', () => {
    expect(find({}, '2.21.2')).toContain('▸2.21.2');
    expect(find({}, 'local  ✓')).toContain('›local');
    expect(find({ place: { group: 'p', section: 3 } }, '2.21.2')).toContain('›2.21.2');
    expect(find({ place: { group: 'p', section: 3 } }, 'local  ✓')).toContain('▸local');
  });

  it('marks no other row', () => {
    expect(find({}, '2.20.0')).toMatch(/^ ?\s*2\.20\.0|^\s+2\.20\.0/u);
    expect(find({}, '2.20.0')).not.toMatch(/[▸›]/u);
  });

  it('takes the item the place keeps for each section as its current one', () => {
    const place = { group: 'p', section: 2, items: { docs: 'v0', envs: 'staging' } } as const;
    expect(find({ place }, '2.20.0')).toContain('▸2.20.0');
    expect(find({ place }, 'staging')).toContain('›staging');
    expect(find({ place }, 'local  ✓')).not.toMatch(/[▸›]/u);
  });

  it('falls back to the first row when the kept item is gone', () => {
    const place = { group: 'p', section: 2, items: { docs: 'gone' } } as const;
    expect(find({ place }, '2.21.2')).toContain('▸2.21.2');
    expect(currentOf(place, docs)?.key).toBe('v1');
  });

  it('starts the ring on the current row of the focused section only', () => {
    const auto = buttonsOf(shellTree(input())).filter((b) => b.props.autoFocus === true);
    expect(auto.map((b) => b.props.key)).toEqual([rowKey('docs', 'v1')]);
  });

  it('keys every row by section and id, and reads the key back', () => {
    expect(rowKey('envs', 'a:b.c')).toBe('row:envs:a:b.c');
    expect(parseRowKey('row:envs:a:b.c')).toEqual({ section: 'envs', item: 'a:b.c' });
    expect(parseRowKey('row:nope:x')).toBeUndefined();
    expect(parseRowKey('group:p')).toBeUndefined();
  });
});

describe('the details of the current item', () => {
  it('are always shown under the current row of every section, indented, dim', () => {
    const all = lines();
    const at = all.findIndex((line) => line.includes('▸2.21.2'));
    expect(all[at + 1]).toBe('Flowy      3 przypięte');
    expect(all[at + 2]).toBe('Endpointy  48');
    const envAt = all.findIndex((line) => line.includes('›local'));
    expect(all[envAt + 1]).toContain('Sprawdzone');
    expect(find({}, 'Flowy')).not.toContain('żaden');
    const tree = JSON.stringify(shellTree(input()));
    expect(tree).toContain('"paddingLeft":3');
  });

  it('puts the action of the item at the foot of its details, only in the focused section', () => {
    expect(find({}, 'zaimportuj')).toBe('i: wpisze „zaimportuj”');
    expect(lines().some((line) => line.includes('sprawdź środowisko'))).toBe(false);
    const staging = {
      group: 'p',
      section: 3,
      items: { envs: 'staging' },
    } as const;
    expect(find({ place: staging }, 'sprawdź środowisko')).toBe(
      's: wpisze „sprawdź środowisko staging”',
    );
  });

  const long = (count: number): Block => ({
    ...docs,
    rows: [
      {
        key: 'v1',
        cells: 'one',
        details: Array.from({ length: count }, (_, i) => detail(`L${String(i)}`, `v${String(i)}`)),
        actions: [],
      },
    ],
  });

  it('are cut to the short view with the line how many more, and Enter shows all of them', () => {
    const cut = lines({ blocks: [long(SHORT_LINES + 3)] });
    expect(cut.filter((line) => /^L\d/u.test(line))).toHaveLength(SHORT_LINES);
    expect(cut).toContain('… jeszcze 3 · Enter pokaż wszystkie');
    const all = lines({
      blocks: [long(SHORT_LINES + 3)],
      open: { docs: true },
    });
    expect(all.filter((line) => /^L\d/u.test(line))).toHaveLength(SHORT_LINES + 3);
    expect(all.some((line) => line.includes('jeszcze'))).toBe(false);
  });

  it('are not cut when they fit the short view', () => {
    const fits = lines({ blocks: [long(SHORT_LINES)] });
    expect(fits.some((line) => line.includes('jeszcze'))).toBe(false);
  });
});

describe('the focus of a row', () => {
  const coloured: ListRow = {
    key: 'local',
    cells: 'local  ✓ 1 d     ',
    parts: [{ text: 'local  ' }, { text: '✓ 1 d', color: 'success' }, { text: '     ' }],
    details: [],
    actions: [],
  };
  const other: ListRow = { ...coloured, key: 'other' };
  const block: Block = { ...envs, rows: [coloured, other] };
  const rowsOfTree = (focusSection: 'envs' | 'docs'): PanelNode[] =>
    buttonsOf(
      shellTree(
        input({
          blocks: [docs, block],
          place: { group: 'p', section: focusSection === 'envs' ? 3 : 2 },
        }),
      ),
    ).filter((b) => b.props.key?.startsWith('row:envs:'));
  const colorsOf = (node: PanelNode): unknown[] =>
    node.type === 'Button'
      ? node.children.flatMap((c) =>
          c.children.map((p) =>
            typeof p === 'string' || p.type === 'Link' ? undefined : p.props['color'],
          ),
        )
      : [];

  it('draws the row under the focus in one colour: the inversion is the focus, a state colour never fills it', () => {
    const [current, rest] = rowsOfTree('envs');
    expect(colorsOf(current as PanelNode).filter((c) => c !== undefined)).toEqual([]);
    expect(colorsOf(rest as PanelNode)).toContain('success');
  });

  it('keeps the state colour of the current row in a block that does not hold the focus', () => {
    const [current] = rowsOfTree('docs');
    expect(colorsOf(current as PanelNode)).toContain('success');
  });
});

describe('the footer', () => {
  const footer = (over: Partial<ShellInput> = {}): string => {
    const tree = shellTree(input(over));
    return textOfPanel(tree.children.at(-1) as PanelNode);
  };

  it('is the last child, after a block that grows, and its close is at the right', () => {
    const tree = shellTree(input());
    const grow = tree.children.at(-2) as PanelBox;
    expect(grow.props['flexGrow']).toBe(1);
    const last = tree.children.at(-1) as PanelBox;
    expect(last.props['justifyContent']).toBe('space-between');
    expect(footer().endsWith('Esc ✕')).toBe(true);
  });

  it('names the keys that work in a list: move, the groups, the whole section, refresh — no Tab to a section', () => {
    // Tab moves the ring of the surface like ↓; the panel cannot make it jump to the next section
    expect(footer()).toBe('↑↓ wybierz  p b u w grupy  f: cała sekcja  o: odśwież Esc ✕');
  });

  it('offers Enter to show all only when the current item has more, and Enter to fold when it is open', () => {
    const many: Block = {
      ...docs,
      rows: [
        {
          key: 'v1',
          cells: 'one',
          details: Array.from({ length: SHORT_LINES + 1 }, (_, i) => detail(`L${String(i)}`, 'x')),
          actions: [],
        },
      ],
    };
    expect(footer({ blocks: [many] })).toContain('Enter pokaż wszystkie');
    expect(footer({ blocks: [many], open: { docs: true } })).toContain('Enter zwiń');
    expect(footer({ blocks: [many], open: { docs: true } })).not.toContain('Enter pokaż');
    expect(footer()).not.toContain('Enter');
  });

  it('leaves out Tab when the group has a single section, and says Esc folds back in the full view', () => {
    expect(footer({ blocks: [docs] })).not.toContain('Tab');
    const full = footer({ full: 'docs' });
    expect(full).toContain('Esc wróć do wszystkich sekcji');
    expect(full).not.toContain('f: cała sekcja');
    expect(full).not.toContain('Tab');
  });

  it('says retry and no move keys in an error without rows, and nothing but the groups for soon', () => {
    const error: Block = { ...docs, state: 'error', reason: 'timeout', rows: [] };
    expect(footer({ blocks: [error] })).toContain('o: ponów');
    expect(footer({ blocks: [error] })).not.toContain('↑↓');
    const soon: Block = { section: 'flows', title: 'Budowa', summary: '', state: 'soon' };
    const text = footer({ place: { group: 'b', section: 1 }, blocks: [soon] });
    expect(text).toBe('p b u w grupy Esc ✕');
  });

  it('shows the notice of the last fill in place of the keys', () => {
    const text = footer({ notice: 'Wstawiono do promptu.' });
    expect(text).toContain('Wstawiono do promptu.');
    expect(text).not.toContain('↑↓');
    expect(text.endsWith('Esc ✕')).toBe(true);
  });

  it('is one line with a notice: the notice is cut to what the keys leave, never pushing them down', () => {
    const long = 'Wstawiono do promptu. Esc zamyka panel, Enter wysyła. Jeszcze jedno zdanie.';
    for (const columns of [50, 65, 73]) {
      const tree = shellTree(input({ columns, notice: long }));
      const row = tree.children.at(-1) as PanelBox;
      const keys = row.children[0] as PanelBox;
      expect(keys.props['flexWrap'], String(columns)).toBeUndefined();
      const text = textOfPanel(row);
      expect(text, String(columns)).not.toContain('\n');
      expect([...text].length, String(columns)).toBeLessThanOrEqual(columns);
      expect(text).toContain('f: cała sekcja');
      expect(text).toContain('o: odśwież');
      expect(text.endsWith('Esc ✕')).toBe(true);
    }
  });

  it('wraps, so that a narrow panel loses no key', () => {
    const tree = shellTree(input({ columns: 50 }));
    const row = tree.children.at(-1) as PanelBox;
    const keys = row.children[0] as PanelBox;
    expect(keys.props['flexWrap']).toBe('wrap');
    expect(minWidth(row)).toBeLessThanOrEqual(50);
  });
});

describe('the height', () => {
  it('is the height of the pane at least: a minimum height, so that the footer is at the bottom', () => {
    for (const rows of [10, 22, 40]) {
      expect(shellTree(input({ rows })).props['minHeight']).toBe(rows);
    }
    expect(shellTree(input({ rows: 0 })).props['minHeight']).toBe(1);
  });

  it('is not a fixed 22 rows: another pane height gives another tree', () => {
    expect(shellTree(input({ rows: 12 })).props['minHeight']).not.toBe(
      shellTree(input({ rows: 40 })).props['minHeight'],
    );
  });
});

describe('the full view of a section', () => {
  it('draws only that block, whatever the others hold', () => {
    const all = lines({ full: 'envs' });
    expect(all.some((line) => line.startsWith('Środowiska'))).toBe(true);
    expect(all.some((line) => line.startsWith('Dokumentacja'))).toBe(false);
  });
});

describe('the states', () => {
  const state = (block: Partial<Block>, over: Partial<ShellInput> = {}) =>
    lines({ blocks: [{ ...docs, rows: [], ...block }], ...over });

  it('shows the old rows dim with a dim "refreshing" in the title, and no Progress (its text is English)', () => {
    const tree = shellTree(input({ blocks: [{ ...docs, refreshing: true }] }));
    expect(JSON.stringify(tree)).not.toContain('"type":"Progress"');
    expect(textOfPanel(tree)).not.toContain('Running');
    expect(textOfPanel(tree)).toContain('odświeżam…');
    expect(textOfPanel(tree)).toContain('▸2.21.2');
    expect(textOfPanel(tree)).not.toContain('2 wersje');
  });

  it('shows a red line with the reason above the old rows on an error', () => {
    const tree = shellTree(input({ blocks: [{ ...docs, state: 'error', reason: 'timeout' }] }));
    const text = textOfPanel(tree).split('\n');
    const at = text.findIndex((line) => line.includes('Nie udało się odświeżyć'));
    expect(text[at]).toContain('timeout');
    expect(text.findIndex((line) => line.includes('2.21.2'))).toBeGreaterThan(at);
    expect(JSON.stringify(tree)).toContain('"color":"error"');
    expect(textOfPanel(tree)).toContain('o: ponów');
  });

  it('says a known reason in words and keeps its code dim after it', () => {
    const tree = shellTree(input({ blocks: [{ ...docs, state: 'error', reason: 'no_data' }] }));
    const line = textOfPanel(tree)
      .split('\n')
      .find((item) => item.includes('Nie udało się odświeżyć'));
    expect(line).toContain('odpowiedź bez oczekiwanych danych');
    expect(line).toContain('(no_data)');
    const other = textOfPanel(
      shellTree(input({ blocks: [{ ...docs, state: 'error', reason: 'code:not_found' }] })),
    );
    expect(other).toContain('code:not_found');
  });

  it('is loading with one dim line, and empty with a sentence and the phrase with its key', () => {
    expect(
      state({ state: 'loading' }).some((line) => line.includes('Wczytuję: Dokumentacja API')),
    ).toBe(true);
    const empty = state({ state: 'empty', emptyText: 'Brak dokumentacji.', phrase: 'zaimportuj' });
    expect(empty).toContain('Brak dokumentacji.');
    expect(empty.some((line) => line.includes('„zaimportuj”') && line.includes('i: '))).toBe(true);
    const bare = state({ state: 'empty', emptyText: 'Brak.' });
    expect(bare.some((line) => line.includes('i: '))).toBe(false);
  });

  it('says coming soon in a single block for a group without sections yet', () => {
    const soon: Block = { section: 'flows', title: 'Budowa', summary: '', state: 'soon' };
    const text = lines({ place: { group: 'b', section: 1 }, blocks: [soon] });
    expect(text.filter((line) => line === 'wkrótce')).toHaveLength(1);
    expect(text.some((line) => line.startsWith('Budowa'))).toBe(true);
    expect(SECTIONS.b.length).toBeGreaterThan(1);
  });

  it('says it in English too', () => {
    const text = lines({ locale: 'en' });
    expect(text.some((line) => line.includes('↑↓ select'))).toBe(true);
    expect(text.some((line) => line.includes('Tab'))).toBe(false);
    expect(text.some((line) => line.includes('▸2.21.2'))).toBe(true);
  });
});

describe('no own list window', () => {
  it('the panel has no window, filter or scroll code left', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = new URL('../../src/panel/', import.meta.url);
    const source = readdirSync(dir)
      .map((name) => readFileSync(new URL(name, dir), 'utf8'))
      .join('\n');
    expect(source).not.toMatch(
      /visibleRows|windowOf|ringStep|counterText|needsFilter|CHROME_ROWS/u,
    );
    // The one text field the panel has is the editor of a traffic profile (drawn by the tree, the shell and the
    // elements); a list has no filter field.
    const EDITOR_FILES = ['tree.ts', 'shell.ts', 'elements.ts'];
    const others = readdirSync(dir)
      .filter((name) => !EDITOR_FILES.includes(name))
      .map((name) => readFileSync(new URL(name, dir), 'utf8'))
      .join('\n');
    expect(others).not.toMatch(/type: 'Input'|Input\(/u);
    expect(source).not.toMatch(/filter(?:ed)?Input|query:\s*string/u);
    const register = readFileSync(new URL('../../src/register.ts', import.meta.url), 'utf8');
    expect(register).not.toMatch(/ui\.scroll|panel\.offset|panel\.filter/u);
  });

  it('uses KEY letters that exist', () => {
    expect(Object.values(KEY).sort()).toEqual([
      'a',
      'c',
      'd',
      'e',
      'f',
      'h',
      'i',
      'n',
      'o',
      'r',
      's',
      'x',
    ]);
  });
});
