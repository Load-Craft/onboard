// `flows_migrate_docs` against the fake backend: the project gets a newer docs version without the
// operation `GET /orders`, the flows of the world stay pinned to the version they were built on. The
// tool shows a preview that saves nothing, asks for consent with a card, migrates only after the yes
// of the person in the dialog of the client (the model has no token to repeat), sends an explicit list
// of flows with the versions and the target the user saw, gives a new card to a call that is not the
// call of the card, shows the
// refusals of the backend per flow and its 409 answers as errors with a next step, and refuses on a
// server without the capability.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { answering, person } from '../../helpers/consentPerson.js';
import { flowsMigrateDocs } from '../../../src/tools/flows/migrateDocs.js';
import type { MigrateDocsData } from '../../../src/render/views/migrateDocs.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import { saveSpecification } from '../../fake-backend/routes/setup.js';
import { failListAfterMigration, seedValueDiff } from '../../fake-backend/routes/specMigration.js';
import type { Fake } from '../../fake-backend/server.js';
import {
  seedShop,
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  type ShopEndpoint,
} from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};
const CAPABLE = { capabilities: ['meta', 'flows_spec_migration'] };
const PREVIEW = `/api/v1/projects/${SHOP_IDS.project}/flows/spec-migration/preview`;
const MIGRATE = `/api/v1/projects/${SHOP_IDS.project}/flows/spec-migration`;
const ZAKUPY = SHOP_IDS.flowZakupy;
const KONTO = SHOP_WORLD_IDS.flowKonto;
const PRZEGLADANIE = SHOP_WORLD_IDS.flowPrzegladanie;

interface FlowRecord {
  readonly id: string;
  readonly name: string;
  readonly current_version: number;
  readonly openapi_spec_id?: string | null;
  readonly blocks: readonly { id: string; config?: Record<string, unknown> }[];
}

/** A newer version of the documentation: the operations of the world without `GET /orders`. */
function newerDocs(fake: Fake): string {
  const paths: Record<string, Record<string, { operationId: string }>> = {};
  const endpoints = fake.store
    .collection<ShopEndpoint>(SHOP_COLLECTIONS.endpoints)
    .list((endpoint) => endpoint.spec_id === SHOP_WORLD_IDS.spec);
  for (const endpoint of endpoints) {
    if (endpoint.method === 'GET' && endpoint.path === '/orders') continue;
    const item = (paths[endpoint.path] ??= {});
    item[endpoint.method.toLowerCase()] = { operationId: endpoint.operation_id ?? endpoint.id };
  }
  return saveSpecification(fake.store, SHOP_IDS.project, {
    openapi: '3.0.3',
    info: { title: 'Shop API', version: '2.16.0' },
    paths,
  });
}

function world(options: { newer: boolean }) {
  return (fake: Fake): void => {
    registerAllRoutes(fake);
    seedShop(fake.store, { stage: 'scenario' });
    if (!options.newer) return;
    NEWER = newerDocs(fake);
    seedValueDiff(fake.store, {
      flow_id: ZAKUPY,
      block_id: 'zakupy-7',
      location: 'body',
      field: 'paymentMethod',
      kind: 'example_changed',
      action: 'set',
      adoptable: true,
      current_value: 'card',
      source_value: 'card',
      target_value: 'blik',
    });
  };
}

async function rig(
  options: { locale?: 'en' | 'pl'; capable?: boolean; newer?: boolean } = {},
): Promise<ToolRig> {
  return toolRig({
    tools: [flowsMigrateDocs],
    world: world({ newer: options.newer ?? true }),
    clock: createTestClock(Date.parse('2026-11-26T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    elicit: answering(person()),
    files: BOUND,
    ...(options.capable === false ? {} : { fake: { meta: CAPABLE } }),
  });
}

async function done(
  r: ToolRig,
  args: Record<string, unknown>,
): Promise<{ text: string; data: MigrateDocsData }> {
  const result = await r.call('flows_migrate_docs', args);
  if (result.isError) throw new Error(`flows_migrate_docs failed: ${result.text}`);
  const outcome = result.outcome as { status: string; data: MigrateDocsData };
  expect(outcome.status).toBe('done');
  return { text: result.text, data: outcome.data };
}

const posts = (r: ToolRig, path: string) =>
  r.fake.calls.filter((call) => call.method === 'POST' && call.path === path);

const flowOf = (r: ToolRig, id: string): FlowRecord =>
  r.fake.store.collection<FlowRecord>(SHOP_COLLECTIONS.flows).require(id);

/** Id of the docs version the world's migration moves to (the newer one of `world`). */
let NEWER = '';
const valueId = (version: number): string =>
  `${ZAKUPY}:${String(version)}:${NEWER}:zakupy-7:body:paymentMethod`;

interface StateProblem {
  readonly code: string;
  readonly flow_ids?: readonly string[];
}

function problemsOf(r: ToolRig): StateProblem[] {
  const state = JSON.parse(
    readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
  ) as { process: Record<string, { problems: StateProblem[] }> };
  return state.process[SHOP_IDS.project]?.problems ?? [];
}

interface CardData {
  readonly consent: 'needed';
  readonly level: number;
  readonly renewed?: string;
  readonly card: { readonly n: number; readonly write: { readonly flow_ids: readonly string[] } };
}

/** The consent card of `args`: nothing was asked and nothing was sent. */
async function cardOf(
  r: ToolRig,
  args: Record<string, unknown>,
): Promise<{ text: string; data: CardData }> {
  const result = await r.call('flows_migrate_docs', args);
  if (result.isError) throw new Error(`flows_migrate_docs failed: ${result.text}`);
  const data = result.outcome?.data as CardData;
  if (data.consent !== 'needed') throw new Error(`expected a card, got ${JSON.stringify(data)}`);
  return { text: result.text, data };
}

/** The card of `args`, then the same call: what the yes of the person in the window leads to. */
async function confirmed(r: ToolRig, args: Record<string, unknown>) {
  await cardOf(r, args);
  return r.call('flows_migrate_docs', args);
}

function errorOf(result: RigCallResult): string {
  expect(result.isError).toBe(true);
  return result.text;
}

describe('flows_migrate_docs', () => {
  it('previews every flow on an older docs version and saves nothing', async () => {
    const r = await rig();
    const { text, data } = await done(r, { preview: true });
    expect(data.kind).toBe('preview');
    const sent = posts(r, PREVIEW)[0]?.body as { flow_ids?: string[]; target_spec_id?: string };
    // the omitted list is sent as the explicit list of the outdated flows
    expect([...(sent.flow_ids ?? [])].sort()).toEqual([ZAKUPY, PRZEGLADANIE, KONTO].sort());
    expect(posts(r, MIGRATE)).toEqual([]);
    expect(flowOf(r, ZAKUPY).current_version).toBe(1);
    expect(flowOf(r, ZAKUPY).openapi_spec_id).toBe(SHOP_WORLD_IDS.spec);
    expect(text).toContain('nothing was saved');
    expect(text).toMatch(/konto[^\n]*1 unmatched/u);
    expect(text).toMatch(/List my orders · GET \/orders[^\n]*endpoint removed/u);
    expect(text).toMatch(/paymentMethod[^\n]*"card" → "blik"/u);
    expect(text).toContain(valueId(1));
    expect(text).toMatch(/allow_unmatched/u);
    await expect(text).toMatchFileSnapshot('__snapshots__/flowsMigrateDocs.preview.en.txt');
    r.assertClean();
  });

  it('without a yes returns the consent card and migrates nothing', async () => {
    const r = await rig();
    const { text, data } = await cardOf(r, { adopt_values: 'all' });
    expect(data.card.n).toBe(3);
    expect(text).toMatch(/Migrate 3 flows to the current docs version/u);
    expect(text).toMatch(/Flows: konto, przeglądanie, zakupy/u);
    expect(text).toMatch(/Adopt example values: all/u);
    expect(text).toMatch(/Docs version: 2\.16\.0/u);
    expect(text).toMatch(/Outdated flows: 3/u);
    expect(text).not.toMatch(/token|confirm:/iu);
    expect(posts(r, MIGRATE)).toEqual([]);
    expect(posts(r, PREVIEW)).toEqual([]);
    await expect(text).toMatchFileSnapshot('__snapshots__/flowsMigrateDocs.card.en.txt');
  });

  it('migrates after the yes: the versions of the preview, the picked values, a refusal per flow and what to undo', async () => {
    const r = await rig();
    await done(r, { preview: true });
    const result = await confirmed(r, { adopt_value_ids: [valueId(1)] });
    const { text } = result;
    expect((result.outcome?.data as MigrateDocsData).kind).toBe('migrated');
    const sent = posts(r, MIGRATE)[0]?.body as {
      flow_ids?: string[];
      expected_versions?: Record<string, number>;
      adopt_value_ids?: string[];
      allow_unmatched?: boolean;
    };
    expect([...(sent.flow_ids ?? [])].sort()).toEqual([ZAKUPY, PRZEGLADANIE, KONTO].sort());
    expect(sent.expected_versions).toEqual({ [ZAKUPY]: 1, [PRZEGLADANIE]: 1, [KONTO]: 1 });
    expect(sent.adopt_value_ids).toEqual([valueId(1)]);
    expect(sent.allow_unmatched).toBe(false);
    const zakupy = flowOf(r, ZAKUPY);
    expect(zakupy.current_version).toBe(2);
    expect(zakupy.openapi_spec_id).not.toBe(SHOP_WORLD_IDS.spec);
    const checkout = zakupy.blocks.find((block) => block.id === 'zakupy-7');
    expect((checkout?.config?.['body'] as Record<string, unknown>)['paymentMethod']).toBe('blik');
    expect(flowOf(r, KONTO).current_version).toBe(1);
    expect(text).toMatch(/^Migrated 2 of 3 flows to docs version 2\.16\.0/u);
    expect(text).toMatch(/zakupy[^\n]*v1 → v2[^\n]*1 value adopted[^\n]*undo: restore v1/u);
    expect(text).toMatch(/konto[^\n]*refused[^\n]*lost their endpoint/u);
    expect(text).toMatch(/stale[^\n]*zakupy/u);
    expect(text).toContain('scenario_generate');
    // the warning in the state is left with the flow that stays on the older version
    const warning = problemsOf(r).filter((problem) => problem.code === 'flows_on_old_docs');
    expect(warning.map((problem) => problem.flow_ids)).toEqual([[KONTO]]);
    await expect(text).toMatchFileSnapshot('__snapshots__/flowsMigrateDocs.migrated.en.txt');
  });

  it('a flow named by the user moves with allow_unmatched, and the endpoints it drops are named', async () => {
    const r = await rig();
    const { text } = await confirmed(r, { flow_ids: ['konto'], allow_unmatched: true });
    const sent = posts(r, MIGRATE)[0]?.body as { flow_ids?: string[]; allow_unmatched?: boolean };
    expect(sent.flow_ids).toEqual([KONTO]);
    expect(sent.allow_unmatched).toBe(true);
    expect(flowOf(r, KONTO).current_version).toBe(2);
    expect(text).toMatch(/dropped[^\n]*GET \/orders/u);
    expect(problemsOf(r).map((problem) => problem.code)).toContain('flows_on_old_docs');
  });

  it('a flow that changed since the card gets a new card and nothing is written', async () => {
    const r = await rig();
    await cardOf(r, {});
    r.fake.store
      .collection<FlowRecord>(SHOP_COLLECTIONS.flows)
      .update(ZAKUPY, { current_version: 2 });
    // the card showed version 1: the repeat is a new card, and nothing is written
    const { data } = await cardOf(r, {});
    expect(data.renewed).toBe('changed');
    expect(posts(r, MIGRATE)).toEqual([]);
    expect(flowOf(r, PRZEGLADANIE).current_version).toBe(1);
  });

  it('a newer import after the card is a new card, and the target is never left out of the write', async () => {
    const r = await rig();
    const { data } = await done(r, { preview: true });
    const shown = data.kind === 'preview' ? data.target.id : '';
    expect(posts(r, PREVIEW)[0]?.body).toMatchObject({ target_spec_id: shown });
    // the user imports another version between the preview and the yes
    const third = saveSpecification(r.fake.store, SHOP_IDS.project, {
      openapi: '3.0.3',
      info: { title: 'Shop API', version: '2.17.0' },
      paths: {},
    });
    expect(third).not.toBe(shown);
    await cardOf(r, { allow_unmatched: true });
    const fourth = saveSpecification(r.fake.store, SHOP_IDS.project, {
      openapi: '3.0.3',
      info: { title: 'Shop API', version: '2.18.0' },
      paths: {},
    });
    expect(fourth).not.toBe(third);
    // another import since the card: the yes of that card writes nothing, the repeat is a new card
    const renewed = await cardOf(r, { allow_unmatched: true });
    expect(renewed.data.renewed).toBe('changed');
    expect(posts(r, MIGRATE)).toEqual([]);
    // and the yes to the new card migrates to the version that card showed
    await done(r, { allow_unmatched: true });
    expect(posts(r, MIGRATE)[0]?.body).toMatchObject({ target_spec_id: fourth });
    expect(flowOf(r, ZAKUPY).openapi_spec_id).toBe(fourth);
  });

  it('migrates to the version the card names, also after a newer import', async () => {
    const r = await rig();
    const { data } = await done(r, { preview: true });
    const shown = data.kind === 'preview' ? data.target.id : '';
    await cardOf(r, { target_spec_id: shown, allow_unmatched: true });
    saveSpecification(r.fake.store, SHOP_IDS.project, {
      openapi: '3.0.3',
      info: { title: 'Shop API', version: '2.17.0' },
      paths: {},
    });
    // the card shows the current version, which changed: a new card, still for the named target
    expect((await cardOf(r, { target_spec_id: shown, allow_unmatched: true })).data.renewed).toBe(
      'changed',
    );
    await done(r, { target_spec_id: shown, allow_unmatched: true });
    expect(posts(r, MIGRATE)[0]?.body).toMatchObject({ target_spec_id: shown });
    expect(flowOf(r, ZAKUPY).openapi_spec_id).toBe(shown);
  });

  it('a flow that changed while LoadCraft wrote rolls the whole migration back, shown as such', async () => {
    const r = await rig();
    await cardOf(r, {});
    r.fake.faults.next('POST', MIGRATE, {
      status: 409,
      body: {
        detail: {
          code: 'write_conflict',
          message: 'A flow changed during the write; nothing was saved.',
          flow_ids: [ZAKUPY],
          value_ids: [],
        },
      },
    });
    const text = errorOf(await r.call('flows_migrate_docs', {}));
    expect(text).toMatch(/^\[flows_migration_conflict\]/u);
    expect(text).toMatch(/zakupy[^\n]*rolled back/u);
    expect(text).toMatch(/→ [^\n]*preview: true/u);
  });

  it('value ids the preview did not give are refused with the ids named', async () => {
    const r = await rig();
    const text = errorOf(
      await confirmed(r, {
        allow_unmatched: true,
        adopt_value_ids: [`${ZAKUPY}:1:${NEWER}:zakupy-1:body:nope`],
      }),
    );
    expect(text).toMatch(/^\[flows_migration_values_unknown\]/u);
    expect(text).toContain('zakupy-1:body:nope');
    expect(text).toMatch(/→ [^\n]*preview: true/u);
  });

  it('the model has no confirm: any value is an unknown argument and nothing is sent', async () => {
    const r = await rig();
    await cardOf(r, {});
    for (const confirm of ['0123456789abcdef', 'yes', true]) {
      const result = await r.call('flows_migrate_docs', { confirm });
      expect(result.isError, String(confirm)).toBe(true);
    }
    expect(posts(r, MIGRATE)).toEqual([]);
    expect(flowOf(r, ZAKUPY).current_version).toBe(1);
  });

  it('a changed argument is a new card and sends nothing', async () => {
    const r = await rig();
    await cardOf(r, {});
    const { data } = await cardOf(r, { allow_unmatched: true, adopt_values: 'all' });
    expect(data.renewed).toBe('changed');
    expect(posts(r, MIGRATE)).toEqual([]);
  });

  it('no, a closed dialog and a missing person migrate nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await toolRig({
        tools: [flowsMigrateDocs],
        world: world({ newer: true }),
        files: BOUND,
        fake: { meta: CAPABLE },
        elicit: answering(person(answer)),
      });
      await cardOf(r, {});
      const result = await r.call('flows_migrate_docs', {});
      expect(result.text, answer).toMatch(/consent_missing/u);
      expect(posts(r, MIGRATE), answer).toEqual([]);
    }
    const mute = await toolRig({
      tools: [flowsMigrateDocs],
      world: world({ newer: true }),
      files: BOUND,
      fake: { meta: CAPABLE },
    });
    // nobody answers: the card and then the question, never a write
    expect((await mute.call('flows_migrate_docs', {})).text).not.toMatch(/consent_missing/u);
    expect((await mute.call('flows_migrate_docs', {})).text).toContain(
      "Nothing was done yet: this needs the user's yes.",
    );
    expect(posts(mute, MIGRATE)).toEqual([]);
  });

  it('after a preview made since the card, the repeat is a new card for what the person now sees', async () => {
    const r = await rig();
    await cardOf(r, {});
    await done(r, { preview: true });
    // the preview dropped the card: the repeat asks nobody and is a card again
    const { data } = await cardOf(r, {});
    expect(data.consent).toBe('needed');
    expect(posts(r, MIGRATE)).toEqual([]);
  });

  it('after the card expired (30 minutes) the repeat is a new card', async () => {
    const r = await rig();
    await cardOf(r, {});
    await r.clock.advance(31 * 60_000);
    const { data } = await cardOf(r, {});
    expect(data.renewed).toBe('expired');
    expect(posts(r, MIGRATE)).toEqual([]);
  });

  it('a yes serves one write: the same call after it is a card again', async () => {
    const r = await rig();
    await cardOf(r, { flow_ids: ['konto', 'zakupy'], allow_unmatched: true });
    await done(r, { flow_ids: ['konto', 'zakupy'], allow_unmatched: true });
    const sent = posts(r, MIGRATE)[0]?.body as { flow_ids?: string[]; allow_unmatched?: boolean };
    expect([...(sent.flow_ids ?? [])].sort()).toEqual([KONTO, ZAKUPY].sort());
    expect(sent.allow_unmatched).toBe(true);
    expect(posts(r, MIGRATE)).toHaveLength(1);
  });

  it('a preview never writes and asks nothing', async () => {
    const r = await rig();
    await cardOf(r, {});
    const { data } = await done(r, { preview: true });
    expect(data.kind).toBe('preview');
    expect(posts(r, MIGRATE)).toEqual([]);
    expect(posts(r, PREVIEW)).toHaveLength(1);
    expect(flowOf(r, ZAKUPY).current_version).toBe(1);
  });

  it('a migration whose list cannot be read afterwards still succeeds and follows its results', async () => {
    const r = await rig();
    await cardOf(r, { allow_unmatched: true });
    failListAfterMigration(r.fake);
    const result = await r.call('flows_migrate_docs', { allow_unmatched: true });
    expect(result.isError).toBe(false);
    const data = result.outcome?.data as MigrateDocsData;
    expect(data.kind, result.text).toBe('migrated');
    expect(data.kind === 'migrated' ? data.listNotRefreshed : undefined).toBe(true);
    expect(result.text).toContain('could not be read after the migration');
    expect(result.text).toContain('undo: restore v1');
    // every flow moved: no warning left
    expect(problemsOf(r).map((problem) => problem.code)).not.toContain('flows_on_old_docs');
  });

  it('says there is nothing to migrate when every flow is on the current version', async () => {
    const r = await rig({ newer: false });
    const { text, data } = await done(r, { preview: true });
    expect(data.kind).toBe('nothing');
    expect(text).toContain('No flow is on an older docs version');
    expect(posts(r, PREVIEW)).toEqual([]);
  });

  it('refuses readably on a server without the migration and sends nothing', async () => {
    const r = await rig({ capable: false });
    const text = errorOf(await r.call('flows_migrate_docs', { preview: true }));
    expect(text).toMatch(/^\[backend_too_old\]/u);
    expect(text).toContain('flows_spec_migration');
    expect(posts(r, PREVIEW)).toEqual([]);
  });

  it('draws the card in Polish', async () => {
    const r = await rig({ locale: 'pl' });
    const { text } = await cardOf(r, {});
    expect(text).toMatch(/Migracja 3 flowów na bieżącą wersję dokumentacji/u);
    await expect(text).toMatchFileSnapshot('__snapshots__/flowsMigrateDocs.card.pl.txt');
  });
});

describe('flows_migrate_docs transitional consent mode', () => {
  it('is written in the transitional consent mode: today’s surface, the catalog’s name, module and log', async () => {
    expect(flowsMigrateDocs.transitional).toBe(true);
    expect(flowsMigrateDocs.module).toBe('flows');
    expect(flowsMigrateDocs.catalog.name).toBe('flows_migrate_docs');
    expect(flowsMigrateDocs.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(flowsMigrateDocs.meta).toBeUndefined();
    const r = await rig();
    const result = await confirmed(r, {});
    expect(result.outcome).toMatchObject({ status: 'done', data: { kind: 'migrated' } });
    const state = JSON.parse(
      readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
    ) as {
      process: Record<
        string,
        { log: { tool: string; module: string; level: number; status: string }[] }
      >;
    };
    const entries = Object.values(state.process).flatMap((process) => process.log);
    const own = entries.filter((entry) => entry.tool === 'flows_migrate_docs');
    expect(own.map((entry) => entry.status)).toEqual(['queued', 'ok']);
    expect(own.at(-1)).toMatchObject({
      tool: 'flows_migrate_docs',
      module: 'flows',
      level: 2,
      status: 'ok',
    });
  });
});
