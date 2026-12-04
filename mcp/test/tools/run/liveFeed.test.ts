// Users and rate of a running test from the live socket of the run, in the snapshot of the
// operation and in the progress of a wait. One subscription per run, token only in a header,
// REST after 5 s of silence or when the socket is gone, never a wait for the socket.

import { answering, person } from '../../helpers/consentPerson.js';
import { callStart, ENV } from '../../helpers/runStartCall.js';

import { describe, expect, it } from 'vitest';

import { LIVE_IDLE_MS, LIVE_RETRY_MS, LIVE_STALE_MS } from '../../../src/api/liveFeed.js';
import { processCancel } from '../../../src/tools/process/cancel.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { processWait } from '../../../src/tools/process/wait.js';
import { runStart } from '../../../src/tools/run/startRun.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerAnalysisReadRoute } from '../../fake-backend/routes/analysis.js';
import { registerDataRoutes } from '../../fake-backend/routes/data.js';
import {
  planExecutionIds,
  registerExecutionRoutes,
  scriptRuns,
  type RunScript,
} from '../../fake-backend/routes/executions.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import type { ChannelStub } from '../../fake-backend/server.js';
import { waitFor } from '../../helpers/async.js';
import { createTestClock, settleClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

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

/** From 390 s of load: 690 requests/s, p95 910 ms, 0.6% errors (REST). */
const PERF: RunScript = {
  createdBeforeS: 2,
  startsAtS: 5,
  loadS: 600,
  end: 'completed',
  live: (elapsed) =>
    elapsed >= 390
      ? { rps: 690, p95: 910, errorRate: 0.006 }
      : { rps: 100, p95: 300, errorRate: 0 },
  final: { rps: 690, p95: 1120, errorRate: 0.006 },
  series: [10, 20, 30],
};

async function rig(): Promise<ToolRig> {
  const clock = createTestClock(NOW);
  return toolRig({
    tools: [processGetStatus, runStart, processWait, processCancel],
    elicit: answering(person()),
    world: (fake) => {
      scriptRuns(fake, clock, PERF);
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
    // The subscription belongs to the process, as the real one does: one set of services for every call.
    processServices: true,
  });
}

/** A test that is running when the call stops waiting; `afterS` more seconds pass before it returns. */
async function runningTest(r: ToolRig, afterS: number): Promise<void> {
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
  await r.clock.advance(afterS * 1000);
}

interface Snapshot {
  phase?: string;
  live?: { rps: number | null; p95_ms: number | null; error_pct: number | null; users?: number };
}

async function snapshot(r: ToolRig): Promise<Snapshot> {
  const result = await r.call('process_get_status', { operation: HANDLE, format: 'data' });
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as Snapshot;
}

const socketOf = (r: ToolRig): ChannelStub<'gatlingExecution'> =>
  r.fake.channel('gatlingExecution', { execution_id: SHOP_IDS.executionPerf });

const metrics = (users: number, rps: number): { type: string; data: Record<string, number> } => ({
  type: 'live_metrics',
  data: { active_users: users, rps },
});

/** Snapshots taken until `ready` holds: frames cross a real socket, the test clock does not move. */
async function until(r: ToolRig, ready: (s: Snapshot) => boolean): Promise<Snapshot> {
  let last: Snapshot = {};
  for (let tries = 0; tries < 400; tries += 1) {
    last = await snapshot(r);
    if (ready(last)) return last;
    await new Promise<void>((done) => setTimeout(done, 5));
  }
  throw new Error(`the snapshot never became what the test waits for: ${JSON.stringify(last)}`);
}

const withUsers = (s: Snapshot): boolean => s.live?.users !== undefined;

/** A subscription that is open and has delivered a frame, the way a mod polling the snapshot gets one. */
async function liveRun(
  r: ToolRig,
  users = 412,
  rps = 700.5,
): Promise<ChannelStub<'gatlingExecution'>> {
  await runningTest(r, 404);
  const stub = socketOf(r);
  await snapshot(r);
  await waitFor(() => stub.connections === 1, 'the subscription to open');
  stub.emit(metrics(users, rps));
  await until(r, withUsers);
  return stub;
}

describe('live numbers of a running test', () => {
  it('opens a subscription on the first reading, which reads REST; later readings fold the frame in', async () => {
    const r = await rig();
    await runningTest(r, 404);
    const stub = socketOf(r);
    expect(stub.opened).toBe(0);

    // No frame yet and no wait for the socket: the numbers are REST's, and carry no users.
    const first = await snapshot(r);
    expect(first.live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');

    stub.emit(metrics(412, 700.5));
    const folded = await until(r, withUsers);
    // Users and rate from the frame; the percentile and the error share stay from REST.
    expect(folded.live).toEqual({ rps: 700.5, p95_ms: 910, error_pct: 0.6, users: 412 });
    r.assertClean();
  });

  it('keeps one subscription per run, however often it is read', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    for (let reading = 0; reading < 5; reading += 1) await snapshot(r);
    expect(stub.opened).toBe(1);
    expect(stub.connections).toBe(1);
  });

  it('puts the token in a header only: the address carries the project and nothing secret', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    expect(stub.addresses).toEqual([
      `/ws/gatling/executions/${SHOP_IDS.executionPerf}?project_id=${SHOP_IDS.project}`,
    ]);
    // The fake refuses a handshake without the bearer header or with a token in the address, so an
    // open socket is proof; the canary is the token of the rig.
    for (const address of stub.addresses) expect(address).not.toContain(CANARY);
    r.assertClean();
  });

  it('takes the next frame over the last, and never shows a frame as the REST numbers', async () => {
    const r = await rig();
    const stub = await liveRun(r, 100, 50);
    stub.emit(metrics(250, 75.5));
    const next = await until(r, (s) => s.live?.users === 250);
    expect(next.live).toEqual({ rps: 75.5, p95_ms: 910, error_pct: 0.6, users: 250 });
  });

  it('falls back to REST when no frame came for 5 s, with no users', async () => {
    const r = await rig();
    await liveRun(r);
    await r.clock.advance(LIVE_STALE_MS + 1000);
    const later = await snapshot(r);
    expect(later.live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
  });

  it('falls back to REST at once when the backend closes the socket, and opens it again after a pause', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    stub.close(1011);
    await waitFor(() => stub.connections === 0, 'the socket to close');
    expect((await snapshot(r)).live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
    expect(stub.opened).toBe(1);

    // Not before the pause: reading a run is not a reason to knock on a closed door.
    await r.clock.advance(LIVE_RETRY_MS - 1000);
    await snapshot(r);
    expect(stub.opened).toBe(1);

    await r.clock.advance(2000);
    await snapshot(r);
    await waitFor(() => stub.connections === 1, 'the subscription to open again');
    stub.emit(metrics(9, 8.5));
    expect((await until(r, withUsers)).live).toMatchObject({ users: 9, rps: 8.5 });
    expect(stub.opened).toBe(2);
  });

  it('does not open the socket again after the backend closed it normally (the end of the run)', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    stub.close(1000);
    await waitFor(() => stub.connections === 0, 'the socket to close');
    expect((await snapshot(r)).live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
    // long past the pause after which a lost socket is opened again; the opening runs in the background, so
    // each read is given real time to reach the socket before the count is read
    for (let step = 0; step < 3; step += 1) {
      await r.clock.advance(LIVE_RETRY_MS + 1000);
      await snapshot(r);
      await new Promise<void>((done) => setTimeout(done, 150));
    }
    expect(stub.opened).toBe(1);
  });

  it('reads REST alone when the socket cannot be opened, and says nothing is wrong', async () => {
    const r = await rig();
    await runningTest(r, 404);
    r.fake.faults.blockWebSocket();
    for (let reading = 0; reading < 3; reading += 1) {
      expect((await snapshot(r)).live).toEqual({ rps: 690, p95_ms: 910, error_pct: 0.6 });
      await new Promise<void>((done) => setTimeout(done, 20));
    }
    expect(socketOf(r).opened).toBe(0);
    r.assertClean();
  });

  it('closes the subscription when the run is no longer running, and does not open it again', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    // Read now and then, as a status bar does, until the run is over.
    let phase: string | undefined = 'running';
    for (let step = 0; step < 40 && phase === 'running'; step += 1) {
      await r.clock.advance(20_000);
      phase = (await snapshot(r)).phase;
    }
    expect(phase).toBe('completed');
    await waitFor(() => stub.connections === 0, 'the subscription to close with the run');
    await snapshot(r);
    expect(stub.opened).toBe(1);
  });

  it('closes it when the test is cancelled', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    const cancelled = await r.call('process_cancel', { operation: HANDLE });
    expect(cancelled.isError, cancelled.text).toBe(false);
    await waitFor(() => stub.connections === 0, 'the subscription to close with the cancel');
  });

  it('closes it when nobody reads the run any more (a wait that was aborted, a bar that went away)', async () => {
    const r = await rig();
    const stub = await liveRun(r);
    await r.clock.advance(LIVE_IDLE_MS + 1000);
    await waitFor(() => stub.connections === 0, 'the idle subscription to close');
    expect(stub.opened).toBe(1);
  });

  it('opens no subscription for a run that is still being built, or for a handle the workspace does not know', async () => {
    const r = await rig();
    await runningTest(r, 1);
    expect((await snapshot(r)).phase).toBe('building');
    const stub = socketOf(r);
    expect(stub.opened).toBe(0);
    const unknown = await r.call('process_get_status', {
      operation: 'test_run:0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00',
      format: 'data',
    });
    expect(unknown.isError).toBe(true);
    expect(
      r.fake.channel('gatlingExecution', { execution_id: '0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00' })
        .opened,
    ).toBe(0);
    expect(stub.opened).toBe(0);
  });

  it('shows users and rate in the progress of a wait as well', async () => {
    const r = await rig();
    const stub = await liveRun(r, 321, 777.5);
    const waited = await settleClock(
      r,
      r.call('process_wait', { operation: HANDLE, max_wait_s: 4 }),
    );
    expect(waited.isError, waited.text).toBe(false);
    expect(waited.text).toContain('778 requests/s');
    expect(stub.opened).toBe(1);
  });

  it('leaves masking alone: names of the target stay masked, and no number carries a secret', async () => {
    const r = await rig();
    await liveRun(r);
    const result = await r.call('process_get_status', { operation: HANDLE, format: 'data' });
    expect(result.text).not.toContain(CANARY);
    r.assertClean();
  });
});
