// `flows_delete` (module flows) on the kit's consent card, level 3, `delete`: the first call reads the flows and what
// stays behind them and makes the card; the repeat with the same arguments asks the person in the dialog of the
// client; only their yes sends the deletion. The model has no argument that confirms (`confirm` is refused as unknown).
// A name of several flows makes no card but a list to pick from. The fake backend is compared, not only the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createLogger } from '../../../src/log.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { flowsDelete } from '../../../src/tools/flows/delete.js';
import { createProcessStore, type ProcessUpdateInput } from '../../../src/workspace/reducer.js';
import { CallSecretScope } from '../../../src/workspace/secrets.js';
import { registerDeletionRoutes } from '../../fake-backend/routes/deletion.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerSpecMigrationRoutes } from '../../fake-backend/routes/specMigration.js';
import type { Fake, FakeCall } from '../../fake-backend/server.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopExecution,
} from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { leakedPieces } from '../../helpers/canary.js';
import { settleClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const TOOL = 'flows_delete';
const PROJECT = SHOP_IDS.project;
const ZAKUPY = SHOP_IDS.flowZakupy;
const DUPLICATE = '0f3c9a51-7d2e-4b84-a6c1-9e5d2b7f3a08';
const SECRET = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZWxldGUifQ.c2VudGluZWwtZGVsZXRlLXNpZw';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const writes = (calls: readonly FakeCall[]): string[] =>
  calls.filter((call) => WRITES.has(call.method)).map((call) => `${call.method} ${call.path}`);
const flat = (text: string): string => text.replace(/\s+/gu, ' ');
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;

interface StateFile {
  process: Record<
    string,
    {
      ids: { flow_ids: string[] };
      problems: { code: string; flow_ids?: string[] }[];
      steps: Record<string, { checks: Record<string, { ok: boolean | null; by?: string }> }>;
    }
  >;
}
const stateOf = (r: ToolRig): StateFile =>
  JSON.parse(
    readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
  ) as StateFile;

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerFlowRoutes(fake);
  registerSpecMigrationRoutes(fake);
  registerDeletionRoutes(fake);
  seedShop(fake.store, { stage: 'executed' });
}

async function rig(options: { locale?: 'en' | 'pl'; who?: Person | null } = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [flowsDelete, processGetStatus],
    world,
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: BOUND,
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const call = (r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> =>
  settleClock(r, r.call(TOOL, args));
const flowExists = (r: ToolRig, id: string): boolean =>
  r.fake.store.collection(SHOP_COLLECTIONS.flows).get(id) !== undefined;

/** The card, then the yes. */
async function deleted(r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> {
  await call(r, args);
  return call(r, args);
}

async function seedProcess(r: ToolRig, update: ProcessUpdateInput): Promise<void> {
  const secrets = new CallSecretScope(createLogger({ level: 'error', sink: () => undefined }));
  const store = createProcessStore(r.workspace, { secrets, clock: { now: () => r.clock.now() } });
  await store.applyUpdate(PROJECT, update, { tool: 'process_get_status' });
}

/** A test of LoadCraft that runs on the scenario built from `flowId`. */
function addRunningTest(fake: Fake, flowId: string): void {
  const runs = fake.store.collection<ShopExecution>(SHOP_COLLECTIONS.executions);
  const [first] = runs.list();
  if (first === undefined) throw new Error('the world has no run');
  const scenario = fake.store
    .collection<{ id: string; source_flow_id: string }>(SHOP_COLLECTIONS.scenarios)
    .list((row) => row.source_flow_id === flowId)[0]?.id;
  runs.insert({
    ...first,
    ...(scenario === undefined ? {} : { scenario_id: scenario, composite_id: null }),
    id: '7e1d3c5a-2b4f-4a68-9c07-1d5e8f2a6b39',
    status: 'running' as 'completed',
    supervised: true,
    source: 'manual',
    created_at: '2026-11-26T09:00:00Z',
  });
}

function addDuplicateFlow(fake: Fake): void {
  const flows = fake.store.collection<{ id: string; current_version: number; updated_at: string }>(
    SHOP_COLLECTIONS.flows,
  );
  flows.insert({
    ...flows.require(ZAKUPY),
    id: DUPLICATE,
    current_version: 1,
    updated_at: '2026-11-25T08:30:00Z',
  });
}

describe('flows_delete: the card', () => {
  it('carries its catalog entry, is on the card and is not pre-allowed at install', () => {
    expectCatalogEntry(flowsDelete);
    expect(flowsDelete.implemented).toBe(true);
    expect(flowsDelete.onCard).toBe(true);
    expect(flowsDelete.catalog.install_allow).toBe(false);
  });

  it('is marked for Claude Code to ask the user before every call', async () => {
    const r = await rig();
    const listed = await r.session.listTools();
    expect(listed.find((tool) => tool.name === TOOL)?.meta).toMatchObject({
      'anthropic/requiresUserInteraction': true,
    });
  });

  it('the first call is a card with each flow (id, version, time) and what stays; nothing is sent, nobody asked', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { names: 'zakupy' });
    expect(result.isError, result.text).toBe(false);
    const text = flat(result.text);
    expect(result.text.split('\n')[0]).toBe('Consent needed (level 3) · Delete flow: zakupy');
    expect(text).toMatch(
      new RegExp(
        `"zakupy" \\(id ${ZAKUPY}, v\\d+, updated \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\\)`,
        'u',
      ),
    );
    expect(text).toContain('goes with them: every version of these flows');
    expect(text).toMatch(/stay, pointing at a deleted flow: scenarios \d+/u);
    expect(text).toContain('Asked on its own: it deletes for good.');
    expect(writes(r.fake.calls)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(flowExists(r, ZAKUPY)).toBe(true);
  });

  it('writes the card in Polish for a Polish user', async () => {
    const r = await rig({ locale: 'pl' });
    const result = await call(r, { names: 'zakupy' });
    expect(result.text).toContain('Usunięcie flowu: zakupy');
  });
});

describe('flows_delete: only the person deletes', () => {
  it("the person's yes deletes the flows once: one batch request, the question shows what goes and stays", async () => {
    const who = person();
    const r = await rig({ who });
    const done = await deleted(r, { flow_ids: ZAKUPY });
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(who.asked[0]).toMatch(
      new RegExp(
        `"zakupy" \\(id ${ZAKUPY}, v\\d+, updated \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\\)`,
        'u',
      ),
    );
    expect(who.asked[0]).toMatch(/stay, pointing at a deleted flow: scenarios \d+/u);
    expect(writes(r.fake.calls)).toEqual([`POST /api/v1/projects/${PROJECT}/flows/batch-delete`]);
    expect(flowExists(r, ZAKUPY)).toBe(false);
    expect(flat(done.text)).toContain('1 flow of project "shop" deleted for good');
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Delete flow: zakupy',
      result: '1 flow deleted',
      consent: { via: 'client_dialog' },
    });
    expect(loggedCalls(r).at(-1)?.undo).toBeUndefined();
  });

  it('format=data of the result is the same shape as before', async () => {
    const r = await rig();
    const done = await deleted(r, { flow_ids: ZAKUPY, format: 'data' });
    expect(done.outcome?.data).toMatchObject({
      kind: 'flow',
      count: 1,
      names: 'zakupy',
      deleted: [{ id: ZAKUPY, name: 'zakupy' }],
      failed: [],
      project: { id: PROJECT, name: 'shop' },
    });
  });

  it.each([
    ['a confirm with the token of nothing', { confirm: '0123456789abcdef' }],
    ['a confirm yes', { confirm: 'yes' }],
    ['an approval', { approved: true }],
    ['the old project argument', { project: 'shop' }],
  ])('%s is refused as an unknown argument and deletes nothing', async (_why, extra) => {
    const r = await rig();
    await call(r, { flow_ids: ZAKUPY });
    const refused = await call(r, { flow_ids: ZAKUPY, ...extra });
    expect(refused.isError).toBe(true);
    expect(writes(r.fake.calls)).toEqual([]);
    expect(flowExists(r, ZAKUPY)).toBe(true);
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'a %s dialog deletes nothing',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      await call(r, { flow_ids: ZAKUPY });
      const refused = await call(r, { flow_ids: ZAKUPY });
      expect(code(refused)).toBe('consent_missing');
      expect(writes(r.fake.calls)).toEqual([]);
      expect(flowExists(r, ZAKUPY)).toBe(true);
    },
  );

  it('without an answer of the user nothing is written: the card or the question, never a write', async () => {
    const r = await rig({ who: null });
    const refused = await call(r, { flow_ids: ZAKUPY });
    expect(code(refused)).toBeUndefined();
    expect(writes(r.fake.calls)).toEqual([]);
  });

  it('every call asks again: a yes never stands for a later call', async () => {
    const who = person();
    const r = await rig({ who });
    await deleted(r, { flow_ids: ZAKUPY });
    const again = await call(r, { flow_ids: ZAKUPY });
    // the flow is gone: the same call is a not-found, and the person was asked once
    expect(again.isError).toBe(true);
    expect(who.asked).toHaveLength(1);
  });
});

describe('flows_delete: a changed fact is a new card', () => {
  it('another set of flows is a new card, nobody is asked, nothing is sent', async () => {
    const who = person();
    const r = await rig({ who });
    addDuplicateFlow(r.fake);
    await call(r, { flow_ids: DUPLICATE });
    const other = await call(r, { flow_ids: ZAKUPY });
    expect(other.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(writes(r.fake.calls)).toEqual([]);
  });

  it('a flow renamed after the card is a new card', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r, { flow_ids: ZAKUPY });
    r.fake.store.collection(SHOP_COLLECTIONS.flows).update(ZAKUPY, { name: 'zakupy v2' });
    const next = await call(r, { flow_ids: ZAKUPY });
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(flowExists(r, ZAKUPY)).toBe(true);
  });

  it('a scenario added on the flow after the card is a new card (the numbers of what stays changed)', async () => {
    const r = await rig();
    const first = await call(r, { flow_ids: ZAKUPY });
    const before = /scenarios (\d+)/u.exec(flat(first.text))?.[1];
    const scenarios = r.fake.store.collection<{ id: string; source_flow_id: string }>(
      SHOP_COLLECTIONS.scenarios,
    );
    const [one] = scenarios.list((row) => row.source_flow_id === ZAKUPY);
    if (one === undefined) throw new Error('no scenario on the flow');
    scenarios.insert({ ...one, id: '5c1d9e07-3a2b-4c68-8f41-2b7e6d0a9c13' });
    const next = await call(r, { flow_ids: ZAKUPY });
    expect(next.text).toContain('this is a new one');
    expect(/scenarios (\d+)/u.exec(flat(next.text))?.[1]).not.toBe(before);
    expect(writes(r.fake.calls)).toEqual([]);
  });

  it('a test that starts after the card stops the deletion before the person is asked', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r, { flow_ids: ZAKUPY });
    addRunningTest(r.fake, ZAKUPY);
    const refused = await call(r, { flow_ids: ZAKUPY });
    expect(code(refused)).toBe('delete_busy');
    expect(who.asked).toEqual([]);
    expect(writes(r.fake.calls)).toEqual([]);
  });
});

describe('flows_delete: the arguments', () => {
  it.each([
    ['both flow_ids and names', { flow_ids: ZAKUPY, names: 'zakupy' }, 'give flow_ids or names'],
    ['neither', {}, 'name the flows'],
    ['an id that is not a uuid', { flow_ids: 'zakupy' }, 'are ids (uuids)'],
  ])('%s is refused before anything is read', async (_why, args, text) => {
    const r = await rig();
    const refused = await call(r, args);
    expect(code(refused)).toBe('invalid_arguments');
    expect(refused.text).toContain(text);
    expect(r.fake.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('more than 100 flows in one call are refused, and more than 20 on one card', async () => {
    const r = await rig();
    const ids = Array.from(
      { length: 101 },
      (_, i) => `1a2b3c4d-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    const many = await call(r, { flow_ids: ids.join(',') });
    expect(code(many)).toBe('invalid_arguments');
    expect(many.text).toContain('at most 100');
    const names = Array.from({ length: 21 }, (_, i) => `n${String(i)}`).join(',');
    const flows = r.fake.store.collection<{ id: string; name: string }>(SHOP_COLLECTIONS.flows);
    const original = flows.require(ZAKUPY);
    for (let i = 0; i < 21; i += 1) {
      flows.insert({
        ...original,
        id: `2a2b3c4d-0000-4000-8000-${String(i).padStart(12, '0')}`,
        name: `n${String(i)}`,
      });
    }
    const card = await call(r, { names });
    expect(code(card)).toBe('invalid');
    expect(card.text).toContain('at most 20');
  });

  it('a kind other than flow is refused by the schema', async () => {
    const r = await rig();
    const refused = await call(r, { kind: 'project', flow_ids: ZAKUPY });
    expect(refused.isError).toBe(true);
    expect(writes(r.fake.calls)).toEqual([]);
  });

  it('masks a credential in the names it lists, on the card, in the question and in a refusal', async () => {
    const who = person();
    const r = await rig({ who });
    r.fake.store.collection(SHOP_COLLECTIONS.projects).update(PROJECT, { name: `shop ${SECRET}` });
    r.fake.store.collection(SHOP_COLLECTIONS.flows).update(ZAKUPY, { name: `zakupy ${SECRET}` });
    const refused = await call(r, { names: 'nie-ma' });
    expect(code(refused)).toBe('not_found');
    expect(leakedPieces(refused.text, [SECRET])).toEqual([]);
    const card = await call(r, { flow_ids: ZAKUPY });
    expect(leakedPieces(card.text, [SECRET])).toEqual([]);
    await call(r, { flow_ids: ZAKUPY });
    for (const asked of who.asked) expect(leakedPieces(asked, [SECRET])).toEqual([]);
    r.assertClean();
  });

  it('a name cannot pose as facts in the question: its quotation marks become apostrophes', async () => {
    const who = person();
    const r = await rig({ who });
    r.fake.store
      .collection(SHOP_COLLECTIONS.flows)
      .update(ZAKUPY, { name: 'zakupy" (id 0, v1, updated 2026-01-01 00:00) "' });
    await deleted(r, { flow_ids: ZAKUPY });
    expect(who.asked[0]).not.toContain('zakupy" (id 0');
    expect(who.asked[0]).toContain("zakupy' (id 0");
  });
});

describe('flows_delete: a name several flows share', () => {
  it('gets no card but both flows with their ids, versions and times; the card by ids lists each', async () => {
    const r = await rig();
    addDuplicateFlow(r.fake);
    const choice = await call(r, { names: 'zakupy', format: 'data' });
    expect(choice.isError, choice.text).toBe(false);
    const data = choice.outcome?.data as {
      choice: true;
      ambiguous: { matches: { id: string }[] }[];
    };
    expect(data.choice).toBe(true);
    expect(data.ambiguous[0]?.matches.map((item) => item.id).sort()).toEqual(
      [ZAKUPY, DUPLICATE].sort(),
    );
    const text = await call(r, { names: 'zakupy' });
    expect(flat(text.text)).toContain(`(id ${DUPLICATE}, v1, updated 2026-11-25 08:30)`);
    expect(flat(text.text)).toContain('no card');
    expect(writes(r.fake.calls)).toEqual([]);
    const picked = await call(r, { flow_ids: DUPLICATE });
    expect(flat(picked.text)).toContain(`"zakupy" (id ${DUPLICATE}, v1, updated 2026-11-25 08:30)`);
  });

  it('a project with more flows than one list shows takes no names: a duplicate could hide', async () => {
    const r = await rig();
    const flows = r.fake.store.collection<{ id: string; name: string; updated_at: string }>(
      SHOP_COLLECTIONS.flows,
    );
    const original = flows.require(ZAKUPY);
    for (let i = 0; i < 100; i += 1) {
      flows.insert({
        ...original,
        id: `1a2b3c4d-0000-4000-8000-${String(i).padStart(12, '0')}`,
        name: `other ${String(i)}`,
      });
    }
    const refused = await call(r, { names: 'zakupy' });
    expect(refused.text).toMatch(/^\[invalid\] .*name the flows by flow_ids/su);
  });
});

describe('flows_delete: the process', () => {
  it('takes the flows out of the process and recounts the old-docs warning', async () => {
    const r = await rig();
    await seedProcess(r, {
      add: { flow_ids: [ZAKUPY, SHOP_WORLD_IDS.flowPrzegladanie] },
      checks: { scenario: { generated: { ok: true } } },
      problems: {
        open: [
          {
            module: 'flows',
            tool: 'process_get_status',
            code: 'flows_on_old_docs',
            severity: 'warning',
            message: 'two flows are pinned to an older docs version',
            flow_ids: [ZAKUPY, SHOP_WORLD_IDS.flowPrzegladanie],
          },
        ],
      },
    });
    const done = await deleted(r, { names: 'zakupy' });
    expect(done.isError, done.text).toBe(false);
    const process = stateOf(r).process[PROJECT];
    expect(process?.ids.flow_ids).toEqual([SHOP_WORLD_IDS.flowPrzegladanie]);
    expect(process?.problems.find((p) => p.code === 'flows_on_old_docs')?.flow_ids).toEqual([
      SHOP_WORLD_IDS.flowPrzegladanie,
    ]);
    expect(process?.steps['scenario']?.checks['generated']).toMatchObject({
      ok: null,
      by: 'invalidated:flows_delete',
    });
  });

  it('names the operation of this workspace that still runs on the project, and sends nothing', async () => {
    const r = await rig();
    await seedProcess(r, {
      operations: [
        {
          handle: `scenario_generation:${SHOP_IDS.setupAnalysis}`,
          kind: 'scenario_generation',
          module: 'scenario',
          tool: 'scenario_generate',
          label: 'checkout',
          status: 'running',
          started_at: '2026-11-26T09:00:00.000Z',
          updated_at: '2026-11-26T09:00:00.000Z',
        },
      ],
    });
    const refused = await call(r, { flow_ids: ZAKUPY });
    expect(code(refused)).toBe('delete_busy');
    expect(refused.text).toContain('scenario_generation "checkout"');
    expect(writes(r.fake.calls)).toEqual([]);
  });

  it('a list of runs that cannot be read shows on the card and refuses the deletion', async () => {
    const who = person();
    const r = await rig({ who });
    const fail = (): void =>
      r.fake.faults.next(
        'GET',
        '/api/v1/projects/{project_id}/gatling/executions',
        { status: 500, body: 'down' },
        { outsideContract: true },
      );
    fail();
    const card = await call(r, { flow_ids: ZAKUPY });
    expect(flat(card.text)).toContain('could not be checked: the deletion is refused');
    // the repeat reads the runs again in its card and before the deletion: both fail
    for (let again = 0; again < 4; again += 1) fail();
    const refused = await call(r, { flow_ids: ZAKUPY });
    expect(code(refused)).toBe('delete_unchecked');
    // the card shows that the runs could not be read; the check before the deletion refuses after the yes,
    // and nothing is sent (the person was asked, as for any card that then cannot go on)
    expect(writes(r.fake.calls)).toEqual([]);
    expect(flowExists(r, ZAKUPY)).toBe(true);
    expect(existsSync(join(r.workspace, 'loadcraft', 'project.json'))).toBe(true);
  });
});
