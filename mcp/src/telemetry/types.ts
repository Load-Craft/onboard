// The surface the server code sees of the telemetry: types only, no OpenTelemetry in them. Server
// code reaches the implementation behind `if (__TELEMETRY__)`, so a build without the constant keeps
// none of it.

export type SpanName = 'lc.tool' | 'lc.http' | 'lc.consent' | 'lc.poll';

export type AttributeValue = string | number | boolean;

/** Attributes of a span; an `undefined` value is left out. */
export type Attributes = Readonly<Record<string, AttributeValue | undefined>>;

/** What the code under a span can add to it while it runs. Never throws. */
export interface SpanControl {
  set(attributes: Attributes): void;
  /** The span ended in a failure: only its code, never a message. */
  fail(code: string): void;
}

export interface Telemetry {
  /**
   * Runs `work` inside a new span, a child of the span the calling code runs in (if any). The span ends
   * when `work` settles; what `work` throws is thrown on unchanged. A fault in the telemetry itself
   * never reaches the caller: `work` runs either way.
   */
  span<T>(
    name: SpanName,
    attributes: Attributes,
    work: (span: SpanControl) => Promise<T>,
  ): Promise<T>;
  /** Sends what is queued; resolves also when sending failed. */
  flush(): Promise<void>;
  shutdown(): Promise<void>;
}
