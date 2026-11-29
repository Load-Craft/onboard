// `flows_retry_walk` (module flows) on the card of a tool that sends load to the target (level 3,
// reason traffic), no lowering: one path of a finished walk is driven again in the browser (part=path:
// the card reads the walk, the path and the preview of the re-drive; the yes starts it and the call
// follows it on the run's channel through the walk's operation kind `record_run`), or its flow is built
// again from the saved drive (part=flow: one request). The fake backend is compared, not only the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { flowsRetryWalk } from '../../../src/tools/flows/retryWalk.js';
import { processCancel } from '../../../src/tools/processCancel.js';
import { processWait } from '../../../src/tools/processWait.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { newProcess } from '../../../src/workspace/migrate.js';
import { registerDescribeRoutes } from '../../fake-backend/routes/describe.js';
import { FLOW_COLLECTIONS, registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import {
  registerFlowWriteRoutes,
  seedWalk,
  seedWalkNote,
} from '../../fake-backend/routes/flowWrites.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import {
  plantFinishedWalk,
  registerRedriveRoutes,
  seedRedrivePlan,
  type PlantedPath,
  type RedrivePlan,
} from '../../fake-backend/routes/redrive.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedSklep, SKLEP_WORLD_IDS } from '../../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../../golden/index.js';
import {
  BACKEND_CANARY,
  CANARY,
  CANARY_PREFIX_LENGTH,
  SHAPE_CANARY,
} from '../../helpers/canary.js';
import { createTestClock, settleClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

vi.setConfig({ testTimeout: 120_000 });

const TOOL = 'flows_retry_walk';
const PROJECT = SKLEP_IDS.project;
const NOW = Date.parse('2026-11-28T10:00:00Z');
const WALK = '2481a3f0-0099-4d5b-b7a2-1f8e3c0d6a94';
const HANDLE = `r-${WALK.slice(0, 8)}`;
const OPERATION = `record_run:${WALK}`;
const FLOW_A = SKLEP_WORLD_IDS.flowPrzegladanie;
const FLOW_B = SKLEP_WORLD_IDS.flowKonto;
const UNKNOWN_WALK = '2481a3f0-0aaa-4d5b-b7a2-1f8e3c0d6a94';

const PATHS: readonly PlantedPath[] = [
  { name: 'browsing', flow_id: FLOW_A, flow_version: 2, step_count: 5, attempts: 1 },
  { name: 'account', flow_id: FLOW_B, flow_version: 2, step_count: 3, attempts: 1 },
  { name: 'payment', status: 'failed', step_count: 4, attempts: 2, failure_reason: 'no button' },
];

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly plan?: RedrivePlan;
  readonly walkStatus?: string;
  readonly targetUrl?: string;
  readonly paths?: readonly PlantedPath[];
  readonly state?: boolean;
  readonly setup?: (fake: Fake) => void;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  const files: Record<string, string> = {
    'loadcraft/project.json': JSON.stringify({
      schema: 1,
      url: 'https://app.loadcraft.io',
      project: { id: PROJECT, name: 'sklep' },
    }),
  };
  if (options.state === true) {
    const empty = newProcess(PROJECT, '2026-11-27T12:00:00.000Z');
    files['loadcraft/.cache/state.json'] = JSON.stringify({
      schema: 3,
      process: { [PROJECT]: { ...empty, ids: { ...empty.ids, walk_id: WALK } } },
    });
  }
  return toolRig({
    tools: [flowsRetryWalk, processWait, processCancel],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDescribeRoutes(fake);
      registerFlowWriteRoutes(fake);
      registerRedriveRoutes(fake);
      seedSklep(fake.store, { stage: 'flows' });
      plantFinishedWalk(fake, {
        runId: WALK,
        projectId: PROJECT,
        paths: options.paths ?? PATHS,
        ...(options.walkStatus === undefined ? {} : { status: options.walkStatus }),
        ...(options.targetUrl === undefined ? {} : { targetUrl: options.targetUrl }),
      });
      seedWalk(fake.store, PROJECT, WALK);
      seedWalkNote(fake.store, WALK, {
        id: 'n1',
        step_id: 's4',
        text: 'Wait for the spinner.',
        path_index: 0,
        step_number: 4,
      });
      if (options.plan !== undefined) seedRedrivePlan(fake.store, WALK, options.plan);
      options.setup?.(fake);
    },
    clock: createTestClock(NOW),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files,
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const call = (r: ToolRig, args: Record<string, unknown>) =>
  settleClock(r, r.call(TOOL, { walk_id: WALK, ...args }), { limitMs: 400_000 });
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const writes = (r: ToolRig) =>
  r.fake.calls.filter((c) => c.method === 'POST' && /\/(retry-drive|retry)$/u.test(c.path));
const drives = (r: ToolRig) => writes(r).filter((c) => c.path.endsWith('/retry-drive'));
const rebuilds = (r: ToolRig) => writes(r).filter((c) => !c.path.endsWith('/retry-drive'));
const channelOf = (r: ToolRig) => r.fake.channel('describe', { project_id: PROJECT, run_id: WALK });
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};
const flowName = (r: ToolRig, id: string): string =>
  r.fake.store.collection<{ id: string; name: string }>(FLOW_COLLECTIONS.flows).get(id)?.name ?? '';
const stateOf = (r: ToolRig) =>
  JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    process: Record<
      string,
      {
        ids: { flow_ids: string[] };
        operations: { handle: string; status: string }[];
        steps: { flows: { checks: { flows_built?: { ok: boolean | null } } } };
      }
    >;
    opPayloads?: Record<string, unknown>;
  };

interface WalkData {
  readonly walk_id: string;
  readonly path_index: number;
  readonly part: string;
  readonly attempt: number | null;
  readonly from_step: number | null;
  readonly status: string;
  readonly flow: { id: string; name: string; version: number } | null;
  readonly note: string | null;
}

describe('flows_retry_walk: the card', () => {
  it('carries its catalog entry, is on the card of a tool for the target, and is not pre-allowed', () => {
    expectCatalogEntry(flowsRetryWalk);
    expect(flowsRetryWalk.implemented).toBe(true);
    expect(flowsRetryWalk.onCard).toBe(true);
    expect(flowsRetryWalk.catalog.install_allow).toBe(false);
    expect(flowsRetryWalk.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('a path card starts with the warning that it drives the browser, and shows what is re-driven', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { path_index: 0, part: 'path' });
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Retry path 0 of the walk');
    expect(lines[1]).toBe('  This drives the browser again: real actions in the target.');
    expect(lines).toContain(`  Walk: [${HANDLE}] (completed) at https://shop.example.test`);
    expect(lines).toContain('  Path 0: "browsing" (saved, 5 steps, attempts so far: 1)');
    expect(lines).toContain('  Notes at this path: 1');
    expect(lines).toContain(
      '  Drives again from step 4 (replays 3 earlier steps, skips 0; the journey has 6 steps).',
    );
    expect(lines).toContain('  Warning: Step 2 sends changes to the target.');
    expect(lines).toContain('Cost: LLM agent; real actions in the target when part=path');
    expect(lines).toContain(
      'Can be undone: flows_delete removes the new flow; what the walk did in the target stays',
    );
    expect(lines).toContain(
      'Asked on its own: this sends real load to the target. It is asked every time.',
    );
    expect(writes(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'queued',
      args: 'Retry path 0 of the walk',
    });
  });

  it('a given from_step is the one previewed and shown; a flow card drives nothing and says so', async () => {
    const r = await rig();
    const asked = await call(r, { path_index: 0, part: 'path', from_step: 2 });
    expect(asked.text).toContain(
      '  Drives again from step 2 (replays 1 earlier steps, skips 0; the journey has 6 steps).',
    );
    const flow = await call(r, { path_index: 0, part: 'flow' });
    const lines = flow.text.split('\n');
    expect(lines[1]).toBe(
      '  Builds the flow of this path again from the saved drive: one model call, nothing is driven in the target.',
    );
    expect(lines.join('\n')).not.toContain('drives the browser');
    expect(
      r.fake.calls.filter((c) => c.path.endsWith('/redrive-preview')).map((c) => c.query),
    ).toEqual([{ from_step: '2' }]);
  });

  it('the walk defaults to the walk of the workspace, and the handle of its operation is accepted', async () => {
    const r = await rig({ state: true });
    const byState = await r.call(TOOL, { path_index: 1, part: 'flow' });
    expect(byState.isError, byState.text).toBe(false);
    expect(byState.text).toContain('Path 1: "account"');
    const byHandle = await r.call(TOOL, { walk_id: OPERATION, path_index: 1, part: 'flow' });
    expect(byHandle.isError, byHandle.text).toBe(false);
  });

  it('without a walk and with none in the state, the walk is missing_argument', async () => {
    const r = await rig();
    expect(code(await r.call(TOOL, { path_index: 0, part: 'flow' }))).toBe('missing_argument');
  });
});

describe('flows_retry_walk: part=path, the decision and the follow', () => {
  it('the yes starts one re-drive and follows it to its result: the new flow, the data, the entry, the state', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { path_index: 0, part: 'path', from_step: 2, format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(drives(r)).toHaveLength(1);
    expect(drives(r)[0]?.path).toBe(
      `/api/v1/projects/${PROJECT}/scenario-from-description/runs/${WALK}/paths/0/retry-drive`,
    );
    expect(drives(r)[0]?.body).toEqual({ from_step: 2 });
    expect(dataOf<WalkData>(done)).toEqual({
      walk_id: WALK,
      path_index: 0,
      part: 'path',
      attempt: 2,
      from_step: 2,
      status: 'saved',
      flow: { id: FLOW_A, name: flowName(r, FLOW_A), version: 3 },
      note: null,
    });
    const entry = loggedCalls(r).at(-1);
    expect(entry).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Retry path 0 of the walk',
      result: 'path 0: saved',
      consent: { via: 'client_dialog' },
    });
    const state = stateOf(r).process[PROJECT];
    expect(state?.ids.flow_ids).toContain(FLOW_A);
    expect(state?.steps.flows.checks.flows_built?.ok).toBe(true);
    expect(kept(r)).toEqual([]);
  });

  it('the text of the end: the new flow, and how to undo it', async () => {
    const r = await rig();
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    const done = await call(r, args);
    expect(drives(r)[0]?.body).toEqual({});
    expect(done.text.split('\n').slice(0, 2)).toEqual([
      `Path 0: new flow "${flowName(r, FLOW_A)}" v3.`,
      `To undo: flows_delete removes the flow [${FLOW_A}] (all its versions); what the walk did in the target stays.`,
    ]);
  });

  it('a re-drive that outlasts the wait returns the handle with the start line; the next wait ends it', async () => {
    const r = await rig({ plan: { afterMs: 150_000 } });
    const args = { path_index: 0, part: 'path', from_step: 3 };
    await call(r, args);
    const first = await call(r, args);
    expect(first.isError, first.text).toBe(false);
    const pending = first.outcome as { status: string; operation: string };
    expect(pending.status).toBe('running');
    expect(pending.operation).toBe(OPERATION);
    expect(first.text.split('\n')[0]).toBe('Path 0: re-drive started (attempt 2, from step 3).');
    const waited = await settleClock(r, r.call('process_wait', { operation: OPERATION }), {
      limitMs: 400_000,
    });
    expect(waited.isError, waited.text).toBe(false);
    expect((waited.outcome as { status: string }).status).toBe('done');
    expect(waited.text).toContain(`Path 0: new flow "${flowName(r, FLOW_A)}" v3.`);
    expect(drives(r)).toHaveLength(1);
  });

  it('a failed, a stopped and a partial re-drive are results, not errors; the text of a failure is masked', async () => {
    const failed = await rig({
      plan: { outcome: 'failed', failure: `login failed: password=${BACKEND_CANARY}` },
    });
    const args = { path_index: 0, part: 'path', format: 'data' };
    await call(failed, args);
    const done = await call(failed, args);
    expect(done.isError, done.text).toBe(false);
    expect(dataOf<WalkData>(done)).toMatchObject({ status: 'failed', flow: null });
    const text = await (async () => {
      const again = await rig({ plan: { outcome: 'failed', failure: 'the agent got lost' } });
      await call(again, { path_index: 0, part: 'path' });
      return call(again, { path_index: 0, part: 'path' });
    })();
    expect(text.text.split('\n')[0]).toBe(
      'Path 0: re-drive failed: the text of LoadCraft is not shown to you.',
    );
    expect(JSON.stringify(done.outcome)).not.toContain(
      BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH),
    );
    expect(done.text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    const partial = await rig({ plan: { partial: true, note: 'stopped before payment' } });
    await call(partial, { path_index: 0, part: 'path' });
    const part = await call(partial, { path_index: 0, part: 'path' });
    expect(part.text).toContain('It stops short of the end of the journey.');
    expect(part.text).toContain('Note: stopped before payment');
  });

  it('every agent browser busy at the start is refused by the backend and nothing is recorded', async () => {
    const r = await rig({ plan: { busy: true } });
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    const result = await call(r, args);
    expect(result.isError).toBe(true);
    expect(stateOf(r).process[PROJECT]?.operations.map((one) => one.handle) ?? []).not.toContain(
      OPERATION,
    );
  });

  it('process_cancel stops the re-drive with the stop message of the channel', async () => {
    const r = await rig({ plan: { afterMs: 300_000 } });
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    const first = await call(r, args);
    expect((first.outcome as { status: string }).status).toBe('running');
    const stopped = await settleClock(r, r.call('process_cancel', { operation: OPERATION }), {
      limitMs: 60_000,
    });
    expect(stopped.isError, stopped.text).toBe(false);
    expect(channelOf(r).received).toContainEqual({ type: 'stop' });
    expect(r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/cancel'))).toEqual(
      [],
    );
  });

  it('the old completed row and the terminal frame the socket replays are never the end of a re-drive: with the marker up, the call stays running', async () => {
    const r = await rig({ plan: { silent: true, afterMs: 900_000 } });
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    const first = await call(r, args);
    expect(first.isError, first.text).toBe(false);
    const pending = first.outcome as { status: string };
    expect(pending.status).toBe('running');
    expect(first.text).not.toContain('new flow');
  });

  it('a re-drive that ended while nobody listened is read from the path: the marker gone and the attempt reached', async () => {
    const r = await rig({ plan: { silent: true, afterMs: 5000 } });
    const args = { path_index: 0, part: 'path', format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(dataOf<WalkData>(done)).toMatchObject({ status: 'saved', attempt: 2 });
  });

  it('a re-drive that never started (no marker, no new attempt) is running, then lost after the usual timeout', async () => {
    const r = await rig({ plan: { neverStarts: true } });
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    const first = await call(r, args);
    expect(first.isError, first.text).toBe(false);
    expect((first.outcome as { status: string }).status).toBe('running');
    let again = first;
    for (let waits = 0; waits < 12 && !again.isError; waits += 1) {
      again = await settleClock(r, r.call('process_wait', { operation: OPERATION }), {
        limitMs: 900_000,
      });
    }
    expect(code(again), again.text).toBe('flows_redrive_lost');
  });

  it('a walk of the first kind behaves as before: the plan of a new walk is not a re-drive', async () => {
    const r = await rig();
    const result = await call(r, { path_index: 0, part: 'flow' });
    expect(result.isError, result.text).toBe(false);
    expect(drives(r)).toEqual([]);
  });
});

describe('flows_retry_walk: part=flow', () => {
  it('the yes builds the flow again with one request, and says so with no operation', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { path_index: 1, part: 'flow', format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(rebuilds(r)).toHaveLength(1);
    expect(rebuilds(r)[0]?.path).toBe(
      `/api/v1/projects/${PROJECT}/scenario-from-description/runs/${WALK}/flows/1/retry`,
    );
    expect(drives(r)).toEqual([]);
    expect(dataOf<WalkData>(done)).toEqual({
      walk_id: WALK,
      path_index: 1,
      part: 'flow',
      attempt: null,
      from_step: null,
      status: 'saved',
      flow: { id: FLOW_B, name: flowName(r, FLOW_B), version: 3 },
      note: null,
    });
    expect(loggedCalls(r).at(-1)).toMatchObject({
      status: 'ok',
      result: 'path 1: saved',
      consent: { via: 'client_dialog' },
    });
    const state = stateOf(r).process[PROJECT];
    expect(state?.ids.flow_ids).toContain(FLOW_B);
    expect(state?.operations.map((one) => one.handle) ?? []).not.toContain(OPERATION);
  });

  it('what the drive did not carry out comes as a note; a path that built no flow is the backend refusal after the yes', async () => {
    const r = await rig({ plan: { note: 'the payment step was left out' } });
    const args = { path_index: 1, part: 'flow' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.text).toContain('Note: the payment step was left out');
    const failing = await rig();
    const none = { path_index: 2, part: 'flow' };
    await call(failing, none);
    const refused = await call(failing, none);
    expect(refused.isError).toBe(true);
    expect(kept(failing)).toEqual([]);
  });
});

describe('flows_retry_walk: refusals before any question', () => {
  const none = (r: ToolRig, who: Person): void => {
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(writes(r)).toEqual([]);
  };

  it('part is required, and from_step goes with part=path only', async () => {
    const who = person();
    const r = await rig({ who });
    expect((await call(r, { path_index: 0 })).isError).toBe(true);
    const withFlow = await call(r, { path_index: 0, part: 'flow', from_step: 2 });
    expect(code(withFlow)).toBe('invalid_arguments');
    none(r, who);
  });

  it('a walk that still runs is refused', async () => {
    const who = person();
    const r = await rig({ who, walkStatus: 'running' });
    for (const part of ['path', 'flow']) {
      expect(code(await call(r, { path_index: 0, part }))).toBe('flows_walk_running');
    }
    none(r, who);
  });

  it('a path that is not in the walk is refused, naming the count', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { path_index: 7, part: 'path' });
    expect(code(result)).toBe('flows_walk_path_unknown');
    expect(result.text).toContain('3');
    none(r, who);
  });

  it('a re-drive the backend says cannot be done is refused with its reason, masked', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { path_index: 0, part: 'path', from_step: 9 });
    expect(code(result)).toBe('flows_walk_cannot_retry');
    expect(result.text).toContain('from_step_after_boundary');
    none(r, who);
  });

  it('an unknown walk is not_found', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, { walk_id: UNKNOWN_WALK, path_index: 0, part: 'flow' });
    expect(result.isError).toBe(true);
    expect(writes(r)).toEqual([]);
  });

  it('no, a closed dialog and a session with no person start nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await rig({ who: person(answer) });
      const args = { path_index: 0, part: 'path' };
      await call(r, args);
      expect(code(await call(r, args))).toBe('consent_missing');
      expect(writes(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    }
    const mute = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) {
      expect(code(await call(mute, { path_index: 0, part: 'flow' }))).toBe('consent_missing');
    }
    expect(writes(mute)).toEqual([]);
    expect(kept(mute)).toEqual([]);
  });

  it('the model has no argument that confirms or changes the call', async () => {
    const r = await rig();
    for (const extra of [
      { confirm: true },
      { consent: 'given' },
      { notes: ['x'] },
      { project_id: PROJECT },
    ]) {
      const result = await call(r, { path_index: 0, part: 'flow', ...extra });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
    }
    for (const args of [
      { path_index: -1, part: 'flow' },
      { path_index: 1.5, part: 'flow' },
      { path_index: 0, part: 'both' },
      { path_index: 0, part: 'path', from_step: -1 },
      { path_index: 0, part: 'path', from_step: 'x' },
    ]) {
      expect((await call(r, args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(writes(r)).toEqual([]);
  });
});

describe('flows_retry_walk: the walk changing', () => {
  it.each([
    [
      'the target address',
      (r: ToolRig) => {
        r.fake.store
          .collection<{ id: string; targetUrl?: string }>('redrive_walks')
          .update(WALK, { targetUrl: 'https://other.example.test/' });
      },
    ],
    [
      'a step count of the path',
      (r: ToolRig) => {
        const walks = r.fake.store.collection<{ id: string; paths: PlantedPath[] }>(
          'redrive_walks',
        );
        const walk = walks.get(WALK);
        walks.update(WALK, {
          paths: (walk?.paths ?? []).map((path, at) =>
            at === 0 ? { ...path, step_count: 6 } : path,
          ),
        });
      },
    ],
    [
      'the notes of the path',
      (r: ToolRig) => {
        seedWalkNote(r.fake.store, WALK, {
          id: 'n2',
          step_id: 's5',
          text: 'Click twice.',
          path_index: 0,
          step_number: 5,
        });
      },
    ],
  ] as const)(
    '%s changed after the card is a new card: nobody is asked, nothing starts',
    async (_what, change) => {
      const who = person();
      const r = await rig({ who });
      const args = { path_index: 0, part: 'path' };
      await call(r, args);
      change(r);
      const next = await call(r, args);
      expect(next.isError, next.text).toBe(false);
      expect(next.text).toContain('this is a new one');
      expect(who.asked).toEqual([]);
      expect(writes(r)).toEqual([]);
    },
  );

  /** The yes waits for the lock of the walk; `change` happens after the card's last read. */
  async function yesWaitingForItsTurn(
    r: ToolRig,
    args: Record<string, unknown>,
    change: () => void,
  ) {
    let release: () => void = () => undefined;
    const held = withStartLock(
      PROJECT,
      `walk:${WALK}`,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    try {
      const pending = call(r, args);
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.endsWith(`/runs/${WALK}`)).length;
      let last = -1;
      let steady = 0;
      for (let n = 0; n < 500 && steady < 10; n += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        steady = reads() >= 3 && reads() === last ? steady + 1 : 0;
        last = reads();
      }
      expect(steady).toBeGreaterThanOrEqual(10);
      change();
      release();
      await held;
      return await pending;
    } finally {
      release();
    }
  }

  it('a walk that started running again, or changed, after the last read of the card is refused: nothing starts', async () => {
    const running = await rig();
    const args = { path_index: 0, part: 'path' };
    await call(running, args);
    const first = await yesWaitingForItsTurn(running, args, () => {
      running.fake.store
        .collection<{ id: string; status?: string }>('redrive_walks')
        .update(WALK, { status: 'running' });
    });
    expect(code(first)).toBe('flows_walk_running');
    expect(writes(running)).toEqual([]);
    const changed = await rig();
    await call(changed, args);
    const second = await yesWaitingForItsTurn(changed, args, () => {
      changed.fake.store
        .collection<{ id: string; targetUrl?: string }>('redrive_walks')
        .update(WALK, { targetUrl: 'https://moved.example.test/' });
    });
    expect(code(second)).toBe('flows_retry_changed');
    expect(writes(changed)).toEqual([]);
  });
});

describe('flows_retry_walk: texts and secrets', () => {
  it('answers in Polish with the lines of the card and of the results', async () => {
    const r = await rig({ locale: 'pl' });
    const card = await call(r, { path_index: 0, part: 'path' });
    const lines = card.text.split('\n');
    expect(lines[0]).toBe('Potrzebna zgoda (poziom 3) · Ponowne przejście ścieżki 0 przeglądu');
    expect(lines[1]).toBe('  To znów steruje przeglądarką: prawdziwe działania w systemie celu.');
    const done = await call(r, { path_index: 0, part: 'path' });
    expect(done.text.split('\n')[0]).toBe(`Ścieżka 0: nowy flow „${flowName(r, FLOW_A)}” v3.`);
  });

  it('secrets in a path name, the address, the notes and the warning never come out', async () => {
    const r = await rig({
      targetUrl: `https://user:${BACKEND_CANARY}@shop.example.test/start?api_key=${SHAPE_CANARY}`,
      paths: [
        { name: `login password: ${BACKEND_CANARY}`, flow_id: FLOW_A, step_count: 3, attempts: 1 },
      ],
      plan: { warning: `Step 2 posts password=${BACKEND_CANARY}` },
      setup: (fake) => {
        seedWalkNote(fake.store, WALK, {
          id: 'n3',
          step_id: 's1',
          text: `use Authorization: Bearer ${SHAPE_CANARY}`,
          path_index: 0,
          step_number: 1,
        });
      },
    });
    const args = { path_index: 0, part: 'path' };
    const card = await call(r, args);
    const cardData = await call(r, { ...args, format: 'data' });
    const done = await call(r, args);
    for (const text of [card.text, cardData.text, done.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain('/start');
    }
    expect(card.text).toContain('at https://shop.example.test');
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('a 500 of the start quoting the token does not leak it, in the answer, the log or the state', async () => {
    const r = await rig();
    const args = { path_index: 0, part: 'path' };
    await call(r, args);
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/scenario-from-description/runs/{run_id}/paths/{path_index}/retry-drive',
      {
        status: 409,
        body: { detail: { code: 'drive_in_progress', message: `busy, key ${CANARY}` } },
      },
    );
    const result = await call(r, args);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(kept(r)).toEqual([]);
  });

  it('the rebuild refused by the backend quoting the token is shown without it', async () => {
    const r = await rig({ plan: { flowRetryFailure: `no flow, key ${CANARY}` } });
    const args = { path_index: 0, part: 'flow' };
    await call(r, args);
    const result = await call(r, args);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
  });
});
