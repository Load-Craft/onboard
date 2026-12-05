// The rig the tests of `project_set_profile` and of the profile warnings share: a bound project with a stored
// profile, the setup routes, the tools that read and set the profile, and the helpers that read the state file.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect } from 'vitest';

import { projectGet } from '../../../src/tools/project/get.js';
import { projectSetProfile } from '../../../src/tools/project/setProfile.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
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
import type { Fake, FakeCall } from '../../fake-backend/server.js';
import { seedShop, SHOP_COLLECTIONS } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { SETUP_TOOLS } from '../../helpers/projectSetup.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';

export const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

/** A profile as an analysis and a person left it: guidance and a description the tool never sets. */
export const STORED_PROFILE = {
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

/** The text with its wrapped lines joined. */
export const flat = (text: string): string => text.replace(/\s+/gu, ' ');

export const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export const writes = (calls: readonly FakeCall[]): string[] =>
  calls.filter((call) => WRITES.has(call.method)).map((call) => `${call.method} ${call.path}`);

export interface StateFile {
  process: Record<
    string,
    {
      problems: { code: string; severity: string; field_paths?: string[] }[];
      log: {
        tool: string;
        status: string;
        undo?: { tool: string; args: Record<string, unknown>; level: number };
      }[];
    }
  >;
}

export function processOf(r: ToolRig, id: string = SHOP_IDS.project): StateFile['process'][string] {
  const state = JSON.parse(
    readFileSync(join(r.workspace, 'loadcraft', '.cache', 'state.json'), 'utf8'),
  ) as StateFile;
  const found = state.process[id];
  if (found === undefined) throw new Error(`no process for ${id}`);
  return found;
}

export const uncertainOf = (r: ToolRig, id?: string): string[] | undefined =>
  processOf(r, id).problems.find((problem) => problem.code === 'profile_fields_uncertain')
    ?.field_paths;

export function storedProfile(r: ToolRig, id: string = SHOP_IDS.project): Record<string, unknown> {
  const project = r.fake.store
    .collection<{ id: string; project_profile?: Record<string, unknown> | null }>(
      SHOP_COLLECTIONS.projects,
    )
    .require(id);
  return project.project_profile ?? {};
}

export function setStoredProfile(r: ToolRig, profile: Record<string, unknown>): void {
  r.fake.store
    .collection<{ id: string; project_profile?: unknown }>(SHOP_COLLECTIONS.projects)
    .update(SHOP_IDS.project, { project_profile: profile });
}

export function world(stage: 'empty' | 'project') {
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
    seedShop(fake.store, { stage });
  };
}

export const TOOLS = [...SETUP_TOOLS, processGetStatus, projectGet, projectSetProfile];

export async function boundRig(locale: 'en' | 'pl' = 'en'): Promise<ToolRig> {
  const r = await toolRig({
    tools: TOOLS,
    world: world('project'),
    elicit: answering(person()),
    env: { LOADCRAFT_LOCALE: locale },
    files: BOUND,
  });
  setStoredProfile(r, STORED_PROFILE);
  return r;
}

export interface CardView {
  readonly consent: 'needed';
  readonly level: number;
  readonly card: {
    readonly n: number;
    readonly changes: readonly { field: string; current: unknown; value: unknown }[];
    readonly unchanged: readonly string[];
  };
  readonly renewed?: string;
}

export async function card(r: ToolRig, fields: Record<string, unknown>): Promise<RigCallResult> {
  const result = await r.call('project_set_profile', { fields });
  expect(result.isError, result.text).toBe(false);
  return result;
}
