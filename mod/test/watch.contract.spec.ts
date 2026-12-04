// Vitest file (see status.spec.ts for the name). The contract between `process_watch` and the mod: the REAL tool
// runs on a tool rig with the arguments the mod sends (`format: "data"`, `from_panel: true`), and the exact answer
// goes through `parseWatch`, `staleSections` and `wantsStatus`. Hand-made answers (watchKit.ts) say what the mod
// does with a reason; this file says which reasons the server really sends for what happened in the workspace.

import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { parseWatch, staleSections, wantsStatus, type WatchAnswer } from '../src/watch.js';
import { createLogger } from '../../mcp/src/log.js';
import { processGetStatus } from '../../mcp/src/tools/process/getStatus.js';
import { processWatch } from '../../mcp/src/tools/process/watch.js';
import { processCancel } from '../../mcp/src/tools/process/cancel.js';
import { processWait } from '../../mcp/src/tools/process/wait.js';
import { runStart } from '../../mcp/src/tools/run/startRun.js';
import { buildSelfCheckView } from '../../mcp/src/tools/selfCheckStateView.js';
import { WRITER_BUILD } from '../../mcp/src/workspace/build.js';
import { createStateCache } from '../../mcp/src/workspace/cache.js';
import { createProcessStore } from '../../mcp/src/workspace/reducer.js';
import { registerAnalysisReadRoute } from '../../mcp/test/fake-backend/routes/analysis.js';
import { registerDataRoutes } from '../../mcp/test/fake-backend/routes/data.js';
import {
  planExecutionIds,
  registerExecutionRoutes,
  scriptRuns,
} from '../../mcp/test/fake-backend/routes/executions.js';
import { registerFlowRoutes } from '../../mcp/test/fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../mcp/test/fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../mcp/test/fake-backend/routes/status.js';
import { seedShop } from '../../mcp/test/fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../mcp/test/golden/index.js';
import { waitFor } from '../../mcp/test/helpers/async.js';
import { answering, person } from '../../mcp/test/helpers/consentPerson.js';
import { createTestClock, settleClock } from '../../mcp/test/helpers/clock.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../mcp/test/helpers/rig.js';
import { callStart, ENV } from '../../mcp/test/helpers/runStartCall.js';
import { noopSecretScope } from '../../mcp/test/helpers/scope.js';

const START = Date.parse('2026-12-02T10:00:00Z');
const PROJECT = '11111111-1111-4111-8111-111111111111';
const RUN = 'test_run:0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00';
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;

/** What another session does to the file: one more revision, and rows of operations added or ended. */
const WRITER = `
const fs = require('node:fs');
const [path, text] = process.argv.slice(1);
const patch = JSON.parse(text);
const state = JSON.parse(fs.readFileSync(path, 'utf8'));
state.revision += 1;
state.writer = { build: patch.build, pid: process.pid, seq: 1 };
if (patch.operations) state.process[patch.key].operations.push(...patch.operations);
if (patch.finish) {
  for (const row of state.process[patch.key].operations) if (row.handle === patch.finish) row.status = 'done';
}
const temp = path + '.' + process.pid + '.tmp';
fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\\n');
fs.renameSync(temp, path);
`;

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');

function otherSession(r: ToolRig, patch: Record<string, unknown>): void {
  execFileSync(
    process.execPath,
    ['-e', WRITER, stateFile(r), JSON.stringify({ key: PROJECT, build: WRITER_BUILD, ...patch })],
    { stdio: 'pipe' },
  );
}

const runningRow = (handle = RUN): Record<string, unknown> => ({
  handle,
  kind: 'test_run',
  module: 'run',
  tool: 'run_start',
  status: 'running',
  started_at: new Date(START).toISOString(),
  updated_at: new Date(START).toISOString(),
});

async function fileRig(): Promise<ToolRig> {
  const r = await toolRig({
    tools: [processWatch, processGetStatus],
    clock: createTestClock(START),
    processServices: true,
  });
  await createProcessStore(r.workspace, {
    secrets: noopSecretScope(),
    clock: { now: () => START },
  }).applyUpdate(PROJECT, TOUCH, { tool: 'test_tool' });
  return r;
}

function call(r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> {
  return r.call('process_watch', { format: 'data', from_panel: true, ...args });
}

/** The answer as `$.mcp.call` hands it to the mod, read by the mod's own parser. */
function asMod(result: RigCallResult): WatchAnswer {
  const parsed = parseWatch({
    content: [{ type: 'text', text: result.text }],
    isError: result.isError,
  });
  if (typeof parsed === 'string') throw new Error(`the mod read ${parsed}: ${result.text}`);
  return parsed;
}

async function now(r: ToolRig, args: Record<string, unknown> = {}): Promise<WatchAnswer> {
  return asMod(await call(r, args));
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

const settle = async (r: ToolRig, pending: Promise<RigCallResult>): Promise<WatchAnswer> =>
  asMod(await settleClock(r, pending, { stepMs: 50 }));

describe('process_watch → the mod: what a write of the workspace makes stale', () => {
  it('the progress of a long call, written every second, makes no section stale and asks no read', async () => {
    const r = await fileRig();
    otherSession(r, { operations: [runningRow()] });
    const bars = createStateCache(r.workspace, {
      logger: createLogger({ level: 'error', sink: () => undefined }),
      secrets: noopSecretScope(),
      clock: r.clock,
    });
    let cursor = (await now(r)).cursor;
    const stale: string[] = [];
    const reasons = new Set<string>();
    for (let second = 1; second <= 5; second += 1) {
      await r.clock.advance(1000);
      const { wait: pending } = await hang(r, { since: cursor, timeout_s: 5 });
      // the bar of the call and, once a second at most, the progress of the row of its operation
      await bars.setProgress('call-1', {
        tool: 'run_start',
        handle: RUN,
        stage: 'running',
        percent: second * 10,
        startedAt: START,
      });
      const answer = await settle(r, pending);
      expect(answer.changed).toBe(true);
      for (const reason of answer.reasons) reasons.add(reason);
      stale.push(...staleSections(answer));
      expect(wantsStatus(answer)).toBe(false);
      cursor = answer.cursor;
    }
    expect([...reasons]).toEqual(['progress']);
    expect(stale).toEqual([]);
    r.assertClean();
  });

  it('the end of an operation asks for a read of the status and makes the sections stale', async () => {
    const r = await fileRig();
    otherSession(r, { operations: [runningRow()] });
    const first = await now(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 5 });
    otherSession(r, { finish: RUN });
    const answer = await settle(r, pending);
    expect(answer.reasons).toEqual(expect.arrayContaining(['ended', 'runs']));
    expect(wantsStatus(answer)).toBe(true);
    expect(staleSections(answer)).toEqual(expect.arrayContaining(['runs']));
  });

  it('a change of the state besides the progress (a new operation) makes the sections stale', async () => {
    const r = await fileRig();
    const first = await now(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 5 });
    otherSession(r, { operations: [runningRow()] });
    const answer = await settle(r, pending);
    expect(answer.reasons).toContain('state');
    expect(staleSections(answer)).toEqual(expect.arrayContaining(['runs', 'flows']));
  });
});

describe('process_watch → the mod: a self-check in progress', () => {
  it('a write of its view is progress: it makes no section stale and asks no read', async () => {
    const r = await fileRig();
    const views = createStateCache(r.workspace, {
      logger: createLogger({ level: 'error', sink: () => undefined }),
      secrets: noopSecretScope(),
      clock: r.clock,
    });
    let cursor = (await now(r)).cursor;
    const stale: string[] = [];
    const reasons = new Set<string>();
    // the view changes as the check goes on: here its environment, then back
    for (const environment of ['perf', 'qa', 'perf']) {
      await r.clock.advance(1000);
      const { wait: pending } = await hang(r, { since: cursor, timeout_s: 5 });
      await views.set('selfCheckViews', 'call-1', buildSelfCheckView(environment, []));
      const answer = await settle(r, pending);
      expect(answer.changed).toBe(true);
      for (const reason of answer.reasons) reasons.add(reason);
      stale.push(...staleSections(answer));
      expect(wantsStatus(answer)).toBe(false);
      cursor = answer.cursor;
    }
    expect([...reasons]).toEqual(['progress']);
    expect(stale).toEqual([]);
    r.assertClean();
  });
});

describe('process_watch → the mod: a live frame', () => {
  const NOW = Date.parse('2026-11-22T11:00:00Z');
  const HANDLE = `test_run:${SHOP_IDS.executionPerf}`;

  it('reaches the mod with the handle, the users and the requests per second of the frame', async () => {
    const clock = createTestClock(NOW);
    const r = await toolRig({
      tools: [processWatch, processGetStatus, runStart, processWait, processCancel],
      elicit: answering(person()),
      world: (fake) => {
        scriptRuns(fake, clock, {
          createdBeforeS: 2,
          startsAtS: 5,
          loadS: 600,
          end: 'completed',
          live: () => ({ rps: 100, p95: 300, errorRate: 0 }),
          final: { rps: 100, p95: 300, errorRate: 0 },
          series: [10, 20, 30],
        });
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
      files: {
        'loadcraft/project.json': JSON.stringify({
          schema: 1,
          url: 'https://app.loadcraft.io',
          project: { id: SHOP_IDS.project, name: 'shop' },
        }),
      },
      processServices: true,
    });
    const started = await settleClock(
      r,
      callStart(r, {
        composition_id: 'checkout',
        environment_id: ENV.perf,
        profile: { type: 'ramp_concurrency', vusers: 2000, ramp: 600 },
        max_wait_s: 1,
      }),
    );
    expect(started.isError, started.text).toBe(false);
    await r.clock.advance(404_000);
    const stub = r.fake.channel('gatlingExecution', { execution_id: SHOP_IDS.executionPerf });
    const first = await now(r, { operation: HANDLE });
    const { wait: pending } = await hang(r, {
      since: first.cursor,
      operation: HANDLE,
      timeout_s: 25,
    });
    await waitFor(() => stub.connections === 1, 'the subscription to open');
    stub.emit({ type: 'live_metrics', data: { active_users: 412, rps: 700.5 } });
    const answer = await settle(r, pending);
    expect(answer.reasons).toContain('live');
    expect(answer.live).toMatchObject({ handle: HANDLE, users: 412, rps: 700.5 });
    expect(staleSections(answer)).toEqual([]);
    r.assertClean();
  });
});
