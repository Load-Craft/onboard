// `process_get_status` (module process): the arguments are the catalog's and strict; the preflight takes the
// arguments `run_start` takes (composition_id by id or by name, environment_id), the old shape is refused; a
// panel read writes nothing to the state and nothing to the journal; a secret in a name is masked in the
// summary and in the data.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { registerDataRoutes } from '../../fake-backend/routes/data.js';
import { registerExecutionRoutes } from '../../fake-backend/routes/executions.js';
import { SHOP_COLLECTIONS, SHOP_WORLD_IDS, seedShop } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const ENV = SHOP_WORLD_IDS.environments;
const RAMP = { type: 'ramp_concurrency', vusers: 50, ramp: 60 } as const;
const STATE_FILE = ['loadcraft', '.cache', 'state.json'] as const;

async function rig(stage: 'flows' | 'executed' = 'executed'): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDataRoutes(fake);
      registerExecutionRoutes(fake);
      registerStatusRoutes(fake);
      seedShop(fake.store, { stage });
    },
    clock: createTestClock(NOW),
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: SHOP_IDS.project, name: 'shop' },
      }),
    },
  });
}

describe('process_get_status: on the module blocks', () => {
  it('carries its catalog entry and is a read', () => {
    expectCatalogEntry(processGetStatus);
    expect(processGetStatus.implemented).toBe(true);
    expect(processGetStatus.annotations.readOnlyHint).toBe(true);
  });

  it.each([
    ['a project', { project: 'shop' }],
    [
      'the old preflight (names)',
      { preflight: { scenario: 'checkout', environment: 'perf', profile: RAMP } },
    ],
    [
      'a preflight without an environment',
      { preflight: { composition_id: 'checkout', profile: RAMP } },
    ],
    ['a preflight with an environment that is no id', { preflight: { environment_id: 'perf' } }],
    ['an unknown key in a preflight', { preflight: { environment_id: ENV.perf, scenario: 'x' } }],
    ['a result of an unknown kind', { result: { kind: 'run', id: 'x' }, format: 'data' }],
    [
      'an unknown key in a result',
      { result: { kind: 'flow', id: 'x', view: 'y' }, format: 'data' },
    ],
    ['an operation over 200 characters', { operation: `test_run:${'a'.repeat(200)}` }],
    ['an empty operation', { operation: '' }],
    ['a progress that is not a boolean', { progress: 'yes' }],
    ['an unknown detail', { detail: 'everything' }],
    ['an argument of the old tools', { execution: 'x' }],
  ])('%s is refused before anything is read', async (_why, args) => {
    const r = await rig();
    const result = await r.call('process_get_status', args);
    expect(result.isError).toBe(true);
    expect(r.fake.calls).toEqual([]);
  });

  it('a preflight by composition id or by name gives the same facts', async () => {
    const r = await rig();
    const byName = await r.call('process_get_status', {
      preflight: { composition_id: 'checkout', environment_id: ENV.perf, profile: RAMP },
      format: 'data',
    });
    const byId = await r.call('process_get_status', {
      preflight: {
        composition_id: SHOP_WORLD_IDS.composition,
        environment_id: ENV.perf.toUpperCase(),
        profile: RAMP,
      },
      format: 'data',
    });
    expect(byName.isError, byName.text).toBe(false);
    expect(byId.isError, byId.text).toBe(false);
    const facts = JSON.parse(byName.text) as Record<string, unknown>;
    expect(facts['dry_run']).toBe(true);
    expect(facts['environment']).toMatchObject({ name: 'perf', protected: false });
    expect(JSON.parse(byId.text)).toEqual(facts);
  });

  it('a preflight without a profile or a target asks for it by name when the state has none', async () => {
    const r = await rig();
    const result = await r.call('process_get_status', {
      preflight: { environment_id: ENV.perf },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('composition_id');
  });

  it('a panel read writes nothing to the state and nothing to the journal; the same read of a model does', async () => {
    const r = await rig('flows');
    const flows = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.flows);
    r.fake.store
      .collection<{ id: string }>(SHOP_COLLECTIONS.projects)
      .update(SHOP_IDS.project, { openapi_spec_id: '5f0e9c2b-7a41-4d36-8b19-e2c4a7d0f358' });
    for (const flow of flows.list().slice(1)) {
      flows.update(flow.id, { openapi_spec_id: '5f0e9c2b-7a41-4d36-8b19-e2c4a7d0f358' });
    }
    const statePath = join(r.workspace, ...STATE_FILE);
    const panel = await r.call('process_get_status', { from_panel: true });
    expect(panel.isError, panel.text).toBe(false);
    expect(existsSync(statePath)).toBe(false);
    const model = await r.call('process_get_status', {});
    expect(model.isError, model.text).toBe(false);
    const state = JSON.parse(readFileSync(statePath, 'utf8')) as {
      process: Record<string, { problems: { code: string }[] }>;
    };
    expect(
      state.process[SHOP_IDS.project]?.problems.some((p) => p.code === 'flows_on_old_docs'),
    ).toBe(true);
  });

  it('a secret in the name of a flow is masked in the summary and in the data', async () => {
    const r = await rig('flows');
    const flows = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.flows);
    const [first] = flows.list();
    if (first === undefined) throw new Error('the world has no flows');
    flows.update(first.id, { name: `checkout Authorization: Bearer ${CANARY}` });
    for (const detail of ['summary', 'flows'] as const) {
      const view = await r.call('process_get_status', { detail });
      const data = await r.call('process_get_status', { detail, format: 'data' });
      expect(view.isError, view.text).toBe(false);
      expect(view.text).not.toContain(CANARY);
      expect(data.text).not.toContain(CANARY);
    }
    r.assertClean();
  });
});
