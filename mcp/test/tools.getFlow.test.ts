import { describe, expect, it } from 'vitest';

import type { FlowOutline } from '../src/flow/outline.js';
import type { components } from '../src/http/generated/api.js';
import { flowsGet } from '../src/tools/flows/get.js';
import { goldenText, SHOP_IDS } from './golden/index.js';
import { FLOW_COLLECTIONS, registerFlowRoutes } from './fake-backend/routes/flows.js';
import { registerLookupRoutes } from './fake-backend/routes/lookup.js';
import type { Fake } from './fake-backend/server.js';
import { seedShop, SHOP_WORLD_IDS } from './fake-backend/worlds/shop.js';
import { toolRig, type ToolRig } from './helpers/rig.js';

type FlowDetail = components['schemas']['FlowDetail'];

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerFlowRoutes(fake);
  seedShop(fake.store, { stage: 'flows' });
}

async function rig(options: { bound?: boolean; locale?: 'en' | 'pl' } = {}): Promise<ToolRig> {
  return toolRig({
    tools: [flowsGet],
    world,
    env: { LOADCRAFT_LOCALE: options.locale ?? 'pl' },
    files: options.bound === false ? {} : BOUND,
  });
}

interface FlowData {
  readonly project: { readonly id: string };
  readonly outline: FlowOutline;
  readonly questions: readonly { field: string; question: string }[];
}

async function read(
  r: ToolRig,
  args: Record<string, unknown>,
): Promise<{ text: string; data: FlowData; links: readonly { url: string }[] }> {
  const result = await r.call('flows_get', args);
  if (result.isError) throw new Error(`flows_get failed: ${result.text}`);
  const structured = result.outcome as {
    status: string;
    data: FlowData;
    links?: readonly { url: string }[];
  };
  expect(structured.status).toBe('done');
  return { text: result.text, data: structured.data, links: structured.links ?? [] };
}

describe('flows_get', () => {
  it('shows the outline of a flow by name, as the golden text, with its version and link', async () => {
    const r = await rig();
    const { text, data, links } = await read(r, { flow_id: 'zakupy' });
    const golden = goldenText('run1', '04-flows_generate_from_suggestions').split('\n');
    const rows = golden.slice(1, 9);
    expect(text.split('\n').slice(0, 8)).toEqual(rows);
    expect(text).toContain('wersja 1');
    expect(text).toContain(
      `↗ https://app.loadcraft.io/projects/${SHOP_IDS.project}/flows/${SHOP_IDS.flowZakupy}`,
    );
    expect(links).toHaveLength(1);
    expect(data.project).toEqual({ id: SHOP_IDS.project });
    expect(data.outline).toMatchObject({
      flowId: SHOP_IDS.flowZakupy,
      stepCount: 7,
      requestCount: 4,
      pauseCount: 3,
    });
  });

  it('draws the same outline in English', async () => {
    const r = await rig({ locale: 'en' });
    const { text } = await read(r, { flow_id: 'zakupy' });
    expect(text).toContain('zakupy · 7 steps (4 requests · 3 pauses)');
    expect(text).toContain('assumed · form');
    expect(text).toContain('version 1');
  });

  it('puts the questions the generator left under the outline', async () => {
    const r = await rig();
    r.fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows).update(SHOP_IDS.flowZakupy, {
      needs_input: [
        { field: 'auth.token', question: 'Które konto loguje?', why: 'brak danych', kind: 'auth' },
      ] as unknown as NonNullable<FlowDetail['needs_input']>,
    });
    const { text, data } = await read(r, { flow_id: 'zakupy' });
    expect(data.questions).toEqual([
      expect.objectContaining({ field: 'auth.token', question: 'Które konto loguje?' }),
    ]);
    const lines = text.split('\n');
    expect(lines[lines.indexOf('pytanie · auth.token: Które konto loguje?') - 1]).toMatch(
      /✓ 201 · 409$/,
    );
  });

  it('shows a credential warning with its steps and the next step under the outline', async () => {
    const r = await rig();
    r.fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows).update(SHOP_IDS.flowZakupy, {
      needs_input: [
        {
          kind: 'credential_scheme',
          field: 'Checkout',
          steps: ['Checkout'],
          definite: true,
          question: 'Which token?',
          why: 'Add a step calling POST /auth/staff-login.',
        },
        { kind: 'static_credential', field: 'x-api-key', question: 'Which value?', why: '' },
      ] as unknown as NonNullable<FlowDetail['needs_input']>,
    });
    const { text } = await read(r, { flow_id: 'zakupy' });
    const flat = text.replace(/\s+/gu, ' ');
    expect(flat).toMatch(/"Checkout" (will get 401|dostan)/u);
    expect(flat).toContain('POST /auth/staff-login');
    expect(flat).toMatch(/→ [^→]*flows_generate_from_endpoints/u);
    expect(flat).toMatch(/→ [^→]*project_save_env/u);
  });

  // Plugin 5.6: the generator's own sentences ("the token POST /… returns", "Which token should
  // 'list_admin_orders' (GET …) carry") registered POST and the step name as secrets, so the scope cut
  // them out of the whole answer: the method column of the outline and the step the question is about.
  it('keeps the methods of the outline and the steps of a credential question readable', async () => {
    const r = await rig({ locale: 'en' });
    const before = (await read(r, { flow_id: 'zakupy' })).text;
    r.fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows).update(SHOP_IDS.flowZakupy, {
      needs_input: [
        {
          kind: 'credential_scheme',
          field: 'list_admin_orders',
          steps: ['list_admin_orders'],
          question:
            'Which token should \'list_admin_orders\' (GET /api/v2/admin/orders) carry in header Authorization? It carries {{auth_token}} from POST /api/v2/shop/customers/token, and the documentation of security scheme "admin" suggests another source.',
          why: 'Step \'list_admin_orders\' (GET /api/v2/admin/orders) carries {{auth_token}}, the token POST /api/v2/shop/customers/token returns, in header Authorization (security scheme "admin"), and the documentation narrows that token.',
        },
      ] as unknown as NonNullable<FlowDetail['needs_input']>,
    });
    const { text } = await read(r, { flow_id: 'zakupy' });
    expect(text).not.toContain('[redacted]');
    expect(text).toContain('"list_admin_orders"');
    const outline = (body: string): string[] =>
      body.split('\n').filter((line) => /^\s+\d+ /u.test(line));
    expect(outline(text)).toEqual(outline(before));
    expect(outline(text).some((line) => line.includes('POST'))).toBe(true);
  });

  it('keeps a disabled block under its number, as the Outline screen does, and says it does not run', async () => {
    const r = await rig();
    const flows = r.fake.store.collection<FlowDetail>(FLOW_COLLECTIONS.flows);
    const zakupy = flows.get(SHOP_IDS.flowZakupy);
    if (zakupy === undefined) throw new Error('no flow zakupy');
    const blocks = zakupy.blocks.map((block) =>
      block['id'] === 'zakupy-5' ? { ...block, enabled: false } : block,
    );
    flows.update(SHOP_IDS.flowZakupy, { ...zakupy, blocks });
    const listed = r.fake.store
      .collection<FlowDetail>(FLOW_COLLECTIONS.flows)
      .get(SHOP_IDS.flowZakupy);
    expect(listed?.blocks).toHaveLength(7);
    const { text, data } = await read(r, { flow_id: 'zakupy' });
    expect(data.outline.stepCount).toBe(7);
    expect(data.outline.steps.find((step) => step.num === '5')?.disabled).toBe(true);
    expect(text).toContain('zakupy · 7 kroków (4 żądania · 3 pauzy)');
    expect(text).toContain('wyłączony, nie wykonuje się');
  });

  it('names the flows of the project when the name matches none', async () => {
    const r = await rig();
    const result = await r.call('flows_get', { flow_id: 'platnosci' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('platnosci');
    for (const name of ['zakupy', 'przeglądanie', 'konto']) expect(result.text).toContain(name);
  });

  it('asks for a project when the repository is bound to none and none is named', async () => {
    const r = await rig({ bound: false });
    const result = await r.call('flows_get', { flow_id: 'zakupy' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('project_create');
  });

  it('turns 401 into the invalid-token error with its hint', async () => {
    const r = await rig();
    r.fake.faults.next('GET', `/api/v1/projects/${SHOP_WORLD_IDS.project}/flows`, {
      status: 401,
      body: { detail: 'Invalid token' },
    });
    const result = await r.call('flows_get', { flow_id: 'zakupy' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('LoadCraft nie przyjął tokenu API');
  });

  it('refuses a backend without /meta as too old, before it reads the flow', async () => {
    const r = await rig();
    r.fake.faults.next('GET', '/api/v1/meta', { status: 404, body: { detail: 'Not Found' } });
    const result = await r.call('flows_get', { flow_id: 'zakupy' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('starszy');
    expect(r.fake.calls.some((call) => /\/flows\/[0-9a-f-]{36}$/u.test(call.path))).toBe(false);
  });

  it('is read-only and sends nothing but reads', async () => {
    const r = await rig();
    await read(r, { flow_id: 'zakupy' });
    expect(r.fake.calls.every((call) => call.method === 'GET')).toBe(true);
    expect(flowsGet.annotations.readOnlyHint).toBe(true);
  });
});
