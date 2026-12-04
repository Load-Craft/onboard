/**
 * The Test data block of the Build group: the data sets of the project (`data_list_datasets`, one row each
 * with its counts), the columns and the consumers of the data set the person is on (`data_get_dataset`) and
 * the first rows of its cells. Pure functions of the data and of the time, with no `$`: what a read is kept
 * as, the rows and details a block draws, and the phrase an action puts in the prompt.
 *
 * Where each thing lives. The rows of the section are counts and names (an atom, like the other sections).
 * The columns and the consumers of the current data set are kept in the module's own memory (`DatasetsMemory`).
 * The cells are kept in the module's own memory too, in ONE entry (`CellsEntry`) for the data set the person is
 * on, and the panel drops it as soon as the data set stops being the current one, the panel closes or the group
 * changes. A cell never goes into an atom, the store, a log or the model's reach, and a secret column never
 * holds a value at all: it is one mark for the whole column (`HIDDEN_CELL`). The server already hides such a
 * column; this reader hides it again by the meaning of the column, by the list the server gave and by the name.
 */

import type { Translator } from '../../../mcp/src/context.js';
import type { Json } from '../data/facts.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str } from '../view/tree.js';
import type { PanelData } from './data.js';
import { statusCell } from './flows.js';
import { KEY } from './keys.js';
import { phrase, type PhraseKind } from './phrases.js';
import { ITEM_ID } from './place.js';
import { namesSummary, sectionBlock, valueBudget, type BodyContext, type Cell } from './project.js';
import type { Block, Detail, ListRow, RowAction } from './shell.js';

/** Data sets the panel keeps; the rest is counted (`more`). */
export const MAX_DATASETS = 50;
/** Rows of cells one read asks for: a page. */
export const PAGE_ROWS = 20;
/** Rows the table shows before Enter. */
export const SHORT_ROWS = 5;
/** Rows of cells the panel keeps at most (five pages). */
export const MAX_CELL_ROWS = 100;
/** Columns of a data set the panel keeps. */
const MAX_COLUMNS = 30;
/** Consumers of a data set the panel keeps. */
const MAX_USED = 30;
/** The widest a column of the table is drawn. */
const CELL_SHOW = 22;
/** What a secret column shows in place of every value. */
export const HIDDEN_CELL = '•••';
/** Details read again no sooner than this after they were read. */
const FRESH_MS = 60_000;
const GAP = '  ';
const DETAIL_INDENT = 3;
/** The room kept at the end of the header for `+N` when columns do not fit. */
const MORE_ROOM = 4;
const ROW_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
/** A column whose name says it holds a secret: the same families the server hides by. */
const SECRET_NAME = /password|token|secret|key|credential|cookie|session|auth/iu;
const CONSUMPTION: ReadonlySet<string> = new Set(['shared', 'exclusive']);

const size = (value: string): number => [...value].length;

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.max(0, Math.round(n));
};

// ---- what the list is kept as ---------------------------------------------------------------------

/**
 * The data sets of `data_list_datasets` with `from_panel`, read at `stamp`; `undefined` for any other data (an
 * error, text, an answer without the list). Only names and counts: the list carries no cell.
 */
export function parseDatasets(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['datasets'])) return undefined;
  const used = new Set<string>();
  const items = list(data['datasets'])
    .slice(0, MAX_DATASETS)
    .flatMap((entry, index): Json[] => {
      if (!isDict(entry)) return [];
      const name = safe(str(entry['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const id = str(entry['id']);
      const keyed = id !== undefined && ROW_ID.test(id) && ITEM_ID.test(id) && !used.has(id);
      const key = keyed ? id : `d${String(index + 1)}`;
      used.add(key);
      const columns = list(entry['columns']);
      const secret = columns.filter(
        (column) =>
          isDict(column) &&
          (column['semantics'] === 'secret' || SECRET_NAME.test(str(column['name']) ?? '')),
      ).length;
      const consumption = str(entry['consumption']);
      return [
        {
          key,
          ...(keyed ? { id } : {}),
          name,
          rows: count(entry['rows']),
          columns: count(entry['columns_total']) ?? columns.length,
          secretColumns: secret,
          consumption:
            consumption !== undefined && CONSUMPTION.has(consumption) ? consumption : null,
        },
      ];
    });
  const total = count(data['count']) ?? items.length;
  return { stamp, items, more: Math.max(0, total - items.length) };
}

// ---- one data set: its columns and consumers, and the page of cells --------------------------------

export interface ColumnFact {
  readonly name: string;
  /** A secret column: it shows the mark and never a value. */
  readonly hidden: boolean;
}

export interface UsedFact {
  readonly kind: 'scenario' | 'composition';
  readonly name: string;
}

/** What the panel kept of one data set (no cell), and how the read of it ended. */
export interface DatasetEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly columns: readonly ColumnFact[];
  readonly columnsTotal: number;
  /** Who uses it; `null` when the answer did not say (not asked, or not available). */
  readonly used: readonly UsedFact[] | null;
}

/** The details kept, by the key of the data set. In the module's memory only. */
export type DatasetsMemory = Readonly<Record<string, DatasetEntry>>;

export const EMPTY_DATASETS: DatasetsMemory = {};

/** One page of cells as the read gave it: the whole table's columns, with the secret ones marked. */
export interface CellsPage {
  /** The first row of the page in the data set. */
  readonly offset: number;
  readonly total: number;
  readonly columns: readonly string[];
  readonly hidden: readonly boolean[];
  readonly rows: readonly (readonly string[])[];
}

export interface DatasetRead {
  readonly entry: DatasetEntry;
  /** The page of cells, when the answer carried rows. */
  readonly page: CellsPage | undefined;
}

const textList = (value: unknown): string[] =>
  list(value).flatMap((item) => (typeof item === 'string' ? [item] : []));

function usedOf(value: unknown): readonly UsedFact[] | null {
  if (!Array.isArray(value)) return null;
  return list(value)
    .slice(0, MAX_USED)
    .flatMap((item): UsedFact[] => {
      if (!isDict(item)) return [];
      const name = safe(str(item['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      return [{ kind: item['kind'] === 'composition' ? 'composition' : 'scenario', name }];
    });
}

/**
 * `data_get_dataset` (data, with `from_panel`, rows and consumers) read at `stamp`: the columns and consumers,
 * and the page of cells. `undefined` for any other data. A column is hidden when the answer says so, when its
 * meaning is a credential, or when its name is a secret name; its cells are then never read.
 */
export function parseDataset(data: unknown, stamp: string): DatasetRead | undefined {
  if (!isDict(data) || !isDict(data['dataset']) || !Array.isArray(data['dataset']['columns'])) {
    return undefined;
  }
  const dataset = data['dataset'];
  const preview =
    isDict(data['preview']) && Array.isArray(data['preview']['cells'])
      ? data['preview']
      : undefined;
  const hiddenNames = new Set(preview === undefined ? [] : textList(preview['hidden_columns']));
  const shownNames = preview === undefined ? [] : textList(preview['columns']);
  const raw = list(dataset['columns'])
    .slice(0, MAX_COLUMNS)
    .flatMap((item): { raw: string; hidden: boolean }[] => {
      if (!isDict(item)) return [];
      const name = str(item['name']) ?? '';
      return [
        {
          raw: name,
          hidden: item['semantics'] === 'secret' || hiddenNames.has(name) || SECRET_NAME.test(name),
        },
      ];
    });
  // Columns of the preview the data set's own list did not carry (it is cut) go after it.
  for (const name of shownNames) {
    if (!raw.some((item) => item.raw === name)) {
      raw.push({ raw: name, hidden: hiddenNames.has(name) || SECRET_NAME.test(name) });
    }
  }
  const named = (value: string): string => safe(value, LIMIT.label) || '?';
  const columns = raw.map((item): ColumnFact => ({ name: named(item.raw), hidden: item.hidden }));
  const entry: DatasetEntry = {
    stamp,
    columns,
    columnsTotal: count(dataset['columns_total']) ?? columns.length,
    used: usedOf(data['consumers']),
  };
  if (preview === undefined) return { entry, page: undefined };
  const rows = list(preview['cells']).map((cells): readonly string[] => {
    const values = list(cells);
    return raw.map((item): string => {
      if (item.hidden) return HIDDEN_CELL;
      const at = shownNames.indexOf(item.raw);
      const value = at < 0 ? undefined : values[at];
      return typeof value === 'string' ? safe(value, LIMIT.cell) : '';
    });
  });
  return {
    entry,
    page: {
      offset: count(preview['offset']) ?? 0,
      total: count(preview['total_rows']) ?? rows.length,
      columns: columns.map((item) => item.name),
      hidden: columns.map((item) => item.hidden),
      rows,
    },
  };
}

/** The details of one data set kept; consumers the answer did not carry stay as they were. */
export function keepDataset(
  memory: DatasetsMemory,
  key: string,
  entry: DatasetEntry,
): DatasetsMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: entry.used === null && before?.used != null ? { ...entry, used: before.used } : entry,
  };
}

/** A read that failed: what was kept stays, and the data set is read again at the next visit. */
export function failDataset(memory: DatasetsMemory, key: string, why: string): DatasetsMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: {
      stamp: before?.stamp ?? '',
      columns: before?.columns ?? [],
      columnsTotal: before?.columnsTotal ?? 0,
      used: before?.used ?? null,
      failed: true,
      why,
      stale: true,
    },
  };
}

/** Every data set marked as built on something that changed. */
export function markDatasetsStale(memory: DatasetsMemory): DatasetsMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, DatasetEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

// ---- the cells of the current data set ------------------------------------------------------------

/**
 * The cells of the data set the person is on: the rows read so far (pages added one after another), and the
 * key of the data set they belong to. The only place a cell lives; the panel drops it, not marks it, when it
 * is no longer wanted.
 */
export interface CellsEntry {
  readonly key: string;
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly columns: readonly string[];
  readonly hidden: readonly boolean[];
  readonly rows: readonly (readonly string[])[];
  /** How many rows the data set has. */
  readonly total: number;
}

export type CellsMemory = CellsEntry | undefined;

const sameColumns = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((name, index) => name === right[index]);

/**
 * The cells after a page came for `key`: the first page starts the entry, the page that follows the rows kept
 * is added to them (to `MAX_CELL_ROWS`), any other page changes nothing.
 */
export function keepCells(
  before: CellsMemory,
  key: string,
  page: CellsPage,
  stamp: string,
): CellsMemory {
  if (page.offset === 0) {
    return {
      key,
      stamp,
      columns: page.columns,
      hidden: page.hidden,
      rows: page.rows.slice(0, MAX_CELL_ROWS),
      total: page.total,
    };
  }
  if (
    before === undefined ||
    before.key !== key ||
    page.offset !== before.rows.length ||
    before.rows.length >= MAX_CELL_ROWS ||
    !sameColumns(before.columns, page.columns)
  ) {
    return before;
  }
  return {
    key,
    stamp,
    columns: before.columns,
    hidden: before.hidden,
    rows: [...before.rows, ...page.rows].slice(0, MAX_CELL_ROWS),
    total: page.total,
  };
}

/** The page to read after the rows kept, or `undefined` when none are left or the panel keeps no more. */
export function nextPage(
  cells: CellsMemory,
  key: string,
): { readonly offset: number; readonly rows: number } | undefined {
  if (cells === undefined || cells.key !== key) return undefined;
  const have = cells.rows.length;
  if (have >= MAX_CELL_ROWS || have >= cells.total) return undefined;
  return { offset: have, rows: Math.min(PAGE_ROWS, MAX_CELL_ROWS - have) };
}

/** A page that failed: the rows kept stay, and they are read again at the next visit. */
export function failCells(before: CellsMemory, key: string, why: string): CellsMemory {
  if (before === undefined || before.key !== key) return before;
  return { ...before, failed: true, why, stale: true };
}

export function markCellsStale(before: CellsMemory): CellsMemory {
  return before === undefined || before.stale === true ? before : { ...before, stale: true };
}

/**
 * Whether the data set `key` is to be read: its details never read, failed, marked stale or old, or its cells
 * not there (or not its own, failed or marked stale).
 */
export function datasetNeedsRead(
  details: DatasetsMemory,
  cells: CellsMemory,
  key: string,
  nowMs: number,
): boolean {
  const entry = details[key];
  if (entry === undefined || entry.stamp === '' || entry.failed === true || entry.stale === true) {
    return true;
  }
  const read = Date.parse(entry.stamp);
  if (Number.isNaN(read) || nowMs - read > FRESH_MS) return true;
  return cells === undefined || cells.key !== key || cells.failed === true || cells.stale === true;
}

// ---- the rows of the section ----------------------------------------------------------------------

interface Fact {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly rows: number | null;
  readonly columns: number | null;
  readonly secretColumns: number;
}

function factsOf(known: PanelData): Fact[] {
  return known.items.flatMap((item: unknown): Fact[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    const name = str(item['name']);
    if (key === undefined || name === undefined) return [];
    const id = str(item['id']);
    return [
      {
        key,
        ...(id === undefined ? {} : { id }),
        name,
        rows: finite(item['rows']) ?? null,
        columns: finite(item['columns']) ?? null,
        secretColumns: finite(item['secretColumns']) ?? 0,
      },
    ];
  });
}

/** The id of the data set of the row with `key`, or `undefined` when the data holds no such row. */
export function datasetIdOf(known: PanelData, key: string | undefined): string | undefined {
  return key === undefined ? undefined : factsOf(known).find((fact) => fact.key === key)?.id;
}

/** The key of the first row: the current one until the person picks another. */
export function firstDatasetKey(known: PanelData): string | undefined {
  return factsOf(known)[0]?.key;
}

// ---- the drawing ----------------------------------------------------------------------------------

function usedCell(entry: DatasetEntry | undefined): Cell {
  return entry?.used == null ? { text: '—' } : { text: String(entry.used.length) };
}

function stateOf(t: Translator, fact: Fact): Cell {
  return fact.rows === 0
    ? { text: `○ ${t('panel.data.state.empty')}`, color: 'warning' }
    : statusCell(t, 'ready', false);
}

function columnsLine(
  t: Translator,
  fact: Fact,
  entry: DatasetEntry | undefined,
  budget: number,
): Detail {
  const label = t('panel.detail.columns');
  const known = entry?.columns ?? [];
  const total = Math.max(known.length, entry?.columnsTotal ?? 0, fact.columns ?? 0);
  const names = known.map((column) =>
    column.hidden ? `${column.name} (${t('panel.data.hidden')})` : column.name,
  );
  return {
    label,
    value: namesSummary(names, total, budget, '—', t.plural('panel.data.columnsCell', total)),
  };
}

function usedLine(t: Translator, entry: DatasetEntry | undefined, budget: number): Detail {
  const label = t('panel.detail.usedIn');
  if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
    return { label, value: t('panel.data.reading') };
  }
  if (entry.used === null) return { label, value: '—' };
  const names = entry.used.map((item) =>
    item.kind === 'composition' ? `${item.name} (${t('panel.data.composition')})` : item.name,
  );
  return { label, value: namesSummary(names, names.length, budget, t('panel.data.nowhere'), '') };
}

function clip(value: string, width: number): string {
  if (size(value) <= width) return value;
  return width <= 1
    ? [...value].slice(0, width).join('')
    : `${[...value].slice(0, width - 1).join('')}…`;
}

const padded = (value: string, width: number): string =>
  value + ' '.repeat(Math.max(0, width - size(value)));

/** The table of the cells kept: a header line and a line per row, as many columns as fit `budget`. */
function tableLines(t: Translator, cells: CellsEntry, budget: number): Detail[] {
  const widths = cells.columns.map((name, index) =>
    Math.min(
      CELL_SHOW,
      cells.hidden[index] === true
        ? Math.max(size(name), size(HIDDEN_CELL))
        : Math.max(size(name), ...cells.rows.map((row) => size(row[index] ?? ''))),
    ),
  );
  const total = (n: number): number =>
    widths.slice(0, n).reduce((sum, width) => sum + width, 0) + Math.max(0, n - 1) * size(GAP);
  let fit = widths.length;
  if (total(fit) > budget) {
    fit = Math.max(1, widths.length);
    while (fit > 1 && total(fit) > budget - MORE_ROOM) fit -= 1;
    widths[0] = Math.min(widths[0] ?? 1, Math.max(1, budget - MORE_ROOM));
  }
  const lay = (values: readonly string[]): string =>
    values
      .slice(0, fit)
      .map((value, index) => padded(clip(value, widths[index] ?? 1), widths[index] ?? 1))
      .join(GAP)
      .trimEnd();
  const dropped = widths.length - fit;
  const header = `${lay(cells.columns)}${dropped > 0 ? ` +${String(dropped)}` : ''}`;
  return [
    { label: t('panel.detail.rows'), value: header },
    ...cells.rows.map((row, index): Detail => ({ label: String(index + 1), value: lay(row) })),
  ];
}

interface Drawn {
  readonly details: Detail[];
  readonly extra: Partial<ListRow>;
}

/** The details of a row: its columns, where it is used, the rows read, and what is left of them. */
function detailsOf(
  t: Translator,
  fact: Fact,
  entry: DatasetEntry | undefined,
  cells: CellsMemory,
  ctx: BodyContext,
): Drawn {
  const budget = valueBudget(ctx.columns, DETAIL_INDENT);
  const head: Detail[] = [columnsLine(t, fact, entry, budget), usedLine(t, entry, budget)];
  const label = t('panel.detail.rows');
  if (fact.rows === 0) {
    return { details: [...head, { label, value: t('panel.data.noRows') }], extra: {} };
  }
  const own = cells !== undefined && cells.key === fact.key ? cells : undefined;
  if (own === undefined) {
    const failed = entry?.failed === true;
    return {
      details: [
        ...head,
        failed
          ? { label, value: t('panel.data.rowsFailed'), color: 'warning' }
          : { label, value: t('panel.data.reading') },
      ],
      extra: {},
    };
  }
  const table = tableLines(t, own, budget);
  const tail: Detail[] =
    own.failed === true
      ? [{ label: '…', value: t('panel.data.pageFailed'), color: 'warning' }]
      : [];
  return {
    details: [...head, ...table, ...tail],
    extra: {
      sample: {
        lines: head.length + 1 + SHORT_ROWS,
        beyond: Math.max(0, own.total - own.rows.length),
        more: nextPage(own, fact.key) !== undefined,
      },
    },
  };
}

/**
 * The block of Build › Test data. `details` is what the module keeps of the data sets the person has been on,
 * `cells` the rows of the one it is on now (never anything for another).
 */
export function datasetsBlock(
  known: PanelData,
  ctx: BodyContext,
  details: DatasetsMemory = EMPTY_DATASETS,
  cells: CellsMemory = undefined,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = factsOf(known);
  const empty = facts.filter((fact) => fact.rows === 0).length;
  return sectionBlock(known, ctx, {
    section: 'datasets',
    title: t('panel.section.datasets'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      { title: t('panel.col.columns'), right: true as const },
      { title: t('panel.col.rows'), right: true as const },
      { title: t('panel.col.usedIn'), right: true as const },
      { title: t('panel.col.state') },
    ],
    line: (fact) => ({
      key: fact.key,
      cells: [
        { text: fact.name },
        { text: fact.columns === null ? '—' : String(fact.columns), right: true as const },
        { text: fact.rows === null ? '—' : String(fact.rows), right: true as const },
        { ...usedCell(details[fact.key]), right: true as const },
        stateOf(t, fact),
      ],
    }),
    details: (fact) => detailsOf(t, fact, details[fact.key], cells, ctx).details,
    rowExtra: (fact) => detailsOf(t, fact, details[fact.key], cells, ctx).extra,
    actions: (fact) => {
      const said = datasetPhrase(t, fact);
      const action: RowAction[] =
        said === undefined
          ? []
          : [
              {
                act: 'datasetAction',
                hotkey: KEY.item,
                text: t('panel.act.puts', { phrase: said }),
              },
            ];
      return action;
    },
    summary: t.plural('panel.summary.datasets', known.items.length + known.more),
    alert: empty > 0 ? t.plural('panel.summary.datasetsEmpty', empty) : undefined,
    empty: { text: t('panel.data.empty'), phrase: t('panel.phrase.generateAll') },
  });
}

// ---- the action -----------------------------------------------------------------------------------

/** The sentence the action puts in the prompt: generate data for an empty data set, else show it. */
function datasetPhrase(t: Translator, fact: Fact): string | undefined {
  const kind: PhraseKind = fact.rows === 0 ? 'generateData' : 'showDataset';
  return phrase(t, kind, { name: fact.name });
}

/** The phrase of the action on the row with key `itemKey`, or `undefined` when the data holds no such data set. */
export function datasetActionPhrase(
  t: Translator,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  const fact =
    itemKey === undefined ? undefined : factsOf(known).find((item) => item.key === itemKey);
  return fact === undefined ? undefined : datasetPhrase(t, fact);
}
