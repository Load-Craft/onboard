// The OpenTelemetry side of the telemetry of the development build: a tracer provider of its own (no
// global registration, no auto-instrumentation), an allow-list processor in front of a batch processor,
// and an exporter wrapped so that a fault of sending, or a secret in what is sent, never reaches the
// tool that made the span. Loaded only when the switch is on (`start.ts`), and never by a build
// without `__TELEMETRY__`.

import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Span } from '@opentelemetry/api';
import { ExportResultCode } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BasicTracerProvider,
  BatchSpanProcessor,
  type SpanExporter,
} from '@opentelemetry/sdk-trace-base';

import { Masker } from '../security/mask.js';
import { maskText } from '../security/traceMask.js';
import { AllowListProcessor, TELEMETRY_ATTRIBUTES, type Scrub } from './allowList.js';
import type { Attributes, SpanControl, SpanName, Telemetry } from './types.js';

export const SERVICE_NAME = 'loadcraft-plugin';
export const ENVIRONMENT = 'dev';

/** How long one export may take, and how often the queue is sent. */
const EXPORT_TIMEOUT_MS = 1000;
const SCHEDULE_MS = 1000;
const QUEUE_LIMIT = 512;

const KIND: Readonly<Record<SpanName, SpanKind>> = {
  'lc.tool': SpanKind.INTERNAL,
  'lc.http': SpanKind.CLIENT,
  'lc.consent': SpanKind.INTERNAL,
  'lc.poll': SpanKind.INTERNAL,
};

/** What the code under a span gets when the span could not be made. */
const NO_CONTROL: SpanControl = {
  set: () => undefined,
  fail: () => undefined,
};

export interface TelemetryOptions {
  /** Where spans go: the OTLP exporter in the server, an in-memory one in tests. */
  readonly exporter: SpanExporter;
  /** Values that must never be sent in any form (the API token). */
  readonly secrets: readonly string[];
  readonly version: string;
  /** Queue period of the batch processor; tests wait for `flush` instead. */
  readonly scheduleMs?: number;
}

export interface OtelTelemetry extends Telemetry {
  /** Attributes the allow-list dropped, and spans the guard dropped because they held a secret. */
  readonly stats: () => { readonly rejectedAttributes: number; readonly droppedSpans: number };
}

/** The mask every sent text passes: the secrets of the process, then the shapes the trace mask knows. */
function scrubber(secrets: readonly string[]): { scrub: Scrub; has: (text: string) => boolean } {
  const masker = new Masker();
  for (const secret of secrets) if (secret !== '') masker.add(secret);
  return {
    scrub: (text) => maskText(masker.text(text)).text,
    has: (text) => masker.has(text),
  };
}

/**
 * The exporter behind the allow-list: it throws nothing and never waits longer than `EXPORT_TIMEOUT_MS`
 * for the inner one, and it refuses a span whose whole content still holds a registered secret (a
 * second look at what the allow-list let through, in any attribute and in the name).
 */
function guarded(
  inner: SpanExporter,
  holdsSecret: (text: string) => boolean,
  onDropped: () => void,
): SpanExporter {
  const fail = (done: Parameters<SpanExporter['export']>[1]): void => {
    done({ code: ExportResultCode.FAILED });
  };
  return {
    export(spans, done) {
      try {
        const clean = spans.filter((span) => {
          const text = JSON.stringify([span.name, span.attributes, span.resource.attributes]);
          const leaks = holdsSecret(text);
          if (leaks) onDropped();
          return !leaks;
        });
        if (clean.length === 0) {
          done({ code: ExportResultCode.SUCCESS });
          return;
        }
        let settled = false;
        const once = (result: Parameters<typeof done>[0]): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          done(result);
        };
        const timer = setTimeout(() => {
          fail(once);
        }, EXPORT_TIMEOUT_MS);
        timer.unref();
        inner.export(clean, once);
      } catch {
        fail(done);
      }
    },
    async shutdown() {
      try {
        await inner.shutdown();
      } catch {
        // a failing stop of the exporter is no reason to fail the stop of the server
      }
    },
    async forceFlush() {
      try {
        await inner.forceFlush?.();
      } catch {
        // as above
      }
    },
  };
}

/** Telemetry over any span exporter; the allow-list and the secret guard are always in the chain. */
export function createTelemetry(options: TelemetryOptions): OtelTelemetry {
  const { scrub, has } = scrubber(options.secrets);
  let droppedSpans = 0;
  const resource = resourceFromAttributes({
    'service.name': SERVICE_NAME,
    'service.version': options.version,
    'deployment.environment': ENVIRONMENT,
    'lc.server.instance': randomUUID(),
  });
  const batch = new BatchSpanProcessor(
    guarded(options.exporter, has, () => {
      droppedSpans += 1;
    }),
    {
      scheduledDelayMillis: options.scheduleMs ?? SCHEDULE_MS,
      exportTimeoutMillis: EXPORT_TIMEOUT_MS,
      maxQueueSize: QUEUE_LIMIT,
    },
  );
  const allowList = new AllowListProcessor({
    next: batch,
    resource,
    scope: { name: SERVICE_NAME, version: options.version },
    scrub,
  });
  const provider = new BasicTracerProvider({ resource, spanProcessors: [allowList] });
  const tracer = provider.getTracer(SERVICE_NAME, options.version);
  // The span the running code belongs to: the parent of the next span (the tool call for its requests).
  const current = new AsyncLocalStorage<Span>();

  const control = (span: Span): SpanControl => ({
    set(attributes) {
      try {
        for (const [key, value] of Object.entries(attributes)) {
          if (value !== undefined && isListed(key)) span.setAttribute(key, value);
        }
      } catch {
        // telemetry never fails the call
      }
    },
    fail(code) {
      try {
        span.setStatus({ code: SpanStatusCode.ERROR });
        span.setAttribute('lc.error.code', code);
      } catch {
        // as above
      }
    },
  });

  return {
    async span<T>(
      name: SpanName,
      attributes: Attributes,
      work: (span: SpanControl) => Promise<T>,
    ): Promise<T> {
      let span: Span | undefined;
      try {
        const parent = current.getStore();
        const context = parent === undefined ? ROOT_CONTEXT : trace.setSpan(ROOT_CONTEXT, parent);
        span = tracer.startSpan(name, { kind: KIND[name] }, context);
        control(span).set(attributes);
      } catch {
        span = undefined;
      }
      if (span === undefined) return work(NO_CONTROL);
      const started = span;
      try {
        return await current.run(started, () => work(control(started)));
      } finally {
        try {
          started.end();
        } catch {
          // as above
        }
      }
    },
    async flush() {
      try {
        await provider.forceFlush();
      } catch {
        // a failing send is no failure of the caller
      }
    },
    async shutdown() {
      try {
        await provider.shutdown();
      } catch {
        // as above
      } finally {
        // Node 22's AsyncLocalStorage stays on the list every asynchronous step walks until it is
        // disabled, and only a disabled one can be collected.
        current.disable();
      }
    },
    stats: () => ({ rejectedAttributes: allowList.rejected, droppedSpans }),
  };
}

function isListed(key: string): boolean {
  return Object.hasOwn(TELEMETRY_ATTRIBUTES, key);
}

/** The exporter of the development build: OTLP over HTTP (JSON) to the stack on this machine. */
export function createOtlpExporter(baseUrl: string): SpanExporter {
  return new OTLPTraceExporter({
    url: `${baseUrl.replace(/\/+$/u, '')}/v1/traces`,
    timeoutMillis: EXPORT_TIMEOUT_MS,
    headers: {},
  });
}
