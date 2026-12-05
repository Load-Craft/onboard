/**
 * The bars of the operations in progress: what the server lists (`process_get_status` with `progress`, read
 * from the plugin's state file) turned into `BarRow`s, and the one function that changes the bars
 * state (`ModBars`, the atom `loadcraft.bars`). Pure: no `$`, no clock (the time comes in), no
 * exception; a function that has nothing to change hands back the same object, so that the caller
 * does not write.
 */

import { inline } from '../../mcp/src/render/primitives.js';
import { LIMIT, safe } from './safe.js';
import {
  OPERATION_STATUSES,
  RUN_VERDICTS,
  type BarEnd,
  type BarRow,
  type ModBars,
  type RecentEnd,
} from './state/types.js';
import type { OperationSnapshot } from './view/status.js';

/** A bar that ended stays on screen, as finished, for this long. */
export const FINISHED_MS = 6000;
/** The end of an operation is kept this long, for the result the band shows after it (`FLASH_MS`). */
export const RECENT_MS = 15_000;
/** More bars than this are not read: a handful of long operations is all a session has. */
export const MAX_BARS = 8;
const MAX_STAGE = 160;
const MAX_FINISHED = 4;
const MAX_RECENT = 4;

type Dict = Readonly<Record<string, unknown>>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 9999
    ? value
    : undefined;

function time(value: unknown): number | undefined {
  const at = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isFinite(at) ? at : undefined;
}

/**
 * The rows of a `process_get_status` answer with `progress`, or `undefined` when the answer is not one (a
 * failed read says nothing, an empty list says there is nothing in progress). A row of a shape the
 * mod does not know is left out; the texts are made fit for one line.
 */
export function parseBars(data: unknown): readonly BarRow[] | undefined {
  if (!isDict(data) || !Array.isArray(data['progress'])) return undefined;
  const rows: BarRow[] = [];
  for (const item of data['progress'] as readonly unknown[]) {
    if (!isDict(item)) continue;
    const call = text(item['call']);
    const tool = text(item['tool']);
    const stage = text(item['stage']);
    const startedAt = time(item['startedAt']);
    const updatedAt = time(item['updatedAt']);
    if (
      call === undefined ||
      tool === undefined ||
      stage === undefined ||
      startedAt === undefined ||
      updatedAt === undefined ||
      typeof item['open'] !== 'boolean'
    ) {
      continue;
    }
    const handle = text(item['handle']);
    const kind = text(item['kind']);
    const percent =
      typeof item['percent'] === 'number' && Number.isFinite(item['percent'])
        ? Math.min(100, Math.max(0, Math.round(item['percent'])))
        : undefined;
    const n = count(item['n']);
    const m = count(item['m']);
    const status = OPERATION_STATUSES.find((word) => word === item['status']);
    const label = text(item['label']);
    const clean = label === undefined ? '' : safe(label, LIMIT.label);
    rows.push({
      call: inline(call, 80),
      ...(handle === undefined ? {} : { handle: inline(handle, 160) }),
      ...(kind === undefined ? {} : { kind: inline(kind, 40) }),
      tool: inline(tool, 40),
      stage: inline(stage, MAX_STAGE),
      ...(percent === undefined ? {} : { percent }),
      ...(n === undefined || m === undefined || m < 1 || n > m ? {} : { n, m }),
      startedAt,
      updatedAt,
      open: item['open'],
      ...(status === undefined ? {} : { status }),
      ...(clean === '' ? {} : { label: clean }),
    });
    if (rows.length >= MAX_BARS) break;
  }
  return rows;
}

const ENDS: ReadonlySet<string> = new Set<BarEnd>(['done', 'failed', 'cancelled']);

/** How an operation ended, by its handle. */
export type BarEnds = Readonly<Record<string, BarEnd>>;

/**
 * How the operations that ended lately ended (`ended` of a `process_get_status` answer with
 * `progress`), by handle; empty when the answer has no such list. An entry the mod does not know is
 * left out.
 */
export function parseEnded(data: unknown): BarEnds {
  const ends: Record<string, BarEnd> = {};
  if (!isDict(data) || !Array.isArray(data['ended'])) return ends;
  for (const item of data['ended'] as readonly unknown[]) {
    if (!isDict(item)) continue;
    const handle = text(item['handle']);
    const status = text(item['status']);
    if (handle === undefined || status === undefined || !ENDS.has(status)) continue;
    ends[inline(handle, 160)] = status as BarEnd;
  }
  return ends;
}

/** True when `row` is the bar `other` is, whatever key the server keeps it under. */
export function sameBar(row: BarRow, other: BarRow): boolean {
  return row.call === other.call || (row.handle !== undefined && row.handle === other.handle);
}

/**
 * The bars after a read at `now`: `read` is the rows the server listed, or `undefined` when the
 * read failed (the rows stay as they were). A bar that is no longer listed has ended: it stays as
 * finished for `FINISHED_MS`, with how its operation ended when `ends` (of the same read) names it.
 * A bar that is listed again (the operation went on) is not finished.
 */
export function withBars(
  bars: ModBars,
  read: readonly BarRow[] | undefined,
  now: number,
  ends: BarEnds = {},
): ModBars {
  const rows = read ?? bars.rows;
  const gone =
    read === undefined ? [] : bars.rows.filter((row) => !read.some((r) => sameBar(r, row)));
  const kept = bars.finished.filter(
    (entry) => entry.until > now && !rows.some((row) => sameBar(row, entry.row)),
  );
  const ended = gone.map((row) => {
    const end = row.handle === undefined ? undefined : ends[row.handle];
    return { row, until: now + FINISHED_MS, ...(end === undefined ? {} : { end }) };
  });
  const finished = [...kept, ...ended].slice(-MAX_FINISHED);
  // An operation that is listed again went on: its end is not one.
  const back = (item: RecentEnd): boolean =>
    item.handle !== undefined && rows.some((row) => row.handle === item.handle);
  const recent = gone.reduce<readonly RecentEnd[]>(
    (list, row) => withRecent(list, endOf(row, now, ends), now),
    alive(bars.recent, now).filter((item) => !back(item)),
  );
  const next: ModBars = { rows, finished, ...(recent.length === 0 ? {} : { recent }) };
  return JSON.stringify(next) === JSON.stringify(bars) ? bars : next;
}

const isTestRow = (row: BarRow): boolean => row.kind === 'test_run' || row.tool === 'run_start';

/** The record of the end of the operation of `row`, at `now`. */
function endOf(row: BarRow, now: number, ends: BarEnds): RecentEnd {
  const end = row.handle === undefined ? undefined : ends[row.handle];
  return {
    at: now,
    test: isTestRow(row),
    ...(end === undefined ? {} : { end }),
    ...(row.handle === undefined ? {} : { handle: row.handle }),
    ...(row.kind === undefined ? {} : { kind: row.kind }),
    tool: row.tool,
  };
}

/** The records of the ends still within `RECENT_MS` of `now`. */
function alive(list: readonly RecentEnd[] | undefined, now: number): readonly RecentEnd[] {
  return (list ?? []).filter(({ at }) => now - at < RECENT_MS);
}

/**
 * `list` with `entry` in it: a record of the same handle is one end, so the two are joined (the
 * moment of the first kept, what the later one knows laid over it).
 */
function withRecent(
  list: readonly RecentEnd[],
  entry: RecentEnd,
  now: number,
): readonly RecentEnd[] {
  const same = list.find((item) => item.handle !== undefined && item.handle === entry.handle);
  const merged: RecentEnd = same === undefined ? entry : { ...same, ...entry, at: same.at };
  return [...list.filter((item) => item !== same), merged]
    .filter(({ at }) => now - at < RECENT_MS)
    .slice(-MAX_RECENT);
}

/** How a phase of a snapshot that ended says the operation ended. */
const END_OF_PHASE: Readonly<Record<string, BarEnd>> = {
  completed: 'done',
  cancelled: 'cancelled',
  failed: 'failed',
  abandoned: 'failed',
};

/**
 * The record of the end a snapshot of a test that is over tells at `now`: how it ended, the run, the
 * numbers it ended on and the environment it ran on. `verdict` is the one of the run in the status,
 * when the status listed it (a word the band does not know is left out). `undefined` for a snapshot
 * of an operation that goes on, or of another kind.
 */
export function recentOfSnapshot(
  snapshot: OperationSnapshot,
  now: number,
  verdict?: string,
): RecentEnd | undefined {
  const end = END_OF_PHASE[snapshot.phase ?? ''];
  if (snapshot.kind !== 'test_run' || end === undefined) return undefined;
  const known = RUN_VERDICTS.find((word) => word === verdict);
  const { live } = snapshot;
  return {
    at: now,
    test: true,
    end,
    handle: snapshot.operation,
    ...(snapshot.run === undefined ? {} : { run: snapshot.run }),
    ...(known === undefined ? {} : { verdict: known }),
    ...(live?.p95_ms == null ? {} : { p95Ms: live.p95_ms }),
    ...(live?.error_pct == null ? {} : { errorPct: live.error_pct }),
    durationS: snapshot.load_elapsed_s ?? snapshot.elapsed_s,
    ...(snapshot.environment === undefined ? {} : { environment: snapshot.environment }),
  };
}

/**
 * The bars with the end of an operation noted: how the snapshot of a test that ended says it ended
 * (the numbers, the run, the verdict once the status lists the run). A record of an end the bars
 * already hold is completed, not repeated.
 */
export function withEnd(bars: ModBars, end: RecentEnd, now: number): ModBars {
  const recent = withRecent(alive(bars.recent, now), end, now);
  const next: ModBars = { rows: bars.rows, finished: bars.finished, recent };
  return JSON.stringify(next) === JSON.stringify(bars) ? bars : next;
}

/** True while anything is on screen or about to be: a timer has something to do. */
export function hasBars(bars: ModBars): boolean {
  return bars.rows.length > 0 || bars.finished.length > 0 || (bars.recent ?? []).length > 0;
}
