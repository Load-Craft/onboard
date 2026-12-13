// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// Mode 3 of the band, the one for a project that is ready and idle: the last result with its
// trend and age, the one nudge, and what gives way when the width runs out.
import { describe, expect, it } from 'vitest';

import { idleTree } from '../src/band/idle.js';
import { reduce } from '../src/state/reduce.js';
import { INITIAL_STATE, type ModState } from '../src/state/types.js';
import type { Tree } from '../src/view/band.js';
import {
  DAY,
  idleState,
  idleStatus,
  NOW,
  type IdleOptions,
  type RunOptions,
} from './idleStatus.js';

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

function line(tree: Tree | undefined): string {
  if (tree === undefined) throw new Error('no tree');
  const text = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (typeof node !== 'object' || node === null) return '';
    return ((node as Tree).children ?? []).map(text).join('');
  };
  return text(tree);
}

const draw = (
  state: ModState,
  width: number,
  locale: 'en' | 'pl' = 'pl',
  now: number = NOW,
): string => line(idleTree(state, locale, width, now));
const size = (text: string): number => [...text].length;

/** The case of the mockups: a passed run, 8 % better than the baseline, old documentation. */
const MOCKUP: IdleOptions = {
  runs: [{ verdict: 'sla_passed', p95: 412, ago: 2 * DAY, environment: 'staging' }],
  lastRun: { baseline: 'set', p95_delta_pct: -8, error_delta_pp: 0 },
  oldDocs: { flows: ['a'], more: 0 },
};

describe('the row at each width', () => {
  const state = idleState(MOCKUP);

  it('155: the whole row', () => {
    expect(draw(state, 155)).toBe(
      'demo-app · staging  Ostatni: ✓ SLA · p95 412 ms ↘ 8% lepiej niż baseline · checkout-mix · 2 dni temu  → nowa dokumentacja: „zaktualizuj flowy”',
    );
  });

  it('155: the same in English', () => {
    expect(draw(state, 155, 'en')).toBe(
      'demo-app · staging  Last: ✓ SLA · p95 412 ms ↘ 8% better than baseline · checkout-mix · 2 days ago  → new documentation: “update the flows”',
    );
  });

  it('115: gives up the title, the label, the target and the reason of the nudge first', () => {
    expect(draw(state, 115)).toBe(
      'demo-app · staging  ✓ SLA · p95 412 ms ↘ 8% lepiej niż baseline · 2 dni temu  → „zaktualizuj flowy”',
    );
  });

  it('72: the words of the trend, the age and the nudge are short', () => {
    expect(draw(state, 72)).toBe(
      'demo-app · staging  ✓ SLA · p95 412 ms ↘ 8% · 2 d  → „zaktualizuj flowy”',
    );
  });

  it('35: the verdict, the p95 and the phrase to say are what is left', () => {
    expect(draw(state, 35)).toBe('✓ p95 412 ms  → „zaktualizuj flowy”');
  });

  it('never draws more than the width allows where a form fits', () => {
    for (const width of [35, 48, 60, 72, 90, 115, 130, 155]) {
      expect(size(draw(state, width)), String(width)).toBeLessThanOrEqual(width);
    }
  });

  it('keeps the phrase to say down to the narrowest form that fits', () => {
    for (const width of [26, 30, 35, 50, 72, 115, 155]) {
      expect(draw(state, width), String(width)).toContain('„zaktualizuj flowy”');
    }
  });

  it('keeps the mark of a protected environment at every width', () => {
    const guarded = idleState({
      ...MOCKUP,
      environments: [{ name: 'prod', protected: true, active: true }],
      runs: [{ verdict: 'sla_passed', p95: 412, ago: 2 * DAY, environment: 'prod' }],
    });
    for (const width of [20, 35, 72, 115, 155]) {
      expect(draw(guarded, width), String(width)).toContain('⚠');
    }
    expect(draw(guarded, 155)).toContain('demo-app · ⚠ prod');
  });
});

describe('the last result', () => {
  const one = (run: readonly RunOptions[], lastRun?: Record<string, unknown>, hint?: string) =>
    idleState({
      runs: run,
      ...(lastRun === undefined ? {} : { lastRun }),
      ...(hint === undefined ? {} : { hint }),
    });

  it('shows a trend worse than the baseline with an arrow up', () => {
    const state = one(
      [{ verdict: 'sla_passed', p95: 498, ago: 3 * 3_600_000, environment: 'staging' }],
      { baseline: 'set', p95_delta_pct: 23.4, error_delta_pp: 0 },
    );
    expect(draw(state, 170)).toBe(
      'demo-app · staging  Ostatni: ✓ SLA · p95 498 ms ↗ 23% gorzej niż baseline · checkout-mix · 3 h temu  → wolniej niż baseline (p95 +23%): „porównaj z baseline”',
    );
  });

  it('colours the verdict and the trend: passed and better green, worse yellow, failed red', () => {
    const good = runs(
      idleTree(
        one([{ verdict: 'sla_passed', p95: 400 }], { baseline: 'set', p95_delta_pct: -8 }),
        'pl',
        155,
        NOW,
      ),
    );
    expect(good.find((r) => r.text.startsWith('✓'))?.props['color']).toBe('success');
    expect(good.find((r) => r.text.startsWith('↘'))?.props['color']).toBe('success');
    const worse = runs(
      idleTree(
        one([{ verdict: 'sla_passed', p95: 400 }], { baseline: 'set', p95_delta_pct: 5 }),
        'pl',
        155,
        NOW,
      ),
    );
    expect(worse.find((r) => r.text.startsWith('↗'))?.props['color']).toBe('warning');
    const failed = runs(idleTree(one([{ verdict: 'sla_failed', p95: 1380 }]), 'pl', 155, NOW));
    expect(failed.find((r) => r.text.startsWith('✗'))?.props['color']).toBe('error');
    expect(failed.map((r) => r.text).join('')).toContain('1 380 ms');
  });

  it('draws no title in the row and the environment of a protected one in red', () => {
    const tree = idleTree(
      idleState({ ...MOCKUP, environments: [{ name: 'prod', protected: true, active: true }] }),
      'pl',
      155,
      NOW,
    );
    const pieces = runs(tree);
    expect(pieces.find((r) => r.text === 'LoadCraft')).toBeUndefined();
    expect(pieces.find((r) => r.text === '⚠ prod')?.props).toMatchObject({
      color: 'error',
      weight: 'bold',
    });
  });

  it('says a run is the baseline, and draws nothing of the trend when the status has none', () => {
    const self = draw(one([{ verdict: 'sla_passed', p95: 412 }], { baseline: 'this' }), 155);
    expect(self).toContain('p95 412 ms (baseline)');
    const none = draw(one([{ verdict: 'sla_passed', p95: 412 }]), 155);
    expect(none).not.toMatch(/[↘↗]/u);
    expect(none).toContain('p95 412 ms · checkout-mix');
  });

  it('draws only what the status carries: no p95, no verdict, no target', () => {
    const state = reduce(
      INITIAL_STATE,
      {
        kind: 'status',
        data: {
          ...idleStatus({ runs: [{ ago: 3 * DAY }] }),
          recentRuns: [
            {
              handle: 'e-1',
              id: 'i',
              status: 'completed',
              when: new Date(NOW - 3 * DAY).toISOString(),
            },
          ],
        },
      },
      NOW,
    );
    expect(draw(state, 155)).toBe('demo-app · staging  Ostatni: 3 dni temu');
  });

  it('names a verdict that is not about the SLA with words, even where the SLA word is dropped', () => {
    const state = one([{ verdict: 'run_failed' }]);
    expect(draw(state, 72)).toContain('✗ test nieudany');
  });

  it('counts the age from the clock it is given', () => {
    const state = one([{ verdict: 'sla_passed', ago: 0 }]);
    expect(draw(state, 155)).toContain('przed chwilą');
    expect(draw(state, 155, 'pl', NOW + 5 * 60_000)).toContain('5 min temu');
    expect(draw(state, 155, 'pl', NOW + 3 * DAY)).toContain('3 dni temu');
  });

  it('is ready for the first test, with the phrase, when the project has no runs', () => {
    const state = one([], undefined, 'no_runs');
    expect(draw(state, 155)).toBe(
      'demo-app · staging  Gotowe do pierwszego testu  → „uruchom test”',
    );
    expect(draw(state, 155, 'en')).toBe(
      'demo-app · staging  Ready for the first test  → “run a test”',
    );
  });

  it('is the project and the environment alone when the status has nothing to say of runs', () => {
    expect(draw(idleState({}), 155)).toBe('demo-app · staging');
  });

  it('is nothing before the first status and for a project that is not bound', () => {
    expect(idleTree(INITIAL_STATE, 'pl', 155, NOW)).toBeUndefined();
    const unbound = reduce(
      INITIAL_STATE,
      { kind: 'status', data: { ...idleStatus({}), project: undefined } },
      NOW,
    );
    expect(idleTree(unbound, 'pl', 155, NOW)).toBeUndefined();
  });

  it('is one row with one Text that is cut at its right edge, never wrapped, then the phrase as a press', () => {
    const tree = idleTree(idleState(MOCKUP), 'pl', 60, NOW);
    expect(tree).toMatchObject({ type: 'Box', props: { flexDirection: 'row' } });
    expect(tree?.children?.[0]).toMatchObject({ type: 'Text', props: { wrap: 'truncate-end' } });
    const rest = (tree?.children ?? []).slice(1);
    for (const node of rest) expect(node).toMatchObject({ type: 'Phrase' });
    expect(rest.length).toBeLessThanOrEqual(1);
  });
});

describe('what the status keeps for the band', () => {
  it('keeps the last run, where the runs were and the environments', () => {
    const state = idleState({
      runs: [
        { verdict: 'sla_passed', p95: 412.4, ago: DAY, environment: 'staging' },
        { verdict: 'sla_failed', ago: 2 * DAY, environment: 'staging' },
      ],
      lastRun: { baseline: 'set', p95_delta_pct: -8, error_delta_pp: 0.5 },
      environments: [
        { name: 'staging', active: true },
        { name: 'prod', protected: true },
      ],
    });
    expect(state.runs).toEqual({
      last: {
        verdict: 'sla_passed',
        when: NOW - DAY,
        target: 'checkout-mix',
        p95Ms: 412.4,
        baseline: 'set',
        p95DeltaPct: -8,
        errorDeltaPp: 0.5,
      },
      testedOn: 'staging',
      environments: [
        { name: 'staging', protected: false },
        { name: 'prod', protected: true },
      ],
    });
  });

  it('has no facts of runs when the status lists none (nothing is guessed), and no last run for an empty list', () => {
    expect(idleState({}).runs).toBeUndefined();
    expect(idleState({ runs: [] }).runs?.last).toBeUndefined();
  });

  it('takes the baseline only for the newest run, and a verdict it knows', () => {
    const state = idleState({
      runs: [{ verdict: 'surprise', ago: DAY }],
      lastRun: { baseline: 'surprise', p95_delta_pct: 'x' },
    });
    expect(state.runs?.last).toEqual({ when: NOW - DAY, target: 'checkout-mix' });
  });

  it('does not tell where the runs were when they were not on the same environment', () => {
    const state = idleState({
      runs: [
        { environment: 'staging', ago: DAY },
        { environment: 'qa', ago: 2 * DAY },
      ],
    });
    expect(state.runs?.testedOn).toBeUndefined();
  });

  it('is replaced whole by the next status', () => {
    const first = idleState({ runs: [{ verdict: 'sla_passed', p95: 400 }] });
    const next = reduce(first, { kind: 'status', data: idleStatus({}) }, NOW + 5);
    expect(next.runs).toBeUndefined();
  });
});
