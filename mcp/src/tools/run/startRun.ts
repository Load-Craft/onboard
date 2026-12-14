// `run_start` (module run): Start a load run of a scenario or composition on a named environment and follow it;
// returns a handle when the time limit ends first.
// The name, the description, the class, the consent level, the annotations and the card and log templates are the
// catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Consent: level 3 for the reason `traffic` (docs/consent-card.md, "A tool that sends the load of a run"): every
// call shows a card and asks the person in the question the call ends with; no argument carries the consent (there is no
// `confirm_capped`: the strict schema refuses it) and nothing runs without the user's yes. Everything unsafe is
// refused in `card`, before any question: a protected environment with no limits, a profile the limits make
// impossible, a run under way on another target, a data shortage under the load that will be sent. The card shows
// the load AS IT WILL RUN (the asked and the capped numbers when the limits of the environment lower it); the
// facts bind it. `run` reads it all again under the start lock after the yes and starts only when the card's
// facts still hold (`run_start_changed`). The start is recorded and followed as a `test_run` operation (`process_wait`).
// Arguments (the catalog's): composition_id (id or name; default choices.run.target), environment_id (uuid,
// required: never picked for the user), profile (default choices.run.profile), thresholds, max_wait_s.
// Log: args "Start a load run of {target} on {env}", result "run {run_id}: {status}".

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { startCompositionRun, startScenarioRun } from '../../api/executions.js';
import { openNeedsInput } from '../../flow/needsInput.js';
import { OPERATIONS } from '../../http/generated/operations.js';
import { mergeUpdates } from '../../outcome.js';
import { plannedDurationSeconds } from '../../profiles/duration.js';
import { cardViewRunStart, type RunStartFacts } from '../../render/run/start.js';
import { needsInputRunLine } from '../../render/views/needsInput.js';
import {
  renderRunDone,
  renderRunStarted,
  type RunDoneData,
  type RunStartData,
} from '../../render/views/run.js';
import { maxWaitInput, startOperation } from '../kit/operation.js';
import { content } from '../moduleCall.js';
import { fromState, projectIdOf } from '../moduleState.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { RUN_START } from './meta.generated.js';
import { asProfile, profileSchema, recordRunLoad, type TestRunSaved } from './saved.js';
import {
  assessRun,
  dataRows,
  ENVIRONMENT_NAME_LIMIT,
  labelOf,
  sameLoad,
  thresholdsSchema,
  toThresholds,
  withStartLock,
  type RunAssessment,
} from './start.js';
import { originOf } from './startSaved.js';
import { testRunOperation } from './wait.js';

/** The pre-flights of the data: POSTs that only read, so the card may send them (by the contract's own paths). */
const PREFLIGHTS = [
  OPERATIONS
    .preflight_composition_feeders_api_v1_projects__project_id__gatling_compositions__composition_id__feeders_preflight_post
    .path,
  OPERATIONS.feeder_preflight_api_v1_projects__project_id__gatling_executions_preflight_post.path,
];

interface Args {
  readonly composition_id?: string | undefined;
  readonly environment_id: string;
  readonly profile?: z.infer<typeof profileSchema> | undefined;
  readonly thresholds?: z.infer<typeof thresholdsSchema> | undefined;
}

/** The inputs of a start: the arguments, else the choices of the run in the state; none: the argument is asked for by name. */
export function inputsOf(
  ctx: ToolContext,
  args: Args,
): {
  target: string;
  environmentId: string;
  profile: z.infer<typeof profileSchema>;
} {
  const target = args.composition_id ?? fromState(ctx, 'choices.run.target.id');
  if (typeof target !== 'string') {
    throw new ToolError('missing_argument', { params: { name: 'composition_id' } });
  }
  let profile = args.profile;
  if (profile === undefined) {
    const stored = ctx.state.process()?.choices.run.profile;
    const parsed = profileSchema.safeParse(stored);
    if (!parsed.success) throw new ToolError('missing_argument', { params: { name: 'profile' } });
    profile = parsed.data;
  }
  return { target, environmentId: args.environment_id.toLowerCase(), profile };
}

/** The facts of the card, from what the start read: masked, the same on every call for the same state. */
function factsOf(ctx: ToolContext, now: RunAssessment, args: Args): RunStartFacts {
  return {
    target: content(ctx, now.target.name, ENVIRONMENT_NAME_LIMIT),
    target_kind: now.target.kind,
    origin: originOf(ctx, now.environment.baseUrl),
    env: content(ctx, now.environment.name, ENVIRONMENT_NAME_LIMIT),
    protected: now.environment.protected,
    caps: now.caps,
    label: labelOf(now.effective.type),
    requested: now.requested,
    effective: now.effective,
    clamped: now.clamped,
    ...(now.note === undefined ? {} : { note: now.note }),
    thresholds: toThresholds(args.thresholds),
    dataCheck: dataRows(now.demand),
    planned_s: plannedDurationSeconds(now.effective),
    running: now.joined === undefined ? null : now.resolver.shortExecution(now.joined.executionId),
  };
}

export const runStart = moduleTool(RUN_START, {
  title: 'Run a load test',
  input: {
    composition_id: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'The composition or scenario to run: its id or name; default: the run target chosen for this workspace.',
      ),
    environment_id: uuidArgument().describe(
      'The environment to run on, as the user chose it; never picked for the user.',
    ),
    profile: profileSchema
      .optional()
      .describe(
        'The load profile: the profile object of a run_plan entry, as is; default: the profile chosen for runs. `vusers` is required (1 for smoke); `ramp` and `hold` are seconds.',
      ),
    thresholds: thresholdsSchema
      .optional()
      .describe('Pass/fail thresholds: p95 response time in ms, error rate in percent.'),
    max_wait_s: maxWaitInput('the end of the test'),
  },
  readsByPost: PREFLIGHTS,
  async card(ctx, args) {
    const now = await assessRun(ctx, inputsOf(ctx, args));
    return { facts: factsOf(ctx, now, args) };
  },
  cardView: cardViewRunStart,
  async run(ctx, args, facts) {
    const inputs = inputsOf(ctx, args);
    const projectId = projectIdOf(ctx, undefined);
    // one call at a time per environment in this process, from the check for a running test to the record of
    // the new one: two calls at once cannot both find the environment free
    return withStartLock(projectId, inputs.environmentId, async () => {
      const now = await assessRun(ctx, inputs);
      if (canonical(factsOf(ctx, now, args)) !== canonical(facts)) {
        throw new ToolError('run_start_changed', { params: { target: facts.target } });
      }
      const { project, target, environment, caps, requested, effective, clamped, note, demand } =
        now;
      const thresholds = toThresholds(args.thresholds);
      let started: RunStartData | undefined;
      const outcome = await startOperation(
        ctx,
        testRunOperation,
        {
          matches: (run) =>
            run.project.id === project.id &&
            run.environment.id === environment.id &&
            run.target.id === target.id &&
            sameLoad(run.effective, effective),
          start: async () => {
            const workload = {
              type: effective.type,
              vusers: effective.vusers,
              ramp: effective.ramp ?? 0,
              hold: effective.hold ?? 0,
              thresholds,
            };
            const request = { environmentId: environment.id, workload };
            const executionId =
              target.kind === 'composition'
                ? await startCompositionRun(ctx, project.id, target.id, request)
                : await startScenarioRun(ctx, project.id, target.id, request);
            const startedAt = ctx.clock.now();
            const dataCheck = dataRows(demand);
            const label = labelOf(effective.type);
            const shownTarget = content(ctx, target.name, ENVIRONMENT_NAME_LIMIT);
            const shownEnvironment = content(ctx, environment.name, ENVIRONMENT_NAME_LIMIT);
            const record: TestRunSaved = {
              project: { id: project.id, name: content(ctx, project.name, ENVIRONMENT_NAME_LIMIT) },
              target: { kind: target.kind, id: target.id, name: shownTarget },
              environment: {
                id: environment.id,
                name: shownEnvironment,
                protected: environment.protected,
                caps,
              },
              label,
              requested: asProfile(requested),
              effective: asProfile(effective),
              clamped,
              ...(note === undefined ? {} : { note }),
              thresholds,
              dataCheck,
              startedAt,
            };
            if (clamped) {
              await recordRunLoad(ctx.state, {
                execution_id: executionId,
                requested_vu: requested.vusers,
                effective_vu: effective.vusers,
              });
            }
            const link = ctx.services.links.executionLive(project.id, executionId);
            started = {
              execution: { id: executionId, handle: now.resolver.shortExecution(executionId) },
              target: { kind: target.kind, name: shownTarget },
              environment: { name: shownEnvironment, protected: environment.protected, caps },
              label,
              requested,
              effective,
              clamped,
              ...(note === undefined ? {} : { note }),
              thresholds,
              dataCheck,
              link: link.url,
            };
            return { id: executionId, saved: record };
          },
        },
        { maxWaitS: args.max_wait_s },
      );
      // the warning of the state belongs to the bound project
      const open = openNeedsInput(ctx.state.process());
      const needsInput = open === undefined ? {} : { needsInput: open };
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
        log: {
          values: {
            target: facts.target,
            env: facts.env,
            run_id: executionId,
            status,
          },
        },
      };
      if (outcome.status === 'done') {
        return {
          ...outcome,
          data: { ...outcome.data, ...needsInput },
          update: mergeUpdates(outcome.update, mine) ?? mine,
        };
      }
      // The wait ended before the test did. The model sees the text only, so the lines of the start and the
      // link of the live page go in front of the progress, as they will in the final view.
      const warning = needsInputRunLine(open, ctx.t);
      const lines =
        started === undefined
          ? [
              ctx.t('runStart.joined', {
                target: facts.target,
                environment: facts.env,
                handle: outcome.operation,
              }),
              `↗ ${ctx.services.links.executionLive(project.id, executionId).url}`,
            ]
          : [renderRunStarted(started, ctx.t), `↗ ${started.link}`];
      return {
        ...outcome,
        data: { ...outcome.data, message: [...warning, ...lines, outcome.data.message].join('\n') },
        update: mergeUpdates(outcome.update, mine) ?? mine,
      };
    });
  },
  render: (data: RunDoneData, t) =>
    [...needsInputRunLine(data.needsInput, t), renderRunDone(data, t)].join('\n'),
});
