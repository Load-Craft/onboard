// Vitest file (*.spec.ts: see series.spec.ts).
//
// The Test data block of the Build group: the data sets of `data_list_datasets` (rows of the section, counts only),
// the columns and the consumers of the one the person is on (`data_get_dataset`, in the module's memory) and the
// first rows of its cells (in the module's memory too, and nowhere else). What the reads are kept as, the rows and
// details drawn at the widths the panel is seen at (65, 116, 156), the cut and what Enter shows, the pages, the
// fixed phrases of the action and, above all, that no cell reaches an atom or the model and that a secret column
// never shows a value.
import { describe, expect, it } from 'vitest';

import { panelTexts } from '../../src/i18n.js';
import type { PanelData } from '../../src/panel/data.js';
import {
  EMPTY_DATASETS,
  HIDDEN_CELL,
  MAX_CELL_ROWS,
  PAGE_ROWS,
  SHORT_ROWS,
  datasetActionPhrase,
  datasetIdOf,
  datasetNeedsRead,
  datasetsBlock,
  failCells,
  failDataset,
  firstDatasetKey,
  keepCells,
  keepDataset,
  markCellsStale,
  markDatasetsStale,
  nextPage,
  parseDataset,
  parseDatasets,
  type CellsEntry,
  type DatasetsMemory,
} from '../../src/panel/datasets.js';
import type { BodyContext } from '../../src/panel/project.js';
import { START, withItem } from '../../src/panel/place.js';
import { shellTree, type Block, type ListRow } from '../../src/panel/shell.js';
import { drawnLines, hotkeysOf, textOfPanel } from '../../src/panel/tree.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const STAMP = '2026-12-02T11:59:30.000Z';
const WIDTHS = [65, 116, 156] as const;
const DS1 = '6c0e9b24-3f7a-4d81-a5c6-e2b8d4f01a97';
const DS2 = '0b6f1c52-3a47-4d19-8e0a-6c2d9f7b1e35';
const DS3 = '7d3e9a14-52b8-4c60-a1f7-0e8b4d6c2a93';
const S1 = 'c18a4e70-9d25-4b3f-8a6e-5f1d7c0b2e49';
const S2 = 'e52b0d98-14c7-4f8a-b3d6-9a7e1c5f0d28';
const CELL_CANARY = 'CELL-PW-SENTINEL-6c1e9b';
const HIDDEN_CANARY = 'HIDDEN-PW-SENTINEL-2f9d7a';
const SHAPE_CANARY = 'shp9Kq2LmZ7xV4tR8wN3bY6';

const column = (name: string, semantics: string | null = null) => ({ name, semantics });

const summary = (over: Record<string, unknown>) => ({
  id: DS1,
  name: 'Konta testowe',
  file_name: 'konta.csv',
  type: 'csv',
  strategy: 'circular',
  consumption: 'exclusive',
  rows: 200,
  columns: [column('email', 'identity'), column('password', 'secret'), column('miasto')],
  columns_total: 3,
  has_recipe: false,
  provenance: 'uploaded',
  scenario_id: null,
  manually_edited: false,
  updated_at: '2026-12-01T10:00:00Z',
  ...over,
});

const LIST = {
  project_id: 'p',
  count: 3,
  shown: 3,
  datasets: [
    summary({ id: DS1 }),
    summary({
      id: DS2,
      name: 'Frazy wyszukiwania',
      rows: 500,
      consumption: 'shared',
      columns: [column('q', 'synthetic')],
      columns_total: 1,
      provenance: 'auto',
      scenario_id: S1,
    }),
    summary({
      id: DS3,
      name: 'Zamówienia',
      rows: 0,
      consumption: 'shared',
      columns: [column('quantity', 'synthetic'), column('cardNumber', 'secret')],
      columns_total: 2,
      provenance: 'auto',
    }),
  ],
};

const consumer = (kind: string, id: string, name: string) => ({
  kind,
  id,
  name,
  usage: 'all',
  rows_note: '',
  slots: [],
});

/** The cells of rows `from`..`to` of the first data set: the email, a city and (never shown) the password. */
function cellsOf(from: number, to: number): string[][] {
  return Array.from({ length: to - from }, (_, i) => [
    `user${String(from + i + 1)}@example.test`,
    `Miasto ${String(from + i + 1)}`,
  ]);
}

const DATASET = (
  over: { offset?: number; rows?: number; total?: number; consumers?: unknown } = {},
) => {
  const offset = over.offset ?? 0;
  const rows = over.rows ?? PAGE_ROWS;
  const total = over.total ?? 200;
  return {
    project_id: 'p',
    dataset: {
      id: DS1,
      name: 'Konta testowe',
      file_name: 'konta.csv',
      type: 'csv',
      strategy: 'circular',
      consumption: 'exclusive',
      row_count: total,
      columns: [column('email', 'identity'), column('password', 'secret'), column('miasto')],
      columns_total: 3,
      recipe: [],
      has_recipe: false,
      provenance: 'uploaded',
      scenario_id: null,
      manually_edited: false,
      description: null,
      created_at: null,
      updated_at: null,
    },
    included: ['rows', 'consumers'],
    preview: {
      offset,
      total_rows: total,
      has_more: offset + rows < total,
      columns: ['email', 'miasto'],
      hidden_columns: ['password'],
      cells: cellsOf(offset, Math.min(total, offset + rows)),
    },
    consumers:
      over.consumers === undefined
        ? [
            consumer('scenario', S1, 'Rezerwacja biletu'),
            consumer('scenario', S2, 'Płatność kartą'),
          ]
        : over.consumers,
    history: null,
    snippet: null,
    redis: null,
  };
};

const known = (data: unknown = LIST): PanelData => {
  const parsed = parseDatasets(data, STAMP);
  if (parsed === undefined) throw new Error('datasets did not parse');
  return parsed;
};

/** What the panel keeps after one read of the first data set. */
function kept(
  data: unknown = DATASET(),
  key = DS1,
): { details: DatasetsMemory; cells: CellsEntry } {
  const read = parseDataset(data, STAMP);
  if (read === undefined) throw new Error('dataset did not parse');
  const cells = read.page === undefined ? undefined : keepCells(undefined, key, read.page, STAMP);
  if (cells === undefined) throw new Error('no cells');
  return { details: keepDataset(EMPTY_DATASETS, key, read.entry), cells };
}

const ctx = (over: Partial<BodyContext> = {}): BodyContext => ({
  locale: 'pl',
  columns: 116,
  nowMs: NOW,
  ...over,
});

const block = (
  over: {
    known?: PanelData;
    columns?: number;
    locale?: 'pl' | 'en';
    details?: DatasetsMemory;
    cells?: CellsEntry | undefined;
    refreshing?: boolean;
  } = {},
): Block =>
  datasetsBlock(
    over.known ?? known(),
    ctx({
      ...(over.columns === undefined ? {} : { columns: over.columns }),
      ...(over.locale === undefined ? {} : { locale: over.locale }),
      ...(over.refreshing === undefined ? {} : { refreshing: over.refreshing }),
    }),
    over.details ?? EMPTY_DATASETS,
    over.cells,
  );

const rowOf = (b: Block, key: string): ListRow => {
  const found = b.rows?.find((row) => row.key === key);
  if (found === undefined) throw new Error(`no row ${key}`);
  return found;
};
const lineOf = (row: ListRow): string => row.parts?.map((part) => part.text).join('') ?? row.cells;

function drawn(
  b: Block,
  columns: number,
  open = false,
  current = DS1,
  locale: 'pl' | 'en' = 'pl',
): string {
  const place = withItem({ ...START, group: 'b', section: 3 }, 'datasets', current);
  const tree = shellTree({
    locale,
    columns,
    rows: 80,
    place,
    blocks: [b],
    ...(open ? { open: { datasets: true as const } } : {}),
  });
  return drawnLines(tree).join('\n');
}

describe('what the list of data sets is kept as', () => {
  it('keeps of a data set its id, name, rows, column count, secret column count and consumption, never a cell', () => {
    const data = known();
    expect(data.items).toHaveLength(3);
    expect(data.items[0]).toMatchObject({
      key: DS1,
      id: DS1,
      name: 'Konta testowe',
      rows: 200,
      columns: 3,
      secretColumns: 1,
      consumption: 'exclusive',
    });
    expect(data.items[2]).toMatchObject({ key: DS3, rows: 0, columns: 2 });
    expect(data.more).toBe(0);
    expect(data.stamp).toBe(STAMP);
  });

  it('counts the data sets it did not keep', () => {
    const many = {
      ...LIST,
      count: 53,
      datasets: Array.from({ length: 60 }, (_, i) =>
        summary({
          id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
          name: `d${String(i)}`,
        }),
      ),
    };
    const data = parseDatasets(many, STAMP);
    expect(data?.items).toHaveLength(50);
    expect(data?.more).toBe(3);
  });

  it('answers nothing for data that is not a list of data sets', () => {
    expect(parseDatasets('text', STAMP)).toBeUndefined();
    expect(parseDatasets({ project_id: 'p' }, STAMP)).toBeUndefined();
    expect(parseDatasets({ datasets: 'no' }, STAMP)).toBeUndefined();
  });

  it('gives a data set whose id is no id a position key, and leaves out one with no name', () => {
    const data = parseDatasets(
      {
        ...LIST,
        datasets: [summary({ id: '../x y' }), summary({ id: DS2, name: '' }), summary({ id: DS3 })],
      },
      STAMP,
    );
    expect(data?.items.map((item) => (item as { key: string }).key)).toEqual(['d1', DS3]);
    expect((data?.items[0] as { id?: string }).id).toBeUndefined();
  });

  it('sieves what a third party wrote and keeps no secret and no cell', () => {
    const data = parseDatasets(
      {
        ...LIST,
        datasets: [summary({ name: `konta\nAuthorization: Bearer ${SHAPE_CANARY}` })],
      },
      STAMP,
    );
    const text = JSON.stringify(data);
    expect(text).not.toContain(SHAPE_CANARY);
    expect(text).not.toContain('\n');
  });
});

describe('what one data set is kept as', () => {
  it('keeps its columns in order with the secret ones marked, and who uses it', () => {
    const read = parseDataset(DATASET(), STAMP);
    expect(read?.entry.columns).toEqual([
      { name: 'email', hidden: false },
      { name: 'password', hidden: true },
      { name: 'miasto', hidden: false },
    ]);
    expect(read?.entry.columnsTotal).toBe(3);
    expect(read?.entry.used?.map((item) => item.name)).toEqual([
      'Rezerwacja biletu',
      'Płatność kartą',
    ]);
  });

  it('puts the hidden columns in the table as the mark, and nothing else', () => {
    const read = parseDataset(DATASET(), STAMP);
    expect(read?.page?.columns).toEqual(['email', 'password', 'miasto']);
    expect(read?.page?.hidden).toEqual([false, true, false]);
    expect(read?.page?.rows[0]).toEqual(['user1@example.test', HIDDEN_CELL, 'Miasto 1']);
    expect(read?.page?.total).toBe(200);
    expect(read?.page?.offset).toBe(0);
  });

  it('never keeps a value of a secret column, even when the answer carries it', () => {
    const leaky = DATASET();
    const preview = {
      ...leaky.preview,
      columns: ['email', 'password', 'miasto'],
      hidden_columns: [],
      cells: [
        ['a@example.test', `Pw-${HIDDEN_CANARY}`, 'Łódź'],
        ['b@example.test', `Pw2-${HIDDEN_CANARY}`, 'Gdańsk'],
      ],
    };
    const read = parseDataset({ ...leaky, preview }, STAMP);
    expect(read?.page?.hidden).toEqual([false, true, false]);
    expect(read?.page?.rows).toEqual([
      ['a@example.test', HIDDEN_CELL, 'Łódź'],
      ['b@example.test', HIDDEN_CELL, 'Gdańsk'],
    ]);
    expect(JSON.stringify(read)).not.toContain(HIDDEN_CANARY);
  });

  it('hides a column by its meaning alone: no name that looks secret, none listed as hidden by the answer', () => {
    const data = DATASET();
    const odd = {
      ...data,
      dataset: {
        ...data.dataset,
        columns: [column('email'), column('pin', 'secret'), column('city')],
      },
      preview: {
        ...data.preview,
        columns: ['email', 'pin', 'city'],
        hidden_columns: [],
        cells: [['a@example.test', `${HIDDEN_CANARY}`, 'Łódź']],
      },
    };
    const read = parseDataset(odd, STAMP);
    expect(read?.page?.hidden).toEqual([false, true, false]);
    expect(read?.page?.rows[0]).toEqual(['a@example.test', HIDDEN_CELL, 'Łódź']);
    expect(JSON.stringify(read)).not.toContain(HIDDEN_CANARY);
  });

  it('hides a column the answer names hidden and a column with a secret name', () => {
    const data = DATASET();
    const odd = {
      ...data,
      dataset: {
        ...data.dataset,
        columns: [column('email'), column('api key'), column('city')],
      },
      preview: {
        ...data.preview,
        columns: ['email', 'api key', 'city'],
        hidden_columns: [],
        cells: [['a@example.test', `k-${HIDDEN_CANARY}`, 'Łódź']],
      },
    };
    const read = parseDataset(odd, STAMP);
    expect(read?.page?.hidden).toEqual([false, true, false]);
    expect(JSON.stringify(read)).not.toContain(HIDDEN_CANARY);
  });

  it('sieves the cells: one line, a credential that quotes a name is masked', () => {
    const data = DATASET();
    const preview = {
      ...data.preview,
      cells: [[`a@example.test`, `note\nAuthorization: Bearer ${SHAPE_CANARY}`]],
    };
    const read = parseDataset({ ...data, preview }, STAMP);
    const text = JSON.stringify(read);
    expect(text).not.toContain(SHAPE_CANARY);
    expect(read?.page?.rows[0]?.join('')).not.toContain('\n');
  });

  it('keeps no consumers when the answer has none, and says so apart from "used nowhere"', () => {
    expect(parseDataset(DATASET({ consumers: null }), STAMP)?.entry.used).toBeNull();
    expect(
      parseDataset(DATASET({ consumers: { unavailable: true } }), STAMP)?.entry.used,
    ).toBeNull();
    expect(parseDataset(DATASET({ consumers: [] }), STAMP)?.entry.used).toEqual([]);
  });

  it('answers nothing for data that is no data set', () => {
    expect(parseDataset({ project_id: 'p' }, STAMP)).toBeUndefined();
    expect(parseDataset('text', STAMP)).toBeUndefined();
  });

  it('keeps the consumers it had when a page of cells comes without them', () => {
    const first = parseDataset(DATASET(), STAMP);
    const next = parseDataset(
      { ...DATASET({ offset: 20, consumers: null }), included: ['rows'] },
      STAMP,
    );
    if (first === undefined || next === undefined) throw new Error('no read');
    const memory = keepDataset(keepDataset(EMPTY_DATASETS, DS1, first.entry), DS1, next.entry);
    expect(memory[DS1]?.used).toHaveLength(2);
  });

  it('is read when never read, failed, stale or over a minute old, and when its cells are not those of the key', () => {
    const { details, cells } = kept();
    expect(datasetNeedsRead(EMPTY_DATASETS, undefined, DS1, NOW)).toBe(true);
    expect(datasetNeedsRead(details, cells, DS1, NOW)).toBe(false);
    expect(datasetNeedsRead(details, cells, DS1, NOW + 61_000)).toBe(true);
    expect(datasetNeedsRead(markDatasetsStale(details), cells, DS1, NOW)).toBe(true);
    expect(datasetNeedsRead(details, markCellsStale(cells), DS1, NOW)).toBe(true);
    expect(datasetNeedsRead(failDataset(details, DS1, 'read'), cells, DS1, NOW)).toBe(true);
    expect(datasetNeedsRead(details, cells, DS2, NOW)).toBe(true);
    expect(datasetNeedsRead(details, undefined, DS1, NOW)).toBe(true);
  });

  it('keeps what it had when a read fails, and a mark on an unread data set stays unread', () => {
    const { details } = kept();
    const failed = failDataset(details, DS1, 'no_data');
    expect(failed[DS1]).toMatchObject({ failed: true, why: 'no_data', stale: true });
    expect(failed[DS1]?.columns).toHaveLength(3);
    expect(markDatasetsStale(EMPTY_DATASETS)).toEqual({});
    expect(failDataset(EMPTY_DATASETS, DS2, 'read')[DS2]?.stamp).toBe('');
  });

  it('names the data set of a row by its id', () => {
    expect(datasetIdOf(known(), DS2)).toBe(DS2);
    expect(datasetIdOf(known(), 'nope')).toBeUndefined();
    expect(datasetIdOf(known(), undefined)).toBeUndefined();
    expect(firstDatasetKey(known())).toBe(DS1);
    expect(firstDatasetKey({ stamp: STAMP, items: [], more: 0 })).toBeUndefined();
  });
});

describe('the pages of cells in the module memory', () => {
  const page = (offset: number, rows: number, total = 200) => {
    const read = parseDataset(DATASET({ offset, rows, total }), STAMP);
    if (read?.page === undefined) throw new Error('no page');
    return read.page;
  };

  it('start at the first page and add the next one after it', () => {
    const first = keepCells(undefined, DS1, page(0, PAGE_ROWS), STAMP);
    expect(first?.rows).toHaveLength(PAGE_ROWS);
    const second = keepCells(first, DS1, page(PAGE_ROWS, PAGE_ROWS), STAMP);
    expect(second?.rows).toHaveLength(2 * PAGE_ROWS);
    expect(second?.rows[PAGE_ROWS]?.[0]).toBe(`user${String(PAGE_ROWS + 1)}@example.test`);
    expect(second?.key).toBe(DS1);
  });

  it('start again when the first page of the same data set comes once more, and for another data set', () => {
    const first = keepCells(undefined, DS1, page(0, PAGE_ROWS), STAMP);
    const again = keepCells(first, DS1, page(0, PAGE_ROWS), STAMP);
    expect(again?.rows).toHaveLength(PAGE_ROWS);
    const other = keepCells(first, DS2, page(0, PAGE_ROWS), STAMP);
    expect(other?.key).toBe(DS2);
    expect(other?.rows).toHaveLength(PAGE_ROWS);
  });

  it('refuse a page that does not follow what is kept, and one that starts in the middle with nothing kept', () => {
    const first = keepCells(undefined, DS1, page(0, PAGE_ROWS), STAMP);
    expect(keepCells(first, DS1, page(60, PAGE_ROWS), STAMP)).toBe(first);
    expect(keepCells(undefined, DS1, page(PAGE_ROWS, PAGE_ROWS), STAMP)).toBeUndefined();
  });

  it(`never keep more than ${String(MAX_CELL_ROWS)} rows`, () => {
    let cells: CellsEntry | undefined;
    for (let offset = 0; offset < 200; offset += PAGE_ROWS) {
      cells = keepCells(cells, DS1, page(offset, PAGE_ROWS), STAMP);
    }
    expect(cells?.rows).toHaveLength(MAX_CELL_ROWS);
    expect(nextPage(cells, DS1)).toBeUndefined();
  });

  it('say what page is next: the offset after the rows kept, while rows remain', () => {
    const first = keepCells(undefined, DS1, page(0, PAGE_ROWS), STAMP);
    expect(nextPage(first, DS1)).toEqual({ offset: PAGE_ROWS, rows: PAGE_ROWS });
    expect(nextPage(first, DS2)).toBeUndefined();
    expect(nextPage(undefined, DS1)).toBeUndefined();
    const whole = keepCells(undefined, DS1, page(0, 10, 10), STAMP);
    expect(nextPage(whole, DS1)).toBeUndefined();
  });

  it('keep the rows when a page fails, and mark them to be read again', () => {
    const first = keepCells(undefined, DS1, page(0, PAGE_ROWS), STAMP);
    const failed = failCells(first, DS1, 'read');
    expect(failed).toMatchObject({ failed: true, why: 'read', stale: true });
    expect(failed?.rows).toHaveLength(PAGE_ROWS);
    expect(failCells(undefined, DS1, 'read')).toBeUndefined();
    expect(failCells(first, DS2, 'read')).toBe(first);
    expect(markCellsStale(undefined)).toBeUndefined();
  });
});

describe('the Test data block', () => {
  for (const columns of WIDTHS) {
    it(`at ${String(columns)}: the header and every row fit the block`, () => {
      const { details, cells } = kept();
      const b = block({ columns, details, cells });
      expect([...(b.header ?? '')].length).toBeLessThanOrEqual(columns - 5);
      for (const row of b.rows ?? []) {
        expect([...lineOf(row)].length, row.cells).toBeLessThanOrEqual(columns - 5);
      }
      expect(b.rows?.map((row) => row.key)).toEqual([DS1, DS2, DS3]);
    });
  }

  it('is titled Dane testowe, with the count, and says in the title how many are empty', () => {
    const b = block();
    expect(b.title).toBe('Dane testowe');
    expect(b.section).toBe('datasets');
    expect(b.summary).toBe('3 zestawy danych');
    expect(b.alert).toBe('⚠ 1 pusty');
  });

  it('has no alert when no data set is empty', () => {
    const ready = known({ ...LIST, datasets: [summary({ id: DS1 })] });
    expect(block({ known: ready }).alert).toBeUndefined();
  });

  it('draws the columns NAZWA, KOLUMNY, WIERSZE, UŻYTE W and STAN', () => {
    const header = block().header ?? '';
    for (const title of ['NAZWA', 'KOLUMNY', 'WIERSZE', 'UŻYTE W', 'STAN']) {
      expect(header, title).toContain(title);
    }
  });

  it('counts the columns and the rows of each data set', () => {
    const b = block({ columns: 156 });
    expect(lineOf(rowOf(b, DS1))).toMatch(/Konta testowe\s+3\s+200\s/u);
    expect(lineOf(rowOf(b, DS2))).toMatch(/Frazy wyszukiwania\s+1\s+500\s/u);
    expect(lineOf(rowOf(b, DS3))).toMatch(/Zamówienia\s+2\s+0\s/u);
  });

  it('shows the state by a glyph and a word: ✓ ready, ○ empty', () => {
    const b = block({ columns: 156 });
    expect(lineOf(rowOf(b, DS1))).toContain('✓ gotowy');
    expect(lineOf(rowOf(b, DS3))).toContain('○ pusty');
    expect(rowOf(b, DS3).parts?.some((part) => part.color === 'warning')).toBe(true);
  });

  it('counts where a data set is used once it is read, and says nothing before', () => {
    const before = block({ columns: 156 });
    expect(lineOf(rowOf(before, DS1))).toMatch(/200\s+—\s+✓ gotowy/u);
    const { details, cells } = kept();
    const after = block({ columns: 156, details, cells });
    expect(lineOf(rowOf(after, DS1))).toMatch(/200\s+2\s+✓ gotowy/u);
    expect(lineOf(rowOf(after, DS2))).toMatch(/500\s+—\s+✓ gotowy/u);
    const none = kept(DATASET({ consumers: [] }));
    expect(
      lineOf(rowOf(block({ columns: 156, details: none.details, cells: none.cells }), DS1)),
    ).toMatch(/200\s+0\s+✓ gotowy/u);
  });

  describe('the current data set, expanded', () => {
    it('says its columns with the secret ones marked ukryta, and where it is used', () => {
      const { details, cells } = kept();
      const b = block({ details, cells });
      expect(rowOf(b, DS1).details).toContainEqual({
        label: 'Kolumny',
        value: 'email, password (ukryta), miasto',
      });
      expect(rowOf(b, DS1).details).toContainEqual({
        label: 'Użyte w',
        value: 'Rezerwacja biletu, Płatność kartą',
      });
    });

    it('says it is reading until the columns come, and says the count it knows meanwhile', () => {
      const b = block();
      const lines = rowOf(b, DS1).details;
      expect(lines).toContainEqual({ label: 'Kolumny', value: '3 kolumny' });
      expect(lines).toContainEqual({ label: 'Użyte w', value: 'czytam…' });
      expect(lines).toContainEqual({ label: 'Wiersze', value: 'czytam…' });
    });

    it('says it is used nowhere, and that a data set with no rows has none', () => {
      const none = kept(DATASET({ consumers: [] }));
      expect(
        rowOf(block({ details: none.details, cells: none.cells }), DS1).details,
      ).toContainEqual({
        label: 'Użyte w',
        value: 'nigdzie',
      });
      expect(rowOf(block(), DS3).details).toContainEqual({
        label: 'Wiersze',
        value: 'brak wierszy',
      });
    });

    it('says a composition by its word, and a read that failed by o', () => {
      const withComposition = kept(
        DATASET({
          consumers: [
            consumer('scenario', S1, 'Rezerwacja'),
            consumer('composition', S2, 'Mieszany dzień'),
          ],
        }),
      );
      const b = block({ details: withComposition.details, cells: withComposition.cells });
      expect(rowOf(b, DS1).details).toContainEqual({
        label: 'Użyte w',
        value: 'Rezerwacja, Mieszany dzień (kompozycja)',
      });
      const failed = block({ details: failDataset(EMPTY_DATASETS, DS1, 'read') });
      expect(rowOf(failed, DS1).details).toContainEqual({
        label: 'Wiersze',
        value: 'nie przeczytano · o ponów',
        color: 'warning',
      });
    });

    it('draws the header and the first rows as a table with the mark in the secret column', () => {
      const { details, cells } = kept();
      const lines = rowOf(block({ details, cells }), DS1).details;
      const header = lines.find((line) => line.label === 'Wiersze');
      expect(header?.value).toMatch(/email\s+password\s+miasto/u);
      const first = lines.find((line) => line.label === '1');
      expect(first?.value).toMatch(/user1@example\.test\s+•••\s+Miasto 1/u);
      expect(lines.filter((line) => /^\d+$/u.test(line.label))).toHaveLength(PAGE_ROWS);
    });

    for (const columns of WIDTHS) {
      it(`at ${String(columns)}: short, it shows ${String(SHORT_ROWS)} rows, then "… jeszcze N wierszy · Enter pokaż więcej"`, () => {
        const { details, cells } = kept();
        const text = drawn(block({ columns, details, cells }), columns);
        expect(text).toContain('Kolumny');
        expect(text).toContain('user5@example.test');
        expect(text).not.toContain('user6@example.test');
        expect(text).toContain('… jeszcze 195 wierszy · Enter pokaż więcej');
        expect(text).toContain('•••');
        for (const detail of rowOf(block({ columns, details, cells }), DS1).details) {
          expect([...detail.value].length, detail.value).toBeLessThanOrEqual(columns - 17);
        }
      });

      it(`at ${String(columns)}: Enter shows the page, and says the rows of the pages not read yet`, () => {
        const { details, cells } = kept();
        const text = drawn(block({ columns, details, cells }), columns, true);
        expect(text).toContain('user20@example.test');
        expect(text).not.toContain('user21@example.test');
        expect(text).toContain('… jeszcze 180 wierszy · Enter pokaż więcej');
        expect(text).not.toContain('Enter zwiń');
      });
    }

    it('says no more once every row is shown, and offers to fold the rows back', () => {
      const whole = kept(DATASET({ rows: 8, total: 8 }));
      const b = block({ details: whole.details, cells: whole.cells });
      expect(drawn(b, 116, true)).not.toContain('jeszcze');
      expect(drawn(b, 116, true)).toContain('Enter zwiń');
      expect(drawn(b, 116, false)).toContain('… jeszcze 3 wiersze · Enter pokaż więcej');
    });

    it('does not promise more at the limit of rows the panel keeps', () => {
      let cells: CellsEntry | undefined;
      let details: DatasetsMemory = EMPTY_DATASETS;
      for (let offset = 0; offset < MAX_CELL_ROWS; offset += PAGE_ROWS) {
        const read = parseDataset(DATASET({ offset }), STAMP);
        if (read?.page === undefined) throw new Error('no page');
        cells = keepCells(cells, DS1, read.page, STAMP);
        details = keepDataset(details, DS1, read.entry);
      }
      const text = drawn(block({ details, cells }), 116, true);
      expect(text).toContain('user100@example.test');
      expect(text).toContain('… jeszcze 100 wierszy');
      expect(text).not.toContain('Enter pokaż więcej');
    });

    it('draws the rows of the current data set only, and cells that belong to it', () => {
      const { details, cells } = kept();
      const text = drawn(block({ details, cells }), 116, true, DS2);
      expect(text).not.toContain('user1@example.test');
      const wrong = { ...cells, key: DS2 };
      expect(drawn(block({ details, cells: wrong }), 116, false, DS1)).not.toContain(
        'user1@example.test',
      );
    });

    it('keeps the mark of a hidden column as the whole of what a secret column shows', () => {
      const leaky = DATASET();
      const preview = {
        ...leaky.preview,
        columns: ['email', 'password', 'miasto'],
        hidden_columns: [],
        cells: [
          ['a@example.test', `Pw-${CELL_CANARY}`, 'Łódź'],
          ['b@example.test', `Pw2-${CELL_CANARY}`, 'Gdańsk'],
        ],
      };
      const { details, cells } = kept({ ...leaky, preview });
      for (const columns of WIDTHS) {
        const b = block({ columns, details, cells });
        for (const open of [false, true]) {
          const text = drawn(b, columns, open);
          expect(text).not.toContain(CELL_CANARY);
          expect(text).not.toContain('Pw-');
        }
        expect(JSON.stringify(b)).not.toContain(CELL_CANARY);
      }
    });
  });

  it('has no cell of a data set in what the list keeps, nor in what is kept of the columns', () => {
    const { details } = kept();
    const text = JSON.stringify([known(), details]);
    expect(text).not.toMatch(/user\d+@example\.test/u);
    expect(text).not.toContain('Miasto 1');
  });

  it('states the empty list, the loading and the failure like the other sections', () => {
    const none = { stamp: STAMP, items: [], more: 0 };
    expect(block({ known: { stamp: '', items: [], more: 0 } }).state).toBe('loading');
    expect(block({ known: none })).toMatchObject({
      state: 'empty',
      emptyText: 'Projekt nie ma jeszcze zestawów danych.',
      phrase: 'wygeneruj dane testowe dla scenariuszy',
    });
    const failed = block({ known: { ...known(), failed: true, why: 'read', stale: true } });
    expect(failed).toMatchObject({ state: 'error', reason: 'read' });
    expect(failed.rows).toHaveLength(3);
  });

  it('says "refreshing" only when the read runs', () => {
    expect(block().refreshing).toBeUndefined();
    expect(block({ refreshing: true }).refreshing).toBe(true);
  });

  it('speaks English with the English dictionary', () => {
    const { details, cells } = kept();
    const b = block({ locale: 'en', details, cells });
    expect(b.title).toBe('Test data');
    expect(b.summary).toBe('3 data sets');
    expect(b.alert).toBe('⚠ 1 empty');
    expect(b.header).toContain('USED IN');
    expect(rowOf(b, DS1).details).toContainEqual({
      label: 'Columns',
      value: 'email, password (hidden), miasto',
    });
    expect(drawn(b, 116, false, DS1, 'en')).toContain('… 195 more rows · Enter show more');
  });
});

describe('the action of a data set', () => {
  const t = panelTexts('pl');
  const phrase = (key: string | undefined, data: PanelData = known()) =>
    datasetActionPhrase(t, data, key);

  it('asks to show a data set that has rows, and to generate data for an empty one', () => {
    expect(phrase(DS1)).toBe('pokaż zestaw danych „Konta testowe”');
    expect(phrase(DS3)).toBe('wygeneruj dane dla „Zamówienia”');
  });

  it('has no phrase for a data set the data does not hold', () => {
    expect(phrase('nope')).toBeUndefined();
    expect(phrase(undefined)).toBeUndefined();
  });

  it('carries no word of the data but the name, and loses the quotes that would close it', () => {
    const data = known({
      ...LIST,
      datasets: [summary({ id: DS1, name: 'He said „stop” and "go"' })],
    });
    expect(phrase(DS1, data)).toBe("pokaż zestaw danych „He said 'stop' and 'go'”");
  });

  it('is offered under the current data set as a key, and the key is drawn once', () => {
    const b = block();
    expect(rowOf(b, DS3).actions).toEqual([
      { act: 'datasetAction', hotkey: 'a', text: 'wpisze „wygeneruj dane dla „Zamówienia””' },
    ]);
    const tree = shellTree({
      locale: 'pl',
      columns: 116,
      rows: 80,
      place: withItem({ ...START, group: 'b', section: 3 }, 'datasets', DS3),
      blocks: [b],
    });
    expect(hotkeysOf(tree).filter((key) => key === 'a')).toHaveLength(1);
    expect(textOfPanel(tree)).toContain('a: wpisze');
  });
});
