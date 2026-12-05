// The start of a test run, in the order that keeps load off a system until everything about it is
// known: resolve the target and the environment, refuse a protected environment without limits,
// clamp every phase to the environment's limits before start, ask for the user's confirmation,
// check the data under the clamped load, start, and record the run. No step before the last two
// sends anything that starts load.

import * as z from 'zod';

import { preflightCompositionFor, preflightScenarioFor, type DataDemand } from '../../api/data.js';
import {
  getRunEnvironment,
  listActiveRuns,
  readRun,
  type RunCaps,
  type SlaThreshold,
} from '../../api/executions.js';
import { getCompat } from '../../api/status.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { createLockTable, withLock } from '../../ops/lock.js';
import { findAllRunning } from '../../ops/operation.js';
import { clampProfile, lowestLimit, type ClampResult } from '../../profiles/caps.js';
import { buildPresets, type Profile, type ProfileType } from '../../profiles/presets.js';
import { num } from '../../render/primitives.js';
import { dataShortage, type RunDataSlot } from '../../render/views/run.js';
import {
  createResolver,
  type Handle,
  type Resolver,
  type RunTarget,
} from '../../resolve/handles.js';
import { content } from '../moduleCall.js';
import { asProfile, profileSchema, testRunSaved, type TestRunSaved } from './saved.js';
import { testRunOperation } from './wait.js';
import { settleAll } from '../../http/operation.js';

export { asProfile, profileSchema, testRunSaved, type TestRunSaved };
// the reads of the environment and the version, for the tools of module run that start a run
export { getCompat, getRunEnvironment };

/** Stress stairs reach `5 × max(vusers / 5, 1)` new users per second. */
const STRESS_MIN_TOP = 5;

/** Longest environment name quoted in a refusal. */
export const ENVIRONMENT_NAME_LIMIT = 80;

export const thresholdsSchema = z.strictObject({
  p95_ms: z.number().int().positive().optional(),
  error_rate_pct: z.number().min(0).max(100).optional(),
});

export interface StartArgs {
  readonly scenario: string;
  readonly environment: string;
  readonly profile: z.infer<typeof profileSchema>;
  readonly thresholds?: z.infer<typeof thresholdsSchema> | undefined;
  readonly project?: string | undefined;
}

/** A test of this target on this environment is still running: nothing is sent, the call joins it. */
export interface JoinedRun {
  readonly kind: 'joined';
  readonly executionId: string;
  readonly saved: TestRunSaved;
}

/** A run the workspace recorded, on this environment, that LoadCraft still runs; newest first. */
interface LiveRun {
  readonly executionId: string;
  readonly saved: TestRunSaved;
}

/**
 * Runs of any target on this environment that the workspace recorded and LoadCraft still runs. A
 * second load on an environment under load would double it, whatever it is aimed at.
 */
export async function liveRunsOn(
  ctx: ToolContext,
  projectId: string,
  environmentId: string,
): Promise<LiveRun[]> {
  const recorded = findAllRunning(
    ctx,
    testRunOperation,
    (saved) => saved.project.id === projectId && saved.environment.id === environmentId,
  ).reverse();
  const live: LiveRun[] = [];
  for (const { id, saved } of recorded) {
    try {
      const row = await readRun(ctx, projectId, id);
      if (row.status === 'pending' || row.status === 'building' || row.status === 'running') {
        live.push({ executionId: id, saved });
      }
    } catch (error) {
      // A run LoadCraft does not know is not running; any other failure must not start a second one.
      if (!(error instanceof LoadcraftApiError && error.status === 404)) throw error;
    }
  }
  return live;
}

/** Runs of one environment under way in this process, so two calls at once cannot both start. */
const startLocks = createLockTable();

/** Runs `work` alone for this environment in this process: from the check for a running test to the record of the new one. */
export function withStartLock<T>(
  projectId: string,
  environmentId: string,
  work: () => Promise<T>,
): Promise<T> {
  return withLock(startLocks, `${projectId}:${environmentId}`, work);
}

export function sameLoad(a: StartArgs['profile'], b: Profile): boolean {
  return (
    a.type === b.type &&
    a.vusers === b.vusers &&
    (a.ramp ?? 0) === (b.ramp ?? 0) &&
    (a.hold ?? 0) === (b.hold ?? 0)
  );
}

/** `{p95_ms, error_rate_pct}` as `SlaThreshold` entries of `workload`. */
export function toThresholds(input: StartArgs['thresholds']): SlaThreshold[] {
  return [
    ...(input?.p95_ms === undefined
      ? []
      : [{ type: 'responseTime' as const, percentile: 95 as const, max_ms: input.p95_ms }]),
    ...(input?.error_rate_pct === undefined
      ? []
      : [{ type: 'failedRequests' as const, max_percent: input.error_rate_pct }]),
  ];
}

/** Product name of a profile type, as the run wizard and `run_plan` name it. */
export function labelOf(type: ProfileType): string {
  return buildPresets(1).find((preset) => preset.type === type)?.label ?? type;
}

/** Steps 2 and 3: the limits the run must respect, then the profile within them. */
export function clampToEnvironment(
  ctx: ToolContext,
  environment: { name: string; protected: boolean; caps: RunCaps | null },
  requested: Profile,
): { caps: RunCaps; result: ClampResult } {
  const name = content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT);
  const { caps } = environment;
  if (caps === null) {
    throw new ToolError('environment_caps_unreadable', { params: { environment: name } });
  }
  if (environment.protected && caps.maxVu === undefined && caps.maxRps === undefined) {
    throw new ToolError('environment_needs_caps', { params: { environment: name } });
  }
  const result = clampProfile(requested, caps);
  if (result.refusal === 'spike_needs_two_users') {
    throw new ToolError('spike_not_possible', {
      params: { environment: name, limit: num(lowestLimit(caps), ctx.t.locale) },
    });
  }
  if (result.refusal !== undefined) {
    // The backend refuses it too (`workload_not_held_by_environment_caps`): the one limit that
    // holds this profile is not set, and the other cannot bound it.
    throw new ToolError('workload_not_held_by_environment_caps', {
      params: {
        environment: name,
        cap: ctx.t(result.refusal === 'needs_max_vu' ? 'caps.word.max_vu' : 'caps.word.max_rps'),
      },
    });
  }
  // The stairs never climb below 5 new users per second, whatever `vusers` says: under a lower
  // limit some step would exceed it, so the run is not started at all.
  if (
    result.profile.type === 'stress' &&
    caps.maxRps !== undefined &&
    Math.max(result.profile.vusers, STRESS_MIN_TOP) > Math.floor(caps.maxRps)
  ) {
    throw new ToolError('stress_over_limit', {
      params: {
        environment: name,
        limit: num(Math.floor(caps.maxRps), ctx.t.locale),
        floor: num(STRESS_MIN_TOP, ctx.t.locale),
      },
    });
  }
  return { caps, result };
}

/** Step 5: the data check of the target under the load that will be sent. */
export async function checkData(
  ctx: ToolContext,
  projectId: string,
  target: RunTarget,
  environmentId: string,
  effective: Profile,
): Promise<DataDemand> {
  return target.kind === 'composition'
    ? preflightCompositionFor(ctx, projectId, target.id, effective)
    : preflightScenarioFor(ctx, projectId, target.id, effective, environmentId);
}

export function dataRows(demand: DataDemand): RunDataSlot[] {
  return demand.slots.map((slot) => ({
    slot: slot.label,
    dataset: slot.dataset,
    have: slot.have,
    need: slot.need,
  }));
}

/**
 * An environment under a test is not loaded a second time, whatever the new test is aimed at: the
 * same target with the same load joins the running test (returned); anything else is refused with
 * the handle and the live page of the one that runs, whether the workspace started it or another
 * session or the application did. Nothing is sent.
 */
export async function refuseBusy(
  ctx: ToolContext,
  resolver: Resolver,
  projectId: string,
  environment: { readonly id: string; readonly name: string },
  target: RunTarget,
  effective: Profile,
): Promise<JoinedRun | undefined> {
  const shownName = content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT);
  const live = await liveRunsOn(ctx, projectId, environment.id);
  const joined = live.find(
    (run) => run.saved.target.id === target.id && sameLoad(run.saved.effective, effective),
  );
  if (joined !== undefined) {
    return { kind: 'joined', executionId: joined.executionId, saved: joined.saved };
  }
  const running = live[0];
  if (running !== undefined) {
    const sameTarget = running.saved.target.id === target.id;
    throw new ToolError(sameTarget ? 'run_already_running' : 'run_environment_busy', {
      params: {
        target: content(ctx, target.name, ENVIRONMENT_NAME_LIMIT),
        environment: shownName,
        handle: `test_run:${running.executionId}`,
        link: ctx.services.links.executionLive(projectId, running.executionId).url,
      },
    });
  }

  // The same environment under a run started from elsewhere (another session, the application).
  const elsewhere = await listActiveRuns(ctx, projectId, environment.id, ctx.clock.now());
  const known = elsewhere.find((run) => run.onEnvironment);
  const other = known ?? elsewhere[0];
  if (other !== undefined) {
    throw new ToolError(known === undefined ? 'run_build_elsewhere' : 'run_environment_busy', {
      params: {
        target: content(ctx, target.name, ENVIRONMENT_NAME_LIMIT),
        environment: shownName,
        handle: resolver.shortExecution(other.id),
        link: ctx.services.links.executionLive(projectId, other.id).url,
      },
    });
  }
  return undefined;
}

/** What a start reads before it asks or starts: the target, the environment, the load within its limits, the data. */
export interface RunAssessment {
  readonly resolver: Resolver;
  readonly project: Handle;
  readonly target: RunTarget;
  readonly environment: Awaited<ReturnType<typeof getRunEnvironment>>;
  readonly caps: RunCaps;
  readonly requested: Profile;
  readonly effective: Profile;
  readonly clamped: boolean;
  readonly note: ClampResult['note'];
  /** A run of this target and load that is under way: the start joins it. */
  readonly joined: JoinedRun | undefined;
  readonly demand: DataDemand;
}

/**
 * Reads everything a start depends on and refuses what is not safe, sending nothing that starts load: the target
 * and the environment (the model names the environment, nothing is picked for it), the limits of the environment
 * (a protected one with none is refused), the load within them, a test already under way on the environment, and
 * the data for exactly the load that will be sent. The card and the start after the yes both go through it, so the
 * yes is judged on fresh reads. The caller holds the start lock when it is going to start.
 */
export async function assessRun(
  ctx: ToolContext,
  args: {
    readonly target: string;
    readonly environmentId: string;
    readonly profile: z.infer<typeof profileSchema>;
  },
): Promise<RunAssessment> {
  await getCompat(ctx);
  const resolver = createResolver(ctx);
  const project: Handle = await resolver.project(undefined);
  const [target, environmentHandle] = await settleAll([
    resolver.runScenarioTarget(project.id, args.target),
    resolver.environment(project.id, args.environmentId),
  ]);
  const environment = await getRunEnvironment(ctx, project.id, environmentHandle.id);
  const requested = asProfile(args.profile);
  const { caps, result } = clampToEnvironment(ctx, environment, requested);
  const effective = result.profile;
  const shownName = content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT);
  const joined = await refuseBusy(ctx, resolver, project.id, environment, target, effective);
  const demand = await checkData(ctx, project.id, target, environment.id, effective);
  if (!demand.ready) {
    throw new ToolError('data_not_ready', {
      params: { rows: dataShortage(demand, ctx.t), environment: shownName },
      details: { slots: dataRows(demand) },
    });
  }
  return {
    resolver,
    project,
    target,
    environment,
    caps,
    requested,
    effective,
    clamped: result.clamped,
    note: result.note,
    joined,
    demand,
  };
}
