// How far the self-checks of a call have come in plan steps: one scenario from 0 to k/n to the end, two
// scenarios summed, a repair round that is a stage and not a reset, and the text the progress says.

import { describe, expect, it } from 'vitest';

import type { CheckRun, CheckRunStep, SelfCheckState } from '../src/api/selfCheck.js';
import { renderSelfCheckProgress } from '../src/render/views/selfCheck.js';
import { checksProgress, scenarioSteps } from '../src/tools/scenario/selfCheckSteps.js';
import { createTranslator } from '../src/render/i18n/index.js';

const step = (index: number, result: CheckRunStep['result'], preflight = false): CheckRunStep => ({
  name: `step ${String(index)}`,
  group: null,
  planIndex: index,
  isPreflight: preflight,
  method: null,
  path: null,
  result,
  httpStatus: null,
  reason: null,
});

/** A run of `total` plan steps of which the first `answered` have an answer. */
const run = (total: number, answered: number, status: string | null = null): CheckRun => ({
  executionId: `run-${String(total)}-${String(answered)}`,
  version: 1,
  status,
  steps: Array.from({ length: total }, (_, i) => step(i, i < answered ? 'ok' : 'not_run')),
  stepsOmitted: 0,
});

const state = (status: string, runs: CheckRun[], repairs = 0): SelfCheckState => ({
  status,
  version: 1,
  executionIds: runs.map((r) => r.executionId),
  failure: null,
  notes: [],
  missingSlots: [],
  repairs: Array.from({ length: repairs }, (_, i) => ({
    round: i + 1,
    failure: null,
    changes: null,
    refused: null,
    refusedCode: null,
    refusedMessage: null,
    version: null,
    verdict: null,
  })),
  maxRepairRounds: 3,
  runs,
  startedAt: null,
  finishedAt: null,
});

const live = (s: SelfCheckState | null) => ({ state: s, final: false });
const ended = (s: SelfCheckState | null) => ({ state: s, final: true });

describe('scenarioSteps', () => {
  it('has no steps while no run lists them, then counts the answered ones of the plan', () => {
    expect(scenarioSteps(null)).toBeNull();
    expect(scenarioSteps(state('running', []))).toBeNull();
    expect(scenarioSteps(state('running', [run(10, 0)]))).toEqual({ done: 0, total: 10 });
    expect(scenarioSteps(state('running', [run(10, 4)]))).toEqual({ done: 4, total: 10 });
    expect(scenarioSteps(state('passed', [run(10, 10, 'passed')]))).toEqual({
      done: 10,
      total: 10,
    });
  });

  it('counts a step once, however many passes or preflights it has, and the steps left out of the list', () => {
    const looped = {
      ...run(3, 3),
      steps: [step(0, 'ok'), step(1, 'ok', true), step(1, 'ok'), step(1, 'ok'), step(2, 'not_run')],
      stepsOmitted: 5,
    };
    expect(scenarioSteps(state('running', [looped]))).toEqual({ done: 2, total: 8 });
  });

  it('keeps the steps of the earlier run while a repair starts the next one from its first step', () => {
    const first = run(10, 7, 'failed');
    expect(scenarioSteps(state('repairing', [first], 0))).toEqual({ done: 7, total: 10 });
    expect(scenarioSteps(state('running', [first, run(10, 0)], 1))).toEqual({ done: 7, total: 10 });
    expect(scenarioSteps(state('running', [first, run(10, 9)], 1))).toEqual({ done: 9, total: 10 });
  });
});

describe('checksProgress', () => {
  it('one scenario moves 0 → k/n → the end as its steps are answered', () => {
    const seen = [
      checksProgress([live(state('pending', []))]),
      checksProgress([live(state('running', [run(4, 0)]))]),
      checksProgress([live(state('running', [run(4, 1)]))]),
      checksProgress([live(state('running', [run(4, 3)]))]),
      checksProgress([ended(state('passed', [run(4, 4, 'passed')]))]),
    ];
    expect(seen.map((p) => p.steps)).toEqual([
      null,
      { done: 0, total: 4 },
      { done: 1, total: 4 },
      { done: 3, total: 4 },
      { done: 4, total: 4 },
    ]);
    expect(seen.map((p) => p.fraction)).toEqual([0, 0, 0.25, 0.75, 1]);
  });

  it('a check whose steps are all answered but not yet judged is not complete', () => {
    const p = checksProgress([live(state('running', [run(4, 4)]))]);
    expect(p.fraction).toBeLessThan(1);
    expect(p.fraction).toBeGreaterThan(0.9);
  });

  it('sums the steps of two scenarios; a scenario that lists none yet weighs the mean of the others', () => {
    const first = ended(state('passed', [run(6, 6, 'passed')]));
    expect(checksProgress([first, live(state('running', [run(2, 1)]))])).toEqual({
      steps: { done: 7, total: 8 },
      fraction: 7 / 8,
    });
    expect(checksProgress([first, live(state('pending', []))])).toEqual({
      steps: { done: 6, total: 6 },
      fraction: 0.5,
    });
    expect(checksProgress([live(state('running', [run(6, 3)])), live(null)]).fraction).toBe(3 / 12);
  });

  it('without any listed steps it is the share of ended checks, as before', () => {
    expect(checksProgress([ended(state('passed', [])), live(null)])).toEqual({
      steps: null,
      fraction: 0.5,
    });
  });

  it('a repair round does not take the percent back', () => {
    const first = run(10, 7, 'failed');
    const fractions = [
      checksProgress([live(state('running', [run(10, 7)]))]),
      checksProgress([live(state('repairing', [first]))]),
      checksProgress([live(state('running', [first, run(10, 0)], 1))]),
      checksProgress([live(state('running', [first, run(10, 5)], 1))]),
      checksProgress([live(state('running', [first, run(10, 9)], 1))]),
    ].map((p) => p.fraction);
    expect(fractions).toEqual([0.7, 0.7, 0.7, 0.7, 0.9]);
  });
});

describe('the text of the progress', () => {
  const t = createTranslator('en');
  it('says the steps, the stage and the repair round', () => {
    const line = (active: Parameters<typeof renderSelfCheckProgress>[0]['active'], total = 1) =>
      renderSelfCheckProgress(
        { environment: 'qa', done: 0, total, steps: { done: 9, total: 22 }, active },
        t,
      );
    expect(line([{ name: 'cart', phase: 'running', round: 0 }])).toBe(
      '9/22 steps · cart: checking · self-check · qa (default) · 1 user · one pass',
    );
    expect(line([{ name: 'cart', phase: 'repairing', round: 2 }])).toContain(
      'cart: AI repair, round 2',
    );
    expect(line([{ name: 'cart', phase: 'running', round: 1 }])).toContain(
      'cart: checking after repair 1',
    );
    expect(line([{ name: 'cart', phase: 'running', round: 0 }], 2)).toContain(
      '9/22 steps · 0/2 scenarios · cart: checking',
    );
  });
  it('without steps says the scenarios, in Polish too', () => {
    expect(
      renderSelfCheckProgress(
        {
          environment: null,
          done: 0,
          total: 1,
          steps: null,
          active: [{ name: 'koszyk', phase: 'repairing', round: 1 }],
        },
        createTranslator('pl'),
      ),
    ).toBe(
      '0/1 scenariuszy · koszyk: naprawa AI, runda 1 · self-check · 1 użytkownik · jedno przejście',
    );
  });
});
