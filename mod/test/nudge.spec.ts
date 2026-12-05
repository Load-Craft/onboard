// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The nudges of the idle band: one table, the first row whose data are all there wins, no data
// is no nudge, and the one that proposes another environment never proposes a protected one.
import { describe, expect, it } from 'vitest';

import {
  BASELINE_WORSE_ERROR_PP,
  BASELINE_WORSE_P95_PCT,
  NUDGES,
  pickNudge,
  STALE_DAYS,
} from '../src/band/nudge.js';
import { INITIAL_STATE } from '../src/state/types.js';
import { DAY, idleState, NOW, type IdleOptions } from './idleStatus.js';

const pick = (options: IdleOptions, now: number = NOW) => pickNudge(idleState(options), now);
const passed = { verdict: 'sla_passed', ago: DAY, environment: 'staging', p95: 400 };
const QUIET: IdleOptions = {
  runs: [passed],
  lastRun: { baseline: 'set', p95_delta_pct: 2, error_delta_pp: 0 },
  environments: [{ name: 'staging', active: true }],
};

describe('the table', () => {
  it('has the seven rows of the design in the order of their priority', () => {
    expect(NUDGES.map((row) => row.id)).toEqual([
      'firstTest',
      'worseThanBaseline',
      'oldDocs',
      'noBaseline',
      'stale',
      'otherEnvironment',
      'oneScenario',
    ]);
  });

  it('keeps the limits the owner chose', () => {
    expect(BASELINE_WORSE_P95_PCT).toBe(10);
    expect(BASELINE_WORSE_ERROR_PP).toBe(1);
    expect(STALE_DAYS).toBe(7);
  });
});

describe('each row, with the data it needs', () => {
  it('1: ready with no runs asks for the first test', () => {
    expect(pick({ hint: 'no_runs', runs: [] })).toMatchObject({
      id: 'firstTest',
      phrase: 'band.nudge.firstTest.phrase',
    });
  });

  it('2: a run slower than the baseline by 10 % or more proposes the comparison', () => {
    const nudge = pick({
      ...QUIET,
      lastRun: { baseline: 'set', p95_delta_pct: 23.4, error_delta_pp: 0 },
    });
    expect(nudge).toMatchObject({
      id: 'worseThanBaseline',
      lead: 'band.nudge.worseThanBaseline.leadP95',
      phrase: 'band.nudge.worseThanBaseline.phrase',
      params: { pct: '+23' },
    });
  });

  it('2: the same for one percentage point more errors, saying errors', () => {
    const nudge = pick({
      ...QUIET,
      lastRun: { baseline: 'set', p95_delta_pct: 1, error_delta_pp: 1.5 },
    });
    expect(nudge).toMatchObject({
      id: 'worseThanBaseline',
      lead: 'band.nudge.worseThanBaseline.leadErrors',
      params: { pp: '+1.5' },
    });
  });

  it('2: just under the limits is not worse', () => {
    expect(
      pick({ ...QUIET, lastRun: { baseline: 'set', p95_delta_pct: 9.9, error_delta_pp: 0.9 } }),
    ).toBeUndefined();
    expect(
      pick({ ...QUIET, lastRun: { baseline: 'set', p95_delta_pct: 10, error_delta_pp: 0 } })?.id,
    ).toBe('worseThanBaseline');
  });

  it('3: documentation that changed after the flows proposes the update', () => {
    expect(pick({ ...QUIET, oldDocs: { flows: ['a'], more: 0 } })).toMatchObject({
      id: 'oldDocs',
      lead: 'band.nudge.oldDocs.lead',
      phrase: 'band.nudge.oldDocs.phrase',
    });
  });

  it('4: a passed run with no baseline proposes to set one', () => {
    expect(pick({ ...QUIET, lastRun: { baseline: 'none' } })).toMatchObject({
      id: 'noBaseline',
      phrase: 'band.nudge.noBaseline.phrase',
    });
  });

  it('4: not for a run that did not pass, nor when the status does not tell about the baseline', () => {
    expect(
      pick({
        ...QUIET,
        runs: [{ ...passed, verdict: 'sla_failed' }],
        lastRun: { baseline: 'none' },
      }),
    ).toBeUndefined();
    const { lastRun: _lastRun, ...unknown } = QUIET;
    expect(pick(unknown)).toBeUndefined();
  });

  it('5: no test for seven days proposes another one, with the days', () => {
    expect(pick({ ...QUIET, runs: [{ ...passed, ago: 9 * DAY }] })).toMatchObject({
      id: 'stale',
      lead: 'band.nudge.stale.lead',
      count: 9,
    });
    expect(pick({ ...QUIET, runs: [{ ...passed, ago: 7 * DAY }] })?.id).toBe('stale');
    expect(pick({ ...QUIET, runs: [{ ...passed, ago: 7 * DAY - 1000 }] })).toBeUndefined();
  });

  it('5: counts the days from the clock of the band, not from the read', () => {
    expect(pick({ ...QUIET, runs: [{ ...passed, ago: 3 * DAY }] }, NOW + 5 * DAY)?.id).toBe(
      'stale',
    );
  });

  it('6: runs only on one environment propose another, which is not protected', () => {
    expect(
      pick({
        ...QUIET,
        environments: [
          { name: 'staging', active: true },
          { name: 'prod', protected: true },
          { name: 'qa' },
        ],
      }),
    ).toMatchObject({
      id: 'otherEnvironment',
      lead: 'band.nudge.otherEnvironment.lead',
      phrase: 'band.nudge.otherEnvironment.phrase',
      params: { env: 'qa', tested: 'staging' },
    });
  });

  it('7: one scenario (compositions counted) proposes another', () => {
    expect(pick({ ...QUIET, scenarios: 1, compositions: 0 })?.id).toBe('oneScenario');
    expect(pick({ ...QUIET, scenarios: 0, compositions: 1 })?.id).toBe('oneScenario');
    expect(pick({ ...QUIET, scenarios: 1, compositions: 1 })).toBeUndefined();
  });
});

describe('one at a time, by priority', () => {
  const everything: IdleOptions = {
    hint: 'no_analysis',
    runs: [{ ...passed, ago: 9 * DAY }],
    lastRun: { baseline: 'set', p95_delta_pct: 30, error_delta_pp: 3 },
    oldDocs: { flows: ['a'], more: 0 },
    scenarios: 1,
    environments: [{ name: 'staging', active: true }, { name: 'qa' }],
  };

  it('picks the first row that holds, and the next one once it stops holding', () => {
    expect(pick(everything)?.id).toBe('worseThanBaseline');
    expect(pick({ ...everything, lastRun: { baseline: 'none' } })?.id).toBe('oldDocs');
    const { oldDocs: _old, ...noDocs } = everything;
    expect(pick({ ...noDocs, lastRun: { baseline: 'none' } })?.id).toBe('noBaseline');
    expect(pick({ ...noDocs, lastRun: { baseline: 'set', p95_delta_pct: 0 } })?.id).toBe('stale');
    expect(
      pick({
        ...noDocs,
        runs: [{ ...passed, ago: DAY }],
        lastRun: { baseline: 'set', p95_delta_pct: 0 },
      })?.id,
    ).toBe('otherEnvironment');
  });

  it('gives the same nudge for the same state', () => {
    expect(pick(everything)).toEqual(pick(everything));
  });

  it('puts the first test before everything, and only when no run exists', () => {
    expect(pick({ ...everything, hint: 'no_runs', runs: [] })?.id).toBe('firstTest');
    expect(pick({ ...everything, hint: 'no_runs' })?.id).toBe('worseThanBaseline');
  });
});

describe('no data, no nudge', () => {
  it('has none before the first status', () => {
    expect(pickNudge(INITIAL_STATE, NOW)).toBeUndefined();
  });

  it('has none for a quiet project', () => {
    expect(pick(QUIET)).toBeUndefined();
  });

  it('has none when the status carries no runs at all (S0 fields absent)', () => {
    expect(pick({ hint: 'no_analysis' })).toBeUndefined();
  });

  it('does not guess the baseline from a missing lastRun', () => {
    expect(pick({ runs: [passed] })).toBeUndefined();
  });

  it('does not propose another environment when a run does not say where it ran', () => {
    expect(
      pick({
        ...QUIET,
        runs: [{ verdict: 'sla_passed', ago: DAY }],
        environments: [{ name: 'staging', active: true }, { name: 'qa' }],
      }),
    ).toBeUndefined();
  });

  it('does not take a run whose time is unreadable as an old one', () => {
    const state = idleState({ ...QUIET });
    const broken = {
      ...state,
      runs: { ...state.runs, last: { ...state.runs?.last, when: Number.NaN } },
    };
    expect(pickNudge(broken as typeof state, NOW)).toBeUndefined();
  });
});

describe('the nudge that proposes another environment (6)', () => {
  const two = (others: IdleOptions['environments']): IdleOptions => ({
    ...QUIET,
    runs: [passed, { ...passed, handle: 'e-2' }, { ...passed, handle: 'e-3' }],
    environments: [{ name: 'staging', active: true }, ...(others ?? [])],
  });

  it('skips a protected environment, however it is called', () => {
    expect(pick(two([{ name: 'qa', protected: true }]))).toBeUndefined();
    expect(pick(two([{ name: 'production', protected: true }]))).toBeUndefined();
  });

  it('takes the next one that is not protected', () => {
    expect(pick(two([{ name: 'prod', protected: true }, { name: 'qa' }]))?.params?.['env']).toBe(
      'qa',
    );
  });

  it('does not take the environment the runs were on', () => {
    expect(pick(two([]))).toBeUndefined();
  });

  it('needs every one of the runs on the same environment', () => {
    expect(
      pick({
        ...two([{ name: 'qa' }]),
        runs: [passed, { ...passed, environment: 'qa', handle: 'e-2' }],
      }),
    ).toBeUndefined();
  });

  it('does not put a name it could not type into a phrase', () => {
    expect(pick(two([{ name: 'qa „x” 1' }]))).toBeUndefined();
    expect(pick(two([{ name: 'a'.repeat(40) }]))).toBeUndefined();
  });
});
