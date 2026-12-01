// `results_get_report`: the share of failed requests of the whole test (`requests.errorPct`, percent) in
// the report data, from the `error_rate` the result already carries. Optional: absent when the
// backend has no rate or the test sent no request, never a 0 standing for "no data".

import { describe, expect, it, vi } from 'vitest';

import { resultsGetReport } from '../../../src/tools/results/getReport.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerResultRoutes } from '../../fake-backend/routes/results.js';
import type { Fake } from '../../fake-backend/server.js';
import type { StoredRecord } from '../../fake-backend/store.js';
import { seedShop, SHOP_COLLECTIONS } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

vi.setConfig({ testTimeout: 120_000 });

const PERF = SHOP_IDS.executionPerf;
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

type Loose = StoredRecord & Record<string, unknown>;

function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [resultsGetReport],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerResultRoutes(fake);
      seedShop(fake.store, { stage: 'executed' });
    },
    fake: { meta: { capabilities: ['meta', 'peak_active_users'] } },
    clock: createTestClock(Date.parse('2026-11-22T11:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'pl' },
    files: BOUND,
  });
}

function patchResult(r: ToolRig, patch: Record<string, unknown>): void {
  r.fake.store.collection<Loose>(SHOP_COLLECTIONS.results).update(PERF, patch);
}
function patchRun(r: ToolRig, patch: Record<string, unknown>): void {
  r.fake.store.collection<Loose>(SHOP_COLLECTIONS.executions).update(PERF, patch);
}

interface Data {
  readonly requests: { readonly total?: number; readonly errorPct?: number };
}

async function dataOf(r: ToolRig): Promise<{ data: Data; text: string }> {
  const { text, isError } = await r.call('results_get_report', { run_id: PERF, format: 'data' });
  expect(isError, text).toBe(false);
  return { data: JSON.parse(text.split('\n')[0] ?? '') as Data, text };
}

describe('results_get_report: requests.errorPct', () => {
  it('is the failed share of the whole test in percent, from the rate of the result', async () => {
    const r = await rig();
    patchResult(r, { error_rate: 0.006 });
    const { data } = await dataOf(r);
    expect(data.requests.errorPct).toBe(0.6);
    r.assertClean();
  });

  it('is 0 for a test with requests and no failures', async () => {
    const r = await rig();
    patchResult(r, { error_rate: 0 });
    patchRun(r, { total_requests: 1000 });
    expect((await dataOf(r)).data.requests.errorPct).toBe(0);
  });

  it('is 100 when every request failed', async () => {
    const r = await rig();
    patchResult(r, { error_rate: 1 });
    patchRun(r, { total_requests: 1000 });
    expect((await dataOf(r)).data.requests.errorPct).toBe(100);
  });

  it('is absent for a test that sent no request, even when the backend says 0', async () => {
    const r = await rig();
    patchResult(r, { error_rate: 0 });
    patchRun(r, { total_requests: 0 });
    expect((await dataOf(r)).data.requests).not.toHaveProperty('errorPct');
  });

  it('is absent when the backend has no rate (null)', async () => {
    const r = await rig();
    patchResult(r, { error_rate: null });
    expect((await dataOf(r)).data.requests).not.toHaveProperty('errorPct');
  });

  it('does not change the text of the report', async () => {
    const r = await rig();
    const before = await r.call('results_get_report', { run_id: PERF });
    patchResult(r, { error_rate: 0.5 });
    const after = await r.call('results_get_report', { run_id: PERF });
    expect(after.text).toBe(before.text);
  });
});
