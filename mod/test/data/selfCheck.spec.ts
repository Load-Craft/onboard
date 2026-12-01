// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The self-check view the next panel reads (src/data/selfCheck.ts, called by nothing yet except
// `parseSelfCheck`): the view the server writes (built here with the server's own builder, so the mod
// reads the shape the server writes), the sentence each state of a scenario names, the runs and the
// results of the last one.
import { describe, expect, it } from 'vitest';

import type {
  CheckRunStepView,
  ScenarioCheck,
} from '../../../mcp/src/render/views/selfCheckChain.js';
import { buildSelfCheckView } from '../../../mcp/src/tools/selfCheckStateView.js';
import {
  checkState,
  currentRun,
  earlierRuns,
  failedStep,
  parseSelfCheck,
  runResults,
  withSelfCheck,
  type SelfCheckFacts,
} from '../../src/data/selfCheck.js';
import { EMPTY_PROJECT } from '../../src/data/project.js';

const FIRST = '5d0c2a7e-9b13-4f68-a1d4-8e3b7c6f0a29';
const SECOND = '7a1f3c9e-2b4d-4e6f-8a0c-1d3e5f7a9b2c';
const SECRET_WORDS = 'card 4111 1111 1111 1111 of the customer';

function step(
  name: string,
  result: CheckRunStepView['result'] = 'ok',
  extra: Partial<CheckRunStepView> = {},
): CheckRunStepView {
  return {
    name,
    group: null,
    planIndex: 0,
    isPreflight: false,
    method: 'POST',
    path: `/api/${name}`,
    result,
    httpStatus: result === 'ok' ? 200 : null,
    reason: null,
    ...extra,
  };
}

const numbered = (steps: readonly CheckRunStepView[]): CheckRunStepView[] =>
  steps.map((item, index) => ({ ...item, planIndex: index }));

const FAILED_RUN = numbered([
  step('login'),
  step('pay', 'failed', { httpStatus: 403, reason: `HTTP 403 Forbidden ${SECRET_WORDS}` }),
  step('confirm', 'not_run', { httpStatus: null }),
]);
const PASSED_RUN = numbered([step('login'), step('pay'), step('confirm')]);

function check(fields: Partial<ScenarioCheck>): ScenarioCheck {
  return {
    name: 'checkout',
    status: 'running',
    steps: [],
    requests: 0,
    responseMs: 0,
    failure: null,
    notes: [],
    missingSlots: [],
    repairs: [],
    maxRepairRounds: 2,
    ...fields,
  };
}

const run = (
  executionId: string,
  version: number,
  status: string | null,
  steps: readonly CheckRunStepView[],
  stepsOmitted = 0,
) => ({ executionId, version, status, steps, stepsOmitted });

const repaired = (round: number, version: number) => ({
  round,
  changes: 'added a header',
  refused: null,
  refusedMessage: null,
  refusedCode: null,
  version,
  verdict: null,
});
const FAILURE = { request: 'pay', message: 'HTTP 403 Forbidden', httpStatus: 403, goalUrl: null };

/** The facts the mod reads from the progress answer, for checks as the server's view builder writes them. */
function facts(checks: readonly ScenarioCheck[], started = 1, version = 1): SelfCheckFacts {
  const view = buildSelfCheckView(
    'perf',
    checks.map((item, index) => ({
      id: `s-${String(index)}`,
      check: item,
      version,
      startedAt: null,
      finishedAt: null,
      started,
    })),
  );
  const read = parseSelfCheck({
    progress: [],
    ended: [],
    asOf: '2026-11-22T10:22:30.000Z',
    selfCheck: { key: 'sc-0123456789ab', savedAt: '2026-11-22T10:22:29.000Z', ...view },
  });
  if (read === undefined) throw new Error('the view did not parse');
  return read;
}

const scenarioOf = (checks: readonly ScenarioCheck[], started = 1, version = 1) => {
  const [first] = facts(checks, started, version).scenarios;
  if (first === undefined) throw new Error('no scenario');
  return first;
};

describe('the sentence of a scenario', () => {
  it('names the state by a key and its values', () => {
    expect(checkState(scenarioOf([check({ status: 'pending' })], 0)).key).toBe(
      'check.state.queued',
    );
    expect(checkState(scenarioOf([check({ status: 'running' })])).key).toBe('check.state.running');
    const repairing = checkState(
      scenarioOf([
        check({
          status: 'repairing',
          failure: FAILURE,
          runs: [run(FIRST, 1, 'failed', FAILED_RUN)],
        }),
      ]),
    );
    expect(repairing).toMatchObject({
      key: 'check.state.repairing',
      tone: 'warning',
      params: { step: 2, http: ' (403)', round: 1, limit: 2 },
    });
    const passed = scenarioOf([
      check({ status: 'passed', runs: [run(FIRST, 1, 'passed', PASSED_RUN)] }),
    ]);
    expect(checkState(passed)).toMatchObject({ key: 'check.state.passed', tone: 'success' });
    const failed = scenarioOf([
      check({ status: 'failed', failure: FAILURE, runs: [run(FIRST, 1, 'failed', FAILED_RUN)] }),
    ]);
    expect(checkState(failed)).toMatchObject({ key: 'check.state.failedStep', tone: 'error' });
  });

  it('an unknown end names its status as a plain word', () => {
    expect(checkState(scenarioOf([check({ status: 'brand_new' })])).key).toBe('check.state.ended');
  });
});

describe('the runs of a scenario', () => {
  const twice = () =>
    scenarioOf(
      [
        check({
          status: 'running',
          runs: [run(FIRST, 1, 'failed', FAILED_RUN), run(SECOND, 2, null, [])],
          repairs: [repaired(1, 2)],
        }),
      ],
      2,
      2,
    );

  it('the run under way is the last; the ones before it are the history', () => {
    const scenario = twice();
    expect(currentRun(scenario)?.run).toBe(2);
    expect(earlierRuns(scenario).map((item) => item.run)).toEqual([1]);
  });

  it('the number and the status of the step that failed', () => {
    const failed = scenarioOf([
      check({ status: 'failed', failure: FAILURE, runs: [run(FIRST, 1, 'failed', FAILED_RUN)] }),
    ]);
    expect(failedStep(failed)).toEqual({ step: 2, http: 403 });
  });

  it('the results of a run line up with the steps of the view', () => {
    const scenario = scenarioOf([
      check({ status: 'failed', failure: FAILURE, runs: [run(FIRST, 1, 'failed', FAILED_RUN)] }),
    ]);
    const [only] = scenario.runs;
    if (only === undefined) throw new Error('no run');
    expect(runResults(scenario, only).map((result) => result?.result)).toEqual([
      'ok',
      'failed',
      'skipped',
    ]);
  });
});

describe('the data the mod reads', () => {
  it('an answer without a view, or a view of another shape, gives none', () => {
    expect(parseSelfCheck({ progress: [], ended: [], asOf: 'x' })).toBeUndefined();
    expect(
      parseSelfCheck({ selfCheck: { key: 'k', savedAt: 'x', scenarios: 'no' } }),
    ).toBeUndefined();
    expect(parseSelfCheck(undefined)).toBeUndefined();
  });

  it('keeps at most 20 scenarios and 60 steps a scenario', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      id: `s${String(index)}`,
      name: `n${String(index)}`,
      status: 'passed',
      run: 1,
      steps: Array.from({ length: 80 }, (__, at) => ({ name: `st${String(at)}`, result: 'ok' })),
      moreSteps: 0,
      runs: [],
      repairs: [],
      repairLimit: 2,
    }));
    const read = parseSelfCheck({ selfCheck: { key: 'k', savedAt: 'x', scenarios: many } });
    expect(read?.scenarios).toHaveLength(20);
    expect(read?.scenarios[0]?.steps).toHaveLength(60);
  });
});

describe('the view from a snapshot of the operation', () => {
  const at = (savedAt: string, status: string): SelfCheckFacts => ({
    ...facts([check({ status })]),
    savedAt,
  });
  it('a snapshot carries the view, read like the one of the state file', () => {
    const read = parseSelfCheck({
      operation: 'self_check:sc-0123456789ab',
      kind: 'self_check',
      elapsed_s: 120,
      selfCheck: { key: 'sc-0123456789ab', savedAt: '2026-11-22T10:30:00.000Z', scenarios: [] },
    });
    expect(read?.key).toBe('sc-0123456789ab');
  });

  it('an older view of the same check never replaces a newer one, and the same one read again changes nothing', () => {
    const newer = withSelfCheck(EMPTY_PROJECT, at('2026-11-22T10:30:00.000Z', 'repairing'));
    expect(withSelfCheck(newer, at('2026-11-22T10:29:00.000Z', 'running'))).toBe(newer);
    expect(withSelfCheck(newer, at('2026-11-22T10:31:00.000Z', 'repairing'))).toBe(newer);
    const moved = withSelfCheck(newer, at('2026-11-22T10:31:00.000Z', 'failed'));
    expect(moved.selfCheck?.scenarios[0]?.status).toBe('failed');
  });
});
