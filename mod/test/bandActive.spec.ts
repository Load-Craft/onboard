// Vitest file (*.spec.ts: see series.spec.ts).
//
// Mode 2 of the band: a test that runs (bar, times, users, requests per second, the p95 with its
// line, errors with their colours), another long operation (stage, counter, time), the result that
// stays for a while after the end, and the `+n` of what goes on behind. What gives way when the
// width runs out, what is never invented, and that nothing from the server reaches the row unmasked.
import { describe, expect, it } from 'vitest';

import { activeTree } from '../src/band/active.js';
import { decisionTree } from '../src/band/decision.js';
import type { Mode } from '../src/band/mode.js';
import {
  INITIAL_BARS,
  INITIAL_PROGRESS,
  INITIAL_STATE,
  type BarRow,
  type ModProgress,
  type ModState,
  type RecentEnd,
} from '../src/state/types.js';
import type { Tree } from '../src/view/band.js';
import type { OperationSnapshot } from '../src/view/status.js';

type Active = Extract<Mode, { kind: 'test' | 'operation' | 'flash' }>;

const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const NOW = 1_000_000;

const state = (over: Partial<ModState> = {}): ModState => ({
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  environment: { name: 'staging', protected: false },
  step: 6,
  isStale: false,
  hint: 'no_runs',
  ...over,
});

const test = (more = 0): Active => ({ kind: 'test', band: 'active', more });
const operation = (more = 0): Active => ({ kind: 'operation', band: 'active', more });
const flash = (recent: Partial<RecentEnd> = {}): Active => {
  const full: RecentEnd = { at: NOW - 1_000, test: true, end: 'done', ...recent };
  return {
    kind: 'flash',
    band: 'active',
    more: 0,
    test: full.test,
    at: full.at,
    recent: full,
    ...(full.end === undefined ? {} : { end: full.end }),
  };
};

const running = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 135,
  load_elapsed_s: 130,
  planned_s: 300,
  live: { rps: 186, p95_ms: 412, error_pct: 0.3, users: 120 },
  run: 'e-7c41a2d9',
  ...over,
});

const progress = (over: Partial<ModProgress> = {}): ModProgress => ({
  ...INITIAL_PROGRESS,
  samples: [60, 90, 120, 150, 186],
  p95: [300, 340, 380, 400, 412],
  ...over,
});

const row = (over: Partial<BarRow> = {}): BarRow => ({
  call: 'c1',
  handle: 'scenario_generation:s1',
  kind: 'scenario_generation',
  tool: 'scenario_generate',
  stage: 'generating the steps',
  n: 2,
  m: 3,
  startedAt: NOW - 102_000,
  updatedAt: NOW - 1_000,
  open: true,
  ...over,
});

type Run = { text: string; props: Record<string, string | number | boolean> };

function runs(node: unknown): Run[] {
  if (typeof node !== 'object' || node === null) return [];
  const tree = node as Tree;
  const found: Run[] = [];
  const own = (tree.children ?? []).filter((child): child is string => typeof child === 'string');
  if (tree.type === 'Text' && own.length > 0) {
    found.push({ text: own.join(''), props: tree.props ?? {} });
  }
  for (const child of tree.children ?? []) found.push(...runs(child));
  return found;
}

const line = (tree: Tree | undefined): string => {
  if (tree === undefined) throw new Error('no tree');
  return runs(tree)
    .map((run) => run.text)
    .join('');
};
const size = (text: string): number => [...text].length;

interface Options {
  readonly mode?: Active;
  readonly state?: ModState;
  readonly snapshot?: OperationSnapshot | undefined;
  readonly progress?: ModProgress;
  readonly rows?: readonly BarRow[];
  readonly locale?: 'en' | 'pl';
  readonly width?: number;
}

function draw(options: Options = {}): Tree | undefined {
  return activeTree({
    mode: options.mode ?? test(),
    state: options.state ?? state(),
    bars: { ...INITIAL_BARS, rows: options.rows ?? [] },
    ...('snapshot' in options
      ? options.snapshot === undefined
        ? {}
        : { snapshot: options.snapshot }
      : { snapshot: running() }),
    progress: options.progress ?? progress(),
    locale: options.locale ?? 'pl',
    width: options.width ?? 160,
    now: NOW,
  });
}

const styleOf = (tree: Tree | undefined, needle: string | RegExp): Run['props'] | undefined =>
  runs(tree).find((run) =>
    typeof needle === 'string' ? run.text === needle : needle.test(run.text),
  )?.props;

describe('test', () => {
  it('draws the progress bar, the percent, the times and the numbers at 160 columns', () => {
    const text = line(draw());
    expect(text).not.toContain('LoadCraft');
    expect(text).toContain('demo-app · staging');
    expect(text).toContain('● Test');
    expect(text).toContain('█████░░░░░░░');
    expect(text).toContain('43%');
    expect(text).toContain('2:10 z 5:00');
    expect(text).toContain('zostało 2:50');
    expect(text).toContain('120 VU');
    expect(text).toContain('186 żąd/s');
    expect(text).toContain('p95 412 ms');
    expect(text).toContain('błędy 0,3%');
    expect(text).toMatch(/p95 412 ms [▁▂▃▄▅▆▇█]{5}/u);
  });

  it('writes the same in English', () => {
    const text = line(draw({ locale: 'en' }));
    expect(text).toContain('2:10 of 5:00');
    expect(text).toContain('2:50 left');
    expect(text).toContain('120 VU');
    expect(text).toContain('186 req/s');
    expect(text).toContain('errors 0.3%');
  });

  it('leaves the users out when the server does not say, and never plans a number', () => {
    const snapshot = running({ live: { rps: 186, p95_ms: 412, error_pct: 0.3 } });
    const text = line(draw({ snapshot }));
    expect(text).not.toContain('VU');
    expect(text).toContain('186 żąd/s');
  });

  it('draws the users as the server counts them (a whole number, nothing planned)', () => {
    const snapshot = running({ live: { rps: 1, p95_ms: 2, error_pct: 0, users: 0 } });
    expect(line(draw({ snapshot }))).toContain('0 VU');
  });

  it('leaves out what the snapshot does not carry', () => {
    const snapshot = running({ live: { rps: null, p95_ms: null, error_pct: null } });
    const text = line(draw({ snapshot, progress: progress({ samples: [], p95: [] }) }));
    expect(text).not.toContain('żąd/s');
    expect(text).not.toContain('p95');
    expect(text).not.toContain('błędy');
    expect(text).toContain('43%');
  });

  it('draws the line of the p95 only from three samples', () => {
    expect(line(draw({ progress: progress({ p95: [300, 400] }) }))).not.toMatch(
      /p95 412 ms [▁-█]/u,
    );
    expect(line(draw({ progress: progress({ p95: [300, 350, 400] }) }))).toMatch(
      /p95 412 ms [▁-█]{3}/u,
    );
  });

  it('colours the errors: plain below 1%, yellow from 1%, red from 5%', () => {
    const colour = (pct: number): unknown =>
      styleOf(
        draw({ snapshot: running({ live: { rps: 1, p95_ms: 2, error_pct: pct } }) }),
        /błędy/u,
      )?.['color'];
    expect(colour(0.3)).toBeUndefined();
    expect(colour(0.99)).toBeUndefined();
    expect(colour(1)).toBe('warning');
    expect(colour(4.9)).toBe('warning');
    expect(colour(5)).toBe('error');
    expect(colour(30)).toBe('error');
  });

  it('draws a test that is not loading yet as the wait for the simulation, with no percent', () => {
    const snapshot: OperationSnapshot = {
      operation: HANDLE,
      kind: 'test_run',
      phase: 'building',
      elapsed_s: 40,
    };
    const text = line(draw({ snapshot, width: 120 }));
    expect(text).toContain('◌ Test: budowanie symulacji · 0:40');
    expect(text).not.toContain('%');
    expect(text).not.toContain('░');
  });

  it('draws a test whose snapshot is not read yet from the time it began', () => {
    const text = line(
      draw({
        snapshot: undefined,
        rows: [
          row({ kind: 'test_run', tool: 'run_start', handle: HANDLE, startedAt: NOW - 40_000 }),
        ],
      }),
    );
    expect(text).toContain('◌ Test · 0:40');
  });

  it('marks a protected environment in red with its sign, whichever the run was on', () => {
    const snapshot = running({ environment: { name: 'produkcja', protected: true } });
    const tree = draw({ snapshot });
    expect(line(tree)).toContain('⚠ produkcja');
    expect(styleOf(tree, '⚠ produkcja')).toMatchObject({ color: 'error', weight: 'bold' });
  });

  it('keeps the sign of a protected environment at the narrowest', () => {
    const guarded = state({ environment: { name: 'produkcja', protected: true } });
    const text = line(draw({ state: guarded, width: 40 }));
    expect(text).toContain('⚠');
    expect(text).toContain('43%');
  });

  it('adds the +n of what goes on behind', () => {
    expect(line(draw({ mode: test(2) }))).toMatch(/ \+2$/u);
    expect(line(draw({ mode: test(0) }))).not.toContain('+');
  });
});

describe('what gives way as the room narrows', () => {
  const at = (width: number, extra: Options = {}): string => line(draw({ ...extra, width }));

  it('has no title at any width; drops the time left, then shortens the line and the bar', () => {
    const wide = at(160);
    const mid = at(120);
    expect(wide).not.toContain('LoadCraft');
    expect(wide).toContain('zostało');
    expect(mid).not.toContain('LoadCraft');
    expect(mid).not.toContain('zostało');
    expect(mid).toContain('120 VU');
    expect(mid).toContain('░');
  });

  it('keeps the percent, the time, the p95 and the errors down to 72 columns', () => {
    const narrow = at(72);
    expect(size(narrow)).toBeLessThanOrEqual(72);
    expect(narrow).toContain('43%');
    expect(narrow).toContain('2:10 z 5:00');
    expect(narrow).toContain('p95 412 ms');
    expect(narrow).toContain('0,3%');
    expect(narrow).not.toContain('błędy');
    expect(narrow).not.toContain('VU');
    expect(narrow).not.toContain('░');
  });

  it.each([160, 140, 120, 100, 90, 80, 72, 64, 56, 48])('fits %i columns', (width) => {
    const text = at(width);
    expect(size(text)).toBeLessThanOrEqual(width);
    expect(text).toContain('43%');
  });

  it('is one line, whatever the width', () => {
    for (const width of [160, 77, 40, 20]) {
      const tree = draw({ width });
      expect(tree?.type).toBe('Box');
      expect(line(tree)).not.toMatch(/[\n\r]/u);
    }
  });
});

describe('operation', () => {
  it('draws the kind, the bar, the counter, the stage and the time', () => {
    const text = line(draw({ mode: operation(), rows: [row()], snapshot: undefined }));
    expect(text).toMatch(/◐ .*generowanie scenariuszy/iu);
    expect(text).toContain('2/3');
    expect(text).toContain('generating the steps');
    expect(text).toContain('1:42');
  });

  it('draws the percent when the server knows it', () => {
    const text = line(
      draw({ mode: operation(), rows: [row({ percent: 60 })], snapshot: undefined }),
    );
    expect(text).toContain('60%');
    expect(text).toContain('███████');
  });

  it('adds the +n and keeps it when the stage is cut', () => {
    const text = line(draw({ mode: operation(1), rows: [row()], snapshot: undefined, width: 60 }));
    expect(size(text)).toBeLessThanOrEqual(60);
    expect(text).toMatch(/ \+1$/u);
    expect(text).toContain('2/3');
  });

  it('has no title at any width; drops the bar, then the stage as the room narrows', () => {
    const at = (width: number): string =>
      line(draw({ mode: operation(), rows: [row()], snapshot: undefined, width }));
    expect(at(160)).not.toContain('LoadCraft');
    expect(at(160)).toContain('░');
    expect(at(100)).not.toContain('LoadCraft');
    expect(at(100)).toContain('░');
    expect(at(77)).not.toContain('░');
    expect(at(77)).toContain('generating');
    expect(at(40)).not.toContain('generating the steps');
    expect(at(40)).toContain('1:42');
  });

  it('draws an operation the state knows and the bars do not', () => {
    const known = state({
      operation: {
        handle: 'scenario_generation:s9',
        kind: 'scenario_generation',
        tool: '',
        startedAt: NOW - 65_000,
      },
    });
    const text = line(draw({ mode: operation(), state: known, snapshot: undefined }));
    expect(text).toContain('◐');
    expect(text).toContain('1:05');
  });

  it('shows the newest of the operations that run', () => {
    const older = row({
      call: 'a',
      handle: 'x:1',
      kind: 'refine',
      tool: 'p',
      startedAt: NOW - 90_000,
    });
    const text = line(draw({ mode: operation(1), rows: [older, row()], snapshot: undefined }));
    expect(text).toContain('generating the steps');
  });

  it('masks a stage that holds a secret and keeps it on one line', () => {
    const hostile = row({ stage: 'Bearer abcdef0123456789abcdef0123456789\u001b[31m\nnext' });
    const text = line(draw({ mode: operation(), rows: [hostile], snapshot: undefined }));
    expect(text).not.toContain('abcdef0123456789abcdef0123456789');
    expect(text).not.toContain('\u001b');
    expect(text).not.toContain('\n');
  });
});

describe('flash', () => {
  it('says the test is over with its SLA, p95 and errors', () => {
    const text = line(
      draw({
        mode: flash({
          run: 'e-7c41a2d9',
          verdict: 'sla_passed',
          p95Ms: 412,
          errorPct: 0.3,
          durationS: 300,
        }),
        snapshot: undefined,
      }),
    );
    expect(text).toContain('✓ Test e-7c41a2d9 zakończony');
    expect(text).toContain('SLA spełnione');
    expect(text).toContain('p95 412 ms');
    expect(text).toContain('błędy 0,3%');
    expect(text).toContain('5:00');
  });

  it('colours the mark by the verdict', () => {
    const mark = (verdict: RecentEnd['verdict']): unknown =>
      styleOf(
        draw({
          mode: flash({ ...(verdict === undefined ? {} : { verdict }) }),
          snapshot: undefined,
        }),
        /^[✓✗○]/u,
      )?.['color'];
    expect(mark('sla_passed')).toBe('success');
    expect(mark('sla_failed')).toBe('error');
    expect(mark('invariants_violated')).toBe('error');
    expect(mark(undefined)).toBe('success');
  });

  it('says SLA missed in red', () => {
    const tree = draw({ mode: flash({ verdict: 'sla_failed' }), snapshot: undefined });
    expect(line(tree)).toContain('✗');
    expect(line(tree)).toContain('SLA niespełnione');
  });

  it('says a test that was stopped, and one that failed, without a verdict', () => {
    const stopped = line(draw({ mode: flash({ end: 'cancelled' }), snapshot: undefined }));
    expect(stopped).toContain('○');
    expect(stopped).toContain('zatrzymany');
    const failed = line(draw({ mode: flash({ end: 'failed' }), snapshot: undefined }));
    expect(failed).toContain('✗');
    expect(failed).toContain('nieudany');
  });

  it('keeps the verdict and drops the run, the time and the errors as the room narrows', () => {
    const recent = flash({
      run: 'e-7c41a2d9',
      verdict: 'sla_passed',
      p95Ms: 412,
      errorPct: 0.3,
      durationS: 300,
    });
    const at = (width: number): string => line(draw({ mode: recent, snapshot: undefined, width }));
    expect(at(120)).toContain('e-7c41a2d9');
    expect(at(120)).toContain('błędy 0,3%');
    const narrow = at(72);
    expect(narrow).toContain('Test zakończony');
    expect(narrow).toContain('SLA spełnione');
    expect(narrow).toContain('p95 412 ms');
    expect(narrow).not.toContain('e-7c41a2d9');
    expect(size(narrow)).toBeLessThanOrEqual(72);
  });

  it('says another operation is over, by its kind', () => {
    const done = line(
      draw({
        mode: flash({ test: false, kind: 'scenario_generation', tool: 'scenario_generate' }),
        snapshot: undefined,
      }),
    );
    expect(done).toMatch(/✓ .*generowanie scenariuszy.* zakończone/iu);
    const failed = line(
      draw({
        mode: flash({ test: false, end: 'failed', kind: 'scenario_generation' }),
        snapshot: undefined,
      }),
    );
    expect(failed).toContain('✗');
    expect(failed).toContain('nie powiodło się');
  });

  it('keeps the sign of a protected environment the run was on', () => {
    const text = line(
      draw({
        mode: flash({ environment: { name: 'produkcja', protected: true } }),
        snapshot: undefined,
        width: 60,
      }),
    );
    expect(text).toContain('⚠');
  });
});

describe('decision with others behind it', () => {
  const decision = (more: number): Extract<Mode, { kind: 'decision' }> => ({
    kind: 'decision',
    band: 'active',
    more,
    text: 'potwierdź 3 pola profilu',
  });

  it('adds the +n at the end', () => {
    const text = line(decisionTree(decision(2), state(), 'pl', 120));
    expect(text).toContain('⏸ Czeka na Twoją decyzję: potwierdź 3 pola profilu');
    expect(text).toMatch(/ \+2$/u);
  });

  it('keeps the +n when the request is cut', () => {
    const text = line(decisionTree(decision(1), state(), 'pl', 50));
    expect(size(text)).toBeLessThanOrEqual(50);
    expect(text).toMatch(/ \+1$/u);
  });

  it('has none without others', () => {
    expect(line(decisionTree(decision(0), state(), 'pl', 120))).not.toContain('+');
  });
});
