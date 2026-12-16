// Vitest file (*.spec.ts: see series.spec.ts).
import { describe, expect, it } from 'vitest';

import { FINISHED_MS } from '../src/bars.js';
import {
  ALERT_CODES,
  FAILURES_TO_ALERT,
  FLASH_MS,
  READY_HINTS,
  SETUP_HINTS,
  bandMode,
  type Mode,
  type ModeInput,
} from '../src/band/mode.js';
import {
  INITIAL_BARS,
  INITIAL_STATE,
  type BarRow,
  type ModBars,
  type ModState,
} from '../src/state/types.js';
import type { OperationSnapshot } from '../src/view/status.js';

const NOW = Date.parse('2026-12-01T10:00:00.000Z');

const state = (over: Partial<ModState> = {}): ModState => ({
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  environment: { name: 'staging', protected: false },
  step: 6,
  isStale: false,
  hint: 'all_done',
  ...over,
});

const row = (over: Partial<BarRow> = {}): BarRow => ({
  call: 'scenario_generate:1:1',
  handle: 'scenario_generation:g1',
  kind: 'scenario_generation',
  tool: 'scenario_generate',
  stage: 'scenario 2/3',
  percent: 50,
  startedAt: NOW - 60_000,
  updatedAt: NOW - 1000,
  open: true,
  ...over,
});

const testRow = (over: Partial<BarRow> = {}): BarRow =>
  row({
    call: 'run_start:1:1',
    handle: 'test_run:e-1',
    kind: 'test_run',
    tool: 'run_start',
    ...over,
  });

const snapshot = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
  operation: 'test_run:e-1',
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 130,
  load_elapsed_s: 130,
  planned_s: 300,
  ...over,
});

const bars = (rows: BarRow[] = [], finished: ModBars['finished'] = []): ModBars => ({
  rows,
  finished,
});

const input = (over: Partial<ModeInput> = {}): ModeInput => ({
  state: state(),
  bars: INITIAL_BARS,
  ...over,
});

const kind = (over: Partial<ModeInput> = {}, now = NOW): Mode['kind'] =>
  bandMode(input(over), now).kind;

const alertInput: Partial<ModeInput> = { connection: { code: 'network_error', failures: 0 } };
const decisionInput: Partial<ModeInput> = {
  snapshot: snapshot({ needs_user: 'confirm 3 fields' }),
};
const testInput: Partial<ModeInput> = { snapshot: snapshot() };
const operationInput: Partial<ModeInput> = { bars: bars([row()]) };
const flashInput: Partial<ModeInput> = {
  bars: bars([], [{ row: row(), until: NOW, end: 'done' }]),
};
const setupInput: Partial<ModeInput> = { state: state({ hint: 'no_flows' }) };

describe('bandMode: every row of the table of modes', () => {
  it('0 hidden: stale state before the first read, or a surface that does not draw the band', () => {
    expect(kind({ state: INITIAL_STATE })).toBe('hidden');
    expect(kind({ suppressed: true })).toBe('hidden');
  });

  it('1 alert: a connection or access code from a tool result, mode shared by the three bands', () => {
    const mode = bandMode(input(alertInput), NOW);
    expect(mode).toMatchObject({ kind: 'alert', code: 'network_error', band: 'common' });
    for (const code of ALERT_CODES) {
      expect(kind({ connection: { code, failures: 0 } })).toBe('alert');
    }
  });

  it('1 alert: not for the codes the model speaks of in the chat', () => {
    for (const code of ['target_unreachable', 'invalid_argument', 'not_found', 'conflict']) {
      expect(kind({ connection: { code, failures: 0 } })).not.toBe('alert');
    }
  });

  it('2 decision: the operation waits for the user, or the mod waits in its own ask', () => {
    const waiting = bandMode(input(decisionInput), NOW);
    expect(waiting).toMatchObject({ kind: 'decision', band: 'active', text: 'confirm 3 fields' });
    expect(kind({ askOpen: true })).toBe('decision');
  });

  it('3 test: a test run in a phase that is not final', () => {
    expect(bandMode(input(testInput), NOW)).toMatchObject({ kind: 'test', band: 'active' });
    expect(kind({ snapshot: snapshot({ phase: 'building' }) })).toBe('test');
    expect(kind({ snapshot: snapshot({ phase: 'pending' }) })).toBe('test');
  });

  it('3 test: also when only a bar or the state knows of the test', () => {
    expect(kind({ bars: bars([testRow()]) })).toBe('test');
    expect(
      kind({
        state: state({
          operation: {
            handle: 'test_run:e-1',
            kind: 'test_run',
            tool: 'run_start',
            startedAt: NOW,
          },
        }),
      }),
    ).toBe('test');
  });

  it('3 test ends: a final phase or an operation given up is not a test in progress', () => {
    for (const phase of ['completed', 'failed', 'cancelled', 'abandoned']) {
      expect(kind({ snapshot: snapshot({ phase }) })).not.toBe('test');
    }
  });

  it('4 operation: another open bar, or an operation of another kind in the state', () => {
    expect(bandMode(input(operationInput), NOW)).toMatchObject({
      kind: 'operation',
      band: 'active',
    });
    expect(
      kind({
        state: state({
          operation: {
            handle: 'flow_generation:f1',
            kind: 'flow_generation',
            tool: '',
            startedAt: NOW,
          },
        }),
      }),
    ).toBe('operation');
  });

  it('4 operation: a bar no call waits for any more is not an operation in progress', () => {
    expect(kind({ bars: bars([row({ open: false })]) })).toBe('idle');
  });

  it('5 flash: an operation that ended a moment ago', () => {
    expect(bandMode(input(flashInput), NOW)).toMatchObject({ kind: 'flash', band: 'active' });
  });

  it('6 setup: the project is not ready', () => {
    expect(bandMode(input(setupInput), NOW)).toMatchObject({ kind: 'setup', band: 'setup' });
  });

  it('7 idle: the project is ready and nothing goes on', () => {
    expect(bandMode(input(), NOW)).toMatchObject({ kind: 'idle', band: 'idle' });
  });
});

describe('bandMode: priorities, pair by pair', () => {
  const order: readonly [string, Partial<ModeInput>][] = [
    ['alert', alertInput],
    ['decision', decisionInput],
    ['test', testInput],
    ['operation', operationInput],
    ['flash', flashInput],
    ['setup', setupInput],
  ];
  const combine = (...parts: Partial<ModeInput>[]): Partial<ModeInput> =>
    Object.assign({}, ...parts) as Partial<ModeInput>;

  for (const [i, [higher, high]] of order.entries()) {
    for (const [lower, low] of order.slice(i + 1)) {
      it(`${higher} beats ${lower}`, () => {
        // The state of the setup input goes first, so that `high` can put its own state back.
        const mixed = combine(setupInput, low, high);
        expect(bandMode(input(mixed), NOW).kind).toBe(higher);
      });
    }
  }

  it('an alert shows even while the state was never read (the server down from the start); a surface with no band hides it', () => {
    expect(kind({ ...alertInput, state: INITIAL_STATE })).toBe('alert');
    expect(kind({ connection: { failures: 2 }, state: INITIAL_STATE })).toBe('alert');
    expect(kind({ ...alertInput, suppressed: true })).toBe('hidden');
    expect(kind({ state: INITIAL_STATE })).toBe('hidden');
  });

  it('a question that waits for the user is shown even before the first read', () => {
    expect(kind({ state: INITIAL_STATE, askOpen: true })).toBe('decision');
    expect(kind({ state: INITIAL_STATE, askOpen: true, suppressed: true })).toBe('hidden');
  });

  it('alert beats idle too', () => {
    expect(kind(alertInput)).toBe('alert');
  });
});

describe('bandMode: +n (what else is going on)', () => {
  it('counts the other operations behind the one it shows', () => {
    const mode = bandMode(
      input({
        snapshot: snapshot(),
        bars: bars([row(), row({ call: 'x:2', handle: 'flow_generation:f1' })]),
      }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'test', more: 2 });
  });

  it('a decision comes first and the test behind it is +1', () => {
    const mode = bandMode(
      input({ snapshot: snapshot({ needs_user: 'confirm' }), bars: bars([row()]) }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'decision', more: 1 });
  });

  it('is zero for a single operation', () => {
    expect(bandMode(input(operationInput), NOW)).toMatchObject({ more: 0 });
  });

  it('the test of the snapshot and its own bar are one operation', () => {
    const mode = bandMode(input({ snapshot: snapshot(), bars: bars([testRow()]) }), NOW);
    expect(mode).toMatchObject({ kind: 'test', more: 0 });
  });
});

describe('bandMode: decision for any operation that waits for the user', () => {
  const waitingRow = (over: Partial<BarRow> = {}): BarRow =>
    row({ status: 'waiting_user', label: 'Checkout', ...over });

  it('a scenario generation in waiting_user is the decision, worded with its label', () => {
    const mode = bandMode(input({ bars: bars([waitingRow()]) }), NOW);
    expect(mode).toMatchObject({ kind: 'decision', band: 'active', text: 'Checkout', more: 0 });
  });

  it('a running row is not a decision', () => {
    expect(kind({ bars: bars([row({ status: 'running', label: 'Checkout' })]) })).toBe('operation');
  });

  it('a waiting operation of the state (the status block) is a decision, with or without a bar', () => {
    const operation = {
      handle: 'scenario_generation:g1',
      kind: 'scenario_generation',
      tool: '',
      startedAt: NOW - 1000,
      status: 'waiting_user' as const,
      label: 'Checkout',
    };
    const mode = bandMode(input({ state: state({ operation }) }), NOW);
    expect(mode).toMatchObject({ kind: 'decision', text: 'Checkout', more: 0 });
    // The same operation as a bar and as the state's is one operation, not two.
    const both = bandMode(input({ state: state({ operation }), bars: bars([waitingRow()]) }), NOW);
    expect(both).toMatchObject({ kind: 'decision', more: 0 });
  });

  it('beats a test that does not ask: the test is the +1', () => {
    const mode = bandMode(
      input({ snapshot: snapshot(), bars: bars([testRow(), waitingRow()]) }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'decision', text: 'Checkout', more: 1 });
  });

  it('two waiting operations show one decision and +1', () => {
    const mode = bandMode(
      input({
        bars: bars([
          waitingRow(),
          waitingRow({
            call: 'flows_generate:2:1',
            handle: 'flow_generation:f1',
            kind: 'flow_generation',
            label: 'Orders',
          }),
        ]),
      }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'decision', text: 'Checkout', more: 1 });
  });

  it('waiting operations of the status block that no bar lists count as well', () => {
    const waiting = [
      { handle: 'scenario_generation:g1', kind: 'scenario_generation', label: 'Checkout' },
      { handle: 'flow_generation:f1', kind: 'flow_generation', label: 'Orders' },
    ];
    const mode = bandMode(input({ state: state({ waiting }) }), NOW);
    expect(mode).toMatchObject({ kind: 'decision', text: 'Checkout', more: 1 });
  });

  it('the request of the tracked operation (needs_user) is the text, the label only otherwise', () => {
    const mode = bandMode(
      input({
        snapshot: snapshot({ needs_user: 'confirm 3 fields' }),
        bars: bars([testRow({ status: 'waiting_user' }), waitingRow()]),
      }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'decision', text: 'confirm 3 fields', more: 1 });
  });

  it('a waiting row without a label is a decision without a text', () => {
    const mode = bandMode(input({ bars: bars([row({ status: 'waiting_user' })]) }), NOW);
    expect(mode.kind).toBe('decision');
    expect('text' in mode).toBe(false);
  });

  it('a waiting test is one operation: the decision, and not a test row beside it', () => {
    const mode = bandMode(
      input({
        snapshot: snapshot(),
        bars: bars([testRow({ status: 'waiting_user', label: 'Run' })]),
      }),
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'decision', more: 0 });
  });

  it('a waiting operation that is over (listed in the ended handles) is no decision', () => {
    const operation = {
      handle: 'scenario_generation:g1',
      kind: 'scenario_generation',
      tool: '',
      startedAt: NOW - 1000,
      status: 'waiting_user' as const,
    };
    expect(kind({ state: state({ operation, ended: ['scenario_generation:g1'] }) })).not.toBe(
      'decision',
    );
  });
});

describe('bandMode: flash', () => {
  const endedAt = NOW - 1000;
  const finished = (at: number): ModBars['finished'] => [
    { row: row(), until: at + FINISHED_MS, end: 'done' },
  ];

  it('lasts FLASH_MS (15 s) from the end, longer than a bar stays finished', () => {
    expect(FLASH_MS).toBe(15_000);
    expect(kind({ bars: bars([], finished(endedAt)) }, endedAt + FLASH_MS - 1)).toBe('flash');
    expect(kind({ bars: bars([], finished(endedAt)) }, endedAt + FLASH_MS)).toBe('idle');
  });

  it('is cut short by a mode of the priorities above it', () => {
    const base: Partial<ModeInput> = { bars: bars([], finished(endedAt)) };
    expect(kind({ ...base, ...operationInput, bars: bars([row()], finished(endedAt)) })).toBe(
      'operation',
    );
    expect(kind({ ...base, ...alertInput })).toBe('alert');
  });

  it('is fed by a recorded end as well, once the bar itself is gone', () => {
    const ended = [{ at: NOW - 10_000, test: true, end: 'failed' as const }];
    expect(bandMode(input({ ended }), NOW)).toMatchObject({
      kind: 'flash',
      test: true,
      end: 'failed',
    });
    expect(kind({ ended }, NOW + 6000)).toBe('idle');
  });

  it('carries everything known of the end, the facts of two records of one end joined', () => {
    const handle = 'test_run:r1';
    const bar = { row: row({ handle, kind: 'test_run', tool: 'run_start' }), until: NOW + 5000 };
    const ended = [
      { at: NOW - 1000, test: true, end: 'done' as const, handle, run: 'e-7c41a2d9', p95Ms: 412 },
    ];
    const mode = bandMode(input({ bars: bars([], [{ ...bar, end: 'done' }]), ended }), NOW);
    expect(mode).toMatchObject({
      kind: 'flash',
      recent: { handle, run: 'e-7c41a2d9', p95Ms: 412, end: 'done', test: true },
    });
  });

  it('after it expires the band falls back to setup or idle by readiness', () => {
    const late = endedAt + FLASH_MS + 1;
    expect(kind({ bars: bars([], finished(endedAt)) }, late)).toBe('idle');
    expect(
      kind({ bars: bars([], finished(endedAt)), state: state({ hint: 'no_flows' }) }, late),
    ).toBe('setup');
  });
});

describe('bandMode: alert from failed reads', () => {
  it('needs two failures in a row', () => {
    expect(FAILURES_TO_ALERT).toBe(2);
    expect(kind({ connection: { failures: 1 } })).toBe('idle');
    expect(bandMode(input({ connection: { failures: 2 } }), NOW)).toMatchObject({
      kind: 'alert',
      failures: 2,
    });
    expect(kind({ connection: { failures: 5 } })).toBe('alert');
  });

  it('ends with the first success (failures back to 0, no code)', () => {
    expect(kind({ connection: { failures: 0 } })).toBe('idle');
    expect(kind({ connection: { failures: 0 }, state: state({ hint: 'no_flows' }) })).toBe('setup');
    expect(kind({})).toBe('idle');
  });
});

describe('bandMode: readiness is the word of the server, next.hint, and only that', () => {
  const hints: readonly [string, boolean][] = [
    ['unbound', false],
    ['setup_incomplete', false],
    ['no_flows', false],
    ['no_compositions', false],
    ['composition_drifted', true],
    ['needs_data', true],
    ['no_runs', true],
    ['no_analysis', true],
    ['passed_no_diagnosis', true],
    ['analysis_done', false],
    ['all_done', true],
  ];

  it.each(hints)('%s: ready = %s', (hint, ready) => {
    expect(kind({ state: state({ hint }) })).toBe(ready ? 'idle' : 'setup');
  });

  it('covers the eleven hints of the server, each in exactly one list; analysis_done is setup, not ready', () => {
    expect(hints.map(([hint]) => hint).sort()).toEqual([...READY_HINTS, ...SETUP_HINTS].sort());
    expect(READY_HINTS.filter((hint) => SETUP_HINTS.includes(hint))).toEqual([]);
  });

  it('is not guessed from the steps or the counts: no hint, no readiness', () => {
    const noHint = state({ done: [1, 2, 3, 4, 5, 6, 7, 8], step: 8 });
    delete (noHint as { hint?: string }).hint;
    expect(kind({ state: noHint })).toBe('setup');
    expect(kind({ state: state({ hint: 'something_new' }) })).toBe('setup');
  });
});
