// `process_get_status` data block, contract `v: 1`: the phase of the project (`unbound`, `setup`, `work`), the revision of
// the state file, the warnings with their severity and item, and the operations in progress with their status and label.
// The phase is counted at every read from facts the read already has plus the `work_since` latch of the state file; the
// read itself writes nothing. The text view is not touched (its golden files and `getStatus.test.ts` pin it).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { phaseOf, reachedWork, type PhaseFacts } from '../../../src/render/views/getStatus.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { newProcess } from '../../../src/workspace/rows.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { seedShop, SHOP_COLLECTIONS, type ShopStage } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const AT = '2026-11-22T10:00:00.000Z';
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});
const NEWER_DOCS = '5f0e9c2b-7a41-4d36-8b19-e2c4a7d0f358';

const FACTS: PhaseFacts = {
  bound: true,
  workSince: false,
  setupComplete: false,
  flows: 0,
  scenarios: 0,
  compositions: 0,
  runs: 0,
};

describe('the phase table', () => {
  it('is unbound without a project, whatever else is true', () => {
    expect(phaseOf({ ...FACTS, bound: false })).toBe('unbound');
    expect(
      phaseOf({
        bound: false,
        workSince: true,
        setupComplete: true,
        flows: 3,
        scenarios: 2,
        compositions: 1,
        runs: 4,
      }),
    ).toBe('unbound');
  });

  it('is setup for a bound project that has not reached work', () => {
    expect(phaseOf(FACTS)).toBe('setup');
    expect(phaseOf({ ...FACTS, setupComplete: true })).toBe('setup');
    expect(phaseOf({ ...FACTS, setupComplete: true, flows: 2 })).toBe('setup');
    // flows and a scenario, but the setup is not complete
    expect(phaseOf({ ...FACTS, flows: 2, scenarios: 1 })).toBe('setup');
    // setup complete and a scenario, but no flow
    expect(phaseOf({ ...FACTS, setupComplete: true, scenarios: 1 })).toBe('setup');
  });

  it.each([
    ['a scenario', { scenarios: 1 }],
    ['a composition', { compositions: 1 }],
    ['both', { scenarios: 2, compositions: 1 }],
  ])('is work once the setup is complete and there are flows and %s', (_name, extra) => {
    const facts = { ...FACTS, setupComplete: true, flows: 1, ...extra };
    expect(reachedWork(facts)).toBe(true);
    expect(phaseOf(facts)).toBe('work');
  });

  it('is work for a project with a run, however little else it has', () => {
    expect(phaseOf({ ...FACTS, runs: 1 })).toBe('work');
  });

  it('stays work once the latch is set, whatever the facts say now', () => {
    expect(phaseOf({ ...FACTS, workSince: true })).toBe('work');
    expect(phaseOf({ ...FACTS, workSince: true, setupComplete: true, flows: 0 })).toBe('work');
  });
});

interface Warning {
  readonly code: string;
  readonly count: number;
  readonly section: string;
  readonly severity: string;
  readonly item?: { readonly kind: string; readonly id: string; readonly name: string };
}

interface View {
  readonly v?: number;
  readonly revision?: number;
  readonly phase?: string;
  readonly warnings?: readonly Warning[];
  readonly operations: readonly {
    handle: string;
    kind: string;
    status?: string;
    label?: string;
    startedAt: string;
  }[];
  readonly next: { readonly hint: string };
  readonly readiness?: unknown;
}

interface Seed {
  readonly revision?: number;
  readonly epoch?: string;
  readonly workSince?: string;
  readonly check?: { ok: boolean | null; at: string; by: string };
  readonly operations?: readonly Record<string, unknown>[];
  readonly problems?: readonly Record<string, unknown>[];
}

function stateWith(seed: Seed): string {
  const process = newProcess(SHOP_IDS.project, AT);
  const project = process.steps.project;
  return JSON.stringify({
    schema: 4,
    revision: seed.revision ?? 0,
    ...(seed.epoch === undefined ? {} : { epoch: seed.epoch }),
    process: {
      [SHOP_IDS.project]: {
        ...process,
        ...(seed.workSince === undefined ? {} : { work_since: seed.workSince }),
        steps: {
          ...process.steps,
          project: {
            ...project,
            checks: seed.check === undefined ? {} : { env_checked: seed.check },
          },
        },
        operations: seed.operations ?? [],
        problems: seed.problems ?? [],
      },
    },
  });
}

async function rig(
  stage: ShopStage,
  options: { bound?: boolean; seed?: Seed } = {},
): Promise<ToolRig> {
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
      ...(options.bound === false ? {} : { 'loadcraft/project.json': BOUND }),
      ...(options.seed === undefined
        ? {}
        : { 'loadcraft/.cache/state.json': stateWith(options.seed) }),
    },
  });
}

async function read(r: ToolRig, args: Record<string, unknown> = {}): Promise<View> {
  const result = await r.call('process_get_status', { format: 'data', ...args });
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as View;
}

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');

describe('process_get_status data: the contract number and the phase', () => {
  it('carries v: 1, a revision and a phase, and no readiness', async () => {
    const r = await rig('executed');
    const data = await read(r);
    expect(data.v).toBe(1);
    expect(data.revision).toBe(0);
    expect(data.phase).toBe('work');
    expect(data).not.toHaveProperty('readiness');
  });

  it('is unbound with no project, with no warnings', async () => {
    const r = await rig('empty', { bound: false });
    const data = await read(r);
    expect(data).toMatchObject({ v: 1, phase: 'unbound', warnings: [], revision: 0 });
  });

  it.each([
    ['project', 'setup'],
    ['flows', 'setup'],
    ['scenario', 'work'],
    ['data', 'work'],
    ['executed', 'work'],
  ] as const)('after the %s step the phase is %s', async (stage, phase) => {
    const r = await rig(stage);
    expect((await read(r)).phase).toBe(phase);
  });

  it('is work from the latch alone: a project that fell back from its facts stays in work', async () => {
    const without = await rig('flows');
    expect((await read(without)).phase).toBe('setup');
    const latched = await rig('flows', { seed: { workSince: AT } });
    expect((await read(latched)).phase).toBe('work');
  });

  it('a new scenario with a missing slot in phase work is work with a warning, not setup', async () => {
    const r = await rig('scenario', { seed: { workSince: AT } });
    const data = await read(r);
    expect(data.next.hint).toBe('needs_data');
    expect(data.phase).toBe('work');
    expect(data.warnings).toContainEqual(
      expect.objectContaining({
        code: 'needs_data',
        section: 'scenarios',
        severity: 'warning',
        count: 2,
      }),
    );
  });

  it('reads the revision of the state file', async () => {
    const r = await rig('executed', { seed: { revision: 7 } });
    expect((await read(r)).revision).toBe(7);
  });

  it('carries the epoch of the state file next to the revision, in the status and the progress block', async () => {
    const r = await rig('executed', { seed: { revision: 7, epoch: 'aaaa1111bbbb2222' } });
    expect(await read(r)).toMatchObject({ revision: 7, epoch: 'aaaa1111bbbb2222' });
    expect(await read(r, { progress: true })).toMatchObject({
      revision: 7,
      epoch: 'aaaa1111bbbb2222',
    });
  });

  it('has no epoch for a state file that does not name one, and for no file', async () => {
    const r = await rig('executed', { seed: { revision: 7 } });
    expect(await read(r)).not.toHaveProperty('epoch');
    const none = await rig('executed');
    expect(await read(none)).not.toHaveProperty('epoch');
    expect(await read(none, { progress: true })).not.toHaveProperty('epoch');
  });

  it('writes nothing to the state file', async () => {
    const r = await rig('scenario', { seed: { revision: 3 } });
    const before = readFileSync(stateFile(r), 'utf8');
    await read(r);
    await read(r, { from_panel: true });
    expect(readFileSync(stateFile(r), 'utf8')).toBe(before);
  });

  it('puts v: 1 and the revision on the progress block', async () => {
    const r = await rig('executed', { seed: { revision: 4 } });
    const progress = await read(r, { progress: true });
    expect(progress).toMatchObject({ v: 1, revision: 4 });
  });
});

describe('process_get_status data: warnings', () => {
  it('names the item of a warning that is about exactly one, through the mask', async () => {
    const r = await rig('scenario');
    const scenarios = r.fake.store.collection<{
      id: string;
      name: string;
      self_check?: { missing_slots?: string[] } | null;
    }>(SHOP_COLLECTIONS.scenarios);
    const waiting = scenarios
      .list()
      .filter((scenario) => (scenario.self_check?.missing_slots ?? []).length > 0);
    const [first, ...others] = waiting;
    for (const scenario of scenarios.list()) {
      if (scenario.id !== first?.id) scenarios.delete(scenario.id);
    }
    expect(others).toHaveLength(1);
    if (first !== undefined) scenarios.update(first.id, { name: `Cart ${CANARY}` });
    const data = await read(r);
    const needsData = data.warnings?.find((warning) => warning.code === 'needs_data');
    expect(needsData?.item).toMatchObject({ kind: 'scenario' });
    expect(needsData?.item?.name).toContain('Cart');
    expect(JSON.stringify(data)).not.toContain(CANARY);
  });

  it('warns of flows pinned to an older docs version, with the flow when it is one', async () => {
    const r = await rig('executed');
    r.fake.store
      .collection<{ id: string }>(SHOP_COLLECTIONS.projects)
      .update(SHOP_IDS.project, { openapi_spec_id: NEWER_DOCS });
    const data = await read(r);
    const old = data.warnings?.find((warning) => warning.code === 'old_docs');
    expect(old).toMatchObject({ section: 'flows', severity: 'warning' });
    expect(old?.count).toBeGreaterThanOrEqual(1);
    if (old?.count === 1) expect(old.item).toMatchObject({ kind: 'flow' });
    else expect(old).not.toHaveProperty('item');
  });

  it('warns of environments never checked or failed, from their probes and not from the state file', async () => {
    const environments = (r0: ToolRig) =>
      r0.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
    const unchecked = await rig('executed');
    for (const item of environments(unchecked).list()) {
      environments(unchecked).update(item.id, { last_probe: null });
    }
    expect((await read(unchecked)).warnings?.map((warning) => warning.code)).toContain(
      'env_unchecked',
    );
    // a passing check in the state file does not hide an environment that never answered
    const seeded = await rig('executed', {
      seed: { check: { ok: true, at: AT, by: 'project_check_env' } },
    });
    for (const item of environments(seeded).list()) {
      environments(seeded).update(item.id, { last_probe: null });
    }
    expect((await read(seeded)).warnings?.map((warning) => warning.code)).toContain(
      'env_unchecked',
    );
    const failed = await rig('executed');
    for (const item of environments(failed).list()) {
      environments(failed).update(item.id, {
        last_probe: { checked_at: AT, results: [{ kind: 'base_url', status: 'blocked' }] },
      });
    }
    const codes = (await read(failed)).warnings?.map((warning) => warning.code) ?? [];
    expect(codes).toContain('env_failed');
    expect(codes).not.toContain('env_unchecked');
    const ok = await rig('executed');
    for (const item of environments(ok).list()) {
      environments(ok).update(item.id, {
        last_probe: { checked_at: AT, results: [{ kind: 'base_url', status: 'ok' }] },
      });
    }
    const none = (await read(ok)).warnings?.map((warning) => warning.code) ?? [];
    expect(none).not.toContain('env_failed');
    expect(none).not.toContain('env_unchecked');
  });

  it('warns of profile fields the analysis was unsure of: a warning in setup, a blocker in work', async () => {
    const problem = {
      id: 'p1',
      module: 'project',
      tool: 'project_analyze_setup',
      code: 'profile_fields_uncertain',
      severity: 'warning',
      message: 'unsure',
      field_paths: ['auth.header'],
      at: AT,
    };
    const inSetup = await rig('flows', { seed: { problems: [problem] } });
    expect((await read(inSetup)).warnings).toContainEqual(
      expect.objectContaining({ code: 'uncertain_fields', severity: 'warning', count: 1 }),
    );
    const inWork = await rig('executed', { seed: { problems: [problem] } });
    expect((await read(inWork)).warnings).toContainEqual(
      expect.objectContaining({
        code: 'uncertain_fields',
        severity: 'blocker',
        section: 'project',
      }),
    );
  });

  it('has a blocker for a project in work with no environment left, and none in setup', async () => {
    const work = await rig('executed');
    const environments = work.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
    for (const environment of environments.list()) environments.delete(environment.id);
    expect((await read(work)).warnings).toContainEqual(
      expect.objectContaining({
        code: 'env_missing',
        severity: 'blocker',
        section: 'environments',
      }),
    );
    const setup = await rig('project');
    const left = setup.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
    for (const environment of left.list()) left.delete(environment.id);
    const codes = (await read(setup)).warnings?.map((warning) => warning.code) ?? [];
    expect(codes).not.toContain('env_missing');
  });
});

describe('process_get_status data: operations from the rows', () => {
  const ROW = {
    handle: 'scenario_generation:s1',
    kind: 'scenario_generation',
    module: 'scenario',
    tool: 'scenario_generate',
    label: 'Checkout',
    status: 'waiting_user',
    started_at: '2026-11-22T10:50:00.000Z',
    updated_at: '2026-11-22T10:55:00.000Z',
  };

  it('lists a running and a waiting operation with their status and label', async () => {
    const r = await rig('executed', {
      seed: {
        operations: [
          ROW,
          {
            handle: 'analysis:a1',
            kind: 'analysis',
            module: 'results',
            tool: 'results_analyze_run',
            status: 'running',
            started_at: '2026-11-22T10:40:00.000Z',
            updated_at: '2026-11-22T10:58:00.000Z',
          },
        ],
      },
    });
    const { operations } = await read(r);
    expect(operations).toEqual([
      {
        handle: 'analysis:a1',
        kind: 'analysis',
        status: 'running',
        startedAt: '2026-11-22T10:40:00.000Z',
      },
      {
        handle: 'scenario_generation:s1',
        kind: 'scenario_generation',
        status: 'waiting_user',
        label: 'Checkout',
        startedAt: '2026-11-22T10:50:00.000Z',
      },
    ]);
  });

  it('does not list an operation that ended', async () => {
    const r = await rig('executed', {
      seed: { operations: [{ ...ROW, status: 'done' }] },
    });
    expect((await read(r)).operations).toEqual([]);
  });
});
