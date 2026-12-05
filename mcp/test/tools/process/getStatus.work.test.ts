// `process_get_status` data block: the summary of the work phase (`work`) and the list of what needs attention
// (`attention[]`, at most 5, heaviest first). Both are counted from what the status read already has (flows, scenarios
// with slots and self-check, environments, runs): no request more. The status of an item is its worst reason
// (`failing` > `incomplete` > `stale` > `unchecked` > `ready`); names go through the mask the view uses.

import { describe, expect, it } from 'vitest';

import { workSummary, type WorkFacts } from '../../../src/status/workSummary.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { seedShop, SHOP_COLLECTIONS, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const EMPTY: WorkFacts = { environments: [], flows: [], scenarios: [], runs: 0 };

const scenario = (id: string, extra: Partial<WorkFacts['scenarios'][number]> = {}) => ({
  id,
  name: `scenario ${id}`,
  sourceFlowId: null,
  slotMissing: false,
  selfCheck: 'passed' as string | null,
  drifted: false,
  ...extra,
});

const flow = (id: string, extra: Partial<WorkFacts['flows'][number]> = {}) => ({
  id,
  name: `flow ${id}`,
  stale: false,
  needsInput: false,
  ...extra,
});

const environment = (id: string, probe: 'ok' | 'failed' | 'never' = 'ok') => ({
  id,
  name: `env ${id}`,
  probe,
});

describe('workSummary: the status of one item is its worst reason', () => {
  it.each([
    ['a missing slot', { slotMissing: true }, 'incomplete', ['slot_missing']],
    ['a failed self-check', { selfCheck: 'failed' }, 'failing', ['self_check_failed']],
    [
      'a goal step that is missing',
      { selfCheck: 'goal_step_missing' },
      'failing',
      ['self_check_failed'],
    ],
    [
      'an unreachable target',
      { selfCheck: 'target_unreachable' },
      'failing',
      ['self_check_failed'],
    ],
    ['no self-check yet', { selfCheck: null }, 'unchecked', ['self_check_none']],
    [
      'a self-check that never finished',
      { selfCheck: 'running' },
      'unchecked',
      ['self_check_none'],
    ],
    ['a source flow on older docs', { sourceFlowId: 'f1' }, 'stale', ['flow_stale']],
    ['a drift of the reference', { drifted: true }, 'stale', ['drifted']],
    ['a check of an older version', { selfCheckOld: true }, 'unchecked', ['self_check_old']],
    [
      'a failed check of an older version',
      { selfCheck: 'failed', selfCheckOld: true },
      'unchecked',
      ['self_check_old'],
    ],
  ] as const)('scenario with %s is %s', (_name, extra, status, reasons) => {
    const { attention } = workSummary({
      ...EMPTY,
      flows: [flow('f1', { stale: true })],
      scenarios: [scenario('s1', extra)],
    });
    const item = attention.find((entry) => entry.kind === 'scenario');
    expect(item).toMatchObject({ id: 's1', status, reasons });
  });

  it('a scenario waiting for data is incomplete, not failing, whatever the self-check says', () => {
    const { attention } = workSummary({
      ...EMPTY,
      scenarios: [scenario('s1', { slotMissing: true, selfCheck: 'waiting_for_data' })],
    });
    expect(attention).toEqual([
      {
        kind: 'scenario',
        id: 's1',
        name: 'scenario s1',
        status: 'incomplete',
        reasons: ['slot_missing'],
      },
    ]);
  });

  it('keeps every reason, the heaviest first', () => {
    const { attention } = workSummary({
      ...EMPTY,
      flows: [flow('f1', { stale: true })],
      scenarios: [
        scenario('s1', {
          sourceFlowId: 'f1',
          selfCheck: 'failed',
          slotMissing: true,
          drifted: true,
        }),
      ],
    });
    expect(attention[0]).toMatchObject({
      status: 'failing',
      reasons: ['self_check_failed', 'slot_missing', 'flow_stale', 'drifted'],
    });
  });

  it('a passed self-check, even after a repair, leaves the scenario ready', () => {
    const { attention, work } = workSummary({
      ...EMPTY,
      scenarios: [scenario('s1'), scenario('s2', { selfCheck: 'passed_after_repair' })],
    });
    expect(attention).toEqual([]);
    expect(work.scenarios).toEqual({
      total: 2,
      ready: 2,
      unchecked: 0,
      stale: 0,
      incomplete: 0,
      failing: 0,
    });
  });

  it.each([
    ['failed', 'failing', ['probe_failed']],
    ['never', 'unchecked', ['never_probed']],
  ] as const)('an environment whose last probe is %s is %s', (probe, status, reasons) => {
    const { attention } = workSummary({ ...EMPTY, environments: [environment('e1', probe)] });
    expect(attention).toEqual([{ kind: 'environment', id: 'e1', name: 'env e1', status, reasons }]);
  });

  it('an environment that answered is ready', () => {
    expect(workSummary({ ...EMPTY, environments: [environment('e1')] }).attention).toEqual([]);
  });

  it.each([
    [{ stale: true }, 'stale', ['old_docs']],
    [{ needsInput: true }, 'incomplete', ['needs_input']],
    [{ stale: true, needsInput: true }, 'incomplete', ['needs_input', 'old_docs']],
  ] as const)('a flow %j is %s', (extra, status, reasons) => {
    const { attention } = workSummary({ ...EMPTY, flows: [flow('f1', extra)] });
    expect(attention).toEqual([{ kind: 'flow', id: 'f1', name: 'flow f1', status, reasons }]);
  });
});

describe('workSummary: counts and the order of attention', () => {
  it('counts each item once, under its worst status, and carries the total of runs', () => {
    const { work } = workSummary({
      environments: [environment('e1'), environment('e2', 'failed'), environment('e3', 'never')],
      flows: [flow('f1'), flow('f2', { stale: true }), flow('f3', { needsInput: true })],
      scenarios: [
        scenario('s1'),
        scenario('s2', { selfCheck: null }),
        scenario('s3', { drifted: true }),
        scenario('s4', { slotMissing: true }),
        scenario('s5', { selfCheck: 'failed', slotMissing: true }),
      ],
      runs: 31,
    });
    expect(work).toEqual({
      environments: { total: 3, failing: 1, unchecked: 1 },
      flows: { total: 3, stale: 1, incomplete: 1 },
      scenarios: { total: 5, ready: 1, unchecked: 1, stale: 1, incomplete: 1, failing: 1 },
      runsTotal: 31,
    });
  });

  it('orders by weight (failing, incomplete, stale, unchecked), then kind, then name', () => {
    const { attention } = workSummary({
      environments: [environment('e1', 'never'), environment('e2', 'failed')],
      flows: [flow('f1', { stale: true }), flow('f2', { needsInput: true })],
      scenarios: [
        scenario('s1', { selfCheck: null }),
        scenario('s2', { selfCheck: 'failed' }),
        scenario('s3', { slotMissing: true }),
      ],
      runs: 0,
    });
    expect(attention.map((item) => `${item.status}:${item.kind}:${item.id}`)).toEqual([
      'failing:environment:e2',
      'failing:scenario:s2',
      'incomplete:scenario:s3',
      'incomplete:flow:f2',
      'stale:flow:f1',
      // `unchecked` ones are cut by the limit of five
    ]);
  });

  it('keeps at most five items, the heaviest', () => {
    const scenarios = Array.from({ length: 9 }, (_x, index) =>
      scenario(`s${String(index)}`, index < 2 ? { selfCheck: 'failed' } : { selfCheck: null }),
    );
    const { attention, work } = workSummary({ ...EMPTY, scenarios });
    expect(attention).toHaveLength(5);
    expect(attention.slice(0, 2).map((item) => item.status)).toEqual(['failing', 'failing']);
    expect(attention.slice(2).map((item) => item.status)).toEqual([
      'unchecked',
      'unchecked',
      'unchecked',
    ]);
    // the counts are not cut
    expect(work.scenarios).toMatchObject({ total: 9, failing: 2, unchecked: 7 });
  });

  it('is empty and all ready for nothing at all', () => {
    expect(workSummary(EMPTY)).toEqual({
      work: {
        environments: { total: 0, failing: 0, unchecked: 0 },
        flows: { total: 0, stale: 0, incomplete: 0 },
        scenarios: { total: 0, ready: 0, unchecked: 0, stale: 0, incomplete: 0, failing: 0 },
        runsTotal: 0,
      },
      attention: [],
    });
  });
});

// ---- the data block of the tool ------------------------------------------------------------

const NOW = Date.parse('2026-11-22T11:00:00Z');
const AT = '2026-11-22T10:00:00.000Z';
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});
const NEWER_DOCS = '5f0e9c2b-7a41-4d36-8b19-e2c4a7d0f358';

interface Attention {
  readonly kind: string;
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly reasons: readonly string[];
}

interface Block {
  readonly phase: string;
  readonly work?: {
    readonly environments: Record<string, number>;
    readonly flows: Record<string, number>;
    readonly scenarios: Record<string, number>;
    readonly runsTotal: number;
  };
  readonly attention?: readonly Attention[];
  readonly counts: { readonly scenarios: number };
  readonly recentRuns: readonly unknown[];
  readonly moreRuns: number;
}

type Stage = 'project' | 'flows' | 'scenario' | 'data' | 'executed';

async function rig(stage: Stage, seed?: unknown): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerStatusRoutes(fake);
      seedShop(fake.store, { stage });
    },
    clock: createTestClock(NOW),
    files: {
      'loadcraft/project.json': BOUND,
      ...(seed === undefined ? {} : { 'loadcraft/.cache/state.json': JSON.stringify(seed) }),
    },
  });
}

async function read(r: ToolRig, args: Record<string, unknown> = {}): Promise<Block> {
  const result = await r.call('process_get_status', { format: 'data', ...args });
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as Block;
}

const scenarios = (r: ToolRig) =>
  r.fake.store.collection<Record<string, unknown> & { id: string; name: string }>(
    SHOP_COLLECTIONS.scenarios,
  );

/** The scenario with the self-check status given (its record keeps the rest of the check as the backend writes it). */
function checkWith(r: ToolRig, id: string, status: string): void {
  const found = scenarios(r).get(id);
  if (found === undefined) throw new Error('no such scenario');
  scenarios(r).update(id, {
    self_check: { ...(found['self_check'] as Record<string, unknown>), status, missing_slots: [] },
  });
}

/** Another scenario of the world: a copy of the first, under a new id and name, without a self-check. */
function addScenario(r: ToolRig, id: string): void {
  const [first] = scenarios(r).list();
  if (first === undefined) throw new Error('the world has no scenario');
  scenarios(r).insert({ ...first, id, name: `extra ${id}`, self_check: null, feeder_slots: [] });
}

const probeAll = (r: ToolRig, probe: unknown): void => {
  const environments = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
  for (const item of environments.list()) environments.update(item.id, { last_probe: probe });
};

const answered = { checked_at: AT, results: [{ kind: 'base_url', status: 'ok' }] };

// the reads of the data block before `work` and `attention` existed (measured on the commit this one builds on)
const PROJECT_PATH = `/api/v1/projects/${SHOP_IDS.project}`;
const BASELINE_CALLS = [
  '/api/v1/auth/me',
  '/api/v1/meta',
  PROJECT_PATH,
  `${PROJECT_PATH}/environments`,
  `${PROJECT_PATH}/flows`,
  `${PROJECT_PATH}/gatling/compositions`,
  `${PROJECT_PATH}/gatling/executions`,
  `${PROJECT_PATH}/gatling/executions/${SHOP_IDS.executionPerf}/analysis`,
  `${PROJECT_PATH}/gatling/executions/${SHOP_IDS.executionPerf}/baseline`,
  `${PROJECT_PATH}/gatling/results`,
  `${PROJECT_PATH}/gatling/scenarios`,
  `${PROJECT_PATH}/setup/status`,
].map((path) => `GET ${path}`);

describe('process_get_status data: work and attention', () => {
  it('has them in phase work, and not before it', async () => {
    const setup = await read(await rig('project'));
    expect(setup.phase).toBe('setup');
    expect(setup).not.toHaveProperty('work');
    expect(setup).not.toHaveProperty('attention');
    const work = await read(await rig('executed'));
    expect(work.phase).toBe('work');
    expect(work.work).toBeDefined();
    expect(work.attention).toBeDefined();
  });

  it('counts the runs the backend lists, whatever the detail narrows', async () => {
    const r = await rig('executed');
    const all = await read(r);
    expect(all.work?.runsTotal).toBe(all.recentRuns.length + all.moreRuns);
    expect(all.work?.runsTotal).toBeGreaterThanOrEqual(1);
    const narrowed = await read(r, { detail: 'runs', query: 'no-such-run-text' });
    expect(narrowed.recentRuns).toHaveLength(0);
    expect(narrowed.work?.runsTotal).toBe(all.work?.runsTotal);
  });

  it('names a scenario that waits for data: incomplete, slot_missing', async () => {
    const r = await rig('scenario');
    probeAll(r, answered);
    const data = await read(r);
    const waiting = (data.attention ?? []).filter((item) => item.kind === 'scenario');
    expect(waiting.length).toBeGreaterThanOrEqual(1);
    for (const item of waiting) {
      expect(item).toMatchObject({ status: 'incomplete', reasons: ['slot_missing'] });
    }
    expect(data.work?.scenarios.incomplete).toBe(waiting.length);
  });

  it('a scenario whose last self-check ran on an older version is unchecked: self_check_old', async () => {
    const r = await rig('scenario');
    probeAll(r, answered);
    const [first] = scenarios(r).list();
    if (first === undefined) throw new Error('the world has no scenario');
    const check = first['self_check'] as Record<string, unknown>;
    scenarios(r).update(first.id, {
      self_check: {
        ...check,
        status: 'passed',
        scenario_version: (first['current_version'] as number) - 1,
        missing_slots: [],
      },
    });
    const data = await read(r);
    const item = (data.attention ?? []).find((entry) => entry.id === first.id);
    expect(item).toMatchObject({ status: 'unchecked', reasons: ['self_check_old'] });
  });

  it('a scenario whose self-check failed is failing and comes before one that waits for data', async () => {
    const r = await rig('scenario');
    probeAll(r, answered);
    const [first] = scenarios(r).list();
    if (first === undefined) throw new Error('the world has no scenario');
    checkWith(r, first.id, 'failed');
    const data = await read(r);
    expect(data.attention?.[0]).toMatchObject({
      kind: 'scenario',
      id: first.id,
      status: 'failing',
    });
    expect(data.work?.scenarios.failing).toBe(1);
  });

  it('flows on older docs are stale; environments are named by their last probe', async () => {
    const r = await rig('executed');
    r.fake.store
      .collection<{ id: string }>(SHOP_COLLECTIONS.projects)
      .update(SHOP_IDS.project, { openapi_spec_id: NEWER_DOCS });
    const environments = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
    for (const item of environments.list()) environments.update(item.id, { last_probe: answered });
    environments.update(SHOP_WORLD_IDS.environments.qa, {
      last_probe: { checked_at: AT, results: [{ kind: 'base_url', status: 'blocked' }] },
    });
    const data = await read(r);
    const kinds = new Set((data.attention ?? []).map((item) => `${item.kind}:${item.status}`));
    expect(kinds).toContain('environment:failing');
    expect(data.work?.environments).toMatchObject({ total: 4, failing: 1, unchecked: 0 });
    expect(data.work?.flows.stale).toBeGreaterThanOrEqual(1);
    expect(kinds).toContain('flow:stale');
  });

  it('keeps at most five items however many things need attention', async () => {
    const r = await rig('executed');
    probeAll(r, null);
    const data = await read(r);
    expect(data.work?.environments.unchecked).toBe(4);
    for (let index = 0; index < 4; index += 1) {
      addScenario(r, `extra-${String(index)}`);
    }
    const more = await read(r);
    expect(more.attention?.length).toBeLessThanOrEqual(5);
    expect(more.attention).toHaveLength(5);
  });

  it('shows the names masked and registers the secret', async () => {
    const r = await rig('scenario');
    probeAll(r, answered);
    const [first] = scenarios(r).list();
    if (first === undefined) throw new Error('the world has no scenario');
    scenarios(r).update(first.id, { name: `Cart ${CANARY}` });
    checkWith(r, first.id, 'failed');
    const result = await r.call('process_get_status', { format: 'data' });
    expect(result.text).toContain('Cart');
    expect(result.text).not.toContain(CANARY);
  });

  it('asks the backend for nothing it did not ask before: the same GETs, no writes', async () => {
    const r = await rig('executed');
    const before = r.fake.calls.length;
    await read(r);
    const calls = r.fake.calls.slice(before);
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
    expect(calls.map((call) => `${call.method} ${call.path}`).sort()).toEqual(
      BASELINE_CALLS.sort(),
    );
  });
});
