// `run_set_schedule` (module run) on the card of a tool that sends load to the target (level 3, reason
// traffic) with a level 1 for the calls that only clear or only pause: those run at once; a new cron,
// a resume and a cron with a pause are a card and the person's yes in the client's dialog, after the
// refusals that must come before any question (a schedule too often, a saved run the plugin cannot
// weigh, a load above the limits of its environment). The fake backend is compared, not only the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { runSetSchedule } from '../../../src/tools/run/setSchedule.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { registerDataRoutes } from '../../fake-backend/routes/data.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import {
  registerRunModuleRoutes,
  seedSavedRuns,
  type SavedRunBody,
} from '../../fake-backend/routes/run.js';
import { registerRunWriteRoutes } from '../../fake-backend/routes/runWrites.js';
import type { Fake } from '../../fake-backend/server.js';
import { SKLEP_COLLECTIONS, seedSklep, SKLEP_WORLD_IDS } from '../../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../../golden/index.js';
import {
  BACKEND_CANARY,
  CANARY,
  CANARY_PREFIX_LENGTH,
  SHAPE_CANARY,
} from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

vi.setConfig({ testTimeout: 60_000 });

const TOOL = 'run_set_schedule';
const PROJECT = SKLEP_IDS.project;
const NOW = Date.parse('2026-11-28T11:00:00Z');
const NIGHTLY = '7b1c2d3e-0001-4b00-8000-000000000001';
const UNKNOWN = '7b1c2d3e-0009-4b00-8000-000000000009';
const PERF = SKLEP_WORLD_IDS.environments.perf;
const QA = SKLEP_WORLD_IDS.environments.qa;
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
  next_run_at: '2026-11-29T02:00:00Z',
  created_at: '2026-11-20T10:00:00Z',
  updated_at: '2026-11-20T10:00:00Z',
  created_by: null,
  source_execution_id: null,
  target_base_url: 'https://api.perf.example.com/shop',
  feeder_binding_contracts: [],
  feeder_binding_states: {},
  feeder_bindings: {},
};
const UNSCHEDULED: SavedRunBody = {
  ...BASE,
  cron_expression: null,
  schedule_enabled: false,
  next_run_at: null,
};

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly saved?: readonly SavedRunBody[];
  readonly setup?: (fake: Fake) => void;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [runSetSchedule],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDataRoutes(fake);
      registerRunModuleRoutes(fake);
      registerRunWriteRoutes(fake);
      seedSklep(fake.store, { stage: 'data' });
      seedSavedRuns(fake.store, options.saved ?? [BASE]);
      options.setup?.(fake);
    },
    clock: createTestClock(NOW),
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
const call = (r: ToolRig, args: Record<string, unknown>) =>
  r.call(TOOL, { saved_run_id: NIGHTLY, ...args });
const writes = (r: ToolRig): { method: string; path: string; body: unknown }[] =>
  r.fake.calls
    .filter((c) => ['PUT', 'DELETE'].includes(c.method) && /\/(schedule|pause)$/u.test(c.path))
    .map((c) => ({
      method: c.method,
      path: c.path.replace(/^.*saved-runs\/[^/]+/u, ''),
      body: c.body,
    }));
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};
const storedSaved = (r: ToolRig): SavedRunBody | undefined =>
  (
    r.fake.store.collection<{ id: string; value: unknown }>('run_module_reads').get('saved')
      ?.value as SavedRunBody[]
  ).find((item) => item.id === NIGHTLY);
const savedRuns = (r: ToolRig, runs: readonly SavedRunBody[]): void => {
  seedSavedRuns(r.fake.store, runs);
};

interface ScheduleData {
  readonly saved_run_id: string;
  readonly name: string;
  readonly cron: string | null;
  readonly schedule_enabled: boolean;
  readonly paused: boolean;
  readonly next_run_at: string | null;
  readonly state: string;
  readonly undo?: Record<string, unknown>;
}

describe('run_set_schedule: the lowered calls, a clear and a pause', () => {
  it('carries its catalog entry, is on the card of a tool for the target and is not pre-allowed', () => {
    expectCatalogEntry(runSetSchedule);
    expect(runSetSchedule.implemented).toBe(true);
    expect(runSetSchedule.onCard).toBe(true);
    expect(runSetSchedule.catalog.install_allow).toBe(false);
    expect(runSetSchedule.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('a clear runs at once: nobody is asked, one DELETE, the entry has no consent and carries the undo', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { cron: '' });
    expect(result.isError, result.text).toBe(false);
    expect(result.text.split('\n')).toEqual([
      'Saved run "Nightly checkout": schedule cleared.',
      'To undo: run_set_schedule with cron "0 2 * * *" (it asks for consent again).',
    ]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(writes(r)).toEqual([{ method: 'DELETE', path: '/schedule', body: undefined }]);
    expect(storedSaved(r)).toMatchObject({ cron_expression: null, schedule_enabled: false });
    const entry = loggedCalls(r).at(-1) as ReturnType<typeof loggedCalls>[number] & {
      consent?: unknown;
    };
    expect(entry).toMatchObject({
      tool: TOOL,
      status: 'ok',
      result: 'schedule: cleared',
      undo: { tool: TOOL, args: { saved_run_id: NIGHTLY, cron: '0 2 * * *' } },
    });
    expect(entry.args).toContain('Schedule saved run Nightly checkout');
    expect(entry.consent).toBeUndefined();
  });

  it('a pause runs at once: one PUT, the data says paused, the undo resumes', async () => {
    const r = await rig({ who: null });
    const result = await call(r, { paused: true, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    expect(writes(r)).toEqual([{ method: 'PUT', path: '/pause', body: { paused: true } }]);
    expect(dataOf<ScheduleData>(result)).toEqual({
      saved_run_id: NIGHTLY,
      name: 'Nightly checkout',
      cron: '0 2 * * *',
      schedule_enabled: true,
      paused: true,
      next_run_at: null,
      state: 'paused',
      undo: { paused: false },
    });
    const text = await call(r, { paused: true });
    expect(text.text.split('\n')[0]).toBe(
      'Saved run "Nightly checkout": schedule paused (0 2 * * *).',
    );
    expect(loggedCalls(r).at(-2)).toMatchObject({
      result: 'schedule: paused',
      undo: { tool: TOOL, args: { saved_run_id: NIGHTLY, paused: false } },
    });
  });

  it('the clear and the pause are never refused for the limits of the environment', async () => {
    const r = await rig({ saved: [savedWith({ environment_id: QA })] });
    expect((await call(r, { paused: true })).isError).toBe(false);
    expect((await call(r, { cron: '' })).isError).toBe(false);
    expect(writes(r)).toHaveLength(2);
    const bare = await rig({ saved: [savedWith({ environment_id: null, workload: null })] });
    expect((await call(bare, { cron: '' })).isError).toBe(false);
    expect((await call(bare, { paused: true })).isError).toBe(false);
    expect(writes(bare)).toHaveLength(2);
  });

  it('a clear of a saved run with no schedule says so and has no undo', async () => {
    const r = await rig({ saved: [UNSCHEDULED] });
    const result = await call(r, { cron: '' });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toBe('Saved run "Nightly checkout": schedule cleared.');
    expect(loggedCalls(r).at(-1)?.undo).toBeUndefined();
  });

  it('an unknown saved run is not_found', async () => {
    const r = await rig();
    expect(code(await r.call(TOOL, { saved_run_id: UNKNOWN, cron: '' }))).toBe('not_found');
    expect(writes(r)).toEqual([]);
  });
});

describe('run_set_schedule: the card and the decision', () => {
  it('a new cron makes the card, with the load, the limits, the next start so far and the cost', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { cron: '0 3 * * *' });
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe(
      'Consent needed (level 3) · Schedule saved run Nightly checkout: 0 3 * * *',
    );
    expect(lines).toContain(`  Saved run: "Nightly checkout" [${NIGHTLY}]`);
    expect(lines).toContain('  Target: composition "checkout" at https://api.perf.example.com');
    expect(lines).toContain('  Environment: "perf", not protected, no limits set');
    expect(lines).toContain('  Cron: 0 3 * * * (replaces 0 2 * * *)');
    expect(lines).toContain('  Setting a cron also switches the schedule on and unpauses it.');
    expect(lines).toContain('  Next start so far: 2026-11-29 02:00 UTC');
    expect(lines).toContain('Cost: one load run at every cron tick');
    expect(lines).toContain(
      'Asked on its own: this sends real load to the target. It is asked every time.',
    );
    expect(writes(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({ tool: TOOL, status: 'queued' });
  });

  it("the person's yes sets the cron: one PUT, the next start, the undo with the previous cron", async () => {
    const who = person();
    const r = await rig({ who });
    const args = { cron: '0 3 * * *' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(done.text.split('\n')).toEqual([
      'Saved run "Nightly checkout" now runs on 0 3 * * * (next start 2026-11-29 03:00 UTC).',
      'To undo: run_set_schedule with cron "0 2 * * *" (it asks for consent again).',
    ]);
    expect(who.asked).toHaveLength(1);
    expect(who.asked[0]).toContain('Cost: one load run at every cron tick');
    expect(writes(r)).toEqual([
      { method: 'PUT', path: '/schedule', body: { cron_expression: '0 3 * * *' } },
    ]);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      status: 'ok',
      result: 'schedule: scheduled',
      consent: { via: 'client_dialog' },
      undo: { tool: TOOL, args: { saved_run_id: NIGHTLY, cron: '0 2 * * *' } },
    });
    expect(kept(r)).toEqual([]);
  });

  it('a first cron has an undo that clears; the data carries the backend values', async () => {
    const r = await rig({ saved: [UNSCHEDULED] });
    const args = { cron: '30 4 * * mon', format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(dataOf<ScheduleData>(done)).toMatchObject({
      cron: '30 4 * * mon',
      schedule_enabled: true,
      paused: false,
      next_run_at: '2026-11-29T03:00:00Z',
      state: 'scheduled',
    });
    expect(loggedCalls(r).at(-1)?.undo).toMatchObject({
      tool: TOOL,
      args: { saved_run_id: NIGHTLY, cron: '' },
    });
  });

  it('the undo of a cron, run for real, puts the previous cron back (it asks again)', async () => {
    const r = await rig();
    const args = { cron: '0 3 * * *' };
    await call(r, args);
    await call(r, args);
    const undo = loggedCalls(r).at(-1)?.undo;
    await call(r, undo?.args ?? {});
    const restored = await call(r, undo?.args ?? {});
    expect(restored.isError, restored.text).toBe(false);
    expect(storedSaved(r)?.cron_expression).toBe('0 2 * * *');
  });

  it('a resume asks; the card says it resumes, and the yes sends the pause request', async () => {
    const who = person();
    const r = await rig({ who, saved: [savedWith({ paused: true })] });
    const args = { paused: false };
    const card = await call(r, args);
    expect(card.text.split('\n')[0]).toBe(
      'Consent needed (level 3) · Schedule saved run Nightly checkout: 0 2 * * *',
    );
    expect(card.text).toContain('  Paused: no (resumes the schedule)');
    expect(writes(r)).toEqual([]);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(writes(r)).toEqual([{ method: 'PUT', path: '/pause', body: { paused: false } }]);
    expect(done.text.split('\n')[0]).toBe(
      'Saved run "Nightly checkout" now runs on 0 2 * * * (next start 2026-11-29 03:00 UTC).',
    );
    expect(loggedCalls(r).at(-1)?.undo).toMatchObject({ args: { paused: true } });
  });

  it('a cron with a pause asks, sets the cron and then pauses; a cron with a resume sends only the cron', async () => {
    const r = await rig();
    const both = { cron: '0 3 * * *', paused: true };
    await call(r, both);
    await call(r, both);
    expect(writes(r)).toEqual([
      { method: 'PUT', path: '/schedule', body: { cron_expression: '0 3 * * *' } },
      { method: 'PUT', path: '/pause', body: { paused: true } },
    ]);
    expect(storedSaved(r)).toMatchObject({ cron_expression: '0 3 * * *', paused: true });
    const second = await rig();
    const resume = { cron: '0 4 * * *', paused: false };
    await call(second, resume);
    await call(second, resume);
    expect(writes(second)).toEqual([
      { method: 'PUT', path: '/schedule', body: { cron_expression: '0 4 * * *' } },
    ]);
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'the person answering %s changes nothing: consent_missing, and the card is gone',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      await call(r, { cron: '0 3 * * *' });
      expect(code(await call(r, { cron: '0 3 * * *' }))).toBe('consent_missing');
      expect(writes(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    },
  );

  it('a client that cannot ask is refused for a level-3 call and gets no card', async () => {
    const r = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) {
      expect(code(await call(r, { cron: '0 3 * * *' }))).toBe('consent_missing');
    }
    expect(code(await call(r, { paused: false }))).toBe('consent_missing');
    expect(writes(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it.each([
    ['its load', { workload: { ...RAMP_2000, vusers: 1500 } }],
    ['its environment', { environment_id: QA, workload: { ...SMOKE } }],
    ['its target address', { target_base_url: 'https://api.other.example.com' }],
    ['its cron', { cron_expression: '0 5 * * *' }],
    ['its pause', { paused: true }],
    ['whether the schedule is on', { schedule_enabled: false }],
    ['its feeder bindings', { feeder_bindings: { users: SKLEP_WORLD_IDS.feeders.konta } }],
    ['its target', { composite_id: null, scenario_id: SKLEP_WORLD_IDS.scenarios.zakupy }],
  ] as const)('a saved run edited (%s) after the card is a new card', async (_what, change) => {
    const who = person();
    const r = await rig({ who });
    await call(r, { cron: '0 3 * * *' });
    savedRuns(r, [savedWith(change)]);
    const next = await call(r, { cron: '0 3 * * *' });
    expect(next.isError, next.text).toBe(false);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(writes(r)).toEqual([]);
  });

  it('a change of the next start alone is not a new card: it is shown, not bound', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r, { cron: '0 3 * * *' });
    savedRuns(r, [savedWith({ next_run_at: '2026-11-30T02:00:00Z' })]);
    const done = await call(r, { cron: '0 3 * * *' });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).not.toContain('this is a new one');
    expect(who.asked).toHaveLength(1);
    expect(writes(r)).toHaveLength(1);
  });

  it('the model has no argument that confirms or lowers a call', async () => {
    const r = await rig();
    for (const extra of [{ confirm: true }, { consent: 'given' }, { token: 'x' }, { level: 1 }]) {
      const result = await call(r, { cron: '0 3 * * *', ...extra });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
    }
    expect(writes(r)).toEqual([]);
  });

  it('answers in Polish with every line of the card and of the results', async () => {
    const r = await rig({ locale: 'pl' });
    const card = await call(r, { cron: '0 3 * * *' });
    const lines = card.text.split('\n');
    expect(lines[0]).toBe(
      'Potrzebna zgoda (poziom 3) · Harmonogram zapisanego przebiegu Nightly checkout: 0 3 * * *',
    );
    expect(lines).toContain('Koszt: jeden przebieg z obciążeniem przy każdym uderzeniu crona');
    const done = await call(r, { cron: '0 3 * * *' });
    expect(done.text.split('\n')[0]).toBe(
      'Zapisany przebieg „Nightly checkout” działa teraz według 0 3 * * * (następny start 2026-11-29 03:00 UTC).',
    );
    const cleared = await call(r, { cron: '' });
    expect(cleared.text.split('\n')[0]).toBe(
      'Zapisany przebieg „Nightly checkout”: harmonogram wyczyszczony.',
    );
  });
});

describe('run_set_schedule: refusals before any question', () => {
  const none = (r: ToolRig, who: Person): void => {
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(writes(r)).toEqual([]);
  };

  it('neither a cron nor a pause is invalid_arguments, and a clear together with a pause too', async () => {
    const who = person();
    const r = await rig({ who });
    for (const args of [{}, { cron: '', paused: true }, { cron: '', paused: false }]) {
      const result = await call(r, args);
      expect(code(result), JSON.stringify(args)).toBe('invalid_arguments');
    }
    none(r, who);
  });

  it.each([
    ['* * * * *', 1],
    ['*/4 * * * *', 4],
    ['0,3 * * * *', 3],
    ['1-10 * * * *', 1],
    ['0-30/2 * * * *', 2],
    ['0,2 */1 * * *', 2],
  ] as const)('the cron %s ticks every %i minutes: refused as too often', async (cron, every) => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { cron });
    expect(code(result), result.text).toBe('run_schedule_too_often');
    expect(result.text).toContain(String(every));
    expect(result.text).toContain('5 minutes');
    none(r, who);
  });

  it.each([
    '*/5 * * * *',
    '0 * * * *',
    '0 3 * * *',
    '15,45 * * * *',
    '0 */2 * * mon-fri',
    '5 0 1 1 *',
  ])('the cron %s is accepted', async (cron) => {
    const r = await rig();
    const result = await call(r, { cron });
    expect(result.isError, `${cron}: ${result.text}`).toBe(false);
    expect(result.text).toContain('Consent needed');
  });

  it.each([
    'abc',
    '0 3 * *',
    '0 3 * * * *',
    '61 * * * *',
    '0 25 * * *',
    '0 3 32 * *',
    '0 3 0 * *',
    '0 3 * 13 *',
    '0 3 * * 8',
    '*/0 * * * *',
    '5-1 * * * *',
    '0 3 * * foo',
    '0 3 * * *; drop',
    ' ',
  ])('the cron %j is refused locally as invalid_arguments', async (cron) => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { cron });
    expect(code(result), result.text).toBe('invalid_arguments');
    none(r, who);
  });

  it('a protected environment with a load above its limits: a new cron and a resume are refused before the card', async () => {
    const who = person();
    const r = await rig({ who, saved: [savedWith({ environment_id: QA, paused: true })] });
    for (const args of [
      { cron: '0 3 * * *' },
      { paused: false },
      { cron: '0 3 * * *', paused: true },
    ]) {
      const result = await call(r, args);
      expect(code(result), result.text).toBe('run_schedule_over_limits');
      expect(result.text).toContain('run_save');
      expect(result.text).toContain('run_start');
    }
    none(r, who);
  });

  it('a protected environment with no limits, limits that cannot be read, and an unprotected environment over its limits are refused', async () => {
    const protectedNone = await rig({
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE } })],
      setup: setCaps('qa', {}),
    });
    expect(code(await call(protectedNone, { cron: '0 3 * * *' }))).toBe('run_schedule_over_limits');
    const unreadable = await rig({
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE } })],
      setup: setCaps('qa', { max_vu: 'many' }),
    });
    expect(code(await call(unreadable, { cron: '0 3 * * *' }))).toBe('environment_caps_unreadable');
    const over = await rig({ setup: setCaps('perf', { max_vu: 500 }) });
    expect(code(await call(over, { cron: '0 3 * * *' }))).toBe('run_schedule_over_limits');
    for (const one of [protectedNone, unreadable, over]) expect(writes(one)).toEqual([]);
  });

  it('a protected environment within its limits asks, and says so on the card', async () => {
    const r = await rig({ saved: [savedWith({ environment_id: QA, workload: { ...SMOKE } })] });
    const card = await call(r, { cron: '0 3 * * *' });
    expect(card.isError, card.text).toBe(false);
    expect(card.text).toContain('Environment: "qa", protected, limits 100 users / 20 new/s');
    expect(card.text).toContain('within the limits');
  });

  it.each([
    ['no environment', { environment_id: null }],
    ['no load', { workload: null }],
    ['a load the plugin cannot weigh', { workload: { type: 'production', vusers: 10 } }],
    ['no target', { scenario_id: null, composite_id: null }],
  ] as const)(
    'a saved run with %s: a schedule that starts runs is refused',
    async (_what, change) => {
      const who = person();
      const r = await rig({ who, saved: [savedWith(change)] });
      expect(code(await call(r, { cron: '0 3 * * *' }))).toBe('run_schedule_unreadable');
      none(r, who);
    },
  );

  it('the limits lowered while the question is on the screen refuse the change (the card is read again)', async () => {
    const who = person();
    const r = await rig({
      who,
      saved: [savedWith({ environment_id: QA, workload: { ...SMOKE, vusers: 50 } })],
    });
    await call(r, { cron: '0 3 * * *' });
    who.during = () => {
      setCaps('qa', { max_vu: 10, max_rps: 5 })(r.fake);
    };
    const result = await call(r, { cron: '0 3 * * *' });
    expect(code(result)).toBe('run_schedule_over_limits');
    expect(writes(r)).toEqual([]);
  });

  /** The yes of a repeat waits for the lock of the environment; `change` happens after the card's last read. */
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
      const pending = call(r, { cron: '0 3 * * *' });
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.endsWith(`/saved-runs/${NIGHTLY}`))
          .length;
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

  it('the environment made protected, or the saved run edited, after the last read of the card is refused: nothing is sent', async () => {
    const protectedLater = await rig();
    await call(protectedLater, { cron: '0 3 * * *' });
    const limits = await yesWaitingForItsTurn(protectedLater, () => {
      setCaps('perf', { max_vu: 10 }, true)(protectedLater.fake);
    });
    expect(code(limits)).toBe('run_schedule_over_limits');
    expect(writes(protectedLater)).toEqual([]);
    const edited = await rig();
    await call(edited, { cron: '0 3 * * *' });
    const changed = await yesWaitingForItsTurn(edited, () => {
      savedRuns(edited, [savedWith({ paused: true })]);
    });
    expect(code(changed)).toBe('run_schedule_changed');
    expect(writes(edited)).toEqual([]);
  });
});

describe('run_set_schedule: the backend, secrets and texts', () => {
  it('a 409 of the backend quoting the token after the yes is shown without it, and nothing is changed', async () => {
    const r = await rig();
    await call(r, { cron: '0 3 * * *' });
    r.fake.faults.next(
      'PUT',
      '/api/v1/projects/{project_id}/gatling/saved-runs/{saved_run_id}/schedule',
      {
        status: 409,
        body: { detail: { error: 'protected', message: `no limits, key ${CANARY}` } },
      },
    );
    const result = await call(r, { cron: '0 3 * * *' });
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(kept(r)).toEqual([]);
  });

  it('a failing clear (lowered) quoting the token does not leak it either', async () => {
    const r = await rig();
    r.fake.faults.next(
      'DELETE',
      '/api/v1/projects/{project_id}/gatling/saved-runs/{saved_run_id}/schedule',
      { status: 500, body: { detail: { error: 'internal_error', message: `key ${CANARY}` } } },
    );
    const result = await call(r, { cron: '' });
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
  });

  it('secrets in the name, the address, the cron and the bindings never come out', async () => {
    const r = await rig({
      saved: [
        savedWith({
          name: `Nightly password: ${BACKEND_CANARY}`,
          target_base_url: `https://user:${BACKEND_CANARY}@api.perf.example.com/x?api_key=${SHAPE_CANARY}`,
          cron_expression: '0 2 * * *',
          feeder_bindings: { [`slot ${BACKEND_CANARY}`]: SKLEP_WORLD_IDS.feeders.konta },
          feeder_binding_states: { [`slot ${BACKEND_CANARY}`]: 'pinned' },
        }),
      ],
    });
    const card = await call(r, { cron: '0 3 * * *' });
    const cardData = await call(r, { cron: '0 3 * * *', format: 'data' });
    const done = await call(r, { cron: '0 3 * * *' });
    const cleared = await call(r, { cron: '' });
    for (const text of [card.text, cardData.text, done.text, cleared.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SKLEP_WORLD_IDS.feeders.konta);
    }
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('a previous cron that holds a secret is not offered as an undo and never shown', async () => {
    const r = await rig({
      saved: [savedWith({ cron_expression: `0 2 * * * Authorization: Bearer ${SHAPE_CANARY}` })],
    });
    const result = await call(r, { cron: '' });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    expect(result.text).not.toContain('To undo');
    expect(loggedCalls(r).at(-1)?.undo).toBeUndefined();
  });

  it('arguments outside the catalog are refused before anything is sent', async () => {
    const r = await rig();
    for (const args of [
      {},
      { saved_run_id: 'nope', cron: '' },
      { cron: 'x'.repeat(101) },
      { cron: 5 },
      { paused: 'yes' },
      { cron: '', project_id: PROJECT },
      { cron: '', environment: 'perf' },
    ]) {
      const result = await r.call(TOOL, { saved_run_id: NIGHTLY, ...args });
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    expect(writes(r)).toEqual([]);
    expect(dataOf(await call(r, { cron: '' }))).toBeDefined();
  });
});
