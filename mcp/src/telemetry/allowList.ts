// What may leave the process in a span, and the processor that enforces it. A span is built by the
// server code, but the list below decides what is exported: an attribute not on it is dropped, a value
// not of its kind is dropped, and every text passes the mask. The span name is one of a fixed few, a
// status carries a code and no message, and events and links are not exported at all. The resource
// is the one the processor was given, not whatever the span carries.

import type { Resource } from '@opentelemetry/resources';
import type { ReadableSpan, Span, SpanProcessor } from '@opentelemetry/sdk-trace-base';

import type { AttributeValue } from './types.js';

type Kind =
  | { readonly kind: 'id' }
  | { readonly kind: 'int' }
  | { readonly kind: 'bool' }
  | { readonly kind: 'enum'; readonly values: readonly string[] }
  | { readonly kind: 'text'; readonly max: number };

const id: Kind = { kind: 'id' };
const int: Kind = { kind: 'int' };
const bool: Kind = { kind: 'bool' };
const enumOf = (...values: string[]): Kind => ({ kind: 'enum', values });

/**
 * Every attribute a span may carry, with the kind of its value. A change of this list is a change of
 * what the plugin sends: `test/telemetry.allowList.test.ts` pins it.
 */
export const TELEMETRY_ATTRIBUTES: Readonly<Record<string, Kind>> = {
  // lc.tool
  'lc.tool.name': id,
  'lc.tool.catalog': id,
  'lc.module': id,
  'lc.effect': enumOf('read', 'write', 'costly', 'destructive'),
  'lc.consent.level': int,
  'lc.consent.card': enumOf('none', 'asked', 'given'),
  'lc.outcome': enumOf('done', 'running', 'needs_user', 'asked', 'error', 'cancelled'),
  'lc.error.code': id,
  'lc.demo': bool,
  'lc.from_panel': bool,
  'lc.can_ask': bool,
  // The one free text: the arguments as the log of calls keeps them (masked, cut), never raw arguments.
  'lc.args': { kind: 'text', max: 300 },
  // lc.consent
  'lc.consent.answer': enumOf('asked', 'accepted', 'declined'),
  // lc.http: the route template, never the address
  'http.request.method': enumOf('GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'),
  'http.route': id,
  'http.response.status_code': int,
  'lc.http.response_bytes': int,
  'lc.http.compat_check': bool,
  'lc.api_error.code': id,
  // lc.poll
  'lc.operation.kind': id,
  'lc.wait.ms': int,
  'lc.wait.timed_out': bool,
  'lc.operation.final': bool,
};

export const SPAN_NAMES: readonly string[] = ['lc.tool', 'lc.http', 'lc.consent', 'lc.poll'];

/** The name a span gets when it is none of `SPAN_NAMES`. */
export const UNKNOWN_SPAN = 'lc.unknown';

/** Attributes of the resource the telemetry is sent with. */
export const RESOURCE_ATTRIBUTES: readonly string[] = [
  'service.name',
  'service.version',
  'deployment.environment',
  'lc.server.instance',
];

const ID_SHAPE = /^[a-z0-9_./{}:-]{1,120}$/u;
const MAX_INT = 2 ** 31;

export type Scrub = (text: string) => string;

/**
 * The value as it may be sent, or `undefined` when the key is not on the list, the value is not of its
 * kind, or the mask would change it (a value that holds a secret is dropped, not sent with a hole).
 */
export function accept(key: string, value: unknown, scrub: Scrub): AttributeValue | undefined {
  if (!Object.hasOwn(TELEMETRY_ATTRIBUTES, key)) return undefined;
  const rule = TELEMETRY_ATTRIBUTES[key];
  if (rule === undefined) return undefined;
  switch (rule.kind) {
    case 'bool':
      return typeof value === 'boolean' ? value : undefined;
    case 'int':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < MAX_INT
        ? value
        : undefined;
    case 'enum':
      return typeof value === 'string' && rule.values.includes(value) ? value : undefined;
    case 'id':
      return typeof value === 'string' && ID_SHAPE.test(value) && scrub(value) === value
        ? value
        : undefined;
    case 'text': {
      if (typeof value !== 'string') return undefined;
      const masked = scrub(value);
      return masked.length > rule.max ? `${masked.slice(0, rule.max)}…` : masked;
    }
  }
}

export interface AllowListOptions {
  readonly next: SpanProcessor;
  readonly resource: Resource;
  readonly scope: { readonly name: string; readonly version: string };
  readonly scrub: Scrub;
}

/** Hands the next processor a copy of every span that holds only what `accept` lets through. */
export class AllowListProcessor implements SpanProcessor {
  readonly #options: AllowListOptions;
  #rejected = 0;

  constructor(options: AllowListOptions) {
    this.#options = options;
  }

  /** Attributes dropped so far (not on the list, of another kind, or holding a secret). */
  get rejected(): number {
    return this.#rejected;
  }

  onStart(span: Span, parentContext: Parameters<SpanProcessor['onStart']>[1]): void {
    this.#options.next.onStart(span, parentContext);
  }

  onEnd(span: ReadableSpan): void {
    const attributes: Record<string, AttributeValue> = {};
    for (const [key, value] of Object.entries(span.attributes)) {
      const kept = accept(key, value, this.#options.scrub);
      if (kept === undefined) this.#rejected += 1;
      else attributes[key] = kept;
    }
    const clean: ReadableSpan = {
      name: SPAN_NAMES.includes(span.name) ? span.name : UNKNOWN_SPAN,
      kind: span.kind,
      spanContext: () => span.spanContext(),
      ...(span.parentSpanContext === undefined
        ? {}
        : { parentSpanContext: span.parentSpanContext }),
      startTime: span.startTime,
      endTime: span.endTime,
      status: { code: span.status.code },
      attributes,
      links: [],
      events: [],
      duration: span.duration,
      ended: span.ended,
      resource: this.#options.resource,
      instrumentationScope: { ...this.#options.scope },
      droppedAttributesCount: 0,
      droppedEventsCount: 0,
      droppedLinksCount: 0,
    };
    this.#options.next.onEnd(clean);
  }

  forceFlush(): Promise<void> {
    return this.#options.next.forceFlush();
  }

  shutdown(): Promise<void> {
    return this.#options.next.shutdown();
  }
}
