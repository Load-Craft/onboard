// The status of the rows of the lists the mod reads for its panel (`from_panel`): `status`, `reasons[]` and
// `running?` of each row, computed at read time from what the read already holds. The rules are the ones of the
// work summary of `process_get_status` (one rule set); the table below is the table of item statuses, row by row.

import { describe, expect, it } from 'vitest';

import { workSummary } from '../../src/status/workSummary.js';
import {
  compositionState,
  docsVersionState,
  flowState,
  liveNames,
  problemFlowIds,
  problemRefs,
  scenarioState,
  withRunning,
} from '../../src/status/itemStatus.js';
import { projectGetDocs } from '../../src/tools/project/getDocs.js';
import { flowsList } from '../../src/tools/flows/list.js';
import { scenarioList } from '../../src/tools/scenario/list.js';
import { scenarioListCompositions } from '../../src/tools/scenario/listCompositions.js';
import { FLOW_COLLECTIONS, registerFlowRoutes } from '../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import { registerProjectModuleRoutes } from '../fake-backend/routes/project.js';
import { registerDeletionRoutes } from '../fake-backend/routes/deletion.js';
import { registerOpenapiReadRoute } from '../fake-backend/routes/suggestions.js';
import { registerSpecMigrationRoutes } from '../fake-backend/routes/specMigration.js';
import type { StoredSpec } from '../fake-backend/routes/setup.js';
import type { Fake } from '../fake-backend/server.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopComposition,
  type ShopScenario,
} from '../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../golden/index.js';
import { createTestClock } from '../helpers/clock.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';
import type { components } from '../../src/http/generated/api.js';

type FlowDetail = components['schemas']['FlowDetail'];

describe('item status, row by row (the table of statuses)', () => {
  it.each([
    [
      'docs: an older version with flows pinned to it',
      { current: false, pinnedFlows: 2 },
      'stale',
      ['superseded'],
    ],
    ['docs: the current version', { current: true, pinnedFlows: 2 }, 'ready', []],
    ['docs: an older version nobody is pinned to', { current: false, pinnedFlows: 0 }, 'ready', []],
    ['docs: pinned flows not known', { current: false, pinnedFlows: null }, 'ready', []],
  ] as const)('%s', (_name, facts, status, reasons) => {
    expect(docsVersionState(facts)).toEqual({ status, reasons });
  });

  it.each([
    ['flow: nothing wrong', { stale: false, needsInput: false }, 'ready', []],
    ['flow: on older docs', { stale: true, needsInput: false }, 'stale', ['old_docs']],
    ['flow: open questions', { stale: false, needsInput: true }, 'incomplete', ['needs_input']],
    [
      'flow: both, the worse wins and both are told',
      { stale: true, needsInput: true },
      'incomplete',
      ['needs_input', 'old_docs'],
    ],
  ] as const)('%s', (_name, facts, status, reasons) => {
    expect(flowState(facts)).toEqual({ status, reasons });
  });

  const base = {
    sourceFlowId: 'f1',
    slotMissing: false,
    selfCheck: 'passed' as string | null,
    selfCheckOld: false,
    drifted: false,
  };
  it.each([
    ['scenario: passed check of the current version', {}, [], 'ready', []],
    [
      'scenario: a slot without data',
      { slotMissing: true, selfCheck: 'waiting_for_data' },
      [],
      'incomplete',
      ['slot_missing'],
    ],
    ['scenario: failed check', { selfCheck: 'failed' }, [], 'failing', ['self_check_failed']],
    [
      'scenario: target unreachable is a failure',
      { selfCheck: 'target_unreachable' },
      [],
      'failing',
      ['self_check_failed'],
    ],
    ['scenario: never checked', { selfCheck: null }, [], 'unchecked', ['self_check_none']],
    [
      'scenario: check still running has not ended',
      { selfCheck: 'running' },
      [],
      'unchecked',
      ['self_check_none'],
    ],
    [
      'scenario: check of an older version',
      { selfCheckOld: true },
      [],
      'unchecked',
      ['self_check_old'],
    ],
    [
      'scenario: failed check of an older version is not a failure of this one',
      { selfCheck: 'failed', selfCheckOld: true },
      [],
      'unchecked',
      ['self_check_old'],
    ],
    ['scenario: source flow on older docs', {}, ['f1'], 'stale', ['flow_stale']],
    ['scenario: drifted', { drifted: true }, [], 'stale', ['drifted']],
    [
      'scenario: the worst wins, every reason told, heaviest first',
      { selfCheck: 'failed', slotMissing: true, drifted: true },
      ['f1'],
      'failing',
      ['self_check_failed', 'slot_missing', 'flow_stale', 'drifted'],
    ],
  ] as const)('%s', (_name, change, stale, status, reasons) => {
    expect(scenarioState({ ...base, ...change }, new Set(stale))).toEqual({ status, reasons });
  });

  it.each([
    ['composition: nothing wrong', { drifted: false, valid: true }, 'ready', []],
    ['composition: validity not told', { drifted: false, valid: null }, 'ready', []],
    ['composition: a member drifted', { drifted: true, valid: true }, 'stale', ['drifted']],
    ['composition: invalid', { drifted: false, valid: false }, 'incomplete', ['invalid']],
  ] as const)('%s', (_name, facts, status, reasons) => {
    expect(compositionState(facts)).toEqual({ status, reasons });
  });

  it('running is a mark on the row, not a status: the status stays', () => {
    expect(withRunning({ status: 'stale', reasons: ['drifted'] }, true)).toEqual({
      status: 'stale',
      reasons: ['drifted'],
      running: true,
    });
    expect(withRunning({ status: 'ready', reasons: [] }, false)).toEqual({
      status: 'ready',
      reasons: [],
    });
  });

  it('the rules are the work summary’s: the same facts give the same status and reasons', () => {
    const summary = workSummary({
      environments: [],
      flows: [{ id: 'f1', name: 'Flow', stale: true, needsInput: true }],
      scenarios: [
        {
          id: 's1',
          name: 'Scenario',
          sourceFlowId: 'f1',
          slotMissing: true,
          selfCheck: 'failed',
          drifted: true,
        },
      ],
      runs: 0,
    });
    const flow = summary.attention.find((item) => item.kind === 'flow');
    const scenario = summary.attention.find((item) => item.kind === 'scenario');
    expect(flow).toMatchObject(flowState({ stale: true, needsInput: true }));
    expect(scenario).toMatchObject(
      scenarioState(
        {
          sourceFlowId: 'f1',
          slotMissing: true,
          selfCheck: 'failed',
          selfCheckOld: false,
          drifted: true,
        },
        new Set(['f1']),
      ),
    );
  });

  it('the objects the state file names: drifted scenarios by ref, flows on older docs by flow_ids', () => {
    const problems = [
      { code: 'scenario_drifted', ref: { id: 's1' } },
      { code: 'scenario_drifted' },
      { code: 'other', ref: { id: 's2' } },
      { code: 'flows_on_old_docs', flow_ids: ['f1', 'f2'] },
    ];
    expect([...problemRefs(problems, 'scenario_drifted')]).toEqual(['s1']);
    expect([...problemFlowIds(problems, 'flows_on_old_docs')].sort()).toEqual(['f1', 'f2']);
    expect(problemRefs(undefined, 'scenario_drifted').size).toBe(0);
  });

  it('the live operations name the objects they work on, by kind and label', () => {
    const operations = [
      { kind: 'self_check', status: 'running', label: 'Checkout' },
      { kind: 'scenario_generation', status: 'waiting_user', label: 'Cart' },
      { kind: 'self_check', status: 'done', label: 'Old' },
      { kind: 'flow_generation', status: 'running', label: 'Login' },
      { kind: 'self_check', status: 'running' },
    ];
    expect([...liveNames(operations, ['scenario_generation', 'self_check'])].sort()).toEqual([
      'Cart',
      'Checkout',
    ]);
    expect([...liveNames(operations, ['flow_generation'])]).toEqual(['Login']);
  });
});

const PROJECT = SHOP_IDS.project;
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

interface Row {
  readonly id: string;
  readonly name?: string;
  readonly status?: string;
  readonly reasons?: string[];
  readonly running?: boolean;
  readonly docs_id?: string | null;
  readonly source?: string | null;
}

const rowsOf = (text: string, key: string): Row[] =>
  (JSON.parse(text) as Record<string, Row[]>)[key] as Row[];

async function worldRig(
  tools: Parameters<typeof toolRig>[0]['tools'],
  edit: (fake: Fake) => void = () => undefined,
): Promise<ToolRig> {
  return toolRig({
    tools,
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      seedShop(fake.store, { stage: 'scenario' });
      edit(fake);
    },
    clock: createTestClock(Date.parse('2026-11-26T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
  });
}

const requestsOf = (r: ToolRig): string[] =>
  r.fake.calls.map((call) => `${call.method} ${call.path}?${JSON.stringify(call.query)}`);

const OLD_SPEC = '5c2e8a14-7d39-4b60-9f1a-3e6b0d8c4a72';

describe('flows_list with from_panel', () => {
  const edit = (fake: Fake): void => {
    const flows = fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows);
    const [first, second] = flows.list((flow) => flow.project_id === PROJECT);
    flows.update((first as FlowDetail).id, {
      needs_input: [
        {
          kind: 'auth',
          field: 'auth.token',
          definite: false,
          question: 'Which?',
          why: 'Replayed.',
        },
      ] as NonNullable<FlowDetail['needs_input']>,
    });
    flows.update((second as FlowDetail).id, { openapi_spec_id: OLD_SPEC });
  };

  it('gives each row its status and reasons from the list it read', async () => {
    const r = await worldRig([flowsList], edit);
    const result = await r.call('flows_list', { from_panel: true, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    const rows = rowsOf(result.text, 'flows');
    expect(rows.length).toBeGreaterThanOrEqual(2);
    const byStatus: Record<string, string[] | undefined> = Object.fromEntries(
      rows.map((row) => [row.status ?? '', row.reasons]),
    );
    expect(byStatus['incomplete']).toEqual(['needs_input']);
    expect(byStatus['stale']).toEqual(['old_docs']);
    for (const row of rows) {
      expect(['ready', 'stale', 'incomplete']).toContain(row.status);
      expect(row.reasons).toBeDefined();
      expect(row.running).toBeUndefined();
    }
  });

  it('gives each row the docs version it is pinned to and what it was built from, for the panel only', async () => {
    const r = await worldRig([flowsList], (fake) => {
      edit(fake);
      const flows = fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows);
      const [first] = flows.list((flow) => flow.project_id === PROJECT);
      flows.update((first as FlowDetail).id, { generated_by: 'har' });
    });
    const panel = rowsOf(
      (await r.call('flows_list', { from_panel: true, format: 'data' })).text,
      'flows',
    );
    expect(panel.some((row) => row.docs_id === OLD_SPEC)).toBe(true);
    expect(panel.some((row) => row.source === 'har')).toBe(true);
    for (const row of panel) {
      expect(row).toHaveProperty('docs_id');
      expect(row).toHaveProperty('source');
    }
    for (const row of rowsOf((await r.call('flows_list', { format: 'data' })).text, 'flows')) {
      expect(row).not.toHaveProperty('docs_id');
      expect(row).not.toHaveProperty('source');
    }
  });

  it('adds no request: the same requests with and without from_panel', async () => {
    const panel = await worldRig([flowsList], edit);
    await panel.call('flows_list', { from_panel: true, format: 'data' });
    const model = await worldRig([flowsList], edit);
    await model.call('flows_list', { format: 'data' });
    expect(requestsOf(panel)).toEqual(requestsOf(model));
    expect(requestsOf(panel).filter((line) => line.includes('/flows')).length).toBe(1);
  });

  it('leaves the call of the model alone: no status on its rows, the same text view', async () => {
    const r = await worldRig([flowsList], edit);
    const model = await r.call('flows_list', { format: 'data' });
    for (const row of rowsOf(model.text, 'flows')) {
      expect(row).not.toHaveProperty('status');
      expect(row).not.toHaveProperty('reasons');
      expect(row).not.toHaveProperty('running');
    }
    const panelText = await r.call('flows_list', { from_panel: true });
    const modelText = await r.call('flows_list', {});
    expect(panelText.text).toBe(modelText.text);
  });
});

describe('scenario_list with from_panel', () => {
  const edit = (fake: Fake): void => {
    const scenarios = fake.store.collection<ShopScenario>(SHOP_COLLECTIONS.scenarios);
    const [a, b, c] = scenarios.list();
    const check = (status: string, version: number, missing: string[] = []) =>
      ({
        status,
        scenario_version: version,
        execution_ids: [],
        failure: null,
        notes: [],
        missing_slots: missing,
        repairs: [],
        max_repair_rounds: null,
        runs: [],
        started_at: null,
        finished_at: null,
      }) as unknown as ShopScenario['self_check'];
    scenarios.update((a as ShopScenario).id, {
      self_check: check('failed', (a as ShopScenario).current_version),
    });
    scenarios.update((b as ShopScenario).id, { self_check: null });
    scenarios.update((c as ShopScenario).id, {
      self_check: check('passed', (c as ShopScenario).current_version - 1),
    });
  };

  it('gives each row its status and reasons from the list it read', async () => {
    const r = await worldRig([scenarioList], edit);
    const result = await r.call('scenario_list', { from_panel: true, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    const rows = rowsOf(result.text, 'scenarios');
    const reasons = rows.map((row) => `${String(row.status)}:${(row.reasons ?? []).join(',')}`);
    expect(reasons).toContain('failing:self_check_failed');
    expect(reasons).toContain('unchecked:self_check_none');
    expect(reasons).toContain('unchecked:self_check_old');
  });

  it('adds no request and leaves the model’s call alone', async () => {
    const panel = await worldRig([scenarioList], edit);
    await panel.call('scenario_list', { from_panel: true, format: 'data' });
    const model = await worldRig([scenarioList], edit);
    const modelResult = await model.call('scenario_list', { format: 'data' });
    expect(requestsOf(panel)).toEqual(requestsOf(model));
    for (const row of rowsOf(modelResult.text, 'scenarios')) {
      expect(row).not.toHaveProperty('status');
    }
    expect((await panel.call('scenario_list', { from_panel: true })).text).toBe(
      (await model.call('scenario_list', {})).text,
    );
  });
});

describe('scenario_list_compositions with from_panel', () => {
  it('gives each row its item status (`status` is the composition’s own): a member that drifted is stale', async () => {
    const edit = (fake: Fake): void => {
      const compositions = fake.store.collection<ShopComposition>(SHOP_COLLECTIONS.compositions);
      const [only] = compositions.list();
      const composition = only as ShopComposition;
      compositions.update(composition.id, {
        scenarios: composition.scenarios.map((link, index) => ({
          ...link,
          has_drift: index === 0,
        })),
      });
    };
    const r = await worldRig([scenarioListCompositions], edit);
    const result = await r.call('scenario_list_compositions', { from_panel: true, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    const [row] = rowsOf(result.text, 'compositions');
    expect(row).toMatchObject({ status: 'ready', item_status: 'stale', reasons: ['drifted'] });
    const calm = await r.call('scenario_list_compositions', { format: 'data' });
    expect(rowsOf(calm.text, 'compositions')[0]).not.toHaveProperty('reasons');
  });
});

describe('project_get_docs versions with from_panel', () => {
  const edit = (fake: Fake): void => {
    fake.store.collection<StoredSpec>(SHOP_COLLECTIONS.specs).insert({
      id: OLD_SPEC,
      title: 'Shop API',
      version: '2.13.0',
      description: null,
      created_at: '2026-10-01T09:00:00Z',
      endpoints_count: 20,
      is_active: false,
      is_current: false,
      source_url: null,
    });
    const flows = fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows);
    const [first] = flows.list((flow) => flow.project_id === PROJECT);
    flows.update((first as FlowDetail).id, { openapi_spec_id: OLD_SPEC });
  };
  const rig = (e: (fake: Fake) => void): Promise<ToolRig> =>
    toolRig({
      tools: [projectGetDocs],
      world: (fake: Fake) => {
        registerLookupRoutes(fake);
        registerFlowRoutes(fake);
        registerProjectModuleRoutes(fake);
        registerOpenapiReadRoute(fake);
        registerSpecMigrationRoutes(fake);
        registerDeletionRoutes(fake);
        seedShop(fake.store, { stage: 'flows' });
        e(fake);
      },
      clock: createTestClock(Date.parse('2026-11-26T12:00:00Z')),
      env: { LOADCRAFT_LOCALE: 'en' },
      files: BOUND,
    });

  it('counts the flows pinned to each version and marks an older version with flows on it', async () => {
    const r = await rig(edit);
    const result = await r.call('project_get_docs', {
      versions: true,
      from_panel: true,
      format: 'data',
    });
    expect(result.isError, result.text).toBe(false);
    const versions = rowsOf(result.text, 'versions') as (Row & { pinned_flows?: number })[];
    const current = versions.find((row) => row.id === SHOP_WORLD_IDS.spec);
    const old = versions.find((row) => row.id === OLD_SPEC);
    expect(current).toMatchObject({ status: 'ready', reasons: [] });
    expect(old).toMatchObject({ status: 'stale', reasons: ['superseded'], pinned_flows: 1 });
  });

  it('is one read of the flows more than the call of the model, only for the versions list', async () => {
    const panel = await rig(edit);
    await panel.call('project_get_docs', { versions: true, from_panel: true, format: 'data' });
    const model = await rig(edit);
    const modelResult = await model.call('project_get_docs', { versions: true, format: 'data' });
    const extra = requestsOf(panel).filter((line) => !requestsOf(model).includes(line));
    expect(extra.length).toBe(1);
    expect(extra[0]).toContain('/flows');
    for (const row of rowsOf(modelResult.text, 'versions')) {
      expect(row).not.toHaveProperty('status');
      expect(row).not.toHaveProperty('pinned_flows');
    }
    const active = await rig(edit);
    await active.call('project_get_docs', { from_panel: true, format: 'data' });
    expect(requestsOf(active).some((line) => line.includes('/flows'))).toBe(false);
  });

  it('a flows read that fails leaves the versions readable, the counts unknown', async () => {
    const r = await rig(edit);
    r.fake.faults.next('GET', `/api/v1/projects/${PROJECT}/flows`, {
      status: 500,
      body: { detail: 'down' },
    });
    const result = await r.call('project_get_docs', {
      versions: true,
      from_panel: true,
      format: 'data',
    });
    expect(result.isError, result.text).toBe(false);
    for (const row of rowsOf(result.text, 'versions') as (Row & {
      pinned_flows?: number | null;
    })[]) {
      expect(row.pinned_flows).toBeNull();
      expect(row.status).toBe('ready');
    }
  });
});
