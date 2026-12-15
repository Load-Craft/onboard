// `process_get_status` compares the repository's `loadcraft/openapi.json` with the project's active
// OpenAPI documentation in LoadCraft and returns the verdict (`docs`): `same` when the documents are
// equal as JSON, `differs` with the operations (method and path) only one of them has, `unknown` when
// the repository file cannot be read as an OpenAPI document. Without the file nothing is compared and
// nothing more is asked of LoadCraft; a read of the panel (`from_panel`) compares nothing either.

import { describe, expect, it } from 'vitest';

import { compareDocs, operationKeys } from '../../../src/status/docsSync.js';
import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import type { StoredSpec } from '../../fake-backend/routes/setup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { registerOpenapiReadRoute } from '../../fake-backend/routes/suggestions.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop, SHOP_COLLECTIONS, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});
const OLD_COMMIT = 'a41f9c2d83b05e17c6a94f0b2d38e5a1c7f09b46';
const NEW_COMMIT = '7be03d1a95c24f68b0e7d3a1c59f82e460ab1d37';

type Methods = Record<string, Record<string, { operationId: string; summary?: string }>>;

function document(commit: string, paths: Methods): Record<string, unknown> {
  return {
    openapi: '3.0.3',
    info: { title: 'Orders API', version: '1.0.0', 'x-loadcraft-source': { commit } },
    servers: [{ url: 'https://app.example.com' }],
    paths,
  };
}

const ACTIVE = document(OLD_COMMIT, { '/api/orders': { get: { operationId: 'listOrders' } } });
const NEWER = document(NEW_COMMIT, {
  '/api/orders': { get: { operationId: 'listOrders' }, post: { operationId: 'createOrder' } },
  '/api/orders/{id}': { get: { operationId: 'getOrder' } },
});

interface DocsView {
  readonly state: 'same' | 'differs' | 'unknown';
  readonly file: string;
  readonly reason?: string;
  readonly repo?: { readonly operations: number; readonly commit: string | null };
  readonly project?: {
    readonly operations: number;
    readonly commit: string | null;
    readonly version: string;
  };
  readonly onlyInRepo?: { readonly count: number; readonly examples: readonly string[] };
  readonly onlyInProject?: { readonly count: number; readonly examples: readonly string[] };
}

interface Data {
  readonly docs?: DocsView;
  readonly warnings?: readonly { readonly code: string; readonly severity: string }[];
}

function world(stored: Record<string, unknown>) {
  return (fake: Fake): void => {
    registerLookupRoutes(fake);
    registerFlowRoutes(fake);
    registerStatusRoutes(fake);
    registerOpenapiReadRoute(fake);
    seedShop(fake.store, { stage: 'flows' });
    fake.store
      .collection<StoredSpec>(SHOP_COLLECTIONS.specs)
      .update(SHOP_WORLD_IDS.spec, { spec_content: stored, version: '1.0.0' });
  };
}

async function rig(
  repoFile: string | undefined,
  locale: 'en' | 'pl' = 'en',
  stored: Record<string, unknown> = ACTIVE,
): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world: world(stored),
    env: { LOADCRAFT_LOCALE: locale },
    files: {
      'loadcraft/project.json': BOUND,
      ...(repoFile === undefined ? {} : { 'loadcraft/openapi.json': repoFile }),
    },
  });
}

async function read(
  r: ToolRig,
  args: Record<string, unknown> = {},
): Promise<{ text: string; data: Data }> {
  const result = await r.call('process_get_status', args);
  expect(result.isError, result.text).toBe(false);
  return { text: result.text, data: (result.outcome as { data: Data }).data };
}

const openapiReads = (r: ToolRig): number =>
  r.fake.calls.filter(
    (call) => call.method === 'GET' && call.path === `/api/v1/projects/${SHOP_IDS.project}/openapi`,
  ).length;

describe('operations of a document', () => {
  it('are method and path of every operation under paths, sorted', () => {
    expect([...operationKeys(NEWER)]).toEqual([
      'GET /api/orders',
      'GET /api/orders/{id}',
      'POST /api/orders',
    ]);
  });

  it('leave out keys of a path item that are not methods', () => {
    const doc = document(OLD_COMMIT, {
      '/api/orders': { get: { operationId: 'listOrders' } },
    });
    (doc['paths'] as Record<string, Record<string, unknown>>)['/api/orders']!['parameters'] = [];
    expect([...operationKeys(doc)]).toEqual(['GET /api/orders']);
  });
});

describe('compareDocs', () => {
  it('is same for documents equal as JSON, whatever the order of keys', () => {
    const reordered = { paths: ACTIVE['paths'], info: ACTIVE['info'], ...ACTIVE };
    expect(compareDocs(reordered, ACTIVE).state).toBe('same');
  });

  it('names the operations only one side has', () => {
    const verdict = compareDocs(NEWER, ACTIVE);
    expect(verdict).toMatchObject({
      state: 'differs',
      repo: { operations: 3, commit: NEW_COMMIT },
      project: { operations: 1, commit: OLD_COMMIT },
      onlyInRepo: { count: 2, examples: ['GET /api/orders/{id}', 'POST /api/orders'] },
      onlyInProject: { count: 0, examples: [] },
    });
  });

  it('differs with no operation of its own when only the content changed', () => {
    const edited = document(OLD_COMMIT, {
      '/api/orders': { get: { operationId: 'listOrders', summary: 'List orders' } },
    });
    expect(compareDocs(edited, ACTIVE)).toMatchObject({
      state: 'differs',
      onlyInRepo: { count: 0 },
      onlyInProject: { count: 0 },
    });
  });
});

describe('process_get_status: the repository docs against the active docs', () => {
  it('says same when the repository file is the active documentation', async () => {
    const r = await rig(JSON.stringify(ACTIVE));
    const { data } = await read(r);
    expect(data.docs).toMatchObject({
      state: 'same',
      file: 'loadcraft/openapi.json',
      repo: { operations: 1, commit: OLD_COMMIT },
      project: { operations: 1, commit: OLD_COMMIT },
    });
    expect(data.warnings?.map((warning) => warning.code)).not.toContain('docs_differ');
  });

  it('says differs, warns and names project_import_docs when the file is newer', async () => {
    const r = await rig(JSON.stringify(NEWER));
    const { text, data } = await read(r);
    expect(data.docs).toMatchObject({
      state: 'differs',
      repo: { operations: 3, commit: NEW_COMMIT },
      project: { operations: 1, commit: OLD_COMMIT, version: '1.0.0' },
      onlyInRepo: { count: 2, examples: ['GET /api/orders/{id}', 'POST /api/orders'] },
      onlyInProject: { count: 0, examples: [] },
    });
    expect(data.warnings).toContainEqual(
      expect.objectContaining({ code: 'docs_differ', severity: 'warning' }),
    );
    expect(text).toContain('loadcraft/openapi.json');
    expect(text).toContain('project_import_docs');
    expect(text).toContain('POST /api/orders');
  });

  it('says same when LoadCraft keeps the file rewritten into its 3.0 schema form', async () => {
    const file = JSON.stringify(
      document(OLD_COMMIT, {
        '/api/orders': {
          get: {
            operationId: 'listOrders',
            parameters: [
              {
                name: 'status',
                in: 'query',
                schema: { type: 'string', minLength: 1, enum: ['open', 'open'] },
              },
            ],
            responses: {
              '200': {
                description: 'OK',
                content: { 'application/json': { schema: { type: 'object', required: [] } } },
              },
            },
          },
        },
      } as unknown as Methods),
    ).replace('"minLength":1', '"minLength":1.0');
    const stored = document(OLD_COMMIT, {
      '/api/orders': {
        get: {
          operationId: 'listOrders',
          parameters: [
            {
              name: 'status',
              in: 'query',
              schema: { type: 'string', minLength: 1, enum: ['open'] },
            },
          ],
          responses: {
            '200': {
              description: 'OK',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          },
        },
      },
    } as unknown as Methods);
    const r = await rig(file, 'en', stored);
    const { data } = await read(r);
    expect(file).toContain('"minLength":1.0');
    expect(data.docs).toMatchObject({ state: 'same', repo: { operations: 1 } });
    expect(data.warnings?.map((warning) => warning.code)).not.toContain('docs_differ');
  });

  it('tells it in Polish too', async () => {
    const r = await rig(JSON.stringify(NEWER), 'pl');
    const { text } = await read(r);
    expect(text).toContain('project_import_docs');
    expect(text).toMatch(/różni się/u);
  });

  it('says unknown with the reason when the repository file is not JSON', async () => {
    const r = await rig('{ not json');
    const { text, data } = await read(r);
    expect(data.docs).toEqual({
      state: 'unknown',
      file: 'loadcraft/openapi.json',
      reason: 'openapi_not_json',
    });
    expect(data.warnings?.map((warning) => warning.code)).not.toContain('docs_differ');
    expect(text).toContain('loadcraft/openapi.json');
  });

  it('compares nothing and reads no documentation without the repository file', async () => {
    const r = await rig(undefined);
    const { data } = await read(r);
    expect(data.docs).toBeUndefined();
    expect(openapiReads(r)).toBe(0);
  });

  it('compares nothing for a read of the panel', async () => {
    const r = await rig(JSON.stringify(NEWER));
    const { data } = await read(r, { from_panel: true, format: 'data' });
    expect(data.docs).toBeUndefined();
    expect(openapiReads(r)).toBe(0);
  });
});
