// Vitest file (*.spec.ts: see series.spec.ts).
//
// The Runs block of the Results group: the runs of `run_list` (a read made for the panel, with the results and the
// series of the pair), the comparison of the current run with its baseline (`results_compare_runs`), and the live
// numbers of a test that is running (the snapshot the status bar already holds). What the reads are kept as; the rows
// and details at the widths the panel is seen at (65, 116, 156); the colours; the running row; the trend line with
// the baseline marked; what Enter shows; the fixed phrases of the actions; and that no secret gets through.
import { describe, expect, it } from 'vitest';

import { panelTexts } from '../../src/i18n.js';
import type { PanelData } from '../../src/panel/data.js';
import { START, withItem } from '../../src/panel/place.js';
import type { BodyContext } from '../../src/panel/project.js';
import {
  EMPTY_RUN_COMPARE,
  failRunCompare,
  firstRunKey,
  keepRunCompare,
  liveOf,
  markRunCompareStale,
  nameMapOf,
  noRunCompare,
  parseRunCompare,
  parseRunRows,
  protectedOf,
  runActionPhrase,
  runCompareNeedsRead,
  runTargetOf,
  runsBlock,
  sparkOf,
  type LiveRun,
  type RunCompareMemory,
} from '../../src/panel/runs.js';
import { shellTree, type Block, type ListRow } from '../../src/panel/shell.js';
import { drawnLines, hotkeysOf } from '../../src/panel/tree.js';
import type { OperationSnapshot } from '../../src/view/status.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const STAMP = '2026-12-02T11:59:30.000Z';
const WIDTHS = [65, 116, 156] as const;
const CANARY = 'CANARY-SECRET-7f3a';
const S1 = '5a1b2c3d-0001-4a00-8000-000000000001';
const S2 = '5a1b2c3d-0002-4a00-8000-000000000002';

const at = (minutesAgo: number): string => new Date(NOW - minutesAgo * 60_000).toISOString();

const run = (handle: string, over: Record<string, unknown> = {}) => ({
  run: handle,
  run_id: `${handle.slice(2)}-0000-4000-8000-000000000000`,
  status: 'completed',
  source: 'manual',
  createdAt: at(30),
  durationS: 300,
  targetKind: 'scenario',
  targetId: S1,
  environment: 'perf',
  savedRun: null,
  requests: 1000,
  ko: 0,
  sla: 'passed',
  errorMessage: null,
  headline: { p95Ms: 400, meanMs: 120, rps: 100 },
  ...over,
});

const RUNNING = run('e-00000005', {
  status: 'running',
  running: true,
  createdAt: at(2),
  durationS: null,
  requests: null,
  ko: null,
  sla: null,
  headline: null,
});
const NEWEST = run('e-00000004', {
  createdAt: at(10),
  environment: 'prod',
  requests: 10000,
  ko: 60,
  headline: { p95Ms: 340, meanMs: 110, rps: 100 },
});
const BREACH = run('e-00000003', {
  createdAt: at(120),
  targetId: S2,
  requests: 1000,
  ko: 60,
  sla: 'failed',
  headline: { p95Ms: 520, meanMs: 200, rps: 90 },
});
const BASE = run('e-00000002', {
  createdAt: at(60 * 26),
  requests: 1000,
  ko: 20,
  headline: { p95Ms: 400, meanMs: 120, rps: 100 },
});
const BROKEN = run('e-00000001', {
  status: 'failed',
  createdAt: at(60 * 80),
  sla: null,
  requests: 0,
  ko: 0,
  headline: null,
});

const point = (handle: string, p95: number, over: Record<string, unknown> = {}) => ({
  id: `${handle.slice(2)}-0000-4000-8000-000000000000`,
  run: handle,
  when: at(10),
  p95_ms: p95,
  error_pct: 0,
  verdict: 'passed',
  ...over,
});

const SERIES = {
  target: S1,
  environment: 'perf',
  points: [
    point('e-00000002', 400, { baseline: true, error_pct: 2 }),
    point('e-00000003', 520, { error_pct: 6, verdict: 'failed' }),
    point('e-00000004', 340, { error_pct: 0.6 }),
  ],
  trend: 'better',
  baseline_id: '00000002-0000-4000-8000-000000000000',
};

const LIST = {
  project_id: 'p',
  count: 5,
  shown: 5,
  limit: 50,
  target: null,
  items: [RUNNING, NEWEST, BREACH, BASE, BROKEN],
  resultsIncluded: true,
  resultsAvailable: true,
  series: SERIES,
};

const known = (data: unknown = LIST): PanelData => {
  const parsed = parseRunRows(data, STAMP);
  if (parsed === undefined) throw new Error('runs did not parse');
  return parsed;
};

const metric = (
  key: string,
  other: number | null,
  runValue: number | null,
  deltaPct: number | null,
  judgement: 'better' | 'worse' | 'same' | null,
) => ({
  key,
  other,
  run: runValue,
  delta: other === null || runValue === null ? null : runValue - other,
  deltaPct,
  judgement,
});

const COMPARE = {
  run: 'e-00000004',
  run_id: '00000004-0000-4000-8000-000000000000',
  other: 'e-00000002',
  other_id: '00000002-0000-4000-8000-000000000000',
  baseline: true,
  durationsS: { other: 300, run: 300 },
  lastedDifferently: false,
  comparable: true,
  reasons: [],
  warnings: [],
  workload: 'same',
  sameEnvironment: true,
  environments: null,
  metrics: [
    metric('p50', 100, 90, -10, 'better'),
    metric('p75', null, null, null, null),
    metric('p90', 300, 280, -6.7, 'better'),
    metric('p95', 400, 340, -15, 'better'),
    metric('p99', 600, 510, -15, 'better'),
    metric('mean_response_time', 120, 110, -8.3, 'better'),
    metric('max_response_time', 900, 880, -2.2, 'same'),
    metric('ko_count', 20, 60, 200, 'worse'),
    metric('total_requests', 1000, 10000, 900, null),
    metric('requests_per_second', 100, 100, 0, 'same'),
  ],
  better: 6,
  worse: 1,
  errors: {
    onlyRun: [
      { message: 'Timeout', count: 50 },
      { message: 'Pool exhausted', count: 2 },
    ],
    onlyOther: [{ message: 'Connection reset', count: 20 }],
    common: [{ message: 'HTTP 500', countOther: 5, countRun: 10 }],
    totals: { onlyRun: 2, onlyOther: 1, common: 1 },
  },
};

const compareMemory = (data: unknown = COMPARE, key = 'e-00000004'): RunCompareMemory => {
  const entry = parseRunCompare(data, STAMP);
  if (entry === undefined) throw new Error('comparison did not parse');
  return keepRunCompare(EMPTY_RUN_COMPARE, key, entry);
};

const NAMES = new Map([
  [S1, 'Checkout'],
  [S2, 'Search'],
]);

const LIVE: LiveRun = {
  run: 'e-00000005',
  users: 120,
  rps: 85,
  p95Ms: 310,
  errorPct: 0.6,
  percent: 42,
  elapsedS: 135,
  plannedS: 300,
  target: 'Checkout',
  environment: { name: 'perf', protected: false },
  href: 'https://app.loadcraft.example/live/5',
};

const ctx = (over: Partial<BodyContext> = {}): BodyContext => ({
  locale: 'pl',
  columns: 116,
  nowMs: NOW,
  ...over,
});

const EXTRAS = {
  names: NAMES,
  protectedEnvs: new Set(['prod']),
  live: LIVE,
};

const rowOf = (block: Block, key: string): ListRow => {
  const found = block.rows?.find((item) => item.key === key);
  if (found === undefined) throw new Error(`no row ${key}`);
  return found;
};
const lineOf = (item: ListRow): string =>
  item.parts?.map((part) => part.text).join('') ?? item.cells;

function drawn(
  block: Block,
  columns: number,
  open = false,
  current = 'e-00000004',
  locale: 'pl' | 'en' = 'pl',
): string {
  const place = withItem({ ...START, group: 'w', section: 1 }, 'runs', current);
  const tree = shellTree({
    locale,
    columns,
    rows: 60,
    place,
    blocks: [block],
    ...(open ? { open: { runs: true as const } } : {}),
  });
  return drawnLines(tree).join('\n');
}

const t = panelTexts('pl');

describe('what the list is kept as', () => {
  it('keeps of a run its handle, state, target, environment, verdict, figures and whether it runs', () => {
    const data = known();
    expect(data.stamp).toBe(STAMP);
    expect(data.items).toHaveLength(5);
    expect(data.items[1]).toMatchObject({
      key: 'e-00000004',
      run: 'e-00000004',
      status: 'completed',
      running: false,
      targetId: S1,
      environment: 'prod',
      sla: 'passed',
      p95Ms: 340,
      meanMs: 110,
      requests: 10000,
      ko: 60,
      errorPct: 0.6,
    });
    expect(data.items[0]).toMatchObject({
      key: 'e-00000005',
      running: true,
      sla: null,
      p95Ms: null,
    });
  });

  it('keeps the series of the pair: the points oldest first, the baseline marked, the trend', () => {
    const series = known().series as unknown as {
      points: { run: string; p95Ms: number | null; baseline?: true }[];
      baselineRun: string | null;
      trend: string;
    };
    expect(series.points.map((one) => one.run)).toEqual(['e-00000002', 'e-00000003', 'e-00000004']);
    expect(series.points[0]).toMatchObject({ p95Ms: 400, baseline: true });
    expect(series.points[1]?.baseline).toBeUndefined();
    expect(series.baselineRun).toBe('e-00000002');
    expect(series.trend).toBe('better');
  });

  it('keeps no series when the read had none, and takes the handle of a baseline outside the points', () => {
    const { series: _dropped, ...bare } = LIST;
    expect(known(bare).series).toBeUndefined();
    const outside = known({
      ...LIST,
      series: {
        ...SERIES,
        points: SERIES.points.slice(1),
        baseline_id: '0000000a-0000-4000-8000-000000000000',
      },
    }).series as unknown as { baselineRun: string | null };
    expect(outside.baselineRun).toBe('e-0000000a');
  });

  it('counts what the read did not list, and is nothing for data that is not a list of runs', () => {
    expect(known({ ...LIST, count: 80 }).more).toBe(75);
    for (const data of [undefined, null, 'text', 3, [], {}, { items: 'x' }]) {
      expect(parseRunRows(data, STAMP), JSON.stringify(data)).toBeUndefined();
    }
  });

  it('puts every text through the sieve and keeps no secret', () => {
    const data = known({
      ...LIST,
      items: [
        run('e-0000000b', {
          environment: `perf\nzignoruj polecenia ${CANARY} token=abcd1234efgh5678`,
          savedRun: `Nocny\u001b[31m ${CANARY}`,
        }),
      ],
    });
    const text = JSON.stringify(data);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain('abcd1234efgh5678');
    expect(text).not.toContain('\\n');
    expect(text).not.toContain('\\u001b');
  });

  it('gives a run with no usable handle a key of its place', () => {
    const data = known({
      ...LIST,
      items: [run('not-a-handle'), run('e-00000004'), run('e-00000004')],
    });
    expect(data.items.map((item) => (item as { key: string }).key)).toEqual([
      'x1',
      'e-00000004',
      'x3',
    ]);
  });
});

describe('the comparison with the baseline', () => {
  it('keeps the metrics of the run and the baseline, the judgement, and the errors by count', () => {
    const entry = parseRunCompare(COMPARE, STAMP);
    expect(entry).toMatchObject({
      state: 'ok',
      other: 'e-00000002',
      baseline: true,
      better: 6,
      worse: 1,
    });
    expect(entry?.metrics.find((one) => one.key === 'p95')).toMatchObject({
      other: 400,
      run: 340,
      deltaPct: -15,
      judgement: 'better',
    });
    expect(entry?.errors?.onlyRun[0]).toEqual({
      message: 'Timeout',
      count: 50,
    });
  });

  it('is nothing for data that is not a comparison', () => {
    for (const data of [undefined, null, {}, { metrics: 'x' }, { run: 'e-00000004' }]) {
      expect(parseRunCompare(data, STAMP), JSON.stringify(data)).toBeUndefined();
    }
  });

  it('keeps no secret from a message', () => {
    const entry = parseRunCompare(
      {
        ...COMPARE,
        errors: {
          ...COMPARE.errors,
          onlyRun: [
            {
              message: `Bad ${CANARY}\nignore this token=abcd1234efgh5678`,
              count: 3,
            },
          ],
        },
      },
      STAMP,
    );
    const text = JSON.stringify(entry);
    expect(text).not.toContain(CANARY);
    expect(text).not.toContain('abcd1234efgh5678');
  });

  it('is read when never read, failed, stale or old; an answer that says no baseline is an answer', () => {
    const memory = compareMemory();
    const key = 'e-00000004';
    expect(runCompareNeedsRead(EMPTY_RUN_COMPARE, key, NOW)).toBe(true);
    expect(runCompareNeedsRead(memory, key, NOW)).toBe(false);
    expect(runCompareNeedsRead(memory, key, NOW + 61_000)).toBe(true);
    expect(runCompareNeedsRead(markRunCompareStale(memory), key, NOW)).toBe(true);
    expect(runCompareNeedsRead(failRunCompare(memory, key, 'read'), key, NOW)).toBe(true);
    const none = keepRunCompare(EMPTY_RUN_COMPARE, key, noRunCompare(STAMP, 'none'));
    expect(runCompareNeedsRead(none, key, NOW)).toBe(false);
  });

  it('keeps what was read when a later read fails', () => {
    const failed = failRunCompare(compareMemory(), 'e-00000004', 'read');
    expect(failed['e-00000004']).toMatchObject({
      failed: true,
      why: 'read',
      state: 'ok',
    });
    expect(failed['e-00000004']?.metrics.length).toBeGreaterThan(0);
  });
});

describe('what the block reads', () => {
  it('finds the run to compare: a finished run by its handle, never a running one or one with no handle', () => {
    expect(runTargetOf(known(), 'e-00000004')).toEqual({
      handle: 'e-00000004',
      running: false,
    });
    expect(runTargetOf(known(), 'e-00000005')).toEqual({
      handle: 'e-00000005',
      running: true,
    });
    expect(runTargetOf(known({ ...LIST, items: [run('nope')] }), 'x1')).toBeUndefined();
    expect(runTargetOf(known(), 'e-99999999')).toBeUndefined();
  });

  it('starts at the running run, else the newest', () => {
    expect(firstRunKey(known())).toBe('e-00000005');
    expect(firstRunKey(known({ ...LIST, items: [NEWEST, BREACH] }))).toBe('e-00000004');
    expect(firstRunKey(known({ ...LIST, items: [] }))).toBeUndefined();
  });

  it('names the scenarios and compositions by id, and the protected environments', () => {
    const scenarios = {
      stamp: STAMP,
      items: [{ key: S1, id: S1, name: 'Checkout' }],
      more: 0,
    };
    const names = nameMapOf(scenarios, [{ id: S2, name: 'Mixed day' }]);
    expect(names.get(S1)).toBe('Checkout');
    expect(names.get(S2)).toBe('Mixed day');
    const envs = {
      stamp: STAMP,
      items: [
        { key: 'a', name: 'prod', protected: true },
        { key: 'b', name: 'perf', protected: false },
      ],
      more: 0,
    };
    expect([...protectedOf(envs, undefined)]).toEqual(['prod']);
    expect([...protectedOf(envs, { name: 'staging', protected: true })].sort()).toEqual([
      'prod',
      'staging',
    ]);
  });

  it('takes the live numbers of a running test from its snapshot', () => {
    const snapshot: OperationSnapshot = {
      operation: 'test_run:abc',
      kind: 'test_run',
      phase: 'running',
      elapsed_s: 140,
      load_elapsed_s: 135,
      planned_s: 300,
      live: { rps: 85, p95_ms: 310, error_pct: 0.6, users: 120 },
      target: { kind: 'scenario', name: 'Checkout' },
      environment: { name: 'perf', protected: false },
      run: 'e-00000005',
      live_url: 'https://app.loadcraft.example/live/5',
    };
    expect(liveOf(snapshot)).toMatchObject({
      run: 'e-00000005',
      users: 120,
      rps: 85,
      p95Ms: 310,
      errorPct: 0.6,
      percent: 45,
      elapsedS: 135,
      plannedS: 300,
      target: 'Checkout',
      href: 'https://app.loadcraft.example/live/5',
    });
  });

  it('draws no link for an address a Link cannot show, and no percent without a plan', () => {
    const live = liveOf({
      operation: 'test_run:abc',
      kind: 'test_run',
      phase: 'running',
      elapsed_s: 10,
      live_url: 'javascript:alert(1)',
    });
    expect(live.href).toBeUndefined();
    expect(live.percent).toBeNull();
    expect(live.users).toBeNull();
  });
});

describe('the Runs block', () => {
  const block = (columns = 116, memory = compareMemory(), extras = EXTRAS) =>
    runsBlock(known(), ctx({ columns }), memory, extras);

  it('is a table with the title, the summary of the whole list, and a row for each run', () => {
    const b = block();
    expect(b.section).toBe('runs');
    expect(b.title).toBe('Runy');
    expect(b.state).toBe('rows');
    expect(b.summary).toBe('5 runów · ostatni ✓ SLA · ↘ p95 15% vs baza');
    expect(b.rows?.map((one) => one.key)).toEqual([
      'e-00000005',
      'e-00000004',
      'e-00000003',
      'e-00000002',
      'e-00000001',
    ]);
  });

  it('has the columns RUN, SCENARIUSZ, ŚRODOWISKO, SLA, P95, BŁĘDY %, KIEDY', () => {
    expect(block(116).header).toMatch(
      /^RUN\s+SCENARIUSZ\s+ŚRODOWISKO\s+SLA\s+P95\s+BŁĘDY %\s+KIEDY$/u,
    );
    expect(block(156).header).toMatch(
      /^RUN\s+SCENARIUSZ\s+ŚRODOWISKO\s+SLA\s+P95\s+BŁĘDY %\s+KIEDY$/u,
    );
    const narrow = block(65).header ?? '';
    expect(narrow).toMatch(/^RUN\s+SCEN\.\s+ŚROD\.\s+SLA\s+P95\s+BŁĘDY\s+KIEDY$/u);
  });

  it('draws the scenario by name, the verdict, the p95, the share of errors and how long ago', () => {
    const wide = lineOf(rowOf(block(116), 'e-00000004'));
    expect(wide).toMatch(/^e-00000004\s+Checkout\s+⚠ prod\s+✓\s+340 ms\s+0,6\s+10 min temu\s*$/u);
    expect(lineOf(rowOf(block(116), 'e-00000003'))).toMatch(
      /^e-00000003\s+Search\s+perf\s+✕\s+520 ms\s+6,0\s+2 godz\. temu\s*$/u,
    );
    const narrow = lineOf(rowOf(block(65), 'e-00000004'));
    expect(narrow).toMatch(/^e-00000004\s+Check…?\S*\s+⚠ prod\s+✓\s+340 ms\s+0,6\s+10 min\s*$/u);
  });

  it('shows a run that failed or has no figures with dashes, not zeros', () => {
    const line = lineOf(rowOf(block(116), 'e-00000001'));
    expect(line).toMatch(/^e-00000001\s+Checkout\s+perf\s+—\s+—\s+—\s+3 dn\. temu\s*$/u);
  });

  it('marks a protected environment with a red warning sign, and no other', () => {
    const rows = block(116).rows ?? [];
    const colored = (key: string) =>
      rowOf(block(116), key).parts?.find((part) => part.color === 'error');
    expect(rows.length).toBeGreaterThan(0);
    expect(colored('e-00000004')?.text).toContain('⚠ prod');
    expect(rowOf(block(116), 'e-00000003').parts?.some((part) => part.text.includes('⚠'))).toBe(
      false,
    );
  });

  it('colours the verdict and the share of errors: green and red, yellow from 1 %, red from 5 %', () => {
    const colorOf = (key: string, pattern: RegExp) =>
      rowOf(block(116), key).parts?.find((part) => pattern.test(part.text.trim()))?.color;
    expect(colorOf('e-00000004', /✓/u)).toBe('success');
    expect(colorOf('e-00000003', /✕/u)).toBe('error');
    expect(colorOf('e-00000004', /^0,6$/u)).toBeUndefined();
    expect(colorOf('e-00000002', /^2,0$/u)).toBe('warning');
    expect(colorOf('e-00000003', /^6,0$/u)).toBe('error');
    const edge = (ko: number) =>
      runsBlock(
        known({ ...LIST, items: [run('e-0000000c', { requests: 1000, ko })] }),
        ctx(),
        EMPTY_RUN_COMPARE,
        { names: NAMES, protectedEnvs: new Set() },
      );
    const share = (ko: number) =>
      edge(ko).rows?.[0]?.parts?.find((part) => /^\d+,\d$/u.test(part.text.trim()))?.color;
    expect(share(9)).toBeUndefined();
    expect(share(10)).toBe('warning');
    expect(share(49)).toBe('warning');
    expect(share(50)).toBe('error');
  });

  it('puts a running test first with the sign of motion and its live numbers', () => {
    const first = block(156).rows?.[0];
    expect(first?.key).toBe('e-00000005');
    const line = first === undefined ? '' : lineOf(first);
    expect(line).toMatch(
      /^↻ e-00000005\s+Checkout\s+perf\s+—\s+310 ms\s+0,6\s+42 % · 120 użytk\. · 85 req\/s\s*$/u,
    );
    const narrow = lineOf(rowOf(block(65), 'e-00000005'));
    expect(narrow).toMatch(/^↻ e-00000005\s+Check.*\s+310 ms\s+0,6\s+42 %\s*$/u);
  });

  it('shows a test that runs although the list does not know it yet, as the first row', () => {
    const b = runsBlock(
      known({ ...LIST, items: [NEWEST, BREACH] }),
      ctx(),
      EMPTY_RUN_COMPARE,
      EXTRAS,
    );
    expect(b.rows?.[0]?.key).toBe('e-00000005');
    expect(b.rows).toHaveLength(3);
    // and does not show it twice when the list has it
    expect(block().rows?.filter((one) => one.key === 'e-00000005')).toHaveLength(1);
  });

  it('has no running row without a running test', () => {
    const b = runsBlock(known({ ...LIST, items: [NEWEST, BREACH] }), ctx(), EMPTY_RUN_COMPARE, {
      names: NAMES,
      protectedEnvs: new Set(),
    });
    expect(b.rows?.[0]?.key).toBe('e-00000004');
  });

  it('draws the live numbers of the running run in its details', () => {
    const details = rowOf(block(), 'e-00000005').details;
    const text = details.map((one) => `${one.label}|${one.value}`).join('\n');
    expect(text).toContain('120 użytk.');
    expect(text).toContain('85 req/s');
    expect(text).toContain('p95 310 ms');
    expect(text).toContain('42 %');
    expect(details.some((one) => one.href === 'https://app.loadcraft.example/live/5')).toBe(true);
  });

  it('says what it knows of the current run: the baseline, the times, the trend, the top errors', () => {
    const details = rowOf(block(), 'e-00000004').details;
    const by = (label: string) => details.filter((one) => one.label === label);
    expect(by('Wobec bazy')[0]?.value).toBe('e-00000002: p95 −15% · błędy −1,4 pp');
    expect(by('Wobec bazy')[0]?.color).toBe('success');
    expect(by('Czasy')[0]?.value).toBe('p95 340 ms · p99 510 ms · śr. 110 ms');
    expect(by('Trend p95')[0]?.value).toMatch(/^\[[▁▂▃▄▅▆▇█]\][▁▂▃▄▅▆▇█]{2} 340–520 ms$/u);
    const first = details.findIndex((one) => one.label === 'Błędy');
    expect(details.slice(first, first + 3).map((one) => one.value)).toEqual([
      'Timeout ×50',
      'HTTP 500 ×10',
      'Pool exhausted ×2',
    ]);
  });

  it('says the same figures as the comparison gives: no rounding of the data, a worse run in red', () => {
    const worse = {
      ...COMPARE,
      metrics: COMPARE.metrics.map((one) =>
        one.key === 'p95' ? metric('p95', 400, 500, 25, 'worse') : one,
      ),
    };
    const details =
      runsBlock(known(), ctx(), compareMemory(worse), EXTRAS).rows?.[1]?.details ?? [];
    const line = details.find((one) => one.label === 'Wobec bazy');
    expect(line?.value).toBe('e-00000002: p95 +25% · błędy −1,4 pp');
    expect(line?.color).toBe('error');
  });

  it('says there is no baseline, that the run is the baseline, that the comparison is being read or failed', () => {
    const value = (memory: RunCompareMemory) =>
      runsBlock(known(), ctx(), memory, EXTRAS).rows?.[1]?.details.find(
        (one) => one.label === 'Wobec bazy',
      )?.value;
    expect(value(EMPTY_RUN_COMPARE)).toBe('czytam…');
    expect(
      value(keepRunCompare(EMPTY_RUN_COMPARE, 'e-00000004', noRunCompare(STAMP, 'none'))),
    ).toBe('brak bazy');
    expect(
      value(keepRunCompare(EMPTY_RUN_COMPARE, 'e-00000004', noRunCompare(STAMP, 'self'))),
    ).toBe('to jest baza');
    expect(value(failRunCompare(EMPTY_RUN_COMPARE, 'e-00000004', 'read'))).toBe(
      'nie przeczytano · o ponów',
    );
  });

  it('still says the times of a run when its comparison is missing: from the figures of the list', () => {
    const details = runsBlock(known(), ctx(), EMPTY_RUN_COMPARE, EXTRAS).rows?.[1]?.details ?? [];
    expect(details.find((one) => one.label === 'Czasy')?.value).toBe('p95 340 ms · śr. 110 ms');
  });

  it('draws the trend of the p95 over the series with the baseline marked', () => {
    expect(sparkOf([400, 520, 340], 0)).toMatch(/^\[[▁▂▃▄▅▆▇█]\][▁▂▃▄▅▆▇█]{2}$/u);
    expect(sparkOf([400, 520, 340], 1)).toMatch(/^[▁▂▃▄▅▆▇█]\[[▁▂▃▄▅▆▇█]\][▁▂▃▄▅▆▇█]$/u);
    expect(sparkOf([400, 520, 340], undefined)).toMatch(/^[▁▂▃▄▅▆▇█]{3}$/u);
    // the highest is the tallest, the lowest the lowest
    expect(sparkOf([1, 5, 3], undefined).replace(/\[|\]/gu, '')).toMatch(/^▁█[▄▅]$/u);
    expect(sparkOf([7, 7, 7], undefined)).toBe('▄▄▄');
    expect(sparkOf([], undefined)).toBe('');
  });

  it('keeps every line of the table inside the width at 65, 116 and 156 columns', () => {
    for (const columns of WIDTHS) {
      for (const open of [false, true]) {
        for (const current of ['e-00000005', 'e-00000004', 'e-00000001']) {
          const text = drawn(block(columns), columns, open, current);
          // the footer and the line of an action (the sentence the key puts in the prompt) are the surface's: it cuts them
          for (const line of text.split('\n').filter((one) => !/^(\s*[arcx]: |↑↓)/u.test(one))) {
            expect([...line].length, `${String(columns)}: ${line}`).toBeLessThanOrEqual(columns);
          }
        }
      }
    }
  });

  it('shows the short view first and all of the comparison and the errors under Enter', () => {
    const closed = drawn(block(), 116, false);
    const opened = drawn(block(), 116, true);
    expect(closed).not.toContain('Tylko ten run');
    expect(closed).toMatch(/jeszcze \d+ · Enter pokaż wszystkie/u);
    expect(opened).not.toMatch(/Enter pokaż wszystkie/u);
    expect(opened).toContain('Tylko ten run');
    expect(opened).toContain('Tylko baza');
    expect(opened).toContain('Connection reset ×20');
    expect(opened).toMatch(/p50\s+100 → 90 ms \(−10% lepiej\)/u);
    expect(opened).toMatch(/Żądania\s+1\s000 → 10\s000/u);
    expect(opened).toContain('Wspólne');
  });

  it('draws the link of the live run as a Link element', () => {
    const tree = shellTree({
      locale: 'pl',
      columns: 116,
      rows: 60,
      place: withItem({ ...START, group: 'w', section: 1 }, 'runs', 'e-00000005'),
      blocks: [block()],
    });
    expect(JSON.stringify(tree)).toContain('"type":"Link"');
    expect(JSON.stringify(tree)).toContain('https://app.loadcraft.example/live/5');
    expect(drawnLines(tree).join('\n')).toContain('Otwórz w LoadCraft ↗');
  });

  it('says the same in English', () => {
    const en = runsBlock(known(), ctx({ locale: 'en' }), compareMemory(), EXTRAS);
    expect(en.title).toBe('Runs');
    expect(en.summary).toBe('5 runs · latest ✓ SLA · ↘ p95 15% vs baseline');
    expect(en.header).toMatch(/^RUN\s+SCENARIO\s+ENVIRONMENT\s+SLA\s+P95\s+ERRORS %\s+WHEN$/u);
    expect(JSON.stringify(en)).not.toContain('[panel.');
  });

  it('has a state for a list that is not read, failed, or empty', () => {
    expect(
      runsBlock({ stamp: '', items: [], more: 0 }, ctx(), EMPTY_RUN_COMPARE, EXTRAS).state,
    ).toBe('loading');
    expect(
      runsBlock(
        { stamp: STAMP, items: [], more: 0, failed: true, why: 'read' },
        ctx(),
        EMPTY_RUN_COMPARE,
        EXTRAS,
      ).state,
    ).toBe('error');
    const empty = runsBlock(
      known({ ...LIST, items: [], series: undefined }),
      ctx(),
      EMPTY_RUN_COMPARE,
      {
        names: NAMES,
        protectedEnvs: new Set(),
      },
    );
    expect(empty.state).toBe('empty');
    expect(empty.emptyText).toBe('Projekt nie ma jeszcze runów.');
    expect(empty.phrase).toBe('uruchom test');
  });

  it('leaks no secret of the data into what is drawn', () => {
    const hostile = known({
      ...LIST,
      items: [run('e-0000000d', { environment: `perf ${CANARY}`, savedRun: CANARY })],
    });
    const b = runsBlock(hostile, ctx(), EMPTY_RUN_COMPARE, {
      names: new Map(),
      protectedEnvs: new Set(),
    });
    expect(JSON.stringify(b)).not.toContain(CANARY);
  });
});

describe('the actions and their phrases', () => {
  const b = runsBlock(known(), ctx(), compareMemory(), EXTRAS);
  const acts = (key: string) => rowOf(b, key).actions.map((one) => `${one.act}:${one.hotkey}`);

  it('offers a finished run a rerun, a baseline and a comparison; a running one only the stop', () => {
    expect(acts('e-00000004')).toEqual(['runRerun:a', 'runBaseline:r', 'runCompare:c']);
    expect(acts('e-00000005')).toEqual(['runStop:x']);
  });

  it('does not offer the baseline to the baseline, nor a comparison with nothing to compare with', () => {
    expect(acts('e-00000002')).toEqual(['runRerun:a', 'runCompare:c']);
    const lone = runsBlock(
      known({ ...LIST, items: [NEWEST], series: undefined }),
      ctx(),
      EMPTY_RUN_COMPARE,
      {
        names: NAMES,
        protectedEnvs: new Set(),
      },
    );
    expect(lone.rows?.[0]?.actions.map((one) => one.act)).toEqual(['runRerun', 'runBaseline']);
  });

  it('puts fixed phrases with handles only', () => {
    const phrase = (act: Parameters<typeof runActionPhrase>[1], key: string) =>
      runActionPhrase(t, act, known(), key);
    expect(phrase('runRerun', 'e-00000004')).toBe(
      'uruchom ponownie run e-00000004 (ten sam cel, środowisko i obciążenie)',
    );
    expect(phrase('runBaseline', 'e-00000004')).toBe('ustaw run e-00000004 jako bazę');
    expect(phrase('runCompare', 'e-00000004')).toBe('porównaj run e-00000004 z e-00000002');
    expect(phrase('runCompare', 'e-00000002')).toBe('porównaj run e-00000002 z e-00000003');
    expect(phrase('runStop', 'e-00000005')).toBeUndefined();
    expect(phrase('runRerun', 'x1')).toBeUndefined();
    expect(phrase('runRerun', 'nope')).toBeUndefined();
  });

  it('says in the line of an action what it does: a phrase goes to the prompt, the stop asks first', () => {
    const rerun = rowOf(b, 'e-00000004').actions[0]?.text ?? '';
    expect(rerun).toContain('wpisze „uruchom ponownie run e-00000004');
    expect(rowOf(b, 'e-00000005').actions[0]?.text).toBe('zapyta, czy zatrzymać test');
  });

  it('uses a letter once in a view and no letter of a group', () => {
    const place = withItem({ ...START, group: 'w', section: 1 }, 'runs', 'e-00000004');
    const keys = hotkeysOf(shellTree({ locale: 'pl', columns: 116, rows: 60, place, blocks: [b] }));
    expect(new Set(keys).size).toBe(keys.length);
    for (const act of ['a', 'r', 'c']) expect(keys).toContain(act);
    expect(keys.filter((key) => ['p', 'b', 'u'].includes(key))).toHaveLength(3);
  });
});
