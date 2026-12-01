// A telemetry whose spans stay in memory, for tests: the same chain as the shipped one (allow-list,
// secret guard, batch processor), with an in-memory exporter at the end instead of the OTLP one.

import {
  InMemorySpanExporter,
  type ReadableSpan,
  type SpanExporter,
} from '@opentelemetry/sdk-trace-base';

import { createTelemetry, type OtelTelemetry } from '../../src/telemetry/otel.js';
import { CANARY } from './canary.js';

/** A span as it was exported, in plain data (what a scan for secrets walks). */
export interface ExportedSpan {
  readonly name: string;
  readonly kind: number;
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | undefined;
  readonly attributes: Readonly<Record<string, string | number | boolean>>;
  readonly status: { readonly code: number; readonly message?: string | undefined };
  readonly events: number;
  readonly links: number;
  readonly resource: Readonly<Record<string, unknown>>;
  readonly scope: { readonly name: string; readonly version?: string | undefined };
  readonly durationMs: number;
}

export interface TelemetrySink {
  readonly telemetry: OtelTelemetry;
  /** Sends what is queued, then returns every span exported so far. */
  spans(): Promise<readonly ExportedSpan[]>;
  /** The same spans as one text, for a scan for secrets in any place. */
  payload(): Promise<string>;
}

function plain(span: ReadableSpan): ExportedSpan {
  const context = span.spanContext();
  const [seconds, nanos] = span.duration;
  return {
    name: span.name,
    kind: span.kind,
    traceId: context.traceId,
    spanId: context.spanId,
    parentSpanId: span.parentSpanContext?.spanId,
    attributes: span.attributes as Readonly<Record<string, string | number | boolean>>,
    status: { code: span.status.code, message: span.status.message },
    events: span.events.length,
    links: span.links.length,
    resource: span.resource.attributes,
    scope: { name: span.instrumentationScope.name, version: span.instrumentationScope.version },
    durationMs: seconds * 1000 + nanos / 1e6,
  };
}

export interface SinkOptions {
  readonly secrets?: readonly string[];
  /** Where the spans go instead of the memory (`spans()` is then empty); for a test of the exporter itself. */
  readonly exporter?: SpanExporter;
}

export function createSink(options: SinkOptions = {}): TelemetrySink {
  const memory = new InMemorySpanExporter();
  const telemetry = createTelemetry({
    exporter: options.exporter ?? memory,
    secrets: options.secrets ?? [CANARY],
    version: '0.0.0-test',
    scheduleMs: 5,
  });
  const spans = async (): Promise<readonly ExportedSpan[]> => {
    await telemetry.flush();
    return memory.getFinishedSpans().map(plain);
  };
  return { telemetry, spans, payload: async () => JSON.stringify(await spans()) };
}
