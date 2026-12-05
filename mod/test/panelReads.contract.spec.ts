// Vitest file (see status.spec.ts for the name). The contract between the reads the panel makes and what the
// server answers: the REAL tools run against the fake backend with the arguments the panel sends
// (`panelReadCall`: `format: "data"`, `from_panel: true`), and the exact answer goes through `parseDataBlock`
// and the reader of its section (`parse` or `keep`). A change in the shape of a server answer, or in what a
// reader expects, fails here and not in a live session.

import { describe, expect, it } from 'vitest';

import { panelReadCall, PANEL_READS } from '../src/data/reads.js';
import {
  EMPTY_DATASETS,
  HIDDEN_CELL,
  PAGE_ROWS,
  datasetsBlock,
  keepCells,
  keepDataset,
  nextPage,
  parseDataset,
  parseDatasets,
} from '../src/panel/datasets.js';
import { flowsBlock, parseFlows, parseSteps } from '../src/panel/flows.js';
import {
  EMPTY_PROFILE_STEPS,
  keepProfileSteps,
  parseProfileSteps,
  profilesBlock,
} from '../src/panel/profiles.js';
import { EMPTY_PANEL_DATA } from '../src/panel/data.js';
import { EMPTY_MEMORY, keepRead, type ProjectMemory } from '../src/panel/memory.js';
import { settingsBlock } from '../src/panel/settings.js';
import {
  EMPTY_SAVED_DETAIL,
  EMPTY_SAVED_EXTRAS,
  keepSavedDetail,
  parseSavedDetail,
  savedBlock,
} from '../src/panel/saved.js';
import {
  EMPTY_RUN_COMPARE,
  keepRunCompare,
  noRunCompare,
  parseRunCompare,
  runsBlock,
} from '../src/panel/runs.js';
import { currentDocsId, docsBlock, parseDocs } from '../src/panel/project.js';
import {
  SECTION_READ_ITEMS,
  datasetRead,
  endpointsRead,
  flowStepsRead,
  profileStepsRead,
  runCompareRead,
  savedDetailRead,
  slotsRead,
  type PanelRead,
} from '../src/panel/reads.js';
import {
  EMPTY_SLOTS,
  keepSlots,
  parseScenarios,
  parseSlots,
  scenariosBlock,
} from '../src/panel/scenarios.js';
import { readFailure } from '../src/data/lists.js';
import { parseDataBlock } from '../src/state/signal.js';
import { flowsGet } from '../../mcp/src/tools/flows/get.js';
import { flowsList } from '../../mcp/src/tools/flows/list.js';
import { processGetStatus } from '../../mcp/src/tools/process/getStatus.js';
import { dataGetDataset } from '../../mcp/src/tools/data/getDataset.js';
import { dataGetSlots } from '../../mcp/src/tools/data/getSlots.js';
import { dataListDatasets } from '../../mcp/src/tools/data/listDatasets.js';
import { projectGet } from '../../mcp/src/tools/project/get.js';
import { projectGetDocs } from '../../mcp/src/tools/project/getDocs.js';
import { projectGetEndpoints } from '../../mcp/src/tools/project/getEndpoints.js';
import { projectGetEnvs } from '../../mcp/src/tools/project/getEnvs.js';
import { projectGetHttpSettings } from '../../mcp/src/tools/project/getHttpSettings.js';
import { projectListNotes } from '../../mcp/src/tools/project/listNotes.js';
import { projectListTeam } from '../../mcp/src/tools/project/listTeam.js';
import { runGetProfiles } from '../../mcp/src/tools/run/getProfiles.js';
import { runGetSaved } from '../../mcp/src/tools/run/getSaved.js';
import { runList } from '../../mcp/src/tools/run/list.js';
import { resultsCompareRuns } from '../../mcp/src/tools/results/compareRuns.js';
import { scenarioList } from '../../mcp/src/tools/scenario/list.js';
import { scenarioListCompositions } from '../../mcp/src/tools/scenario/listCompositions.js';
import { State } from '../../mcp/src/workspace/processState.js';
import type { components } from '../../mcp/src/http/generated/api.js';
import { seedSlotOptions } from '../../mcp/test/fake-backend/routes/data.js';
import { registerAllRoutes } from '../../mcp/test/fake-backend/routes/index.js';
import { seedFeederUsers } from '../../mcp/test/fake-backend/routes/dataWrites.js';
import {
  seedProfiles,
  seedSavedRuns,
  type ProfileBody,
  type SavedRunBody,
} from '../../mcp/test/fake-backend/routes/run.js';
import { seedProjectNotes, seedTeamMember } from '../../mcp/test/fake-backend/routes/project.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopExecution,
  type ShopFeeder,
} from '../../mcp/test/fake-backend/worlds/shop.js';
import { ALL_CANARIES, BACKEND_CANARY, SHAPE_CANARY } from '../../mcp/test/helpers/canary.js';
import { SHOP_IDS } from '../../mcp/test/golden/index.js';
import { seedBaseline } from '../../mcp/test/fake-backend/routes/results.js';
import { seedComparison } from '../../mcp/test/fake-backend/routes/compare.js';
import {
  BASELINE_ESTABLISHED,
  BASELINE_NOT_ESTABLISHED,
  BASELINE_SELF,
  COMPARE_SYNTHETIC,
  OTHER,
  OTHER_HANDLE,
  RUN,
  RUN_HANDLE,
} from '../../mcp/test/tools/results/fixtures.js';
import { seedRunResults } from '../../mcp/test/fake-backend/routes/run.js';
import { runRig } from '../../mcp/test/tools/run/rig.js';
import { createTestClock } from '../../mcp/test/helpers/clock.js';
import { toolRig, type ToolRig } from '../../mcp/test/helpers/rig.js';

type SlotOptions = components['schemas']['SlotOptions'];

const STAMP = '2026-12-02T12:00:00.000Z';
const PROJECT = SHOP_IDS.project;

const slot = (fields: Partial<SlotOptions> & { slot: string }): SlotOptions => ({
  label: null,
  role: 'data',
  columns: [],
  column_specs: [],
  bind_withheld_columns: [],
  never_fabricated_columns: [],
  generated: null,
  generated_rows: null,
  identity_kind: null,
  options: [],
  ...fields,
});

/** The slots the scenario of the world and its composition offer, one of them bound to a data set. */
function plantSlots(fake: Parameters<typeof registerAllRoutes>[0]): void {
  const slots = [
    slot({
      slot: 'search_phrases',
      columns: ['q'],
      options: [
        {
          id: SHOP_WORLD_IDS.feeders.frazy,
          name: 'search phrases',
          rows: 500,
          columns_ok: true,
        },
      ],
    }),
    slot({
      slot: 'order',
      columns: ['quantity'],
      generated: true,
      generated_rows: 50,
    }),
  ];
  seedSlotOptions(fake.store, SHOP_WORLD_IDS.scenarios.zakupy, slots);
  seedSlotOptions(fake.store, SHOP_WORLD_IDS.composition, slots);
  fake.store
    .collection<{ id: string; slot_bindings: Record<string, string> }>('gatling_scenarios')
    .update(SHOP_WORLD_IDS.scenarios.zakupy, {
      slot_bindings: { search_phrases: SHOP_WORLD_IDS.feeders.frazy },
    });
}

/** Two notes of the project: one quotes a credential, one has a first line of its own. */
const NOTES = [
  {
    id: '6f1d2c3b-4a59-4e68-9d7c-8b0a1f2e3d41',
    text: `Accept the cookie banner first.\nThen log in with Authorization: Bearer ${SHAPE_CANARY}`,
    scope: { kind: 'url_path' as const, url_path: '/checkout' },
    created_at: '2026-11-20T10:00:00Z',
  },
  {
    id: '6f1d2c3b-4a59-4e68-9d7c-8b0a1f2e3d42',
    text: `The form asks for password: ${BACKEND_CANARY}`,
    scope: { kind: 'plan_step' as const, plan_step: 'Log in' },
  },
];

const KONTA = SHOP_WORLD_IDS.feeders.konta;
const FRAZY = SHOP_WORLD_IDS.feeders.frazy;
const KONTA_ROWS = 25;

/**
 * Real content for two data sets of the world: accounts with a credential column, a column named like a secret and a
 * cell that quotes a credential (every value a canary somewhere a mask must catch it), and search phrases (used by
 * the scenario of the world, so the consumers read has someone to name).
 */
function plantCells(fake: Parameters<typeof registerAllRoutes>[0]): void {
  const feeders = fake.store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders);
  const accounts = Array.from(
    { length: KONTA_ROWS },
    (_, i) =>
      `user${String(i + 1)}@example.test,Pw${String(i)}-${BACKEND_CANARY},tok${String(i)}-${SHAPE_CANARY},Miasto ${String(i + 1)}`,
  );
  feeders.update(KONTA, {
    content: ['email,password,api_key,city', ...accounts].join('\n'),
    columns: ['email', 'password', 'api_key', 'city'],
    column_semantics: {
      email: 'identity',
      password: 'credential',
      api_key: 'synthetic',
      city: 'synthetic',
    },
    record_count: KONTA_ROWS,
  });
  feeders.update(FRAZY, {
    content: ['q', ...Array.from({ length: 30 }, (_, i) => `fraza ${String(i + 1)}`)].join('\n'),
    record_count: 30,
  });
  seedFeederUsers(fake.store, FRAZY, [
    { id: SHOP_WORLD_IDS.scenarios.zakupy, kind: 'scenario', name: 'zakupy' },
    { id: SHOP_WORLD_IDS.composition, kind: 'composition', name: 'mieszany dzień' },
  ]);
}

async function rig(
  options: {
    stage?: 'flows' | 'data';
    state?: object;
    cells?: boolean;
    profiles?: readonly ProfileBody[];
  } = {},
): Promise<ToolRig> {
  return toolRig({
    tools: [
      dataGetDataset,
      dataListDatasets,
      dataGetSlots,
      scenarioList,
      scenarioListCompositions,
      projectGet,
      projectListTeam,
      runGetProfiles,
      runGetSaved,
      projectGetDocs,
      processGetStatus,
      projectGetEnvs,
      projectGetEndpoints,
      projectListNotes,
      projectGetHttpSettings,
      flowsList,
      flowsGet,
      runList,
      resultsCompareRuns,
    ],
    world: (fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: options.stage ?? 'flows' });
      if (options.stage === 'data') plantSlots(fake);
      if (options.cells === true) plantCells(fake);
      if (options.profiles !== undefined) seedProfiles(fake.store, options.profiles);
      seedTeamMember(fake.store, PROJECT, { id: 'm1', user_id: 'u-owner', role: 'owner' }, true);
      seedProjectNotes(fake.store, PROJECT, NOTES);
    },
    clock: createTestClock(Date.parse(STAMP)),
    env: { LOADCRAFT_LOCALE: 'pl' },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'shop' },
      }),
      ...(options.state === undefined
        ? {}
        : { 'loadcraft/.cache/state.json': JSON.stringify(options.state) }),
    },
  });
}

/** The answer as `$.mcp.call` hands it to the mod: the content blocks of the tool result. */
async function answer(r: ToolRig, item: PanelRead, tail = ''): Promise<unknown> {
  const call = panelReadCall(item.tool, item.args);
  if (call === undefined) throw new Error(`${item.tool} is not a read of the panel`);
  const result = await r.call(call.tool, { ...call.args });
  return {
    content: [{ type: 'text', text: result.text + tail }],
    isError: result.isError,
  };
}

const ITEMS = Object.entries(SECTION_READ_ITEMS).flatMap(([section, items]) =>
  (items ?? []).map((item) => ({ section, item })),
);

describe('the reads of the sections against the real tools', () => {
  it('every tool a section reads is a tool of PANEL_READS', () => {
    for (const { item } of ITEMS) expect(PANEL_READS).toContain(item.tool);
  });

  // The server may add lines after the data (a link, a note that the log entry was not saved).
  const TAILS = [
    '',
    '\n↗ https://app.example.com/page',
    '\nThe entry was not saved.\n↗ https://app.example.com/x',
  ];

  it.each(
    ITEMS.flatMap(({ section, item }) =>
      TAILS.map(
        (tail, at) =>
          [
            `${section}: ${item.tool} ${JSON.stringify(item.args)} (tail ${String(at)})`,
            item,
            tail,
          ] as const,
      ),
    ),
  )('%s is read into usable data', async (_name, read, tail) => {
    const r = await rig();
    const data = parseDataBlock(await answer(r, read, tail));
    expect(data, 'the answer is one JSON value the mod can parse').toBeDefined();
    if (read.parse !== undefined) {
      expect(read.parse(data, STAMP)).toBeDefined();
    } else if (read.keep !== undefined) {
      const memory = keepRead(EMPTY_MEMORY, read.keep, data, STAMP);
      expect(memory.marks[read.keep]?.failed, JSON.stringify(memory.marks)).toBeUndefined();
      expect(memory[read.keep]).toBeDefined();
      // A count of names with no names behind it means the reader did not recognise the server's entries.
      for (const env of memory.envs ?? []) {
        expect(env.headers.length > 0 || env.headerCount === 0, env.name).toBe(true);
        expect(env.variables.length > 0 || env.variableCount === 0, env.name).toBe(true);
      }
      const http = memory.http;
      if (http !== undefined) expect(http.headers.length > 0 || http.headerCount === 0).toBe(true);
    }
  });
});

describe('the names of an environment against the real tool', () => {
  it('headers and variables the server names come out of the reader as names, not as a bare count', async () => {
    const r = await rig();
    r.fake.store
      .collection<{ id: string; default_headers: Record<string, string> }>('environments')
      .update(SHOP_WORLD_IDS.environments.perf, {
        default_headers: { 'x-region': 'a', 'x-channel': 'b' },
      });
    const read = SECTION_READ_ITEMS.envs?.find((item) => item.keep === 'envs');
    if (read === undefined) throw new Error('the envs section has no read of the details');
    const data = parseDataBlock(await answer(r, read));
    const memory = keepRead(EMPTY_MEMORY, 'envs', data, STAMP);
    const perf = memory.envs?.find((env) => env.name === 'perf');
    expect(perf?.headerCount).toBe(2);
    expect(perf?.headers).toEqual(['x-region', 'x-channel']);
    expect(JSON.stringify(memory)).not.toContain('«masked»');
  });
});

describe('the endpoints and the notes of the Project group against the real tools', () => {
  /** The docs the panel reads the versions of, then the endpoints of the current version by its id. */
  async function endpointsMemory(r: ToolRig): Promise<{ memory: ProjectMemory; raw: string }> {
    const docsRead = SECTION_READ_ITEMS.docs?.[0];
    if (docsRead?.parse === undefined) throw new Error('the docs section has no reader');
    const versions = docsRead.parse(parseDataBlock(await answer(r, docsRead)), STAMP);
    if (versions === undefined) throw new Error('the versions did not parse');
    const id = currentDocsId(versions);
    if (id === undefined) throw new Error('no current version with an id');
    const wanted = endpointsRead(id);
    const reply = await answer(r, { ...wanted, keep: 'endpoints' });
    const data = parseDataBlock(reply);
    return {
      memory: keepRead(EMPTY_MEMORY, 'endpoints', data, STAMP),
      raw: JSON.stringify(reply),
    };
  }

  it('project_get_endpoints is read, by the id of the current version, into the counts by method and every endpoint', async () => {
    const r = await rig();
    const { memory } = await endpointsMemory(r);
    const facts = memory.endpoints;
    expect(memory.marks.endpoints?.failed, JSON.stringify(memory.marks)).toBeUndefined();
    expect(facts?.byMethod.length).toBeGreaterThan(0);
    expect(facts?.total).toBe(facts?.byMethod.reduce((sum, entry) => sum + entry.count, 0));
    expect(facts?.items.length).toBeGreaterThan(0);
    for (const item of facts?.items ?? []) expect(item.path.startsWith('/'), item.path).toBe(true);
    // the counts are the backend's: they say as many endpoints as the world has
    const world = r.fake.store.collection(SHOP_COLLECTIONS.endpoints).list().length;
    expect(facts?.total).toBe(world);
  });

  it('the row of the current version draws the counts and, under Enter, the paths the world has', async () => {
    const r = await rig();
    const docsRead = SECTION_READ_ITEMS.docs?.[0];
    const versions = docsRead?.parse?.(parseDataBlock(await answer(r, docsRead)), STAMP);
    const { memory } = await endpointsMemory(r);
    const block = docsBlock(
      versions ?? EMPTY_PANEL_DATA,
      { locale: 'pl', columns: 116, nowMs: Date.parse(STAMP) },
      memory,
    );
    const row = block.rows?.find(
      (item) => item.key === currentDocsId(versions ?? EMPTY_PANEL_DATA),
    );
    const counts = row?.details.find((detail) => detail.label === 'Endpointy')?.value ?? '';
    expect(counts).toMatch(/^(GET|POST)\b.*\d/u);
    const paths = row?.details.slice(row.short ?? 0).map((detail) => detail.value) ?? [];
    expect(paths.some((line) => line.includes('/auth/login'))).toBe(true);
    expect(
      row?.details
        .slice(0, row.short ?? 0)
        .map((detail) => detail.value)
        .join('\n'),
    ).not.toContain('/auth/login');
  });

  it('project_list_notes is read into the count and the first line and day of each note, no secret of the notes', async () => {
    const r = await rig();
    const read = SECTION_READ_ITEMS.settings?.find((item) => item.keep === 'notes');
    if (read === undefined) throw new Error('the settings section has no read of the notes');
    const reply = await answer(r, read);
    const memory = keepRead(EMPTY_MEMORY, 'notes', parseDataBlock(reply), STAMP);
    expect(memory.marks.notes?.failed, JSON.stringify(memory.marks)).toBeUndefined();
    expect(memory.notes?.count).toBe(2);
    // the tool hands a note over as one masked line, so the title is the start of that line
    expect(memory.notes?.notes[0]?.day).toBe('2026-11-20');
    expect(memory.notes?.notes[0]?.title).toMatch(/^Accept the cookie banner first\./u);
    expect(memory.notes?.notes[1]?.day).toBeNull();
    expect(JSON.stringify(memory)).not.toContain(BACKEND_CANARY);
    expect(JSON.stringify(memory)).not.toContain(SHAPE_CANARY);
    expect(JSON.stringify(reply)).not.toContain(BACKEND_CANARY);
    const block = settingsBlock(memory, { locale: 'pl', columns: 116, nowMs: Date.parse(STAMP) });
    expect(block.facts?.find((fact) => fact.label === 'Notatki')?.value).toBe('2');
    expect(block.rows?.[0]?.details.map((detail) => detail.value)).toContain(
      memory.notes?.notes[0]?.title,
    );
  });

  it('the endpoint texts of the world pass through to the memory without a secret', async () => {
    const r = await rig();
    const first = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.endpoints).list()[0];
    if (first === undefined) throw new Error('the world has no endpoint');
    r.fake.store.collection(SHOP_COLLECTIONS.endpoints).update(first.id, {
      summary: `Sign in, password: ${BACKEND_CANARY}`,
    });
    const { memory, raw } = await endpointsMemory(r);
    expect(raw).not.toContain(BACKEND_CANARY);
    expect(JSON.stringify(memory)).not.toContain(BACKEND_CANARY);
  });
});

describe('the flows of the Build group against the real tools', () => {
  const STATE_WORDS = ['gotowy', 'nieaktualny', 'do uzupełnienia', 'błąd', 'niesprawdzony'];

  it('flows_list is read into rows with an id, a name, a status and a docs id the docs versions know', async () => {
    const r = await rig();
    const read = SECTION_READ_ITEMS.flows?.[0];
    if (read === undefined) throw new Error('the flows section has no read');
    const flows = read.parse?.(parseDataBlock(await answer(r, read)), STAMP);
    expect(flows, 'the answer is read into data').toBeDefined();
    expect(flows?.items.length).toBeGreaterThan(0);
    for (const item of flows?.items ?? []) {
      expect(typeof (item as { status?: unknown }).status).toBe('string');
      expect(Array.isArray((item as { reasons?: unknown }).reasons)).toBe(true);
      expect(item).toHaveProperty('id');
    }
    // the docs the rows are pinned to are among the versions the docs read lists
    const docsRead = SECTION_READ_ITEMS.docs?.[0];
    if (docsRead === undefined) throw new Error('the docs section has no read');
    const docs = parseDocs(parseDataBlock(await answer(r, docsRead)), STAMP);
    if (docs === undefined || flows === undefined) throw new Error('no data');
    const versions = new Set(docs.items.map((item) => (item as { key: string }).key));
    const pinned = flows.items
      .map((item) => (item as { docs: string | null }).docs)
      .filter((id): id is string => id !== null);
    expect(pinned.length).toBeGreaterThan(0);
    for (const id of pinned) expect(versions.has(id), id).toBe(true);
    // and the block draws a state word and a version for each of them
    const block = flowsBlock(flows, { locale: 'pl', columns: 116, nowMs: Date.parse(STAMP) }, docs);
    for (const row of block.rows ?? []) {
      const line = row.parts?.map((part) => part.text).join('') ?? row.cells;
      expect(
        STATE_WORDS.some((word) => line.includes(word)),
        line,
      ).toBe(true);
    }
    expect(JSON.stringify(block)).not.toContain('[panel.');
  });

  it('flows_get is read into the steps of the flow, by its id', async () => {
    const r = await rig();
    const read = SECTION_READ_ITEMS.flows?.[0];
    if (read === undefined) throw new Error('the flows section has no read');
    const flows = read.parse?.(parseDataBlock(await answer(r, read)), STAMP);
    const first = flows?.items[0] as { id: string; steps: number } | undefined;
    if (first === undefined) throw new Error('no flow');
    const wanted = flowStepsRead(first.id);
    expect(PANEL_READS).toContain(wanted.tool);
    for (const tail of ['', '\n↗ https://app.example.com/flows/x']) {
      const entry = parseSteps(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
      expect(entry, 'the answer holds the outline').toBeDefined();
      expect(entry?.steps.length).toBeGreaterThan(0);
      expect(entry?.total).toBe(first.steps);
      const request = entry?.steps.find((step) => step.kind === 'request');
      expect(request?.method).toMatch(/^[A-Z]+$/u);
      expect(request?.path?.startsWith('/')).toBe(true);
    }
  });

  it('flows_list and flows_get leave no secret of the project in what is kept', async () => {
    const r = await rig();
    const list = await answer(r, SECTION_READ_ITEMS.flows?.[0] as PanelRead);
    const text = JSON.stringify(parseFlows(parseDataBlock(list), STAMP));
    expect(text).not.toContain('«masked»');
    expect(text).not.toMatch(/Bearer|password|secret/iu);
  });
});

describe('the scenarios of the Build group against the real tools', () => {
  const ZAKUPY = SHOP_WORLD_IDS.scenarios.zakupy;
  /** A self-check view in the shape the state schema defines, written a minute before the panel reads. */
  const STATE = {
    schema: 4,
    selfCheckViews: {
      'sc-0123456789ab': {
        savedAt: new Date(Date.parse(STAMP) - 60_000).toISOString(),
        value: {
          environment: 'perf',
          scenarios: [
            {
              id: ZAKUPY,
              name: 'zakupy',
              status: 'failed',
              phase: 'finished',
              version: 1,
              run: 1,
              steps: [
                {
                  name: 'login',
                  method: 'POST',
                  path: '/login',
                  result: 'ok',
                  http: [200],
                },
                {
                  name: 'pay',
                  method: 'POST',
                  path: '/pay',
                  result: 'failed',
                  http: [403],
                },
              ],
              moreSteps: 0,
              failure: {
                step: 'pay',
                http: 403,
                message: 'HTTP 403 Forbidden',
              },
              runs: [],
              repairs: [],
              repairLimit: 2,
            },
          ],
        },
      },
    },
  };

  const readOf = (key: string): PanelRead => {
    const found = SECTION_READ_ITEMS.scenarios?.find((item) => item.tool === key);
    if (found === undefined) throw new Error(`the scenarios section has no read of ${key}`);
    return found;
  };

  const memoryOf = async (r: ToolRig, tail = ''): Promise<ProjectMemory> => {
    let memory = EMPTY_MEMORY;
    for (const item of SECTION_READ_ITEMS.scenarios ?? []) {
      if (item.keep === undefined) continue;
      memory = keepRead(memory, item.keep, parseDataBlock(await answer(r, item, tail)), STAMP);
    }
    return memory;
  };

  it('the state used here is a valid state file', () => {
    expect(State.safeParse(STATE).error?.issues ?? []).toEqual([]);
  });

  it('scenario_list is read into rows with an id, a name, a status and reasons, with a check', async () => {
    const r = await rig({ stage: 'data' });
    const read = readOf('scenario_list');
    const scenarios = read.parse?.(parseDataBlock(await answer(r, read)), STAMP);
    expect(scenarios, 'the answer is read into data').toBeDefined();
    expect(scenarios?.items.length).toBeGreaterThan(0);
    for (const entry of scenarios?.items ?? []) {
      expect(typeof (entry as { status?: unknown }).status).toBe('string');
      expect(Array.isArray((entry as { reasons?: unknown }).reasons)).toBe(true);
      expect(entry).toHaveProperty('id');
      expect(entry).toHaveProperty('check');
    }
    expect(JSON.stringify(scenarios)).not.toContain('«masked»');
  });

  it('scenario_list_compositions is read into compositions with an id, a lifecycle and an item status', async () => {
    const r = await rig({ stage: 'data' });
    const memory = await memoryOf(r);
    expect(memory.marks.compositions?.failed).toBeUndefined();
    expect(memory.compositions?.length).toBeGreaterThan(0);
    for (const composition of memory.compositions ?? []) {
      expect(composition.key.startsWith('c:')).toBe(true);
      expect(['ready', 'stale', 'incomplete', 'failing', 'unchecked']).toContain(
        composition.status,
      );
      expect(composition.lifecycle).not.toBeNull();
      expect(composition.members).not.toBeNull();
    }
  });

  it('the status with progress is read into the self-check view of the state file, scenario by scenario', async () => {
    const r = await rig({ stage: 'data', state: STATE });
    for (const tail of ['', '\n↗ https://app.example.com/x']) {
      const memory = await memoryOf(r, tail);
      expect(memory.marks.checks?.failed).toBeUndefined();
      const view = memory.checks?.scenarios.find((item) => item.id === ZAKUPY);
      expect(view?.status).toBe('failed');
      expect(view?.steps.map((step) => step.result)).toEqual(['ok', 'failed']);
      expect(view?.failure?.message).toBe('HTTP 403 Forbidden');
      expect(memory.checks?.savedAt).toBe(new Date(Date.parse(STAMP) - 60_000).toISOString());
    }
  });

  it('the status with progress and no view in the state is a read with nothing to show', async () => {
    const r = await rig({ stage: 'data' });
    const memory = await memoryOf(r);
    expect(memory.marks.checks?.failed).toBeUndefined();
    expect(memory.checks?.scenarios).toEqual([]);
  });

  it('data_get_slots is read into the slots of the scenario, by its id, and of a composition', async () => {
    const r = await rig({ stage: 'data' });
    const wanted = slotsRead({ kind: 'scenario', id: ZAKUPY });
    expect(PANEL_READS).toContain(wanted.tool);
    for (const tail of ['', '\n↗ https://app.example.com/data/x']) {
      const entry = parseSlots(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
      expect(entry, 'the answer holds the slots').toBeDefined();
      expect(entry?.known, 'the bindings were read').toBe(true);
      expect(entry?.slots.length).toBeGreaterThan(0);
      for (const slot of entry?.slots ?? []) {
        expect(slot.name).not.toBe('');
        expect(['bound', 'unbound', 'stale']).toContain(slot.state);
      }
    }
    const composition = slotsRead({
      kind: 'composition',
      id: SHOP_WORLD_IDS.composition,
    });
    const entry = parseSlots(parseDataBlock(await answer(r, { ...composition })), STAMP);
    expect(entry?.slots.length).toBeGreaterThan(0);
  });

  it('the block draws what the real tools gave: every scenario with a state word, a data cell and a check cell, and the composition', async () => {
    const r = await rig({ stage: 'data', state: STATE });
    const read = readOf('scenario_list');
    const known = read.parse?.(parseDataBlock(await answer(r, read)), STAMP);
    const memory = await memoryOf(r);
    const entry = parseSlots(
      parseDataBlock(await answer(r, { ...slotsRead({ kind: 'scenario', id: ZAKUPY }) })),
      STAMP,
    );
    if (known === undefined || entry === undefined) throw new Error('no data');
    const slots = keepSlots(EMPTY_SLOTS, ZAKUPY, entry);
    const ctx = {
      locale: 'pl' as const,
      columns: 156,
      nowMs: Date.parse(STAMP),
    };
    const flows = parseFlows(
      parseDataBlock(await answer(r, SECTION_READ_ITEMS.flows?.[0] as PanelRead)),
      STAMP,
    );
    const block = scenariosBlock(known, ctx, flows ?? known, memory, slots);
    expect(block.rows?.length).toBe(known.items.length + (memory.compositions?.length ?? 0));
    const words = ['gotowy', 'nieaktualny', 'do uzupełnienia', 'błąd', 'niesprawdzony'];
    for (const row of block.rows ?? []) {
      const line = row.parts?.map((part) => part.text).join('') ?? row.cells;
      expect(
        words.some((word) => line.includes(word)),
        line,
      ).toBe(true);
    }
    const zakupy = block.rows?.find((row) => row.key === ZAKUPY);
    const line = zakupy?.parts?.map((part) => part.text).join('') ?? '';
    expect(line).toContain('✕ błąd');
    expect(zakupy?.details.map((detail) => detail.label)).toContain('Self-check');
    expect(JSON.stringify(block)).not.toContain('[panel.');
    expect(JSON.stringify(block)).not.toContain('«masked»');
  });

  it('what is kept of the scenarios, compositions, checks and slots has no secret of the project', async () => {
    const r = await rig({ stage: 'data', state: STATE });
    const list = await answer(r, readOf('scenario_list'));
    const parsed = parseScenarios(parseDataBlock(list), STAMP);
    const text = JSON.stringify([parsed, await memoryOf(r)]);
    expect(text).not.toContain('«masked»');
    expect(text).not.toMatch(/Bearer|password|secret/iu);
  });
});

describe('the data sets of the Build group against the real tools', () => {
  const readOf = (tool: string): PanelRead => {
    const found = SECTION_READ_ITEMS.datasets?.find((item) => item.tool === tool);
    if (found === undefined) throw new Error(`the datasets section has no read of ${tool}`);
    return found;
  };

  const fresh = async () => rig({ stage: 'data', cells: true });

  const pageOf = async (
    r: ToolRig,
    id: string,
    page?: { offset: number; rows: number },
    tail = '',
  ) => {
    const wanted = datasetRead(id, page);
    expect(PANEL_READS).toContain(wanted.tool);
    const read = parseDataset(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
    if (read === undefined) throw new Error('data_get_dataset did not read');
    return read;
  };

  it('data_list_datasets is read into rows with an id, a name and counts, and no cell', async () => {
    const r = await fresh();
    const read = readOf('data_list_datasets');
    const sets = read.parse?.(parseDataBlock(await answer(r, read)), STAMP);
    expect(sets, 'the answer is read into data').toBeDefined();
    expect(sets?.items.length).toBeGreaterThanOrEqual(3);
    const konta = sets?.items.find((item) => (item as { id?: string }).id === KONTA);
    expect(konta).toMatchObject({ rows: KONTA_ROWS, columns: 4, secretColumns: 2 });
    for (const entry of sets?.items ?? []) {
      expect(entry).toHaveProperty('name');
      expect(typeof (entry as { rows?: unknown }).rows).toBe('number');
    }
    const text = JSON.stringify(sets);
    expect(text).not.toContain('user1@example.test');
    for (const canary of ALL_CANARIES) expect(text).not.toContain(canary);
  });

  it('data_get_dataset is read into the columns with the secret ones marked, who uses it, and the first page of cells', async () => {
    const r = await fresh();
    for (const tail of ['', '\n↗ https://app.example.com/data/x']) {
      const read = await pageOf(r, KONTA, undefined, tail);
      expect(read.entry.columns).toEqual([
        { name: 'email', hidden: false },
        { name: 'password', hidden: true },
        { name: 'api_key', hidden: true },
        { name: 'city', hidden: false },
      ]);
      expect(read.page?.total).toBe(KONTA_ROWS);
      expect(read.page?.rows).toHaveLength(PAGE_ROWS);
      expect(read.page?.rows[0]).toEqual([
        'user1@example.test',
        HIDDEN_CELL,
        HIDDEN_CELL,
        'Miasto 1',
      ]);
    }
  });

  it('the next page follows the first and ends the rows', async () => {
    const r = await fresh();
    const first = await pageOf(r, KONTA);
    if (first.page === undefined) throw new Error('no page');
    const cells = keepCells(undefined, KONTA, first.page, STAMP);
    const next = nextPage(cells, KONTA);
    expect(next).toEqual({ offset: PAGE_ROWS, rows: PAGE_ROWS });
    const second = await pageOf(r, KONTA, next);
    expect(second.page?.rows).toHaveLength(KONTA_ROWS - PAGE_ROWS);
    expect(second.entry.used, 'a page of rows does not ask for the consumers').toBeNull();
    if (second.page === undefined) throw new Error('no page');
    const whole = keepCells(cells, KONTA, second.page, STAMP);
    expect(whole?.rows).toHaveLength(KONTA_ROWS);
    expect(whole?.rows.at(-1)?.[0]).toBe(`user${String(KONTA_ROWS)}@example.test`);
    expect(nextPage(whole, KONTA)).toBeUndefined();
  });

  it('names who uses a data set: the scenario of the world reads the search phrases', async () => {
    const r = await fresh();
    const read = await pageOf(r, FRAZY);
    expect(read.entry.used).toEqual([
      { kind: 'scenario', name: 'zakupy' },
      { kind: 'composition', name: 'mieszany dzień' },
    ]);
  });

  it('the block draws what the real tools gave: counts, a state word, the columns, the table with the mark', async () => {
    const r = await fresh();
    const list = readOf('data_list_datasets');
    const known = parseDatasets(parseDataBlock(await answer(r, list)), STAMP);
    const read = await pageOf(r, KONTA);
    if (known === undefined || read.page === undefined) throw new Error('no data');
    const details = keepDataset(EMPTY_DATASETS, KONTA, read.entry);
    const cells = keepCells(undefined, KONTA, read.page, STAMP);
    const ctx = { locale: 'pl' as const, columns: 156, nowMs: Date.parse(STAMP) };
    const block = datasetsBlock(known, ctx, details, cells);
    expect(block.rows?.length).toBe(known.items.length);
    const row = block.rows?.find((item) => item.key === KONTA);
    expect(row?.parts?.map((part) => part.text).join('') ?? row?.cells).toMatch(
      /\b25\b.*✓ gotowy/u,
    );
    const lines = row?.details ?? [];
    expect(lines).toContainEqual({
      label: 'Kolumny',
      value: 'email, password (ukryta), api_key (ukryta), city',
    });
    expect(lines.find((line) => line.label === '1')?.value).toMatch(
      /user1@example\.test\s+•••\s+•••\s+Miasto 1/u,
    );
    expect(JSON.stringify(block)).not.toContain('[panel.');
  });

  it('what is kept of the list, the details and the cells has no secret of the data sets, and what a secret column held is nowhere', async () => {
    const r = await fresh();
    const list = readOf('data_list_datasets');
    const known = parseDatasets(parseDataBlock(await answer(r, list)), STAMP);
    const first = await pageOf(r, KONTA);
    const second = await pageOf(r, KONTA, { offset: PAGE_ROWS, rows: PAGE_ROWS });
    if (first.page === undefined || second.page === undefined) throw new Error('no page');
    const cells = keepCells(
      keepCells(undefined, KONTA, first.page, STAMP),
      KONTA,
      second.page,
      STAMP,
    );
    const details = keepDataset(
      keepDataset(EMPTY_DATASETS, KONTA, first.entry),
      KONTA,
      second.entry,
    );
    const kept = JSON.stringify([known, details, cells]);
    for (const canary of ALL_CANARIES) expect(kept).not.toContain(canary);
    expect(kept).not.toContain('Pw0-');
    expect(kept).not.toContain('tok0-');
    // the list and the details are no place for a cell
    expect(JSON.stringify([known, details])).not.toContain('user1@example.test');
  });
});

describe('the traffic profiles of the Run group against the real tools', () => {
  const SMOKE = '5a1b2c3d-0001-4a00-8000-000000000001';
  const DAILY = '5a1b2c3d-0002-4a00-8000-000000000002';
  const OWN = '5a1b2c3d-0003-4a00-8000-000000000003';
  const profile = (
    id: string,
    name: string,
    type: ProfileBody['injection_profile'],
    users: number,
    duration: number,
    over: Partial<ProfileBody> = {},
  ): ProfileBody => ({
    id,
    name,
    description: null,
    injection_profile: type,
    users,
    duration_seconds: duration,
    ramp_duration_seconds: null,
    is_default: false,
    created_at: '2026-11-20T10:00:00Z',
    injection_steps: [],
    ...over,
  });
  const PROFILES: readonly ProfileBody[] = [
    profile(SMOKE, 'Smoke', 'at_once', 5, 60, { is_default: true, description: 'Five users.' }),
    profile(DAILY, 'Daily load', 'ramp', 50, 720, { ramp_duration_seconds: 120 }),
    profile(OWN, 'Own shape', 'custom', 100, 900, {
      ramp_duration_seconds: 120,
      // a nested value (the tool skips it), and a value that quotes a credential
      injection_steps: [
        { type: 'rampUsers', users: 50, duration: 120 },
        { type: 'constantUsersPerSec', users: 50, duration: 600, nested: { skipped: true } },
        { type: 'nothingFor', duration: 30 },
        { type: 'atOnceUsers', users: 200, note: `token=${BACKEND_CANARY}` },
      ],
    }),
  ];
  const fresh = (): Promise<ToolRig> => rig({ profiles: PROFILES });
  const listRead = (): PanelRead => {
    const read = SECTION_READ_ITEMS.profiles?.[0];
    if (read === undefined) throw new Error('the profiles section has no read');
    return read;
  };

  it('run_get_profiles is read into rows with an id, a name, a type, the numbers and the default mark', async () => {
    const r = await fresh();
    const read = listRead();
    for (const tail of ['', '\n↗ https://app.example.com/profiles']) {
      const profiles = read.parse?.(parseDataBlock(await answer(r, read, tail)), STAMP);
      expect(profiles, 'the answer is read into data').toBeDefined();
      expect(profiles?.items).toHaveLength(3);
      expect(profiles?.items[0]).toMatchObject({
        id: SMOKE,
        name: 'Smoke',
        type: 'at_once',
        users: 5,
        durationS: 60,
        rampS: null,
        isDefault: true,
        description: 'Five users.',
      });
      expect(profiles?.items[1]).toMatchObject({ id: DAILY, type: 'ramp', rampS: 120 });
      expect(profiles?.items[2]).toMatchObject({ id: OWN, type: 'custom', isDefault: false });
    }
  });

  it('run_get_profiles with a profile is read into its steps, the plain fields of each, by its id', async () => {
    const r = await fresh();
    const wanted = profileStepsRead(OWN);
    expect(PANEL_READS).toContain(wanted.tool);
    for (const tail of ['', '\n↗ https://app.example.com/profiles/x']) {
      const entry = parseProfileSteps(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
      expect(entry, 'the answer holds the profile').toBeDefined();
      expect(entry?.total).toBe(4);
      expect(entry?.steps[0]).toEqual([
        ['type', 'rampUsers'],
        ['users', 50],
        ['duration', 120],
      ]);
      // a nested value of a step is not read
      expect(JSON.stringify(entry?.steps[1])).not.toContain('nested');
    }
  });

  it('the block draws what the real tools gave: the default mark, the plan in words, the shape and the steps of a custom profile', async () => {
    const r = await fresh();
    const list = listRead();
    const known = list.parse?.(parseDataBlock(await answer(r, list)), STAMP);
    const entry = parseProfileSteps(
      parseDataBlock(await answer(r, { ...profileStepsRead(OWN) })),
      STAMP,
    );
    if (known === undefined || entry === undefined) throw new Error('no data');
    const steps = keepProfileSteps(EMPTY_PROFILE_STEPS, OWN, entry);
    const ctx = { locale: 'pl' as const, columns: 156, nowMs: Date.parse(STAMP) };
    const block = profilesBlock(known, ctx, steps);
    expect(block.summary).toBe('3 profile · domyślny: Smoke');
    const lineOf = (key: string): string => {
      const item = block.rows?.find((row) => row.key === key);
      return item?.parts?.map((part) => part.text).join('') ?? item?.cells ?? '';
    };
    expect(lineOf(SMOKE)).toMatch(/Smoke\s+smoke\s+5\s+—\s+—\s+✓/u);
    expect(lineOf(DAILY)).toMatch(/Daily load\s+ramp\s+50\s+2 min\s+2 min/u);
    expect(lineOf(OWN)).toMatch(/Own shape\s+custom\s+200\s+12 min 30 s\s+2 min/u);
    const details = block.rows?.find((row) => row.key === OWN)?.details ?? [];
    expect(details[0]?.label).toBe('Kształt');
    expect(details.filter((line) => /^\d+$/u.test(line.label)).map((line) => line.value)).toEqual([
      '0→50 użytk. w 2 min',
      '50 użytk./s przez 10 min',
      'pauza 30 s',
      '200 użytk. naraz',
    ]);
    expect(JSON.stringify(block)).not.toContain('[panel.');
  });

  it('what is kept of the list and the steps has no secret of the project', async () => {
    const r = await fresh();
    const list = listRead();
    const known = list.parse?.(parseDataBlock(await answer(r, list)), STAMP);
    const entry = parseProfileSteps(
      parseDataBlock(await answer(r, { ...profileStepsRead(OWN) })),
      STAMP,
    );
    const kept = JSON.stringify([known, entry]);
    for (const canary of ALL_CANARIES) expect(kept).not.toContain(canary);
    expect(kept).not.toContain('«masked»');
  });
});

describe('the saved tests of the Run group against the real tools', () => {
  const ENVS = SHOP_WORLD_IDS.environments;
  const NIGHTLY = '7b1c2d3e-0001-4b00-8000-000000000001';
  const WEEKLY = '7b1c2d3e-0002-4b00-8000-000000000002';
  const FEEDER = SHOP_WORLD_IDS.feeders.frazy;
  const saved = (id: string, name: string, over: Partial<SavedRunBody> = {}): SavedRunBody => ({
    id,
    name,
    project_id: PROJECT,
    scenario_id: SHOP_WORLD_IDS.scenarios.przegladanie,
    composite_id: null,
    environment_id: null,
    workload: { type: 'ramp', vusers: 400, ramp: 60, hold: 300 },
    cron_expression: null,
    schedule_enabled: false,
    paused: false,
    auto_paused: false,
    consecutive_failures: 0,
    last_error: null,
    last_run_at: null,
    next_run_at: null,
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-26T02:05:00Z',
    created_by: null,
    source_execution_id: null,
    target_base_url: null,
    feeder_binding_contracts: [],
    feeder_binding_states: {},
    feeder_bindings: {},
    ...over,
  });
  const SAVED: readonly SavedRunBody[] = [
    saved(NIGHTLY, 'Nightly checkout', {
      environment_id: ENVS.qa,
      cron_expression: '0 2 * * *',
      schedule_enabled: true,
      next_run_at: '2026-12-03T02:00:00Z',
      last_run_at: '2026-12-02T02:00:00Z',
      feeder_binding_states: { search_phrases: 'pinned', order: 'stale' },
      feeder_bindings: { search_phrases: FEEDER },
      // text a third party wrote, with a credential in it
      last_error: `login failed: password=${BACKEND_CANARY}`,
    }),
    saved(WEEKLY, 'Weekly soak', {
      cron_expression: '30 6 * * 1',
      schedule_enabled: true,
      paused: true,
      workload: { type: 'soak', vusers: 200, ramp: 120, hold: 3600 },
    }),
  ];
  const savedRig = () =>
    runRig({
      tools: [runGetSaved, runList],
      locale: 'pl',
      seed: (fake) => {
        seedSavedRuns(fake.store, SAVED);
        // the performance run came from the nightly saved test
        fake.store
          .collection<ShopExecution>(SHOP_COLLECTIONS.executions)
          .update(RUN, { saved_run_name: 'Nightly checkout', source: 'scheduled' });
      },
    });
  const listRead = (): PanelRead => {
    const read = SECTION_READ_ITEMS.tests?.[0];
    if (read === undefined) throw new Error('the tests section has no read');
    return read;
  };

  it('run_get_saved is read into rows with an id, the environment by name with its protection, the load and the schedule', async () => {
    const r = await savedRig();
    for (const tail of ['', '\n↗ https://app.example.com/saved']) {
      const rows = listRead().parse?.(parseDataBlock(await answer(r, listRead(), tail)), STAMP);
      expect(rows, 'the answer is read into data').toBeDefined();
      expect(rows?.items).toHaveLength(2);
      expect(rows?.items[0]).toMatchObject({
        key: NIGHTLY,
        id: NIGHTLY,
        name: 'Nightly checkout',
        environment: { name: 'qa', protected: true, isDefault: false },
        load: { type: 'ramp', vusers: 400, ramp: 60, hold: 300 },
        enabled: true,
        cron: '0 2 * * *',
        paused: false,
      });
      // none chosen is the default environment of the project
      expect(rows?.items[1]).toMatchObject({
        environment: { name: 'perf', protected: false, isDefault: true },
        paused: true,
      });
    }
  });

  it('run_get_saved with a saved test is read into its slots, each with the data set it is bound to', async () => {
    const r = await savedRig();
    const wanted = savedDetailRead(NIGHTLY);
    expect(PANEL_READS).toContain(wanted.tool);
    for (const tail of ['', '\n↗ https://app.example.com/saved/x']) {
      const entry = parseSavedDetail(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
      expect(entry, 'the answer holds the saved test').toBeDefined();
      expect(entry?.slots).toEqual([
        { slot: 'search_phrases', state: 'pinned', datasetId: FEEDER },
        { slot: 'order', state: 'stale', datasetId: null },
      ]);
    }
  });

  it('the block draws what the real tools gave: the schedule in words, the environment, the load, the last run and the slots', async () => {
    const r = await savedRig();
    const known = listRead().parse?.(parseDataBlock(await answer(r, listRead())), STAMP);
    const entry = parseSavedDetail(
      parseDataBlock(await answer(r, { ...savedDetailRead(NIGHTLY) })),
      STAMP,
    );
    const runsRead = SECTION_READ_ITEMS.runs?.[0];
    if (runsRead === undefined) throw new Error('the runs section has no read');
    const runs = runsRead.parse?.(parseDataBlock(await answer(r, runsRead)), STAMP);
    if (known === undefined || entry === undefined || runs === undefined)
      throw new Error('no data');
    const memory = keepSavedDetail(EMPTY_SAVED_DETAIL, NIGHTLY, entry);
    const extras = {
      ...EMPTY_SAVED_EXTRAS,
      runs,
      datasets: {
        stamp: STAMP,
        items: [{ key: FEEDER, id: FEEDER, name: 'search phrases' }],
        more: 0,
      },
    };
    for (const columns of [65, 116, 156]) {
      const ctx = { locale: 'pl' as const, columns, nowMs: Date.parse(STAMP) };
      const block = savedBlock(known, ctx, memory, extras);
      expect(block.state).toBe('rows');
      expect(block.rows?.map((row) => row.key)).toEqual([NIGHTLY, WEEKLY]);
      expect(block.header).toMatch(/^NAZWA\s/u);
      expect(JSON.stringify(block)).not.toContain('[panel.');
    }
    const block = savedBlock(
      known,
      { locale: 'pl', columns: 156, nowMs: Date.parse(STAMP) },
      memory,
      extras,
    );
    expect(block.summary).toBe('2 testy · 2 z harmonogramem');
    const nightly = block.rows?.find((row) => row.key === NIGHTLY);
    expect(nightly?.cells).toMatch(/codziennie 02:00/u);
    expect(nightly?.cells).toMatch(/⚠ qa/u);
    // the run of the nightly saved test is the last run of it
    expect(nightly?.cells).toMatch(/[✓✕] \d+ dn\. temu/u);
    const details = nightly?.details ?? [];
    expect(details.some((line) => line.value.includes('search_phrases → search phrases'))).toBe(
      true,
    );
    expect(details.some((line) => line.value.includes(RUN_HANDLE))).toBe(true);
    expect(block.rows?.find((row) => row.key === WEEKLY)?.cells).toContain(
      '⏸ w poniedziałki 06:30',
    );
  });

  it('what is kept of the list and of the slots has no secret of the project, the error of the scheduler included', async () => {
    const r = await savedRig();
    const known = listRead().parse?.(parseDataBlock(await answer(r, listRead())), STAMP);
    const entry = parseSavedDetail(
      parseDataBlock(await answer(r, { ...savedDetailRead(NIGHTLY) })),
      STAMP,
    );
    const kept = JSON.stringify([known, entry]);
    for (const canary of ALL_CANARIES) expect(kept).not.toContain(canary);
    expect(kept).not.toContain(BACKEND_CANARY.slice(0, 12));
    expect(kept).not.toContain(String.fromCharCode(27));
  });
});

describe('the runs of the Results group against the real tools', () => {
  const readOfRuns = (): PanelRead => {
    const read = SECTION_READ_ITEMS.runs?.[0];
    if (read === undefined) throw new Error('the runs section has no read');
    return read;
  };

  /** The shop world after its runs, with a baseline pinned for the performance run and a comparison seeded. */
  const runsRig = (baseline: Parameters<typeof seedBaseline>[2] = BASELINE_ESTABLISHED) =>
    runRig({
      tools: [runList, resultsCompareRuns],
      locale: 'pl',
      seed: (fake) => {
        seedComparison(fake.store, OTHER, RUN, COMPARE_SYNTHETIC);
        seedBaseline(fake.store, RUN, baseline);
        const result = (id: string, executionId: string, p95: number) => ({
          id,
          execution_id: executionId,
          created_at: '2026-11-21T09:30:00Z',
          total_requests: 10000,
          ok_count: 9950,
          ko_count: 50,
          mean_response_time: 200,
          p95,
          requests_per_second: 20,
        });
        seedRunResults(fake.store, {
          results: [result('r1', RUN, 380), result('r2', OTHER, 410)],
          total: 2,
        });
      },
    });

  it('run_list with the results is read into rows with a handle, a state, a verdict and the p95, and the series', async () => {
    const r = await runsRig();
    for (const tail of ['', '\n↗ https://app.example.com/runs']) {
      const runs = readOfRuns().parse?.(parseDataBlock(await answer(r, readOfRuns(), tail)), STAMP);
      expect(runs, 'the answer is read into data').toBeDefined();
      const keys = runs?.items.map((item) => (item as { key: string }).key) ?? [];
      expect(keys).toContain(RUN_HANDLE);
      expect(keys).toContain(OTHER_HANDLE);
      const perf = runs?.items.find((item) => (item as { key: string }).key === RUN_HANDLE) as
        { status: string; running: boolean; p95Ms: number | null; sla: string | null } | undefined;
      expect(perf?.status).toBe('completed');
      expect(perf?.running).toBe(false);
      expect(typeof perf?.p95Ms).toBe('number');
      expect(runs?.series, 'the series of the pair came with the list').toBeDefined();
    }
  });

  it('results_compare_runs against the baseline is read into the metrics of both runs and the errors', async () => {
    const r = await runsRig();
    const wanted = runCompareRead(RUN_HANDLE);
    expect(PANEL_READS).toContain(wanted.tool);
    for (const tail of ['', '\n↗ https://app.example.com/compare/x']) {
      const entry = parseRunCompare(parseDataBlock(await answer(r, { ...wanted }, tail)), STAMP);
      expect(entry, 'the answer holds the comparison').toBeDefined();
      expect(entry).toMatchObject({ state: 'ok', other: OTHER_HANDLE, baseline: true });
      const p95 = entry?.metrics.find((metric) => metric.key === 'p95');
      expect(p95).toMatchObject({ other: 410, run: 380 });
      expect(p95?.judgement).toBe('better');
      expect(entry?.errors?.common[0]).toMatchObject({ countOther: 4, countRun: 9 });
    }
  });

  it('a run with no baseline, and a run that is the baseline, are answers the panel keeps, by their codes', async () => {
    const none = await runsRig(BASELINE_NOT_ESTABLISHED);
    const noneAnswer = await answer(none, { ...runCompareRead(RUN_HANDLE) });
    expect(parseRunCompare(parseDataBlock(noneAnswer), STAMP)).toBeUndefined();
    expect(readFailure(noneAnswer)).toBe('code:no_baseline');
    const self = await runsRig(BASELINE_SELF);
    expect(readFailure(await answer(self, { ...runCompareRead(RUN_HANDLE) }))).toBe(
      'code:compare_same_run',
    );
  });

  it('the block draws what the real tools gave: the runs by handle, the verdict, the comparison with the baseline and the errors', async () => {
    const r = await runsRig();
    const known = readOfRuns().parse?.(parseDataBlock(await answer(r, readOfRuns())), STAMP);
    const entry = parseRunCompare(
      parseDataBlock(await answer(r, { ...runCompareRead(RUN_HANDLE) })),
      STAMP,
    );
    if (known === undefined || entry === undefined) throw new Error('no data');
    const memory = keepRunCompare(EMPTY_RUN_COMPARE, RUN_HANDLE, entry);
    const extras = { names: new Map<string, string>(), protectedEnvs: new Set<string>() };
    for (const columns of [65, 116, 156]) {
      const ctx = { locale: 'pl' as const, columns, nowMs: Date.parse(STAMP) };
      const block = runsBlock(known, ctx, memory, extras);
      expect(block.state).toBe('rows');
      expect(block.rows?.map((row) => row.key)).toContain(RUN_HANDLE);
      expect(block.header).toMatch(/^RUN\s+SCEN/u);
      expect(JSON.stringify(block)).not.toContain('[panel.');
    }
    const block = runsBlock(
      known,
      { locale: 'pl', columns: 156, nowMs: Date.parse(STAMP) },
      memory,
      extras,
    );
    const details = block.rows?.find((row) => row.key === RUN_HANDLE)?.details ?? [];
    const against = details.find((line) => line.label === 'Wobec bazy');
    expect(against?.value).toMatch(
      new RegExp(`^${OTHER_HANDLE}: p95 −7,3% · błędy [−+]?[\\d,]+ pp$`, 'u'),
    );
    expect(details.find((line) => line.label === 'Czasy')?.value).toContain('p95 380 ms');
    expect(details.some((line) => line.label === 'Błędy')).toBe(true);
    expect(block.summary).toMatch(/runy|runów|run /u);
  });

  it('what is kept of the list and of the comparison has no secret of the project, the errors included', async () => {
    const r = await runsRig();
    const known = readOfRuns().parse?.(parseDataBlock(await answer(r, readOfRuns())), STAMP);
    const entry = parseRunCompare(
      parseDataBlock(await answer(r, { ...runCompareRead(RUN_HANDLE) })),
      STAMP,
    );
    const kept = JSON.stringify([known, entry, noRunCompare(STAMP, 'none')]);
    for (const canary of ALL_CANARIES) expect(kept).not.toContain(canary);
    expect(kept).not.toContain('«masked»');
    expect(kept).not.toContain(String.fromCharCode(27));
  });
});
