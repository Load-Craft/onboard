// `scenario_regenerate` (module scenario): Regenerate a scenario from its source flow; saved as a
// new version and self-checked again (sends requests to the target).
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view.
// Consent: level 3, reason traffic (the self-check after the regeneration sends real requests, one
// user and one pass, to the project's default environment), no lowering: the card in the client's
// dialog every time, a session with no person is refused (`asksForRun`). Refused in `card`, before any
// question: a scenario whose source flow is gone. After the yes the same reads run again under a lock of
// the scenario and are compared with the card (`scenario_regenerate_changed`).
// The work is two existing operations in a row, none new: the regeneration is the kind
// `scenario_generation` (its saved data says it makes a new version of a scenario: its result is the
// scenario above `versionBefore`, and it is stopped on the regeneration's own endpoint), then the
// self-check of the new version is the self-check kind of the operation block, the one `scenario_generate` and
// `scenario_check_self` follow. LoadCraft starts the check by itself after a regeneration; this tool
// asks for one only when none exists for the new version. A call that outlasts its wait returns the
// handle of the part it is in. The self-check has no cancel of its own in LoadCraft: it ends by itself.
// Log: args "Regenerate scenario {name} and self-check it", result "{name} v{version}; self-check
// {self_check}": the data of the result carries the fields. Undo: scenario_restore_version of the
// version it had.
// Card: "Regenerate scenario {name} and self-check it"; fields: Scenario.

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { mergeUpdates } from '../../outcome.js';
import {
  cardViewRegenerate,
  renderRegenerate,
  selfCheckWords,
  type RegenerateData,
  type RegenerateFacts,
  type RegenerateSelfCheck,
} from '../../render/scenario/regenerate.js';
import { callWaitS } from '../../ops/operation.js';
import { startOperation } from '../kit/operation.js';
import { getFlow } from '../flows/get.js';
import { callBackend, content, type CallContext } from '../moduleCall.js';
import { createResolver } from '../../resolve/handles.js';
import { projectIdOf } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { listProjectEnvironments } from '../project/getEnvs.js';
import { inheritedOf } from '../../contract/environmentInheritance.js';
import { withStartLock } from '../run/start.js';
import { selfCheckOperation, type CheckWarning } from './checkSelf.js';
import { renderCheckWarnings } from '../../render/views/selfCheck.js';
import { getScenario } from './get.js';
import { scenarioGenerationOperation } from './generate.js';
import { resolveScenarioId } from './scenarioId.js';

import type { OpOutput } from '../../http/operation.js';
import type { BodyOf } from '../moduleCall.js';

/** POST /projects/{project_id}/gatling/scenarios/{scenario_id}/regenerate-async (REST API v1) */
export function regenerateScenarioAsync(
  ctx: CallContext,
  path: { readonly project_id: string; readonly scenario_id: string },
  body: BodyOf<'regenerate_scenario_async_api_v1_projects__project_id__gatling_scenarios__scenario_id__regenerate_async_post'>,
): Promise<
  OpOutput<'regenerate_scenario_async_api_v1_projects__project_id__gatling_scenarios__scenario_id__regenerate_async_post'>
> {
  return callBackend(
    ctx,
    'regenerate_scenario_async_api_v1_projects__project_id__gatling_scenarios__scenario_id__regenerate_async_post',
    { path, body },
  );
}

import { SCENARIO_REGENERATE } from './meta.generated.js';

const NAME_LIMIT = 120;
const REASON_LIMIT = 500;
const ORIGIN_LIMIT = 120;
/** A sentence of the backend about what the run of the check does not send. */
const WARNING_LIMIT = 300;

/** POST /projects/{project_id}/gatling/scenarios/{scenario_id}/self-check (REST API v1) */
function startSelfCheckOf(
  ctx: CallContext,
  path: { readonly project_id: string; readonly scenario_id: string },
): Promise<
  OpOutput<'start_self_check_api_v1_projects__project_id__gatling_scenarios__scenario_id__self_check_post'>
> {
  return callBackend(
    ctx,
    'start_self_check_api_v1_projects__project_id__gatling_scenarios__scenario_id__self_check_post',
    { path },
  );
}

interface Args {
  readonly scenario_id?: string | undefined;
  readonly change_reason?: string | undefined;
}

interface Assessed {
  readonly projectId: string;
  readonly scenarioId: string;
  readonly facts: RegenerateFacts;
  /** The default environment's name as the self-check records it. */
  readonly environmentName: string;
}

function originOf(ctx: ToolContext, raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return content(ctx, new URL(raw).origin, ORIGIN_LIMIT);
  } catch {
    return null;
  }
}

/** Reads the scenario, its source flow and the environment the self-check will hit: the facts of the card. */
async function assess(ctx: ToolContext, args: Args): Promise<Assessed> {
  const projectId = projectIdOf(ctx, undefined);
  const scenarioId = await resolveScenarioId(ctx, projectId, args.scenario_id);
  const scenario = await getScenario(ctx, { project_id: projectId, scenario_id: scenarioId });
  if (scenario.source_flow_id === null) {
    throw new ToolError('scenario_regenerate_no_flow', {
      params: {
        name: content(ctx, scenario.name, NAME_LIMIT),
        reason: ctx.t('scenario_regenerate.noFlow.none'),
      },
    });
  }
  let flow;
  try {
    flow = await getFlow(ctx, { project_id: projectId, flow_id: scenario.source_flow_id });
  } catch (error) {
    if (error instanceof LoadcraftApiError && error.status === 404) {
      throw new ToolError('scenario_regenerate_no_flow', {
        params: {
          name: content(ctx, scenario.name, NAME_LIMIT),
          reason: ctx.t('scenario_regenerate.noFlow.gone'),
        },
      });
    }
    throw error;
  }
  const environments = await listProjectEnvironments(ctx, { project_id: projectId });
  const env = environments.items.find((item) => item.is_default);
  if (env === undefined) throw new ToolError('scenario_regenerate_no_env');
  return {
    projectId,
    scenarioId,
    environmentName: env.name,
    facts: {
      name: content(ctx, scenario.name, NAME_LIMIT),
      scenario: {
        id: scenarioId,
        name: content(ctx, scenario.name, NAME_LIMIT),
        version: scenario.current_version,
      },
      flow: {
        id: flow.id,
        name: content(ctx, flow.name, NAME_LIMIT),
        version: flow.current_version,
        built_from: scenario.source_flow_version,
      },
      env: {
        name: content(ctx, env.name, NAME_LIMIT),
        protected: inheritedOf(env).effective_protected,
        origin: originOf(ctx, env.base_url),
      },
      change_reason:
        args.change_reason === undefined ? null : content(ctx, args.change_reason, REASON_LIMIT),
    },
  };
}

/** The verdict of the self-check, narrowed to what the data and the log carry. */
function checkOf(
  ctx: ToolContext,
  check: {
    readonly status: string;
    readonly steps: readonly { readonly ok: boolean }[];
    readonly requests: number;
    readonly failure: { readonly request: string | null; readonly message: string | null } | null;
  },
): RegenerateSelfCheck {
  const total = check.steps.length > 0 ? check.steps.length : check.requests;
  return {
    status: content(ctx, check.status, 40),
    passed: check.status === 'passed' || check.status === 'passed_after_repair',
    requests_ok: check.steps.filter((step) => step.ok).length,
    requests: total,
    failed_request:
      check.failure?.request === null || check.failure?.request === undefined
        ? null
        : content(ctx, check.failure.request, NAME_LIMIT),
    message:
      check.failure?.message === null || check.failure?.message === undefined
        ? null
        : content(ctx, check.failure.message, 300),
  };
}

export const scenarioRegenerate = moduleTool(SCENARIO_REGENERATE, {
  title: 'Regenerate a scenario from its source flow',
  input: {
    scenario_id: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('The scenario: its id or name; default: the only one in this workspace.'),
    change_reason: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe('Why the scenario is regenerated; kept in its version history.'),
  },
  async card(ctx, args) {
    const { facts } = await assess(ctx, args);
    return { facts };
  },
  cardView: cardViewRegenerate,
  async run(ctx, args, facts) {
    const projectId = projectIdOf(ctx, undefined);
    const scenarioId = await resolveScenarioId(ctx, projectId, args.scenario_id);
    const endAt = ctx.clock.now() + callWaitS(Number.POSITIVE_INFINITY) * 1000;
    const left = (): number => Math.max(1, Math.ceil((endAt - ctx.clock.now()) / 1000));
    return withStartLock(projectId, `scenario:${scenarioId}`, async () => {
      const now = await assess(ctx, args);
      if (canonical(now.facts) !== canonical(facts)) {
        throw new ToolError('scenario_regenerate_changed', {
          params: { name: now.facts.scenario.name },
        });
      }
      const { scenario, flow, env } = now.facts;
      const before = scenario.version;
      const logValues = { name: scenario.name, version: before, self_check: 'pending' };
      const undoArgs = { scenario_id: scenarioId, version: before };

      // 1. the regeneration, as the kind of a scenario generation
      const generated = await startOperation(
        ctx,
        scenarioGenerationOperation,
        {
          matches: (run) =>
            run.projectId === projectId && run.regenerate?.scenarioId === scenarioId,
          async start() {
            const startedAt = ctx.clock.now();
            const answer = await regenerateScenarioAsync(
              ctx,
              { project_id: projectId, scenario_id: scenarioId },
              args.change_reason === undefined ? {} : { change_reason: args.change_reason },
            );
            return {
              id: answer.run_id,
              saved: {
                projectId,
                flowId: flow.id,
                flowName: flow.name,
                index: 1,
                total: 1,
                known: [],
                startedAt,
                mix: '',
                regenerate: { scenarioId, versionBefore: before },
              },
            };
          },
        },
        { maxWaitS: left() },
      );
      if (generated.status !== 'done') {
        const mine = { log: { values: logValues } };
        return { ...generated, update: mergeUpdates(generated.update, mine) ?? mine };
      }
      const end = generated.data;
      if (end.status !== 'completed') {
        throw new ToolError('scenario_regenerate_failed', {
          params: {
            name: scenario.name,
            reason:
              end.failure.kind === 'cancelled'
                ? ctx.t('scenario_regenerate.failed.cancelled')
                : end.failure.kind === 'error' && end.failure.reason !== undefined
                  ? content(ctx, end.failure.reason, 300)
                  : ctx.t('scenario_regenerate.failed.unknown'),
          },
        });
      }

      // 2. the self-check of the new version
      const after = await getScenario(ctx, { project_id: projectId, scenario_id: scenarioId });
      const version = after.current_version;
      const base: Omit<RegenerateData, 'self_check'> = {
        scenario_id: scenarioId,
        name: scenario.name,
        version_before: before,
        version,
        change_reason: now.facts.change_reason,
        env: { name: env.name, protected: env.protected },
      };
      const project = await createResolver(ctx).project(undefined);
      const checkSaved = {
        project: { id: projectId, name: content(ctx, project.name, NAME_LIMIT) },
        environment: now.environmentName,
        scenarios: [{ id: scenarioId, name: scenario.name }],
      };
      const warnings: CheckWarning[] = [];
      const checked = await startOperation(
        ctx,
        selfCheckOperation,
        {
          matches: (run) =>
            run.project.id === projectId && run.scenarios.some((one) => one.id === scenarioId),
          async start() {
            const own = after.self_check;
            // LoadCraft starts the check of a new version by itself; one is asked for only when none exists
            if (own === null || own === undefined || own.scenario_version !== version) {
              try {
                const answer = await startSelfCheckOf(ctx, {
                  project_id: projectId,
                  scenario_id: scenarioId,
                });
                // what the check's run does not send, in the backend's words: masked, one line each
                for (const text of answer.warnings ?? []) {
                  warnings.push({
                    scenario: scenario.name,
                    text: content(ctx, text, WARNING_LIMIT),
                  });
                }
              } catch (error) {
                // a check that is already running is the one to follow
                if (!(error instanceof LoadcraftApiError) || error.status !== 409) throw error;
              }
            }
            return {
              id: `regen-${scenarioId.slice(0, 8)}-${String(ctx.clock.now())}`,
              saved: { ...checkSaved, ...(warnings.length === 0 ? {} : { warnings }) },
            };
          },
        },
        { maxWaitS: left() },
      );
      if (checked.status !== 'done') {
        const head = ctx.t('scenario_regenerate.done', {
          name: scenario.name,
          before: String(before),
          version: String(version),
        });
        const mine = { log: { values: { ...logValues, version }, undo_args: undoArgs } };
        return {
          ...checked,
          data: {
            ...checked.data,
            message: [head, ...renderCheckWarnings(warnings, ctx.t), checked.data.message].join(
              '\n',
            ),
          },
          update: mergeUpdates(checked.update, mine) ?? mine,
        };
      }
      const first = checked.data.scenarios[0];
      const check = first === undefined ? null : checkOf(ctx, first);
      const checkWarnings = checked.data.warnings ?? [];
      const data: RegenerateData = {
        ...base,
        self_check: check,
        ...(checkWarnings.length === 0 ? {} : { self_check_warnings: checkWarnings }),
      };
      return {
        status: 'done' as const,
        data,
        links: [ctx.services.links.scenario(projectId, scenarioId), ...(checked.links ?? [])],
        update: {
          log: {
            values: { name: scenario.name, version, self_check: selfCheckWords(check, ctx.t) },
            undo_args: undoArgs,
          },
        },
      };
    });
  },
  render: renderRegenerate,
});
