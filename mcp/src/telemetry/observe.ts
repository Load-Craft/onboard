// Where the server code meets the telemetry: one wrapper for a tool call, one for a request to the
// backend, one for the wait for an operation. Each reads only what the log of calls already keeps
// (`buildLogEntry`: the arguments as masked text, the module, the consent level), the route template of
// a request, and counts. It never reads a header, a body, a query or a result.

import { answerOf, QuestionForUser } from '../consent/ask.js';
import type { ToolContext } from '../context.js';
import { ToolError } from '../errors.js';
import { LoadcraftApiError } from '../http/apiError.js';
import { OPERATIONS } from '../http/generated/operations.js';
import type { ToolOutcome } from '../outcome.js';
import { LOG_META } from '../catalog.generated.js';
import {
  buildLogEntry,
  declaresFromPanel,
  logToolOf,
  originOf,
  type CallEnd,
} from '../workspace/logEntry.js';
import type { Attributes, SpanControl, Telemetry } from './types.js';

/** The shape of a code that may be sent; anything else is `unknown` (a backend writes the code of its errors). */
const CODE_SHAPE = /^[a-z][a-z0-9_]{0,63}$/u;

const codeOf = (code: string): string => (CODE_SHAPE.test(code) ? code : 'unknown');

/** A tool as far as the wrapper needs it; `Tool` of the registry fits it. */
export interface ObservedTool {
  readonly name: string;
  readonly input: unknown;
  invoke(ctx: ToolContext, args: unknown): Promise<{ outcome: ToolOutcome<unknown>; text: string }>;
}

function endOf(outcome: ToolOutcome<unknown>): CallEnd {
  return outcome.status === 'done'
    ? {
        kind: 'done',
        data: outcome.data,
        ...(outcome.consent === undefined ? {} : { consent: outcome.consent }),
      }
    : { kind: 'running', data: outcome.data, handle: outcome.operation };
}

/** What the log of calls says of this call: module, level, effect and the arguments as it keeps them. */
function describeCall(
  tool: ObservedTool,
  ctx: ToolContext,
  args: unknown,
  end: CallEnd,
  startedAt: number,
  fromPanel: boolean,
): Attributes {
  const data = end.kind === 'done' || end.kind === 'running' ? end.data : undefined;
  const catalogTool = logToolOf(tool.name, args, data);
  if (catalogTool === undefined) return {};
  const meta = LOG_META[catalogTool];
  const entry = buildLogEntry({
    tool: tool.name,
    catalogTool,
    args,
    end,
    startedAt,
    ms: ctx.clock.now() - startedAt,
    secrets: ctx.secrets,
    fromPanel,
  });
  return {
    'lc.tool.catalog': catalogTool,
    'lc.module': meta.module,
    'lc.consent.level': meta.level,
    'lc.effect': entry.effect,
    'lc.args': entry.args,
  };
}

/** The answers the person gave to the questions of an earlier round of this call. */
function answersOf(ctx: ToolContext): ('accepted' | 'declined')[] {
  return Object.keys(ctx.inputResponses ?? {}).flatMap((key) => {
    const answer = answerOf(ctx, key);
    return answer === 'unasked'
      ? []
      : [answer === 'yes' ? ('accepted' as const) : ('declined' as const)];
  });
}

/** One span, ended at once, for the question a call asked or the answer it came back with. */
async function noteConsent(
  telemetry: Telemetry,
  answer: 'asked' | 'accepted' | 'declined',
): Promise<void> {
  await telemetry.span('lc.consent', { 'lc.consent.answer': answer }, () => Promise.resolve());
}

/**
 * The tool, with its call as a span `lc.tool` (the requests it makes are children of it). The span is
 * described after the call, when the secrets the call registered are all known to its scope.
 */
export function observeTool<T extends ObservedTool>(tool: T, telemetry: Telemetry): T {
  const fromPanel = declaresFromPanel(tool.input);
  return {
    ...tool,
    invoke: (ctx, args) =>
      telemetry.span(
        'lc.tool',
        {
          'lc.tool.name': tool.name,
          'lc.demo': ctx.config.demo,
          'lc.from_panel': originOf(args, fromPanel) === 'panel',
          'lc.can_ask': ctx.canAsk === true,
        },
        async (span) => {
          const startedAt = ctx.clock.now();
          const note = (end: CallEnd, extra: Attributes): void => {
            try {
              span.set({ ...describeCall(tool, ctx, args, end, startedAt, fromPanel), ...extra });
            } catch {
              // a call that cannot be described is still a call
            }
          };
          for (const answer of answersOf(ctx)) await noteConsent(telemetry, answer);
          try {
            const result = await tool.invoke(ctx, args);
            const { outcome } = result;
            const card = outcome.status === 'done' ? (outcome.consent ?? 'none') : 'none';
            note(endOf(outcome), {
              'lc.outcome': card === 'asked' ? 'asked' : outcome.status,
              'lc.consent.card': card,
            });
            if (card === 'asked') await noteConsent(telemetry, 'asked');
            return result;
          } catch (error) {
            if (error instanceof QuestionForUser) {
              note({ kind: 'cancelled' }, { 'lc.outcome': 'asked', 'lc.consent.card': 'asked' });
              await noteConsent(telemetry, 'asked');
            } else if (ctx.signal.aborted) {
              note({ kind: 'cancelled' }, { 'lc.outcome': 'cancelled' });
            } else {
              const code = codeOf(
                error instanceof ToolError || error instanceof LoadcraftApiError
                  ? error.code
                  : 'internal_error',
              );
              note({ kind: 'error', code, message: '' }, { 'lc.outcome': 'error' });
              span.fail(code);
            }
            throw error;
          }
        },
      ),
  };
}

/** Route templates of the contract, the ones with fewest parameters first (`/projects/batch-delete` before `/projects/{id}`). */
const TEMPLATES: readonly { readonly template: string; readonly shape: RegExp }[] = [
  ...new Set(Object.values(OPERATIONS).map((operation) => operation.path)),
]
  .sort((a, b) => a.split('{').length - b.split('{').length)
  .map((template) => ({
    template,
    shape: new RegExp(
      `^${template
        .split(/\{[^}]*\}/u)
        .map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
        .join('[^/?#]+')}$`,
      'u',
    ),
  }));

/**
 * The template of the contract a path belongs to: a path the client was given with its parameters filled
 * in (an upload) is looked up, and one that no template matches is `unmatched`: a value never stands in
 * a route.
 */
export function routeTemplate(path: string | undefined): string {
  if (path === undefined) return 'unmatched';
  return (
    TEMPLATES.find((one) => one.template === path || one.shape.test(path))?.template ?? 'unmatched'
  );
}

/** The `fetch` of the HTTP client, with each request as a span `lc.http` below the call that made it. */
export function observeFetch(
  inner: (request: Request) => Promise<Response>,
  routeOf: (request: Request) => string | undefined,
  telemetry: Telemetry,
): (request: Request) => Promise<Response> {
  return (request) => {
    const route = routeTemplate(routeOf(request));
    return telemetry.span(
      'lc.http',
      {
        'http.request.method': request.method,
        'http.route': route,
        'lc.http.compat_check': route === '/api/v1/meta',
      },
      async (span: SpanControl) => {
        try {
          const response = await inner(request);
          const length = Number(response.headers.get('Content-Length'));
          span.set({
            'http.response.status_code': response.status,
            ...(Number.isInteger(length) && length >= 0
              ? { 'lc.http.response_bytes': length }
              : {}),
          });
          return response;
        } catch (error) {
          if (error instanceof LoadcraftApiError) {
            span.set({ 'http.response.status_code': error.status });
            span.fail(codeOf(error.code));
          } else {
            span.fail('unknown');
          }
          throw error;
        }
      },
    );
  };
}

/** The wait for operation `kind`: how long it took, and whether it ended or the time limit did. */
export function observeWait<T extends { readonly status: string }>(
  telemetry: Telemetry,
  kind: string,
  ctx: Pick<ToolContext, 'clock'>,
  wait: () => Promise<T>,
): Promise<T> {
  return telemetry.span('lc.poll', { 'lc.operation.kind': kind }, async (span) => {
    const startedAt = ctx.clock.now();
    try {
      const outcome = await wait();
      span.set({
        'lc.wait.ms': Math.max(0, Math.round(ctx.clock.now() - startedAt)),
        'lc.operation.final': outcome.status === 'done',
        'lc.wait.timed_out': outcome.status === 'running',
      });
      return outcome;
    } catch (error) {
      span.set({ 'lc.wait.ms': Math.max(0, Math.round(ctx.clock.now() - startedAt)) });
      if (error instanceof ToolError || error instanceof LoadcraftApiError) {
        span.fail(codeOf(error.code));
      }
      throw error;
    }
  });
}
