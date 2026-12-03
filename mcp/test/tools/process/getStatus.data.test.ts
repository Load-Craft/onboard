// `process_get_status` data for the status bar of the mod: optional fields beside the ones that
// were there, all from reads the plugin already makes or the state file it already keeps.
//   recentRuns[].p95_ms / .environment   the headline p95 of the run and the environment of its manifest
//   lastRun                              the baseline of the newest run: none | this | set, and the change
//                                        against it (p95 in percent, errors in percentage points)
//   environments[].checked               the connection check, when it settled every environment
// Every field is absent when its data is: the bar guesses nothing. A call with `from_panel` writes
// nothing to the state file, and the text view is the one of the golden files.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { newProcess } from '../../../src/workspace/rows.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerResultRoutes, seedBaselinePair } from '../../fake-backend/routes/results.js';
import { registerRunModuleRoutes, seedRunResults } from '../../fake-backend/routes/run.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import {
  seedShop,
  SHOP_COLLECTIONS,
  type ShopExecution,
  type ShopExecutionResult,
  type ShopStage,
} from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const CHECKED_AT = '2026-11-22T10:55:00.000Z';
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});
/** An earlier run of the same scenario and load, the baseline of the perf run. */
const EARLIER = '0c4d6e1a-2b3f-4a5b-8c7d-9e0f1a2b3c4d';
const BASELINE = '/baseline';

interface Check {
  readonly ok: boolean | null;
  readonly at: string;
  readonly by: string;
}

function stateWith(check: Check | undefined): string {
  const process = newProcess(SHOP_IDS.project, '2026-11-22T10:00:00.000Z');
  const project = process.steps.project;
  return JSON.stringify({
    schema: 4,
    process: {
      [SHOP_IDS.project]: {
        ...process,
        steps: {
          ...process.steps,
          project: { ...project, checks: check === undefined ? {} : { env_checked: check } },
        },
      },
    },
  });
}

async function rig(
  stage: ShopStage = 'executed',
  options: { check?: Check; bound?: boolean } = {},
): Promise<ToolRig> {
  const r = await toolRig({
    tools: [processGetStatus],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerStatusRoutes(fake);
      registerResultRoutes(fake);
      registerRunModuleRoutes(fake);
      seedShop(fake.store, { stage });
    },
    clock: createTestClock(NOW),
    // one set of services for every request, as the real process has: the held baseline lives in it
    processServices: true,
    files: {
      ...(options.bound === false ? {} : { 'loadcraft/project.json': BOUND }),
      ...(options.check === undefined
        ? {}
        : { 'loadcraft/.cache/state.json': stateWith(options.check) }),
    },
  });
  if (stage === 'executed') headline(r, 1120);
  return r;
}

/** The headline results `run_list` reads: the perf run with this p95. */
function headline(r: ToolRig, p95: number | null): void {
  seedRunResults(r.fake.store, {
    results: [
      {
        created_at: '2026-11-22T10:40:18Z',
        execution_id: SHOP_IDS.executionPerf,
        id: '7b1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f',
        ko_count: 2480,
        mean_response_time: 262,
        ok_count: 409_820,
        p95,
        requests_per_second: 690,
        total_requests: 412_300,
      },
    ],
    total: 1,
  });
}

/**
 * An earlier run of the same load with p95 1000 ms and no errors, pinned as the baseline of the pair:
 * the perf run (p95 1120 ms, 2480 of 412300 requests failed) is 12% slower and 0.6 points worse.
 */
function pinEarlierRun(r: ToolRig): void {
  const runs = r.fake.store.collection<ShopExecution>(SHOP_COLLECTIONS.executions);
  const results = r.fake.store.collection<ShopExecutionResult>(SHOP_COLLECTIONS.results);
  runs.insert({ ...runs.require(SHOP_IDS.executionPerf), id: EARLIER });
  results.insert({
    ...results.require(SHOP_IDS.executionPerf),
    id: EARLIER,
    p95: 1000,
    ko_count: 0,
    ko_requests: 0,
    ok_count: 412_300,
    ok_requests: 412_300,
    error_rate: 0,
  });
  seedBaselinePair(r.fake.store, SHOP_IDS.executionPerf, EARLIER);
}

interface Data {
  readonly environments: readonly {
    name: string;
    checked?: { ok: boolean; at: string };
  }[];
  readonly recentRuns: readonly { handle: string; p95_ms?: number; environment?: string }[];
  readonly lastRun?: {
    baseline: string;
    p95_delta_pct?: number;
    error_delta_pp?: number;
  };
}

async function read(r: ToolRig, args: Record<string, unknown> = {}): Promise<Data> {
  const result = await r.call('process_get_status', { format: 'data', ...args });
  expect(result.isError, result.text).toBe(false);
  return JSON.parse(result.text) as Data;
}

const reads = (r: ToolRig, suffix: string): number =>
  r.fake.calls.filter((call) => call.method === 'GET' && call.path.endsWith(suffix)).length;

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');

describe('process_get_status data: runs for the status bar', () => {
  it('gives each shown run its p95 and the environment of its manifest', async () => {
    const r = await rig();
    const data = await read(r);
    expect(data.recentRuns).toHaveLength(1);
    expect(data.recentRuns[0]).toMatchObject({ p95_ms: 1120, environment: 'perf' });
  });

  it('leaves the p95 out of a run the results list does not hold, and of a run with no p95', async () => {
    const r = await rig();
    headline(r, null);
    const data = await read(r);
    expect(data.recentRuns[0]).not.toHaveProperty('p95_ms');
    expect(data.recentRuns[0]).toHaveProperty('environment', 'perf');
    seedRunResults(r.fake.store, { results: [], total: 0 });
    expect((await read(r)).recentRuns[0]).not.toHaveProperty('p95_ms');
  });

  it('leaves the environment out of a run with no manifest, and shows it masked', async () => {
    const r = await rig();
    const runs = r.fake.store.collection<ShopExecution>(SHOP_COLLECTIONS.executions);
    const run = runs.require(SHOP_IDS.executionPerf);
    runs.update(SHOP_IDS.executionPerf, {
      run_manifest: { ...run.run_manifest, target_environment_name: `perf ${CANARY}` },
    });
    const masked = JSON.stringify(await read(r));
    expect(masked).not.toContain(CANARY);
    expect(masked).toContain('"environment":"perf');
    r.fake.store
      .collection<{ id: string }>(SHOP_COLLECTIONS.executions)
      .update(SHOP_IDS.executionPerf, {
        run_manifest: { ...run.run_manifest, target_environment_name: null },
      });
    expect((await read(r)).recentRuns[0]).not.toHaveProperty('environment');
  });

  it('keeps the status whole when the headline results fail: the runs stay, the p95 is absent', async () => {
    const r = await rig();
    for (let i = 0; i < 4; i += 1) {
      r.fake.faults.next('GET', `/api/v1/projects/${SHOP_IDS.project}/gatling/results`, {
        status: 500,
        body: { detail: 'store down' },
      });
    }
    const result = await r.call('process_get_status', { format: 'data' });
    expect(result.isError, result.text).toBe(false);
    const data = JSON.parse(result.text) as Data;
    expect(data.recentRuns).toHaveLength(1);
    expect(data.recentRuns[0]).not.toHaveProperty('p95_ms');
  });

  it('has none of the fields without runs, and for a workspace that is not bound', async () => {
    const empty = await read(await rig('flows'));
    expect(empty.recentRuns).toEqual([]);
    expect(empty).not.toHaveProperty('lastRun');
    const unbound = await read(await rig('executed', { bound: false }));
    expect(unbound.recentRuns).toEqual([]);
    expect(unbound).not.toHaveProperty('lastRun');
  });
});

describe('process_get_status data: the baseline of the last run', () => {
  it('says none while the pair of the run has no baseline', async () => {
    const data = await read(await rig());
    expect(data.lastRun).toEqual({ baseline: 'none' });
  });

  it('says this when the run is the baseline, with no change to report', async () => {
    const r = await rig();
    seedBaselinePair(r.fake.store, SHOP_IDS.executionPerf, SHOP_IDS.executionPerf);
    expect((await read(r)).lastRun).toEqual({ baseline: 'this' });
  });

  it('says set with the change against the baseline: p95 in percent, errors in points', async () => {
    const r = await rig();
    pinEarlierRun(r);
    expect((await read(r)).lastRun).toEqual({
      baseline: 'set',
      p95_delta_pct: 12,
      error_delta_pp: 0.6,
    });
  });

  it('says set without a change when the comparison does not answer', async () => {
    const r = await rig();
    pinEarlierRun(r);
    r.fake.store.collection(SHOP_COLLECTIONS.results).delete(EARLIER);
    expect((await read(r)).lastRun).toEqual({ baseline: 'set' });
  });

  it('leaves lastRun out when the baseline cannot be read, and keeps the rest of the status', async () => {
    const r = await rig();
    for (let i = 0; i < 4; i += 1) {
      r.fake.faults.next(
        'GET',
        `/api/v1/projects/${SHOP_IDS.project}/gatling/executions/${SHOP_IDS.executionPerf}/baseline`,
        { status: 409, body: { detail: 'no pair' } },
      );
    }
    const data = await read(r);
    expect(data).not.toHaveProperty('lastRun');
    expect(data.recentRuns).toHaveLength(1);
  });

  it('leaves lastRun out for a run that has not finished', async () => {
    const r = await rig();
    r.fake.store
      .collection<{ id: string }>(SHOP_COLLECTIONS.executions)
      .update(SHOP_IDS.executionPerf, { status: 'running', completed_at: null });
    const data = await read(r);
    expect(data).not.toHaveProperty('lastRun');
    expect(reads(r, BASELINE)).toBe(0);
  });

  it('reads the baseline of a run once, then holds it for a minute, and again after', async () => {
    const r = await rig();
    await read(r);
    await read(r);
    expect(reads(r, BASELINE)).toBe(1);
    await r.clock.advance(61_000);
    await read(r);
    expect(reads(r, BASELINE)).toBe(2);
  });

  it('reads the baseline only for the newest run, however many runs are listed', async () => {
    const r = await rig();
    pinEarlierRun(r);
    await read(r, { detail: 'runs' });
    expect(reads(r, BASELINE)).toBe(1);
    expect(reads(r, '/compare')).toBe(1);
  });
});

describe('process_get_status data: the connection check of each environment', () => {
  it('gives every environment the answer of the check that settled them all', async () => {
    const r = await rig('executed', {
      check: { ok: true, at: CHECKED_AT, by: 'project_check_env' },
    });
    const data = await read(r);
    expect(data.environments.length).toBeGreaterThan(0);
    for (const environment of data.environments) {
      expect(environment.checked).toEqual({ ok: true, at: CHECKED_AT });
    }
  });

  it('gives none when the check found a failure or was never made: which one failed is not known', async () => {
    for (const check of [
      { ok: false, at: CHECKED_AT, by: 'project_check_env' },
      { ok: null, at: CHECKED_AT, by: 'project_check_env' },
      { ok: true, at: CHECKED_AT, by: 'invalidated:environments' },
      undefined,
    ]) {
      const data = await read(await rig('executed', check === undefined ? {} : { check }));
      for (const environment of data.environments) {
        expect(environment, JSON.stringify(check)).not.toHaveProperty('checked');
      }
    }
  });
});

describe('process_get_status data: a pure read', () => {
  it('writes nothing to the state file with from_panel, and makes no request but reads', async () => {
    const r = await rig();
    pinEarlierRun(r);
    const data = await read(r, { from_panel: true });
    expect(data.lastRun).toEqual({ baseline: 'set', p95_delta_pct: 12, error_delta_pp: 0.6 });
    expect(existsSync(stateFile(r))).toBe(false);
    expect(r.fake.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('leaves a state file as it was, with from_panel', async () => {
    const r = await rig('executed', {
      check: { ok: true, at: CHECKED_AT, by: 'project_check_env' },
    });
    const before = readFileSync(stateFile(r), 'utf8');
    await read(r, { from_panel: true });
    expect(readFileSync(stateFile(r), 'utf8')).toBe(before);
  });

  it('leaves the text view as it was: the new fields are in the data block only', async () => {
    const r = await rig('executed', {
      check: { ok: true, at: CHECKED_AT, by: 'project_check_env' },
    });
    pinEarlierRun(r);
    const text = (await r.call('process_get_status', {})).text;
    for (const word of ['p95_ms', 'lastRun', 'p95_delta_pct', 'error_delta_pp', 'checked']) {
      expect(text).not.toContain(word);
    }
  });
});

describe('process_get_status data: the fields of before contract v1 stay', () => {
  it('keeps every earlier field, with the shapes the mod reads until it reads the new ones', async () => {
    const r = await rig();
    pinEarlierRun(r);
    const data = (await read(r)) as unknown as Record<string, unknown>;
    for (const field of [
      'asOf',
      'identity',
      'compat',
      'project',
      'setup',
      'environments',
      'path',
      'counts',
      'recentRuns',
      'lastRun',
      'moreRuns',
      'operations',
      'checks',
      'next',
    ]) {
      expect(data, field).toHaveProperty(field);
    }
    expect(data['counts']).toEqual({ flows: 3, scenarios: 3, compositions: 1 });
    expect((data['next'] as { hint: string }).hint).toBe('all_done');
    expect(data['lastRun']).toEqual({ baseline: 'set', p95_delta_pct: 12, error_delta_pp: 0.6 });
  });
});
