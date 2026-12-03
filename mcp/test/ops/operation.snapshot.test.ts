// The snapshot of a test run (`process_get_status` with `operation`) and the users of its numbers:
// `live.users` is the peak of concurrent users the backend stored for the run, so it is there only
// once the backend holds one (a finished run) and absent while the run is in flight or when the
// backend has none. No read is added: the numbers come from the one read of the result.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../src/tools/process/getStatus.js';
import { runStart } from '../../src/tools/run/startRun.js';
import { processWait } from '../../src/tools/process/wait.js';
import { SHOP_IDS } from '../golden/index.js';
import { registerAnalysisReadRoute } from '../fake-backend/routes/analysis.js';
import { registerDataRoutes } from '../fake-backend/routes/data.js';
import {
  planExecutionIds,
  registerExecutionRoutes,
  scriptRuns,
  type RunScript,
} from '../fake-backend/routes/executions.js';
import { registerFlowRoutes } from '../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../fake-backend/routes/status.js';
import { seedShop } from '../fake-backend/worlds/shop.js';
import { answering, person } from '../helpers/consentPerson.js';
import { createTestClock, settleClock } from '../helpers/clock.js';
import { callStart, ENV } from '../helpers/runStartCall.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};
const RAMP_2000 = { type: 'ramp_concurrency', vusers: 2000, ramp: 600 } as const;
const HANDLE = `test_run:${SHOP_IDS.executionPerf}`;

const SCRIPT: RunScript = {
  createdBeforeS: 2,
  startsAtS: 5,
  loadS: 600,
  end: 'completed',
  live: () => ({ rps: 690, p95: 910, errorRate: 0.006 }),
  final: { rps: 690, p95: 1120, errorRate: 0.006, peakUsers: 1850 },
  series: [10, 20, 30],
};

async function rig(script: RunScript): Promise<ToolRig> {
  const clock = createTestClock(NOW);
  const r = await toolRig({
    tools: [processGetStatus, runStart, processWait],
    elicit: answering(person()),
    world: (fake) => {
      scriptRuns(fake, clock, script);
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDataRoutes(fake);
      registerExecutionRoutes(fake);
      registerStatusRoutes(fake);
      registerAnalysisReadRoute(fake);
      seedShop(fake.store, { stage: 'data' });
      planExecutionIds(fake, [SHOP_IDS.executionPerf]);
    },
    clock,
    files: BOUND,
  });
  const started = await settleClock(
    r,
    callStart(r, {
      composition_id: 'checkout',
      environment_id: ENV.perf,
      profile: RAMP_2000,
      max_wait_s: 1,
    }),
  );
  expect(started.isError).toBe(false);
  return r;
}

interface Snapshot {
  phase?: string;
  live?: {
    rps: number | null;
    p95_ms: number | null;
    error_pct: number | null;
    users?: number;
  };
}

async function snapshot(r: ToolRig): Promise<Snapshot> {
  const result = await r.call('process_get_status', { operation: HANDLE, format: 'data' });
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as Snapshot;
}

describe('operation snapshot of a test run: live.users', () => {
  it('carries the stored peak of concurrent users once the run has finished', async () => {
    const r = await rig(SCRIPT);
    await r.clock.advance(700_000);
    const data = await snapshot(r);
    expect(data.phase).toBe('completed');
    expect(data.live).toEqual({ rps: 30, p95_ms: 1120, error_pct: 0.6, users: 1850 });
  });

  it('has no users while the run is in flight: the backend stores no peak yet', async () => {
    const r = await rig(SCRIPT);
    await r.clock.advance(404_000);
    const data = await snapshot(r);
    expect(data.phase).toBe('running');
    expect(data.live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
    expect(data.live).not.toHaveProperty('users');
  });

  it('has no users for a finished run whose backend holds no peak', async () => {
    const r = await rig({ ...SCRIPT, final: { rps: 690, p95: 1120, errorRate: 0.006 } });
    await r.clock.advance(700_000);
    const data = await snapshot(r);
    expect(data.phase).toBe('completed');
    expect(data.live).toEqual({ rps: 30, p95_ms: 1120, error_pct: 0.6 });
    expect(data.live).not.toHaveProperty('users');
  });
});
