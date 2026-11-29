// `project_get` (module project): the profile of the bound project, field by field, with the
// statistics, the setup readiness and the log server on request. Read-only; the cases of the
// analysis and of the card that show it stay with them (test/tools.projectProfile.test.ts).

import { describe, expect, it } from 'vitest';

import { projectGet } from '../../../src/tools/project/get.js';
import type { Fake, FakeCall } from '../../fake-backend/server.js';
import { registerAnalysisReadRoute } from '../../fake-backend/routes/analysis.js';
import {
  registerApiMapRoute,
  registerConformanceRoute,
} from '../../fake-backend/routes/documentation.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerProjectRoutes } from '../../fake-backend/routes/projects.js';
import { registerSetupRoutes, SETUP_PROFILE_DEFAULTS } from '../../fake-backend/routes/setup.js';
import { registerOpenapiReadRoute } from '../../fake-backend/routes/suggestions.js';
import { registerTelemetryRoutes } from '../../fake-backend/routes/telemetry.js';
import { seedSklep, SKLEP_COLLECTIONS } from '../../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../../golden/index.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SKLEP_IDS.project, name: 'sklep' },
  }),
};

/** A profile as an analysis and a person left it: guidance and a description the tool never sets. */
const STORED_PROFILE = {
  ...SETUP_PROFILE_DEFAULTS,
  app_architecture: 'mobile',
  auth_method: 'bearer_jwt',
  auth_token_endpoint: 'POST /auth/login',
  has_pagination: true,
  idp_domains: ['login.example.com'],
  additional_notes: 'orders are paged by 20',
  app_description: { summary: 'a shop with orders' },
  agent_guidance: [{ id: 'g-1', text: 'skip the newsletter popup' }],
};

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const writes = (calls: readonly FakeCall[]): string[] =>
  calls.filter((call) => WRITES.has(call.method)).map((call) => `${call.method} ${call.path}`);

function world(stage: 'empty' | 'project') {
  return (fake: Fake): void => {
    registerLookupRoutes(fake);
    registerProjectRoutes(fake);
    registerSetupRoutes(fake);
    registerOpenapiReadRoute(fake);
    registerApiMapRoute(fake);
    registerConformanceRoute(fake);
    registerFlowRoutes(fake);
    registerAnalysisReadRoute(fake);
    registerTelemetryRoutes(fake);
    seedSklep(fake.store, { stage });
  };
}

function setStoredProfile(r: ToolRig, profile: Record<string, unknown>): void {
  r.fake.store
    .collection<{ id: string; project_profile?: unknown }>(SKLEP_COLLECTIONS.projects)
    .update(SKLEP_IDS.project, { project_profile: profile });
}

async function boundRig(locale: 'en' | 'pl' = 'en'): Promise<ToolRig> {
  const r = await toolRig({
    tools: [projectGet],
    world: world('project'),
    env: { LOADCRAFT_LOCALE: locale },
    files: BOUND,
  });
  setStoredProfile(r, STORED_PROFILE);
  return r;
}

describe('project_get: the catalog entry and the arguments', () => {
  it('is the catalog entry of project_get, implemented', () => {
    expectCatalogEntry(projectGet);
    expect(projectGet.implemented).toBe(true);
  });

  it('refuses an argument the catalog does not have, and makes no request', async () => {
    const r = await boundRig();
    const result = await r.call('project_get', { project: SKLEP_IDS.project });
    expect(result.isError).toBe(true);
    expect(r.fake.calls.filter((call) => call.method === 'GET')).toEqual([]);
    expect(writes(r.fake.calls)).toEqual([]);
  });
});

describe('project_get: the profile under the names project_set_profile takes', () => {
  it('lists the fields and, on request, the statistics, the setup and the log server', async () => {
    const r = await boundRig();
    const result = await r.call('project_get', { include: ['stats', 'setup', 'telemetry'] });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain('profile of project "sklep":');
    expect(result.text).toContain('app_architecture: mobile');
    expect(result.text).toContain('auth_token_endpoint: POST /auth/login');
    expect(result.text).toMatch(/on: [^\n]*has_pagination/u);
    expect(result.text).toMatch(/flows \d+ · runs \d+/u);
    expect(result.text).toContain('setup complete');
    expect(result.text).toMatch(/log server: /u);
    expect(writes(r.fake.calls)).toEqual([]);
  });
});

describe('app_architecture unknown: read, shown and settable', () => {
  it('a stored unknown architecture is read without an error and shown with what it means', async () => {
    const r = await boundRig();
    setStoredProfile(r, { ...STORED_PROFILE, app_architecture: 'unknown' });
    const result = await r.call('project_get', {});
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toMatch(/app_architecture: unknown \(not determined[^)\n]*\)/u);
    const pl = await boundRig('pl');
    setStoredProfile(pl, { ...STORED_PROFILE, app_architecture: 'unknown' });
    expect((await pl.call('project_get', {})).text).toMatch(
      /app_architecture: unknown \(nieustalona[^)\n]*\)/u,
    );
  });
});
