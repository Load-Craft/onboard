// `run_get_saved` read for the panel (`from_panel`): the environment each saved run runs on, by name, with
// its protection, and the data set each slot is bound to, by id. A call of the model asks the backend for
// neither: its data and its requests stay as they were.

import { describe, expect, it } from 'vitest';

import { runGetSaved } from '../../../src/tools/run/getSaved.js';
import { seedSavedRuns, type SavedRunBody } from '../../fake-backend/routes/run.js';
import { SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { dataOf, PROJECT, RUN, runRig } from './rig.js';

const ENVS = SHOP_WORLD_IDS.environments;
const ID_A = '7b1c2d3e-0001-4b00-8000-000000000001';
const ID_B = '7b1c2d3e-0002-4b00-8000-000000000002';
const ID_C = '7b1c2d3e-0003-4b00-8000-000000000003';
const FEEDER = '1d2e3f4a-0001-4d00-8000-000000000001';
const SCENARIO = '9c1d2e3f-0001-4c00-8000-000000000001';

const BASE: SavedRunBody = {
  id: ID_A,
  name: 'Nightly checkout',
  project_id: PROJECT,
  scenario_id: SCENARIO,
  composite_id: null,
  environment_id: ENVS.qa,
  workload: { type: 'ramp', vusers: 400, ramp: 60, hold: 300 },
  cron_expression: '0 2 * * *',
  schedule_enabled: true,
  paused: false,
  auto_paused: false,
  consecutive_failures: 0,
  last_error: null,
  last_run_at: '2026-11-26T02:00:00Z',
  next_run_at: '2026-11-27T02:00:00Z',
  created_at: '2026-11-20T10:00:00Z',
  updated_at: '2026-11-26T02:05:00Z',
  created_by: null,
  source_execution_id: RUN,
  target_base_url: null,
  feeder_binding_contracts: [],
  feeder_binding_states: { users: 'pinned', carts: 'stale' },
  feeder_bindings: { users: FEEDER },
};
const DEFAULTED: SavedRunBody = { ...BASE, id: ID_B, name: 'On the default', environment_id: null };
const STRANGER: SavedRunBody = {
  ...BASE,
  id: ID_C,
  name: 'Gone environment',
  environment_id: '00000000-0000-4000-8000-00000000dead',
};

interface Row {
  readonly name: string;
  readonly environment?: { name: string; protected: boolean; isDefault: boolean } | null;
}
interface Data {
  readonly items: readonly Row[];
  readonly saved: {
    readonly environment?: Row['environment'];
    readonly slots: readonly { slot: string; state: string; datasetId?: string | null }[];
  } | null;
}

const rig = () =>
  runRig({
    tools: [runGetSaved],
    seed: (fake) => {
      seedSavedRuns(fake.store, [BASE, DEFAULTED, STRANGER]);
    },
  });

describe('run_get_saved for the panel', () => {
  it('names the environment of each saved run with its protection; none set is the default one', async () => {
    const r = await rig();
    const data = dataOf<Data>(await r.call('run_get_saved', { format: 'data', from_panel: true }));
    const by = new Map(data.items.map((item) => [item.name, item.environment]));
    expect(by.get('Nightly checkout')).toEqual({ name: 'qa', protected: true, isDefault: false });
    expect(by.get('On the default')).toEqual({ name: 'perf', protected: false, isDefault: true });
    // an environment the project no longer has is not guessed
    expect(by.get('Gone environment')).toBeNull();
    expect(r.fake.calls.map((call) => call.path)).toContain(
      `/api/v1/projects/${PROJECT}/environments`,
    );
  });

  it('carries the data set of each slot by id for one saved run, and none for a slot with no binding', async () => {
    const r = await rig();
    const data = dataOf<Data>(
      await r.call('run_get_saved', { saved_run: ID_A, format: 'data', from_panel: true }),
    );
    expect(data.saved?.environment).toEqual({ name: 'qa', protected: true, isDefault: false });
    expect(data.saved?.slots).toEqual([
      { slot: 'users', state: 'pinned', datasetId: FEEDER },
      { slot: 'carts', state: 'stale', datasetId: null },
    ]);
  });

  it('a call of the model has neither: the same data and no read of the environments', async () => {
    const r = await rig();
    const list = dataOf<Data>(await r.call('run_get_saved', { format: 'data' }));
    const one = dataOf<Data>(await r.call('run_get_saved', { saved_run: ID_A, format: 'data' }));
    expect(list.items.every((item) => !('environment' in item))).toBe(true);
    expect(one.saved?.slots.every((entry) => !('datasetId' in entry))).toBe(true);
    expect(r.fake.calls.some((call) => /\/environments/u.test(call.path))).toBe(false);
  });
});
