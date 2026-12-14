// `run_start_saved` (module run): Start a saved run now and follow it.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view.
// Consent: level 3 for the reason `traffic` (docs/consent-card.md, "A tool that sends the load of a
// run"): a card and the person's yes in the question the call ends with, every time; no argument carries the
// consent and nothing runs without the user's yes. The execute request has no body, so the plugin
// cannot lower the load of a saved run: everything unsafe is refused in `card`, before any question
// (a saved run the plugin cannot read, an environment whose limits the stored load is above or that
// is protected with no limits, a run under way on the environment, a data shortage), and `run` checks
// it all again against fresh reads after the yes and starts only when the card's facts still hold.
// The checks are those of `run_start` (src/tools/run/start.ts: `clampToEnvironment`, `refuseBusy`,
// `checkData`, the start lock); the run is recorded and followed as `run_start` does (`test_run`).
// Log: args "Start saved run {name}", result "run {run_id}: {status}" (both slots are given in
// `log.values`, the status being how the run ended or `running`).
// Card: "Start saved run {name}"; fields: Saved run, Target, environment, load.

import { createHash } from 'node:crypto';

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { OPERATIONS } from '../../http/generated/operations.js';
import { settleAll, type OpOutput } from '../../http/operation.js';
import { mergeUpdates } from '../../outcome.js';
import { PROFILE_TYPES, type Profile } from '../../profiles/presets.js';
import {
  cardViewStartSaved,
  limitsSentence,
  renderStartSaved,
  type StartSavedData,
  type StartSavedFacts,
} from '../../render/run/startSaved.js';
import {
  dataShortage,
  renderRunStarted,
  shape,
  type RunStartData,
} from '../../render/views/run.js';
import { createResolver, type RunTarget } from '../../resolve/handles.js';
import { startOperation } from '../kit/operation.js';
import { callBackend, content, type CallContext } from '../moduleCall.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { getSavedRun } from './getSaved.js';
import { RUN_START_SAVED } from './meta.generated.js';
import { asProfile, type TestRunSaved } from './saved.js';
import {
  checkData,
  clampToEnvironment,
  dataRows,
  ENVIRONMENT_NAME_LIMIT,
  getCompat,
  getRunEnvironment,
  labelOf,
  refuseBusy,
  sameLoad,
  withStartLock,
} from './start.js';
import { testRunOperation } from './wait.js';

/** POST /projects/{project_id}/gatling/saved-runs/{saved_run_id}/execute (REST API v1) */
export function executeSavedRun(
  ctx: CallContext,
  path: { readonly project_id: string; readonly saved_run_id: string },
): Promise<
  OpOutput<'execute_saved_run_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__execute_post'>
> {
  return callBackend(
    ctx,
    'execute_saved_run_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__execute_post',
    { path },
  );
}

const NAME_LIMIT = 120;
const CRON_LIMIT = 60;
const ORIGIN_LIMIT = 200;
/** The pre-flights of the data: POSTs that only read, so the card may send them (by the contract's own paths). */
const PREFLIGHTS = [
  OPERATIONS
    .preflight_composition_feeders_api_v1_projects__project_id__gatling_compositions__composition_id__feeders_preflight_post
    .path,
  OPERATIONS.feeder_preflight_api_v1_projects__project_id__gatling_executions_preflight_post.path,
];

type Saved =
  OpOutput<'get_saved_run_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__get'>;
type Record_ = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record_ =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const thresholdsOf = z.array(
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('responseTime'), percentile: z.literal(95), max_ms: z.number() }),
    z.object({ type: z.literal('failedRequests'), max_percent: z.number() }),
  ]),
);

/**
 * The load a saved run stores, as the profile the limits and the data check are weighed with. The
 * saved run is sent as it is stored, so nothing is made up here: a workload of a kind the plugin does
 * not model, or one without users, is `null` (the call is refused, never guessed).
 */
export function profileOf(workload: Record_ | null): Profile | null {
  if (workload === null) return null;
  const inner = isRecord(workload['value']) ? workload['value'] : workload;
  const { type, vusers, ramp, hold } = inner;
  if (typeof type !== 'string' || !(PROFILE_TYPES as readonly string[]).includes(type)) return null;
  if (typeof vusers !== 'number' || !Number.isInteger(vusers) || vusers < 1) return null;
  const seconds = (value: unknown): number | null =>
    value === undefined ? 0 : typeof value === 'number' && value >= 0 ? value : null;
  const ramps = seconds(ramp);
  const holds = seconds(hold);
  if (ramps === null || holds === null) return null;
  return { type: type as Profile['type'], vusers, ramp: ramps, hold: holds };
}

/** The thresholds the saved run stores, for the record of the run; none the plugin can read is none. */
function storedThresholds(workload: Record_ | null): TestRunSaved['thresholds'] {
  const inner = workload !== null && isRecord(workload['value']) ? workload['value'] : workload;
  const parsed = thresholdsOf.safeParse(inner?.['thresholds']);
  return parsed.success ? parsed.data : [];
}

/** The origin of the saved target address: no credentials, path, query or fragment. */
export function originOf(ctx: ToolContext, raw: string | null): string | null {
  if (raw === null) return null;
  try {
    return content(ctx, new URL(raw).origin, ORIGIN_LIMIT);
  } catch {
    return null;
  }
}

/** The digest of the fields the card is bound to: a change of any one is a new card. */
export function bindingOf(saved: Saved): string {
  return createHash('sha256')
    .update(
      canonical({
        scenario_id: saved.scenario_id,
        composite_id: saved.composite_id,
        environment_id: saved.environment_id,
        target_base_url: saved.target_base_url,
        workload: saved.workload,
        cron_expression: saved.cron_expression,
        schedule_enabled: saved.schedule_enabled,
        paused: saved.paused,
        feeder_bindings: saved.feeder_bindings,
      }),
    )
    .digest('hex');
}

export function unreadable(
  ctx: ToolContext,
  saved: Saved,
  code: RefusalCodes['unreadable'] = 'run_saved_unreadable',
): ToolError {
  return new ToolError(code, {
    params: { name: content(ctx, saved.name, NAME_LIMIT) },
  });
}

interface Assessment {
  readonly project: { readonly id: string; readonly name: string };
  readonly saved: Saved;
  readonly target: RunTarget;
  readonly environment: Awaited<ReturnType<typeof getRunEnvironment>>;
  readonly profile: Profile;
  readonly demand: Awaited<ReturnType<typeof checkData>>;
  readonly joined: string | null;
  readonly facts: StartSavedFacts;
}

/** The codes a refusal of a saved run uses: the start of a run, or a schedule that will start runs. */
export interface RefusalCodes {
  readonly over: 'run_saved_over_limits' | 'run_schedule_over_limits';
  readonly unreadable: 'run_saved_unreadable' | 'run_schedule_unreadable';
}

const START_CODES: RefusalCodes = {
  over: 'run_saved_over_limits',
  unreadable: 'run_saved_unreadable',
};

export interface WeighedSavedRun {
  readonly resolver: ReturnType<typeof createResolver>;
  readonly project: { readonly id: string; readonly name: string };
  readonly saved: Saved;
  readonly target: RunTarget;
  readonly environment: Awaited<ReturnType<typeof getRunEnvironment>>;
  readonly profile: Profile;
  readonly caps: StartSavedFacts['environment']['caps'];
}

/**
 * Reads a saved run, its target and its environment and refuses a load the environment's limits do not
 * allow: the saved load is sent as it is stored (a start has no body, a schedule runs it unchanged), so
 * it is never lowered here: a load above the limits, a protected environment with no limits, limits
 * that cannot be read, or a saved run the plugin cannot weigh, is refused. Sends nothing.
 */
export async function weighSavedRun(
  ctx: ToolContext,
  savedRunId: string,
  codes: RefusalCodes = START_CODES,
): Promise<WeighedSavedRun> {
  await getCompat(ctx);
  const resolver = createResolver(ctx);
  const project = await resolver.project(undefined);
  const saved = await getSavedRun(ctx, { project_id: project.id, saved_run_id: savedRunId });
  const profile = profileOf(saved.workload);
  const targetId = saved.scenario_id ?? saved.composite_id;
  if (saved.environment_id === null || profile === null || targetId === null) {
    throw unreadable(ctx, saved, codes.unreadable);
  }
  const [handle, environment] = await settleAll([
    saved.scenario_id === null
      ? resolver.composition(project.id, targetId)
      : resolver.scenario(project.id, targetId),
    getRunEnvironment(ctx, project.id, saved.environment_id),
  ]);
  const target: RunTarget = {
    kind: saved.scenario_id === null ? 'composition' : 'scenario',
    ...handle,
  };
  const { caps } = environment;
  const refuseOver = (): never => {
    throw new ToolError(codes.over, {
      params: {
        name: content(ctx, saved.name, NAME_LIMIT),
        load: shape(profile, ctx.t),
        environment: content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT),
        limit: limitsSentence(caps ?? {}, ctx.t),
      },
    });
  };
  if (
    environment.protected &&
    caps !== null &&
    caps.maxVu === undefined &&
    caps.maxRps === undefined
  ) {
    refuseOver();
  }
  const limited = clampToEnvironment(ctx, environment, profile);
  if (limited.result.clamped) refuseOver();
  return { resolver, project, saved, target, environment, profile, caps: limited.caps };
}

/**
 * Reads everything the start depends on and refuses what is not safe, sending nothing that loads the
 * target. The card and the start after the yes both go through it, so the yes is judged on fresh reads.
 */
async function assess(ctx: ToolContext, savedRunId: string): Promise<Assessment> {
  const { resolver, project, saved, target, environment, profile, caps } = await weighSavedRun(
    ctx,
    savedRunId,
  );
  const joined = await refuseBusy(ctx, resolver, project.id, environment, target, profile);
  const demand = await checkData(ctx, project.id, target, environment.id, profile);
  if (!demand.ready) {
    throw new ToolError('data_not_ready', {
      params: {
        rows: dataShortage(demand, ctx.t),
        environment: content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT),
      },
      details: { slots: dataRows(demand) },
    });
  }
  const facts: StartSavedFacts = {
    saved_run_id: saved.id,
    name: content(ctx, saved.name, NAME_LIMIT),
    target: { kind: target.kind, name: content(ctx, target.name, ENVIRONMENT_NAME_LIMIT) },
    origin: originOf(ctx, saved.target_base_url),
    environment: {
      name: content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT),
      protected: environment.protected,
      caps,
    },
    label: labelOf(profile.type),
    profile,
    schedule:
      saved.cron_expression === null
        ? null
        : {
            cron: content(ctx, saved.cron_expression, CRON_LIMIT),
            state: saved.paused ? 'paused' : saved.schedule_enabled ? 'on' : 'off',
          },
    running: joined === undefined ? null : resolver.shortExecution(joined.executionId),
    binding: bindingOf(saved),
  };
  return {
    project,
    saved,
    target,
    environment,
    profile,
    demand,
    joined: joined === undefined ? null : joined.executionId,
    facts,
  };
}

export const runStartSaved = moduleTool(RUN_START_SAVED, {
  title: 'Start a saved run now and follow it',
  input: {
    saved_run_id: uuidArgument().describe('The saved run to start (run_get_saved lists them).'),
  },
  readsByPost: PREFLIGHTS,
  async card(ctx, args) {
    const { facts } = await assess(ctx, args.saved_run_id.toLowerCase());
    return { facts };
  },
  cardView: cardViewStartSaved,
  async run(ctx, args, facts) {
    const savedRunId = args.saved_run_id.toLowerCase();
    const resolver = createResolver(ctx);
    const project = await resolver.project(undefined);
    // the lock is per environment: the saved run is read once to know which
    const first = await getSavedRun(ctx, { project_id: project.id, saved_run_id: savedRunId });
    if (first.environment_id === null) throw unreadable(ctx, first);
    return withStartLock(project.id, first.environment_id, async () => {
      const now = await assess(ctx, savedRunId);
      if (canonical(now.facts) !== canonical(facts)) {
        throw new ToolError('run_saved_changed', { params: { name: now.facts.name } });
      }
      const { saved, target, environment, profile, demand } = now;
      const name = now.facts.name;
      const path = { project_id: project.id, saved_run_id: savedRunId };
      const thresholds = storedThresholds(saved.workload);
      const projectName = content(ctx, project.name, ENVIRONMENT_NAME_LIMIT);
      const caps = now.facts.environment.caps;
      let started: RunStartData | undefined;
      const outcome = await startOperation(ctx, testRunOperation, {
        matches: (run) =>
          run.project.id === project.id &&
          run.environment.id === environment.id &&
          run.target.id === target.id &&
          sameLoad(run.effective, profile),
        start: async () => {
          const answer = await executeSavedRun(ctx, path);
          const startedAt = ctx.clock.now();
          const dataCheck = dataRows(demand);
          const label = labelOf(profile.type);
          const record: TestRunSaved = {
            project: { id: project.id, name: projectName },
            target: {
              kind: target.kind,
              id: target.id,
              name: content(ctx, target.name, ENVIRONMENT_NAME_LIMIT),
            },
            environment: {
              id: environment.id,
              name: now.facts.environment.name,
              protected: environment.protected,
              caps,
            },
            label,
            requested: asProfile(profile),
            effective: asProfile(profile),
            clamped: false,
            thresholds,
            dataCheck,
            startedAt,
          };
          const link = ctx.services.links.executionLive(project.id, answer.execution_id);
          started = {
            execution: {
              id: answer.execution_id,
              handle: resolver.shortExecution(answer.execution_id),
            },
            target: { kind: target.kind, name: record.target.name },
            environment: { name: record.environment.name, protected: environment.protected, caps },
            label,
            requested: profile,
            effective: profile,
            clamped: false,
            thresholds,
            dataCheck,
            link: link.url,
          };
          return { id: answer.execution_id, saved: record };
        },
      });
      const saved_run = { id: saved.id, name };
      const executionId =
        outcome.status === 'done'
          ? outcome.data.execution.id
          : (started?.execution.id ?? outcome.operation.slice(outcome.operation.indexOf(':') + 1));
      const status = outcome.status === 'done' ? outcome.data.end.outcome : 'running';
      const mine = {
        ids: { run_id: executionId },
        checks: {
          run: {
            started: { ok: true },
            ...(outcome.status === 'done'
              ? { finished: { ok: outcome.data.end.outcome === 'completed' } }
              : {}),
          },
        },
        log: { values: { name, run_id: executionId, status } },
      };
      if (outcome.status === 'done') {
        const data: StartSavedData = { ...outcome.data, saved_run, run_id: executionId, status };
        return { ...outcome, data, update: mergeUpdates(outcome.update, mine) ?? mine };
      }
      // The wait ended before the run did: the model sees the text only, so the lines of the start
      // and the live page go in front of the progress, as they will in the final view.
      const lines =
        started === undefined
          ? [
              ctx.t('runStart.joined', {
                target: content(ctx, target.name, ENVIRONMENT_NAME_LIMIT),
                environment: now.facts.environment.name,
                handle: outcome.operation,
              }),
              `↗ ${ctx.services.links.executionLive(project.id, executionId).url}`,
            ]
          : [renderRunStarted(started, ctx.t), `↗ ${started.link}`];
      const message = [
        ctx.t('run_start_saved.result', { name }),
        ...lines,
        outcome.data.message,
      ].join('\n');
      return {
        ...outcome,
        data: { ...outcome.data, message },
        update: mergeUpdates(outcome.update, mine) ?? mine,
      };
    });
  },
  render: renderStartSaved,
});
