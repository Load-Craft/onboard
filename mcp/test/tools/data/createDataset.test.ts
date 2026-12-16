// `data_create_dataset`: a dataset from one source, after the user's yes to a consent card. A file
// of accounts keeps its passwords out of every output; rules come from a kept suggestion of the data
// hub; the rows of a slot of plain data are made from its columns. The pin is the next call.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { createTranslator } from '../../../src/render/i18n/index.js';
import {
  renderCreated,
  type CreateCardFacts,
  type CreatedView,
} from '../../../src/render/views/data.js';
import type { ConsentCardData } from '../../../src/render/consentCard.js';
import { person } from '../../helpers/consentPerson.js';
import { dataCheckReadiness } from '../../../src/tools/dataCheckReadiness.js';
import { dataCreateAccounts } from '../../../src/tools/dataCreateAccounts.js';
import { dataCreateDataset } from '../../../src/tools/data/createDataset.js';
import { dataSetBindings } from '../../../src/tools/dataSetBindings.js';
import { dataSuggestActions } from '../../../src/tools/data/suggestActions.js';
import { SHOP_IDS, goldenText } from '../../golden/index.js';
import {
  FAKE_SLOT_STATUS,
  seedEnvironmentColumns,
  setFakePlanActions,
  type ForcedSlotStatus,
} from '../../fake-backend/routes/data.js';
import {
  FEEDER_REVISIONS,
  newFeeder,
  RULE_GENERATIONS,
  SLOT_GENERATIONS,
  type FeederRevision,
  type RecordedGeneration,
  type RecordedSlotGeneration,
} from '../../fake-backend/routes/provision.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  type ShopComposition,
  type ShopFeeder,
  type ShopScenario,
} from '../../fake-backend/worlds/shop.js';
import {
  callConfirmed,
  contentlessSlot,
  dataOf,
  dataRig,
  hubPlan,
  PASSWORD_1,
  PASSWORD_2,
  PLAIN_SLOT,
  writesOf,
  type DataRigOptions,
} from '../../helpers/dataWorlds.js';
import { CANARY, type ToolRig } from '../../helpers/rig.js';

const TOOLS = [
  dataCreateDataset,
  dataSetBindings,
  dataCheckReadiness,
  dataSuggestActions,
  dataCreateAccounts,
];
const ZAKUPY = SHOP_WORLD_IDS.scenarios.zakupy;
const PRZEGLADANIE = SHOP_WORLD_IDS.scenarios.przegladanie;

const rig = (options: Omit<DataRigOptions, 'tools'> = {}): Promise<ToolRig> =>
  dataRig({ tools: TOOLS, ...options });

// The rows the backend gets: the columns of the slot in its spelling, the file's other columns out.
const SENT = [
  'email,password',
  `anna@example.com,${PASSWORD_1}`,
  `jan@example.com,"${PASSWORD_2.replaceAll('"', '""')}"`,
  '',
].join('\n');

const feeders = (r: ToolRig): ShopFeeder[] =>
  r.fake.store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).list();

function datasetNamed(r: ToolRig, name: string): ShopFeeder {
  const found = feeders(r).find((feeder) => feeder.name === name);
  if (found === undefined) throw new Error(`no dataset ${name}`);
  return found;
}

const picksOf = (r: ToolRig, scenarioId: string): Readonly<Record<string, string>> =>
  r.fake.store.collection<ShopScenario>(SHOP_COLLECTIONS.scenarios).require(scenarioId)
    .slot_bindings;

const compositionPicks = (r: ToolRig): Readonly<Record<string, string>> =>
  r.fake.store
    .collection<ShopComposition>(SHOP_COLLECTIONS.compositions)
    .require(SHOP_WORLD_IDS.composition).slot_bindings;

/** The facts of a consent card, when the result is one. */
const cardOf = (result: { outcome: unknown }): ConsentCardData<CreateCardFacts> | undefined => {
  const data = dataOf<ConsentCardData<CreateCardFacts>>(result as never);
  return data?.consent === 'needed' ? data : undefined;
};

/** The text on one line: the views wrap long lines. */
const flat = (text: string): string => text.replace(/\s+/gu, ' ');

async function create(r: ToolRig, args: Record<string, unknown>) {
  const { card, result } = await callConfirmed(r, 'data_create_dataset', args);
  return {
    ...result,
    card,
    cardData: card === undefined ? undefined : cardOf(card),
    data: dataOf<CreatedView>(result),
  };
}

const file = (r: ToolRig, extra: Record<string, unknown> = {}, path = 'data/konta.csv') =>
  create(r, { scenario: 'checkout', slot: 'accounts', file: path, name: 'konta', ...extra });

/** Runs the pin the result of a creation names. */
async function pin(r: ToolRig, data: CreatedView | undefined) {
  if (data?.next === undefined) throw new Error('the creation names no pin');
  const result = await r.call(data.next.tool, data.next.args);
  expect(result.isError, result.text).toBe(false);
  return result;
}

const json = <T>(name: string): T =>
  JSON.parse(
    readFileSync(new URL(`../../golden/run1/${name}.view.json`, import.meta.url), 'utf8'),
  ) as T;

describe('data_create_dataset with a file of accounts', () => {
  it('loads the accounts of a file into a new dataset after the card and keeps the passwords out', async () => {
    const r = await rig({ locale: 'pl' });
    const result = await file(r);
    expect(result.isError, result.text).toBe(false);
    // The card shows the file's size and digest, never a cell; nothing was written before the yes.
    expect(result.cardData).toMatchObject({
      consent: 'needed',
      level: 3,
      card: {
        name: 'konta',
        source: { kind: 'file', file: 'data/konta.csv', rows: 2 },
        slot: { slot: 'accounts', target: 'checkout' },
        revision: false,
      },
    });
    expect(result.card?.text).toContain('Utworzenie zbioru konta');
    expect(result.card?.text).not.toMatch(/token|confirm/iu);
    expect(result.text).toBe(
      goldenText('run1', '08a-data_create_dataset-konta-z-pliku').replace(/\n$/u, ''),
    );
    expect(result.data).toEqual(json<CreatedView>('08a-data_create_dataset-konta-z-pliku'));

    const konta = datasetNamed(r, 'konta');
    expect(konta.content).toBe(SENT);
    expect(konta.columns).toEqual(['email', 'password']);
    expect(konta.record_count).toBe(2);
    expect(konta.strategy).toBe('queue');
    expect(konta.file_name).toBe('accounts.csv');
    expect(writesOf(r)).toEqual(['POST /api/v1/projects/:p/gatling/feeders']);

    await pin(r, result.data);
    expect(writesOf(r)).toEqual([
      'POST /api/v1/projects/:p/gatling/feeders',
      `PUT /api/v1/projects/:p/gatling/compositions/${SHOP_WORLD_IDS.composition}/slot-bindings`,
      `PUT /api/v1/projects/:p/gatling/scenarios/${ZAKUPY}/slot-bindings`,
      `PUT /api/v1/projects/:p/gatling/scenarios/${SHOP_WORLD_IDS.scenarios.konto}/slot-bindings`,
    ]);
    expect(picksOf(r, SHOP_WORLD_IDS.scenarios.konto)).toEqual({ accounts: konta.id });
    expect(compositionPicks(r)['accounts']).toBe(konta.id);

    // The backend answers every dataset read with the content: none of it may reach any output.
    const everything = JSON.stringify(r.results) + r.lines.join('\n') + result.text;
    for (const password of [PASSWORD_1, PASSWORD_2, 'Pw-', CANARY]) {
      expect(everything).not.toContain(password);
    }
    r.assertClean();
  });

  it('is written in the transitional consent mode: today’s surface, the catalog’s name, module and log', async () => {
    expect(dataCreateDataset.transitional).toBe(true);
    expect(dataCreateDataset.module).toBe('data');
    expect(dataCreateDataset.catalog.name).toBe('data_create_dataset');
    expect(dataCreateDataset.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    });
    expect(dataCreateDataset.meta).toBeUndefined();
    const r = await rig();
    await r.call('data_create_dataset', {
      scenario: 'checkout',
      slot: 'accounts',
      file: 'data/konta.csv',
      name: 'konta',
    });
    const state = JSON.parse(
      readFileSync(`${r.workspace}/loadcraft/.cache/state.json`, 'utf8'),
    ) as {
      process: Record<
        string,
        { log: { tool: string; module: string; level: number; effect: string; status: string }[] }
      >;
    };
    // the first call only asks: its consent card is logged as queued, the write comes after the yes
    const [entry] = state.process[SHOP_IDS.project]?.log ?? [];
    expect(entry).toMatchObject({
      tool: 'data_create_dataset',
      module: 'data',
      level: 2,
      effect: 'write',
      status: 'queued',
    });
  });

  it('shows the same view in English', async () => {
    const r = await rig({ locale: 'en' });
    const { text, card } = await file(r);
    await expect(text).toMatchFileSnapshot('__snapshots__/dataCreateDataset.file.en.txt');
    await expect(card?.text).toMatchFileSnapshot('__snapshots__/dataCreateDataset.card.en.txt');
  });

  it('names the slot label when no name is given', async () => {
    const r = await rig();
    const result = await create(r, {
      scenario: 'checkout',
      slot: 'accounts',
      file: 'data/konta.csv',
    });
    expect(result.isError, result.text).toBe(false);
    expect(result.data?.name).toBe('User accounts');
  });

  it('names the missing columns and never a value', async () => {
    const r = await rig({ files: { 'data/bad.csv': `login,secret\nanna,${PASSWORD_1}\n` } });
    const result = await file(r, {}, 'data/bad.csv');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('email, password');
    expect(result.text).not.toContain(PASSWORD_1);
    expect(writesOf(r)).toEqual([]);
  });

  it('refuses a file with no rows', async () => {
    const r = await rig({ files: { 'data/empty.csv': 'email,password\n' } });
    const result = await file(r, {}, 'data/empty.csv');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('no rows');
    expect(writesOf(r)).toEqual([]);
  });

  it('refuses a row that is shorter than the header, naming the line only', async () => {
    const r = await rig({
      files: {
        'data/short.csv': `email,password\nanna@example.com,${PASSWORD_1}\njan@example.com\n`,
      },
    });
    const result = await file(r, {}, 'data/short.csv');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('Line 3');
    expect(result.text).not.toContain(PASSWORD_1);
    expect(writesOf(r)).toEqual([]);
  });

  it('refuses a path outside the project directory, a wrong extension and a missing file', async () => {
    const r = await rig({ files: { 'data/konta.txt': 'email,password\n' } });
    for (const path of ['../konta.csv', 'data/konta.txt', 'data/none.csv']) {
      const result = await file(r, {}, path);
      expect(result.isError, path).toBe(true);
    }
    expect(writesOf(r)).toEqual([]);
  });

  it('refuses an unknown slot and sends nothing', async () => {
    const r = await rig();
    const result = await file(r, { slot: 'buyers' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('buyers');
    expect(result.text).toContain('accounts');
    expect(writesOf(r)).toEqual([]);
  });

  it('adds a revision to the dataset of that name instead of a duplicate', async () => {
    const r = await rig();
    await pin(r, (await file(r)).data);
    const first = datasetNamed(r, 'konta');
    const second = await file(r, {}, 'data/more.csv');
    expect(second.isError).toBe(false);
    expect(second.cardData).toMatchObject({ card: { revision: true } });
    // The backend saves a dataset more than one consumer uses as a copy `<name>_edit_<time>`
    // (clone-on-shared), never in place: the card says so before the yes.
    expect(JSON.stringify(second.card)).toContain('saves the file as a copy named');
    expect(second.data).toMatchObject({ rows: 1, revision: true, name: 'konta' });
    expect(feeders(r).filter((feeder) => feeder.name === 'konta')).toHaveLength(1);
    expect(datasetNamed(r, 'konta')).toMatchObject({ id: first.id, record_count: 1 });
    expect(r.fake.store.collection<FeederRevision>(FEEDER_REVISIONS).list()).toHaveLength(1);
    await pin(r, second.data);
    expect(picksOf(r, SHOP_WORLD_IDS.scenarios.konto)['accounts']).toBe(first.id);
    r.assertClean();
  });

  it('pins the clone when the backend answers a shared dataset with a copy', async () => {
    const r = await rig();
    await pin(r, (await file(r)).data);
    const first = datasetNamed(r, 'konta');
    r.fake.store
      .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
      .insert({ ...structuredClone(first), id: 'clone-1' });
    r.fake.faults.next(
      'PUT',
      `/api/v1/projects/${SHOP_IDS.project}/gatling/feeders/${first.id}/content`,
      {
        status: 200,
        body: {
          ...first,
          id: 'clone-1',
          record_count: 2,
          rebinding_patch: { new_feeder_id: 'clone-1', old_feeder_id: first.id },
        },
      },
    );
    const result = await file(r);
    expect(result.isError).toBe(false);
    // Two datasets now share the name: the pin names the clone by its id.
    expect(result.data?.next?.args).toMatchObject({ bindings: { accounts: 'clone-1' } });
    await pin(r, result.data);
    expect(picksOf(r, SHOP_WORLD_IDS.scenarios.konto)['accounts']).toBe('clone-1');
  });

  it('turns a refusal of the backend into a named error with a hint', async () => {
    const r = await rig();
    r.fake.faults.next('POST', `/api/v1/projects/${SHOP_IDS.project}/gatling/feeders`, {
      status: 403,
      body: { detail: 'Not allowed.' },
    });
    const result = await file(r);
    expect(result.isError).toBe(true);
    expect(result.text).toContain('→');
    expect(result.text).not.toContain(PASSWORD_1);
    expect(feeders(r).filter((feeder) => feeder.name === 'konta')).toHaveLength(0);
    r.assertClean();
  });

  it('masks a password the backend quotes back in its refusal', async () => {
    // Not made of the canary: only the registration of the file's cells can mask it.
    const quoted = 'Zx9-plain-7c2e';
    const r = await rig({
      locale: 'pl',
      files: { 'data/plain.csv': `email,password\nanna@example.com,${quoted}\n` },
    });
    r.fake.faults.next('POST', `/api/v1/projects/${SHOP_IDS.project}/gatling/feeders`, {
      status: 400,
      body: { detail: `Cell "${quoted}" starts like a spreadsheet formula.` },
    });
    const result = await file(r, {}, 'data/plain.csv');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('formula');
    expect(result.text).not.toContain(quoted);
    expect(JSON.stringify(r.results)).not.toContain(quoted);
    r.forgetLogs();
  });

  // A secret is told by the column's name (`pwd`) or by what the slot says it is (type `secret`).
  it.each([
    ['pwd', [{ name: 'pwd', type: 'string' }]],
    ['code', [{ name: 'code', type: 'secret' }]],
  ])('masks the column %s of the slot in a quoted refusal', async (column, specs) => {
    const quoted = 'Qv7-plain-91d0';
    const r = await rig({
      locale: 'pl',
      files: { 'data/odd.csv': `email,${column}\nanna@example.com,${quoted}\n` },
    });
    const scenarios = r.fake.store.collection<ShopScenario>(SHOP_COLLECTIONS.scenarios);
    for (const scenario of scenarios.list()) {
      scenarios.update(scenario.id, {
        feeder_slots: scenario.feeder_slots.map((slot) =>
          slot.slot === 'accounts'
            ? { ...slot, columns: ['email', column], column_specs: specs }
            : slot,
        ),
      });
    }
    r.fake.faults.next('POST', `/api/v1/projects/${SHOP_IDS.project}/gatling/feeders`, {
      status: 400,
      body: { detail: `Cell "${quoted}" starts like a spreadsheet formula.` },
    });
    const result = await file(r, {}, 'data/odd.csv');
    expect(result.isError).toBe(true);
    expect(result.text).toContain('formula');
    expect(result.text).not.toContain(quoted);
    r.forgetLogs();
  });

  it('turns 401 into the invalid-token error and 404 on /meta into too old', async () => {
    const r = await rig();
    r.fake.faults.next('GET', '/api/v1/meta', { status: 401, body: { detail: 'Invalid token' } });
    const denied = await file(r);
    expect(denied.text).toContain('did not accept the API token');
    r.fake.faults.next('GET', '/api/v1/meta', { status: 404, body: { detail: 'Not Found' } });
    const old = await file(r);
    expect(old.text).toContain('older than the plugin supports');
  });
});

describe('the consent card of data_create_dataset', () => {
  const args = { scenario: 'checkout', slot: 'accounts', file: 'data/konta.csv', name: 'konta' };

  it('writes nothing for the card, and a yes in the dialog serves one write', async () => {
    const who = person();
    const r = await rig({ who });
    const card = await r.call('data_create_dataset', args);
    expect(writesOf(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(cardOf(card)?.consent).toBe('needed');
    const done = await r.call('data_create_dataset', args);
    expect(dataOf<CreatedView>(done)?.name).toBe('konta');
    expect(who.asked).toHaveLength(1);
    const again = await r.call('data_create_dataset', args);
    expect(cardOf(again)?.consent).toBe('needed');
    expect(who.asked).toHaveLength(1);
    expect(writesOf(r)).toEqual(['POST /api/v1/projects/:p/gatling/feeders']);
  });

  it('the model has no confirm: any value is an unknown argument and nothing is written or asked', async () => {
    const who = person();
    const r = await rig({ who });
    await r.call('data_create_dataset', args);
    for (const confirm of ['0123456789abcdef', 'yes', true]) {
      const result = await r.call('data_create_dataset', { ...args, confirm });
      expect(result.isError, String(confirm)).toBe(true);
    }
    expect(who.asked).toEqual([]);
    expect(writesOf(r)).toEqual([]);
  });

  it('no, a closed dialog and no person save nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await rig({ who: person(answer) });
      await r.call('data_create_dataset', args);
      const result = await r.call('data_create_dataset', args);
      expect(result.text, answer).toMatch(/consent_missing/u);
      expect(writesOf(r)).toEqual([]);
    }
    const mute = await rig({ who: null });
    await mute.call('data_create_dataset', args).catch(() => undefined);
    expect((await mute.call('data_create_dataset', args)).text).not.toMatch(/consent_missing/u);
    expect(writesOf(mute)).toEqual([]);
  });

  it('gives a new card for other arguments, and for a file changed since the card', async () => {
    const who = person();
    const r = await rig({ who });
    await r.call('data_create_dataset', args);
    const other = await r.call('data_create_dataset', { ...args, name: 'inne' });
    expect(cardOf(other)?.consent).toBe('needed');
    expect(who.asked).toEqual([]);
    const changed = await rig({
      who,
      files: { 'data/konta.csv': 'email,password\nzoe@example.com,x1\n' },
    });
    await changed.call('data_create_dataset', args);
    const { writeFileSync } = await import('node:fs');
    writeFileSync(`${changed.workspace}/data/konta.csv`, 'email,password\nzoe@example.com,x2\n');
    const after = await changed.call('data_create_dataset', args);
    expect(cardOf(after)?.consent).toBe('needed');
    expect(writesOf(changed)).toEqual([]);
    expect(writesOf(r)).toEqual([]);
    expect(who.asked).toEqual([]);
  });

  it('takes one source', async () => {
    const r = await rig();
    for (const bad of [
      { ...args, rules: 'data_suggestion:00000000/1' },
      { scenario: 'checkout' },
      { slot: 'accounts', file: 'data/konta.csv' },
      { ...args, rows: 10 },
    ]) {
      const result = await r.call('data_create_dataset', bad);
      expect(result.isError, JSON.stringify(bad)).toBe(true);
      expect(result.text).toContain('[dataset_source]');
    }
    expect(writesOf(r)).toEqual([]);
  });
});

describe('data_create_dataset with rules of the data hub', () => {
  async function suggested(r: ToolRig): Promise<Record<string, unknown>[]> {
    const { result } = await callConfirmed(r, 'data_suggest_actions', { scenario: 'checkout' });
    const steps = dataOf<{ steps: { tool: string; args: Record<string, unknown> }[] }>(
      result,
    )?.steps;
    return (steps ?? []).filter((step) => step.tool === 'data_create_dataset').map((s) => s.args);
  }

  it('makes the dataset the suggestion proposed and names its pin', async () => {
    const r = await rig();
    setFakePlanActions(r.fake.store, hubPlan(r.fake));
    const [rules] = await suggested(r);
    // The yes to the card of the suggestion does not cover this call: it shows its own card.
    const result = await create(r, rules ?? {});
    expect(result.isError, result.text).toBe(false);
    expect(result.cardData).toMatchObject({
      card: { name: 'rozmiary', rows: 300, source: { kind: 'rules' } },
    });
    expect(r.fake.store.collection<RecordedGeneration>(RULE_GENERATIONS).list()).toEqual([
      expect.objectContaining({ name: 'rozmiary', columns: ['size'], row_count: 300 }),
    ]);
    expect(result.data?.next).toEqual({
      tool: 'data_set_bindings',
      args: { scenario: 'checkout', bindings: { order_details: 'rozmiary' } },
    });
    await pin(r, result.data);
    expect(compositionPicks(r)['order_details']).toBe(datasetNamed(r, 'rozmiary').id);
    // The rows of `rozmiary` have only `size`: no member reads the slot with that column alone.
    expect(picksOf(r, ZAKUPY)['order_details']).toBeUndefined();
  });

  it('refuses an unknown handle, a secret rule set and a taken name before anything is sent', async () => {
    const r = await rig();
    setFakePlanActions(r.fake.store, hubPlan(r.fake));
    const [rules] = await suggested(r);
    const handle = String(rules?.['rules']);
    const unknown = await r.call('data_create_dataset', { rules: 'data_suggestion:00000000/2' });
    expect(unknown.text).toContain('[suggestion_unknown]');
    // The third action makes accounts with a password column: never generated.
    const secret = await r.call('data_create_dataset', { rules: handle.replace(/\/\d+$/u, '/3') });
    expect(secret.text).toContain('[suggestion_rules_unusable]');
    const taken = await r.call('data_create_dataset', {
      rules: handle,
      name: 'frazy wyszukiwania',
    });
    expect(taken.text).toContain('[dataset_name_taken]');
    expect(writesOf(r)).toEqual([]);
  });

  it('turns a refusal of the backend into a named error with a hint', async () => {
    const r = await rig();
    setFakePlanActions(r.fake.store, hubPlan(r.fake));
    const [rules] = await suggested(r);
    r.fake.faults.next(
      'POST',
      `/api/v1/projects/${SHOP_IDS.project}/gatling/feeders/generate-from-rules`,
      { status: 403, body: { detail: 'Not allowed.' } },
    );
    const result = await create(r, rules ?? {});
    expect(result.isError).toBe(true);
    expect(result.text).toContain('→');
  });
});

describe('data_create_dataset with the columns of a slot of plain data', () => {
  const generations = (r: ToolRig): RecordedSlotGeneration[] =>
    r.fake.store.collection<RecordedSlotGeneration>(SLOT_GENERATIONS).list();
  const PLAIN = [{ scenario: ZAKUPY, slot: contentlessSlot() }];
  const NO_SOURCE = [
    { scenario: PRZEGLADANIE, slot: contentlessSlot(['couponCode', 'voucher']) },
    { scenario: ZAKUPY, slot: contentlessSlot() },
  ];
  const slotData = (r: ToolRig, scenario = 'checkout', extra: Record<string, unknown> = {}) =>
    create(r, { scenario, slot: PLAIN_SLOT, ...extra });

  it('makes the rows from the columns of a member, then the pin goes to the composition and that member', async () => {
    const r = await rig({ slots: PLAIN });
    const result = await slotData(r);
    expect(result.isError, result.text).toBe(false);
    expect(generations(r)).toEqual([
      expect.objectContaining({
        scenario_id: ZAKUPY,
        slot: PLAIN_SLOT,
        row_count: 100,
        enrich_with_llm: false,
      }),
    ]);
    expect(flat(result.text)).toContain(
      `slot ${PLAIN_SLOT}: dataset "${PLAIN_SLOT} data" made from its columns`,
    );
    const bound = await pin(r, result.data);
    const made = datasetNamed(r, `${PLAIN_SLOT} data`);
    expect(compositionPicks(r)[PLAIN_SLOT]).toBe(made.id);
    expect(picksOf(r, ZAKUPY)[PLAIN_SLOT]).toBe(made.id);
    expect(flat(bound.text)).toContain('pinned in member scenarios: 1');
    const after = await r.call('data_check_readiness', { scenario: 'zakupy' });
    expect(after.text).not.toContain(PLAIN_SLOT + ')  missing');
    r.assertClean();
  });

  it('says it in Polish', async () => {
    const r = await rig({ locale: 'pl', slots: PLAIN });
    const result = await slotData(r);
    expect(flat(result.text)).toContain(
      `slot ${PLAIN_SLOT}: zbiór „${PLAIN_SLOT} data” z jego kolumn`,
    );
    expect(result.text).toContain('wierszy: 100');
    expect(flat(result.card?.text ?? '')).toContain(`Źródło: kolumny slotu ${PLAIN_SLOT}`);
  });

  it('takes the member whose slot has every column the composition requires', async () => {
    const r = await rig({
      slots: [
        { scenario: PRZEGLADANIE, slot: contentlessSlot(['couponCode']) },
        { scenario: ZAKUPY, slot: contentlessSlot() },
      ],
    });
    const result = await slotData(r);
    expect(result.isError, result.text).toBe(false);
    expect(generations(r).map((item) => item.scenario_id)).toEqual([ZAKUPY]);
    await pin(r, result.data);
    // Both members read the slot and the rows cover the columns of both: both hold the pick.
    const made = datasetNamed(r, `${PLAIN_SLOT} data`);
    expect(picksOf(r, PRZEGLADANIE)[PLAIN_SLOT]).toBe(made.id);
    expect(picksOf(r, ZAKUPY)[PLAIN_SLOT]).toBe(made.id);
  });

  it('pins the dataset to a single scenario', async () => {
    const r = await rig({ slots: PLAIN });
    const result = await slotData(r, 'zakupy');
    await pin(r, result.data);
    expect(writesOf(r)).toEqual([
      `POST /api/v1/projects/:p/gatling/scenarios/${ZAKUPY}/slots/${PLAIN_SLOT}/generate-feeder`,
      `PUT /api/v1/projects/:p/gatling/scenarios/${ZAKUPY}/slot-bindings`,
    ]);
    expect(picksOf(r, ZAKUPY)[PLAIN_SLOT]).toBe(datasetNamed(r, `${PLAIN_SLOT} data`).id);
  });

  it('keeps a refusal of the backend: the plan names a file and the generation is not offered again', async () => {
    const r = await rig({ slots: PLAIN });
    r.fake.faults.next(
      'POST',
      `/api/v1/projects/${SHOP_IDS.project}/gatling/scenarios/${ZAKUPY}/slots/${PLAIN_SLOT}/generate-feeder`,
      { status: 422, body: { detail: "Slot 'scenario_auto_data' carries column(s) ['email']." } },
    );
    const refused = await slotData(r);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('[slot_data_refused]');
    expect(refused.text).toContain('carries column(s)');
    expect(flat(refused.text)).toContain('data_create_dataset with file and slot');
    const plan = await r.call('data_check_readiness', { scenario: 'checkout' });
    expect(flat(plan.text)).toContain('LoadCraft refused');
    expect(flat(plan.text)).not.toContain('data_create_dataset makes its rows');
    const again = await r.call('data_create_dataset', { scenario: 'checkout', slot: PLAIN_SLOT });
    expect(again.text).toContain('[slot_data_unavailable]');
    expect(generations(r)).toEqual([]);
  });

  it.each([
    ['no member declares every column', NO_SOURCE, 'no scenario of the target declares'],
    [
      'a secret column',
      [{ scenario: ZAKUPY, slot: contentlessSlot(['code', 'password']) }],
      'secret',
    ],
  ] as const)('sends the slot to a file when %s', async (_, slots, reason) => {
    const r = await rig({ slots });
    const result = await r.call('data_create_dataset', { scenario: 'checkout', slot: PLAIN_SLOT });
    expect(result.text).toContain('[slot_data_unavailable]');
    expect(flat(result.text)).toContain(reason);
    expect(flat(result.text)).toContain('data_create_dataset with file and slot');
    expect(generations(r)).toEqual([]);
  });

  it('refuses a slot of accounts: they come from a file or data_create_accounts', async () => {
    const r = await rig();
    const result = await r.call('data_create_dataset', { scenario: 'checkout', slot: 'accounts' });
    expect(result.text).toContain('[slot_data_unavailable]');
    expect(result.text).toContain('accounts');
    expect(writesOf(r)).toEqual([]);
  });

  it('every way on the texts name has an effect: a plan that names the generation keeps it', async () => {
    for (const [slots, generates] of [
      [PLAIN, true],
      [NO_SOURCE, false],
    ] as const) {
      for (const locale of ['en', 'pl'] as const) {
        const r = await rig({ locale, slots });
        const plan = await r.call('data_check_readiness', { scenario: 'checkout' });
        const steps = dataOf<{ steps: { tool: string; args: Record<string, unknown> }[] }>(
          plan,
        )?.steps;
        expect(steps?.length ?? 0).toBe(generates ? 1 : 0);
        const refused = await r.call('data_create_accounts', {
          scenario: 'checkout',
          slot: PLAIN_SLOT,
          count: 10,
        });
        expect(refused.text).toContain('[slot_not_accounts]');
        // The refusal of the accounts names the same way on as the plan.
        expect(flat(refused.text)).toMatch(
          generates ? /data_create_dataset (with|ze) (the )?scenari/u : /(with|z) file/u,
        );
        const result = await create(r, { scenario: 'checkout', slot: PLAIN_SLOT });
        expect(result.isError).toBe(!generates);
        if (!generates) {
          expect(flat(plan.text)).toContain('couponCode, voucher, email, notes');
          expect(flat(plan.text)).toMatch(/data_create_dataset (with|z) file/u);
        }
        // The hub's auto-plan is a turn of a model: none of these calls costs one.
        expect(r.fake.calls.some((call) => call.path.endsWith('/auto-plan'))).toBe(false);
      }
    }
  });

  it('a slot that is still missing after the rows were made is not hidden', async () => {
    const r = await rig({ slots: PLAIN });
    r.fake.store
      .collection<ForcedSlotStatus>(FAKE_SLOT_STATUS)
      .insert({ id: PLAIN_SLOT, status: 'missing' });
    const result = await slotData(r);
    await pin(r, result.data);
    const plan = await r.call('data_check_readiness', { scenario: 'checkout' });
    expect(flat(plan.text)).toContain(`${PLAIN_SLOT})`);
    expect(dataOf<{ ready: boolean }>(plan)?.ready).toBe(false);
  });
});

describe('data_create_dataset: the name of a slot’s rows', () => {
  const generations = (r: ToolRig): RecordedSlotGeneration[] =>
    r.fake.store.collection<RecordedSlotGeneration>(SLOT_GENERATIONS).list();
  // Every generated scenario declares the same slot: two scenarios with other columns in it.
  const TWO = [
    { scenario: ZAKUPY, slot: contentlessSlot() },
    { scenario: PRZEGLADANIE, slot: contentlessSlot(['couponCode', 'voucher']) },
  ];
  const GENERATE = `/api/v1/projects/${SHOP_IDS.project}/gatling/scenarios/${ZAKUPY}/slots/${PLAIN_SLOT}/generate-feeder`;
  const insert = (r: ToolRig, name: string, columns: string[]) =>
    r.fake.store
      .collection<ShopFeeder>(SHOP_COLLECTIONS.feeders)
      .insert(newFeeder(`feeder-${String(feeders(r).length + 1)}`, { name, columns }));

  it('the second scenario with the slot gets its own dataset, named by the answer, and pins it', async () => {
    const r = await rig({ slots: TWO });
    const first = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT });
    expect(first.isError, first.text).toBe(false);
    expect(first.data?.name).toBe(`${PLAIN_SLOT} data`);
    // The card claims no name: LoadCraft picks it when it saves.
    expect(first.cardData?.card.name).toBeNull();
    expect(flat(first.card?.text ?? '')).toContain('Name: LoadCraft picks it when it saves');
    expect(flat(first.card?.text ?? '')).not.toContain(`${PLAIN_SLOT} data`);
    const second = await create(r, { scenario: 'przeglądanie', slot: PLAIN_SLOT });
    expect(second.isError, second.text).toBe(false);
    expect(second.text).not.toContain('already exists');
    const name = `${PLAIN_SLOT} data (przeglądanie)`;
    expect(second.data?.name).toBe(name);
    expect(flat(second.text)).toContain(`dataset "${name}" made from its columns`);
    expect(generations(r).map((item) => item.name)).toEqual([undefined, undefined]);
    await pin(r, second.data);
    expect(picksOf(r, PRZEGLADANIE)[PLAIN_SLOT]).toBe(datasetNamed(r, name).id);
    expect(datasetNamed(r, name).columns).toEqual(['couponCode', 'voucher']);
    // Generating the same scenario again refreshes its own dataset.
    const again = await create(r, { scenario: 'przeglądanie', slot: PLAIN_SLOT });
    expect(again.data?.name).toBe(name);
    expect(again.data?.revision).toBe(true);
    expect(flat(again.text)).toContain(`dataset "${name}" (it existed) made again`);
    expect(feeders(r).filter((feeder) => feeder.name.startsWith(PLAIN_SLOT))).toHaveLength(2);
  });

  it('sends the name the call gives; the card shows it, and a dataset of it with the same columns is refreshed', async () => {
    const r = await rig({ locale: 'pl', slots: [{ scenario: ZAKUPY, slot: contentlessSlot() }] });
    insert(r, 'order-example', ['notes', 'couponCode', 'email']);
    const result = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT, name: 'order-example' });
    expect(result.isError, result.text).toBe(false);
    expect(result.cardData?.card).toMatchObject({ name: 'order-example', revision: true });
    expect(flat(result.card?.text ?? '')).toContain('Utworzenie zbioru order-example');
    expect(flat(result.card?.text ?? '')).toContain('Zbiór istnieje z tymi samymi kolumnami');
    expect(result.card?.text).not.toContain('_edit_');
    expect(generations(r)[0]).toMatchObject({ name: 'order-example' });
    expect(result.data?.name).toBe('order-example');
    expect(flat(result.text)).toContain('zbiór „order-example” (istniał) zrobiony od nowa');
  });

  it.each(['en', 'pl'] as const)(
    'refuses a name whose dataset holds other columns before anything is sent (%s)',
    async (locale) => {
      const r = await rig({ locale, slots: [{ scenario: ZAKUPY, slot: contentlessSlot() }] });
      insert(r, 'order-example', ['order_id', 'sku']);
      const result = await r.call('data_create_dataset', {
        scenario: 'zakupy',
        slot: PLAIN_SLOT,
        name: 'order-example',
      });
      expect(result.text).toMatch(/^\[slot_dataset_name_conflict\] /u);
      expect(flat(result.text)).toContain(
        locale === 'pl'
          ? `zbiór „order-example” z innymi kolumnami (order_id, sku) niż wiersze slotu ${PLAIN_SLOT} (couponCode, email, notes)`
          : `a dataset "order-example" with other columns (order_id, sku) than the rows of slot ${PLAIN_SLOT} (couponCode, email, notes)`,
      );
      expect(flat(result.text)).toContain(
        locale === 'pl' ? 'inną nazwą (argument name' : 'another name (the name argument',
      );
      expect(result.text).not.toContain('_edit_');
      expect(writesOf(r)).toEqual([]);
    },
  );

  it('the backend’s 409 is the name’s matter: the error names the datasets, no refusal of the slot is kept', async () => {
    const r = await rig({ slots: [{ scenario: ZAKUPY, slot: contentlessSlot() }] });
    // Every name LoadCraft would pick holds other columns.
    insert(r, `${PLAIN_SLOT} data`, ['sku']);
    insert(r, `${PLAIN_SLOT} data (zakupy)`, ['sku']);
    insert(r, `${PLAIN_SLOT} data (zakupy, ${ZAKUPY.slice(0, 8)})`, ['sku']);
    const refused = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/^\[slot_dataset_names_taken\] /u);
    expect(flat(refused.text)).toContain(
      `"${PLAIN_SLOT} data" (sku); "${PLAIN_SLOT} data (zakupy)" (sku)`,
    );
    expect(flat(refused.text)).toContain('than couponCode, email, notes');
    expect(refused.text).not.toContain('[slot_data_refused]');
    expect(refused.text).not.toContain('_edit_');
    // The slot was not refused: the plan offers the generation again, and a name makes it.
    const plan = await r.call('data_check_readiness', { scenario: 'zakupy' });
    expect(flat(plan.text)).not.toContain('LoadCraft refused');
    const named = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT, name: 'coupons' });
    expect(named.isError, named.text).toBe(false);
    expect(named.data?.name).toBe('coupons');
  });

  it('a 409 for a name the read did not show quotes the backend', async () => {
    const r = await rig({ slots: [{ scenario: ZAKUPY, slot: contentlessSlot() }] });
    r.fake.faults.next('POST', GENERATE, {
      status: 409,
      body: { detail: "Feeder 'coupons' already exists with columns ['sku']." },
    });
    const refused = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT, name: 'coupons' });
    expect(refused.text).toMatch(/^\[slot_dataset_name_conflict\] /u);
    expect(refused.text).toContain("already exists with columns ['sku']");
    const plan = await r.call('data_check_readiness', { scenario: 'zakupy' });
    expect(flat(plan.text)).not.toContain('LoadCraft refused');
  });
});

describe('data_create_dataset with a slot whose key the environment supplies', () => {
  const generations = (r: ToolRig): RecordedSlotGeneration[] =>
    r.fake.store.collection<RecordedSlotGeneration>(SLOT_GENERATIONS).list();
  const SLOT = 'order_data';
  const KEY_SLOT = [
    {
      scenario: ZAKUPY,
      slot: {
        ...contentlessSlot(['api_token', 'locale', 'quantity']),
        slot: SLOT,
        label: 'Orders',
      },
    },
  ];
  const DEFAULT_ENVIRONMENT = SHOP_WORLD_IDS.environments.perf;
  const GENERATE = `/api/v1/projects/${SHOP_IDS.project}/gatling/scenarios/${ZAKUPY}/slots/${SLOT}/generate-feeder`;

  async function keyRig(locale: 'en' | 'pl' = 'en'): Promise<ToolRig> {
    const r = await rig({ locale, slots: KEY_SLOT });
    seedEnvironmentColumns(r.fake.store, SLOT, [{ column: 'api_token', header: 'x-api-key' }]);
    return r;
  }

  it.each(['zakupy', 'checkout'])(
    'offers the generation and makes the rows without the key, for the environment of the plan (%s)',
    async (target) => {
      const r = await keyRig();
      const plan = await r.call('data_check_readiness', { scenario: target });
      const steps =
        dataOf<{ steps: { tool: string; args: Record<string, unknown> }[] }>(plan)?.steps ?? [];
      expect(
        steps.some((step) => step.tool === 'data_create_dataset' && step.args['slot'] === SLOT),
      ).toBe(true);
      expect(flat(plan.text)).not.toContain('give a CSV file with the columns locale, quantity');
      const result = await create(r, { scenario: target, slot: SLOT });
      expect(result.isError, result.text).toBe(false);
      expect(generations(r)).toEqual([
        expect.objectContaining({
          scenario_id: ZAKUPY,
          slot: SLOT,
          enrich_with_llm: false,
          environment_id: DEFAULT_ENVIRONMENT,
        }),
      ]);
      expect(datasetNamed(r, `${SLOT} data`).columns).toEqual(['locale', 'quantity']);
    },
  );

  it('sends no environment for a slot the environment supplies nothing of', async () => {
    const r = await rig({ slots: [{ scenario: ZAKUPY, slot: contentlessSlot() }] });
    const result = await create(r, { scenario: 'zakupy', slot: PLAIN_SLOT });
    expect(result.isError, result.text).toBe(false);
    expect(generations(r)[0]).not.toHaveProperty('environment_id');
  });

  it.each(['en', 'pl'] as const)(
    'names an environment LoadCraft cannot use and keeps no refusal (%s)',
    async (locale) => {
      const r = await keyRig(locale);
      r.fake.faults.next('POST', GENERATE, {
        status: 409,
        body: {
          detail: {
            code: 'environment_not_found',
            message: 'Environment env-gone not found.',
            project_id: SHOP_IDS.project,
          },
        },
      });
      const refused = await create(r, { scenario: 'zakupy', slot: SLOT });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('[slot_data_environment_unavailable]');
      expect(refused.text).toContain('Environment env-gone not found.');
      expect(flat(refused.text)).toContain(
        locale === 'pl' ? 'środowiska perf' : 'environment perf',
      );
      expect(refused.text).not.toContain('[slot_data_refused]');
      // The environment is at fault, not the slot: the generation is offered again.
      const again = await create(r, { scenario: 'zakupy', slot: SLOT });
      expect(again.isError, again.text).toBe(false);
    },
  );

  it.each(['en', 'pl'] as const)(
    'says that the environment supplies every column of the slot (%s)',
    async (locale) => {
      const r = await keyRig(locale);
      r.fake.faults.next('POST', GENERATE, {
        status: 400,
        body: {
          detail: `Every column of slot '${SLOT}' is supplied by the environment: there is nothing to generate.`,
        },
      });
      const refused = await create(r, { scenario: 'zakupy', slot: SLOT });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain('[slot_data_environment_supplies_all]');
      expect(flat(refused.text)).toContain(
        locale === 'pl' ? 'środowiska perf' : 'environment perf',
      );
      expect(refused.text).not.toContain('[slot_data_refused]');
    },
  );

  it('keeps the refusal of the other columns as before', async () => {
    const r = await rig({
      slots: [
        {
          scenario: ZAKUPY,
          slot: { ...contentlessSlot(['api_token', 'password', 'quantity']), slot: SLOT },
        },
      ],
    });
    seedEnvironmentColumns(r.fake.store, SLOT, [{ column: 'api_token', header: 'x-api-key' }]);
    const result = await r.call('data_create_dataset', { scenario: 'zakupy', slot: SLOT });
    // `password` is a data column that is a secret: a file, as before; nothing is sent.
    expect(result.text).toContain('[slot_data_unavailable]');
    expect(generations(r)).toEqual([]);
  });
});

describe('the golden view of a file of accounts', () => {
  it('renders to the golden text', () => {
    const t = createTranslator('pl');
    expect(renderCreated(json<CreatedView>('08a-data_create_dataset-konta-z-pliku'), t)).toBe(
      goldenText('run1', '08a-data_create_dataset-konta-z-pliku').replace(/\n$/u, ''),
    );
  });
});

describe('every call shows its own card: no yes covers another call', () => {
  const PLAIN = [{ scenario: ZAKUPY, slot: contentlessSlot() }];
  const slot = { scenario: 'checkout', slot: PLAIN_SLOT };
  const writeCount = (r: ToolRig): number => writesOf(r).length;

  it('without a yes nothing is written; after a yes the next call shows a card again', async () => {
    const r = await rig({ slots: PLAIN });
    const card = await r.call('data_create_dataset', slot);
    expect(cardOf(card)?.consent).toBe('needed');
    expect(card.text).toContain(
      "Cost: LoadCraft may use its model for the rows and the project's budget",
    );
    expect(card.text).not.toMatch(/covers the next calls/u);
    expect(writeCount(r)).toBe(0);
    await r.call('data_create_dataset', slot);
    expect(writeCount(r)).toBe(1);
    const again = await r.call('data_create_dataset', slot);
    expect(cardOf(again)?.consent).toBe('needed');
    expect(writeCount(r)).toBe(1);
  });

  it('a yes to the card of the suggestion covers no dataset, and none covers a file of accounts', async () => {
    const r = await rig({ slots: PLAIN });
    await callConfirmed(r, 'data_suggest_actions', { scenario: 'checkout' });
    const after = await r.call('data_create_dataset', slot);
    expect(cardOf(after)?.consent).toBe('needed');
    const own = await r.call('data_create_dataset', {
      scenario: 'checkout',
      slot: 'accounts',
      file: 'data/konta.csv',
      name: 'konta',
    });
    expect(cardOf(own)?.consent).toBe('needed');
    expect(writesOf(r).filter((line) => line.endsWith('/gatling/feeders'))).toEqual([]);
  });
});
