// The sentinel suite of `test/security`, again, with the telemetry on: every tool of the registry runs
// against a backend that taints its answers with secrets, and a person's files carry more of them. The
// token, the passwords of files, the secrets of the backend, a header value and a credential known only
// by its shape must not be in any span that is exported, in any encoding, in any place: an attribute,
// the name, the status, the resource. The last test sends the spans through the real OTLP exporter to
// a receiver on this machine and reads what arrived.

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { TELEMETRY_ATTRIBUTES } from '../src/telemetry/allowList.js';
import { createOtlpExporter } from '../src/telemetry/otel.js';
import { ALL_CANARIES, assertNoCanary } from './helpers/canary.js';
import { createSink } from './helpers/telemetrySink.js';
import { CASES, callUnderTest, runBefore, start } from './security/canaryCases.js';

vi.setConfig({ testTimeout: 120_000 });

const seen = { tools: 0, http: 0, poll: 0, consent: 0 };

describe.each(CASES)('telemetry: $tool ($label)', (item) => {
  it('exports spans, and none of them holds a secret', async () => {
    const { r, proxy, drive } = await start(item, { telemetry: true });
    const before = await runBefore(item, drive, proxy);
    await callUnderTest(item, drive, before);
    const spans = (await r.telemetry?.spans()) ?? [];
    const payload = (await r.telemetry?.payload()) ?? '';
    expect(
      spans.filter((span) => span.name === 'lc.tool').length,
      'a call is a span',
    ).toBeGreaterThan(0);

    assertNoCanary(spans, payload);
    for (const span of spans) {
      for (const key of Object.keys(span.attributes)) {
        expect(Object.hasOwn(TELEMETRY_ATTRIBUTES, key), `${span.name} carries ${key}`).toBe(true);
      }
      expect(span.events).toBe(0);
      expect(span.links).toBe(0);
      expect(span.status.message).toBeUndefined();
      expect(Object.keys(span.resource).sort()).toEqual(
        expect.arrayContaining(['service.name', 'deployment.environment']),
      );
      if (span.name === 'lc.http') {
        const route = String(span.attributes['http.route']);
        expect(route, 'the route is a template').toMatch(/^\/[a-z0-9_./{}-]*$/u);
        // a value of a path parameter never stands in a route: only the names of the parameters do
        expect(route.replaceAll(/\{[a-z_]+\}/gu, '')).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/u);
      }
    }
    seen.tools += spans.filter((span) => span.name === 'lc.tool').length;
    seen.http += spans.filter((span) => span.name === 'lc.http').length;
    seen.poll += spans.filter((span) => span.name === 'lc.poll').length;
    seen.consent += spans.filter((span) => span.name === 'lc.consent').length;
    r.assertClean();
  });
});

describe('the suite proves something', () => {
  afterAll(() => undefined);

  it('saw tool calls, requests, waits for operations and questions to the person', () => {
    expect(seen.tools).toBeGreaterThan(CASES.length / 2);
    expect(seen.http).toBeGreaterThan(CASES.length);
    expect(seen.poll, 'a wait for an operation').toBeGreaterThan(0);
    expect(seen.consent, 'a question to the person').toBeGreaterThan(0);
  });
});

/** A receiver of OTLP over HTTP on this machine: keeps every body it is sent. */
async function receiver(): Promise<{
  url: string;
  bodies: string[];
  paths: string[];
  close(): Promise<void>;
}> {
  const bodies: string[] = [];
  const paths: string[] = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      paths.push(`${request.method ?? ''} ${request.url ?? ''}`);
      bodies.push(Buffer.concat(chunks).toString('utf8'));
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end('{}');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    bodies,
    paths,
    close: () => new Promise<void>((done) => server.close(() => done())),
  };
}

describe('the OTLP payload', () => {
  it('arrives at the loopback receiver as JSON with the service, and holds no secret in any encoding', async () => {
    const wire = await receiver();
    try {
      const sink = createSink({ exporter: createOtlpExporter(wire.url) });
      const tainted = CASES.filter((item) =>
        [
          'project_create',
          'run_start',
          'flows_import_har',
          'data_create_accounts',
          'process_get_status',
        ].includes(item.tool),
      );
      expect(tainted.length).toBeGreaterThan(2);
      for (const item of tainted) {
        const { proxy, drive } = await start(item, { telemetry: sink });
        const before = await runBefore(item, drive, proxy);
        await callUnderTest(item, drive, before);
      }
      await sink.telemetry.flush();
      expect(wire.paths.length).toBeGreaterThan(0);
      for (const path of wire.paths) expect(path).toBe('POST /v1/traces');
      const text = wire.bodies.join('\n');
      const parsed = wire.bodies.map((body) => JSON.parse(body) as unknown);
      expect(JSON.stringify(parsed)).toContain('loadcraft-plugin');
      expect(text).toContain('lc.tool');
      expect(text).toContain('http.route');
      assertNoCanary(text, parsed);
      for (const secret of ALL_CANARIES) {
        expect(text).not.toContain(secret);
        expect(text).not.toContain(encodeURIComponent(secret));
        expect(text).not.toContain(Buffer.from(secret).toString('base64').replace(/=+$/u, ''));
      }
    } finally {
      await wire.close();
    }
  });
});
