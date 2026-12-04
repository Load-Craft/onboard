// What may leave the process in a span. The list of attributes is pinned: adding one is a decision of
// a person who reads this file, not a side effect of a change in a tool. Everything else is dropped,
// and a text that holds a secret is masked or dropped, never sent.

import { SpanKind } from '@opentelemetry/api';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { ReadableSpan, SpanProcessor } from '@opentelemetry/sdk-trace-base';
import { describe, expect, it } from 'vitest';

import {
  accept,
  AllowListProcessor,
  RESOURCE_ATTRIBUTES,
  SPAN_NAMES,
  TELEMETRY_ATTRIBUTES,
  UNKNOWN_SPAN,
} from '../src/telemetry/allowList.js';
import { ALL_CANARIES, assertNoCanary, CANARY, SHAPE_CANARY } from './helpers/canary.js';
import { createSink } from './helpers/telemetrySink.js';

const identity = (text: string): string => text;
const hide = (text: string): string => text.replaceAll(CANARY, '[redacted]');

describe('the list', () => {
  it('is exactly these attributes and spans (a change here is a change of what the plugin sends)', () => {
    expect(Object.keys(TELEMETRY_ATTRIBUTES).sort()).toEqual(
      [
        'http.request.method',
        'http.response.status_code',
        'http.route',
        'lc.api_error.code',
        'lc.args',
        'lc.can_ask',
        'lc.consent.answer',
        'lc.consent.card',
        'lc.consent.level',
        'lc.demo',
        'lc.effect',
        'lc.error.code',
        'lc.from_panel',
        'lc.http.compat_check',
        'lc.http.response_bytes',
        'lc.module',
        'lc.operation.final',
        'lc.operation.kind',
        'lc.outcome',
        'lc.tool.catalog',
        'lc.tool.name',
        'lc.wait.ms',
        'lc.wait.timed_out',
      ].sort(),
    );
    expect(SPAN_NAMES).toEqual(['lc.tool', 'lc.http', 'lc.consent', 'lc.poll']);
    expect(RESOURCE_ATTRIBUTES).toEqual([
      'service.name',
      'service.version',
      'deployment.environment',
      'lc.server.instance',
    ]);
  });

  it('names no header, query, body, address or host', () => {
    expect(
      Object.keys(TELEMETRY_ATTRIBUTES).filter((key) =>
        /header|query|body|url|host|token|auth|secret|password/iu.test(key),
      ),
    ).toEqual([]);
  });

  it('has exactly one free text, and it is the arguments as the log of calls keeps them', () => {
    const texts = Object.entries(TELEMETRY_ATTRIBUTES).filter(([, rule]) => rule.kind === 'text');
    expect(texts.map(([key]) => key)).toEqual(['lc.args']);
  });
});

describe('a value is sent only in its kind', () => {
  it.each([
    ['an unlisted key', 'http.url', 'https://app.example/x', undefined],
    ['a header', 'http.request.header.authorization', 'Bearer x', undefined],
    ['a prototype key', 'constructor', 'x', undefined],
    [
      'a route template',
      'http.route',
      '/api/v1/projects/{project_id}',
      '/api/v1/projects/{project_id}',
    ],
    ['a route with a value in it', 'http.route', '/api/v1/projects/Acme Shop?token=1', undefined],
    ['a route with an upper-case value', 'http.route', '/api/v1/projects/ABC', undefined],
    ['a long id', 'lc.tool.name', 'a'.repeat(121), undefined],
    ['a number for an id', 'lc.tool.name', 5, undefined],
    ['a status', 'http.response.status_code', 404, 404],
    ['a negative status', 'http.response.status_code', -1, undefined],
    ['a fractional status', 'http.response.status_code', 1.5, undefined],
    ['a string for a number', 'http.response.status_code', '200', undefined],
    ['a method', 'http.request.method', 'GET', 'GET'],
    ['an unknown method', 'http.request.method', 'PURGE', undefined],
    ['a boolean', 'lc.demo', true, true],
    ['a string for a boolean', 'lc.demo', 'true', undefined],
    ['an outcome', 'lc.outcome', 'asked', 'asked'],
    ['a made-up outcome', 'lc.outcome', 'maybe', undefined],
  ])('%s', (_why, key, value, expected) => {
    expect(accept(key, value, identity)).toBe(expected);
  });

  it('an id that the mask would change is dropped whole, not sent with a hole', () => {
    expect(
      accept('lc.tool.name', 'tool', (text) => text.replace('tool', '[redacted]')),
    ).toBeUndefined();
  });

  it('the arguments are masked and cut', () => {
    expect(accept('lc.args', `name ${CANARY}`, hide)).toBe('name [redacted]');
    const cut = accept('lc.args', 'x'.repeat(1000), identity);
    expect(typeof cut === 'string' && cut.length).toBeLessThanOrEqual(301);
  });
});

function endedSpan(extra: Partial<ReadableSpan>): ReadableSpan {
  return {
    name: 'lc.tool',
    kind: SpanKind.INTERNAL,
    spanContext: () => ({ traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), traceFlags: 1 }),
    startTime: [1, 0],
    endTime: [2, 0],
    status: { code: 2, message: `failed for ${CANARY}` },
    attributes: {},
    links: [{ context: { traceId: 'c'.repeat(32), spanId: 'd'.repeat(16), traceFlags: 1 } }],
    events: [{ name: `saw ${CANARY}`, time: [1, 5], attributes: { token: CANARY } }],
    duration: [1, 0],
    ended: true,
    resource: resourceFromAttributes({ 'host.name': 'a-laptop', 'process.command_args': CANARY }),
    instrumentationScope: { name: `scope ${CANARY}` },
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
    ...extra,
  };
}

function collect(): { processor: AllowListProcessor; seen: ReadableSpan[] } {
  const seen: ReadableSpan[] = [];
  const next: SpanProcessor = {
    onStart: () => undefined,
    onEnd: (span) => seen.push(span),
    forceFlush: () => Promise.resolve(),
    shutdown: () => Promise.resolve(),
  };
  const processor = new AllowListProcessor({
    next,
    resource: resourceFromAttributes({ 'service.name': 'loadcraft-plugin' }),
    scope: { name: 'loadcraft-plugin', version: '1' },
    scrub: hide,
  });
  return { processor, seen };
}

describe('the processor', () => {
  it('hands on a copy with only the listed attributes, no events, no links, no message and its own resource', () => {
    const { processor, seen } = collect();
    processor.onEnd(
      endedSpan({
        name: `lc.tool ${CANARY}`,
        attributes: {
          'lc.tool.name': 'process_get_status',
          'http.url': `https://u:${CANARY}@host/x?token=${CANARY}`,
          authorization: `Bearer ${CANARY}`,
          'lc.args': `name ${CANARY}`,
        },
      }),
    );
    expect(seen).toHaveLength(1);
    const [span] = seen;
    expect(span?.name).toBe(UNKNOWN_SPAN);
    expect(span?.attributes).toEqual({
      'lc.tool.name': 'process_get_status',
      'lc.args': 'name [redacted]',
    });
    expect(span?.events).toEqual([]);
    expect(span?.links).toEqual([]);
    expect(span?.status).toEqual({ code: 2 });
    expect(span?.resource.attributes).toEqual({ 'service.name': 'loadcraft-plugin' });
    expect(span?.instrumentationScope).toEqual({ name: 'loadcraft-plugin', version: '1' });
    expect(processor.rejected).toBe(2);
    assertNoCanary(
      JSON.stringify(
        seen.map((one) => [
          one.name,
          one.attributes,
          one.status,
          one.events,
          one.resource.attributes,
          one.instrumentationScope,
        ]),
      ),
    );
  });
});

describe('through the whole chain', () => {
  it('a key set by the code under a span, but not on the list, is not exported', async () => {
    const sink = createSink();
    await sink.telemetry.span(
      'lc.tool',
      { 'lc.tool.name': 'x', 'http.url': 'https://host/path', authorization: `Bearer ${CANARY}` },
      (span) => {
        span.set({ password: CANARY, 'lc.module': 'process' });
        return Promise.resolve();
      },
    );
    const [span] = await sink.spans();
    expect(span?.attributes).toEqual({ 'lc.tool.name': 'x', 'lc.module': 'process' });
    expect(await sink.payload()).not.toContain('host/path');
  });

  it('a secret in an argument that the call scope never saw is masked by the process: the token', async () => {
    const sink = createSink();
    await sink.telemetry.span(
      'lc.tool',
      { 'lc.args': `name ${CANARY} and Authorization: Bearer ${SHAPE_CANARY}` },
      () => Promise.resolve(),
    );
    const payload = await sink.payload();
    for (const secret of ALL_CANARIES) expect(payload).not.toContain(secret);
    expect(payload).toContain('[redacted]');
  });

  it('a value of an id kind that holds the token is dropped', async () => {
    const sink = createSink({ secrets: ['abc-123-xyz'] });
    await sink.telemetry.span(
      'lc.tool',
      { 'lc.tool.name': 'abc-123-xyz', 'lc.module': 'process' },
      () => Promise.resolve(),
    );
    const [span] = await sink.spans();
    expect(span?.attributes).toEqual({ 'lc.module': 'process' });
  });

  it('what the code under a span throws is thrown on, and the span is still exported', async () => {
    const sink = createSink();
    const failure = new Error('boom');
    await expect(sink.telemetry.span('lc.poll', {}, () => Promise.reject(failure))).rejects.toBe(
      failure,
    );
    expect((await sink.spans()).map((span) => span.name)).toEqual(['lc.poll']);
  });
});
