// `results_get_traces` (module results): the requests of a run as the load generator recorded them.
// By default the failed ones, each in full: the step, the method and the address, the status, the
// error of the check, the names of the headers sent and received (never their values) and both
// bodies with the values of secret fields replaced. With `failed_only: false` every request, one
// line each; with `trace`, one request in full. Masking happens where the trace is read
// (`failures.ts`); the request names of a list are third-party text and pass `thirdParty()` here.
// The name, the description, the class, the consent level, the annotations and the log templates
// are the catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Log: args "{run_id}", result "{count} traces": the handle comes from `log.values`, the count from
// the data.

import * as z from 'zod';

import { isRunNotFound, LoadcraftApiError } from '../../http/apiError.js';
import {
  DATA_BODIES_LIMIT,
  DATA_BODY_LIMIT,
  renderTraces,
  type BodyView,
  type TracesData,
} from '../../render/views/failures.js';
import { projectIdOf, runIdArgument, runOf, thirdParty } from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { listTraces, readTrace, type RecordedRequest } from './failures.js';
import { RESULTS_GET_TRACES } from './meta.generated.js';

/** Failed requests read in full per call: each is one more read of the trace store. */
const MAX_FAILED = 20;
const DEFAULT_FAILED = 5;
/** Requests listed one line each. */
const MAX_LISTED = 100;
const DEFAULT_LISTED = 30;
/** The longest request name of a list. */
const NAME_LIMIT = 300;

/**
 * The bodies of a result in the order they come, at most `DATA_BODIES_LIMIT` characters of them:
 * the ones after the limit are left out with their size, so one call never carries megabytes.
 */
function withinLimit(requests: readonly RecordedRequest[]): RecordedRequest[] {
  let left = DATA_BODIES_LIMIT;
  const keep = (body: BodyView | null): BodyView | null => {
    if (body === null || body.kind !== 'shown') return body;
    if (body.text.length > left) return { kind: 'omitted', bytes: body.bytes };
    left -= body.text.length;
    return body;
  };
  return requests.map((request) => ({
    ...request,
    requestBody: keep(request.requestBody),
    responseBody: keep(request.responseBody),
  }));
}

/** The handle of the run for the log of the call (`{run_id}` of its template). */
const logged = (run: string) => ({ log: { values: { run_id: run } } });

/** A trace id: hexadecimal, as the trace store writes it. */
const TRACE_ID = /^[0-9a-f]{1,32}$/iu;

export const resultsGetTraces = moduleTool(RESULTS_GET_TRACES, {
  title: 'Get the requests of a run',
  input: {
    run_id: runIdArgument(),
    trace: z
      .string()
      .min(1)
      .max(32)
      .regex(TRACE_ID)
      .optional()
      .describe(
        'One request in full by its trace id from an earlier list; the other filters are then ignored.',
      ),
    failed_only: z
      .boolean()
      .default(true)
      .describe(
        'true (default): the failed requests, each in full. false: every request, one line each, without bodies.',
      ),
    request: z
      .string()
      .min(1)
      .max(300)
      .optional()
      .describe('Only the requests of this name, as the run records it (POST /checkout).'),
    limit: z
      .number()
      .int()
      .min(1)
      .max(MAX_LISTED)
      .optional()
      .describe(
        `How many requests: failed ones in full ${String(DEFAULT_FAILED)} by default (at most ${String(MAX_FAILED)}), a list ${String(DEFAULT_LISTED)} (at most ${String(MAX_LISTED)}).`,
      ),
  },
  async run(ctx, args) {
    const projectId = projectIdOf(ctx, undefined);
    const { id: executionId, run } = await runOf(ctx, projectId, args.run_id);
    const base = { run, maxLimit: args.failed_only ? MAX_FAILED : MAX_LISTED };

    if (args.trace !== undefined) {
      const request = await readTrace(ctx, projectId, executionId, args.trace);
      const data: TracesData = {
        ...base,
        mode: 'one',
        count: 1,
        limit: 1,
        requests: [request],
        rows: [],
      };
      return { status: 'done', data, update: logged(run) };
    }

    const limit = Math.min(
      args.limit ?? (args.failed_only ? DEFAULT_FAILED : DEFAULT_LISTED),
      base.maxLimit,
    );
    const traces = await listTraces(ctx, projectId, executionId, {
      failedOnly: args.failed_only,
      limit,
      ...(args.request === undefined ? {} : { request: args.request }),
    });
    if (!args.failed_only) {
      const data: TracesData = {
        ...base,
        mode: 'all',
        count: traces.length,
        limit,
        requests: [],
        rows: traces.map((trace) => ({
          id: trace.id,
          name: thirdParty(ctx, trace.name, NAME_LIMIT),
          method: trace.method,
          status: trace.status,
          durationMs: trace.durationMs,
        })),
      };
      return { status: 'done', data, update: logged(run) };
    }
    // One read per failed request, in the order of the list; a trace that left the store between the
    // list and its read is skipped.
    const requests: RecordedRequest[] = [];
    for (const trace of traces) {
      try {
        requests.push(await readTrace(ctx, projectId, executionId, trace.id, DATA_BODY_LIMIT));
      } catch (error) {
        if (!(error instanceof LoadcraftApiError && error.status === 404)) throw error;
        if (isRunNotFound(error, executionId)) throw error;
      }
    }
    const data: TracesData = {
      ...base,
      mode: 'failed',
      count: requests.length,
      limit,
      requests: withinLimit(requests),
      rows: [],
    };
    return { status: 'done', data, update: logged(run) };
  },
  render: renderTraces,
});
