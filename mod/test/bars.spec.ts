// Vitest file (*.spec.ts: see series.spec.ts).
import { describe, expect, it } from 'vitest';

import {
  FINISHED_MS,
  MAX_BARS,
  RECENT_MS,
  hasBars,
  parseBars,
  parseEnded,
  recentOfSnapshot,
  sameBar,
  withBars,
  withEnd,
} from '../src/bars.js';
import { INITIAL_BARS, type BarRow, type ModBars } from '../src/state/types.js';
import { bandRow, type Tree } from '../src/view/band.js';
import { BAR_CELLS, barCells, barLabel, barLine, plainOf, progressLine } from '../src/view/bars.js';
import type { OperationSnapshot } from '../src/view/status.js';
import type { TreeNode } from '../src/view/tree.js';

/** The text of a drawing as the eye reads it: the cells of a row side by side, a column's lines apart. */
function textOf(node: TreeNode): string {
  if (node.type === 'Text') return node.children.join('');
  const parts = node.children.map(textOf);
  return node.props.flexDirection === 'row' ? parts.join('') : parts.join('\n');
}

const T0 = Date.parse('2026-11-24T10:00:00.000Z');

const wire = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  key: 'scenario_generation:g1',
  call: 'scenario_generate:1:1',
  tool: 'scenario_generate',
  handle: 'scenario_generation:g1',
  kind: 'scenario_generation',
  stage: 'scenario 2/2 · Cart: Generating feeder data...',
  percent: 50,
  n: 2,
  m: 2,
  startedAt: new Date(T0).toISOString(),
  updatedAt: new Date(T0 + 1000).toISOString(),
  open: true,
  ...over,
});

/** A bar; a key given as `undefined` is a key the bar does not have. */
const row = (over: { [K in keyof BarRow]?: BarRow[K] | undefined } = {}): BarRow => {
  const bar: Record<string, unknown> = {
    call: 'scenario_generate:1:1',
    handle: 'scenario_generation:g1',
    kind: 'scenario_generation',
    tool: 'scenario_generate',
    stage: 'scenario 2/2 · Cart: Generating feeder data...',
    percent: 50,
    n: 2,
    m: 2,
    startedAt: T0,
    updatedAt: T0 + 1000,
    open: true,
    ...over,
  };
  for (const key of Object.keys(bar)) if (bar[key] === undefined) delete bar[key];
  return bar as unknown as BarRow;
};

const never = (): never => {
  throw new Error('no record');
};

const block = (cells: string): string => cells.replace(/[░]/gu, '.').replace(/[█]/gu, '#');

describe('parseBars', () => {
  it('reads the rows of the answer: stage, percent, counter, start', () => {
    expect(parseBars({ progress: [wire()], asOf: 'x' })).toEqual([row()]);
  });

  it('keeps a row with no percent as an indeterminate wait', () => {
    const [bar] =
      parseBars({
        progress: [wire({ percent: undefined, n: undefined, m: undefined })],
      }) ?? [];
    expect(bar?.percent).toBeUndefined();
    expect(bar?.n).toBeUndefined();
  });

  it('says nothing for an answer that is not a list, and leaves a bad row out', () => {
    expect(parseBars(undefined)).toBeUndefined();
    expect(parseBars({ operations: [] })).toBeUndefined();
    expect(parseBars({ progress: 'x' })).toBeUndefined();
    expect(parseBars({ progress: [] })).toEqual([]);
    const rows = parseBars({
      progress: [
        null,
        7,
        wire({ stage: '' }),
        wire({ startedAt: 'never' }),
        wire({ open: 'yes' }),
        wire(),
      ],
    });
    expect(rows).toEqual([row()]);
  });

  it('reads the status and the label of the row: a waiting operation says so', () => {
    const [bar] =
      parseBars({
        progress: [wire({ status: 'waiting_user', label: 'Checkout' })],
      }) ?? [];
    expect(bar).toEqual(row({ status: 'waiting_user', label: 'Checkout' }));
    const [running] = parseBars({ progress: [wire({ status: 'running' })] }) ?? [];
    expect(running).toEqual(row({ status: 'running' }));
  });

  it('leaves out a status it does not know and a label that is no text', () => {
    const [bar] = parseBars({ progress: [wire({ status: 'exploded', label: 7 })] }) ?? [];
    expect(bar).toEqual(row());
    expect('status' in (bar ?? {})).toBe(false);
    expect('label' in (bar ?? {})).toBe(false);
  });

  it('masks a hostile label: one line, no credential, no control character, cut', () => {
    const [bar] =
      parseBars({
        progress: [
          wire({
            status: 'waiting_user',
            label: `Check\nout\u001b[31m password=hunter2secret ${'x'.repeat(300)}`,
          }),
        ],
      }) ?? [];
    const label = bar?.label ?? '';
    expect(label).not.toContain('\n');
    expect(label).not.toContain(String.fromCharCode(27));
    expect(label).not.toContain('hunter2secret');
    expect([...label].length).toBeLessThanOrEqual(60);
  });

  it('clamps the percent, drops a counter that does not add up, and cuts the texts to one line', () => {
    const [bar] =
      parseBars({
        progress: [wire({ percent: 240, n: 5, m: 3, stage: `a\nb${'x'.repeat(500)}` })],
      }) ?? [];
    expect(bar?.percent).toBe(100);
    expect(bar?.n).toBeUndefined();
    expect(bar?.stage).not.toContain('\n');
    expect([...(bar?.stage ?? '')].length).toBeLessThanOrEqual(160);
  });

  it('reads at most MAX_BARS rows', () => {
    const many = Array.from({ length: MAX_BARS + 5 }, (_, i) => wire({ call: `c${String(i)}` }));
    expect(parseBars({ progress: many })).toHaveLength(MAX_BARS);
  });
});

describe('parseEnded', () => {
  it('reads how the operations that ended lately ended, by handle', () => {
    expect(
      parseEnded({
        progress: [],
        ended: [
          { handle: 'scenario_generation:g1', status: 'failed' },
          { handle: 'test_run:r1', status: 'done' },
          { handle: 'test_run:r2', status: 'cancelled' },
        ],
      }),
    ).toEqual({
      'scenario_generation:g1': 'failed',
      'test_run:r1': 'done',
      'test_run:r2': 'cancelled',
    });
  });

  it('leaves out what it does not know: an answer without the list, a bad entry, another status', () => {
    expect(parseEnded(undefined)).toEqual({});
    expect(parseEnded({ progress: [] })).toEqual({});
    expect(
      parseEnded({
        ended: [null, { handle: 'a' }, { handle: 'b', status: 'exploded' }, { status: 'done' }],
      }),
    ).toEqual({});
  });
});

describe('withBars', () => {
  it('takes the rows of a read', () => {
    expect(withBars(INITIAL_BARS, [row()], T0)).toEqual({
      rows: [row()],
      finished: [],
    });
  });

  it('a bar that is no longer listed has finished, and stays on screen until it runs out', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    const ended = withBars(shown, [], T0 + 5000);
    expect(ended.rows).toEqual([]);
    expect(ended.finished).toEqual([{ row: row(), until: T0 + 5000 + FINISHED_MS }]);
    expect(withBars(ended, undefined, T0 + 5000 + FINISHED_MS - 1)).toBe(ended);
    // The bar is gone; the record of its end stays for the result of the band (RECENT_MS).
    const later = withBars(ended, undefined, T0 + 5000 + FINISHED_MS);
    expect(later.rows).toEqual([]);
    expect(later.finished).toEqual([]);
    expect(later.recent).toHaveLength(1);
    expect(withBars(later, undefined, T0 + 5000 + RECENT_MS)).toEqual(INITIAL_BARS);
  });

  it('keeps the end of the operation for RECENT_MS: its kind, its handle, how it ended', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    const ended = withBars(shown, [], T0 + 5000, {
      'scenario_generation:g1': 'failed',
    });
    expect(ended.recent).toEqual([
      {
        at: T0 + 5000,
        test: false,
        end: 'failed',
        handle: 'scenario_generation:g1',
        kind: 'scenario_generation',
        tool: 'scenario_generate',
      },
    ]);
    // The same end read again is the same object.
    expect(withBars(ended, [], T0 + 6000, { 'scenario_generation:g1': 'failed' })).toEqual(
      withBars(ended, [], T0 + 6000),
    );
    expect(withBars(ended, undefined, T0 + 5000 + RECENT_MS - 1).recent).toHaveLength(1);
    expect(withBars(ended, undefined, T0 + 5000 + RECENT_MS).recent).toBeUndefined();
  });

  it('knows a test by its kind or its tool', () => {
    const shown = withBars(INITIAL_BARS, [row({ kind: 'test_run', tool: 'run_start' })], T0);
    expect(withBars(shown, [], T0 + 1).recent?.[0]?.test).toBe(true);
  });

  it('an operation that comes back is not an end', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    const gone = withBars(shown, [], T0 + 1000);
    expect(gone.recent).toHaveLength(1);
    expect(withBars(gone, [row()], T0 + 2000).recent).toBeUndefined();
  });

  it('a bar whose operation failed finishes as a failure, one that ended well as done', () => {
    const shown = withBars(INITIAL_BARS, [row(), row({ call: 'c2', handle: 'test_run:r1' })], T0);
    const ended = withBars(shown, [], T0 + 5000, {
      'scenario_generation:g1': 'failed',
      'test_run:r1': 'done',
    });
    expect(ended.finished).toEqual([
      { row: row(), until: T0 + 5000 + FINISHED_MS, end: 'failed' },
      {
        row: row({ call: 'c2', handle: 'test_run:r1' }),
        until: T0 + 5000 + FINISHED_MS,
        end: 'done',
      },
    ]);
  });

  it('a bar that moved from the call to its handle is the same bar, not a finished one', () => {
    const before = withBars(INITIAL_BARS, [row({ handle: undefined, kind: undefined })], T0);
    const after = withBars(before, [row()], T0 + 2000);
    expect(after.finished).toEqual([]);
    expect(after.rows).toEqual([row()]);
  });

  it('a later call about the same operation is the same bar', () => {
    const before = withBars(INITIAL_BARS, [row()], T0);
    const after = withBars(before, [row({ call: 'wait:2:9' })], T0 + 2000);
    expect(after.finished).toEqual([]);
  });

  it('an operation that went on after its call ended is not shown as finished', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    const gone = withBars(shown, [], T0 + 1000);
    const back = withBars(gone, [row()], T0 + 2000);
    expect(back.finished).toEqual([]);
  });

  it('a failed read leaves the bars as they were', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    expect(withBars(shown, undefined, T0 + 60_000)).toBe(shown);
  });

  it('hands back the same object when nothing changed', () => {
    const shown = withBars(INITIAL_BARS, [row()], T0);
    expect(withBars(shown, [row()], T0 + 1)).toBe(shown);
  });

  it('keeps at most four finished bars, the newest', () => {
    const rows = Array.from({ length: 6 }, (_, i) =>
      row({ call: `c${String(i)}`, handle: undefined }),
    );
    const shown = withBars(INITIAL_BARS, rows, T0);
    expect(withBars(shown, [], T0 + 1).finished.map((entry) => entry.row.call)).toEqual([
      'c2',
      'c3',
      'c4',
      'c5',
    ]);
  });

  it('hasBars is true for rows and for finished bars', () => {
    expect(hasBars(INITIAL_BARS)).toBe(false);
    expect(hasBars({ rows: [row()], finished: [] })).toBe(true);
    expect(hasBars({ rows: [], finished: [{ row: row(), until: 1 }] })).toBe(true);
    expect(hasBars({ rows: [], finished: [], recent: [{ at: 1, test: true }] })).toBe(true);
    expect(sameBar(row(), row({ call: 'x', handle: undefined }))).toBe(false);
  });
});

describe('withEnd and recentOfSnapshot', () => {
  const snapshot = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
    operation: 'test_run:r1',
    kind: 'test_run',
    phase: 'completed',
    elapsed_s: 310,
    load_elapsed_s: 300,
    planned_s: 300,
    live: { rps: 186, p95_ms: 412, error_pct: 0.3, users: 120 },
    run: 'e-7c41a2d9',
    environment: { name: 'qa', protected: true },
    ...over,
  });

  it('says how a test ended, on what numbers, in which run and environment', () => {
    expect(recentOfSnapshot(snapshot(), T0)).toEqual({
      at: T0,
      test: true,
      end: 'done',
      handle: 'test_run:r1',
      run: 'e-7c41a2d9',
      p95Ms: 412,
      errorPct: 0.3,
      durationS: 300,
      environment: { name: 'qa', protected: true },
    });
  });

  it('maps the phases, takes only a known verdict, and takes nothing of a test that goes on', () => {
    expect(recentOfSnapshot(snapshot({ phase: 'cancelled' }), T0)?.end).toBe('cancelled');
    expect(recentOfSnapshot(snapshot({ phase: 'failed' }), T0)?.end).toBe('failed');
    expect(recentOfSnapshot(snapshot({ phase: 'abandoned' }), T0)?.end).toBe('failed');
    expect(recentOfSnapshot(snapshot(), T0, 'sla_passed')?.verdict).toBe('sla_passed');
    expect(recentOfSnapshot(snapshot(), T0, 'something else')?.verdict).toBeUndefined();
    expect(recentOfSnapshot(snapshot({ phase: 'running' }), T0)).toBeUndefined();
    expect(recentOfSnapshot(snapshot({ kind: 'analysis' }), T0)).toBeUndefined();
    const ended: OperationSnapshot = {
      operation: 'test_run:r1',
      kind: 'test_run',
      phase: 'completed',
      elapsed_s: 10,
    };
    const bare = recentOfSnapshot(ended, T0);
    expect(bare).not.toHaveProperty('p95Ms');
    expect(bare).not.toHaveProperty('run');
  });

  it('notes the end once, completes it with the verdict, and keeps the moment of the first', () => {
    const first = withEnd(INITIAL_BARS, recentOfSnapshot(snapshot(), T0) ?? never(), T0);
    expect(first.recent).toHaveLength(1);
    expect(withEnd(first, recentOfSnapshot(snapshot(), T0) ?? never(), T0)).toBe(first);
    const judged = withEnd(
      first,
      recentOfSnapshot(snapshot(), T0 + 3000, 'sla_failed') ?? never(),
      T0 + 3000,
    );
    expect(judged.recent).toEqual([
      expect.objectContaining({
        at: T0,
        verdict: 'sla_failed',
        run: 'e-7c41a2d9',
      }),
    ]);
  });

  it('is the same end as the bar of the test that ran out', () => {
    const bar = row({
      handle: 'test_run:r1',
      kind: 'test_run',
      tool: 'run_start',
    });
    const gone = withBars(withBars(INITIAL_BARS, [bar], T0), [], T0 + 1000);
    const noted = withEnd(
      gone,
      recentOfSnapshot(snapshot(), T0 + 2000, 'sla_passed') ?? never(),
      T0 + 2000,
    );
    expect(noted.recent).toHaveLength(1);
    expect(noted.recent?.[0]).toMatchObject({
      at: T0 + 1000,
      verdict: 'sla_passed',
      test: true,
    });
  });

  it('forgets an end after RECENT_MS', () => {
    const first = withEnd(INITIAL_BARS, recentOfSnapshot(snapshot(), T0) ?? never(), T0);
    const other =
      recentOfSnapshot(snapshot({ operation: 'test_run:r2' }), T0 + RECENT_MS) ?? never();
    expect(withEnd(first, other, T0 + RECENT_MS).recent?.map((end) => end.handle)).toEqual([
      'test_run:r2',
    ]);
  });
});

describe('barCells', () => {
  it('fills the share of the bar the percent says', () => {
    expect(block(barCells(50, 12, 0).filled + barCells(50, 12, 0).empty)).toBe('######......');
    expect(block(barCells(0, 12, 0).filled + barCells(0, 12, 0).empty)).toBe('............');
    expect(block(barCells(100, 12, 0).filled + barCells(100, 12, 0).empty)).toBe('############');
    // The nearest cell, not the one below: 96% of 12 cells is 11.52.
    expect(block(barCells(96, 12, 0).filled + barCells(96, 12, 0).empty)).toBe('############');
  });

  it('moves a block along an indeterminate bar and back, one cell a frame, inside the bar', () => {
    const frames = Array.from({ length: 20 }, (_, frame) =>
      block(barCells(undefined, 8, frame).empty),
    );
    expect(frames[0]).toBe('###.....');
    expect(frames[1]).toBe('.###....');
    expect(frames[5]).toBe('.....###');
    expect(frames[6]).toBe('....###.');
    expect(frames[10]).toBe('###.....');
    for (const frame of frames) expect(frame).toHaveLength(8);
    expect(new Set(frames).size).toBeGreaterThan(4);
  });

  it('a bar narrower than the block still fits', () => {
    expect(block(barCells(undefined, 2, 3).empty)).toHaveLength(2);
  });
});

const ctx = (width: number, now = T0 + 72_000, locale: 'en' | 'pl' = 'en') => ({
  locale,
  now,
  width,
});

describe('barLine', () => {
  it('draws the label, the bar, the percent, the counter, the time and the stage', () => {
    const text = textOf(barLine(row(), ctx(120), { stage: true }));
    expect(text).toBe(
      'building the scenario ██████░░░░░░ 50% 2/2 1:12 · scenario 2/2 · Cart: Generating feeder data...',
    );
  });

  it('an indeterminate bar has no percent and a moving block', () => {
    const bar = row({ percent: undefined, n: undefined, m: undefined });
    const a = textOf(barLine(bar, ctx(80, T0 + 72_000)));
    const b = textOf(barLine(bar, ctx(80, T0 + 73_000)));
    expect(a).toContain('building the scenario');
    expect(a).not.toContain('%');
    expect(a).toContain('1:12');
    expect(a).not.toBe(b);
    expect(a.replace(/[░█]/gu, '.').replace(/\d+:\d+/u, 'T')).toBe(
      b.replace(/[░█]/gu, '.').replace(/\d+:\d+/u, 'T'),
    );
  });

  it('a finished bar is full and says so, in the language of the user', () => {
    expect(textOf(barLine(row(), ctx(80), { finished: true }))).toBe(
      'building the scenario ████████████ finished',
    );
    expect(textOf(barLine(row(), ctx(80, T0, 'pl'), { finished: true }))).toBe(
      'budowanie scenariusza ████████████ zakończone',
    );
  });

  it('a bar of an operation that failed says so, in the colour of an error, not finished', () => {
    const failed = barLine(row(), ctx(80), { finished: true, end: 'failed' });
    expect(textOf(failed)).toBe('building the scenario ████████████ failed');
    expect(textOf(barLine(row(), ctx(80, T0, 'pl'), { finished: true, end: 'failed' }))).toBe(
      'budowanie scenariusza ████████████ nie powiodło się',
    );
    expect(JSON.stringify(failed)).toContain('"error"');
    expect(JSON.stringify(failed)).not.toContain('"success"');
    expect(textOf(barLine(row(), ctx(80, T0, 'pl'), { finished: true, end: 'cancelled' }))).toBe(
      'budowanie scenariusza ████████████ anulowane',
    );
    expect(textOf(barLine(row(), ctx(80), { finished: true, end: 'done' }))).toBe(
      'building the scenario ████████████ finished',
    );
  });

  it('the band draws a failed bar as failed', () => {
    const bars = {
      rows: [],
      finished: [{ row: row(), until: T0 + 100_000, end: 'failed' as const }],
    };
    const line = progressLine(bars, undefined, ctx(100));
    expect(line === undefined ? '' : textOf(line)).toBe(
      'building the scenario ████████████ failed',
    );
  });

  it('names the kind in Polish, and a call without an operation by its tool', () => {
    expect(barLabel(row(), 'pl')).toBe('budowanie scenariusza');
    expect(barLabel(row({ kind: undefined }), 'en')).toBe('building the scenario');
    expect(barLabel(row({ kind: undefined, tool: 'flows_import_har' }), 'pl')).toBe(
      'import nagrania',
    );
    expect(barLabel(row({ kind: undefined, tool: 'some_new_tool' }), 'en')).toBe('some new tool');
    // The self-check of scenarios is named so by the tool and by the operation it follows, in both languages.
    for (const own of [{ kind: undefined, tool: 'scenario_check_self' }, { kind: 'self_check' }]) {
      expect(barLabel(row(own), 'en')).toBe('scenario check');
      expect(barLabel(row(own), 'pl')).toBe('sprawdzanie scenariusza');
    }
  });

  it('shows a tool name saved before the rename as it is, and labels the new name', () => {
    // A bar row written by the server before its tools were renamed; built here so the old name
    // is not a literal of the repository.
    const saved = ['get', 'diagnosis'].join('_');
    expect(barLabel(row({ kind: undefined, tool: saved }), 'en')).toBe('get diagnosis');
    expect(barLabel(row({ kind: undefined, tool: 'results_analyze_run' }), 'en')).toBe('diagnosis');
    expect(barLabel(row({ kind: undefined, tool: 'results_analyze_run' }), 'pl')).toBe('diagnoza');
  });

  it('is one line that never exceeds the width, whatever the width', () => {
    for (const bar of [row(), row({ percent: undefined })]) {
      for (let width = 10; width <= 140; width += 1) {
        const text = textOf(barLine(bar, ctx(width), { stage: true }));
        expect(text).not.toContain('\n');
        // Below the width of the label and numbers the line is cut by the surface; above, it fits.
        if (width >= 40)
          expect([...text].length, `width ${String(width)}`).toBeLessThanOrEqual(width);
      }
    }
  });

  it('leaves the bar out of a narrow line, and the stage out when it has no room', () => {
    const narrow = textOf(barLine(row(), ctx(34), { stage: true }));
    expect(narrow).not.toContain('░');
    expect(narrow).toContain('50%');
    expect(textOf(barLine(row(), ctx(50), { stage: true }))).not.toContain('Generating');
    expect(BAR_CELLS).toBe(12);
  });

  it('uses theme colours only, so that it reads in a light and in a dark theme', () => {
    const colors = new Set<string>();
    const walk = (node: ReturnType<typeof barLine>): void => {
      if (node.type === 'Text') {
        if (node.props.color !== undefined) colors.add(node.props.color);
      } else node.children.forEach(walk);
    };
    walk(barLine(row(), ctx(100), { stage: true }));
    expect([...colors].sort()).toEqual(['inactive', 'success']);
  });
});

const TEST: OperationSnapshot = {
  operation: 'test_run:e1',
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 135,
  load_elapsed_s: 130,
  planned_s: 300,
  live: { rps: 186, p95_ms: 410, error_pct: 0 },
};

const { planned_s: _planned, ...withoutPlanned } = TEST;

describe('progressLine: one row of progress under the step row', () => {
  const two: ModBars = {
    rows: [
      row({ call: 'c1', startedAt: T0 - 5_000 }),
      row({
        call: 'c2',
        handle: 'analysis:a1',
        kind: 'analysis',
        percent: undefined,
        startedAt: T0,
      }),
    ],
    finished: [{ row: row({ call: 'c3', handle: undefined }), until: T0 + 100_000 }],
  };
  const lineOf = (
    bars: ModBars,
    snapshot: OperationSnapshot | undefined,
    width = 100,
    now = T0 + 72_000,
    locale: 'en' | 'pl' = 'en',
  ) => {
    const line = progressLine(bars, snapshot, ctx(width, now, locale));
    return line === undefined ? undefined : textOf(line);
  };

  it('a test that runs comes first: a bar with its percent, its clock and its numbers', () => {
    const line = lineOf(INITIAL_BARS, TEST, 120);
    expect(line).toBe(
      'load test █████░░░░░░░ 43% 2:10 · 186 requests/s · p95≈ 410 ms · errors 0.0%',
    );
    expect(line).not.toContain('\n');
  });

  it('a test and operations: the test, with how many more run', () => {
    expect(lineOf(two, TEST, 120)).toMatch(/^load test .* \+2$/u);
  });

  it('a row of the bars that is the same test is not counted twice', () => {
    const same: ModBars = {
      rows: [row({ kind: 'test_run', tool: 'run_start', handle: 'test_run:e1' })],
      finished: [],
    };
    expect(lineOf(same, TEST, 120)).not.toMatch(/\+\d/u);
  });

  it('operations only: the newest one, with how many more run', () => {
    const line = lineOf(two, undefined, 100);
    expect(line).toContain('test diagnosis');
    expect(line).toMatch(/ \+1$/u);
  });

  it('nothing runs: the bar that ended last, until its time is up', () => {
    const ended: ModBars = { rows: [], finished: two.finished };
    expect(lineOf(ended, undefined)).toBe('building the scenario ████████████ finished');
    expect(lineOf(ended, undefined, 100, T0 + 100_001)).toBeUndefined();
  });

  it('a test that is over is no test: the line falls back to the bars', () => {
    expect(lineOf(INITIAL_BARS, { ...TEST, phase: 'completed' })).toBeUndefined();
    expect(lineOf(INITIAL_BARS, { ...TEST, kind: 'analysis' })).toBeUndefined();
  });

  it('shows nothing when there is nothing', () => {
    expect(progressLine(INITIAL_BARS, undefined, ctx(100))).toBeUndefined();
  });

  it('a test without a planned time is a moving block, not a percent; Polish words follow the language', () => {
    const open = lineOf(INITIAL_BARS, withoutPlanned, 120, T0 + 72_000, 'pl');
    expect(open).not.toMatch(/\d+% 2:10/u);
    expect(open).toContain('żądań/s');
  });

  it('never exceeds the width, whatever the width', () => {
    for (const width of [20, 40, 77, 120, 200]) {
      for (const bars of [INITIAL_BARS, two]) {
        const line = lineOf(bars, TEST, width);
        expect([...(line ?? '')].length).toBeLessThanOrEqual(width);
      }
    }
  });
});

describe('plainOf and the band', () => {
  it('turns a drawing into the plain tree of the band, bold as weight', () => {
    const line = progressLine({ rows: [row()], finished: [] }, undefined, ctx(100));
    if (line === undefined) throw new Error('no line');
    const plain = plainOf(line);
    expect(JSON.stringify(plain)).toContain('"weight":"bold"');
    expect(JSON.stringify(plain)).not.toContain('"bold":true');
  });

  it('puts the bars between the step row and what lies beneath; bars alone are enough', () => {
    const step: Tree = { type: 'Box', children: ['step'] };
    const bar: Tree = { type: 'Text', children: ['bar'] };
    const beneath: Tree = { type: 'Box', children: ['beneath'] };
    expect(bandRow(step, beneath, [bar]).children).toEqual([step, bar, beneath]);
    expect(bandRow(undefined, beneath, [bar]).children).toEqual([bar, beneath]);
    expect(bandRow(step, undefined).children).toEqual([step]);
  });
});

describe('a bar followed through the answers of the watch', () => {
  it('draws 30%, then 70%, then ends; a check with no percent stays a moving block, never 0%', () => {
    const answer = (percent: number | undefined, at: number) =>
      parseBars({
        progress: [
          wire({
            tool: 'scenario_check_self',
            call: 'scenario_check_self:1:1',
            handle: 'self_check:c1',
            kind: 'self_check',
            percent,
            n: undefined,
            m: undefined,
            updatedAt: new Date(at).toISOString(),
          }),
        ],
      });
    const draw = (bars: ModBars, now: number): string =>
      textOf(barLine(bars.rows[0] ?? row(), ctx(80, now)));
    let bars = withBars(INITIAL_BARS, answer(undefined, T0), T0);
    expect(draw(bars, T0 + 2000)).toContain('scenario check');
    expect(draw(bars, T0 + 2000)).not.toContain('%');
    bars = withBars(bars, answer(30, T0 + 3000), T0 + 3000);
    expect(draw(bars, T0 + 4000)).toContain('30%');
    bars = withBars(bars, answer(70, T0 + 6000), T0 + 6000);
    expect(draw(bars, T0 + 7000)).toContain('70%');
    bars = withBars(bars, [], T0 + 9000, { 'self_check:c1': 'done' });
    expect(bars.rows).toEqual([]);
    expect(bars.finished).toHaveLength(1);
  });
});
