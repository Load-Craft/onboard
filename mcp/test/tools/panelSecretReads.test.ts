// The reads of the panel that handle secrets (`from_panel` on project_get_envs, project_get_http_settings,
// data_list_datasets, data_get_dataset, plus project_get and project_list_team): the data and the text of such a
// call are panel-safe (an address masked, authentication as a state, names of headers, cells through the mask,
// secret columns hidden), and the call writes nothing. Canaries sit in every field a secret can sit in.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATALOG } from '../../src/catalog.generated.js';
import { dataGetDataset } from '../../src/tools/data/getDataset.js';
import { dataListDatasets } from '../../src/tools/data/listDatasets.js';
import { projectGet } from '../../src/tools/project/get.js';
import { projectGetEnvs } from '../../src/tools/project/getEnvs.js';
import { projectGetHttpSettings } from '../../src/tools/project/getHttpSettings.js';
import { projectListTeam } from '../../src/tools/project/listTeam.js';
import { registerAnalysisReadRoute } from '../fake-backend/routes/analysis.js';
import { registerDataRoutes } from '../fake-backend/routes/data.js';
import { registerDataWriteRoutes } from '../fake-backend/routes/dataWrites.js';
import {
  registerApiMapRoute,
  registerConformanceRoute,
} from '../fake-backend/routes/documentation.js';
import { registerFlowRoutes } from '../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import { registerProjectModuleRoutes, seedTeamMember } from '../fake-backend/routes/project.js';
import { registerProjectRoutes } from '../fake-backend/routes/projects.js';
import {
  gatlingProjectBody,
  registerProvisionRoutes,
  seedHttpSettings,
} from '../fake-backend/routes/provision.js';
import { registerSetupRoutes } from '../fake-backend/routes/setup.js';
import { registerOpenapiReadRoute } from '../fake-backend/routes/suggestions.js';
import { registerTelemetryRoutes } from '../fake-backend/routes/telemetry.js';
import type { Fake } from '../fake-backend/server.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopFeeder,
} from '../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../golden/index.js';
import { ALL_CANARIES, BACKEND_CANARY, HEADER_CANARY, SHAPE_CANARY } from '../helpers/canary.js';
import { createTestClock } from '../helpers/clock.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';

const PROJECT = SHOP_IDS.project;
const ENVS = SHOP_WORLD_IDS.environments;
const DATASET = SHOP_WORLD_IDS.feeders.konta;
const FILE = 'loadcraft/.cache/state.json';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

/** An address with credentials, a path with a token, a query and a fragment. */
const DIRTY_BASE = `https://svc:${BACKEND_CANARY}@api.perf.example.com:8443/v1/${HEADER_CANARY}?token=${SHAPE_CANARY}#${BACKEND_CANARY}`;
const DIRTY_UI = `https://ui:${HEADER_CANARY}@perf.example.com/app?key=${BACKEND_CANARY}`;

function secrets(fake: Fake): void {
  // an environment whose every field carries a secret
  fake.store.collection(SHOP_COLLECTIONS.environments).update(ENVS.perf, {
    base_url: DIRTY_BASE,
    frontend_url: DIRTY_UI,
    proxy_url: `http://px:${BACKEND_CANARY}@proxy.internal.example:3128`,
    default_headers: { 'x-api-key': HEADER_CANARY, 'x-tenant': `Bearer ${SHAPE_CANARY}` },
    variables: { api_secret: BACKEND_CANARY },
    auth_type: 'bearer',
    auth_config: { token: SHAPE_CANARY },
  });
  // an environment of the same kind of authentication with nothing set, and one with none
  fake.store.collection(SHOP_COLLECTIONS.environments).update(ENVS.dev, {
    auth_type: 'bearer',
    auth_config: { token: '' },
  });
  // the HTTP settings of the project
  seedHttpSettings(fake.store, PROJECT, {
    base_url: DIRTY_BASE,
    default_headers: { authorization: `Bearer ${SHAPE_CANARY}`, 'x-api-key': HEADER_CANARY },
    protocol_config: {
      ...gatlingProjectBody(PROJECT, true).protocol_config,
      request_timeout_ms: 60000,
      max_connections_per_host: 20,
      user_agent_header: `agent password: ${BACKEND_CANARY}`,
      warm_up_url: `https://warm.example.com/?token=${HEADER_CANARY}`,
      proxy_host: 'proxy.internal.example',
      proxy_port: 3128,
      proxy_type: 'http',
      proxy_username: 'svc-user',
      proxy_password: BACKEND_CANARY,
    },
  });
  // a dataset: a secret column, a column named like one, a cell that quotes a secret, a name with a credential
  const rows = [
    `a1@example.test,Pw-${BACKEND_CANARY},tok-${SHAPE_CANARY},note Authorization: Bearer ${SHAPE_CANARY}`,
    `a2@example.test,Pw2-${BACKEND_CANARY},tok2-${SHAPE_CANARY},quotes Pw-${BACKEND_CANARY} here`,
  ];
  fake.store.collection<ShopFeeder>(SHOP_COLLECTIONS.feeders).update(DATASET, {
    name: `konta password: ${BACKEND_CANARY}`,
    content: ['email,password,api key,notes', ...rows].join('\n'),
    columns: ['email', 'password', 'api key', 'notes'],
    column_semantics: {
      email: 'identity',
      password: 'credential',
      'api key': 'synthetic',
      notes: 'synthetic',
    },
    record_count: 2,
  });
  // the members of the team and the profile of the project
  seedTeamMember(fake.store, PROJECT, { id: 'm1', user_id: 'u-owner', role: 'owner' }, true);
  fake.store
    .collection<{ id: string; project_profile?: unknown; description?: string | null }>(
      SHOP_COLLECTIONS.projects,
    )
    .update(PROJECT, {
      description: `shop password: ${BACKEND_CANARY}`,
      project_profile: {
        app_architecture: 'mobile',
        additional_notes: `notes Authorization: Bearer ${SHAPE_CANARY}`,
      },
    });
}

async function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [
      projectGetEnvs,
      projectGetHttpSettings,
      dataListDatasets,
      dataGetDataset,
      projectGet,
      projectListTeam,
    ],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerProjectRoutes(fake);
      registerProjectModuleRoutes(fake);
      registerProvisionRoutes(fake);
      registerSetupRoutes(fake);
      registerOpenapiReadRoute(fake);
      registerApiMapRoute(fake);
      registerConformanceRoute(fake);
      registerFlowRoutes(fake);
      registerAnalysisReadRoute(fake);
      registerTelemetryRoutes(fake);
      registerDataRoutes(fake);
      registerDataWriteRoutes(fake);
      seedShop(fake.store, { stage: 'data' });
      secrets(fake);
    },
    clock: createTestClock(Date.parse('2026-12-02T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
  });
}

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

interface ProcessRows {
  log?: unknown[];
  reads?: unknown[];
  problems?: unknown[];
  ids?: { env_id?: string };
}

/** The state file as written, or undefined when the call wrote none. */
function stateOf(r: ToolRig): Record<string, ProcessRows> | undefined {
  try {
    const parsed = JSON.parse(readFileSync(join(r.workspace, FILE), 'utf8')) as {
      process?: Record<string, ProcessRows>;
    };
    return parsed.process ?? {};
  } catch {
    return undefined;
  }
}

/** A panel read leaves no entry, no warning and no id in the state, and sends no write to the backend. */
function expectNoStateWrites(r: ToolRig): void {
  for (const process of Object.values(stateOf(r) ?? {})) {
    expect(process.log ?? []).toEqual([]);
    expect(process.reads ?? []).toEqual([]);
    expect(process.problems ?? []).toEqual([]);
    expect(process.ids?.env_id).toBeUndefined();
  }
  expect(r.fake.calls.filter((call) => WRITE_METHODS.has(call.method))).toEqual([]);
}

/** Nothing of any canary, in whole or by its distinctive part, in any text the call returned. */
function expectNoCanary(text: string): void {
  for (const canary of [...ALL_CANARIES, 'proxy.internal.example', 'svc-user', 'x-tenant-value']) {
    expect(text, canary).not.toContain(canary);
  }
  expect(text).not.toContain('Bearer shp');
}

async function panel(r: ToolRig, tool: string, args: Record<string, unknown> = {}) {
  const data = await r.call(tool, { ...args, from_panel: true, format: 'data' });
  expect(data.isError, data.text).toBe(false);
  const text = await r.call(tool, { ...args, from_panel: true });
  expect(text.isError, text.text).toBe(false);
  expectNoCanary(data.text);
  expectNoCanary(text.text);
  return {
    data: JSON.parse(data.text.split('\n')[0] ?? '') as Record<string, unknown>,
    text: text.text,
  };
}

describe('the catalog: from_panel on the reads that handle secrets', () => {
  it.each([
    'project_get',
    'project_list_team',
    'project_get_envs',
    'project_get_http_settings',
    'data_list_datasets',
    'data_get_dataset',
  ] as const)('%s declares from_panel as an optional boolean, false by default', (name) => {
    const tool = CATALOG[name];
    expect(tool.arguments?.find((argument) => argument.name === 'from_panel')).toMatchObject({
      type: 'boolean',
      default: false,
      from_state: null,
    });
    // it changes neither the consent level nor whether the tool may be allowed up front
    expect(tool.consent.level).toBe(1);
  });
});

describe('project_get_envs from the panel', () => {
  it('shows the address masked, the authentication as a state and the names of the headers only', async () => {
    const r = await rig();
    const { data, text } = await panel(r, 'project_get_envs');
    const environments = data['environments'] as Record<string, unknown>[];
    const perf = environments.find((env) => env['id'] === ENVS.perf);
    const dev = environments.find((env) => env['id'] === ENVS.dev);
    expect(perf).toMatchObject({
      base_url: 'https://***.example.com:8443',
      frontend_url: 'https://***.example.com',
      proxy: true,
      auth: { type: 'bearer', keys: [], state: 'set' },
      headers: [{ name: 'x-api-key' }, { name: 'x-tenant' }],
      header_count: 2,
      variables: [{ name: 'api_secret' }],
    });
    expect(dev?.['auth']).toEqual({ type: 'bearer', keys: [], state: 'missing' });
    expect(text).toContain('https://***.example.com:8443');
    expectNoStateWrites(r);
  });

  it('the effective view of one environment is masked the same way', async () => {
    const r = await rig();
    const { data } = await panel(r, 'project_get_envs', { env: ENVS.perf, effective: true });
    const [only] = data['environments'] as Record<string, unknown>[];
    expect(only).toMatchObject({
      base_url: 'https://***.example.com:8443',
      auth: { type: 'bearer', keys: [], state: 'set' },
    });
    expectNoStateWrites(r);
  });

  it('an environment with no authentication says none, not missing', async () => {
    const r = await rig();
    r.fake.store.collection(SHOP_COLLECTIONS.environments).update(ENVS.dev, {
      auth_type: 'none',
      auth_config: {},
    });
    const { data } = await panel(r, 'project_get_envs', { env: ENVS.dev });
    const [only] = data['environments'] as { auth: unknown }[];
    expect(only?.auth).toEqual({ type: 'none', keys: [], state: 'none' });
  });

  it('a call of the model keeps the address and the names of the settings it always had', async () => {
    const r = await rig();
    const result = await r.call('project_get_envs', { format: 'data' });
    const data = JSON.parse(result.text) as { environments: Record<string, unknown>[] };
    const perf = data.environments.find((env) => env['id'] === ENVS.perf);
    expect(perf?.['auth']).toEqual({ type: 'bearer', keys: ['token'] });
    expect(String(perf?.['base_url'])).toContain('api.perf.example.com');
    expectNoCanary(result.text);
  });
});

describe('project_get_http_settings from the panel', () => {
  it('shows numbers, the masked address and the names of the headers, and no text of the project', async () => {
    const r = await rig();
    const { data, text } = await panel(r, 'project_get_http_settings');
    expect(data).toMatchObject({
      base_url: 'https://***.example.com:8443',
      headers: ['authorization', 'x-api-key'],
      header_count: 2,
      protocol: {
        request_timeout_ms: 60000,
        max_connections_per_host: 20,
        user_agent: null,
        warm_up_url: null,
        proxy: { type: 'http', port: 3128 },
      },
    });
    expect(text).toContain('https://***.example.com:8443');
    expectNoStateWrites(r);
  });
});

describe('data_list_datasets and data_get_dataset from the panel', () => {
  it('the list carries metadata only, through the mask', async () => {
    const r = await rig();
    const { data } = await panel(r, 'data_list_datasets');
    const first = (
      data['datasets'] as { id: string; rows: number; columns: { name: string }[] }[]
    ).find((dataset) => dataset.id === DATASET);
    expect(typeof first?.rows).toBe('number');
    expect(first?.columns.map((column) => column.name)).toEqual([
      'email',
      'password',
      'api key',
      'notes',
    ]);
    expectNoStateWrites(r);
  });

  it('the rows: every cell through the mask, the columns of secrets hidden whole, and the secrets of a cell never quoted', async () => {
    const r = await rig();
    const { data, text } = await panel(r, 'data_get_dataset', {
      dataset_id: DATASET,
      include: ['rows', 'consumers'],
      rows: 10,
    });
    const preview = data['preview'] as {
      columns: string[];
      hidden_columns: string[];
      cells: string[][];
    };
    // a column named with a space ("api key") is a secret column as well as `api_key`
    expect(preview.columns).toEqual(['email', 'notes']);
    expect(preview.hidden_columns).toEqual(['password', 'api key']);
    expect(preview.cells).toHaveLength(2);
    expect(preview.cells[0]?.[0]).toBe('a1@example.test');
    expect(text).toContain('a1@example.test');
    expectNoStateWrites(r);
  });

  it('the state names no dataset id it did not hold, and the model’s call is the only one that logs', async () => {
    const r = await rig();
    await r.call('data_get_dataset', { dataset_id: DATASET, include: ['rows'] });
    const modelLog = Object.values(stateOf(r) ?? {}).flatMap((process) => process.reads ?? []);
    expect(modelLog.length).toBeGreaterThan(0);
    const clean = await rig();
    await clean.call('data_get_dataset', {
      dataset_id: DATASET,
      include: ['rows'],
      from_panel: true,
    });
    expectNoStateWrites(clean);
  });
});

describe('project_get and project_list_team from the panel', () => {
  it('project_get shows the profile through the mask and writes nothing', async () => {
    const r = await rig();
    const { text } = await panel(r, 'project_get', { include: ['stats', 'setup', 'telemetry'] });
    expect(text).toContain('mobile');
    expectNoStateWrites(r);
  });

  it('project_list_team with me shows the role and the permissions and writes nothing', async () => {
    const r = await rig();
    const { data } = await panel(r, 'project_list_team', { me: true });
    expect(data).toMatchObject({ mode: 'me', me: { role: 'owner' } });
    expectNoStateWrites(r);
  });
});

describe('the canary suite over every panel read at once', () => {
  it('no canary in any result, log line or file of the workspace', async () => {
    const r = await rig();
    for (const [tool, args] of [
      ['project_get_envs', {}],
      ['project_get_envs', { env: 'default', effective: true }],
      ['project_get_http_settings', {}],
      ['data_list_datasets', {}],
      ['data_get_dataset', { dataset_id: DATASET, include: ['rows', 'consumers'] }],
      ['project_get', { include: ['stats', 'setup', 'telemetry'] }],
      ['project_list_team', { me: true }],
    ] as const) {
      for (const format of ['data', 'text'] as const) {
        const result = await r.call(tool, {
          ...args,
          from_panel: true,
          ...(format === 'data' ? { format } : {}),
        });
        expect(result.isError, `${tool}: ${result.text}`).toBe(false);
        expectNoCanary(result.text);
      }
    }
    expectNoStateWrites(r);
    r.assertClean();
  });
});
