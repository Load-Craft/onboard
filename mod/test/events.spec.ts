// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// What the mod says in one line when something ends (src/events.ts): the end of a test with the verdict
// of its SLA when the status gave one, an operation that failed, a self-check that passed. The text is
// masked like every text the mod shows, one line, bounded; an event has a key, so that it is told once.
import { describe, expect, it } from 'vitest';

import {
  checksPassed,
  operationFailed,
  shortLink,
  testEnded,
  type CheckMemory,
} from '../src/events.js';
import type { SelfCheckFacts } from '../src/data/selfCheck.js';
import type { BarRow } from '../src/state/types.js';
import type { OperationSnapshot } from '../src/view/status.js';

const CANARY = 'CANARY-SECRET-7f3a';
const LIVE =
  'https://app.loadcraft.example/projects/0b1c2d3e-0000-4000-8000-000000000001/gatling/executions/e-7c41a2d9/live?token=abc';

const snapshot = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
  operation: 'test_run:e1',
  kind: 'test_run',
  phase: 'completed',
  elapsed_s: 300,
  load_elapsed_s: 295,
  planned_s: 300,
  live: { rps: 186, p95_ms: 412, error_pct: 0.3 },
  run: 'e-7c41a2d9',
  live_url: LIVE,
  ...over,
});

describe('the end of a test', () => {
  it('SLA met: the line has the run, the verdict, the numbers and a short link', () => {
    const event = testEnded(snapshot(), 'sla_passed', 'en');
    expect(event?.line).toBe(
      'LoadCraft · test e-7c41a2d9 finished · SLA met · p95 412 ms · 0.3% errors · app.loadcraft.example/…/live',
    );
    expect(event?.toast).toBe('test e-7c41a2d9 finished · SLA met');
    expect(event?.key).toBe('end:test_run:e1');
  });

  it('SLA not met, in Polish', () => {
    const event = testEnded(snapshot(), 'sla_failed', 'pl');
    expect(event?.line).toContain(
      'test e-7c41a2d9 zakończony · SLA niespełnione · p95 412 ms · 0,3% błędów',
    );
    expect(event?.toast).toBe('test e-7c41a2d9 zakończony · SLA niespełnione');
  });

  it('no verdict (the status did not list the run, or it says no more than "ended"): the test only ended', () => {
    for (const verdict of [undefined, 'sla_not_judged', 'cancelled', 7 as unknown as string]) {
      const event = testEnded(snapshot(), verdict, 'en');
      expect(event?.line).not.toContain('SLA');
      expect(event?.line).toContain('test e-7c41a2d9 finished');
    }
  });

  it('a test that failed says why, a test that was stopped says after how long and that the results are kept', () => {
    const failed = testEnded(
      snapshot({ phase: 'failed', reason: 'target unreachable' }),
      'sla_passed',
      'en',
    );
    expect(failed?.line).toContain('test e-7c41a2d9 failed: target unreachable');
    expect(failed?.line).not.toContain('SLA');
    const stopped = testEnded(
      snapshot({ phase: 'cancelled', load_elapsed_s: 134 }),
      undefined,
      'pl',
    );
    expect(stopped?.line).toContain(
      'test e-7c41a2d9 zatrzymany po 2:14 · wyniki do tej chwili zapisane',
    );
  });

  it('is nothing for a test still running, and for an operation of another kind', () => {
    expect(testEnded(snapshot({ phase: 'running' }), undefined, 'en')).toBeUndefined();
    expect(testEnded(snapshot({ kind: 'analysis' }), undefined, 'en')).toBeUndefined();
  });

  it('a link that is no link is left out; a link loses its query', () => {
    expect(
      testEnded(snapshot({ live_url: 'http://app.example/x' }), undefined, 'en')?.line,
    ).not.toContain('app.example');
    expect(shortLink(LIVE)).toBe('app.loadcraft.example/…/live');
    expect(shortLink('https://app.example')).toBe('app.example');
    expect(shortLink('javascript:alert(1)')).toBeUndefined();
    expect(shortLink(undefined)).toBeUndefined();
    expect(testEnded(snapshot(), undefined, 'en')?.line).not.toContain('token=');
  });

  it('every text from the server is masked and on one line', () => {
    const event = testEnded(
      snapshot({
        phase: 'failed',
        reason: `login failed\nWith token=${CANARY}\u001b]8;;http://evil\u0007 end`,
      }),
      undefined,
      'en',
    );
    expect(event?.line).not.toContain('\n');
    expect(event?.line).not.toContain('\u001b');
    expect(event?.line).not.toContain('evil');
    expect(event?.line).not.toContain(CANARY);
  });
});

const row = (over: Partial<BarRow> = {}): BarRow => ({
  call: 'scenario_generate:1:1',
  handle: 'scenario_generation:g1',
  kind: 'scenario_generation',
  tool: 'scenario_generate',
  stage: 'scenario 2/3 · Cart: backend answered 502',
  startedAt: 0,
  updatedAt: 1,
  open: true,
  ...over,
});

const { handle: _handle, ...withoutHandle } = row();

describe('an operation that failed', () => {
  it('says what it was and the stage it reached; only a failure is told', () => {
    const event = operationFailed(row(), 'failed', 'en');
    expect(event?.line).toBe(
      'LoadCraft · failed: scenario generation · scenario 2/3 · Cart: backend answered 502',
    );
    expect(event?.key).toBe('failed:scenario_generation:g1');
    expect(operationFailed(row(), 'done', 'en')).toBeUndefined();
    expect(operationFailed(row(), 'cancelled', 'en')).toBeUndefined();
    expect(operationFailed(row(), undefined, 'en')).toBeUndefined();
  });

  it('Polish, a row with no operation (keyed by its call), and a stage that is hostile', () => {
    expect(operationFailed(withoutHandle, 'failed', 'pl')?.key).toBe(
      'failed:scenario_generate:1:1',
    );
    expect(operationFailed(row(), 'failed', 'pl')?.line).toContain(
      'nie udało się: generowanie scenariuszy',
    );
    const hostile = operationFailed(row({ stage: `a\nb token=${CANARY}` }), 'failed', 'en');
    expect(hostile?.line).not.toContain('\n');
    expect(hostile?.line).not.toContain(CANARY);
  });
});

const view = (
  status: string,
  extra: Partial<SelfCheckFacts['scenarios'][number]> = {},
): SelfCheckFacts => ({
  key: 'sc-1',
  savedAt: '2026-11-22T10:22:29.000Z',
  scenarios: [
    {
      id: 's-0',
      name: 'checkout-mix',
      status,
      run: 2,
      steps: [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }],
      moreSteps: 0,
      runs: [
        {
          run: 2,
          results: [0, 1, 2, 3].map((step) => ({ step, result: 'ok' as const })),
        },
      ],
      repairs: [],
      repairLimit: 2,
      ...extra,
    },
  ],
});

describe('a self-check that passed', () => {
  const none: CheckMemory = new Map();

  it('a scenario seen under way and now passed is told once, with its steps and its attempt', () => {
    const under = checksPassed(none, view('running'), 'en');
    expect(under.events).toEqual([]);
    const passed = checksPassed(under.memory, view('passed'), 'en');
    expect(passed.events).toHaveLength(1);
    expect(passed.events[0]?.line).toBe(
      'LoadCraft · self-check checkout-mix: passed · 4/4 steps, attempt 2',
    );
    const again = checksPassed(passed.memory, view('passed'), 'en');
    expect(again.events).toEqual([]);
  });

  it('after a repair it says so, in Polish too', () => {
    const under = checksPassed(none, view('repairing'), 'pl');
    const passed = checksPassed(under.memory, view('passed_after_repair'), 'pl');
    expect(passed.events[0]?.line).toBe(
      'LoadCraft · self-check checkout-mix: zaliczony po naprawie · 4/4 kroków, próba 2',
    );
  });

  it('a view that was over when it was first read is history, not news; a failed one is not a pass', () => {
    expect(checksPassed(none, view('passed'), 'en').events).toEqual([]);
    const under = checksPassed(none, view('running'), 'en');
    expect(checksPassed(under.memory, view('failed'), 'en').events).toEqual([]);
  });

  it('the name of a scenario is masked and on one line', () => {
    const under = checksPassed(none, view('running', { name: `a\nb token=${CANARY}` }), 'en');
    const passed = checksPassed(
      under.memory,
      view('passed', { name: `a\nb token=${CANARY}` }),
      'en',
    );
    expect(passed.events[0]?.line).not.toContain('\n');
    expect(passed.events[0]?.line).not.toContain(CANARY);
  });
});
