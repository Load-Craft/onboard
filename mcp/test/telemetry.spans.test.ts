// The spans of the development build: one `lc.tool` for every call, a child `lc.http` for each request
// it makes (the route template, never the address), `lc.consent` for the question the person was asked
// and what they answered, `lc.poll` for the wait for an operation. And the rule above all of them: a
// failure of the telemetry never reaches the tool.

import type { ExportResult } from '@opentelemetry/core';
import type { ReadableSpan, SpanExporter } from '@opentelemetry/sdk-trace-base';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { confirmOnce } from '../src/consent/ask.js';
import { ToolError } from '../src/errors.js';
import { defineTool, type Tool } from '../src/registry.js';
import { observeWait, routeTemplate } from '../src/telemetry/observe.js';
import { ALL_TOOLS } from '../src/tools/index.js';
import { registerAllRoutes } from './fake-backend/routes/index.js';
import { seedShop } from './fake-backend/worlds/shop.js';
import { SHOP_IDS } from './golden/index.js';
import { answering, person } from './helpers/consentPerson.js';
import { createTestClock } from './helpers/clock.js';
import { toolRig, type ToolRig } from './helpers/rig.js';
import { createSink, type ExportedSpan, type TelemetrySink } from './helpers/telemetrySink.js';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

async function shopRig(telemetry?: boolean | TelemetrySink): Promise<ToolRig> {
  return toolRig({
    tools: ALL_TOOLS,
    ...(telemetry === undefined ? {} : { telemetry }),
    clock: createTestClock(Date.parse('2026-11-22T11:00:00Z')),
    files: BOUND,
    world: (fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: 'executed' });
    },
  });
}

const named = (spans: readonly ExportedSpan[], name: string): ExportedSpan[] =>
  spans.filter((span) => span.name === name);

/** A tool that asks the person before it does anything. */
const PROBE: Tool = defineTool({
  name: 'probe_consent',
  title: 'Probe',
  description: 'A tool that asks the person.',
  input: z.strictObject({}),
  annotations: {},
  asks: true,
  run: (ctx) => {
    confirmOnce(ctx, 'card-1', 'Go on?', new ToolError('consent_refused', { message: 'no' }));
    return Promise.resolve({ status: 'done' as const, data: {} });
  },
  render: () => 'done',
});

describe('lc.tool and lc.http', () => {
  it('a call is one lc.tool span with the module and consent level of the catalog, and the masked arguments', async () => {
    const r = await shopRig(true);
    const result = await r.call('process_get_status', { detail: 'flows' });
    expect(result.isError, result.text).toBe(false);
    const spans = (await r.telemetry?.spans()) ?? [];
    const [tool, ...more] = named(spans, 'lc.tool');
    expect(more).toEqual([]);
    expect(tool?.attributes).toMatchObject({
      'lc.tool.name': 'process_get_status',
      'lc.tool.catalog': 'process_get_status',
      'lc.module': 'process',
      'lc.consent.level': 1,
      'lc.effect': 'read',
      'lc.outcome': 'done',
      'lc.consent.card': 'none',
      'lc.demo': false,
      'lc.from_panel': false,
      'lc.args': 'detail=flows',
    });
    expect(tool?.resource).toMatchObject({
      'service.name': 'loadcraft-plugin',
      'deployment.environment': 'dev',
    });
    expect(tool?.scope.name).toBe('loadcraft-plugin');
  });

  it('every request is an lc.http child of the call, with the route template and the status, and no address', async () => {
    const r = await shopRig(true);
    await r.call('process_get_status', {});
    const spans = (await r.telemetry?.spans()) ?? [];
    const [tool] = named(spans, 'lc.tool');
    const requests = named(spans, 'lc.http');
    expect(requests.length).toBeGreaterThan(1);
    for (const request of requests) {
      expect(request.parentSpanId, request.attributes['http.route'] as string).toBe(tool?.spanId);
      expect(request.traceId).toBe(tool?.traceId);
      expect(request.attributes['http.request.method']).toMatch(/^[A-Z]+$/u);
      expect(request.attributes['http.response.status_code']).toBe(200);
      const route = String(request.attributes['http.route']);
      expect(route).toMatch(/^\/api\/v1\/[a-z0-9_/{}-]+$/u);
      expect(route).not.toContain(SHOP_IDS.project);
      expect(Object.keys(request.attributes).sort()).toEqual(
        [
          'http.request.method',
          'http.response.status_code',
          'http.route',
          'lc.http.compat_check',
          ...(request.attributes['lc.http.response_bytes'] === undefined
            ? []
            : ['lc.http.response_bytes']),
        ].sort(),
      );
    }
    expect(requests.some((request) => request.attributes['lc.http.compat_check'] === true)).toBe(
      true,
    );
    expect(requests.some((request) => String(request.attributes['http.route']).includes('{'))).toBe(
      true,
    );
  });

  it('a refused call is an lc.tool span with the code of the refusal and no message', async () => {
    const r = await shopRig(true);
    const result = await r.call('process_wait', { operation: 'nonsense' });
    expect(result.isError).toBe(true);
    const spans = (await r.telemetry?.spans()) ?? [];
    const [tool] = named(spans, 'lc.tool');
    expect(tool?.attributes['lc.outcome']).toBe('error');
    expect(tool?.attributes['lc.error.code']).toMatch(/^[a-z][a-z0-9_]*$/u);
    expect(tool?.status.code).toBe(2);
    expect(tool?.status.message).toBeUndefined();
  });

  it('a call from the panel says so, and a call of the model does not', async () => {
    const r = await shopRig(true);
    await r.call('process_get_status', { from_panel: true });
    await r.call('process_get_status', {});
    const tools = named((await r.telemetry?.spans()) ?? [], 'lc.tool');
    expect(tools.map((span) => span.attributes['lc.from_panel'])).toEqual([true, false]);
  });

  it('demonstration mode is on the span', async () => {
    const r = await toolRig({
      tools: ALL_TOOLS,
      telemetry: true,
      env: { LOADCRAFT_DEMO: '1' },
      clock: createTestClock(Date.parse('2026-11-22T11:00:00Z')),
      files: BOUND,
      world: (fake) => {
        registerAllRoutes(fake);
        seedShop(fake.store, { stage: 'executed' });
      },
    });
    await r.call('process_get_status', {});
    const [tool] = named((await r.telemetry?.spans()) ?? [], 'lc.tool');
    expect(tool?.attributes['lc.demo']).toBe(true);
  });
});

describe('the route of a request', () => {
  it.each([
    [
      'a template as the client built it',
      '/api/v1/projects/{project_id}',
      '/api/v1/projects/{project_id}',
    ],
    [
      'a path with its parameter filled in (an upload)',
      `/api/v1/projects/${SHOP_IDS.project}/har/upload`,
      '/api/v1/projects/{project_id}/har/upload',
    ],
    [
      'a fixed path that looks like a parameter',
      '/api/v1/projects/batch-delete',
      '/api/v1/projects/batch-delete',
    ],
    ['a path no template has', '/api/v1/projects/abc/private-note-of-the-target', 'unmatched'],
    ['no template at all', undefined, 'unmatched'],
    ['a path with a query', `/api/v1/projects/${SHOP_IDS.project}?token=secret`, 'unmatched'],
  ])('%s', (_why, path, expected) => {
    expect(routeTemplate(path)).toBe(expected);
  });
});

describe('lc.consent', () => {
  it('a question is asked, the person says yes, and the call that carries the answer runs', async () => {
    const who = person('yes');
    const sink = createSink();
    const r = await toolRig({
      tools: [PROBE],
      telemetry: sink,
      elicit: answering(who),
    });
    const result = await r.call('probe_consent', {});
    expect(result.isError, result.text).toBe(false);
    const spans = await sink.spans();
    expect(named(spans, 'lc.consent').map((span) => span.attributes['lc.consent.answer'])).toEqual([
      'asked',
      'accepted',
    ]);
    expect(named(spans, 'lc.tool').map((span) => span.attributes['lc.outcome'])).toEqual([
      'asked',
      'done',
    ]);
    // each marker sits inside the call that saw it
    const tools = named(spans, 'lc.tool');
    for (const marker of named(spans, 'lc.consent')) {
      expect(tools.map((span) => span.spanId)).toContain(marker.parentSpanId);
    }
  });

  it('a no is a declined answer and the refusal of the tool by its code', async () => {
    const who = person('unticked');
    const sink = createSink();
    const r = await toolRig({
      tools: [PROBE],
      telemetry: sink,
      elicit: answering(who),
    });
    const result = await r.call('probe_consent', {});
    expect(result.isError).toBe(true);
    const spans = await sink.spans();
    expect(named(spans, 'lc.consent').map((span) => span.attributes['lc.consent.answer'])).toEqual([
      'asked',
      'declined',
    ]);
    const last = named(spans, 'lc.tool').at(-1);
    expect(last?.attributes['lc.outcome']).toBe('error');
    expect(last?.attributes['lc.error.code']).toBe('consent_refused');
  });
});

describe('lc.poll', () => {
  const clock = createTestClock(0);
  const ctx = { clock };

  it.each([
    ['done', true, false],
    ['running', false, true],
    ['needs_user', false, false],
  ] as const)('a wait that ends %s: final=%s, timed_out=%s', async (status, final, timedOut) => {
    const sink = createSink();
    const outcome = await observeWait(sink.telemetry, 'test_run', ctx, () =>
      Promise.resolve({ status }),
    );
    expect(outcome.status).toBe(status);
    const [span] = await sink.spans();
    expect(span?.name).toBe('lc.poll');
    expect(span?.attributes).toMatchObject({
      'lc.operation.kind': 'test_run',
      'lc.operation.final': final,
      'lc.wait.timed_out': timedOut,
      'lc.wait.ms': 0,
    });
  });

  it('a wait that fails is thrown on unchanged and ends the span with the code', async () => {
    const sink = createSink();
    const failure = new ToolError('operation_lost', { message: 'gone' });
    await expect(
      observeWait(sink.telemetry, 'test_run', ctx, () => Promise.reject(failure)),
    ).rejects.toBe(failure);
    const [span] = await sink.spans();
    expect(span?.attributes['lc.error.code']).toBe('operation_lost');
    expect(span?.status.code).toBe(2);
  });
});

/** An exporter that goes wrong in the way given. */
function broken(how: 'throws' | 'fails' | 'hangs'): SpanExporter {
  return {
    export(_spans: ReadableSpan[], done: (result: ExportResult) => void) {
      if (how === 'throws') throw new Error('the exporter fell over');
      if (how === 'fails') done({ code: 1, error: new Error('refused') });
    },
    shutdown: () => Promise.resolve(),
  };
}

describe('a failure of the telemetry never reaches a tool', () => {
  it.each(['throws', 'fails', 'hangs'] as const)(
    'an exporter that %s changes neither the result nor the time of a call',
    async (how) => {
      const plain = await shopRig();
      const expected = await plain.call('process_get_status', {});
      const sink = createSink({ exporter: broken(how) });
      const r = await shopRig(sink);
      const started = Date.now();
      const result = await r.call('process_get_status', {});
      const took = Date.now() - started;
      expect(result.text).toBe(expected.text);
      expect(result.isError).toBe(expected.isError);
      const baseline = Date.now();
      await plain.call('process_get_status', {});
      expect(took).toBeLessThan(Date.now() - baseline + 500);
      // sending is tried, fails or times out within a second, and the flush still returns
      const flushStarted = Date.now();
      await sink.telemetry.flush();
      expect(Date.now() - flushStarted).toBeLessThan(5000);
      // and the tool still works after it
      const again = await r.call('process_get_status', {});
      expect(again.text).toBe(expected.text);
    },
  );
});
