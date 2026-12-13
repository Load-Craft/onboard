// Vitest file (*.spec.ts: `claude plugin test` would collect a *.test.ts and fail to load it).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import type { PluginState } from 'claude-code';

import { INITIAL_PROGRESS, type ModProgress } from '../src/state/types.js';
import { addSample, MAX_SAMPLES, runStartCall, sparkline, withProgress } from '../src/series.js';
import type { OperationSnapshot } from '../src/view/status.js';

// The declaration the manifest points at and `ModProgress` must describe the same value, both ways.
type Declared = PluginState['loadcraft']['progress'];
const declaredFromProgress: Declared = INITIAL_PROGRESS;
const progressFromDeclared: ModProgress = declaredFromProgress;

it('the declaration of the progress in types/index.d.ts is ModProgress', () => {
  expect(progressFromDeclared).toBe(INITIAL_PROGRESS);
});

const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const running = (
  rps: number | null,
  extra: Partial<OperationSnapshot> = {},
): OperationSnapshot => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 405,
  load_elapsed_s: 400,
  planned_s: 600,
  live: { rps, p95_ms: 910, error_pct: 0.6 },
  ...extra,
});

describe('sparkline', () => {
  it('is empty without samples and without room', () => {
    expect(sparkline([], 10)).toBe('');
    expect(sparkline([1, 2, 3], 0)).toBe('');
    expect(sparkline([1, 2, 3], -4)).toBe('');
  });

  it('draws one sample as one block', () => {
    expect(sparkline([690], 10)).toHaveLength(1);
    expect(sparkline([690], 10)).toMatch(/^[▁▂▃▄▅▆▇█]$/u);
  });

  it('draws a constant series as a flat line at the top of the scale', () => {
    expect(sparkline([690, 690, 690, 690], 10)).toBe('████');
  });

  it('draws a rising series with a block that never falls and ends on the tallest', () => {
    const line = sparkline([0, 100, 200, 300, 400, 500, 600, 700], 10);
    expect(line).toBe('▁▂▃▄▅▆▇█');
  });

  it('scales from zero, so that small noise on a steady rate stays flat', () => {
    expect(sparkline([690, 700, 695, 690], 10)).toBe('████');
  });

  it('shows the whole series when it is narrower than the width, the newest samples when wider', () => {
    expect(sparkline([1, 2, 3], 5)).toHaveLength(3);
    const long = Array.from({ length: 40 }, (_, index) => index + 1);
    const five = sparkline(long, 5);
    expect(five).toHaveLength(5);
    expect(five.endsWith('█')).toBe(true);
    // The newest five (36..40) against the scale of what is shown: all near the top.
    expect(five).toBe(sparkline(long.slice(-5), 5));
    expect(sparkline(long, 40)).toHaveLength(40);
    expect(sparkline(long, 40)[0]).toBe('▁');
  });

  it('draws zeros as the lowest block and ignores what is not a number', () => {
    expect(sparkline([0, 0, 0], 3)).toBe('▁▁▁');
    expect(sparkline([0, Number.NaN, Number.POSITIVE_INFINITY, 5], 4)).toBe('▁█');
  });
});

describe('addSample', () => {
  it('appends a number, skips a missing one', () => {
    expect(addSample([1], 2)).toEqual([1, 2]);
    expect(addSample([1], null)).toEqual([1]);
    expect(addSample([1], undefined)).toEqual([1]);
    expect(addSample([1], Number.NaN)).toEqual([1]);
  });

  it('never grows beyond the bound, dropping the oldest', () => {
    let samples: readonly number[] = [];
    for (let index = 0; index < MAX_SAMPLES * 3; index += 1) samples = addSample(samples, index);
    expect(samples).toHaveLength(MAX_SAMPLES);
    expect(samples[0]).toBe(MAX_SAMPLES * 2);
    expect(samples[samples.length - 1]).toBe(MAX_SAMPLES * 3 - 1);
    expect(addSample([1, 2, 3], 4, 3)).toEqual([2, 3, 4]);
  });
});

describe('withProgress, a live frame', () => {
  const seen = withProgress(INITIAL_PROGRESS, { kind: 'snapshot', snapshot: running(100) });

  it('moves the rate and the users of the test the line shows, and adds no sample', () => {
    const next = withProgress(seen, { kind: 'live', handle: HANDLE, rps: 640, users: 120 });
    expect(next.snapshot?.live).toEqual({ rps: 640, p95_ms: 910, error_pct: 0.6, users: 120 });
    expect(next.samples).toEqual(seen.samples);
    expect(next.snapshot?.elapsed_s).toBe(405);
  });

  it('hands back the same object when the frame says what is shown', () => {
    const next = withProgress(seen, { kind: 'live', handle: HANDLE, rps: 640, users: 120 });
    expect(withProgress(next, { kind: 'live', handle: HANDLE, rps: 640, users: 120 })).toBe(next);
    expect(withProgress(next, { kind: 'live', handle: HANDLE, rps: 640 })).toBe(next);
  });

  it('leaves alone a frame of another test, one with no snapshot yet, and a test that ended', () => {
    const other = { kind: 'live', handle: 'test_run:other-1', rps: 1 } as const;
    expect(withProgress(seen, other)).toBe(seen);
    expect(withProgress(INITIAL_PROGRESS, { kind: 'live', handle: HANDLE, rps: 1 })).toBe(
      INITIAL_PROGRESS,
    );
    const ended = withProgress(seen, {
      kind: 'snapshot',
      snapshot: running(1, { phase: 'completed' }),
    });
    expect(withProgress(ended, { kind: 'live', handle: HANDLE, rps: 9 })).toBe(ended);
  });

  it('gives a snapshot with no numbers a rate of the frame', () => {
    const bare = withProgress(INITIAL_PROGRESS, {
      kind: 'snapshot',
      snapshot: { operation: HANDLE, kind: 'test_run', phase: 'running', elapsed_s: 3 },
    });
    expect(withProgress(bare, { kind: 'live', handle: HANDLE, rps: 50 }).snapshot?.live?.rps).toBe(
      50,
    );
  });
});

describe('withProgress', () => {
  const opened = withProgress(INITIAL_PROGRESS, { kind: 'open', call: 'toolu_1' });

  it('opens with an empty series, and nothing changes for the same call again', () => {
    expect(opened).toEqual({ call: 'toolu_1', samples: [] });
    expect(withProgress(opened, { kind: 'open', call: 'toolu_1' })).toBe(opened);
  });

  it('a new call starts a new series', () => {
    const second = withProgress(
      withProgress(opened, { kind: 'snapshot', snapshot: running(500) }),
      {
        kind: 'open',
        call: 'toolu_2',
      },
    );
    expect(second).toEqual({ call: 'toolu_2', samples: [] });
  });

  it('keeps the snapshot and the rps of every read while the call is open', () => {
    let state = opened;
    for (const rps of [100, 300, 690]) {
      state = withProgress(state, { kind: 'snapshot', snapshot: running(rps) });
    }
    expect(state.samples).toEqual([100, 300, 690]);
    expect(state.snapshot?.live?.rps).toBe(690);
  });

  it('takes no sample while the numbers are not there, but keeps the snapshot', () => {
    const state = withProgress(opened, {
      kind: 'snapshot',
      snapshot: {
        operation: HANDLE,
        kind: 'test_run',
        phase: 'building',
        elapsed_s: 18,
        planned_s: 600,
      },
    });
    expect(state.samples).toEqual([]);
    expect(state.snapshot?.phase).toBe('building');
  });

  it('keeps two series, the rps and the p95, one sample each per read', () => {
    let state = opened;
    for (const [rps, p95] of [
      [100, 300],
      [300, 350],
      [690, 910],
    ] as const) {
      state = withProgress(state, {
        kind: 'snapshot',
        snapshot: running(rps, { live: { rps, p95_ms: p95, error_pct: 0.1 } }),
      });
    }
    expect(state.samples).toEqual([100, 300, 690]);
    expect(state.p95).toEqual([300, 350, 910]);
  });

  it('takes a sample of one series when the other has none, and never grows past the bound', () => {
    const only = withProgress(opened, {
      kind: 'snapshot',
      snapshot: running(null, { live: { rps: null, p95_ms: 250, error_pct: null } }),
    });
    expect(only.samples).toEqual([]);
    expect(only.p95).toEqual([250]);
    let state = opened;
    for (let index = 0; index < MAX_SAMPLES * 2; index += 1) {
      state = withProgress(state, {
        kind: 'snapshot',
        snapshot: running(index, { live: { rps: index, p95_ms: index + 1, error_pct: 0 } }),
      });
    }
    expect(state.p95).toHaveLength(MAX_SAMPLES);
    expect(state.p95?.[state.p95.length - 1]).toBe(MAX_SAMPLES * 2);
  });

  it('works on a progress that has no p95 series (one written before it existed)', () => {
    const old: ModProgress = { samples: [1, 2], snapshot: running(2) };
    const next = withProgress(old, { kind: 'snapshot', snapshot: running(3) });
    expect(next.samples).toEqual([1, 2, 3]);
    expect(next.p95).toEqual([910]);
  });

  it('restarts both series for another operation, and empties both at the end', () => {
    const first = withProgress(opened, { kind: 'snapshot', snapshot: running(100) });
    const other = withProgress(first, {
      kind: 'snapshot',
      snapshot: running(5, { operation: 'test_run:other-1' }),
    });
    expect(other.p95).toEqual([910]);
    expect(withProgress(first, { kind: 'end' })).toEqual({ call: 'toolu_1', samples: [] });
  });

  it('restarts the series for another operation', () => {
    const first = withProgress(opened, { kind: 'snapshot', snapshot: running(100) });
    const other = withProgress(first, {
      kind: 'snapshot',
      snapshot: running(5, { operation: 'test_run:other-1' }),
    });
    expect(other.samples).toEqual([5]);
  });

  it('gathers the series with no call open (the test goes on after run_start returns), and takes no operation of another kind', () => {
    const alone = withProgress(INITIAL_PROGRESS, { kind: 'snapshot', snapshot: running(100) });
    expect(alone.call).toBeUndefined();
    expect(alone.samples).toEqual([100]);
    expect(withProgress(alone, { kind: 'snapshot', snapshot: running(300) }).samples).toEqual([
      100, 300,
    ]);
    expect(
      withProgress(INITIAL_PROGRESS, {
        kind: 'snapshot',
        snapshot: running(100, { kind: 'analysis', operation: 'analysis:1' }),
      }),
    ).toBe(INITIAL_PROGRESS);
    expect(
      withProgress(opened, {
        kind: 'snapshot',
        snapshot: running(100, { kind: 'analysis', operation: 'analysis:1' }),
      }),
    ).toBe(opened);
  });

  it('clears the series and the snapshot when the operation ends or is lost', () => {
    const live = withProgress(opened, { kind: 'snapshot', snapshot: running(100) });
    const ended = withProgress(live, {
      kind: 'snapshot',
      snapshot: running(100, { phase: 'completed' }),
    });
    expect(ended).toEqual({ call: 'toolu_1', samples: [] });
    expect(withProgress(live, { kind: 'end' })).toEqual({ call: 'toolu_1', samples: [] });
    expect(withProgress(opened, { kind: 'end' })).toBe(opened);
    // With no call open the empty progress is the initial one, and an empty one is not written again.
    const alone = withProgress(INITIAL_PROGRESS, { kind: 'snapshot', snapshot: running(100) });
    expect(withProgress(alone, { kind: 'end' })).toBe(INITIAL_PROGRESS);
    expect(
      withProgress(alone, { kind: 'snapshot', snapshot: running(1, { phase: 'cancelled' }) }),
    ).toBe(INITIAL_PROGRESS);
    expect(withProgress(INITIAL_PROGRESS, { kind: 'end' })).toBe(INITIAL_PROGRESS);
  });

  it('drops a snapshot mid-run once the state follows another operation or none (target-medusa)', () => {
    const live = withProgress(opened, { kind: 'snapshot', snapshot: running(100) });
    // While the state follows the test, its snapshot stays.
    expect(withProgress(live, { kind: 'follow', handle: HANDLE })).toBe(live);
    // The report was read (or the status lists the test no more) before a snapshot of its end:
    // the last reading, 99% say, is never read again, so it goes.
    expect(withProgress(live, { kind: 'follow', handle: undefined })).toEqual({
      call: 'toolu_1',
      samples: [],
    });
    const alone = withProgress(INITIAL_PROGRESS, { kind: 'snapshot', snapshot: running(100) });
    expect(withProgress(alone, { kind: 'follow', handle: 'scenario_generation:g1' })).toBe(
      INITIAL_PROGRESS,
    );
    // Nothing to drop: the same object, so nothing is written.
    expect(withProgress(opened, { kind: 'follow', handle: undefined })).toBe(opened);
  });

  it('closes only the call it was opened for', () => {
    const live = withProgress(opened, { kind: 'snapshot', snapshot: running(100) });
    expect(withProgress(live, { kind: 'close', call: 'toolu_9' })).toBe(live);
    // The test goes on after its call returned: the series and the last reading stay, the call goes.
    const returned = withProgress(live, { kind: 'close', call: 'toolu_1' });
    expect(returned).toEqual({ samples: [100], p95: [910], snapshot: live.snapshot });
    expect(returned.call).toBeUndefined();
    expect(withProgress(opened, { kind: 'close', call: 'toolu_1' })).toEqual(INITIAL_PROGRESS);
    expect(withProgress(INITIAL_PROGRESS, { kind: 'close', call: 'toolu_1' })).toBe(
      INITIAL_PROGRESS,
    );
  });
});

describe('runStartCall', () => {
  it('is the id of a call of run_start and of no other tool', () => {
    const prefix = 'mcp__plugin_loadcraft_lc__';
    expect(runStartCall(`${prefix}run_start`, 'toolu_1')).toBe('toolu_1');
    expect(runStartCall(`${prefix}wait`, 'toolu_1')).toBeUndefined();
    expect(runStartCall('mcp__other__run_start', 'toolu_1')).toBeUndefined();
    expect(runStartCall(`${prefix}run_start`, undefined)).toBeUndefined();
    expect(runStartCall(`${prefix}run_start`, '')).toBeUndefined();
    expect(runStartCall(`${prefix}run_start`, 7)).toBeUndefined();
  });
});

describe('the progress atom has one writer', () => {
  const root = join(import.meta.dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
    );
  const sources = files(root).map((path) => readFileSync(path, 'utf8'));
  const count = (pattern: RegExp): number =>
    sources.reduce((sum, source) => sum + (source.match(pattern)?.length ?? 0), 0);

  it('is declared once and updated in exactly one place (noteProgress), never written elsewhere', () => {
    expect(count(/key: 'progress'/g)).toBe(1);
    expect(count(/\bupdate\(\$, progress/g)).toBe(1);
    expect(count(/\bnoteProgress\(/g)).toBeGreaterThanOrEqual(4);
    expect(count(/\$\.state\.set/g)).toBe(0);
  });
});
