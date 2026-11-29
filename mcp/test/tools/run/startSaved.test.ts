// `run_start_saved` (module run) on the card of a tool that sends load to the target (level 3,
// reason traffic): the first call reads the saved run, its environment and the data and makes a card,
// refusing before any question what must not run (a protected environment over its limits or with
// none, a busy environment, a data shortage, a saved run the plugin cannot check); the repeat asks the
// person in the client's dialog, and only their yes starts the run, after the same checks against fresh
// reads. The fake backend is compared (what it was sent), not only the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { createTranslator } from '../../../src/render/i18n/index.js';
import { amount, capsText, shape } from '../../../src/render/views/run.js';
import { processWait } from '../../../src/tools/processWait.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { runStartSaved } from '../../../src/tools/run/startSaved.js';
import { RUN_START_SAVED } from '../../../src/tools/run/meta.generated.js';
import { registerDataRoutes } from '../../fake-backend/routes/data.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import {
  registerExecutionRoutes,
  scriptRuns,
  seedForeignRun,
  startedRuns,
  planExecutionIds,
  type RunScript,
} from '../../fake-backend/routes/executions.js';
import {
  registerRunModuleRoutes,
  seedSavedRuns,
  type SavedRunBody,
} from '../../fake-backend/routes/run.js';
import { setFakePreflight } from '../../fake-backend/routes/data.js';
import type { Fake } from '../../fake-backend/server.js';
import { SKLEP_COLLECTIONS, seedSklep, SKLEP_WORLD_IDS } from '../../fake-backend/worlds/sklep.js';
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

const TOOL = 'run_start_saved';
const PROJECT = SKLEP_IDS.project;
const NOW = Date.parse('2026-11-22T11:00:00Z');
const T = createTranslator('en');

const NIGHTLY = '7b1c2d3e-0001-4b00-8000-000000000001';
const OTHER = '7b1c2d3e-0002-4b00-8000-000000000002';
const UNKNOWN = '7b1c2d3e-0009-4b00-8000-000000000009';
const PERF = SKLEP_WORLD_IDS.environments.perf;
const QA = SKLEP_WORLD_IDS.environments.qa;
const PROD = SKLEP_WORLD_IDS.environments.prod;
const RAMP_2000 = { type: 'ramp_concurrency', vusers: 2000, ramp: 600, hold: 0 } as const;
const SMOKE = { type: 'smoke', vusers: 1, ramp: 0, hold: 0 } as const;

const BASE: SavedRunBody = {
  id: NIGHTLY,
  name: 'Nightly checkout',
  project_id: PROJECT,
  scenario_id: null,
  composite_id: SKLEP_WORLD_IDS.composition,
  environment_id: PERF,
  workload: { ...RAMP_2000 },
  cron_expression: '0 2 * * *',
  schedule_enabled: true,
  paused: false,
  auto_paused: false,
  consecutive_failures: 0,
  last_error: null,
  last_run_at: null,
  next_run_at: null,
  created_at: '2026-11-20T10:00:00Z',
  updated_at: '2026-11-20T10:00:00Z',
  created_by: null,
  source_execution_id: null,
  target_base_url: 'https://api.perf.example.com/shop',
  feeder_binding_contracts: [],
  feeder_binding_states: {},
  feeder_bindings: {},
};

const INSTANT: RunScript = {
  startsAtS: 0,
  loadS: 0,
  end: 'completed',
  live: () => ({ rps: 0, p95: 0, errorRate: 0 }),
  final: { rps: 690, p95: 1120, errorRate: 0.006 },
  series: [10, 20, 30],
};
const LONG: RunScript = { ...INSTANT, startsAtS: 5, loadS: 3600 };

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly running?: boolean;
  readonly saved?: readonly SavedRunBody[];
  readonly setup?: (fake: Fake) => void;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  const clock = createTestClock(NOW);
  return toolRig({
    tools: [runStartSaved, processWait],
    world: (fake) => {
      scriptRuns(fake, clock, options.running === true ? LONG : INSTANT);
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDataRoutes(fake);
      registerExecutionRoutes(fake);
      registerRunModuleRoutes(fake);
      seedSklep(fake.store, { stage: 'data' });
      seedSavedRuns(fake.store, options.saved ?? [BASE]);
      planExecutionIds(fake, [SKLEP_IDS.executionPerf]);
      options.setup?.(fake);
    },
    clock,
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'sklep' },
      }),
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const setCaps =
  (
    environment: 'perf' | 'qa' | 'prod',
    caps: Record<string, unknown> | null,
    isProtected?: boolean,
  ) =>
  (fake: Fake): void => {
    fake.store
      .collection(SKLEP_COLLECTIONS.environments)
      .update(SKLEP_WORLD_IDS.environments[environment], {
        workload_caps: caps,
        ...(isProtected === undefined ? {} : { protected: isProtected }),
      });
  };

const savedWith = (change: Partial<SavedRunBody>): SavedRunBody => ({ ...BASE, ...change });
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const call = (r: ToolRig, args: Record<string, unknown> = { saved_run_id: NIGHTLY }) =>
  settleClock(r, r.call(TOOL, args));
const executes = (r: ToolRig): number =>
  r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/execute')).length;
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};
const oneLine = (text: string): string => text.replace(/\s+/gu, ' ');
const savedRuns = (r: ToolRig, runs: readonly SavedRunBody[]): void => {
  seedSavedRuns(r.fake.store, runs);
};

interface RunData {
  readonly execution: { readonly id: string; readonly handle: string };
  readonly target: { readonly kind: string; readonly name: string };
  readonly environment: { readonly name: string; readonly protected: boolean };
  readonly saved_run: { readonly id: string; readonly name: string };
  readonly run_id: string;
  readonly status: string;
  readonly end?: { readonly outcome: string };
}

describe('run_start_saved: the card', () => {
  it('carries its catalog entry, is written on the card of a tool for the target and is not pre-allowed', () => {
    expectCatalogEntry(runStartSaved);
    expect(runStartSaved.implemented).toBe(true);
    expect(runStartSaved.onCard).toBe(true);
    expect(RUN_START_SAVED.install_allow).toBe(false);
    expect(runStartSaved.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('the first call makes the card from the saved run and the environment and starts nothing', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r);
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Start saved run Nightly checkout');
    expect(lines).toContain(`  Saved run: "Nightly checkout" [${NIGHTLY}]`);
    expect(lines).toContain('  Target: composition "checkout" at https://api.perf.example.com');
    expect(lines).toContain('  Environment: "perf", not protected, no limits set');
    expect(lines).toContain(`  Load: Ramp load (closed), ${shape(RAMP_2000, T)}`);
    expect(lines).toContain(
      '  This saved run also runs on a schedule: 0 2 * * * (the schedule is not changed)',
    );
    expect(lines).toContain('Cost: the load of the saved run');
    expect(lines).toContain('Can be undone: process_cancel stops it; sent traffic stays');
    expect(lines).toContain(
      'Asked on its own: this sends real load to the target. It is asked every time.',
    );
    expect(executes(r)).toBe(0);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'queued',
      args: 'Start saved run Nightly checkout',
    });
  });

  it('a card checks the data of the target under the saved load, and that POST is the only one sent', async () => {
    const r = await rig();
    await call(r);
    const posts = r.fake.calls.filter((c) => c.method === 'POST').map((c) => c.path);
    expect(posts).toEqual([
      `/api/v1/projects/${PROJECT}/gatling/compositions/${SKLEP_WORLD_IDS.composition}/feeders/preflight`,
    ]);
    const preflight = r.fake.calls.find((c) => c.path.endsWith('/feeders/preflight'));
    expect(preflight?.body).toEqual({ workload: RAMP_2000 });
  });

  it('no schedule, no schedule line; a paused or disabled schedule is said so', async () => {
    const plain = await rig({
      saved: [savedWith({ cron_expression: null, schedule_enabled: false })],
    });
    expect((await call(plain)).text).not.toContain('schedule');
    const paused = await rig({ saved: [savedWith({ paused: true })] });
    expect((await call(paused)).text).toContain('0 2 * * * (paused; the schedule is not changed)');
  });

  it('a protected environment within its limits says so plainly, with the limits', async () => {
    const r = await rig({
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE } })],
    });
    const result = await call(r);
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain(
      `  Environment: "qa", protected, limits ${capsText({ maxVu: 100, maxRps: 20 }, T)}`,
    );
    expect(result.text).toContain(`  Load: ${'Smoke'}`.slice(0, 8));
    expect(result.text).toContain(`within the limits`);
    expect(amount({ type: 'smoke', vusers: 1 }, T)).toBe('1');
  });

  it('the target is shown by its origin only, the rest of the address and any credential never', async () => {
    const r = await rig({
      saved: [
        savedWith({
          target_base_url: `https://user:${BACKEND_CANARY}@api.perf.example.com:8443/shop?token=${CANARY}#x`,
        }),
      ],
    });
    const result = await call(r);
    expect(result.text).toContain('at https://api.perf.example.com:8443');
    for (const text of [result.text, JSON.stringify(dataOf(result))]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(CANARY);
      expect(text).not.toContain('/shop');
    }
  });

  it('a scenario target is run through its own start', async () => {
    const r = await rig({
      saved: [savedWith({ scenario_id: SKLEP_WORLD_IDS.scenarios.zakupy, composite_id: null })],
    });
    const result = await call(r);
    expect(result.text).toContain('Target: scenario "zakupy"');
    const again = await call(r);
    expect(again.isError, again.text).toBe(false);
    expect(startedRuns(r.fake)[0]).toMatchObject({
      kind: 'scenario',
      target_id: SKLEP_WORLD_IDS.scenarios.zakupy,
    });
  });
});

describe('run_start_saved: the decision', () => {
  it("the person's yes starts the saved run once with exactly its stored load and follows it to the end", async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(who.asked[0]).toContain('this sends real load to the target');
    expect(executes(r)).toBe(1);
    const [run] = startedRuns(r.fake);
    expect(run?.body).toEqual({ environment_id: PERF, workload: RAMP_2000 });
    expect(done.text).toContain('Saved run "Nightly checkout"');
    expect(done.text).toContain(`↗ `);
    expect(done.text).toContain('e-3f9a12c4');
    const data = dataOf<RunData>(done);
    expect(data).toMatchObject({
      execution: { id: SKLEP_IDS.executionPerf, handle: 'e-3f9a12c4' },
      target: { kind: 'composition', name: 'checkout' },
      environment: { name: 'perf', protected: false },
      saved_run: { id: NIGHTLY, name: 'Nightly checkout' },
      run_id: SKLEP_IDS.executionPerf,
      end: { outcome: 'completed' },
    });
    expect(kept(r)).toEqual([]);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Start saved run Nightly checkout',
      result: `run ${SKLEP_IDS.executionPerf}: completed`,
      consent: { via: 'client_dialog' },
    });
    const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
      process: Record<string, { ids: { run_id?: string }; operations: unknown[] }>;
    };
    expect(state.process[PROJECT]?.ids.run_id).toBe(SKLEP_IDS.executionPerf);
  });

  it('a run that is still going returns the handle, records the run and appears in the state', async () => {
    const r = await rig({ running: true });
    await call(r);
    const result = await settleClock(r, r.call(TOOL, { saved_run_id: NIGHTLY }));
    expect(result.isError, result.text).toBe(false);
    const structured = result.outcome as { status: string; operation: string };
    expect(structured.status).toBe('running');
    expect(structured.operation).toBe(`test_run:${SKLEP_IDS.executionPerf}`);
    expect(result.text).toContain('Saved run "Nightly checkout"');
    const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
      opPayloads?: Record<string, { value: { saved: Record<string, unknown> } }>;
      process: Record<string, { ids: { run_id?: string } }>;
    };
    expect(state.opPayloads?.[`test_run:${SKLEP_IDS.executionPerf}`]?.value.saved).toMatchObject({
      requested: RAMP_2000,
      effective: RAMP_2000,
      clamped: false,
      environment: { id: PERF, name: 'perf', protected: false },
      startedAt: NOW,
    });
    expect(state.process[PROJECT]?.ids.run_id).toBe(SKLEP_IDS.executionPerf);
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'the person answering %s starts nothing: consent_missing, and the card is gone',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      await call(r);
      expect(code(await call(r))).toBe('consent_missing');
      expect(executes(r)).toBe(0);
      expect(kept(r)).toEqual([]);
    },
  );

  it('a client that cannot ask anyone (a session with no person) is refused and gets no card', async () => {
    const r = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) expect(code(await call(r))).toBe('consent_missing');
    expect(executes(r)).toBe(0);
    expect(kept(r)).toEqual([]);
    expect(
      r.fake.calls.filter((c) => c.method !== 'GET' && !c.path.endsWith('/preflight')),
    ).toEqual([]);
  });

  it.each([
    ['its load', { workload: { ...RAMP_2000, vusers: 1500 } }],
    ['its environment', { environment_id: QA, workload: { ...SMOKE } }],
    ['its target address', { target_base_url: 'https://api.other.example.com' }],
    ['its schedule', { cron_expression: '0 3 * * *' }],
    ['its pause', { paused: true }],
    ['whether the schedule is on', { schedule_enabled: false }],
    ['its feeder bindings', { feeder_bindings: { users: SKLEP_WORLD_IDS.feeders.konta } }],
    ['its target', { composite_id: null, scenario_id: SKLEP_WORLD_IDS.scenarios.zakupy }],
  ] as const)(
    'a saved run edited (%s) after the card is a new card: nobody is asked, nothing starts',
    async (_what, change) => {
      const who = person();
      const r = await rig({ who });
      await call(r);
      savedRuns(r, [savedWith(change)]);
      const next = await call(r);
      expect(next.isError, next.text).toBe(false);
      expect(next.text).toContain('this is a new one');
      expect(who.asked).toEqual([]);
      expect(executes(r)).toBe(0);
    },
  );

  it('a saved run edited while the question is on the screen is a new card: the repeat reads it again', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    who.during = () => {
      savedRuns(r, [savedWith({ cron_expression: '0 5 * * *' })]);
    };
    const result = await call(r);
    expect(result.text).toContain('this is a new one');
    expect(executes(r)).toBe(0);
  });

  /**
   * Runs the repeat of a card while another start of the environment holds the lock: the yes waits
   * behind it, `change` happens there (after the last read of the card), and the lock is let go.
   */
  async function yesWaitingForItsTurn(r: ToolRig, change: () => void): Promise<RigCallResult> {
    let release: () => void = () => undefined;
    const held = withStartLock(
      PROJECT,
      PERF,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    try {
      const pending = call(r);
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.endsWith(`/saved-runs/${NIGHTLY}`))
          .length;
      // the question, the repeat's card and the first read of the start: then nothing more is read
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

  it('a saved run edited after the last read of the card, while the start waits for its turn, is refused: nothing starts', async () => {
    const r = await rig({ who: person() });
    await call(r);
    const result = await yesWaitingForItsTurn(r, () => {
      savedRuns(r, [savedWith({ cron_expression: '0 5 * * *' })]);
    });
    expect(code(result)).toBe('run_saved_changed');
    expect(executes(r)).toBe(0);
  });

  it('the environment made protected while the start waits for its turn is refused: nothing starts', async () => {
    const r = await rig({ who: person() });
    await call(r);
    const result = await yesWaitingForItsTurn(r, () => {
      setCaps('perf', { max_vu: 10 }, true)(r.fake);
    });
    expect(code(result)).toBe('run_saved_over_limits');
    expect(executes(r)).toBe(0);
  });

  it('the environment limits lowered while the question is on the screen refuse the start after the yes', async () => {
    const who = person();
    const r = await rig({
      who,
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE, vusers: 50 } })],
    });
    await call(r);
    who.during = () => {
      setCaps('qa', { max_vu: 10, max_rps: 5 })(r.fake);
    };
    const result = await call(r);
    expect(['run_saved_over_limits', 'run_saved_changed']).toContain(code(result));
    expect(executes(r)).toBe(0);
  });

  it('the environment made protected with no limits while the question is on the screen refuses the start', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    who.during = () => {
      setCaps('perf', {}, true)(r.fake);
    };
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(executes(r)).toBe(0);
  });

  it('another run on the environment started while the question is on the screen is refused after the yes', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    who.during = () => {
      seedForeignRun(r.fake, {
        id: 'aaaaaaaa-1111-4222-8333-444444444444',
        status: 'running',
        environment_id: PERF,
      });
    };
    const result = await call(r);
    expect(code(result)).toBe('run_environment_busy');
    expect(executes(r)).toBe(0);
  });

  it('the model has no argument that confirms, lowers or changes a call', async () => {
    const r = await rig();
    for (const extra of [
      { confirm: true },
      { consent: 'given' },
      { token: 'x' },
      { force: true },
      { environment: 'perf' },
      { profile: { type: 'smoke', vusers: 1 } },
      { confirm_capped: true },
      { max_wait_s: 5 },
    ]) {
      const result = await call(r, { saved_run_id: NIGHTLY, ...extra });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
      expect(result.text).not.toMatch(/^\[not_implemented\]/u);
    }
    expect(executes(r)).toBe(0);
    expect(kept(r)).toEqual([]);
  });
});

describe('run_start_saved: refusals before any question', () => {
  const refusedBeforeAnyQuestion = (r: ToolRig, who: Person): void => {
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(executes(r)).toBe(0);
  };

  it('a protected environment over its limits is refused: the load cannot be lowered, say so and name the ways out', async () => {
    const who = person();
    const r = await rig({ who, saved: [savedWith({ environment_id: QA })] });
    const result = await call(r);
    expect(code(result)).toBe('run_saved_over_limits');
    const text = oneLine(result.text);
    expect(text).toContain('Nightly checkout');
    expect(text).toContain('qa');
    expect(text).toContain(capsText({ maxVu: 100, maxRps: 20 }, T));
    expect(text).toContain('run_start');
    expect(text).toContain('run_save');
    refusedBeforeAnyQuestion(r, who);
  });

  it('the same refusal on the second call of a client that cannot ask: nothing is sent either', async () => {
    const r = await rig({ who: null, saved: [savedWith({ environment_id: QA })] });
    expect(code(await call(r))).toBe('run_saved_over_limits');
    expect(executes(r)).toBe(0);
  });

  it('a protected environment with no limits at all is refused', async () => {
    const who = person();
    const r = await rig({
      who,
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE } })],
      setup: setCaps('qa', {}),
    });
    const result = await call(r);
    expect(code(result)).toBe('run_saved_over_limits');
    expect(oneLine(result.text)).toContain('no limit');
    refusedBeforeAnyQuestion(r, who);
  });

  it('limits the plugin cannot read are refused, not read as none', async () => {
    const who = person();
    const r = await rig({
      who,
      saved: [savedWith({ environment_id: PROD, workload: { ...SMOKE } })],
      setup: setCaps('prod', { max_vu: 'many' }),
    });
    expect(code(await call(r))).toBe('environment_caps_unreadable');
    refusedBeforeAnyQuestion(r, who);
  });

  it('an unprotected environment whose limits the saved load is above is refused too', async () => {
    const who = person();
    const r = await rig({ who, setup: setCaps('perf', { max_vu: 500 }) });
    expect(code(await call(r))).toBe('run_saved_over_limits');
    refusedBeforeAnyQuestion(r, who);
  });

  it('a spike or a stress the limits cannot fit is refused as run_start refuses it', async () => {
    const who = person();
    const r = await rig({
      who,
      saved: [savedWith({ workload: { type: 'spike', vusers: 1, ramp: 0, hold: 0 } })],
      setup: setCaps('perf', { max_vu: 1 }),
    });
    expect(code(await call(r))).toBe('spike_not_possible');
    refusedBeforeAnyQuestion(r, who);
  });

  it.each([
    ['no environment (the default one at run time)', { environment_id: null }],
    ['no load stored', { workload: null }],
    ['a load of a kind the plugin cannot check', { workload: { type: 'production', vusers: 10 } }],
    ['a load without users', { workload: { type: 'ramp' } }],
    ['no target', { scenario_id: null, composite_id: null }],
  ] as const)('a saved run with %s is refused as unreadable', async (_what, change) => {
    const who = person();
    const r = await rig({ who, saved: [savedWith(change)] });
    expect(code(await call(r))).toBe('run_saved_unreadable');
    refusedBeforeAnyQuestion(r, who);
  });

  it('an unknown saved run is a clear not_found', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { saved_run_id: UNKNOWN });
    expect(code(result)).toBe('not_found');
    refusedBeforeAnyQuestion(r, who);
  });

  it('a run of somebody else on the environment is refused with its handle and page', async () => {
    const who = person();
    const r = await rig({ who });
    seedForeignRun(r.fake, {
      id: 'aaaaaaaa-1111-4222-8333-444444444444',
      status: 'running',
      environment_id: PERF,
    });
    const result = await call(r);
    expect(code(result)).toBe('run_environment_busy');
    expect(result.text).toContain('e-aaaaaaaa');
    refusedBeforeAnyQuestion(r, who);
  });

  it('a run of this workspace on the environment, of another target, is refused; the same one is joined, not started twice', async () => {
    const r = await rig({
      running: true,
      saved: [
        BASE,
        savedWith({
          id: OTHER,
          name: 'Other',
          composite_id: null,
          scenario_id: SKLEP_WORLD_IDS.scenarios.zakupy,
        }),
      ],
    });
    await call(r);
    const first = await call(r);
    expect((first.outcome as { status: string }).status).toBe('running');
    expect(executes(r)).toBe(1);
    // the same saved run again: a card, then the yes joins the run under way
    await call(r);
    const joined = await call(r);
    expect(joined.isError, joined.text).toBe(false);
    expect(executes(r)).toBe(1);
    expect((joined.outcome as { status: string }).status).toBe('running');
    // another target on the same environment is refused before any question
    const refused = await call(r, { saved_run_id: OTHER });
    expect(code(refused)).toBe('run_environment_busy');
    expect(executes(r)).toBe(1);
  });

  it('a data shortage the backend calls blocking is refused before the card', async () => {
    const who = person();
    const r = await rig({
      who,
      setup: (fake) => {
        fake.store
          .collection(SKLEP_COLLECTIONS.feeders)
          .update(SKLEP_WORLD_IDS.feeders.konta, { record_count: 100 });
      },
    });
    const result = await call(r);
    expect(code(result)).toBe('data_not_ready');
    refusedBeforeAnyQuestion(r, who);
  });

  it('data that turns short while the question is on the screen refuses the start after the yes', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    who.during = () => {
      r.fake.store
        .collection(SKLEP_COLLECTIONS.feeders)
        .update(SKLEP_WORLD_IDS.feeders.konta, { record_count: 100 });
    };
    expect(code(await call(r))).toBe('data_not_ready');
    expect(executes(r)).toBe(0);
  });

  it('a pre-flight the backend fails to answer refuses the start rather than guessing', async () => {
    const who = person();
    const r = await rig({ who });
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/gatling/compositions/{composition_id}/feeders/preflight',
      { status: 500, body: { detail: { error: 'internal_error', message: 'boom' } } },
    );
    expect((await call(r)).isError).toBe(true);
    refusedBeforeAnyQuestion(r, who);
    setFakePreflight(r.fake.store, 'none', {});
  });
});

describe('run_start_saved: the backend, secrets and texts', () => {
  it('a 500 of the start quoting the token does not leak it; the card was used and nothing is recorded', async () => {
    const r = await rig();
    await call(r);
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/gatling/saved-runs/{saved_run_id}/execute',
      { status: 500, body: { detail: `build failed, key ${CANARY}` } },
    );
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^\[server_error\]/u);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(kept(r)).toEqual([]);
    expect(startedRuns(r.fake)).toEqual([]);
  });

  it('the pre-flight refusal of the backend at the start (422) is shown masked and starts nothing', async () => {
    const r = await rig();
    await call(r);
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/gatling/saved-runs/{saved_run_id}/execute',
      { status: 422, body: { detail: `dataset short, key ${CANARY}` } },
    );
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
  });

  it('secrets in the names, the feeder bindings and the address never come out', async () => {
    const r = await rig({
      saved: [
        savedWith({
          name: `Nightly password: ${BACKEND_CANARY}`,
          target_base_url: `https://api.perf.example.com/x?api_key=${SHAPE_CANARY}`,
          feeder_bindings: { [`slot ${BACKEND_CANARY}`]: SKLEP_WORLD_IDS.feeders.konta },
          feeder_binding_states: { [`slot ${BACKEND_CANARY}`]: 'pinned' },
          cron_expression: `0 2 * * * # password=${BACKEND_CANARY}`,
        }),
      ],
    });
    const card = await call(r);
    const cardData = await call(r, { saved_run_id: NIGHTLY, format: 'data' });
    const done = await call(r);
    for (const text of [card.text, cardData.text, done.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SKLEP_WORLD_IDS.feeders.konta);
    }
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('answers in Polish with every line of the card, the refusal and the result', async () => {
    const r = await rig({ locale: 'pl' });
    const card = await call(r);
    const lines = card.text.split('\n');
    expect(lines[0]).toBe(
      'Potrzebna zgoda (poziom 3) · Start zapisanego przebiegu Nightly checkout',
    );
    expect(lines).toContain(
      'Pytane osobno: to wysyła prawdziwe obciążenie na cel. Pytamy za każdym razem.',
    );
    expect(lines.some((line) => line.startsWith('  Środowisko: „perf”'))).toBe(true);
    const done = await call(r);
    expect(done.text).toContain('Zapisany przebieg „Nightly checkout”');
    const over = await rig({ locale: 'pl', saved: [savedWith({ environment_id: QA })] });
    const refused = await call(over);
    expect(code(refused)).toBe('run_saved_over_limits');
    expect(refused.text).toContain('run_start');
  });
});
