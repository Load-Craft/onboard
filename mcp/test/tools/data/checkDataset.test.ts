// `data_check_dataset` (module data): the first tool that signs in to the target with a credential it
// does not show, on the gate of a tool that probes with one (level 2, level 3 on a protected environment).
// The backend signs in itself with row 1 of the dataset; the plugin only names the slot and the environment.
// These tests come first and are adversarial: the passwords of the dataset are searched for everywhere,
// even when the backend echoes them, and the protected environment is never probed on a level-2 yes.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { dataCheckDataset } from '../../../src/tools/data/checkDataset.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import { seedFeederUsers } from '../../fake-backend/routes/dataWrites.js';
import { planProbe, probeBodies, type ProbePlan } from '../../fake-backend/routes/dataProbe.js';
import { seedEnvironment } from '../../fake-backend/routes/project.js';
import type { Fake } from '../../fake-backend/server.js';
import {
  seedShop,
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  type ShopFeeder,
} from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { BACKEND_CANARY, CANARY, CANARY_PREFIX_LENGTH } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const TOOL = 'data_check_dataset';
const PROJECT = SHOP_IDS.project;
const DATASET = SHOP_WORLD_IDS.feeders.konta;
const ENV = SHOP_WORLD_IDS.environments.perf;
const ZAKUPY = SHOP_WORLD_IDS.scenarios.zakupy;
const KONTO = SHOP_WORLD_IDS.scenarios.konto;
const PROBE = '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/probe';
/** The passwords of the dataset: row 1 is the one the backend signs in with. */
const PASS1 = 'Zx9!kP2mQ7canaryPw';
const PASS2 = 'Rw4#tY8nB1otherRowPw';
const CONTENT = `email,password\nuser1@example.test,${PASS1}\nuser2@example.test,${PASS2}\n`;

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  /** Both scenarios use the dataset (the default: only `zakupy` does). */
  readonly both?: boolean;
  readonly unbound?: boolean;
  readonly protectedEnv?: boolean;
  readonly plan?: ProbePlan;
  readonly setup?: (fake: Fake) => void;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [dataCheckDataset],
    world: (fake: Fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: 'data' });
      fake.store
        .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
        .update(DATASET, { content: CONTENT });
      if (options.unbound !== true) {
        seedFeederUsers(fake.store, DATASET, [
          { id: ZAKUPY, kind: 'scenario', name: 'zakupy' },
          ...(options.both === true
            ? [{ id: KONTO, kind: 'scenario' as const, name: 'konto' }]
            : []),
        ]);
      }
      if (options.protectedEnv === true) setProtected(fake, true);
      if (options.plan !== undefined) planProbe(fake.store, DATASET, options.plan);
      options.setup?.(fake);
    },
    clock: createTestClock(Date.parse('2026-11-29T10:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'shop' },
      }),
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

function setProtected(fake: Fake, value: boolean): void {
  fake.store.collection(SHOP_COLLECTIONS.environments).update(ENV, { protected: value });
}

const ARGS = { dataset_id: DATASET, env: ENV };
const call = (r: ToolRig, args: Record<string, unknown> = ARGS) => r.call(TOOL, args);
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const probes = (r: ToolRig) =>
  r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/probe'));
const abs = (r: ToolRig, rel: string): string => join(r.workspace, rel);
const stateFile = (r: ToolRig): string => abs(r, 'loadcraft/.cache/state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};

// ---- the search for the passwords ---------------------------------------------------------------

function shapes(secret: string): string[] {
  const out = new Set<string>([
    secret,
    Buffer.from(secret).toString('base64'),
    Buffer.from(secret).toString('base64').replaceAll('=', ''),
    Buffer.from(secret).toString('base64url'),
    Buffer.from(secret).toString('hex'),
    encodeURIComponent(secret),
    JSON.stringify(secret).slice(1, -1),
    [...secret].reverse().join(''),
  ]);
  for (let at = 0; at + 9 <= secret.length; at += 1) out.add(secret.slice(at, at + 9));
  return [...out];
}

function filesUnder(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) found.push(path);
    }
  };
  walk(root);
  return found;
}

function expectNoSecret(where: string, text: string): void {
  for (const secret of [PASS1, PASS2]) {
    for (const shape of shapes(secret)) {
      if (text.includes(shape))
        throw new Error(`a password leaked into ${where}: "${shape.slice(0, 4)}…"`);
    }
  }
}

/** Every place: the answers, the data, the files of the workspace (state, journal and its detail), the log. */
function expectNoSecretAnywhere(r: ToolRig, results: readonly RigCallResult[]): void {
  for (const file of filesUnder(r.workspace)) {
    expectNoSecret(`the file ${relative(r.workspace, file)}`, readFileSync(file, 'utf8'));
  }
  expectNoSecret('the log of the server', JSON.stringify(r.logRecords()));
  results.forEach((result, index) => {
    expectNoSecret(`the text of call ${String(index + 1)}`, result.text);
    expectNoSecret(
      `the outcome of call ${String(index + 1)}`,
      JSON.stringify(result.outcome ?? null),
    );
  });
}

async function checked(options: Options = {}, args: Record<string, unknown> = ARGS) {
  const r = await rig(options);
  const card = await call(r, args);
  const done = await call(r, args);
  return { r, card, done };
}

interface Data {
  readonly dataset_id: string;
  readonly name: string;
  readonly env: { readonly id: string; readonly name: string; readonly protected: boolean };
  readonly scenario_id: string;
  readonly slot: string;
  readonly results: readonly {
    readonly kind: string;
    readonly ok: boolean;
    readonly status_code: number | null;
    readonly latency_ms: number | null;
    readonly detail: string;
    readonly sampled: string | null;
  }[];
  readonly ok: boolean;
}

// ---- adversarial: the passwords -------------------------------------------------------------------

describe('data_check_dataset: no password of the dataset comes out', () => {
  it('after the yes no password is in any text, data, file, journal, detail or log, in any encoding', async () => {
    const { r, card, done } = await checked();
    expect(done.isError, done.text).toBe(false);
    const data = await call(r, { ...ARGS, format: 'data' });
    expectNoSecretAnywhere(r, [card, done, data]);
  });

  it('the backend echoes the password in its answer: detail and sampled are masked, whatever the encoding', async () => {
    const echoes = [
      PASS1,
      Buffer.from(PASS1).toString('base64'),
      encodeURIComponent(PASS1),
      `user1@example.test:${PASS1}`,
    ];
    for (const echo of echoes) {
      const r = await rig({
        plan: {
          result: {
            ok: false,
            status_code: 401,
            detail: `POST /auth/login → 401 for password ${echo}`,
            sampled: `user1@… / ${echo}`,
          },
        },
      });
      const args = { ...ARGS, format: 'data' };
      await call(r, args);
      const done = await call(r, args);
      expect(done.isError, done.text).toBe(false);
      expectNoSecretAnywhere(r, [done]);
      expect(dataOf<Data>(done)?.ok).toBe(false);
    }
  });

  it('a 400, a 409 and a 500 that quote the password do not leak it', async () => {
    for (const refuse of [
      { status: 400, body: { detail: `Slot has no credential column: ${PASS1}` } },
      { status: 403, body: { detail: `probes disabled ${PASS2}` } },
      { status: 500, body: { detail: `boom ${PASS1} ${Buffer.from(PASS1).toString('base64')}` } },
      { status: 500, body: { detail: `boom, key ${CANARY}` } },
    ]) {
      const r = await rig({ plan: { refuse } });
      await call(r);
      const result = await call(r);
      expect(result.isError).toBe(true);
      expectNoSecretAnywhere(r, [result]);
      expect(result.text).not.toContain(CANARY);
      expect(probes(r)).toHaveLength(1);
      expect(kept(r)).toEqual([]);
    }
  });

  it('the request carries the slot and the environment and nothing of the row: no password, no email, no token', async () => {
    const { r } = await checked();
    expect(probeBodies(r.fake.store)).toEqual([
      { scenario_id: ZAKUPY, slot: 'accounts', environment_id: ENV, confirm_protected: false },
    ]);
    expect(JSON.stringify(probes(r)[0]?.body)).not.toContain('user1@');
  });

  it('the card shows the names, never a value of the dataset: not a cell, not an email', async () => {
    const r = await rig();
    const card = await call(r);
    expect(card.isError, card.text).toBe(false);
    expectNoSecret('the card', card.text);
    expect(card.text).not.toContain('user1@example.test');
    expect(card.text).not.toContain('user2@example.test');
    expect(probes(r)).toEqual([]);
  });

  it('the journal has the template, the entry carries the consent, and its detail holds no password', async () => {
    const { r, done } = await checked();
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Check dataset konta against perf',
      result: 'sign-in: true; 0/0 entities found',
      consent: { via: 'client_dialog' },
    });
    expectNoSecretAnywhere(r, [done]);
  });

  it('the passwords of the whole dataset are registered by the card: a password a later answer quotes is masked', async () => {
    const r = await rig({
      plan: {
        result: {
          ok: false,
          status_code: 401,
          detail: `the second row ${PASS2} was refused`,
          sampled: null,
        },
      },
    });
    await call(r);
    const done = await call(r);
    expectNoSecret('the answer', done.text);
    expect(done.text).toContain('[redacted]');
  });

  it('a name of the dataset or of the environment that carries a credential does not reach the card or the data', async () => {
    const r = await rig({
      setup: (fake) => {
        fake.store
          .collection(SHOP_COLLECTIONS.feeders)
          .update(DATASET, { name: `accounts password: ${BACKEND_CANARY}` });
        fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(ENV, { base_url: `https://user:${BACKEND_CANARY}@shop.example.test/api` });
      },
    });
    const card = await call(r);
    const done = await call(r, { ...ARGS, format: 'data' });
    for (const text of [card.text, done.text, readFileSync(stateFile(r), 'utf8')]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    }
  });
});

// ---- the level of the card and the confirmation -------------------------------------------------------

describe('data_check_dataset: level 2, and level 3 on a protected environment', () => {
  it('an environment that is not protected is a level-2 card, and the yes sends confirm_protected false', async () => {
    const who = person();
    const { r, card, done } = await checked({ who });
    expect(card.text.split('\n')[0]).toBe(
      'Consent needed (level 2) · Check dataset konta against perf',
    );
    expect(card.text).not.toContain('PROTECTED');
    expect(card.text).not.toContain('Asked on its own');
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(probeBodies(r.fake.store).map((body) => body.confirm_protected)).toEqual([false]);
  });

  it('a protected environment is a level-3 card that says so first, and only its yes sends confirm_protected true', async () => {
    const who = person();
    const r = await rig({ who, protectedEnv: true });
    const card = await call(r);
    const lines = card.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Check dataset konta against perf');
    expect(lines[1]).toBe(
      '  PROTECTED environment "perf": the check signs in there with a real account of the dataset.',
    );
    expect(card.text).toContain('Asked on its own: the environment is protected.');
    expect(probes(r)).toEqual([]);
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(probeBodies(r.fake.store).map((body) => body.confirm_protected)).toEqual([true]);
  });

  it('the data of a check of a protected environment says it is protected', async () => {
    const args = { ...ARGS, format: 'data' };
    const { done } = await checked({ protectedEnv: true }, args);
    expect(dataOf<Data>(done)?.env).toEqual({ id: ENV, name: 'perf', protected: true });
  });

  it('a level-2 card is not the yes of a level-3 one: the environment turned protected after the yes of the first', async () => {
    const who = person();
    const r = await rig({ who });
    const first = await call(r);
    expect(first.text).toContain('(level 2)');
    setProtected(r.fake, true);
    const next = await call(r);
    expect(next.isError, next.text).toBe(false);
    expect(next.text).toContain('(level 3)');
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(probes(r)).toEqual([]);
  });

  it('the environment turned protected between the card and the run: refused, nothing is sent', async () => {
    const r = await rig();
    await call(r);
    let release: () => void = () => undefined;
    const held = withStartLock(
      PROJECT,
      `data-check:${DATASET}`,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    try {
      const pending = call(r);
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.includes(`/environments/${ENV}`))
          .length;
      let last = -1;
      let steady = 0;
      for (let n = 0; n < 500 && steady < 10; n += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        steady = reads() >= 2 && reads() === last ? steady + 1 : 0;
        last = reads();
      }
      expect(steady).toBeGreaterThanOrEqual(10);
      setProtected(r.fake, true);
      release();
      await held;
      const result = await pending;
      expect(code(result), result.text).toBe('data_check_env_changed');
    } finally {
      release();
    }
    expect(probes(r)).toEqual([]);
  });

  it('a backend that asks for the confirmation of a level-2 card is the environment changed: one request, never retried with true', async () => {
    const r = await rig({
      setup: (fake) => {
        // the backend says the environment is protected although the card did not
        fake.faults.next('POST', PROBE, {
          status: 409,
          body: {
            detail: {
              code: 'protected_environment_requires_confirmation',
              message: 'confirm',
              environment_name: 'perf',
            },
          },
        });
      },
    });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('data_check_env_changed');
    expect(probes(r)).toHaveLength(1);
    expect(probeBodies(r.fake.store).every((body) => body.confirm_protected !== true)).toBe(true);
  });

  // perf inherits from `base`: perf sets no protection of its own, so only the protection `base` passes
  // on (effective_protected) says whether the check signs in on a protected environment.
  const BASE = 'b4a5e6f7-1c2d-4e3f-9a0b-1c2d3e4f5a6b';
  const underBase =
    (baseProtected: boolean) =>
    (fake: Fake): void => {
      seedEnvironment(fake.store, PROJECT, {
        id: BASE,
        name: 'base',
        protected: baseProtected,
        workload_caps: baseProtected ? { max_vu: 5 } : null,
      });
      fake.store
        .collection(SHOP_COLLECTIONS.environments)
        .update(ENV, { parent_environment_id: BASE });
    };
  const protectBase = (fake: Fake): void => {
    fake.store.collection(SHOP_COLLECTIONS.environments).update(BASE, { protected: true });
  };

  it('a child of a protected environment is a level-3 card, and only its yes sends confirm_protected true', async () => {
    const who = person();
    const r = await rig({ who, setup: underBase(true) });
    const card = await call(r);
    const lines = card.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Check dataset konta against perf');
    expect(lines[1]).toBe(
      '  PROTECTED environment "perf": the check signs in there with a real account of the dataset.',
    );
    expect(probes(r)).toEqual([]);
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(probeBodies(r.fake.store).map((body) => body.confirm_protected)).toEqual([true]);
  });

  it('after the backend asks for the confirmation, the next call is the protected card, not the same one again', async () => {
    const who = person();
    const r = await rig({
      who,
      setup: (fake) => {
        underBase(false)(fake);
        fake.faults.next('POST', PROBE, {
          status: 409,
          body: {
            detail: {
              code: 'protected_environment_requires_confirmation',
              message: 'confirm',
              environment_name: 'perf',
            },
          },
        });
      },
    });
    expect((await call(r)).text).toContain('(level 2)');
    // the parent turned protected after the card: the backend asks for the confirmation
    const refused = await call(r);
    expect(code(refused), refused.text).toBe('data_check_env_changed');
    protectBase(r.fake);
    const next = await call(r);
    expect(next.isError, next.text).toBe(false);
    expect(next.text).toContain('(level 3)');
    expect(next.text).toContain('PROTECTED environment "perf"');
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(probes(r)).toHaveLength(2);
    expect(probeBodies(r.fake.store).at(-1)?.confirm_protected).toBe(true);
  });

  it('confirm_protected, the environment of the request and a password are not arguments', async () => {
    const who = person();
    const r = await rig({ who });
    for (const extra of [
      { confirm_protected: true },
      { confirm_protected: false },
      { environment_id: ENV },
      { password: PASS1 },
      { token: 'x' },
      { confirm: true },
      { project_id: PROJECT },
    ]) {
      expect((await call(r, { ...ARGS, ...extra })).isError, JSON.stringify(extra)).toBe(true);
    }
    expect(who.asked).toEqual([]);
    expect(probes(r)).toEqual([]);
  });
});

// ---- the binding --------------------------------------------------------------------------------------

describe('data_check_dataset: which scenario and slot', () => {
  it('a dataset that fills one slot of one scenario needs neither argument', async () => {
    const { r, card, done } = await checked();
    expect(card.text).toContain('Signs in as: slot "accounts" of the scenario "zakupy"');
    expect(done.isError, done.text).toBe(false);
    expect(probeBodies(r.fake.store)[0]).toMatchObject({ scenario_id: ZAKUPY, slot: 'accounts' });
  });

  it('a dataset used by two scenarios is refused before any question, with the list, until one is named', async () => {
    const who = person();
    const r = await rig({ who, both: true });
    const result = await call(r);
    expect(code(result), result.text).toBe('data_check_binding_ambiguous');
    expect(result.text).toContain('zakupy');
    expect(result.text).toContain('konto');
    expect(result.text).toContain('accounts');
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    const named = await call(r, { ...ARGS, scenario_id: KONTO, slot: 'accounts' });
    expect(named.isError, named.text).toBe(false);
    const done = await call(r, { ...ARGS, scenario_id: KONTO, slot: 'accounts' });
    expect(done.isError, done.text).toBe(false);
    expect(probeBodies(r.fake.store)[0]).toMatchObject({ scenario_id: KONTO, slot: 'accounts' });
  });

  it('a slot or a scenario that is not a binding of the dataset is refused', async () => {
    const who = person();
    const r = await rig({ who });
    const wrongSlot = await call(r, { ...ARGS, slot: 'orders' });
    expect(code(wrongSlot), wrongSlot.text).toBe('data_check_binding_unknown');
    const wrongScenario = await call(r, { ...ARGS, scenario_id: KONTO });
    expect(code(wrongScenario), wrongScenario.text).toBe('data_check_binding_unknown');
    const notAScenario = await call(r, { ...ARGS, scenario_id: SHOP_IDS.project });
    expect(notAScenario.isError).toBe(true);
    expect(who.asked).toEqual([]);
    expect(probes(r)).toEqual([]);
  });

  it('a dataset no scenario uses is refused: there is nothing to sign in to', async () => {
    const r = await rig({ unbound: true });
    const result = await call(r);
    expect(code(result), result.text).toBe('data_check_binding_none');
    expect(probes(r)).toEqual([]);
  });

  it('a database dataset is refused locally: only a file dataset is signed in with here', async () => {
    const r = await rig({
      setup: (fake) => {
        fake.store.collection(SHOP_COLLECTIONS.feeders).update(DATASET, { feeder_type: 'jdbc' });
      },
    });
    const result = await call(r);
    expect(code(result), result.text).toBe('data_check_unsupported_source');
    expect(probes(r)).toEqual([]);
  });
});

// ---- the decision, the answer -----------------------------------------------------------------------

describe('data_check_dataset: the card, the decision and the answer', () => {
  it('carries its catalog entry, is on the gate of a tool that probes, and is not pre-allowed', () => {
    expectCatalogEntry(dataCheckDataset);
    expect(dataCheckDataset.implemented).toBe(true);
    expect(dataCheckDataset.onCard).toBe(true);
    expect(dataCheckDataset.catalog.install_allow).toBe(false);
    expect(dataCheckDataset.catalog.secret).toBe(true);
    expect(dataCheckDataset.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('the card says the dataset, the environment, the requests and the cost, and sends nothing', async () => {
    const r = await rig();
    const card = await call(r);
    const lines = card.text.split('\n');
    expect(lines).toContain('  Dataset: "konta", columns: email, password');
    expect(lines).toContain('  Environment: "perf" at https://api.perf.example.com');
    expect(lines).toContain('  Requests: one sign-in plus up to 3 lookups per id column');
    expect(lines).toContain('Cost: traffic: one sign-in and a few lookups');
    expect(probes(r)).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      status: 'queued',
      args: 'Check dataset konta against perf',
    });
  });

  it('the text of the result says the sign-in, the data has the fields of the contract', async () => {
    const r = await rig();
    const args = { ...ARGS, format: 'data' };
    await call(r, args);
    const data = await call(r, args);
    expect(dataOf<Data>(data)).toEqual({
      dataset_id: DATASET,
      name: 'konta',
      env: { id: ENV, name: 'perf', protected: false },
      scenario_id: ZAKUPY,
      slot: 'accounts',
      results: [
        {
          kind: 'auth',
          ok: true,
          status_code: 200,
          latency_ms: 140,
          detail: 'POST /auth/login → 200',
          sampled: 'user1@… (row 1)',
        },
      ],
      ok: true,
    });
    const { done: text } = await checked();
    expect(text.text.split('\n')).toEqual([
      'Dataset "konta" on perf: sign-in ok (200, 140 ms).',
      'Used: user1@… (row 1)',
    ]);
  });

  it('a failed sign-in and failed lookups are results, with their words', async () => {
    const r = await rig({
      plan: {
        result: {
          kind: 'entity_ref',
          ok: false,
          status_code: 404,
          latency_ms: 80,
          detail: 'id=113 → 200; id=114 → 404',
          sampled: 'id=113',
        },
      },
    });
    await call(r);
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(done.text.split('\n')[0]).toBe(
      'Dataset "konta" on perf: entity_ref failed (404, 80 ms): id=113 → 200; id=114 → 404.',
    );
    expect(loggedCalls(r).at(-1)?.result).toBe('sign-in: false; 0/1 entities found');
  });

  it('a probe that the project does not allow is the backend refusal, after the yes, with nothing kept', async () => {
    const r = await rig({
      plan: {
        refuse: { status: 403, body: { detail: 'Enable target probes in Project settings.' } },
      },
    });
    await call(r);
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(kept(r)).toEqual([]);
  });

  it('no, a closed dialog and a session with no person send nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await rig({ who: person(answer) });
      await call(r);
      expect(code(await call(r))).toBe('consent_missing');
      expect(probes(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    }
    const mute = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) expect(code(await call(mute))).toBe('consent_missing');
    expect(probes(mute)).toEqual([]);
  });

  it('the columns, the environment or the dataset changed after the card is a new card', async () => {
    for (const change of [
      (r: ToolRig) =>
        r.fake.store
          .collection(SHOP_COLLECTIONS.feeders)
          .update(DATASET, { columns: ['email', 'password', 'extra'] }),
      (r: ToolRig) =>
        r.fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(ENV, { base_url: 'https://other.example.test' }),
    ]) {
      const who = person();
      const r = await rig({ who });
      await call(r);
      change(r);
      const next = await call(r);
      expect(next.isError, next.text).toBe(false);
      expect(next.text).toContain('this is a new one');
      expect(who.asked).toEqual([]);
      expect(probes(r)).toEqual([]);
    }
  });

  it('answers in Polish', async () => {
    const { card, done } = await checked({ locale: 'pl' });
    expect(card.text.split('\n')[0]).toBe(
      'Potrzebna zgoda (poziom 2) · Sprawdzenie zbioru konta na perf',
    );
    expect(done.text.split('\n')[0]).toBe('Zbiór „konta” na perf: logowanie ok (200, 140 ms).');
  });
});
