// The coverage of module project: the operations of the backend the tests of its tools call on the fake
// backend equal the operations of the module's written tools. Every view of every tool is called once here
// with a minimal world; the requests the fake saw are turned into the catalog's operations.

import { describe, it } from 'vitest';

import { MODULE_INDEX } from '../../../src/tools/_generated/modules.js';
import { seedAreaPrefixes } from '../../fake-backend/routes/documentation.js';
import {
  seedActiveRuns,
  seedActivity,
  seedAsyncSpec,
  seedEndpointExtras,
  seedProjectNotes,
  seedTeamMember,
} from '../../fake-backend/routes/project.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import { seedHttpSettings } from '../../fake-backend/routes/provision.js';
import type { StoredSpec } from '../../fake-backend/routes/setup.js';
import type { Fake } from '../../fake-backend/server.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopEndpoint,
  type ShopTelemetrySource,
} from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { createTestClock } from '../../helpers/clock.js';
import {
  expectModuleCoverage,
  operationOf,
  type UnusedOperations,
} from '../../helpers/moduleClosure.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { toolRig } from '../../helpers/rig.js';
import { PROJECT_DEBTS } from './debts.js';

/** The operations of written tools that no test calls, with why. */
const UNUSED: UnusedOperations = {
  create_project_api_v1_projects_post:
    'project_create creates the project of a new name: called in create.test.ts; this workspace is bound to its project already',
  delete_project_api_v1_projects__project_id__delete:
    'project_delete deletes the projects of a card in one batch request',
  delete_environment_api_v1_projects__project_id__environments__environment_id__delete:
    'project_delete deletes kind project only: no environment',
  delete_agent_guidance_entry_api_v1_projects__project_id__agent_guidance__entry_id__delete:
    'project_delete deletes kind project only: no agent note',
  revoke_api_token_api_v1_auth_api_tokens__token_id__delete:
    'project_delete deletes kind project only: no API token',
  remove_team_member_api_v1_projects__project_id__team__user_id__delete:
    'project_delete deletes kind project only: no team member',
  analyze_project_setup_for_project_api_v1_projects__project_id__setup_analyze_post:
    'project_analyze_setup with documentation: called in analyzeSetup.test.ts; this project is not analysed here',
  get_project_setup_run_api_v1_project_setup_runs__run_id__get:
    'project_analyze_setup polls its run: called in analyzeSetup.test.ts; this project has no run here',
  create_environment_api_v1_projects__project_id__environments_post:
    'project_save_env creates the missing environments: called in saveEnv.test.ts; this project has none to create here',
  set_default_environment_api_v1_projects__project_id__environments__environment_id__set_default_post:
    'project_save_env marks the default environment: called in saveEnv.test.ts; this project has no default change here',
  update_environment_api_v1_projects__project_id__environments__environment_id__put:
    'project_save_env tightens the protection and sets the headers of an existing environment: called in saveEnv.test.ts; this project has none here',
  test_connection_api_v1_projects__project_id__environments__environment_id__test_connection_post:
    'project_check_env probes the environments: called in checkEnv.test.ts; this project has no environment probed here',
  conformance_api_v1_projects__project_id__environments__environment_id__conformance_post:
    'project_check_env checks the documentation on the default environment: called in checkEnv.test.ts; this project has no documentation here',
  apply_setup_api_v1_projects__project_id__setup_apply_post:
    'project_apply_setup with a finished analysis: called in applySetup.test.ts; this project has none',
  auto_provision_api_v1_projects__project_id__setup_auto_provision_post:
    'project_apply_setup provisions only a project without validators or test types; called in applySetup.test.ts',
  upload_project_openapi_api_v1_projects__project_id__openapi_post:
    'project_import_docs sends the document to the file route (openapi/upload); the JSON-body route is catalogued for it, but the tool does not call it',
  upload_project_asyncapi_api_v1_projects__project_id__asyncapi_post:
    'the AsyncAPI routes are catalogued for project_import_docs, which sends OpenAPI documents only; the tool does not call them',
  upload_project_asyncapi_file_api_v1_projects__project_id__asyncapi_upload_post:
    'the AsyncAPI file route is catalogued for project_import_docs, which sends OpenAPI documents only; the tool does not call it',
};

const PROJECT = SHOP_IDS.project;
const SPEC = SHOP_WORLD_IDS.spec;
const OLD_SPEC = '5c2e8a14-7d39-4b60-9f1a-3e6b0d8c4a72';
const ASYNC = '8b1f3d57-2a64-4c90-b7e5-1d9a0c6e4f38';
const ASYNC_OLD = '2f6a9c13-8e47-4d05-a1b3-7c5d0e9f2b64';
const NEW_MEMBER = '9c4a7e10-5b28-4f63-a0d9-1e6b3c8f2a75';
const NOTE = '3f2a9c0b7d4e4a51b8c6d2e1f09a7b34';
const ENV = SHOP_WORLD_IDS.environments.perf;
const DOOMED = '3c9e1a57-8d24-4b6f-a0c3-5e7d2f9b1a64';

function seed(fake: Fake): void {
  seedShop(fake.store, { stage: 'project' });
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
  seedAsyncSpec(fake.store, PROJECT, { id: ASYNC, title: 'Events', version: '1.2.0' });
  seedAsyncSpec(
    fake.store,
    PROJECT,
    { id: ASYNC_OLD, title: 'Events', version: '1.1.0' },
    { is_current: false, is_active: false },
  );
  seedProjectNotes(fake.store, PROJECT, [
    { id: NOTE, text: 'Accept the cookie banner.', scope: { kind: 'url_path', url_path: '/' } },
  ]);
  seedTeamMember(fake.store, PROJECT, { id: 'm1', user_id: 'u1', role: 'owner' }, true);
  seedAreaPrefixes(fake.store, PROJECT, ['/auth']);
  const projects = fake.store.collection<{ id: string; name: string }>(SHOP_COLLECTIONS.projects);
  projects.insert({ ...projects.require(PROJECT), id: DOOMED, name: 'doomed' });
  seedActivity(fake.store, []);
  seedActiveRuns(fake.store, []);
  const login = fake.store
    .collection<ShopEndpoint>(SHOP_COLLECTIONS.endpoints)
    .list()
    .find((item) => item.method === 'POST' && item.path === '/auth/login');
  if (login !== undefined) seedEndpointExtras(fake.store, login.id, { detail: {} });
}

describe('module project: the tests call every operation of the written tools', () => {
  it('equals the operations of the catalog, but those named unused; the debts call none', async () => {
    const r = await toolRig({
      tools: MODULE_INDEX.project,
      world: (fake: Fake) => {
        registerAllRoutes(fake);
        seed(fake);
      },
      clock: createTestClock(Date.parse('2026-11-27T12:00:00Z')),
      env: { LOADCRAFT_LOCALE: 'en' },
      elicit: answering(person()),
      files: {
        'loadcraft/project.json': JSON.stringify({
          schema: 1,
          url: 'https://app.loadcraft.io',
          project: { id: PROJECT, name: 'shop' },
        }),
        'loadcraft/openapi.json': JSON.stringify({
          openapi: '3.0.3',
          info: { title: 'Shop API', version: '2.14.0' },
          paths: { '/status': { get: { operationId: 'get_status_page' } } },
        }),
      },
    });
    const login = r.fake.store
      .collection<ShopEndpoint>(SHOP_COLLECTIONS.endpoints)
      .list()
      .find((item) => item.method === 'POST' && item.path === '/auth/login');
    const calls: [string, Record<string, unknown>][] = [
      ['project_get', {}],
      ['project_get', { include: ['stats', 'setup', 'telemetry'] }],
      ['project_get_envs', {}],
      ['project_get_envs', { env: 'default' }],
      ['project_get_envs', { env: ENV }],
      ['project_get_envs', { env: ENV, effective: true }],
      ['project_get_docs', {}],
      ['project_get_docs', { versions: true }],
      ['project_get_docs', { docs_id: SPEC }],
      ['project_get_docs', { kind: 'asyncapi' }],
      ['project_get_docs', { kind: 'asyncapi', versions: true }],
      ['project_get_docs', { kind: 'asyncapi', docs_id: ASYNC }],
      ['project_get_endpoints', { docs_id: SPEC }],
      ['project_get_endpoints', { docs_id: SPEC, endpoint: login?.id }],
      ['project_get_endpoints', { docs_id: SPEC, endpoint: login?.id, include: ['bindings'] }],
      ['project_get_apimap', {}],
      ['project_list_notes', {}],
      ['project_list_team', {}],
      ['project_list_team', { me: true }],
      ['project_get_http_settings', {}],
      ['project_get_activity', {}],
      ['project_list', {}],
      ['project_list', { query: 'shop' }],
      ['project_update', { description: 'A new description' }],
      ['project_set_active_docs', { docs_id: OLD_SPEC }],
      ['project_set_active_docs', { kind: 'asyncapi', docs_id: ASYNC_OLD }],
      ['project_set_apimap', { prefixes: '/auth,/orders' }],
      ['project_update_note', { note_id: NOTE, text: 'Close the cookie banner.' }],
      // a tool on a consent card: the card, then the yes of the person (one POST, one PUT)
      ...[NEW_MEMBER, NEW_MEMBER].map((id): [string, Record<string, unknown>] => [
        'project_save_member',
        { user_id: id, role: 'viewer' },
      ]),
      ...[NEW_MEMBER, NEW_MEMBER].map((id): [string, Record<string, unknown>] => [
        'project_save_member',
        { user_id: id, role: 'editor' },
      ]),
      // a project other than the bound one: the card, then the yes of the person (one batch request)
      ['project_delete', { ids: DOOMED }],
      ['project_delete', { ids: DOOMED }],
      // the card of the fields, then the yes of the person (one update of the project)
      ['project_set_profile', { fields: { app_architecture: 'ssr' } }],
      ['project_set_profile', { fields: { app_architecture: 'ssr' } }],
      // a document of the project directory: the new version is sent (the file route)
      ['project_import_docs', { openapi: 'loadcraft/openapi.json' }],
    ];
    const run = async (list: readonly (readonly [string, Record<string, unknown>])[]) => {
      for (const [tool, args] of list) {
        const result = await r.call(tool, args);
        if (result.isError) throw new Error(`${tool} ${JSON.stringify(args)}: ${result.text}`);
      }
    };
    await run(calls);
    // the settings of the generated tests: a change (PUT), then a project that has none yet (setup)
    const settings = { base_url: 'https://shop.example.test', protocol: { http2_enabled: true } };
    await run([
      ['project_set_http_settings', settings],
      ['project_set_http_settings', settings],
    ]);
    seedHttpSettings(r.fake.store, PROJECT, {}, { missing: true });
    // a log server, then its disconnection: the card, and the yes of the person
    const telemetry = r.fake.store.collection<ShopTelemetrySource>(SHOP_COLLECTIONS.telemetry);
    if (telemetry.get(PROJECT) === undefined) {
      telemetry.insert({
        id: PROJECT,
        kind: 'mcp',
        label: 'logs',
        url: 'https://logs.example.test/mcp',
        enabled_tools: [],
      });
    }
    await run([
      ['project_disconnect_telemetry', {}],
      ['project_disconnect_telemetry', {}],
    ]);
    // the same log server connected again: its probe, then the save of the source
    await run([
      ['project_connect_telemetry', { label: 'logs', url: 'https://logs.example.test/mcp' }],
    ]);
    await run([
      ['project_set_http_settings', settings],
      ['project_set_http_settings', settings],
    ]);
    const called = new Set(
      r.fake.calls
        .map((call) => operationOf('project', call.method, call.path))
        .filter((id): id is string => id !== undefined),
    );
    expectModuleCoverage('project', called, PROJECT_DEBTS, UNUSED);
  });
});
