// The reads of the panel for the endpoints of the API docs and the notes of the project (`from_panel` on
// project_get_endpoints and project_list_notes): the counts by method over all the endpoints, the notes with the
// day they were made, every text through the mask, and no entry in the log or the state. Canaries sit in the
// fields a secret can sit in.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATALOG } from '../../src/catalog.generated.js';
import { projectGetDocs } from '../../src/tools/project/getDocs.js';
import { projectGetEndpoints } from '../../src/tools/project/getEndpoints.js';
import { projectListNotes } from '../../src/tools/project/listNotes.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import { registerProjectModuleRoutes, seedProjectNotes } from '../fake-backend/routes/project.js';
import { registerOpenapiReadRoute } from '../fake-backend/routes/suggestions.js';
import type { Fake } from '../fake-backend/server.js';
import {
  SHOP_COLLECTIONS,
  SHOP_WORLD_IDS,
  seedShop,
  type ShopEndpoint,
} from '../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../golden/index.js';
import { BACKEND_CANARY, SHAPE_CANARY } from '../helpers/canary.js';
import { createTestClock } from '../helpers/clock.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';

const PROJECT = SHOP_IDS.project;
const SPEC = SHOP_WORLD_IDS.spec;
const FILE = 'loadcraft/.cache/state.json';
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const NOTES = [
  {
    id: '6f1d2c3b-4a59-4e68-9d7c-8b0a1f2e3d41',
    text: `Accept the cookie banner first.\nThen log in. Authorization: Bearer ${SHAPE_CANARY}`,
    scope: { kind: 'url_path' as const, url_path: '/checkout' },
    created_at: '2026-11-20T10:00:00Z',
  },
  {
    id: '6f1d2c3b-4a59-4e68-9d7c-8b0a1f2e3d42',
    text: `The form asks for password: ${BACKEND_CANARY} on the next screen.`,
    scope: { kind: 'plan_step' as const, plan_step: 'Log in' },
  },
];

const endpoints = (fake: Fake): ShopEndpoint[] =>
  fake.store.collection<ShopEndpoint>(SHOP_COLLECTIONS.endpoints).list();

async function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [projectGetDocs, projectGetEndpoints, projectListNotes],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerProjectModuleRoutes(fake);
      registerOpenapiReadRoute(fake);
      seedShop(fake.store, { stage: 'project' });
      seedProjectNotes(fake.store, PROJECT, NOTES);
      const [first] = endpoints(fake);
      if (first !== undefined) {
        fake.store.collection(SHOP_COLLECTIONS.endpoints).update(first.id, {
          summary: `Sign in with password: ${BACKEND_CANARY}`,
        });
      }
    },
    clock: createTestClock(Date.parse('2026-12-03T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
  });
}

interface ProcessRows {
  log?: unknown[];
  reads?: unknown[];
  problems?: unknown[];
  ids?: Record<string, unknown>;
}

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

function expectNoStateWrites(r: ToolRig): void {
  for (const process of Object.values(stateOf(r) ?? {})) {
    expect(process.log ?? []).toEqual([]);
    expect(process.reads ?? []).toEqual([]);
    expect(process.problems ?? []).toEqual([]);
    expect(process.ids ?? {}).toEqual({});
  }
  expect(r.fake.calls.filter((call) => WRITE_METHODS.has(call.method))).toEqual([]);
}

function expectNoCanary(text: string): void {
  for (const canary of [BACKEND_CANARY, SHAPE_CANARY]) expect(text, canary).not.toContain(canary);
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

describe('the catalog: from_panel on the endpoints and the notes', () => {
  it.each(['project_get_endpoints', 'project_list_notes'] as const)(
    '%s declares from_panel as an optional boolean of a plain read of level 1',
    (name) => {
      const tool = CATALOG[name];
      expect(tool.class).toBe('read');
      expect(tool.consent.level).toBe(1);
      expect(tool.arguments?.find((argument) => argument.name === 'from_panel')).toMatchObject({
        type: 'boolean',
        default: false,
        from_state: null,
      });
    },
  );
});

describe('project_get_endpoints from the panel', () => {
  it('counts the endpoints by method over all of them and lists them with method, path and tags', async () => {
    const r = await rig();
    const { data } = await panel(r, 'project_get_endpoints', { docs_id: SPEC, limit: 200 });
    const all = endpoints(r.fake);
    const expected: Record<string, number> = {};
    for (const item of all) expected[item.method] = (expected[item.method] ?? 0) + 1;
    expect(data['by_method']).toEqual(expected);
    expect(data['total']).toBe(all.length);
    const listed = data['endpoints'] as { method: string; path: string; tags: string[] }[];
    expect(listed).toHaveLength(all.length);
    expect(typeof listed[0]?.method).toBe('string');
    expect(listed[0]?.path.startsWith('/')).toBe(true);
    expectNoStateWrites(r);
  });

  it('counts by method over what the list is cut from, not over the part it shows', async () => {
    const r = await rig();
    const { data } = await panel(r, 'project_get_endpoints', { docs_id: SPEC, limit: 3 });
    expect((data['endpoints'] as unknown[]).length).toBe(3);
    const counted = Object.values(data['by_method'] as Record<string, number>).reduce(
      (sum, n) => sum + n,
      0,
    );
    expect(counted).toBe(endpoints(r.fake).length);
  });

  it('a call of the model carries no counts by method and still writes its log entry', async () => {
    const r = await rig();
    const result = await r.call('project_get_endpoints', { docs_id: SPEC, format: 'data' });
    const data = JSON.parse(result.text.split('\n')[0] ?? '') as Record<string, unknown>;
    expect(data['by_method']).toBeUndefined();
    await r.call('project_get_endpoints', { docs_id: SPEC });
    const logged = Object.values(stateOf(r) ?? {}).flatMap((process) => process.reads ?? []);
    expect(logged.length, JSON.stringify(stateOf(r))).toBeGreaterThan(0);
  });
});

describe('project_list_notes from the panel', () => {
  it('lists the notes with the time they were made, the text through the mask', async () => {
    const r = await rig();
    const { data, text } = await panel(r, 'project_list_notes');
    expect(data['count']).toBe(2);
    const notes = data['notes'] as { text: string; created_at: string | null }[];
    expect(notes[0]?.created_at).toBe('2026-11-20T10:00:00Z');
    expect(notes[1]?.created_at).toBeNull();
    expect(notes[0]?.text).toContain('Accept the cookie banner first.');
    expect(text).toContain('cookie banner');
    expectNoStateWrites(r);
  });
});
