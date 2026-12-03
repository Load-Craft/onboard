// `process_watch` follows a test that is running: the live frames of the socket wake a hanging wait with the reason
// `live`, the tracked operation is read from REST at most every 5 s, and the socket is held for the time of the
// waits and 30 s more. The backend is the fake one of the run tests; the socket is a real one, the clock is the test's.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { LIVE_IDLE_MS } from '../../../src/api/liveFeed.js';
import { JOIN_MS } from '../../../src/ops/watch.js';
import { processCancel } from '../../../src/tools/process/cancel.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { processWait } from '../../../src/tools/process/wait.js';
import { processWatch } from '../../../src/tools/process/watch.js';
import { runStart } from '../../../src/tools/run/startRun.js';
import { WRITER_BUILD } from '../../../src/workspace/build.js';
import { createProcessStore } from '../../../src/workspace/reducer.js';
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
import { answering, person } from '../../helpers/consentPerson.js';
import { createTestClock, settleClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { callStart, ENV } from '../../helpers/runStartCall.js';
import { noopSecretScope } from '../../helpers/scope.js';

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
const REST_MS = 5000;
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;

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

interface Answer {
  readonly v: number;
  readonly cursor: string;
  readonly changed: boolean;
  readonly timedOut: boolean;
  readonly full?: boolean;
  readonly reasons?: string[];
  readonly read?: string[];
  readonly live?: { handle: string; rps: number; users?: number; at: string };
  readonly operation?: {
    operation: string;
    phase?: string;
    live?: { rps: number | null; p95_ms: number | null; error_pct: number | null; users?: number };
  };
}

const asAnswer = (result: RigCallResult): Answer => {
  try {
    return JSON.parse(result.text) as Answer;
  } catch (error) {
    throw new Error(`not JSON: ${result.text}`, { cause: error });
  }
};

async function rig(files: Readonly<Record<string, string>> = BOUND): Promise<ToolRig> {
  const clock = createTestClock(NOW);
  return toolRig({
    tools: [processWatch, processGetStatus, runStart, processWait, processCancel],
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
    files,
    processServices: true,
  });
}

/** A test that is running when the call stops waiting; `afterS` more seconds pass before it returns. */
async function runningTest(r: ToolRig, afterS = 404): Promise<void> {
  const started = await settleClock(
    r,
    callStart(r, {
      composition_id: 'checkout',
      environment_id: ENV.perf,
      profile: RAMP_2000,
      max_wait_s: 1,
    }),
  );
  expect(started.isError, started.text).toBe(false);
  await r.clock.advance(afterS * 1000);
}

const socketOf = (r: ToolRig): ChannelStub<'gatlingExecution'> =>
  r.fake.channel('gatlingExecution', { execution_id: SHOP_IDS.executionPerf });

const metrics = (users: number, rps: number): { type: string; data: Record<string, number> } => ({
  type: 'live_metrics',
  data: { active_users: users, rps },
});

function call(r: ToolRig, args: Record<string, unknown> = {}): Promise<RigCallResult> {
  return r.call('process_watch', { format: 'data', from_panel: true, ...args });
}

async function answer(r: ToolRig, args: Record<string, unknown> = {}): Promise<Answer> {
  const result = await call(r, args);
  expect(result.isError, result.text).toBeFalsy();
  return asAnswer(result);
}

/** Starts a wait and returns once it hangs on the clock. */
async function hang(
  r: ToolRig,
  args: Record<string, unknown>,
): Promise<{ readonly wait: Promise<RigCallResult> }> {
  const pending = call(r, args);
  const until = Date.now() + 5000;
  while (r.clock.nextWakeAt() === undefined && Date.now() < until) {
    await new Promise<void>((done) => setTimeout(done, 5));
  }
  expect(r.clock.nextWakeAt(), 'the wait hangs on the clock').toBeDefined();
  return { wait: pending };
}

const settle = async (r: ToolRig, pending: Promise<RigCallResult>): Promise<Answer> =>
  asAnswer(await settleClock(r, pending, { stepMs: 50 }));

const restReads = (r: ToolRig): number =>
  r.fake.calls.filter(
    (entry) => entry.method === 'GET' && entry.path.includes('/gatling/executions/'),
  ).length;

const OTHER_SESSION = `
const fs = require('node:fs');
const [path, wanted, build] = process.argv.slice(1);
const old = JSON.parse(fs.readFileSync(path, 'utf8'));
const state = JSON.parse(fs.readFileSync(wanted, 'utf8'));
state.revision = old.revision + 1;
state.writer = { build, pid: process.pid, seq: 1 };
const temp = path + '.' + process.pid + '.tmp';
fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\\n');
fs.renameSync(temp, path);
`;

describe('process_watch follows a running test: frames', () => {
  it('a frame wakes the wait with the reason live and the numbers of the frame', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r, { operation: HANDLE });
    const { wait } = await hang(r, { since: first.cursor, operation: HANDLE, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    const before = r.clock.now();
    stub.emit(metrics(412, 700.5));
    const next = await settle(r, wait);
    expect(next).toMatchObject({ changed: true, timedOut: false });
    expect(next.reasons).toContain('live');
    expect(next.live).toMatchObject({ handle: HANDLE, users: 412, rps: 700.5 });
    expect(Number.isNaN(Date.parse(next.live?.at ?? ''))).toBe(false);
    expect(next.cursor).not.toBe(first.cursor);
    // woken at once, then the 200 ms that join what comes in together
    expect(r.clock.now() - before).toBeGreaterThanOrEqual(JOIN_MS);
    expect(r.clock.now() - before).toBeLessThan(JOIN_MS + 300);
    expect(stub.opened).toBe(1);
    r.assertClean();
  });

  it('frames that come within the join are one answer with the newest numbers', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r, { operation: HANDLE });
    const { wait } = await hang(r, { since: first.cursor, operation: HANDLE, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit(metrics(10, 1.5));
    stub.emit(metrics(20, 2.5));
    stub.emit(metrics(30, 3.5));
    const next = await settle(r, wait);
    expect(next.live).toMatchObject({ users: 30, rps: 3.5 });
  });

  it('a frame that came between two calls answers the next call at once', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r);
    const { wait } = await hang(r, { since: first.cursor, timeout_s: 1 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    const quiet = await settle(r, wait);
    expect(quiet).toMatchObject({ changed: false, timedOut: true });
    stub.emit(metrics(77, 8.5));
    await new Promise<void>((done) => setTimeout(done, 50));
    const before = r.clock.now();
    const next = await answer(r, { since: quiet.cursor });
    expect(r.clock.now()).toBe(before);
    expect(next.reasons).toEqual(['live']);
    expect(next.live).toMatchObject({ users: 77, rps: 8.5 });
  });

  it('a test that another session started, seen in the file during the wait, is followed from then on', async () => {
    const r = await rig();
    await runningTest(r);
    const path = join(r.workspace, 'loadcraft', '.cache', 'state.json');
    interface Held {
      revision: number;
      writer?: unknown;
      operations?: Record<string, unknown>;
      process: Record<string, { operations: unknown[] }>;
    }
    const read = (): Held => JSON.parse(readFileSync(path, 'utf8')) as Held;
    // what a second session does: the whole file replaced by a rename, one revision further
    const write = (state: Held): void => {
      const wanted = `${path}.wanted.json`;
      writeFileSync(wanted, JSON.stringify(state));
      execFileSync(process.execPath, ['-e', OTHER_SESSION, path, wanted, WRITER_BUILD], {
        stdio: 'pipe',
      });
    };
    // the run is not in the file for now: nothing runs here
    const whole = read();
    const key = Object.keys(whole.process)[0] ?? '';
    const rows = whole.process[key]?.operations ?? [];
    const entries = whole.operations ?? {};
    expect(rows).toHaveLength(1);
    const gone = structuredClone(whole);
    (gone.process[key] ?? { operations: [] }).operations = [];
    gone.operations = {};
    write(gone);
    const stub = socketOf(r);
    const first = await answer(r);
    const { wait } = await hang(r, { since: first.cursor, timeout_s: 25 });
    expect(stub.opened).toBe(0);
    // the other session writes its run
    const back = read();
    (back.process[key] ?? { operations: [] }).operations = rows;
    back.operations = entries;
    write(back);
    const seen = await settle(r, wait);
    expect(seen.reasons).toContain('state');
    const { wait: second } = await hang(r, { since: seen.cursor, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open for the other run');
    stub.emit(metrics(5, 6.5));
    const next = await settle(r, second);
    expect(next.reasons).toContain('live');
    expect(next.live).toMatchObject({ handle: HANDLE, users: 5, rps: 6.5 });
  });
});

describe('process_watch follows a running test: the socket', () => {
  it('opens no subscription without a running test and asks the backend nothing', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait } = await hang(r, { since: first.cursor, timeout_s: 3 });
    const next = await settle(r, wait);
    expect(next.timedOut).toBe(true);
    expect(socketOf(r).opened).toBe(0);
    expect(r.fake.calls).toEqual([]);
  });

  it('holds the socket while a wait hangs and for 30 s after it, then closes it', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r, { operation: HANDLE });
    const { wait } = await hang(r, { since: first.cursor, operation: HANDLE, timeout_s: 3 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit(metrics(1, 1));
    const ended = await settle(r, wait);
    expect(ended.reasons).toContain('live');
    await r.clock.advance(LIVE_IDLE_MS - 2000);
    expect(stub.connections).toBe(1);
    await r.clock.advance(4000);
    await waitFor(() => stub.connections === 0, 'the socket to close after the grace');
    expect(stub.opened).toBe(1);
  });

  it('keeps one socket across consecutive waits', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    let cursor = (await answer(r, { operation: HANDLE })).cursor;
    for (let round = 0; round < 3; round += 1) {
      const { wait } = await hang(r, { since: cursor, operation: HANDLE, timeout_s: 25 });
      await waitFor(() => stub.connections === 1, 'the subscription to open');
      stub.emit(metrics(round + 1, round + 0.5));
      const next = await settle(r, wait);
      expect(next.live?.users).toBe(round + 1);
      cursor = next.cursor;
    }
    expect(stub.opened).toBe(1);
  });

  it('puts no secret in the answer', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r, { operation: HANDLE });
    const { wait } = await hang(r, { since: first.cursor, operation: HANDLE, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit(metrics(9, 9.5));
    const result = await settleClock(r, wait, { stepMs: 50 });
    expect(result.text).not.toContain(CANARY);
    r.assertClean();
  });
});

describe('process_watch follows a running test: REST', () => {
  it('reads the tracked operation from REST at most once in 5 s, however often frames wake the call', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const before = restReads(r);
    const started = r.clock.now();
    let answerOf = await answer(r, { operation: HANDLE });
    let sawOperation = false;
    for (let round = 0; round < 12; round += 1) {
      const { wait } = await hang(r, {
        since: answerOf.cursor,
        operation: HANDLE,
        timeout_s: 25,
      });
      if (round === 0) await waitFor(() => stub.connections === 1, 'the subscription to open');
      stub.emit(metrics(round + 1, round + 0.5));
      answerOf = await settle(r, wait);
      if (answerOf.operation !== undefined) sawOperation = true;
      await r.clock.advance(700);
    }
    const seconds = (r.clock.now() - started) / 1000;
    // one reading of an operation is two requests (the row and its numbers): at most one reading per 5 s, the first at once
    const readings = (restReads(r) - before) / 2;
    expect(readings).toBeLessThanOrEqual(Math.floor((seconds * 1000) / REST_MS) + 1);
    expect(readings).toBeGreaterThanOrEqual(2);
    expect(sawOperation).toBe(true);
  });

  it('an answer from REST carries the snapshot of the operation with the percentile of REST and the users of the socket', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const first = await answer(r, { operation: HANDLE });
    const { wait } = await hang(r, { since: first.cursor, operation: HANDLE, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit(metrics(321, 654.5));
    const frame = await settle(r, wait);
    const { wait: later } = await hang(r, {
      since: frame.cursor,
      operation: HANDLE,
      timeout_s: 25,
    });
    // nothing comes from the socket: the 5 s of REST end the wait
    const next = await settle(r, later);
    expect(next.reasons).toContain('operation');
    expect(next.operation).toMatchObject({ operation: HANDLE, phase: 'running' });
    expect(next.operation?.live?.p95_ms).toBe(910);
  });

  it('asks REST nothing for a call that tracks no operation', async () => {
    const r = await rig();
    await runningTest(r);
    const stub = socketOf(r);
    const before = restReads(r);
    const first = await answer(r);
    const { wait } = await hang(r, { since: first.cursor, timeout_s: 25 });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit(metrics(4, 4.5));
    const next = await settle(r, wait);
    expect(next.live).toMatchObject({ users: 4 });
    expect(next.operation).toBeUndefined();
    expect(restReads(r)).toBe(before);
  });
});

describe('process_watch: the cursor and a restart of the server', () => {
  it('names the server in the cursor, and a cursor of another server is a full read', async () => {
    const r = await rig();
    // a file with a first write, as a tool of the model leaves it
    await createProcessStore(r.workspace, {
      secrets: noopSecretScope(),
      clock: { now: () => NOW },
    }).applyUpdate(SHOP_IDS.project, TOUCH, { tool: 'test_tool' });
    const first = await answer(r);
    const [epoch, revision, seq] = first.cursor.split('.');
    expect(seq).toMatch(/^[0-9a-f]{8}-0$/u);
    // the same file under a server that has started since: its memory (frames, phases) is gone
    const file = readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8');
    const again = await rig({ ...BOUND, 'loadcraft/.cache/state.json': file });
    const same = await answer(again);
    expect(same.cursor.split('.').slice(0, 2)).toEqual([epoch, revision]);
    expect(same.cursor).not.toBe(first.cursor);
    const result = await answer(again, { since: first.cursor });
    expect(result).toMatchObject({ changed: true, full: true });
    // its own cursor is good
    const quiet = await hang(again, { since: same.cursor, timeout_s: 2 });
    expect((await settle(again, quiet.wait)).timedOut).toBe(true);
  });
});
