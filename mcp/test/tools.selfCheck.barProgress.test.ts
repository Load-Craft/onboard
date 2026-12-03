// The self-check view a client beside the chat reads while a check runs: `scenario_check_self` writes it
// to the state file at every change of the check it reads, and `process_get_status` with `progress` hands
// it out. A fake backend walks one check through its states (running, a step that failed, an AI repair,
// a run from the first step again, the end); after each one the status gives the view of that moment.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../src/tools/process/getStatus.js';
import { processWait } from '../src/tools/process/wait.js';
import { processWatch } from '../src/tools/process/watch.js';
import { scenarioCheckSelf } from '../src/tools/scenario/checkSelf.js';
import { SHOP_IDS } from './golden/index.js';
import { registerLookupRoutes } from './fake-backend/routes/lookup.js';
import {
  checkRunDocument,
  registerSelfCheckRoutes,
  selfCheckDocument,
  type SelfCheckDocument,
  type SelfCheckFake,
} from './fake-backend/routes/selfCheck.js';
import type { JobStep } from './fake-backend/server.js';
import { seedShop, SHOP_WORLD_IDS } from './fake-backend/worlds/shop.js';
import { createTestClock, realTurn } from './helpers/clock.js';
import { toolRig, type ToolRig } from './helpers/rig.js';

const REPAIR = {
  round: 1,
  failure: {
    request_name: 'step 7',
    message: 'HTTP 500',
    http_status: 500,
    goal_url: null,
    target_base_url: null,
  },
  changes_summary: 'a retry was added',
  refused_reason: null,
  refused_code: null,
  refused_message: null,
  scenario_version_after: 2,
  verdict: null,
  recording_available: false,
} as const;
const NOW = Date.parse('2026-11-22T10:22:00Z');
const IDS = SHOP_WORLD_IDS;
const FIRST = '5d0c2a7e-9b13-4f68-a1d4-8e3b7c6f0a29';
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

interface Rig extends ToolRig {
  readonly checks: SelfCheckFake;
}

async function rig(): Promise<Rig> {
  let checks: SelfCheckFake | undefined;
  const r = await toolRig({
    tools: [scenarioCheckSelf, processWait, processGetStatus, processWatch],
    world: (fake) => {
      registerLookupRoutes(fake);
      checks = registerSelfCheckRoutes(fake);
      seedShop(fake.store, { stage: 'data' });
    },
    clock: createTestClock(NOW),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
  });
  if (checks === undefined) throw new Error('the world was not built');
  return Object.assign(r, { checks });
}

const step = (afterMs: number, state: SelfCheckDocument): JobStep<SelfCheckDocument> => ({
  afterMs,
  state,
});
const doc = selfCheckDocument;

/** Moves the test clock to `NOW + ms`, letting the call and the fake do their work on the way. */
async function advanceTo(r: ToolRig, ms: number): Promise<void> {
  const target = NOW + ms;
  while (r.clock.now() < target) {
    await realTurn(1);
    const next = r.clock.nextWakeAt();
    const to = next === undefined ? target : Math.min(next, target);
    await r.clock.advance(Math.max(0, to - r.clock.now()));
  }
  await realTurn(1);
}

/** The bar rows of the calls that run, as the band reads them. */
async function bars(
  r: ToolRig,
): Promise<readonly { tool: string; percent?: number; stage: string; n?: number; m?: number }[]> {
  const result = await r.call('process_get_status', { format: 'data', progress: true });
  expect(result.isError, result.text).toBe(false);
  return (
    result.outcome?.data as {
      progress: { tool: string; percent?: number; stage: string; n?: number; m?: number }[];
    }
  ).progress;
}

describe('scenario_check_self: the bar of the call', () => {
  it('shows no percent while no scenario has ended, so the band never freezes on 0%', async () => {
    const r = await rig();
    r.checks.plan(IDS.scenarios.zakupy, [
      step(0, doc({})),
      step(
        1500,
        doc({ status: 'running', execution_ids: [FIRST], started_at: '2026-11-22T10:22:01Z' }),
      ),
      step(
        16_500,
        doc({
          status: 'passed',
          execution_ids: [FIRST],
          started_at: '2026-11-22T10:22:01Z',
          finished_at: '2026-11-22T10:22:17Z',
        }),
      ),
    ]);
    const call = r.call('scenario_check_self', { scenarios: ['zakupy'] });
    for (const at of [2000, 6000, 12_000]) {
      await advanceTo(r, at);
      const rows = (await bars(r)).filter((row) => row.tool === 'scenario_check_self');
      expect(rows, `at ${String(at)} ms`).toHaveLength(1);
      expect(rows[0]?.percent, `percent at ${String(at)} ms`).toBeUndefined();
    }
    await advanceTo(r, 20_000);
    await call;
    expect((await bars(r)).filter((row) => row.tool === 'scenario_check_self')).toEqual([]);
  });

  it('the wait of the mod wakes with the bar of each step: no percent, then 50%, never 0%', async () => {
    const r = await rig();
    const run = (iso: string) => ({
      status: 'passed' as const,
      execution_ids: [FIRST],
      started_at: iso,
      finished_at: iso,
    });
    r.checks.plan(IDS.scenarios.zakupy, [
      step(0, doc({})),
      step(5000, doc(run('2026-11-22T10:22:05Z'))),
    ]);
    r.checks.plan(IDS.scenarios.konto, [
      step(0, doc({})),
      step(20_000, doc(run('2026-11-22T10:22:20Z'))),
    ]);
    const call = r.call('scenario_check_self', { scenarios: ['zakupy', 'konto'] });
    await advanceTo(r, 2000);
    const first = await r.call('process_watch', { format: 'data', from_panel: true, timeout_s: 1 });
    let cursor = (JSON.parse(first.text) as { cursor: string }).cursor;
    const seen: (number | undefined)[] = [];
    for (const at of [4000, 7000, 10_000]) {
      const pending = r.call('process_watch', {
        format: 'data',
        from_panel: true,
        since: cursor,
        timeout_s: 2,
      });
      await advanceTo(r, at);
      const answer = JSON.parse((await pending).text) as {
        cursor: string;
        progress?: { progress: { tool: string; percent?: number }[] };
      };
      cursor = answer.cursor;
      const row = answer.progress?.progress.find((item) => item.tool === 'scenario_check_self');
      if (row !== undefined) seen.push(row.percent);
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(0);
    expect(seen).toContain(50);
    await advanceTo(r, 40_000);
    await call;
  });

  it('moves with the steps of the run: 0 → k/n → repair round without a reset → the end', async () => {
    const r = await rig();
    const SECOND = '7a1e9c40-2b55-4d0e-8f13-6c9d2e4b1a77';
    const plan = (answered: number, total = 10) =>
      checkRunDocument(
        FIRST,
        1,
        null,
        Array.from({ length: total }, (_, i): [string, 'ok' | 'not_run'] => [
          `step ${String(i)}`,
          i < answered ? 'ok' : 'not_run',
        ]),
      );
    const rerun = (answered: number) => ({
      ...checkRunDocument(
        SECOND,
        2,
        null,
        Array.from({ length: 10 }, (_, i): [string, 'ok' | 'not_run'] => [
          `step ${String(i)}`,
          i < answered ? 'ok' : 'not_run',
        ]),
      ),
    });
    const base = { started_at: '2026-11-22T10:22:01Z', execution_ids: [FIRST] };
    r.checks.plan(IDS.scenarios.zakupy, [
      step(0, doc({})),
      step(1500, doc({ ...base, status: 'running', runs: [plan(0)] })),
      step(5000, doc({ ...base, status: 'running', runs: [plan(4)] })),
      step(9000, doc({ ...base, status: 'repairing', runs: [{ ...plan(7), status: 'failed' }] })),
      step(
        13_000,
        doc({
          ...base,
          status: 'running',
          execution_ids: [FIRST, SECOND],
          repairs: [REPAIR],
          runs: [{ ...plan(7), status: 'failed' }, rerun(0)],
        }),
      ),
      step(
        17_000,
        doc({
          ...base,
          status: 'running',
          execution_ids: [FIRST, SECOND],
          repairs: [REPAIR],
          runs: [{ ...plan(7), status: 'failed' }, rerun(9)],
        }),
      ),
      step(
        21_000,
        doc({
          ...base,
          status: 'passed_after_repair',
          execution_ids: [FIRST, SECOND],
          finished_at: '2026-11-22T10:22:21Z',
          runs: [
            { ...plan(7), status: 'failed' },
            { ...rerun(10), status: 'passed' },
          ],
        }),
      ),
    ]);
    const call = r.call('scenario_check_self', { scenarios: ['zakupy'] });
    const seen: { at: number; percent?: number; n?: number; m?: number; stage: string }[] = [];
    for (const at of [3000, 7000, 11_000, 15_000, 19_000]) {
      await advanceTo(r, at);
      const row = (await bars(r)).find((item) => item.tool === 'scenario_check_self');
      seen.push({ at, ...row, stage: row?.stage ?? '' });
    }
    expect(seen.map((row) => row.percent)).toEqual([undefined, 40, 70, 70, 90]);
    expect(
      seen.map((row) => (row.n === undefined ? undefined : `${String(row.n)}/${String(row.m)}`)),
    ).toEqual(['0/10', '4/10', '7/10', '7/10', '9/10']);
    expect(seen[0]?.stage).toContain('checking');
    expect(seen[2]?.stage).toContain('AI repair, round 1');
    expect(seen[3]?.stage).toContain('checking after repair 1');
    await advanceTo(r, 30_000);
    await call;
    expect((await bars(r)).filter((row) => row.tool === 'scenario_check_self')).toEqual([]);
  });

  it('two scenarios: the steps of both are summed', async () => {
    const r = await rig();
    const run = (id: string, answered: number, total: number, status: 'passed' | null) =>
      checkRunDocument(
        id,
        1,
        status,
        Array.from({ length: total }, (_, i): [string, 'ok' | 'not_run'] => [
          `step ${String(i)}`,
          i < answered ? 'ok' : 'not_run',
        ]),
      );
    const SECOND = '7a1e9c40-2b55-4d0e-8f13-6c9d2e4b1a77';
    r.checks.plan(IDS.scenarios.zakupy, [
      step(0, doc({})),
      step(
        1500,
        doc({ status: 'running', execution_ids: [FIRST], runs: [run(FIRST, 2, 6, null)] }),
      ),
      step(
        8000,
        doc({
          status: 'passed',
          execution_ids: [FIRST],
          finished_at: '2026-11-22T10:22:08Z',
          runs: [run(FIRST, 6, 6, 'passed')],
        }),
      ),
    ]);
    r.checks.plan(IDS.scenarios.konto, [
      step(0, doc({})),
      step(
        8000,
        doc({ status: 'running', execution_ids: [SECOND], runs: [run(SECOND, 1, 2, null)] }),
      ),
      step(
        14_000,
        doc({
          status: 'passed',
          execution_ids: [SECOND],
          finished_at: '2026-11-22T10:22:14Z',
          runs: [run(SECOND, 2, 2, 'passed')],
        }),
      ),
    ]);
    const call = r.call('scenario_check_self', { scenarios: ['zakupy', 'konto'] });
    const seen: (string | undefined)[] = [];
    for (const at of [4000, 10_000]) {
      await advanceTo(r, at);
      const row = (await bars(r)).find((item) => item.tool === 'scenario_check_self');
      seen.push(row?.n === undefined ? undefined : `${String(row.n)}/${String(row.m)}`);
    }
    expect(seen).toEqual(['2/6', '7/8']);
    await advanceTo(r, 30_000);
    await call;
  });
});
