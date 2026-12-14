// `flows_retry_walk` (module flows): Retry one path of a finished walk: preview and re-drive it in
// the browser (part=path), or save its flow again as a new flow (part=flow).
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view.
// Consent: level 3, reason traffic (a re-drive makes the browser act in the target again, and the
// flow rebuild costs a model call), no lowering: both parts ask, in the question the call ends with every time,
// and nothing runs without the user's yes (the card kit, `asksForRun`). Everything that can be refused
// is refused in `card`, before any question: a walk that still runs, a path the walk does not have,
// a re-drive the backend's preview says cannot be done. After the yes the same reads are made again
// under the lock of the walk and compared with the card; a walk that changed or runs again is refused.
// part=path: POST retry-drive answers at once with the attempt, and the result is followed on the
// run's channel as a phase of the operation kind `record_run` (`recordRedrive.ts`), so the call
// returns the handle `record_run:<walk>` for `process_wait` when the drive outlasts the wait.
// part=flow: one synchronous request, no operation.
// Log: args "Retry path {path_index} of the walk", result "path {path_index}: {status}": the data
// carries the fields. Undo: flows_delete of the new flow (`log.undo_args`); what the walk did in the
// target stays.
// Card: "Retry path {path_index} of the walk"; fields: Walk, Path, Part.

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import type { OpOutput } from '../../http/operation.js';
import { mergeUpdates } from '../../outcome.js';
import {
  cardViewRetryWalk,
  renderRetryWalk,
  type RetryPart,
  type RetryWalkData,
  type RetryWalkFacts,
} from '../../render/flows/retryWalk.js';
import { recordRunOperation, type RecordRunSaved } from './describeJourneys.js';
import { refuseRule } from '../kit/transitional.js';
import { startOperation } from '../kit/operation.js';
import {
  callBackend,
  content,
  type BodyOf,
  type CallContext,
  type QueryOf,
} from '../moduleCall.js';
import { projectIdOf } from '../moduleState.js';
import { moduleTool } from '../moduleTool.js';
import { withStartLock } from '../run/start.js';
import { flowsUpdate, readBuilt } from './fromSuggestions.js';
import { getRunTimeline, getScenarioRun } from './getWalks.js';
import { FLOWS_RETRY_WALK } from './meta.generated.js';
import { walkIdOf, walkRefOf } from './shared.js';

/** GET /projects/{project_id}/scenario-from-description/runs/{run_id}/paths/{path_index}/redrive-preview (REST API v1) */
export function previewRedrive(
  ctx: CallContext,
  path: { readonly project_id: string; readonly run_id: string; readonly path_index: number },
  query?: QueryOf<'preview_redrive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__redrive_preview_get'>,
): Promise<
  OpOutput<'preview_redrive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__redrive_preview_get'>
> {
  return callBackend(
    ctx,
    'preview_redrive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__redrive_preview_get',
    { path, ...(query === undefined ? {} : { query }) },
  );
}

/** POST /projects/{project_id}/scenario-from-description/runs/{run_id}/paths/{path_index}/retry-drive (REST API v1) */
export function retryScenarioPathDrive(
  ctx: CallContext,
  path: { readonly project_id: string; readonly run_id: string; readonly path_index: number },
  body?: BodyOf<'retry_scenario_path_drive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__retry_drive_post'>,
): Promise<
  OpOutput<'retry_scenario_path_drive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__retry_drive_post'>
> {
  return callBackend(
    ctx,
    'retry_scenario_path_drive_api_v1_projects__project_id__scenario_from_description_runs__run_id__paths__path_index__retry_drive_post',
    { path, ...(body === undefined ? {} : { body }) },
  );
}

/** POST /projects/{project_id}/scenario-from-description/runs/{run_id}/flows/{path_index}/retry (REST API v1) */
export function retryScenarioFlow(
  ctx: CallContext,
  path: { readonly project_id: string; readonly run_id: string; readonly path_index: number },
): Promise<
  OpOutput<'retry_scenario_flow_api_v1_projects__project_id__scenario_from_description_runs__run_id__flows__path_index__retry_post'>
> {
  return callBackend(
    ctx,
    'retry_scenario_flow_api_v1_projects__project_id__scenario_from_description_runs__run_id__flows__path_index__retry_post',
    { path },
  );
}

type Run =
  OpOutput<'get_scenario_run_api_v1_projects__project_id__scenario_from_description_runs__run_id__get'>;

const NAME_LIMIT = 120;
const NOTE_LIMIT = 300;
/** A walk in one of these states is still being made: nothing of it is retried. */
const UNDER_WAY: ReadonlySet<string> = new Set(['queued', 'running']);

interface Args {
  readonly walk_id?: string | undefined;
  readonly path_index: number;
  readonly part: RetryPart;
  readonly from_step?: number | undefined;
}

interface Assessed {
  readonly walkId: string;
  readonly projectId: string;
  readonly facts: RetryWalkFacts;
}

/** Arguments that do not fit together, before anything is read. */
function checkArgs(args: Args): void {
  if (args.part === 'flow' && args.from_step !== undefined) refuseRule('retry_walk_from_step');
}

/** The origin of the address the browser opened: no credentials, path, query or fragment. */
function originOf(ctx: ToolContext, raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return content(ctx, new URL(raw).origin, NAME_LIMIT);
  } catch {
    return null;
  }
}

/**
 * Reads the walk, the path, the notes at it and (part path) the backend's preview, refusing what cannot
 * be retried; the facts are what the card is bound to. The same function runs again after the yes.
 */
async function assess(ctx: ToolContext, args: Args): Promise<Assessed> {
  const projectId = projectIdOf(ctx, undefined);
  const walkId = walkIdOf(ctx, walkRefOf(ctx, args.walk_id));
  const run: Run = await getScenarioRun(ctx, { project_id: projectId, run_id: walkId });
  if (UNDER_WAY.has(run.status) || run.awaiting_split_approval) {
    throw new ToolError('flows_walk_running', { params: { status: content(ctx, run.status, 40) } });
  }
  const paths = run.paths ?? [];
  const path = paths.find((one) => one.path_index === args.path_index);
  if (path === undefined) {
    throw new ToolError('flows_walk_path_unknown', {
      params: { index: String(args.path_index), count: String(paths.length) },
    });
  }
  let notes = 0;
  try {
    const timeline = await getRunTimeline(ctx, { project_id: projectId, run_id: walkId });
    notes = (timeline.notes ?? []).filter((note) => note.path_index === args.path_index).length;
  } catch (error) {
    // the review of an old walk is gone: its notes are not readable, and the backend decides
    if (!(error instanceof LoadcraftApiError)) throw error;
  }
  let preview: RetryWalkFacts['preview'] = null;
  if (args.part === 'path') {
    try {
      const read = await previewRedrive(
        ctx,
        { project_id: projectId, run_id: walkId, path_index: args.path_index },
        args.from_step === undefined ? undefined : { from_step: args.from_step },
      );
      preview = {
        from_step: read.from_step,
        replayed: (read.replayed_steps ?? []).length,
        skipped: (read.skipped_steps ?? []).length,
        last_step: read.last_step,
        warning:
          read.warning === null || read.warning === undefined
            ? null
            : content(ctx, read.warning, NOTE_LIMIT),
      };
    } catch (error) {
      if (error instanceof LoadcraftApiError && error.status >= 400 && error.status < 500) {
        throw new ToolError('flows_walk_cannot_retry', {
          params: { reason: content(ctx, `${error.code}: ${error.message}`, NOTE_LIMIT) },
          cause: error,
        });
      }
      throw error;
    }
  }
  return {
    walkId,
    projectId,
    facts: {
      walk_id: walkId,
      handle: `r-${walkId.slice(0, 8)}`,
      status: content(ctx, run.status, 40),
      origin: originOf(ctx, run.target_url),
      part: args.part,
      path_index: args.path_index,
      path: {
        name: content(ctx, path.name, NAME_LIMIT),
        status: content(ctx, path.status, 40),
        steps: path.step_count,
        attempts: (path.attempts ?? []).length,
      },
      notes,
      preview,
    },
  };
}

const isRetry = (data: unknown): data is RetryWalkData =>
  typeof data === 'object' && data !== null && 'part' in data;

export const flowsRetryWalk = moduleTool(FLOWS_RETRY_WALK, {
  title: 'Retry one path of a finished walk',
  input: {
    walk_id: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe('The walk: its handle or id; default: the walk of this workspace.'),
    path_index: z
      .number()
      .int()
      .min(0)
      .max(10000)
      .describe('The path of the walk to retry (flows_get_walks lists them).'),
    part: z
      .enum(['path', 'flow'])
      .describe(
        'path: drive the path again in the browser (real actions in the target); flow: build its flow again.',
      ),
    from_step: z
      .number()
      .int()
      .min(0)
      .max(10000)
      .optional()
      .describe('With part path: the step to start from; default: where the backend suggests.'),
  },
  async card(ctx, args) {
    checkArgs(args);
    const { facts } = await assess(ctx, args);
    return { facts };
  },
  cardView: cardViewRetryWalk,
  async run(ctx, args, facts) {
    checkArgs(args);
    const walkId = walkIdOf(ctx, walkRefOf(ctx, args.walk_id));
    const projectId = projectIdOf(ctx, undefined);
    const path = { project_id: projectId, run_id: walkId, path_index: args.path_index };
    return withStartLock(projectId, `walk:${walkId}`, async () => {
      const now = await assess(ctx, args);
      if (canonical(now.facts) !== canonical(facts)) {
        throw new ToolError('flows_retry_changed', { params: { path: String(args.path_index) } });
      }
      const logValues = { path_index: args.path_index };
      if (args.part === 'flow') {
        const answer = await retryScenarioFlow(ctx, path);
        const built = await readBuilt(ctx, projectId, answer.flow_id);
        const data: RetryWalkData = {
          walk_id: walkId,
          path_index: args.path_index,
          part: 'flow',
          attempt: null,
          from_step: null,
          status: 'saved',
          flow:
            built === undefined
              ? null
              : {
                  id: built.outline.flowId,
                  name: built.outline.name,
                  version: built.outline.version,
                },
          note:
            answer.note === null || answer.note === undefined
              ? null
              : content(ctx, answer.note, NOTE_LIMIT),
        };
        return {
          status: 'done' as const,
          data,
          ...(built === undefined
            ? {}
            : { links: [ctx.services.links.flow(projectId, built.outline.flowId)] }),
          update: {
            ...(built === undefined
              ? {}
              : flowsUpdate([built], ctx.state.process(), 'flows_retry_walk')),
            log: {
              values: { ...logValues, status: 'saved' },
              ...(built === undefined
                ? {}
                : {
                    undo_args: {
                      undo_tool: 'flows_delete',
                      kind: 'flow',
                      ids: [built.outline.flowId],
                    },
                  }),
            },
          },
        };
      }
      const outcome = await startOperation(ctx, recordRunOperation, {
        matches: (saved) =>
          saved.projectId === projectId && saved.redrive?.pathIndex === args.path_index,
        start: async () => {
          const answer = await retryScenarioPathDrive(ctx, path, {
            ...(args.from_step === undefined ? {} : { from_step: args.from_step }),
          });
          const saved: RecordRunSaved = {
            projectId,
            environmentId: '',
            match: `redrive:${walkId}:${String(answer.attempt)}`,
            account: null,
            redrive: {
              pathIndex: args.path_index,
              attempt: answer.attempt,
              fromStep: answer.from_step ?? null,
              startedAt: ctx.clock.now(),
            },
          };
          return { id: walkId, saved };
        },
      });
      if (outcome.status !== 'done') {
        const mine = { log: { values: { ...logValues, status: 'running' } } };
        return { ...outcome, update: mergeUpdates(outcome.update, mine) ?? mine };
      }
      const { data } = outcome;
      if (!isRetry(data)) {
        throw new TypeError('flows_retry_walk: the operation ended with another result');
      }
      const built = data.flow;
      const mine = {
        ...(built === null
          ? {}
          : {
              add: { flow_ids: [built.id] },
              labels: {
                [built.id]: {
                  name: built.name.slice(0, NAME_LIMIT),
                  status: `v${String(built.version)}`,
                },
              },
              checks: { flows: { flows_built: { ok: true } } },
            }),
        log: {
          values: { ...logValues, status: data.status },
          ...(built === null
            ? {}
            : { undo_args: { undo_tool: 'flows_delete', kind: 'flow', ids: [built.id] } }),
        },
      };
      return { ...outcome, update: mergeUpdates(outcome.update, mine) ?? mine };
    });
  },
  render: renderRetryWalk,
});
