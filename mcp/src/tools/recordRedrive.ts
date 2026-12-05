// The re-drive of one path of a finished walk (`flows_retry_walk`, part path): the browser drives the
// path again and saves a new version of its flow. It is a phase of the operation kind `record_run`,
// next to the plan and the first walk (`flowsDescribeJourneys.ts`), because the handle, the channel
// and the stop message are the walk's, and the state schema knows no other kind.
//
// What the first walk takes for granted does not hold here. The run is already `completed`, its channel
// replays the old terminal frame to every new socket, and its row says `completed` from the first
// moment. So the end of a re-drive is never read from the run's status or from a terminal frame of the
// walk: it is `redrive_result` (or `redrive_cancelled`) of this attempt, or, through REST, the run's
// row WITHOUT the `redrive` marker and with the path at the attempt this call started. A marker
// that the call cannot place (another path, another attempt) or no marker with the attempt not yet there
// is a re-drive "running" until `LOST_AFTER_MS` since the start, then "lost" (the browser
// may never have started). The run is stopped as a walk is: the `stop` message of the channel.

import * as z from 'zod';

import { getDescribeRun, type DescribeRun, type RunPath } from '../api/describe.js';
import type { ToolContext, Translator } from '../context.js';
import { ToolError } from '../errors.js';
import { withheldJobText } from '../http/errors.js';
import type { OperationContext } from '../ops/operation.js';
import type { DoneOutcome, OperationProgress } from '../outcome.js';
import type { RetryWalkData, RetryWalkStatus } from '../render/flows/retryWalk.js';
import type { ParsedFrame } from '../ws/frames.js';
import { readBuilt } from './flows/fromSuggestions.js';
import { content } from './moduleCall.js';

/** What a `record_run` operation of a re-drive keeps with the run (the free-form `saved` of its entry). */
export const redriveSavedSchema = z.object({
  pathIndex: z.number().int().min(0),
  /** The attempt the start answered: the one this operation waits for. */
  attempt: z.number().int().min(1),
  fromStep: z.number().int().nullable(),
  /** Clock time of the start, in milliseconds: the lost-after timeout counts from it. */
  startedAt: z.number(),
});
export type RedriveSaved = z.infer<typeof redriveSavedSchema>;

/** How long a re-drive the backend never shows (no marker, the attempt not there) is waited for. */
export const LOST_AFTER_MS = 600_000;

type Outcome = 'saved' | 'failed' | 'stopped' | 'refused';

interface Result {
  readonly outcome: Outcome;
  readonly flowId: string | null;
  readonly flowVersion: number | null;
  readonly failure: string | null;
  readonly note: string | null;
  readonly partial: boolean;
}

export interface RedriveState {
  readonly phase: 'redrive';
  readonly pathIndex: number;
  readonly attempt: number;
  readonly fromStep: number | null;
  /** The browser was seen driving: the frame `redrive_started` or the marker of the run. */
  readonly started: boolean;
  readonly stopping: boolean;
  /** `redrive_result` of this attempt. */
  readonly result?: Result;
  /** `redrive_cancelled` of this attempt. */
  readonly cancelled?: boolean;
  /** Read through REST: the path reached this attempt and the run shows no re-drive. */
  readonly restEnded?: boolean;
  /** Read through REST: nothing showed the re-drive in time. */
  readonly lost?: boolean;
}

export function redriveInitial(saved: RedriveSaved): RedriveState {
  return {
    phase: 'redrive',
    pathIndex: saved.pathIndex,
    attempt: saved.attempt,
    fromStep: saved.fromStep,
    started: false,
    stopping: false,
  };
}

const mine = (state: RedriveState, frame: { data: { attempt: number; path_index: number } }) =>
  frame.data.attempt === state.attempt && frame.data.path_index === state.pathIndex;

/** Folds a frame into the state: only the frames of this re-drive count, the old terminal frame of the walk never does. */
export function reduceRedrive(state: RedriveState, frame: ParsedFrame<'describe'>): RedriveState {
  switch (frame.type) {
    case 'redrive_started':
      return mine(state, frame) ? { ...state, started: true } : state;
    case 'redrive_cancelled':
      return mine(state, frame) ? { ...state, started: true, cancelled: true } : state;
    case 'redrive_result': {
      if (!mine(state, frame)) return state;
      const { data } = frame;
      return {
        ...state,
        started: true,
        result: {
          outcome: ['saved', 'failed', 'stopped', 'refused'].includes(data.outcome)
            ? (data.outcome as Outcome)
            : 'failed',
          flowId: data.flow_id,
          flowVersion: data.flow_version,
          failure: data.failure,
          note: data.note,
          partial: data.partial,
        },
      };
    }
    case 'stop_accepted':
      return state.started ? { ...state, stopping: true } : state;
    default:
      // the plan, the walk and the old terminal frame of the finished run say nothing of this re-drive
      return state;
  }
}

/** The texts of the re-drive's frame are the browser's and the model's: masked as the walk's are. */
export function acceptRedriveFrame(
  ctx: ToolContext,
  frame: ParsedFrame<'describe'>,
): ParsedFrame<'describe'> {
  if (frame.type !== 'redrive_result') return frame;
  const { data } = frame;
  return {
    ...frame,
    data: {
      ...data,
      failure: data.failure === null ? null : content(ctx, data.failure, 300),
      note: data.note === null ? null : content(ctx, data.note, 300),
    },
  };
}

export function redriveIsTerminal(state: RedriveState): boolean {
  return (
    state.result !== undefined ||
    state.cancelled === true ||
    state.restEnded === true ||
    state.lost === true
  );
}

/** How the operation's row ends: a re-drive that was lost or cancelled, or that failed; undefined for a result. */
export function redriveEnded(state: RedriveState): 'failed' | 'cancelled' | 'lost' | undefined {
  if (state.lost === true) return 'lost';
  if (state.cancelled === true) return 'cancelled';
  const outcome = state.result?.outcome;
  return outcome === 'failed' || outcome === 'refused' ? 'failed' : undefined;
}

/** The path of the run this re-drive is about. */
const pathOf = (run: DescribeRun, index: number): RunPath | undefined =>
  run.paths.find((path) => path.index === index);

/**
 * The state read through REST. The old `completed` row is not an end: the marker decides while it is up,
 * and after it the path must be at this attempt.
 */
export async function recoverRedrive(
  ctx: OperationContext,
  id: string,
  projectId: string,
  saved: RedriveSaved,
): Promise<RedriveState> {
  const run = await getDescribeRun(ctx, projectId, id);
  const base = redriveInitial(saved);
  const path = pathOf(run, saved.pathIndex);
  const { redrive } = run;
  if (redrive !== null) {
    const known = redrive.pathIndex === saved.pathIndex && redrive.attempt === saved.attempt;
    if (known) return { ...base, started: true };
    // a marker this call cannot place: running, until the time is out
    return ctx.clock.now() - saved.startedAt > LOST_AFTER_MS ? { ...base, lost: true } : base;
  }
  if (path !== undefined && path.lastAttempt >= saved.attempt) {
    return { ...base, started: true, restEnded: true };
  }
  return ctx.clock.now() - saved.startedAt > LOST_AFTER_MS ? { ...base, lost: true } : base;
}

export function describeRedrive(state: RedriveState, t: Translator): OperationProgress {
  const params = {
    path: String(state.pathIndex),
    attempt: String(state.attempt),
    from: state.fromStep === null ? '' : String(state.fromStep),
  };
  const key = state.stopping
    ? 'flows_retry_walk.stopping'
    : state.fromStep === null
      ? 'flows_retry_walk.started.noStep'
      : 'flows_retry_walk.started';
  return { message: t(key, params) };
}

/** How a re-drive that ended is told: from the result frame, else from the path as the run shows it. */
function factsOf(state: RedriveState, path: RunPath | undefined): Result {
  if (state.result !== undefined) return state.result;
  if (state.cancelled === true) {
    return {
      outcome: 'stopped',
      flowId: null,
      flowVersion: null,
      failure: null,
      note: null,
      partial: false,
    };
  }
  switch (path?.status) {
    case 'saved':
    case 'built':
      return {
        outcome: 'saved',
        flowId: path.flowId,
        flowVersion: path.flowVersion,
        failure: null,
        note: null,
        partial: path.partial,
      };
    case 'stopped':
      return {
        outcome: 'stopped',
        flowId: null,
        flowVersion: null,
        failure: null,
        note: null,
        partial: false,
      };
    default:
      return {
        outcome: 'failed',
        flowId: null,
        flowVersion: null,
        failure: path?.failureReason ?? null,
        note: null,
        partial: false,
      };
  }
}

export async function finishRedrive(
  ctx: ToolContext,
  id: string,
  state: RedriveState,
  projectId: string,
): Promise<DoneOutcome<RetryWalkData>> {
  const link = ctx.services.links.describeRun(projectId, id);
  if (state.lost === true) {
    throw new ToolError('flows_redrive_lost', {
      params: { path: String(state.pathIndex), link: link.url },
    });
  }
  const run = await getDescribeRun(ctx, projectId, id);
  const facts = factsOf(state, pathOf(run, state.pathIndex));
  if (facts.outcome === 'refused') throw new ToolError('agent_browsers_busy');
  const flowId = facts.flowId ?? pathOf(run, state.pathIndex)?.flowId ?? null;
  const built =
    facts.outcome === 'saved' && flowId !== null
      ? await readBuilt(ctx, projectId, flowId)
      : undefined;
  const status: RetryWalkStatus =
    state.cancelled === true
      ? 'cancelled'
      : facts.outcome === 'saved'
        ? facts.partial
          ? 'partial'
          : 'saved'
        : facts.outcome === 'stopped'
          ? 'stopped'
          : 'failed';
  const failure =
    facts.failure === null
      ? null
      : (withheldJobText(ctx, 'flows_retry_walk', facts.failure) ?? null);
  const note = status === 'failed' ? (failure ?? facts.note) : facts.note;
  const version = built?.outline.version ?? facts.flowVersion;
  return {
    status: 'done',
    data: {
      walk_id: id,
      path_index: state.pathIndex,
      part: 'path',
      attempt: state.attempt,
      from_step: state.fromStep,
      status,
      flow:
        built === undefined || version === null
          ? null
          : { id: built.outline.flowId, name: built.outline.name, version },
      note: note === null ? null : content(ctx, note, 300),
    },
    links: built === undefined ? [] : [ctx.services.links.flow(projectId, built.outline.flowId)],
  };
}
