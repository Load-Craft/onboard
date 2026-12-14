// `functional_start_run` (module functional): Start a functional run of flows with chosen test
// types on an environment (or rerun with retry_of); returns a handle on timeout.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. Without `run` and `render` the tool is registered but not offered to the client, and a call
// answers `not_implemented` (docs/module-tools.md: how to write it).
// Log: args "Start a functional run of {n} flows on {env}", result "functional run {run_id}:
// {status}": the data of the result carries the fields.
// Consent: level 3 for the reason `traffic` (docs/consent-card.md, "A tool that sends the load of a
// run to the target"), no lowering: a card and the person's yes in the question the call ends with, every time, no
// argument carries it, nothing runs without the user's yes. The card is read-only: the flows (names,
// versions), the test types, the environment (name, protection, the origin of its address) and, for a
// retry, the old run; an unknown id is refused locally, naming ids only, and a retry of a run that is
// not finished too. The card is bound to those facts (a flow edited, an environment moved to another
// address is a new card); after the yes `run` reads it all again under the start lock of the
// environment and starts only when nothing changed. Nothing but the four fields of the catalog is
// sent (never a workload or runtime parameters). The run is followed through its status (kind
// `functional_run`); a run still going returns the handle.
// Card: "Start a functional run of {n} flows on {env}"; fields: Flows, Test types, Environment,
// Rerun of.

import { createHash } from 'node:crypto';

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { settleAll } from '../../http/operation.js';
import { defineOperationKind } from '../../ops/operation.js';
import { mergeUpdates, type DoneOutcome } from '../../outcome.js';
import {
  cardViewStartRun,
  renderStartRun,
  startedLine,
  startWarningLines,
  type RunSummary,
  type StartRunData,
  type StartRunFacts,
} from '../../render/functional/startRun.js';

import type { OpOutput } from '../../http/operation.js';
import { callBackend, content, type BodyOf, type CallContext } from '../moduleCall.js';
import { startOperation } from '../kit/operation.js';
import {
  isUuid,
  ownDoc,
  projectIdOf,
  refIdOrNone,
  refuseRule,
  thirdParty,
} from '../kit/transitional.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { listProjectEnvironments } from '../project/getEnvs.js';
import { inheritedOf } from '../../contract/environmentInheritance.js';
import { withStartLock } from '../run/start.js';
import { getExecution } from './getRuns.js';
import { getTestFlow } from './getFlows.js';
import { listProjectTestTypes } from './getTestTypes.js';
import { FUNCTIONAL_START_RUN } from './meta.generated.js';

/** POST /projects/{project_id}/execute (REST API v1) */
export function executeAdhoc(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: BodyOf<'execute_adhoc_api_v1_projects__project_id__execute_post'>,
): Promise<OpOutput<'execute_adhoc_api_v1_projects__project_id__execute_post'>> {
  return callBackend(ctx, 'execute_adhoc_api_v1_projects__project_id__execute_post', {
    path,
    body,
  });
}

/** POST /projects/{project_id}/executions/{execution_id}/retry (REST API v1) */
export function retryExecution(
  ctx: CallContext,
  path: { readonly project_id: string; readonly execution_id: string },
  body: BodyOf<'retry_execution_api_v1_projects__project_id__executions__execution_id__retry_post'>,
): Promise<
  OpOutput<'retry_execution_api_v1_projects__project_id__executions__execution_id__retry_post'>
> {
  return callBackend(
    ctx,
    'retry_execution_api_v1_projects__project_id__executions__execution_id__retry_post',
    { path, body },
  );
}

/** POST /projects/{project_id}/executions/{execution_id}/cancel (REST API v1) */
export function cancelExecution(
  ctx: CallContext,
  path: { readonly project_id: string; readonly execution_id: string },
  body: BodyOf<'cancel_execution_api_v1_projects__project_id__executions__execution_id__cancel_post'>,
): Promise<
  OpOutput<'cancel_execution_api_v1_projects__project_id__executions__execution_id__cancel_post'>
> {
  return callBackend(
    ctx,
    'cancel_execution_api_v1_projects__project_id__executions__execution_id__cancel_post',
    { path, body },
  );
}

const MAX_IDS = 50;
const NAME_LIMIT = 120;
const ERROR_LIMIT = 300;
/** A sentence of the backend about the run, in the answer of its start. */
const WARNING_LIMIT = 300;
const ITEMS_SHOWN = 20;
const FINISHED = ['completed', 'failed', 'cancelled'] as const;

// ---- the operation: a functional run, followed through its status ------------------------------

const runSaved = z.object({
  project: z.object({ id: z.string() }),
  environment: z.object({ id: z.string(), name: z.string(), protected: z.boolean() }),
  flows: z.object({
    count: z.number(),
    items: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
  flowIds: z.array(z.string()),
  testTypes: z.number(),
  retryOf: z.string().nullable(),
  stopOnFirstFailure: z.boolean(),
  startedAt: z.number(),
  /** What the start answered about the run, masked; absent when it said nothing (and in an entry written before). */
  warnings: z.array(z.string()).optional(),
});
type RunSaved = z.infer<typeof runSaved>;

interface RunState {
  readonly status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  readonly summary: RunSummary;
  readonly error: string | null;
}

const isFinished = (status: RunState['status']): boolean =>
  (FINISHED as readonly string[]).includes(status);

export const functionalRunOperation = defineOperationKind<RunState, StartRunData, RunSaved>({
  kind: 'functional_run',
  saved: runSaved,
  initial: () => ({
    status: 'pending',
    summary: {
      total_flows: 0,
      completed_flows: 0,
      passed_flows: 0,
      failed_flows: 0,
      total_validations: 0,
      passed_validations: 0,
      failed_validations: 0,
    },
    error: null,
  }),
  // No channel: the state of the run is on its row; a 404 means LoadCraft forgot the run.
  async recover(ctx, id, saved) {
    const row = await getExecution(ctx, { project_id: saved.project.id, execution_id: id });
    return {
      status: row.status,
      summary: {
        total_flows: row.total_flows,
        completed_flows: row.completed_flows,
        passed_flows: row.passed_flows,
        failed_flows: row.failed_flows,
        total_validations: row.total_validations,
        passed_validations: row.passed_validations,
        failed_validations: row.failed_validations,
      },
      error: row.error_message === null ? null : content(ctx, row.error_message, ERROR_LIMIT),
    };
  },
  recoverIsRead: true,
  cancel: async (ctx, id, saved) =>
    (await cancelExecution(ctx, { project_id: saved.project.id, execution_id: id }, {})).cancelled,
  isTerminal: (state) => isFinished(state.status),
  ended: (state) =>
    state.status === 'failed' || state.status === 'cancelled' ? state.status : undefined,
  describe: (state, t) => ({
    message: t('functional_start_run.progress', {
      status: state.status,
      done: state.summary.completed_flows,
      total: state.summary.total_flows,
    }),
    ...(state.summary.total_flows > 0
      ? { fraction: Math.min(1, state.summary.completed_flows / state.summary.total_flows) }
      : {}),
  }),
  finish(_ctx, id, state, saved): Promise<DoneOutcome<StartRunData>> {
    return Promise.resolve({
      status: 'done',
      data: dataOf(id, state, saved),
    });
  },
  view: renderStartRun,
});

function dataOf(id: string, state: RunState, saved: RunSaved): StartRunData {
  return {
    run_id: id,
    status: state.status,
    env: saved.environment,
    flows: saved.flows,
    test_types: saved.testTypes,
    retry_of: saved.retryOf,
    stop_on_first_failure: saved.stopOnFirstFailure,
    summary: state.summary,
    error: state.error,
    ...(saved.warnings === undefined || saved.warnings.length === 0
      ? {}
      : { warnings: saved.warnings }),
  };
}

// ---- what a call asks for ------------------------------------------------------------------------

interface Wanted {
  readonly flowIds: readonly string[];
  readonly typeIds: readonly string[];
  readonly envId: string | undefined;
  readonly retryOf: string | undefined;
  readonly stop: boolean;
}

/** `a, b ,c` as ids: each a UUID, lower case, no duplicates, at least one and at most 50. */
function idsOf(text: string, name: string): string[] {
  const parts = text.split(',').map((part) => part.trim().toLowerCase());
  if (parts.length === 0 || parts.some((part) => part === '' || !isUuid(part))) {
    refuseRule('start_run_ids', { name });
  }
  const ids = [...new Set(parts)];
  if (ids.length > MAX_IDS) refuseRule('start_run_too_many', { name });
  return ids;
}

function wantedOf(
  ctx: ToolContext,
  args: {
    readonly flow_ids?: string | undefined;
    readonly test_type_ids?: string | undefined;
    readonly env?: string | undefined;
    readonly retry_of?: string | undefined;
    readonly stop_on_first_failure: boolean;
  },
): Wanted {
  if (args.retry_of !== undefined) {
    if (
      args.flow_ids !== undefined ||
      args.test_type_ids !== undefined ||
      args.env !== undefined ||
      args.stop_on_first_failure
    ) {
      refuseRule('start_run_retry_args');
    }
    return {
      flowIds: [],
      typeIds: [],
      envId: undefined,
      retryOf: args.retry_of.toLowerCase(),
      stop: false,
    };
  }
  const chosen = ctx.state.process()?.choices.functional;
  const given = (text: string | undefined, kept: readonly string[] | undefined, name: string) => {
    const joined = text ?? (kept !== undefined && kept.length > 0 ? kept.join(',') : undefined);
    if (joined === undefined) throw new ToolError('missing_argument', { params: { name } });
    return idsOf(joined, name);
  };
  const envId =
    refIdOrNone(ctx, 'env', args.env, 'choices.functional.env_id') ??
    refIdOrNone(ctx, 'env', undefined, 'ids.env_id');
  if (envId === undefined) throw new ToolError('missing_argument', { params: { name: 'env' } });
  return {
    flowIds: given(args.flow_ids, chosen?.flow_ids, 'flow_ids'),
    typeIds: given(args.test_type_ids, chosen?.test_type_ids, 'test_type_ids'),
    envId: envId.toLowerCase(),
    retryOf: undefined,
    stop: args.stop_on_first_failure,
  };
}

const unknownIds = (kind: string, ids: readonly string[]): ToolError =>
  new ToolError('functional_run_unknown', { params: { kind, ids: ids.join(', ') } });

const digest = (value: unknown): string =>
  createHash('sha256').update(canonical(value)).digest('hex').slice(0, 16);

interface Assessment {
  readonly projectId: string;
  readonly flowIds: readonly string[];
  readonly typeIds: readonly string[];
  readonly envId: string;
  readonly retryOf: string | undefined;
  readonly facts: StartRunFacts;
}

/** Reads what a start depends on and refuses what cannot run, sending nothing that starts a run. */
async function assess(ctx: ToolContext, wanted: Wanted): Promise<Assessment> {
  const projectId = projectIdOf(ctx, undefined);
  const path = { project_id: projectId };
  let flowIds = wanted.flowIds;
  let typeIds = wanted.typeIds;
  let envId = wanted.envId;
  let retry: StartRunFacts['retry'] = null;
  if (wanted.retryOf !== undefined) {
    let old;
    try {
      old = await getExecution(ctx, { project_id: projectId, execution_id: wanted.retryOf });
    } catch (error) {
      if (error instanceof LoadcraftApiError && error.status === 404) {
        throw unknownIds('run', [wanted.retryOf]);
      }
      throw error;
    }
    if (!(FINISHED as readonly string[]).includes(old.status)) {
      throw new ToolError('functional_run_not_finished', {
        params: { run: old.id, status: old.status },
      });
    }
    const snapshot = old.config_snapshot as { flow_ids?: unknown; test_type_ids?: unknown };
    const texts = (value: unknown): string[] | undefined =>
      Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : undefined;
    flowIds = texts(snapshot.flow_ids) ?? Object.keys(old.flow_versions);
    typeIds = texts(snapshot.test_type_ids) ?? [];
    envId = old.environment_id ?? undefined;
    if (envId === undefined) throw new ToolError('missing_argument', { params: { name: 'env' } });
    retry = { id: old.id, status: old.status, flows: flowIds.length };
  }
  if (envId === undefined) throw new ToolError('missing_argument', { params: { name: 'env' } });
  const wantedEnv = envId;
  const [environments, flows, types] = await settleAll([
    listProjectEnvironments(ctx, path),
    settleAll(
      flowIds.map(async (id) => {
        try {
          return await getTestFlow(ctx, { flow_id: id });
        } catch (error) {
          if (error instanceof LoadcraftApiError && error.status === 404) return null;
          throw error;
        }
      }),
    ),
    wanted.retryOf !== undefined && typeIds.length === 0
      ? Promise.resolve(null)
      : listProjectTestTypes(ctx, path),
  ]);
  const environment = environments.items.find((item) => item.id === wantedEnv);
  if (environment === undefined) throw new ToolError('not_found', { params: { available: '' } });
  const missingFlows = flowIds.filter((_, at) => flows[at] === null);
  if (missingFlows.length > 0) throw unknownIds('flow', missingFlows);
  const known = new Map((types?.items ?? []).map((item) => [item.id, item]));
  const missingTypes = typeIds.filter((id) => !known.has(id));
  if (types !== null && missingTypes.length > 0) throw unknownIds('test type', missingTypes);
  const shownFlows = flows.flatMap((flow) =>
    flow === null
      ? []
      : [
          {
            id: flow.id,
            name: thirdParty(ctx, flow.name, NAME_LIMIT),
            fp: digest({ version: flow.version, updated_at: flow.updated_at }),
          },
        ],
  );
  const origin = ((): string | null => {
    try {
      return content(ctx, new URL(environment.base_url).origin, 200);
    } catch {
      return null;
    }
  })();
  const envName = thirdParty(ctx, environment.name, NAME_LIMIT);
  const facts: StartRunFacts = {
    n: shownFlows.length,
    env: envName,
    environment: {
      id: environment.id,
      name: envName,
      // its own flag or the one its parent passes on: what the backend runs it as
      protected: inheritedOf(environment).effective_protected,
      origin,
      address: digest(environment.base_url),
    },
    flows: shownFlows,
    types: {
      ids: [...typeIds],
      count: typeIds.length,
      names: typeIds.flatMap((id) => {
        const type = known.get(id);
        return type === undefined ? [] : [thirdParty(ctx, type.effective_display_name, NAME_LIMIT)];
      }),
    },
    retry,
    stop_on_first_failure: wanted.stop,
  };
  return { projectId, flowIds, typeIds, envId: wantedEnv, retryOf: wanted.retryOf, facts };
}

export const functionalStartRun = moduleTool(FUNCTIONAL_START_RUN, {
  title: 'Start a functional run of flows with chosen test types on an environment',
  input: {
    flow_ids: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe(
        'The flows to run, ids comma-separated (1-50); default: the choice of this workspace. Not with retry_of.',
      ),
    test_type_ids: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe(
        'The test types to use, ids comma-separated (1-50); default: the choice of this workspace. Not with retry_of.',
      ),
    env: uuidArgument()
      .optional()
      .describe(
        'The environment; default: the choice of this workspace, else the current environment.',
      ),
    retry_of: uuidArgument()
      .optional()
      .describe('A finished functional run to run again with the same flows and test types.'),
    stop_on_first_failure: z
      .boolean()
      .default(false)
      .describe('true: stop the run at the first failed test.'),
  },
  async card(ctx, args) {
    const assessed = await assess(ctx, wantedOf(ctx, args));
    return { facts: assessed.facts };
  },
  cardView: cardViewStartRun,
  async run(ctx, args, facts) {
    const wanted = wantedOf(ctx, args);
    const first = await assess(ctx, wanted);
    return withStartLock(first.projectId, first.envId, async () => {
      const now = await assess(ctx, wanted);
      if (canonical(now.facts) !== canonical(facts)) {
        throw new ToolError('functional_run_changed');
      }
      const path = { project_id: now.projectId };
      const record = (): Omit<RunSaved, 'startedAt'> => ({
        project: { id: now.projectId },
        environment: {
          id: now.facts.environment.id,
          name: now.facts.environment.name,
          protected: now.facts.environment.protected,
        },
        flows: {
          count: now.facts.flows.length,
          items: now.facts.flows
            .slice(0, ITEMS_SHOWN)
            .map((flow) => ({ id: flow.id, name: flow.name })),
        },
        flowIds: [...now.flowIds],
        testTypes: now.facts.types.count,
        retryOf: now.retryOf ?? null,
        stopOnFirstFailure: now.facts.stop_on_first_failure,
      });
      let started: StartRunData | undefined;
      const outcome = await startOperation(ctx, functionalRunOperation, {
        matches: (saved) =>
          saved.project.id === now.projectId &&
          saved.environment.id === now.envId &&
          saved.retryOf === (now.retryOf ?? null) &&
          canonical([...saved.flowIds].sort()) === canonical([...now.flowIds].sort()) &&
          saved.testTypes === now.facts.types.count,
        start: async () => {
          const answer =
            now.retryOf === undefined
              ? await executeAdhoc(ctx, path, {
                  flow_ids: [...now.flowIds],
                  test_type_ids: [...now.typeIds],
                  environment_id: now.envId,
                  stop_on_first_failure: args.stop_on_first_failure,
                } as BodyOf<'execute_adhoc_api_v1_projects__project_id__execute_post'>)
              : await retryExecution(ctx, { ...path, execution_id: now.retryOf }, {});
          // LoadCraft's own sentences about the run, naming hosts, headers and flows: masked as its own
          // text (the word after a header's name, `X-QA-Key inherited`, is a word), one line each
          const warnings = (answer.warnings ?? []).map((text) => ownDoc(ctx, text, WARNING_LIMIT));
          const saved: RunSaved = {
            ...record(),
            startedAt: ctx.clock.now(),
            ...(warnings.length === 0 ? {} : { warnings }),
          };
          started = dataOf(
            answer.execution_id,
            {
              status: 'pending',
              summary: {
                total_flows: now.facts.flows.length,
                completed_flows: 0,
                passed_flows: 0,
                failed_flows: 0,
                total_validations: 0,
                passed_validations: 0,
                failed_validations: 0,
              },
              error: null,
            },
            saved,
          );
          return { id: answer.execution_id, saved };
        },
      });
      const runId =
        outcome.status === 'done'
          ? outcome.data.run_id
          : (started?.run_id ?? outcome.operation.slice(outcome.operation.indexOf(':') + 1));
      const status = outcome.status === 'done' ? outcome.data.status : 'running';
      const mine = {
        ids: { functional_run_id: runId },
        ...(outcome.status === 'done'
          ? { checks: { functional: { run_finished: { ok: status === 'completed' } } } }
          : {}),
        log: { values: { n: now.facts.n, env: now.facts.env, run_id: runId, status } },
      };
      if (outcome.status === 'done') {
        return { ...outcome, update: mergeUpdates(outcome.update, mine) ?? mine };
      }
      // The wait ended before the run did: the model sees the text only, so the line of the start
      // and the warnings of the start go in front of the progress, as they are in the final view.
      const line = startedLine(
        started ?? {
          run_id: runId,
          env: record().environment,
          flows: record().flows,
          test_types: now.facts.types.count,
          retry_of: now.retryOf ?? null,
        },
        ctx.t,
      );
      return {
        ...outcome,
        data: {
          ...outcome.data,
          message: [
            line,
            ...startWarningLines(started?.warnings ?? [], ctx.t),
            outcome.data.message,
          ].join('\n'),
        },
        update: mergeUpdates(outcome.update, mine) ?? mine,
      };
    });
  },
  render: renderStartRun,
});
