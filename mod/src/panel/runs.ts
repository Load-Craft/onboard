/**
 * The Runs block of the Results group: the runs of the project (`run_list` with the results, a read made for the
 * panel; one row each with its target, environment, verdict, p95 and share of errors), the series of the pair the
 * newest finished run belongs to (the trend of the p95 with the baseline marked), the comparison of the current run
 * with its baseline (`results_compare_runs`, kept in the module's own memory) and the live numbers of a test that
 * is running (the snapshot the status bar already holds: nothing here reads it again). Pure functions of the data
 * and of the time, with no `$`: what a read is kept as, the rows and details a block draws, and the phrase an
 * action puts in the prompt.
 *
 * A figure is the backend's as it gave it; only the view rounds. The share of errors of a run is its failed
 * requests over its requests. A run that is not finished has no verdict, no comparison and no baseline to be
 * made: it has its live numbers, and the one action that stops it (which the hooks module asks about first).
 *
 * What is kept of a run is its handle, state, target id, environment, verdict and figures; of the series its
 * points (handle, p95, share of errors, verdict) with the baseline marked. All text is what the server already
 * masked and passes the sieve again here. The comparison lives in the module's memory (`RunCompareMemory`),
 * never in an atom, the store or the model's reach. The phrases are fixed: a run goes into one only by its handle.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { clock, decimal, ms, num } from '../../../mcp/src/render/primitives.js';
import { safeHref } from '../data/facts.js';
import type { Json } from '../data/facts.js';
import { isRunHandle } from '../data/lists.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import type { OperationSnapshot } from '../view/status.js';
import { finite, isDict, list, str } from '../view/tree.js';
import type { PanelData } from './data.js';
import { KEY } from './keys.js';
import { ITEM_ID } from './place.js';
import { phrase } from './phrases.js';
import { ageText, sectionBlock, type BodyContext, type Cell } from './project.js';
import type { Block, Detail, ListRow, RowAction } from './shell.js';
import type { ActName } from './tree.js';

/** Runs the panel reads and keeps; the rest is counted (`more`). */
export const MAX_RUNS = 50;
/** Points of the series the panel keeps (the read gives at most this many). */
const MAX_POINTS = 20;
/** Metrics of a comparison the panel keeps. */
const MAX_METRICS = 16;
/** Messages of each part of the error lists the panel keeps. */
const MAX_MESSAGES = 10;
/** The errors the short view of a run shows. */
const TOP_ERRORS = 3;
/** From this many columns the table draws the full titles and the full age. */
const WIDE_FROM = 90;
/** The comparison of a run is read again no sooner than this after it was read. */
const FRESH_MS = 60_000;
/** The share of errors from which the cell is yellow, and from which it is red (percent). */
const WARN_PCT = 1;
const FAIL_PCT = 5;
const MARK = '⚠';
const RUNNING = '↻';
const BLOCKS = '▁▂▃▄▅▆▇█';
const WORD = /^[a-z][a-z0-9_]{0,23}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const SLAS: ReadonlySet<string> = new Set(['passed', 'failed', 'refused']);
const JUDGEMENTS: ReadonlySet<string> = new Set(['better', 'worse', 'same']);
const TRENDS: ReadonlySet<string> = new Set(['better', 'worse', 'flat']);
/** The metrics of a comparison the Enter view lists, in this order. */
const METRICS = [
  'p50',
  'p75',
  'p90',
  'p95',
  'p99',
  'mean_response_time',
  'max_response_time',
  'ko_count',
  'total_requests',
  'requests_per_second',
] as const;
const MS_METRICS: ReadonlySet<string> = new Set([
  'p50',
  'p75',
  'p90',
  'p95',
  'p99',
  'mean_response_time',
  'max_response_time',
]);

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.max(0, Math.round(n));
};
const figure = (value: unknown): number | null => finite(value) ?? null;
const word = (value: unknown): string | null => {
  const raw = str(value);
  return raw !== undefined && WORD.test(raw) ? raw : null;
};
const handleOf = (value: unknown): string | null => {
  const raw = str(value);
  return raw !== undefined && isRunHandle(raw) ? raw : null;
};
const textOf = (value: unknown, max: number): string | null => {
  const raw = str(value);
  if (raw === undefined) return null;
  const clean = safe(raw, max);
  return clean === '' ? null : clean;
};

// ---- what the list is kept as ---------------------------------------------------------------------

interface SeriesPoint {
  readonly run: string | null;
  readonly p95Ms: number | null;
  readonly errorPct: number | null;
  readonly verdict: string | null;
  readonly baseline?: true;
}

/** The series of the pair: its points oldest first, the baseline's handle, the trend the read named. */
interface SeriesFacts {
  readonly points: readonly SeriesPoint[];
  readonly baselineRun: string | null;
  readonly trend: string;
}

function seriesOfData(data: unknown): Json | undefined {
  if (!isDict(data) || !Array.isArray(data['points'])) return undefined;
  const points = list(data['points'])
    .slice(-MAX_POINTS)
    .flatMap((item): Json[] => {
      if (!isDict(item)) return [];
      const run = handleOf(item['run']);
      const verdict = str(item['verdict']);
      return [
        {
          run,
          p95Ms: figure(item['p95_ms']),
          errorPct: figure(item['error_pct']),
          verdict: verdict !== undefined && SLAS.has(verdict) ? verdict : null,
          ...(item['baseline'] === true ? { baseline: true } : {}),
        },
      ];
    });
  const baselineId = str(data['baseline_id']);
  const marked = points.find((point) => isDict(point) && point['baseline'] === true);
  const fromId =
    baselineId !== undefined && UUID.test(baselineId)
      ? `e-${baselineId.slice(0, 8).toLowerCase()}`
      : null;
  const baselineRun =
    (isDict(marked) ? handleOf(marked['run']) : null) ??
    (fromId === null ? null : handleOf(fromId));
  const trend = str(data['trend']);
  return {
    points,
    baselineRun,
    trend: trend !== undefined && TRENDS.has(trend) ? trend : 'unknown',
  };
}

/**
 * The runs of `run_list` (with `include: ["results"]` and `from_panel`) read at `stamp`: the rows, and the series
 * the read carried; `undefined` for any other data (an error, text, an answer without the list).
 */
export function parseRunRows(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['items'])) return undefined;
  const used = new Set<string>();
  const items = list(data['items'])
    .slice(0, MAX_RUNS)
    .flatMap((entry, index): Json[] => {
      if (!isDict(entry)) return [];
      const run = handleOf(entry['run']);
      const key = run !== null && !used.has(run) ? run : `x${String(index + 1)}`;
      used.add(key);
      const headline = isDict(entry['headline']) ? entry['headline'] : undefined;
      const requests = count(entry['requests']);
      const ko = count(entry['ko']);
      const sla = str(entry['sla']);
      const targetId = str(entry['targetId']);
      const kind = word(entry['targetKind']);
      return [
        {
          key,
          run: key === run ? run : null,
          status: word(entry['status']) ?? 'unknown',
          running: entry['running'] === true,
          source: word(entry['source']),
          targetKind: kind,
          targetId: targetId !== undefined && UUID.test(targetId) ? targetId.toLowerCase() : null,
          savedRun: textOf(entry['savedRun'], LIMIT.name),
          environment: textOf(entry['environment'], LIMIT.name),
          createdAt: textOf(entry['createdAt'], LIMIT.short),
          durationS: count(entry['durationS']),
          requests,
          ko,
          errorPct: requests !== null && ko !== null && requests > 0 ? (ko / requests) * 100 : null,
          sla: sla !== undefined && SLAS.has(sla) ? sla : null,
          p95Ms: figure(headline?.['p95Ms']),
          meanMs: figure(headline?.['meanMs']),
          rps: figure(headline?.['rps']),
        },
      ];
    });
  const series = seriesOfData(data['series']);
  const total = count(data['count']) ?? items.length;
  return {
    stamp,
    items,
    more: Math.max(0, total - items.length),
    ...(series === undefined ? {} : { series }),
  };
}

// ---- the comparison of one run with its baseline --------------------------------------------------

export interface CompareMetric {
  readonly key: string;
  readonly other: number | null;
  readonly run: number | null;
  readonly deltaPct: number | null;
  readonly judgement: 'better' | 'worse' | 'same' | null;
}

export interface ErrorCount {
  readonly message: string;
  readonly count: number;
}

export interface CommonError {
  readonly message: string;
  readonly countOther: number;
  readonly countRun: number;
}

export interface CompareErrors {
  readonly onlyRun: readonly ErrorCount[];
  readonly onlyOther: readonly ErrorCount[];
  readonly common: readonly CommonError[];
}

/**
 * What the panel kept of the comparison of one run: the metrics of both sides and the errors (`ok`), or that the
 * run has no baseline (`none`) or is the baseline (`self`); and how the last read of it ended.
 */
export interface RunCompareEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly state: 'ok' | 'none' | 'self';
  readonly other?: string;
  readonly baseline?: boolean;
  readonly comparable?: boolean | null;
  readonly metrics: readonly CompareMetric[];
  readonly errors?: CompareErrors;
  readonly better: number;
  readonly worse: number;
}

/** The comparisons kept, by the key of the run. In the module's memory only. */
export type RunCompareMemory = Readonly<Record<string, RunCompareEntry>>;

export const EMPTY_RUN_COMPARE: RunCompareMemory = {};

function messagesOf(value: unknown): ErrorCount[] {
  return list(value)
    .slice(0, MAX_MESSAGES)
    .flatMap((item): ErrorCount[] => {
      const message = isDict(item) ? textOf(item['message'], LIMIT.rowValue) : null;
      const n = isDict(item) ? count(item['count']) : null;
      return message === null || n === null ? [] : [{ message, count: n }];
    });
}

function commonOf(value: unknown): CommonError[] {
  return list(value)
    .slice(0, MAX_MESSAGES)
    .flatMap((item): CommonError[] => {
      const message = isDict(item) ? textOf(item['message'], LIMIT.rowValue) : null;
      const other = isDict(item) ? count(item['countOther']) : null;
      const run = isDict(item) ? count(item['countRun']) : null;
      return message === null || other === null || run === null
        ? []
        : [{ message, countOther: other, countRun: run }];
    });
}

/** The data of `results_compare_runs` (with `from_panel`) read at `stamp`; `undefined` for any other data. */
export function parseRunCompare(data: unknown, stamp: string): RunCompareEntry | undefined {
  if (!isDict(data) || !Array.isArray(data['metrics'])) return undefined;
  const other = handleOf(data['other']);
  if (other === null) return undefined;
  const metrics = list(data['metrics'])
    .slice(0, MAX_METRICS)
    .flatMap((item): CompareMetric[] => {
      if (!isDict(item)) return [];
      const key = word(item['key']);
      const judgement = str(item['judgement']);
      return key === null
        ? []
        : [
            {
              key,
              other: figure(item['other']),
              run: figure(item['run']),
              deltaPct: figure(item['deltaPct']),
              judgement:
                judgement !== undefined && JUDGEMENTS.has(judgement)
                  ? (judgement as CompareMetric['judgement'])
                  : null,
            },
          ];
    });
  const errors = isDict(data['errors'])
    ? {
        onlyRun: messagesOf(data['errors']['onlyRun']),
        onlyOther: messagesOf(data['errors']['onlyOther']),
        common: commonOf(data['errors']['common']),
      }
    : undefined;
  return {
    stamp,
    state: 'ok',
    other,
    baseline: data['baseline'] === true,
    comparable: typeof data['comparable'] === 'boolean' ? data['comparable'] : null,
    metrics,
    ...(errors === undefined ? {} : { errors }),
    better: count(data['better']) ?? 0,
    worse: count(data['worse']) ?? 0,
  };
}

/** The answer that there is nothing to compare with: the run has no baseline (`none`) or is the baseline (`self`). */
export function noRunCompare(stamp: string, state: 'none' | 'self'): RunCompareEntry {
  return { stamp, state, metrics: [], better: 0, worse: 0 };
}

export function keepRunCompare(
  memory: RunCompareMemory,
  key: string,
  entry: RunCompareEntry,
): RunCompareMemory {
  return { ...memory, [key]: entry };
}

/** A read that failed: what was kept stays, and the comparison is read again at the next visit. */
export function failRunCompare(
  memory: RunCompareMemory,
  key: string,
  why: string,
): RunCompareMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: {
      ...(before ?? noRunCompare('', 'none')),
      stamp: before?.stamp ?? '',
      failed: true,
      why,
      stale: true,
    },
  };
}

/** Every comparison marked as built on something that changed. */
export function markRunCompareStale(memory: RunCompareMemory): RunCompareMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, RunCompareEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

/** Whether the comparison of `key` is to be read: never read, failed, marked stale, or read over a minute ago. */
export function runCompareNeedsRead(memory: RunCompareMemory, key: string, nowMs: number): boolean {
  const entry = memory[key];
  if (entry === undefined || entry.stamp === '' || entry.failed === true || entry.stale === true) {
    return true;
  }
  const read = Date.parse(entry.stamp);
  return Number.isNaN(read) || nowMs - read > FRESH_MS;
}

// ---- the facts of a run, read back ----------------------------------------------------------------

interface RunFact {
  readonly key: string;
  readonly run: string | null;
  readonly status: string;
  readonly running: boolean;
  readonly targetId: string | null;
  readonly savedRun: string | null;
  readonly environment: string | null;
  readonly createdAt: string | null;
  readonly durationS: number | null;
  readonly requests: number | null;
  readonly errorPct: number | null;
  readonly sla: string | null;
  readonly p95Ms: number | null;
  readonly meanMs: number | null;
}

function factsOf(known: PanelData): RunFact[] {
  const facts = known.items.flatMap((item: unknown): RunFact[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    if (key === undefined) return [];
    return [
      {
        key,
        run: str(item['run']) ?? null,
        status: str(item['status']) ?? 'unknown',
        running: item['running'] === true,
        targetId: str(item['targetId']) ?? null,
        savedRun: str(item['savedRun']) ?? null,
        environment: str(item['environment']) ?? null,
        createdAt: str(item['createdAt']) ?? null,
        durationS: figure(item['durationS']),
        requests: figure(item['requests']),
        errorPct: figure(item['errorPct']),
        sla: str(item['sla']) ?? null,
        p95Ms: figure(item['p95Ms']),
        meanMs: figure(item['meanMs']),
      },
    ];
  });
  // a running test comes first, then the list as the backend gave it (newest first)
  return [...facts.filter((fact) => fact.running), ...facts.filter((fact) => !fact.running)];
}

function seriesOf(known: PanelData): SeriesFacts | undefined {
  const raw: unknown = known.series;
  if (!isDict(raw) || !Array.isArray(raw['points'])) return undefined;
  const points = list(raw['points']).flatMap((item): SeriesPoint[] =>
    isDict(item)
      ? [
          {
            run: str(item['run']) ?? null,
            p95Ms: figure(item['p95Ms']),
            errorPct: figure(item['errorPct']),
            verdict: str(item['verdict']) ?? null,
            ...(item['baseline'] === true ? { baseline: true as const } : {}),
          },
        ]
      : [],
  );
  return {
    points,
    baselineRun: str(raw['baselineRun']) ?? null,
    trend: str(raw['trend']) ?? 'unknown',
  };
}

/**
 * What to read for the run with `key`: its handle, and whether it is still running (a running test has no
 * comparison to read); `undefined` when the data holds no such run or it has no handle.
 */
export function runTargetOf(
  known: PanelData,
  key: string | undefined,
): { readonly handle: string; readonly running: boolean } | undefined {
  const fact = factsOf(known).find((item) => item.key === key);
  return fact === undefined || fact.run === null
    ? undefined
    : { handle: fact.run, running: fact.running };
}

/** The key of the first run: the running one, else the newest; the current one until the person picks another. */
export function firstRunKey(known: PanelData): string | undefined {
  return factsOf(known)[0]?.key;
}

// ---- names, protection and the live test ----------------------------------------------------------

/** The names of the scenarios (their atom) and compositions, by id: what the run list does not carry. */
export function nameMapOf(
  scenarios: PanelData,
  compositions: readonly { readonly id: string; readonly name: string }[] | undefined,
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const item of scenarios.items) {
    if (!isDict(item)) continue;
    const id = str(item['id']);
    const name = str(item['name']);
    if (id !== undefined && name !== undefined) names.set(id.toLowerCase(), name);
  }
  for (const item of compositions ?? []) names.set(item.id.toLowerCase(), item.name);
  return names;
}

/** The names of the environments marked protected: those the environments section read, and the current one. */
export function protectedOf(
  envs: PanelData,
  current: { readonly name: string; readonly protected: boolean } | undefined,
): ReadonlySet<string> {
  const names = new Set<string>();
  for (const item of envs.items) {
    if (isDict(item) && item['protected'] === true) {
      const name = str(item['name']);
      if (name !== undefined) names.add(name);
    }
  }
  if (current?.protected === true) names.add(safe(current.name, LIMIT.name));
  return names;
}

/** What a running test says now: the numbers of the snapshot the status bar holds. */
export interface LiveRun {
  readonly run?: string;
  readonly users: number | null;
  readonly rps: number | null;
  readonly p95Ms: number | null;
  readonly errorPct: number | null;
  /** How far the load is of its plan, 0 to 100; `null` without a plan. */
  readonly percent: number | null;
  readonly elapsedS: number;
  readonly plannedS: number | null;
  readonly target?: string;
  readonly environment?: { readonly name: string; readonly protected: boolean };
  /** An address a `Link` can draw. */
  readonly href?: string;
}

export function liveOf(snapshot: OperationSnapshot): LiveRun {
  const planned =
    snapshot.planned_s !== undefined && snapshot.planned_s > 0 ? snapshot.planned_s : null;
  const elapsed = snapshot.load_elapsed_s ?? snapshot.elapsed_s;
  const href = safeHref(snapshot.live_url);
  const run = handleOf(snapshot.run);
  return {
    ...(run === null ? {} : { run }),
    users: snapshot.live?.users ?? null,
    rps: snapshot.live?.rps ?? null,
    p95Ms: snapshot.live?.p95_ms ?? null,
    errorPct: snapshot.live?.error_pct ?? null,
    percent:
      planned === null ? null : Math.min(100, Math.max(0, Math.round((elapsed / planned) * 100))),
    elapsedS: elapsed,
    plannedS: planned,
    ...(snapshot.target === undefined ? {} : { target: safe(snapshot.target.name, LIMIT.name) }),
    ...(snapshot.environment === undefined
      ? {}
      : {
          environment: {
            name: safe(snapshot.environment.name, LIMIT.name),
            protected: snapshot.environment.protected,
          },
        }),
    ...(href === undefined ? {} : { href }),
  };
}

/** What a block needs beyond the data of its section. */
export interface RunsExtras {
  /** The names of scenarios and compositions by id. */
  readonly names: ReadonlyMap<string, string>;
  /** The names of the environments that are protected. */
  readonly protectedEnvs: ReadonlySet<string>;
  /** The test that is running, if one is. */
  readonly live?: LiveRun;
}

// ---- the trend ------------------------------------------------------------------------------------

/**
 * The p95 of the series on one line: a block glyph for each point, as tall as its p95 between the lowest and the
 * highest; the baseline point is in brackets. Empty for no points.
 */
export function sparkOf(values: readonly number[], baselineIndex: number | undefined): string {
  if (values.length === 0) return '';
  const low = Math.min(...values);
  const high = Math.max(...values);
  return values
    .map((value, index) => {
      const level = high === low ? 3 : Math.round(((value - low) / (high - low)) * 7);
      const glyph = BLOCKS.charAt(Math.min(7, Math.max(0, level)));
      return index === baselineIndex ? `[${glyph}]` : glyph;
    })
    .join('');
}

const trendArrow = (change: number): string => (change <= -1 ? '↘' : change >= 1 ? '↗' : '→');

/** The newest finished point of the series against its baseline, in percent; `undefined` when it cannot be said. */
function changeOf(series: SeriesFacts | undefined): number | undefined {
  if (series === undefined) return undefined;
  const base = series.points.find((point) => point.baseline === true);
  const last = series.points.at(-1);
  if (base === undefined || last === undefined || base === last) return undefined;
  if (base.p95Ms === null || last.p95Ms === null || base.p95Ms <= 0) return undefined;
  return ((last.p95Ms - base.p95Ms) / base.p95Ms) * 100;
}

// ---- formatting -----------------------------------------------------------------------------------

/** `−15%`, `+0,2 pp`: a signed change, one decimal, no trailing zero. */
function signed(value: number, locale: 'pl' | 'en', unit: string): string {
  const body = decimal(Math.abs(value), 1, locale).replace(/[.,]0$/u, '');
  const sign = value > 0 && body !== '0' ? '+' : value < 0 && body !== '0' ? '−' : '';
  return `${sign}${body}${unit}`;
}

/** The share of errors as a number of a cell; no figure is a dash. */
const errorCell = (value: number | null, locale: 'pl' | 'en'): string =>
  value === null ? '—' : decimal(value, 1, locale);

function errorColor(value: number | null): 'warning' | 'error' | undefined {
  if (value === null) return undefined;
  return value >= FAIL_PCT ? 'error' : value >= WARN_PCT ? 'warning' : undefined;
}

const NO = '—';

function metricOf(entry: RunCompareEntry, key: string): CompareMetric | undefined {
  return entry.metrics.find((metric) => metric.key === key);
}

/** The share of errors of each side of a comparison (failed over all requests), percent. */
function errorShares(entry: RunCompareEntry): { other: number; run: number } | undefined {
  const ko = metricOf(entry, 'ko_count');
  const all = metricOf(entry, 'total_requests');
  if (ko === undefined || all === undefined) return undefined;
  if (ko.other === null || ko.run === null || all.other === null || all.run === null) {
    return undefined;
  }
  if (all.other <= 0 || all.run <= 0) return undefined;
  return { other: (ko.other / all.other) * 100, run: (ko.run / all.run) * 100 };
}

// ---- the drawing ----------------------------------------------------------------------------------

/** The run a row stands for: a fact of the list, merged with the live numbers when it is the test that runs. */
interface Shown {
  readonly fact: RunFact;
  readonly live?: LiveRun;
  /** The row is made of the snapshot alone (the list did not have the test yet). */
  readonly synthetic: boolean;
}

function shownRuns(facts: readonly RunFact[], live: LiveRun | undefined): Shown[] {
  const running = facts.filter((fact) => fact.running);
  const matches = (fact: RunFact): boolean =>
    live !== undefined && fact.running && (live.run === undefined || live.run === fact.run);
  const shown: Shown[] = facts.map((fact) => ({
    fact,
    ...(matches(fact) && live !== undefined ? { live } : {}),
    synthetic: false,
  }));
  if (live === undefined || running.some(matches)) return shown;
  const key = live.run ?? 'live';
  if (!ITEM_ID.test(key) || facts.some((fact) => fact.key === key)) return shown;
  const synthetic: RunFact = {
    key,
    run: live.run ?? null,
    status: 'running',
    running: true,
    targetId: null,
    savedRun: null,
    environment: live.environment?.name ?? null,
    createdAt: null,
    durationS: null,
    requests: null,
    errorPct: null,
    sla: null,
    p95Ms: null,
    meanMs: null,
  };
  return [{ fact: synthetic, live, synthetic: true }, ...shown];
}

const slaCell = (sla: string | null): Cell =>
  sla === 'passed'
    ? { text: '✓', color: 'success' }
    : sla === 'failed'
      ? { text: '✕', color: 'error' }
      : { text: NO };

/** The compact age of a narrow table: the words of the long one without "ago". */
const compactAge = (value: string): string => value.replace(/\s+(temu|ago)$/u, '');

function nameOfRun(item: Shown, extras: RunsExtras): string {
  const known = item.fact.targetId === null ? undefined : extras.names.get(item.fact.targetId);
  return known ?? item.live?.target ?? item.fact.savedRun ?? NO;
}

function environmentOf(
  item: Shown,
  extras: RunsExtras,
): { name: string; protected: boolean } | undefined {
  const name = item.fact.environment ?? item.live?.environment?.name ?? null;
  if (name === null) return undefined;
  const marked = extras.protectedEnvs.has(name) || item.live?.environment?.protected === true;
  return { name, protected: marked };
}

/** The line of the live numbers of a running test. */
function liveLine(t: Translator, live: LiveRun): string {
  const parts = [
    live.users === null ? null : t('panel.runs.users', { n: num(live.users, t.locale) }),
    live.rps === null
      ? null
      : t('panel.runs.rps', {
          n: decimal(live.rps, live.rps < 10 ? 1 : 0, t.locale),
        }),
    live.p95Ms === null ? null : `p95 ${ms(live.p95Ms, t.locale)}`,
    live.errorPct === null
      ? null
      : t('panel.runs.errorsPct', { n: decimal(live.errorPct, 1, t.locale) }),
  ].filter((part): part is string => part !== null);
  return parts.length === 0 ? t('panel.runs.running') : parts.join(' · ');
}

/** The cell of the last column of a running row: how far it is, and in the wide table the numbers too. */
function liveWhen(t: Translator, live: LiveRun | undefined, wide: boolean): string {
  if (live === undefined) return t('panel.runs.running');
  const percent = live.percent === null ? null : t('panel.runs.percent', { n: live.percent });
  if (!wide) return percent ?? clock(live.elapsedS);
  const parts = [
    percent ?? clock(live.elapsedS),
    live.users === null ? null : t('panel.runs.users', { n: num(live.users, t.locale) }),
    live.rps === null
      ? null
      : t('panel.runs.rps', {
          n: decimal(live.rps, live.rps < 10 ? 1 : 0, t.locale),
        }),
  ].filter((part): part is string => part !== null);
  return parts.join(' · ');
}

function metricValue(t: Translator, metric: CompareMetric): string {
  const unit = MS_METRICS.has(metric.key)
    ? ' ms'
    : metric.key === 'requests_per_second'
      ? ' req/s'
      : '';
  const side = (value: number | null): string =>
    value === null
      ? NO
      : metric.key === 'requests_per_second'
        ? decimal(value, 1, t.locale)
        : num(value, t.locale);
  const change =
    metric.deltaPct === null
      ? ''
      : ` (${signed(metric.deltaPct, t.locale, '%')}${
          metric.judgement === null ? '' : ` ${t(`panel.runs.judgement.${metric.judgement}`)}`
        })`;
  return `${side(metric.other)} → ${side(metric.run)}${unit}${change}`;
}

function topErrors(errors: CompareErrors | undefined): ErrorCount[] {
  if (errors === undefined) return [];
  return [
    ...errors.onlyRun,
    ...errors.common.map((item): ErrorCount => ({
      message: item.message,
      count: item.countRun,
    })),
  ]
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, TOP_ERRORS);
}

const times = (t: Translator, label: string, items: readonly ErrorCount[]): Detail[] =>
  items.map((item, index): Detail => ({
    label: index === 0 ? label : '',
    value: `${item.message} ×${num(item.count, t.locale)}`,
  }));

/** The lines of a finished run, and how many of them the short view shows. */
function finishedDetails(
  t: Translator,
  item: Shown,
  entry: RunCompareEntry | undefined,
  series: SeriesFacts | undefined,
): { readonly lines: Detail[]; readonly short: number } {
  const fact = item.fact;
  const compared =
    entry !== undefined && entry.state === 'ok' && entry.failed !== true ? entry : undefined;
  const top: Detail[] = [];
  // the baseline
  const label = t('panel.detail.vsBaseline');
  if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
    top.push({ label, value: t('panel.runs.reading') });
  } else if (entry.failed === true) {
    top.push({ label, value: t('panel.runs.compareFailed'), color: 'warning' });
  } else if (entry.state === 'none') {
    top.push({ label, value: t('panel.runs.noBaseline') });
  } else if (entry.state === 'self') {
    top.push({ label, value: t('panel.runs.isBaseline') });
  } else if (compared !== undefined) {
    const p95 = metricOf(compared, 'p95');
    const shares = errorShares(compared);
    const color =
      p95?.judgement === 'better' ? 'success' : p95?.judgement === 'worse' ? 'error' : undefined;
    top.push({
      label,
      value: t('panel.runs.vsLine', {
        other: compared.other ?? NO,
        p95: p95 === undefined || p95.deltaPct === null ? NO : signed(p95.deltaPct, t.locale, '%'),
        err: shares === undefined ? NO : signed(shares.run - shares.other, t.locale, ' pp'),
      }),
      ...(color === undefined ? {} : { color }),
    });
  }
  // the times
  const side = (key: string): number | null =>
    compared === undefined ? null : (metricOf(compared, key)?.run ?? null);
  const p95 = side('p95') ?? fact.p95Ms;
  const p99 = side('p99');
  const mean = side('mean_response_time') ?? fact.meanMs;
  const stats = [
    p95 === null ? null : `p95 ${ms(p95, t.locale)}`,
    p99 === null ? null : `p99 ${ms(p99, t.locale)}`,
    mean === null ? null : t('panel.runs.mean', { v: ms(mean, t.locale) }),
  ].filter((part): part is string => part !== null);
  if (stats.length > 0) top.push({ label: t('panel.detail.times'), value: stats.join(' · ') });
  // the trend
  const index =
    series === undefined ? -1 : series.points.findIndex((point) => point.run === fact.run);
  if (series !== undefined && index >= 0) {
    const values = series.points.flatMap((point) => (point.p95Ms === null ? [] : [point.p95Ms]));
    if (values.length >= 2 && series.points.every((point) => point.p95Ms !== null)) {
      const baseline = series.points.findIndex((point) => point.baseline === true);
      top.push({
        label: t('panel.detail.trend'),
        value: `${sparkOf(values, baseline < 0 ? undefined : baseline)} ${num(Math.min(...values), t.locale)}–${ms(Math.max(...values), t.locale)}`,
      });
    }
  }
  // the errors
  top.push(...times(t, t('panel.detail.runErrors'), topErrors(compared?.errors)));
  // what only Enter shows: the length, the whole comparison, every error
  const rest: Detail[] = [];
  const bits = [
    fact.durationS === null ? null : clock(fact.durationS),
    fact.requests === null ? null : t('panel.runs.requests', { n: num(fact.requests, t.locale) }),
  ].filter((part): part is string => part !== null);
  if (bits.length > 0)
    rest.push({
      label: t('panel.detail.runDuration'),
      value: bits.join(' · '),
    });
  if (compared !== undefined) {
    for (const key of METRICS) {
      const metric = metricOf(compared, key);
      if (metric !== undefined) {
        rest.push({
          label: t(`panel.runs.metric.${key}`),
          value: metricValue(t, metric),
        });
      }
    }
    const errors = compared.errors;
    if (errors !== undefined) {
      rest.push(...times(t, t('panel.detail.onlyRun'), errors.onlyRun));
      rest.push(...times(t, t('panel.detail.onlyBaseline'), errors.onlyOther));
      rest.push(
        ...errors.common.map((item, at): Detail => ({
          label: at === 0 ? t('panel.detail.bothRuns') : '',
          value: `${item.message} ×${num(item.countOther, t.locale)} → ×${num(item.countRun, t.locale)}`,
        })),
      );
    }
  }
  return { lines: [...top, ...rest], short: top.length };
}

/** The lines of a running test: its live numbers, how far it is, and the link to its live view. */
function runningDetails(t: Translator, item: Shown): Detail[] {
  const live = item.live;
  const lines: Detail[] = [
    {
      label: t('panel.detail.runLive'),
      value: live === undefined ? t('panel.runs.running') : liveLine(t, live),
    },
  ];
  if (live !== undefined) {
    const progress = [
      live.percent === null ? null : t('panel.runs.percent', { n: live.percent }),
      live.plannedS === null
        ? clock(live.elapsedS)
        : t('panel.runs.of', {
            done: clock(live.elapsedS),
            all: clock(live.plannedS),
          }),
    ].filter((part): part is string => part !== null);
    lines.push({
      label: t('panel.detail.runProgress'),
      value: progress.join(' · '),
    });
    if (live.href !== undefined) {
      lines.push({ label: '', value: t('panel.runs.open'), href: live.href });
    }
  }
  return lines;
}

/** Another run to compare `handle` with: the baseline, else the run before it in the series, else the one after. */
function compareOtherOf(series: SeriesFacts | undefined, handle: string): string | undefined {
  if (series === undefined) return undefined;
  if (series.baselineRun !== null && series.baselineRun !== handle) return series.baselineRun;
  const at = series.points.findIndex((point) => point.run === handle);
  if (at < 0) return undefined;
  return series.points[at - 1]?.run ?? series.points[at + 1]?.run ?? undefined;
}

const ACTS = [
  { act: 'runRerun', hotkey: KEY.item },
  { act: 'runBaseline', hotkey: KEY.baseline },
  { act: 'runCompare', hotkey: KEY.compare },
  { act: 'runStop', hotkey: KEY.stop },
] as const;

function comparePhrase(t: Translator, run: string, other: string | undefined): string | undefined {
  if (other === undefined || !isRunHandle(run) || !isRunHandle(other)) return undefined;
  return t('panel.phrase.compareWith', { run, other });
}

/** The sentence an action puts in the prompt: fixed, with handles only. `runStop` puts none: it asks. */
function sentenceOf(
  t: Translator,
  act: ActName,
  fact: RunFact | undefined,
  series: SeriesFacts | undefined,
): string | undefined {
  if (fact === undefined || fact.run === null) return undefined;
  if (act === 'runRerun')
    return fact.running ? undefined : phrase(t, 'rerunRun', { handle: fact.run });
  if (act === 'runBaseline') {
    return fact.running || fact.status !== 'completed' || series?.baselineRun === fact.run
      ? undefined
      : phrase(t, 'baseline', { handle: fact.run });
  }
  if (act === 'runCompare') {
    return fact.running || fact.status !== 'completed'
      ? undefined
      : comparePhrase(t, fact.run, compareOtherOf(series, fact.run));
  }
  return undefined;
}

function runActions(t: Translator, item: Shown, series: SeriesFacts | undefined): RowAction[] {
  if (item.fact.running) {
    return [{ act: 'runStop', hotkey: KEY.stop, text: t('panel.act.stop') }];
  }
  return ACTS.flatMap(({ act, hotkey }): RowAction[] => {
    const said = sentenceOf(t, act, item.fact, series);
    return said === undefined ? [] : [{ act, hotkey, text: t('panel.act.puts', { phrase: said }) }];
  });
}

/** The phrase of the action `act` on the run with key `itemKey`; `undefined` when it has none to give. */
export function runActionPhrase(
  t: Translator,
  act: ActName,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  const fact =
    itemKey === undefined ? undefined : factsOf(known).find((item) => item.key === itemKey);
  return sentenceOf(t, act, fact, seriesOf(known));
}

/**
 * The block of Results › Runs. `compare` is what the module kept of the comparisons of the runs the person has
 * been on; `extras` the names, the protected environments and the test that runs.
 */
export function runsBlock(
  known: PanelData,
  ctx: BodyContext,
  compare: RunCompareMemory,
  extras: RunsExtras,
): Block {
  const t = panelTexts(ctx.locale);
  const wide = ctx.columns >= WIDE_FROM;
  const facts = factsOf(known);
  const series = seriesOf(known);
  const shown = shownRuns(facts, extras.live);
  const byKey = new Map(shown.map((item) => [item.fact.key, item]));
  const total = known.items.length + known.more;
  const last = facts.find((fact) => !fact.running && fact.status === 'completed');
  const change = changeOf(series);
  const summary = [
    t.plural('panel.summary.runs', total),
    last === undefined
      ? null
      : t('panel.summary.runsLast', {
          verdict: t(
            `panel.runs.sla.${last.sla === 'passed' || last.sla === 'failed' ? last.sla : 'none'}`,
          ),
        }),
    change !== undefined
      ? t('panel.summary.runsTrend', {
          arrow: trendArrow(change),
          pct: String(Math.round(Math.abs(change))),
        })
      : series !== undefined && series.trend !== 'unknown'
        ? t('panel.summary.runsTrendBare', {
            arrow: series.trend === 'better' ? '↘' : series.trend === 'worse' ? '↗' : '→',
          })
        : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const shortOf = new Map<string, number>();
  return sectionBlock<RunFact>(known, ctx, {
    section: 'runs',
    title: t('panel.section.runs'),
    facts: shown.map((item) => item.fact),
    header: () => [
      { title: t('panel.col.runId') },
      {
        title: t(wide ? 'panel.col.scenario' : 'panel.col.scenarioShort'),
        yields: true,
      },
      { title: t(wide ? 'panel.col.environment' : 'panel.col.envShort') },
      { title: t('panel.col.sla') },
      { title: t('panel.col.p95'), right: true },
      {
        title: t(wide ? 'panel.col.errorPct' : 'panel.col.errorPctShort'),
        right: true,
      },
      { title: t('panel.col.when') },
    ],
    line: (fact) => {
      const item = byKey.get(fact.key);
      if (item === undefined) return { key: fact.key, cells: [] };
      const live = item.live;
      const env = environmentOf(item, extras);
      const handle = fact.run ?? fact.key;
      const runCell: Cell = fact.running
        ? { text: `${RUNNING} ${handle}` }
        : fact.status === 'failed'
          ? { text: handle, color: 'error' }
          : fact.status === 'cancelled'
            ? { text: handle, color: 'warning' }
            : { text: handle };
      const p95 = fact.running ? (live?.p95Ms ?? null) : fact.p95Ms;
      const share = fact.running ? (live?.errorPct ?? null) : fact.errorPct;
      const color = errorColor(share);
      const age = ageText(t, fact.createdAt ?? undefined, ctx.nowMs);
      const when = fact.running
        ? liveWhen(t, live, wide)
        : age === ''
          ? NO
          : wide
            ? age
            : compactAge(age);
      const envCell: Cell =
        env === undefined
          ? { text: NO }
          : env.protected
            ? { text: `${MARK} ${env.name}`, color: 'error' }
            : { text: env.name };
      return {
        key: fact.key,
        cells: [
          runCell,
          { text: nameOfRun(item, extras) },
          envCell,
          fact.running ? { text: NO } : slaCell(fact.sla),
          { text: p95 === null ? NO : ms(p95, t.locale), right: true as const },
          {
            text: errorCell(share, t.locale),
            right: true as const,
            ...(color === undefined ? {} : { color }),
          },
          { text: when },
        ],
      };
    },
    details: (fact) => {
      const item = byKey.get(fact.key);
      if (item === undefined) return [];
      if (fact.running) return runningDetails(t, item);
      const done = finishedDetails(t, item, compare[fact.key], series);
      shortOf.set(fact.key, done.short);
      return done.lines;
    },
    rowExtra: (fact): Partial<ListRow> => {
      const short = shortOf.get(fact.key);
      return short === undefined ? {} : { short };
    },
    actions: (fact) => {
      const item = byKey.get(fact.key);
      return item === undefined ? [] : runActions(t, item, series);
    },
    summary,
    alert: undefined,
    empty: { text: t('panel.runs.empty'), phrase: t('panel.phrase.firstRun') },
  });
}
