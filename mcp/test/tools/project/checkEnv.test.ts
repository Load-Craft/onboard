// `project_check_env`: the connection test of the environments of the bound project from
// LoadCraft's servers, every environment or the one named; a private address (`blocked`) or a host
// that does not answer is a result, not an error.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { projectCheckEnv } from '../../../src/tools/project/checkEnv.js';
import { projectCreate } from '../../../src/tools/project/create.js';
import { projectSaveEnv } from '../../../src/tools/project/saveEnv.js';
import {
  registerApiMapRoute,
  registerConformanceRoute,
} from '../../fake-backend/routes/documentation.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { seedEnvironment } from '../../fake-backend/routes/project.js';
import { registerProjectRoutes } from '../../fake-backend/routes/projects.js';
import { registerSetupRoutes, saveSpecification } from '../../fake-backend/routes/setup.js';
import { registerOpenapiReadRoute } from '../../fake-backend/routes/suggestions.js';
import type { Fake, FakeCall } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, seedShop } from '../../fake-backend/worlds/shop.js';
import { settleClock } from '../../helpers/clock.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';

interface Probe {
  readonly status: string;
  readonly ms?: number;
}

interface CheckedView {
  readonly name: string;
  readonly default: boolean;
  readonly protected: boolean;
  readonly api: Probe;
  readonly frontend?: Probe;
}

interface Environment {
  readonly name: string;
  readonly api: string;
  readonly frontend?: string;
  readonly default?: boolean;
  readonly limit?: readonly number[];
  readonly private_address?: 'instance_allows';
}

const SHOP_ENVIRONMENTS: readonly Environment[] = [
  { name: 'perf', api: 'api.perf.example.com', frontend: 'perf.example.com', default: true },
  { name: 'qa', api: 'api.qa.example.com', frontend: 'qa.example.com', limit: [100, 20] },
  { name: 'dev', api: 'api.dev.example.com', frontend: 'dev.example.com' },
  { name: 'prod', api: 'api.example.com', frontend: 'example.com', limit: [20, 5] },
];

/**
 * A local and a private environment: LoadCraft refuses both addresses. The tools refuse them too
 * unless the call carries the opt-in; with it they are saved, and the backend's probe stays the verdict.
 */
const PRIVATE: readonly Environment[] = [
  {
    name: 'local',
    api: 'http://localhost:8080',
    default: true,
    private_address: 'instance_allows',
  },
  {
    name: 'vpn',
    api: 'http://10.1.2.3',
    frontend: 'https://shop.invalid',
    private_address: 'instance_allows',
  },
];

function worldAt(stage: 'empty' | 'project') {
  return (fake: Fake): void => {
    registerLookupRoutes(fake);
    registerProjectRoutes(fake);
    registerSetupRoutes(fake);
    registerOpenapiReadRoute(fake);
    registerApiMapRoute(fake);
    registerConformanceRoute(fake);
    seedShop(fake.store, { stage });
  };
}

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerProjectRoutes(fake);
  registerSetupRoutes(fake);
  registerOpenapiReadRoute(fake);
  registerApiMapRoute(fake);
  registerConformanceRoute(fake);
  seedShop(fake.store, { stage: 'empty' });
}

const rig = (locale: 'en' | 'pl' = 'en'): Promise<ToolRig> =>
  toolRig({
    tools: [projectCreate, projectSaveEnv, projectCheckEnv],
    world,
    env: { LOADCRAFT_LOCALE: locale },
  });

const settle = (r: ToolRig, call: Promise<RigCallResult>): Promise<RigCallResult> =>
  settleClock(r, call, { limitMs: 120_000 });

/** The project with its environments, as `project_create` and `project_save_env` leave it. */
async function withEnvironments(r: ToolRig, environments: readonly Environment[]): Promise<string> {
  const first = environments.find((item) => item.default === true) ?? environments[0];
  if (first === undefined) throw new Error('no environment');
  const created = await settle(
    r,
    r.call('project_create', {
      name: 'shop',
      environment: {
        name: first.name,
        api: first.api,
        ...(first.frontend === undefined ? {} : { frontend: first.frontend }),
        ...(first.private_address === undefined ? {} : { private_address: first.private_address }),
      },
    }),
  );
  if (created.isError) throw new Error(`project_create failed: ${created.text}`);
  const saved = await settle(r, r.call('project_save_env', { environments }));
  if (saved.isError) throw new Error(`project_save_env failed: ${saved.text}`);
  return (created.outcome as { data: { project: { id: string } } }).data.project.id;
}

async function check(
  r: ToolRig,
  args: Record<string, unknown> = {},
): Promise<{ text: string; environments: readonly CheckedView[] }> {
  const result = await settle(r, r.call('project_check_env', args));
  if (result.isError) throw new Error(`project_check_env failed: ${result.text}`);
  const { data } = result.outcome as { data: { environments: readonly CheckedView[] } };
  return { text: result.text, environments: data.environments };
}

const probes = (calls: readonly FakeCall[]): FakeCall[] =>
  calls.filter((call) => call.path.endsWith('/test-connection'));

const env = (environments: readonly CheckedView[], name: string): CheckedView => {
  const found = environments.find((item) => item.name === name);
  if (found === undefined) throw new Error(`no environment ${name} in the result`);
  return found;
};

function envChecked(r: ToolRig, projectId: string): unknown {
  const state = JSON.parse(
    readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
  ) as {
    process: Record<string, { steps: Record<string, { checks: Record<string, unknown> }> }>;
  };
  return state.process[projectId]?.steps['project']?.checks['env_checked'];
}

describe('project_check_env', () => {
  it('probes every environment of the project once, in the order LoadCraft lists them', async () => {
    const r = await rig();
    await withEnvironments(r, SHOP_ENVIRONMENTS);
    const before = r.fake.calls.length;
    const { environments, text } = await check(r);

    expect(probes(r.fake.calls.slice(before))).toHaveLength(4);
    expect(r.fake.calls.slice(before).filter((call) => call.method !== 'GET')).toEqual(
      probes(r.fake.calls.slice(before)),
    );
    expect(environments.map((item) => [item.name, item.default, item.protected])).toEqual([
      ['perf', true, false],
      ['qa', false, true],
      ['dev', false, false],
      ['prod', false, true],
    ]);
    expect(env(environments, 'perf').api).toEqual({ status: 'ok', ms: 42 });
    expect(env(environments, 'perf').frontend).toEqual({ status: 'ok', ms: 58 });
    expect(text).toContain('connection ok: perf, qa, dev, prod (API and frontend)');
  });

  it('a child of a protected environment that sets nothing itself is shown protected, held to the limit of its parent', async () => {
    const r = await rig();
    const projectId = await withEnvironments(r, SHOP_ENVIRONMENTS);
    const qa = r.fake.store
      .collection<{ id: string; name: string; project_id: string }>(SHOP_COLLECTIONS.environments)
      .list((item) => item.project_id === projectId && item.name === 'qa')[0];
    if (qa === undefined) throw new Error('no qa');
    seedEnvironment(r.fake.store, projectId, {
      id: 'c0ffee00-0000-4000-8000-0000000000c1',
      name: 'qa-child',
      base_url: 'https://api.qa.example.com',
      parent_environment_id: qa.id,
    });
    const { environments } = await check(r, { environment: 'qa-child' });
    expect(env(environments, 'qa-child')).toMatchObject({
      protected: true,
      caps: { maxVu: 100, maxRps: 20 },
    });
  });

  it('called again probes again and writes nothing', async () => {
    const r = await rig();
    await withEnvironments(r, SHOP_ENVIRONMENTS);
    await check(r);
    const before = r.fake.calls.length;
    await check(r);
    const again = r.fake.calls.slice(before);
    expect(probes(again)).toHaveLength(4);
    expect(again.filter((call) => call.method !== 'GET')).toEqual(probes(again));
  });

  it('reports a private address as blocked, not as an error', async () => {
    const r = await rig();
    await withEnvironments(r, PRIVATE);
    const { environments, text } = await check(r);
    expect(env(environments, 'local').api).toEqual({ status: 'blocked' });
    expect(env(environments, 'local').frontend).toBeUndefined();
    expect(env(environments, 'vpn').api).toEqual({ status: 'blocked' });
    expect(env(environments, 'vpn').frontend).toEqual({ status: 'unreachable' });
    // an existing environment keeps its address: the hint sends the user to its settings
    expect(text.replace(/\s+/gu, ' ')).toMatch(
      /environment settings in LoadCraft \(project_save_env [^)]*never changes the address[^)]*\) and call project_check_env again/u,
    );
  });

  it('probes only the environment named', async () => {
    const r = await rig();
    await withEnvironments(r, SHOP_ENVIRONMENTS);
    const before = r.fake.calls.length;
    const { environments } = await check(r, { environment: 'qa' });
    expect(environments.map((item) => item.name)).toEqual(['qa']);
    expect(probes(r.fake.calls.slice(before))).toHaveLength(1);
  });

  it('refuses an environment the project does not have, and probes nothing', async () => {
    const r = await rig();
    await withEnvironments(r, SHOP_ENVIRONMENTS);
    const before = r.fake.calls.length;
    const result = await settle(r, r.call('project_check_env', { environment: 'stage' }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('stage');
    expect(result.text).toContain('perf');
    expect(probes(r.fake.calls.slice(before))).toEqual([]);
  });

  it('without a bound project is the no-project error, and probes nothing', async () => {
    const r = await rig();
    const result = await settle(r, r.call('project_check_env', {}));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('no_project');
    expect(probes(r.fake.calls)).toEqual([]);
  });

  it('writes env_checked into the process: true when every API answers, false otherwise', async () => {
    const ok = await rig();
    const answering = await withEnvironments(ok, SHOP_ENVIRONMENTS);
    await check(ok);
    expect(envChecked(ok, answering)).toMatchObject({ ok: true, by: 'project_check_env' });

    const blocked = await rig();
    const refused = await withEnvironments(blocked, PRIVATE);
    await check(blocked);
    expect(envChecked(blocked, refused)).toMatchObject({ ok: false, by: 'project_check_env' });
  });

  it('a probe where every GET answered 400 leaves env_checked undecided and shows the statuses', async () => {
    const r = await toolRig({
      tools: [projectCreate, projectSaveEnv, projectCheckEnv],
      world: worldAt('project'),
      env: { LOADCRAFT_LOCALE: 'en' },
    });
    const project = await withEnvironments(r, SHOP_ENVIRONMENTS);
    const bad = (method: string, index: number, status: number | null, reason: string) => ({
      classification: 'inconclusive',
      method,
      path: `/items/${String(index)}`,
      http_status: status,
      reason,
    });
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/environments/{environment_id}/conformance',
      {
        status: 200,
        body: {
          base_url: 'https://api.perf.example.com',
          checked_at: '2026-11-22T10:00:00Z',
          inconclusive: [
            ...Array.from({ length: 10 }, (_, i) => bad('GET', i, 400, 'status_400')),
            ...Array.from({ length: 7 }, (_, i) => bad('POST', i, null, 'method_not_probed')),
          ],
          sampled: { probed: 10, not_probed_methods: 7, skipped_param_paths: 14 },
          status: 'complete',
          totals: { exists: 0, inconclusive: 17, missing: 0 },
        },
      },
    );
    const { text } = await check(r);
    expect(text).toContain('inconclusive 10');
    expect(text).toContain('21 unchecked');
    expect(text).toContain('400 ×10');
    expect(envChecked(r, project)).toMatchObject({ ok: null, by: 'project_check_env' });
  });

  it('names the headers the probe sent, counts paths on another host as unchecked and tunes the hint', async () => {
    // a header value the plugin knows nothing about: no secret scope would mask it
    const LEAKED = 'pk-live-4f1c9e';
    const report = (headers: readonly string[]) => ({
      base_url: 'https://api.perf.example.com',
      checked_at: '2026-11-22T10:00:00Z',
      inconclusive: [
        ...Array.from({ length: 10 }, (_, i) => ({
          classification: 'inconclusive',
          method: 'GET',
          path: `/items/${String(i)}`,
          http_status: 400,
          reason: 'status_400',
        })),
        ...Array.from({ length: 7 }, (_, i) => ({
          classification: 'inconclusive',
          method: 'POST',
          path: `/items/${String(i)}`,
          http_status: null,
          reason: 'method_not_probed',
        })),
        ...Array.from({ length: 3 }, (_, i) => ({
          classification: 'inconclusive',
          method: 'GET',
          path: `https://cdn.example.com/a/${String(i)}`,
          http_status: null,
          reason: 'off_host',
        })),
      ],
      sampled: {
        probed: 10,
        not_probed_methods: 7,
        not_probed_off_host: 3,
        skipped_param_paths: 14,
      },
      headers_sent: [...headers],
      status: 'complete',
      totals: { exists: 0, inconclusive: 20, missing: 0 },
    });
    const probe = async (headers: readonly string[]): Promise<string> => {
      const r = await toolRig({
        tools: [projectCreate, projectSaveEnv, projectCheckEnv],
        world: worldAt('project'),
        env: { LOADCRAFT_LOCALE: 'en' },
      });
      await withEnvironments(r, SHOP_ENVIRONMENTS);
      // the default environment has two fixed headers (the backend shows a secret value masked)
      const environments = r.fake.store.collection<{
        id: string;
        name: string;
        default_headers?: Record<string, unknown>;
      }>('environments');
      const perf = environments.list().find((item) => item.name === 'perf');
      if (perf === undefined) throw new Error('no environment perf');
      environments.update(perf.id, {
        default_headers: { 'x-api-key': '«masked»', Accept: 'application/json' },
      });
      r.fake.faults.next(
        'POST',
        '/api/v1/projects/{project_id}/environments/{environment_id}/conformance',
        { status: 200, body: report(headers) },
      );
      return (await check(r)).text.replace(/\s+/gu, ' ');
    };
    // a value in the list (a backend that got it wrong) is never shown: only known header names are
    const sent = await probe(['x-api-key', 'Accept', LEAKED]);
    expect(sent).not.toContain(LEAKED);
    expect(sent).not.toContain('[redacted]');
    expect(sent).toContain('inconclusive 10');
    expect(sent).toContain('24 unchecked (non-GET, path parameters, another host)');
    expect(sent).toContain('headers sent: x-api-key, Accept');
    expect(sent).toMatch(/although headers x-api-key, Accept were sent/u);
    const none = await probe([]);
    expect(none).not.toContain('headers sent:');
    expect(none).toMatch(/no fixed header was sent[^.]*project_save_env/u);
  });

  it('one environment of several answering does not pass the project: ok false, the others named', async () => {
    const r = await rig();
    const project = await withEnvironments(r, SHOP_ENVIRONMENTS);
    // nothing was checked before: qa answers, the other three were never checked
    await check(r, { environment: 'qa' });
    const gate = envChecked(r, project) as { ok: boolean; note?: string; by: string };
    expect(gate).toMatchObject({ ok: false, by: 'project_check_env' });
    expect(gate.note).toContain('perf');
    expect(gate.note).toContain('never checked');
    expect(gate.note).not.toContain('qa');
    // the rest answer one by one: the last one passes the project
    await check(r, { environment: 'perf' });
    await check(r, { environment: 'dev' });
    expect(envChecked(r, project)).toMatchObject({ ok: false });
    await check(r, { environment: 'prod' });
    expect(envChecked(r, project)).toMatchObject({ ok: true });
  });

  it('a test of one environment that does not answer fails the project and names it', async () => {
    const r = await rig();
    const project = await withEnvironments(r, SHOP_ENVIRONMENTS);
    await check(r);
    expect(envChecked(r, project)).toMatchObject({ ok: true, by: 'project_check_env' });
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/environments/{environment_id}/test-connection',
      {
        status: 200,
        body: {
          checked_at: '2026-11-22T10:00:00Z',
          protected: true,
          results: [
            { kind: 'base_url', target: 'https://api.qa.example.com', status: 'unreachable' },
          ],
        },
      },
    );
    const { environments } = await check(r, { environment: 'qa' });
    expect(env(environments, 'qa').api.status).toBe('unreachable');
    const gate = envChecked(r, project) as { ok: boolean; note?: string };
    expect(gate.ok).toBe(false);
    expect(gate.note).toContain('qa');
    expect(gate.note).toContain('unreachable');
    expect(gate.note).not.toContain('example.com');
  });

  describe('views', () => {
    it.each(['en', 'pl'] as const)('every environment answers (%s)', async (locale) => {
      const r = await rig(locale);
      await withEnvironments(r, SHOP_ENVIRONMENTS);
      const { text } = await check(r);
      await expect(text).toMatchFileSnapshot(`__snapshots__/projectCheckEnv.ok.${locale}.txt`);
    });

    it.each(['en', 'pl'] as const)('a private address (%s)', async (locale) => {
      const r = await rig(locale);
      await withEnvironments(r, [
        ...SHOP_ENVIRONMENTS,
        { name: 'local', api: 'http://localhost:8080', private_address: 'instance_allows' },
      ]);
      const { text } = await check(r);
      await expect(text).toMatchFileSnapshot(`__snapshots__/projectCheckEnv.blocked.${locale}.txt`);
    });
  });
});

describe('project_check_env: the fixed headers of the default environment', () => {
  // a header value the plugin never shows: the backend reports names, the view prints names only
  const STALE = 'k-stale-7d21';
  const DOCUMENT = {
    openapi: '3.0.3',
    info: { title: 'Shop', version: '1' },
    paths: {
      '/api/status': { get: { security: [], responses: { '200': { description: 'ok' } } } },
      '/api/orders': {
        get: { security: [{ apiKey: [] }], responses: { '200': { description: 'ok' } } },
      },
      '/api/orders/{id}': {
        get: { security: [{ apiKey: [] }], responses: { '200': { description: 'ok' } } },
      },
    },
    components: {
      securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key' } },
    },
  };

  /** The default environment carries `x-api-key`; the probe answers the documented GETs so. */
  async function probed(orders: number): Promise<{ r: ToolRig; project: string; text: string }> {
    const r = await toolRig({
      tools: [projectCreate, projectSaveEnv, projectCheckEnv],
      world: worldAt('project'),
      env: { LOADCRAFT_LOCALE: 'en' },
    });
    const project = await withEnvironments(r, SHOP_ENVIRONMENTS);
    saveSpecification(r.fake.store, project, DOCUMENT);
    const environments = r.fake.store.collection<{
      id: string;
      name: string;
      default_headers?: Record<string, unknown>;
    }>('environments');
    const perf = environments.list().find((item) => item.name === 'perf');
    if (perf === undefined) throw new Error('no environment perf');
    environments.update(perf.id, { default_headers: { 'x-api-key': '«masked»' } });
    const item = (path: string, status: number) => ({
      classification: status === 400 ? 'inconclusive' : 'exists',
      method: 'GET',
      path,
      http_status: status,
      ...(status === 400 ? { reason: 'status_400' } : {}),
    });
    const answers = [item('/api/status', 200), item('/api/orders', orders)];
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/environments/{environment_id}/conformance',
      {
        status: 200,
        body: {
          base_url: 'https://api.perf.example.com',
          checked_at: '2026-11-22T10:00:00Z',
          exists: answers.filter((answer) => answer.classification === 'exists'),
          inconclusive: answers.filter((answer) => answer.classification === 'inconclusive'),
          sampled: { probed: 2, not_probed_methods: 0, skipped_param_paths: 1 },
          headers_sent: ['x-api-key', STALE],
          status: 'complete',
          totals: {
            exists: answers.filter((answer) => answer.classification === 'exists').length,
            inconclusive: answers.filter((answer) => answer.classification === 'inconclusive')
              .length,
            missing: 0,
          },
        },
      },
    );
    const { text } = await check(r);
    return { r, project, text: text.replace(/\s+/gu, ' ') };
  }

  it('a documented GET that declares the header answered 401: env_header_rejected names the header and the status, never a value', async () => {
    const { r, project, text } = await probed(401);
    expect(text).toContain('env_header_rejected');
    expect(text).toContain('x-api-key');
    expect(text).toContain('GET /api/orders answered 401');
    expect(text).toContain('project_save_env');
    expect(text).not.toContain(STALE);
    expect(text).not.toContain('«masked»');
    const gate = envChecked(r, project) as { ok: boolean; note?: string };
    expect(gate.ok).toBe(false);
    expect(gate.note).toContain('env_header_rejected');
    expect(gate.note).toContain('x-api-key');
    expect(gate.note).toContain('401');
  });

  it('the same GET answered 2xx: the header is accepted and the gate stays green', async () => {
    const { r, project, text } = await probed(200);
    expect(text).toContain('fixed headers x-api-key: accepted (GET /api/orders answered 200)');
    expect(text).not.toContain('env_header_rejected');
    expect(envChecked(r, project)).toMatchObject({ ok: true });
  });

  it('a 400 names no cause (the probe returns no body): unverified, and the gate is undecided', async () => {
    const { r, project, text } = await probed(400);
    expect(text).toContain('fixed headers x-api-key: not verified');
    expect(text).toContain('GET /api/orders answered 400');
    expect(text).not.toContain('env_header_rejected');
    const gate = envChecked(r, project) as { ok: boolean | null; note?: string };
    expect(gate.ok).toBeNull();
    expect(gate.note).toContain('x-api-key');
  });
});

describe('project_check_env: the transitional consent mode', () => {
  it('is written in the transitional consent mode: today’s surface, the catalog’s name, module and log', async () => {
    expect(projectCheckEnv.transitional).toBe(true);
    expect(projectCheckEnv.module).toBe('project');
    expect(projectCheckEnv.catalog.name).toBe('project_check_env');
    expect(projectCheckEnv.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    // the catalog asks for a person: the mark comes from it, as for a module tool
    expect(projectCheckEnv.meta).toEqual({ 'anthropic/requiresUserInteraction': true });
    const r = await rig();
    const project = await withEnvironments(r, SHOP_ENVIRONMENTS);
    await check(r);
    const state = JSON.parse(
      readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
    ) as {
      process: Record<
        string,
        {
          log: {
            tool: string;
            module: string;
            level: number;
            effect: string;
            status: string;
            args: string;
            result: string;
          }[];
        }
      >;
    };
    const entry = (state.process[project]?.log ?? []).find(
      (item) => item.tool === 'project_check_env',
    );
    expect(entry).toMatchObject({
      tool: 'project_check_env',
      module: 'project',
      level: 2,
      effect: 'write',
      status: 'ok',
    });
    expect(entry?.args).toMatch(/^Probe environment /u);
    expect(entry?.result).toMatch(/^reachable: /u);
  });
});
