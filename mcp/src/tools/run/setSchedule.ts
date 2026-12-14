// `run_set_schedule` (module run): Set a saved run's cron schedule (an empty cron clears it;
// paused=true pauses, false resumes).
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. Without `run` and `render` the tool is registered but not offered to the client, and a call
// answers `not_implemented` (docs/module-tools.md: how to write it).
// Log: args "Schedule saved run {name}: {cron}", result "schedule: {state}": the data of the result
// carries the fields.
// Consent: level 3 for the reason `traffic` (a schedule starts a load run at every tick), and level 1
// for a call that only clears or only pauses (`lowered`): those run at once and are never refused for
// the limits of the environment. Every other call (a new cron, a resume, a cron with a pause) is a card
// and the person's yes in the question the call ends with. The saved load cannot be lowered by a schedule, so a
// schedule that will start runs is refused in `card`, before any question, when the environment's
// limits do not allow the stored load (`weighSavedRun` of run_start_saved), and again after the yes on
// fresh reads under the lock of the environment. The next start is the backend's: shown, never bound.
// A cron is five fields and ticks at most every five minutes (`cron.ts`): each tick is a full load run.
// Order of the writes: the cron (it enables and unpauses), then the pause; a clear is one DELETE.
// No operation is started and nothing is written to the state but the log entry.
// Card: "Schedule saved run {name}: {cron}"; fields: Saved run, Cron, Paused, Next start, Target,
// environment, load.

import * as z from 'zod';

import type { OpOutput } from '../../http/operation.js';
import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import {
  cardViewSetSchedule,
  renderSetSchedule,
  type ScheduleState,
  type SetScheduleData,
  type SetScheduleFacts,
  type UndoValues,
} from '../../render/run/setSchedule.js';
import { callBackend, content, type BodyOf, type CallContext } from '../moduleCall.js';
import { LIMITS, refuseRule, thirdParty } from '../kit/transitional.js';
import { createResolver } from '../../resolve/handles.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { checkCron, MIN_EVERY_MINUTES } from './cron.js';
import { getSavedRun } from './getSaved.js';
import { RUN_SET_SCHEDULE } from './meta.generated.js';
import {
  bindingOf,
  originOf,
  unreadable,
  weighSavedRun,
  type RefusalCodes,
  type WeighedSavedRun,
} from './startSaved.js';
import { labelOf, withStartLock } from './start.js';

/** PUT /projects/{project_id}/gatling/saved-runs/{saved_run_id}/schedule (REST API v1) */
export function setSavedRunSchedule(
  ctx: CallContext,
  path: { readonly project_id: string; readonly saved_run_id: string },
  body: BodyOf<'set_saved_run_schedule_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__schedule_put'>,
): Promise<
  OpOutput<'set_saved_run_schedule_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__schedule_put'>
> {
  return callBackend(
    ctx,
    'set_saved_run_schedule_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__schedule_put',
    { path, body },
  );
}

/** DELETE /projects/{project_id}/gatling/saved-runs/{saved_run_id}/schedule (REST API v1) */
export function clearSavedRunSchedule(
  ctx: CallContext,
  path: { readonly project_id: string; readonly saved_run_id: string },
): Promise<
  OpOutput<'clear_saved_run_schedule_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__schedule_delete'>
> {
  return callBackend(
    ctx,
    'clear_saved_run_schedule_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__schedule_delete',
    { path },
  );
}

/** PUT /projects/{project_id}/gatling/saved-runs/{saved_run_id}/pause (REST API v1) */
export function setSavedRunPaused(
  ctx: CallContext,
  path: { readonly project_id: string; readonly saved_run_id: string },
  body: BodyOf<'set_saved_run_paused_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__pause_put'>,
): Promise<
  OpOutput<'set_saved_run_paused_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__pause_put'>
> {
  return callBackend(
    ctx,
    'set_saved_run_paused_api_v1_projects__project_id__gatling_saved_runs__saved_run_id__pause_put',
    { path, body },
  );
}

const SCHEDULE_CODES: RefusalCodes = {
  over: 'run_schedule_over_limits',
  unreadable: 'run_schedule_unreadable',
};
const NAME_LIMIT = 120;

type Saved = Awaited<ReturnType<typeof getSavedRun>>;

interface Wanted {
  /** The cron to set, checked and normalized; undefined when the call does not set one; '' clears. */
  readonly cron: string | undefined;
  readonly paused: boolean | undefined;
}

/** Whether the call only clears or only pauses: the calls the catalog asks for at level 1. */
const isLowered = (args: {
  readonly cron?: string | undefined;
  readonly paused?: boolean | undefined;
}): boolean =>
  (args.cron === '' && args.paused === undefined) ||
  (args.paused === true && args.cron === undefined);

/** What the call asks for, checked before anything is read: the arguments that fit, a cron of five fields, not too often. */
function wantedOf(
  ctx: ToolContext,
  args: { readonly cron?: string | undefined; readonly paused?: boolean | undefined },
): Wanted {
  const { cron, paused } = args;
  if (cron === undefined && paused === undefined) refuseRule('schedule_nothing');
  if (cron === '') {
    if (paused !== undefined) refuseRule('schedule_clear_alone');
    return { cron: '', paused: undefined };
  }
  if (cron === undefined) return { cron: undefined, paused };
  const checked = checkCron(cron);
  if (!checked.ok) refuseRule('schedule_cron');
  if (checked.everyMinutes < MIN_EVERY_MINUTES) {
    throw new ToolError('run_schedule_too_often', {
      params: {
        cron: thirdParty(ctx, checked.cron, LIMITS.name),
        every: String(checked.everyMinutes),
      },
    });
  }
  return { cron: checked.cron, paused };
}

function factsOf(ctx: ToolContext, weighed: WeighedSavedRun, wanted: Wanted): SetScheduleFacts {
  const { saved, target, environment, profile, caps } = weighed;
  const currentCron =
    saved.cron_expression === null ? null : content(ctx, saved.cron_expression, 100);
  return {
    saved_run_id: saved.id,
    name: content(ctx, saved.name, NAME_LIMIT),
    target: { kind: target.kind, name: content(ctx, target.name, NAME_LIMIT) },
    origin: originOf(ctx, saved.target_base_url),
    environment: {
      name: content(ctx, environment.name, NAME_LIMIT),
      protected: environment.protected,
      caps,
    },
    label: labelOf(profile.type),
    profile,
    cron: wanted.cron !== undefined && wanted.cron !== '' ? wanted.cron : (currentCron ?? ''),
    sets_cron: wanted.cron !== undefined && wanted.cron !== '' ? wanted.cron : null,
    paused: wanted.paused ?? null,
    current: { cron: currentCron, enabled: saved.schedule_enabled, paused: saved.paused },
    binding: bindingOf(saved),
  };
}

/** The values that put the schedule back as it was, for what the call changed; none when nothing changed or a previous cron holds a secret. */
function undoOf(
  ctx: ToolContext,
  before: Saved,
  after: Saved,
  wanted: Wanted,
): UndoValues | undefined {
  const cron =
    wanted.cron !== undefined && (before.cron_expression ?? '') !== (after.cron_expression ?? '')
      ? { cron: before.cron_expression ?? '' }
      : {};
  // a previous cron that holds a secret is not kept anywhere, so there is no undo to offer
  if (cron.cron !== undefined && content(ctx, cron.cron, 100) !== cron.cron) return undefined;
  const paused = after.paused !== before.paused ? { paused: before.paused } : {};
  const undo = { ...cron, ...paused };
  return Object.keys(undo).length === 0 ? undefined : undo;
}

const stateOf = (saved: Saved): ScheduleState =>
  saved.cron_expression === null ? 'cleared' : saved.paused ? 'paused' : 'scheduled';

export const runSetSchedule = moduleTool(RUN_SET_SCHEDULE, {
  title: "Set a saved run's cron schedule",
  input: {
    saved_run_id: uuidArgument().describe('The saved run to schedule (run_get_saved lists them).'),
    cron: z
      .string()
      .max(100)
      .optional()
      .describe(
        'A 5-field cron expression (e.g. "0 3 * * *"); an empty text clears the schedule; without it, unchanged.',
      ),
    paused: z
      .boolean()
      .optional()
      .describe('true: pause the schedule; false: resume it; without it, unchanged.'),
  },
  lowered: isLowered,
  async card(ctx, args) {
    const wanted = wantedOf(ctx, args);
    // every call that reaches the card starts runs (a cron, a resume): it is weighed against the limits
    const weighed = await weighSavedRun(ctx, args.saved_run_id.toLowerCase(), SCHEDULE_CODES);
    return {
      facts: factsOf(ctx, weighed, wanted),
      volatile: { next_run_at: weighed.saved.next_run_at ?? null },
    };
  },
  cardView: cardViewSetSchedule,
  async run(ctx, args, facts) {
    const wanted = wantedOf(ctx, args);
    const savedRunId = args.saved_run_id.toLowerCase();
    const project = await createResolver(ctx).project(undefined);
    const path = { project_id: project.id, saved_run_id: savedRunId };
    const write = async (before: Saved): Promise<SetScheduleData> => {
      let after: Saved;
      if (wanted.cron === '') after = await clearSavedRunSchedule(ctx, path);
      else {
        after = before;
        if (wanted.cron !== undefined) {
          after = await setSavedRunSchedule(ctx, path, { cron_expression: wanted.cron });
        }
        // a cron already unpauses; only a pause after it, or a pause on its own, is a request
        if (
          wanted.paused !== undefined &&
          !(wanted.cron !== undefined && wanted.paused === false)
        ) {
          after = await setSavedRunPaused(ctx, path, { paused: wanted.paused });
        }
      }
      const undo = undoOf(ctx, before, after, wanted);
      return {
        saved_run_id: after.id,
        name: content(ctx, after.name, NAME_LIMIT),
        cron: after.cron_expression === null ? null : content(ctx, after.cron_expression, 100),
        schedule_enabled: after.schedule_enabled,
        paused: after.paused,
        next_run_at: after.next_run_at,
        state: stateOf(after),
        ...(undo === undefined ? {} : { undo }),
      };
    };
    const outcome = (data: SetScheduleData, saved: Saved) => ({
      status: 'done' as const,
      data,
      update: {
        log: {
          values: { name: data.name, cron: data.cron ?? '', state: data.state },
          ...(data.undo === undefined
            ? {}
            : { undo_args: { saved_run_id: saved.id, ...data.undo } }),
        },
      },
    });
    if (facts === null) {
      // the lowered call (a clear, a pause): no card, no limits, no lock
      if (!isLowered(args)) {
        throw new TypeError('run_set_schedule: only a clear or a pause goes on without a card');
      }
      const before = await getSavedRun(ctx, path);
      return outcome(await write(before), before);
    }
    const first = await getSavedRun(ctx, path);
    if (first.environment_id === null) throw unreadable(ctx, first, 'run_schedule_unreadable');
    return withStartLock(project.id, first.environment_id, async () => {
      const weighed = await weighSavedRun(ctx, savedRunId, SCHEDULE_CODES);
      const now = factsOf(ctx, weighed, wanted);
      if (canonical(now) !== canonical(facts)) {
        throw new ToolError('run_schedule_changed', { params: { name: now.name } });
      }
      return outcome(await write(weighed.saved), weighed.saved);
    });
  },
  render: renderSetSchedule,
});
