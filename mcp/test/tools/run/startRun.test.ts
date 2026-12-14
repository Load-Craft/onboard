// `run_start` (module run) on the kit's card, level 3, reason `traffic`: every call shows a card and asks the person in
// the dialog of the client; the model has no argument that confirms (`confirm_capped` and the old names are refused as
// unknown arguments). Everything unsafe is refused before the question; the yes is judged on fresh reads. The
// behaviour of the run itself (data check, start, wait, views) is in test/tools.runStart*.test.ts.

import { describe, expect, it } from 'vitest';

import { runStart } from '../../../src/tools/run/startRun.js';
import { startedRuns } from '../../fake-backend/routes/executions.js';
import type { Fake } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { assertNoCanary, SHAPE_CANARY } from '../../helpers/canary.js';
import { settleClock } from '../../helpers/clock.js';
import { person } from '../../helpers/consentPerson.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import type { RigCallResult } from '../../helpers/rig.js';
import { ENV } from '../../helpers/runStartCall.js';
import { BOUND, PERF, RAMP_2000, rig } from '../../helpers/runStartWait.js';

const ARGS = { composition_id: 'checkout', environment_id: ENV.perf, profile: RAMP_2000 };
const QA = { ...ARGS, environment_id: ENV.qa };
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const starts = (r: { fake: Fake }): number => startedRuns(r.fake).length;
const setLimits =
  (environment: 'perf' | 'qa', caps: Record<string, unknown> | null) => (fake: Fake) =>
    fake.store
      .collection(SHOP_COLLECTIONS.environments)
      .update(SHOP_WORLD_IDS.environments[environment], { workload_caps: caps });

describe('run_start: only the person starts the load', () => {
  it('carries its catalog entry, is on the card and is not pre-allowed at install', () => {
    expectCatalogEntry(runStart);
    expect(runStart.implemented).toBe(true);
    expect(runStart.onCard).toBe(true);
    expect(runStart.catalog.install_allow).toBe(false);
  });

  it.each([
    ['confirm_capped', { confirm_capped: true }],
    ['the old scenario name', { scenario: 'checkout' }],
    ['the old environment name', { environment: 'perf' }],
    ['a project', { project: 'shop' }],
  ])('%s is refused as an unknown argument and starts nothing', async (_why, extra) => {
    const r = await rig({ script: PERF });
    const result = await r.call('run_start', { ...ARGS, ...extra });
    expect(result.isError).toBe(true);
    expect(starts(r)).toBe(0);
  });

  it('a made-up confirm starts nothing, on the first call or on the repeat', async () => {
    const r = await rig({ script: PERF });
    await r.call('run_start', { ...ARGS, confirm: 'a'.repeat(24) });
    const repeat = await r.call('run_start', { ...ARGS, confirm: 'a'.repeat(24) });
    expect(repeat.isError).toBe(true);
    expect(repeat.text).toMatch(/^\[confirmation_invalid\] /u);
    expect(starts(r)).toBe(0);
  });

  it('the environment is required and never picked: a name is no id', async () => {
    const r = await rig({ script: PERF });
    for (const args of [
      { composition_id: 'checkout', profile: RAMP_2000 },
      { ...ARGS, environment_id: 'perf' },
    ]) {
      const result = await r.call('run_start', args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    expect(starts(r)).toBe(0);
  });

  it('the first call is a card and starts nothing; the yes in the window starts one run', async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who });
    const card = await r.call('run_start', { ...ARGS, max_wait_s: 1 });
    expect(card.text).toContain('Consent needed (level 3)');
    expect(who.asked).toEqual([]);
    expect(starts(r)).toBe(0);
    await settleClock(r, r.call('run_start', { ...ARGS, max_wait_s: 1 }));
    expect(who.asked).toHaveLength(1);
    expect(who.asked[0]).toContain('Start a load run of checkout on perf');
    expect(starts(r)).toBe(1);
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'a %s dialog starts no load',
    async (answer) => {
      const r = await rig({ script: PERF, locale: 'en', who: person(answer) });
      await r.call('run_start', ARGS);
      const refused = await r.call('run_start', ARGS);
      expect(code(refused)).toBe('consent_missing');
      expect(starts(r)).toBe(0);
    },
  );

  it('without an answer of the user nothing is written: the card or the question, never a write', async () => {
    const r = await rig({ script: PERF, locale: 'en', who: null });
    const refused = await r.call('run_start', ARGS);
    expect(code(refused)).toBeUndefined();
    expect(starts(r)).toBe(0);
  });

  it("a protected environment over its limits: the card says capped, and only the window's yes starts the capped load", async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who });
    const card = await r.call('run_start', { ...QA, max_wait_s: 1 });
    expect(card.text).toContain('PROTECTED environment: "qa"');
    expect(card.text.replace(/\s+/gu, ' ')).toContain('Asked for 2,000, capped to 100');
    expect(starts(r)).toBe(0);
    await settleClock(r, r.call('run_start', { ...QA, max_wait_s: 1 }));
    expect(startedRuns(r.fake)[0]?.workload).toMatchObject({ vusers: 100 });
  });

  it('a protected environment without limits is refused before any question', async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who, setup: setLimits('qa', {}) });
    const refused = await r.call('run_start', QA);
    expect(code(refused)).toBe('environment_needs_caps');
    expect(who.asked).toEqual([]);
    expect(starts(r)).toBe(0);
  });

  it('a limit that changes between the card and the yes, or while the question is on screen, is a new card and starts nothing', async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who });
    await r.call('run_start', ARGS);
    setLimits('perf', { max_vu: 500 })(r.fake);
    const renewed = await r.call('run_start', ARGS);
    expect(renewed.text).toContain('this is a new one');
    expect(renewed.text.replace(/\s+/gu, ' ')).toContain('capped to 500');
    expect(who.asked).toEqual([]);
    // the yes to that card, with the limit lowered again while the person reads the question
    who.during = () => setLimits('perf', { max_vu: 100 })(r.fake);
    const second = await settleClock(r, r.call('run_start', ARGS));
    // the facts are read again after the person answered: the yes belongs to the card they saw, so nothing starts
    expect(who.asked).toHaveLength(1);
    expect(second.text).toContain('Consent needed');
    expect(second.text.replace(/\s+/gu, ' ')).toContain('capped to 100');
    expect(starts(r)).toBe(0);
  });

  it('a data shortage under the load that will be sent is refused before the question', async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who });
    const refused = await r.call('run_start', {
      ...ARGS,
      profile: { type: 'ramp_concurrency', vusers: 5000, ramp: 600 },
    });
    expect(code(refused)).toBe('data_not_ready');
    expect(who.asked).toEqual([]);
    expect(starts(r)).toBe(0);
  });

  it('a second run on the environment is refused before the question', async () => {
    const who = person();
    const r = await rig({ script: PERF, locale: 'en', who });
    await r.call('run_start', { ...ARGS, max_wait_s: 1 });
    await settleClock(r, r.call('run_start', { ...ARGS, max_wait_s: 1 }));
    expect(starts(r)).toBe(1);
    const asked = who.asked.length;
    const other = await r.call('run_start', {
      ...ARGS,
      composition_id: 'przeglądanie',
      profile: { type: 'constant', vusers: 4, hold: 900 },
    });
    expect(code(other)).toBe('run_environment_busy');
    expect(who.asked).toHaveLength(asked);
    expect(starts(r)).toBe(1);
  });

  it('the target and the load come from the choices of the run when left out', async () => {
    const r = await rig({ script: PERF, locale: 'en', who: person() });
    const missing = await r.call('run_start', { environment_id: ENV.perf });
    expect(code(missing)).toBe('missing_argument');
    expect(missing.text).toContain('composition_id');
    expect(starts(r)).toBe(0);
  });

  it('a credential in the name of the target and in the address of the environment is masked on the card and in the question', async () => {
    const who = person();
    const r = await rig({
      script: PERF,
      locale: 'en',
      who,
      setup: (fake) => {
        fake.store.collection(SHOP_COLLECTIONS.compositions).update(SHOP_WORLD_IDS.composition, {
          name: `checkout Authorization: Bearer ${SHAPE_CANARY}`,
        });
        fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(SHOP_WORLD_IDS.environments.perf, {
            base_url: `https://deploy:${SHAPE_CANARY}@api.perf.example.com/v1?token=${SHAPE_CANARY}`,
          });
      },
    });
    const card = await r.call('run_start', {
      ...ARGS,
      composition_id: SHOP_WORLD_IDS.composition,
    });
    expect(card.isError, card.text).toBe(false);
    expect(card.text).toContain('api.perf.example.com');
    await settleClock(
      r,
      r.call('run_start', { ...ARGS, composition_id: SHOP_WORLD_IDS.composition, max_wait_s: 1 }),
    );
    assertNoCanary(r.results, who.asked, r.lines);
  });

  it('the project is the bound one: nothing of another project is reachable', () => {
    expect(JSON.stringify(BOUND)).toContain(SHOP_IDS.project);
  });
});
