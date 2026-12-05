// `scenario_regenerate` (module scenario) on the card of a tool that sends load to the target (level 3,
// reason traffic), no lowering: the card reads the scenario, its source flow and the environment of the
// self-check; the yes starts the regeneration (a run of the kind `scenario_generation`) and then follows
// the self-check of the new version (the self-check kind). The fake backend is compared, not only
// the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { processCancel } from '../../../src/tools/process/cancel.js';
import { processWait } from '../../../src/tools/process/wait.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { scenarioRegenerate } from '../../../src/tools/scenario/regenerate.js';
import { FLOW_COLLECTIONS, registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerSelfCheckRoutes } from '../../fake-backend/routes/selfCheck.js';
import {
  registerScenarioRegenerateRoutes,
  type RegenerationFake,
  type RegenerationScript,
} from '../../fake-backend/routes/scenarioRegenerate.js';
import type { Fake } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, seedShop, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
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

const TOOL = 'scenario_regenerate';
const PROJECT = SHOP_IDS.project;
const SCENARIO = SHOP_WORLD_IDS.scenarios.przegladanie;
const FLOW = SHOP_WORLD_IDS.flowPrzegladanie;
const NOW = Date.parse('2026-11-28T10:00:00Z');
const REGENERATE = '/api/v1/projects/{project_id}/gatling/scenarios/{scenario_id}/regenerate-async';

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly script?: RegenerationScript;
  readonly setup?: (fake: Fake) => void;
}

interface Rig extends ToolRig {
  readonly regen: RegenerationFake;
}

async function rig(options: Options = {}): Promise<Rig> {
  const who = options.who === undefined ? person() : options.who;
  let regen: RegenerationFake | undefined;
  const r = await toolRig({
    tools: [scenarioRegenerate, processWait, processCancel],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      seedShop(fake.store, { stage: 'scenario' });
      regen = registerScenarioRegenerateRoutes(fake);
      if (options.script !== undefined) regen.script(SCENARIO, options.script);
      options.setup?.(fake);
    },
    clock: createTestClock(NOW),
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
  if (regen === undefined) throw new Error('no world');
  return Object.assign(r, { regen });
}

const call = (r: ToolRig, args: Record<string, unknown> = {}) =>
  settleClock(r, r.call(TOOL, { scenario_id: SCENARIO, ...args }), { limitMs: 400_000 });
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const starts = (r: Rig) =>
  r.fake.calls.filter(
    (c) => c.method === 'POST' && /regenerate-async$|\/self-check$/u.test(c.path),
  );
const regenerations = (r: Rig) => starts(r).filter((c) => c.path.endsWith('regenerate-async'));
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};
const scenarioRow = (r: ToolRig) =>
  r.fake.store
    .collection<{ id: string; name: string; current_version: number }>(SHOP_COLLECTIONS.scenarios)
    .require(SCENARIO);
const operationRows = (r: ToolRig): { handle: string; status: string }[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    process: Record<string, { operations: { handle: string; status: string }[] }>;
  };
  return state.process[PROJECT]?.operations ?? [];
};

interface Data {
  readonly scenario_id: string;
  readonly name: string;
  readonly version_before: number;
  readonly version: number;
  readonly change_reason: string | null;
  readonly self_check: {
    readonly status: string;
    readonly passed: boolean;
    readonly requests_ok: number;
    readonly requests: number;
  } | null;
  readonly env: { readonly name: string; readonly protected: boolean };
}

describe('scenario_regenerate: the card', () => {
  it('carries its catalog entry, is on the card of a tool for the target, and is not pre-allowed', () => {
    expectCatalogEntry(scenarioRegenerate);
    expect(scenarioRegenerate.implemented).toBe(true);
    expect(scenarioRegenerate.onCard).toBe(true);
    expect(scenarioRegenerate.catalog.install_allow).toBe(false);
    expect(scenarioRegenerate.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('the card names the scenario, its flow, the reason and where the self-check goes; nothing is sent', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { change_reason: 'the login step changed' });
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe(
      'Consent needed (level 3) · Regenerate scenario przeglądanie and self-check it',
    );
    expect(lines).toContain('  Scenario: "przeglądanie" v1, from the flow "przeglądanie" (v1)');
    expect(lines).toContain(
      '  A run of the model writes it again from the flow as v2; the version it has now stays in its history.',
    );
    expect(lines).toContain('  Reason: the login step changed');
    expect(
      lines.some((line) =>
        line.startsWith('  Self-check afterwards: 1 user, 1 pass on "perf" at '),
      ),
    ).toBe(true);
    expect(lines).toContain('Cost: about one LLM generation; self-check: 1 user, 1 pass');
    expect(starts(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'queued',
      args: 'Regenerate scenario przeglądanie and self-check it',
    });
  });

  it('a protected environment is the first line of the card', async () => {
    const r = await rig({
      setup: (fake) => {
        fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(SHOP_WORLD_IDS.environments.perf, { protected: true });
      },
    });
    const lines = (await call(r)).text.split('\n');
    expect(lines[1]).toBe(
      '  PROTECTED environment "perf": the self-check sends real requests to it.',
    );
  });

  it('the scenario may be named; without it the only scenario of the state, else missing_argument', async () => {
    const r = await rig();
    expect((await r.call(TOOL, { scenario_id: 'przeglądanie' })).isError).toBe(false);
    expect(code(await r.call(TOOL, {}))).toBe('missing_argument');
  });
});

describe('scenario_regenerate: the decision and the follow', () => {
  it('the yes regenerates and follows the self-check: the new version, the data, the entry, the writes', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { change_reason: 'the login step changed', format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(regenerations(r)).toHaveLength(1);
    expect(regenerations(r)[0]?.path).toBe(
      `/api/v1/projects/${PROJECT}/gatling/scenarios/${SCENARIO}/regenerate-async`,
    );
    expect(regenerations(r)[0]?.body).toEqual({ change_reason: 'the login step changed' });
    expect(scenarioRow(r).current_version).toBe(2);
    expect(dataOf<Data>(done)).toMatchObject({
      scenario_id: SCENARIO,
      name: 'przeglądanie',
      version_before: 1,
      version: 2,
      change_reason: 'the login step changed',
      self_check: { status: 'passed', passed: true },
      env: { name: 'perf', protected: false },
    });
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Regenerate scenario przeglądanie and self-check it',
      consent: { via: 'client_dialog' },
      undo: { tool: 'scenario_restore_version', args: { scenario_id: SCENARIO, version: 1 } },
    });
    expect(loggedCalls(r).at(-1)?.result).toMatch(
      /^przeglądanie v2; self-check passed \(\d+\/\d+ requests\)$/u,
    );
    expect(kept(r)).toEqual([]);
  });

  it('the text of the end: the versions, the self-check with its requests, the undo', async () => {
    const r = await rig();
    await call(r);
    const done = await call(r);
    const lines = done.text.split('\n');
    expect(lines[0]).toBe('Scenario "przeglądanie" regenerated: v1 → v2.');
    expect(lines[1]).toMatch(/^Self-check: passed \(\d+\/\d+ requests\)\.$/u);
    expect(lines).toContain('To undo: scenario_restore_version with version 1.');
    expect(regenerations(r)[0]?.body).toEqual({});
  });

  it('LoadCraft starts the check of the new version itself: no second one is asked for', async () => {
    const r = await rig();
    await call(r);
    await call(r);
    expect(starts(r).filter((c) => c.path.endsWith('/self-check'))).toEqual([]);
  });

  it('a check LoadCraft does not start by itself is asked for once', async () => {
    const r = await rig({ script: { noAutoCheck: true } });
    await call(r);
    const done = await call(r);
    expect(done.isError, done.text).toBe(false);
    expect(starts(r).filter((c) => c.path.endsWith('/self-check'))).toHaveLength(1);
  });

  it.each([
    ['en', 'warning · przeglądanie: '],
    ['pl', 'ostrzeżenie · przeglądanie: '],
  ] as const)(
    'what the start of the check says its run does not send is one line each (%s)',
    async (locale, lead) => {
      const warning =
        "The header x-tenant of environment 'perf' is sent only to https://auth.example.com, so this run does not send it to api.perf.example.com; a request that needs it may answer 401.";
      const r = await rig({
        locale,
        script: { noAutoCheck: true },
        setup: (fake) => {
          registerSelfCheckRoutes(fake).warn(SCENARIO, [warning]);
        },
      });
      await call(r);
      const done = await call(r);
      expect(done.isError, done.text).toBe(false);
      expect(done.text.split('\n').filter((line) => line.startsWith(lead))).toEqual([
        `${lead}${warning}`,
      ]);
    },
  );

  it('a failed self-check is a result, with the request and the words, masked', async () => {
    const r = await rig({
      script: {
        verdict: 'failed',
        failure: { request: 'GET /products', message: `password: ${BACKEND_CANARY}` },
      },
    });
    const args = { format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(dataOf<Data>(done)?.self_check).toMatchObject({ passed: false });
    expect(JSON.stringify(done.outcome)).not.toContain(
      BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH),
    );
    expect(done.text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
  });

  it('a regeneration that outlasts the wait returns its handle; the next wait goes on to the self-check', async () => {
    const r = await rig({ script: { endAfterMs: 150_000 } });
    await call(r);
    const first = await call(r);
    expect(first.isError, first.text).toBe(false);
    const pending = first.outcome as { status: string; operation: string };
    expect(pending.status).toBe('running');
    expect(pending.operation).toMatch(/^scenario_generation:/u);
    const waited = await settleClock(r, r.call('process_wait', { operation: pending.operation }), {
      limitMs: 400_000,
    });
    expect(waited.isError, waited.text).toBe(false);
    expect(regenerations(r)).toHaveLength(1);
    r.regen.runs();
    expect(scenarioRow(r).current_version).toBe(2);
  });

  it('a self-check that outlasts the wait returns the handle of the check, and the call knows the new version', async () => {
    const r = await rig({ script: { checkMs: 250_000 } });
    await call(r);
    const first = await call(r);
    expect(first.isError, first.text).toBe(false);
    const pending = first.outcome as { status: string; operation: string };
    expect(pending.status).toBe('running');
    expect(pending.operation).toMatch(/^self_check:/u);
    expect(first.text.split('\n')[0]).toBe('Scenario "przeglądanie" regenerated: v1 → v2.');
    expect(loggedCalls(r).at(-1)).toMatchObject({ undo: { tool: 'scenario_restore_version' } });
  });

  it('a failed regeneration is an error naming the reason, the scenario stays as it was', async () => {
    const r = await rig({
      script: { outcome: { error: 'the flow cannot be compiled', status_code: 422 } },
    });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('scenario_regenerate_failed');
    expect(scenarioRow(r).current_version).toBe(1);
  });

  it('a failed regeneration whose cause is the build environment shows the explanation of the backend', async () => {
    const r = await rig({
      script: {
        outcome: {
          error:
            'Build environment failure (failed on 3 of 3 attempts). Retry once Docker can run the build container; nothing that was generated needs to change.\ndocker: mounts denied: /srv/private/path',
        },
      },
    });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('scenario_regenerate_failed');
    expect(result.text).toContain('Retry once Docker can run the build container');
    expect(result.text).not.toContain('/srv/private/path');
  });

  it('process_cancel stops the regeneration on its own endpoint', async () => {
    const r = await rig({ script: { endAfterMs: 300_000 } });
    await call(r);
    const first = await call(r);
    const pending = first.outcome as { status: string; operation: string };
    expect(pending.status).toBe('running');
    const stopped = await settleClock(
      r,
      r.call('process_cancel', { operation: pending.operation }),
      {
        limitMs: 60_000,
      },
    );
    expect(stopped.isError, stopped.text).toBe(false);
    expect(
      r.fake.calls.filter(
        (c) => c.method === 'POST' && /regenerate-async\/[^/]+\/cancel$/u.test(c.path),
      ),
    ).toHaveLength(1);
    expect(r.regen.runs()[0]?.cancelled).toBe(true);
    expect(scenarioRow(r).current_version).toBe(1);
  });

  it('process_cancel of the self-check says what the backend allows: nothing to stop', async () => {
    const r = await rig({ script: { checkMs: 250_000 } });
    await call(r);
    const first = await call(r);
    const pending = first.outcome as { status: string; operation: string };
    const result = await settleClock(
      r,
      r.call('process_cancel', { operation: pending.operation }),
      {
        limitMs: 60_000,
      },
    );
    expect(r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/cancel'))).toEqual(
      [],
    );
    expect(result.text.length).toBeGreaterThan(0);
  });

  it('the operations of a finished call are recorded as ended, none left running', async () => {
    const r = await rig();
    await call(r);
    await call(r);
    const rows = operationRows(r).filter((row) =>
      /^(scenario_generation|self_check):/u.test(row.handle),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => row.status === 'running')).toEqual([]);
  });
});

describe('scenario_regenerate: refusals before any question', () => {
  const none = (r: Rig, who: Person): void => {
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(starts(r)).toEqual([]);
  };

  it('a scenario whose source flow is gone is refused', async () => {
    const who = person();
    const r = await rig({
      who,
      setup: (fake) => {
        fake.store.collection(FLOW_COLLECTIONS.flows).delete(FLOW);
      },
    });
    const result = await call(r);
    expect(code(result), result.text).toBe('scenario_regenerate_no_flow');
    none(r, who);
  });

  it('an unknown scenario is not_found; an argument outside the catalog is refused', async () => {
    const who = person();
    const r = await rig({ who });
    expect((await r.call(TOOL, { scenario_id: 'nope' })).isError).toBe(true);
    for (const extra of [
      { confirm: true },
      { project_id: PROJECT },
      { class_mix: { happy_path: 100 } },
    ]) {
      expect((await call(r, extra)).isError, JSON.stringify(extra)).toBe(true);
    }
    expect((await call(r, { change_reason: '' })).isError).toBe(true);
    expect((await call(r, { change_reason: 'x'.repeat(501) })).isError).toBe(true);
    none(r, who);
  });

  it('no, a closed dialog and a session with no person start nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await rig({ who: person(answer) });
      await call(r);
      expect(code(await call(r))).toBe('consent_missing');
      expect(starts(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    }
    const mute = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) expect(code(await call(mute))).toBe('consent_missing');
    expect(starts(mute)).toEqual([]);
  });
});

describe('scenario_regenerate: the world changing', () => {
  it.each([
    [
      'the version of the scenario',
      (r: Rig) => {
        r.fake.store
          .collection(SHOP_COLLECTIONS.scenarios)
          .update(SCENARIO, { current_version: 5 });
      },
    ],
    [
      'the source flow',
      (r: Rig) => {
        r.fake.store.collection(FLOW_COLLECTIONS.flows).update(FLOW, { current_version: 9 });
      },
    ],
    [
      'the default environment',
      (r: Rig) => {
        r.fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(SHOP_WORLD_IDS.environments.perf, { base_url: 'https://other.example.test' });
      },
    ],
  ] as const)(
    '%s changed after the card is a new card: nobody is asked, nothing starts',
    async (_what, change) => {
      const who = person();
      const r = await rig({ who });
      await call(r);
      change(r);
      const next = await call(r);
      expect(next.isError, next.text).toBe(false);
      expect(next.text).toContain('this is a new one');
      expect(who.asked).toEqual([]);
      expect(starts(r)).toEqual([]);
    },
  );

  it('a change after the last read of the card is refused when the yes comes: nothing starts', async () => {
    const r = await rig();
    await call(r);
    let release: () => void = () => undefined;
    const held = withStartLock(
      PROJECT,
      `scenario:${SCENARIO}`,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    try {
      const pending = call(r);
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.endsWith(`/scenarios/${SCENARIO}`))
          .length;
      let last = -1;
      let steady = 0;
      for (let n = 0; n < 500 && steady < 10; n += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        steady = reads() >= 2 && reads() === last ? steady + 1 : 0;
        last = reads();
      }
      expect(steady).toBeGreaterThanOrEqual(10);
      r.fake.store.collection(SHOP_COLLECTIONS.scenarios).update(SCENARIO, { current_version: 7 });
      release();
      await held;
      const result = await pending;
      expect(code(result), result.text).toBe('scenario_regenerate_changed');
    } finally {
      release();
    }
    expect(starts(r)).toEqual([]);
  });
});

describe('scenario_regenerate: texts and secrets', () => {
  it('answers in Polish', async () => {
    const r = await rig({ locale: 'pl' });
    const card = await call(r);
    expect(card.text.split('\n')[0]).toBe(
      'Potrzebna zgoda (poziom 3) · Ponowne wygenerowanie scenariusza przeglądanie z kontrolą własną',
    );
    const done = await call(r);
    expect(done.text.split('\n')[0]).toBe(
      'Scenariusz „przeglądanie” wygenerowany ponownie: v1 → v2.',
    );
  });

  it('secrets in the names, the reason and the address never come out', async () => {
    const r = await rig({
      setup: (fake) => {
        fake.store
          .collection(SHOP_COLLECTIONS.scenarios)
          .update(SCENARIO, { name: `login password: ${BACKEND_CANARY}` });
        fake.store.collection(FLOW_COLLECTIONS.flows).update(FLOW, {
          name: `flow Authorization: Bearer ${SHAPE_CANARY}`,
        });
        fake.store
          .collection(SHOP_COLLECTIONS.environments)
          .update(SHOP_WORLD_IDS.environments.perf, {
            base_url: `https://user:${BACKEND_CANARY}@shop.example.test/api?api_key=${SHAPE_CANARY}`,
          });
      },
    });
    const args = { change_reason: `retry with password=${BACKEND_CANARY}` };
    const card = await call(r, args);
    const done = await call(r, { ...args, format: 'data' });
    for (const text of [card.text, done.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    }
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('a 500 of the start quoting the token does not leak it', async () => {
    const r = await rig();
    await call(r);
    r.fake.faults.next('POST', REGENERATE, {
      status: 500,
      body: { detail: `boom, key ${CANARY}` },
    });
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(kept(r)).toEqual([]);
  });
});
