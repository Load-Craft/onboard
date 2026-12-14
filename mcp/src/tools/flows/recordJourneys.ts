// `flows_record_journeys`: the approval of the plan `flows_describe_journeys` returned, and the walk that follows.
// The approval is the person's: the call is level 3 (the walk acts in the target), so it answers with a consent
// card (the walk, the paths, the environment) and, on its repeat, asks the person in the question the call ends with; the
// plan is sent on the run's channel only after their yes, and the channel replays the proposal to a socket that
// opens late. A different set of paths, or a changed plan, is a new card. The model never approves a split.
// LoadCraft's browser walks the approved paths one after another and records the API calls of
// each; the flows are saved once, when the last path ends. The approval goes on the run's channel
// (REST has no way to send it), with the chosen paths exactly as the planner proposed them; a run
// whose walk has begun is followed without sending anything. The call waits at most 100 s and then
// returns the handle of the run (`record_run:<id>`) for `process_wait`. When the agent asks for help, the
// call ends with `needs_user` and the link of the live preview: only the creator of the run can take
// over the browser there, and this server never connects to that preview.

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import type { ToolOutcome } from '../../outcome.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { requireCapability } from '../../http/compat.js';
import {
  awaitOperation,
  encodeHandle,
  findAllRunning,
  maxWaitInput,
  parseHandle,
} from '../../ops/operation.js';
import { canonical } from '../../consent/confirmCard.js';
import { transitionalModuleTool } from '../kit/transitionalConsent.js';
import { inline } from '../../render/primitives.js';
import {
  cardViewRecordJourneys,
  renderRecordRun,
  type RecordJourneysFacts,
  type RecordRunData,
} from '../../render/views/recordFlows.js';
import { getScenarioRun } from './getWalks.js';
import { FLOWS_RECORD_JOURNEYS } from './meta.generated.js';
import { runOnACard, viewOfCarded } from '../kit/consent.js';
import { planHandle, recordRunOperation, type RecordRunSaved } from './describeJourneys.js';
import { respondWalk, type WalkSaved } from '../recordWalk.js';
import { content } from '../moduleCall.js';
import { shownNameOf } from '../../flow/maskOutline.js';

const ADVICE =
  'Update the LoadCraft server, or record the journeys in a browser and use flows_import_har.';
/** Longest name taken into an error. */
const MAX_NAME = 60;
/** Path names an error lists. */
const SHOWN_NAMES = 10;
/** A plan is found however long ago `flows_describe_journeys` returned it. */
const ANY_AGE = Number.POSITIVE_INFINITY;
const SHORT_HANDLE = /^r-([0-9a-f]{8})$/iu;

const input = z.strictObject({
  plan: z
    .string()
    .trim()
    .min(1)
    .describe(
      'The plan handle flows_describe_journeys returned (r-xxxxxxxx); its operation handle (record_run:<id>) works too.',
    ),
  paths: z
    .union([z.literal('all'), z.array(z.string().trim().min(1)).min(1)])
    .default('all')
    .describe(
      'Paths of the plan to record: "all", or the names of the ones the user chose, as the plan shows them.',
    ),
  max_wait_s: maxWaitInput('the walk of the paths'),
});

/** A name of a path (the generator's) or one the model gave, masked (FIX-76). */
const quoted = (ctx: ToolContext, name: string): string => `"${content(ctx, name, MAX_NAME)}"`;
const nameKey = (name: string): string => name.trim().toLowerCase();
/** The keys a path is chosen by: its raw name and the name the views showed masked. */
const keysOf = (name: string): string[] => [nameKey(name), nameKey(shownNameOf(name))];

/** The run of the plan this workspace recorded, by its short handle, operation handle or id. */
function findPlan(ctx: ToolContext, given: string): { id: string; saved: RecordRunSaved } {
  const short = SHORT_HANDLE.exec(given)?.[1]?.toLowerCase();
  let wanted: (id: string) => boolean;
  if (short !== undefined) {
    wanted = (id) => id.toLowerCase().startsWith(short);
  } else if (given.includes(':')) {
    const handle = parseHandle(given);
    wanted = (id) => handle.kind === 'record_run' && id === handle.id;
  } else {
    wanted = (id) => id.toLowerCase() === given.toLowerCase();
  }
  const found = findAllRunning(ctx, recordRunOperation, () => true, ANY_AGE)
    .filter((run) => wanted(run.id))
    .at(-1);
  if (found === undefined) {
    throw new ToolError('operation_unknown', { params: { value: inline(given, 120) } });
  }
  return found;
}

function nameOf(path: Readonly<Record<string, unknown>>): string {
  return typeof path['name'] === 'string' ? path['name'] : '';
}

function stepCount(path: Readonly<Record<string, unknown>>): number {
  const steps = path['steps'];
  return Array.isArray(steps) ? steps.length : 0;
}

/** The paths of the plan the call asked for, in the order of the plan, as the planner wrote them. */
function choosePaths(
  ctx: ToolContext,
  plan: string,
  proposed: readonly Readonly<Record<string, unknown>>[],
  wanted: 'all' | readonly string[],
): Readonly<Record<string, unknown>>[] {
  if (wanted === 'all') return [...proposed];
  const known = new Set(proposed.flatMap((path) => keysOf(nameOf(path))));
  const unknown = wanted.filter((name) => !known.has(nameKey(name)));
  if (unknown.length > 0) {
    const shown = proposed.slice(0, SHOWN_NAMES).map((path) => quoted(ctx, nameOf(path)));
    const more = proposed.length - shown.length;
    throw new ToolError('record_unknown_paths', {
      params: {
        plan,
        names: unknown.map((name) => quoted(ctx, name)).join(', '),
        available:
          more > 0
            ? ctx.t('record.unknownPaths.more', { names: shown.join(', '), count: more })
            : shown.join(', '),
      },
    });
  }
  const picked = new Set(wanted.map(nameKey));
  return proposed.filter((path) => keysOf(nameOf(path)).some((key) => picked.has(key)));
}

/** A refused handshake of the run's channel, which the walk cannot go on without. */
function channelRefusal(error: unknown, link: string, ctx: ToolContext): ToolError | undefined {
  if (!(error instanceof LoadcraftApiError)) return undefined;
  const { details } = error;
  const fromChannel =
    typeof details === 'object' &&
    details !== null &&
    'channel' in details &&
    details.channel === 'describe';
  if (!fromChannel) return undefined;
  const reason = ctx.t(`describe.refusal.${error.code}`);
  return new ToolError('describe_channel_refused', { params: { reason, link }, cause: error });
}

type Args = z.infer<typeof input>;

interface Assessed {
  readonly id: string;
  readonly plan: string;
  readonly saved: RecordRunSaved;
  readonly chosen: readonly Readonly<Record<string, unknown>>[];
  readonly proposed: readonly Readonly<Record<string, unknown>>[];
  readonly facts: RecordJourneysFacts;
}

/** The origin of the address the walk opens: no credentials, path, query or fragment. */
function originOf(ctx: ToolContext, raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    return content(ctx, new URL(raw).origin, 120);
  } catch {
    return null;
  }
}

/**
 * Reads the plan of the call (its state, no request that writes), the paths it chose and the target of the walk;
 * the facts are what the card is bound to. The same function runs again after the yes.
 */
async function assess(ctx: ToolContext, args: Args): Promise<Assessed> {
  await requireCapability(ctx.services.http, 'api_token_sockets', ADVICE);
  const { id, saved } = findPlan(ctx, args.plan);
  const plan = planHandle(id);
  if (saved.plan === undefined) {
    throw new ToolError('plan_not_ready', {
      params: { plan, operation: encodeHandle('record_run', id) },
    });
  }
  if (saved.walk?.approved === true) {
    throw new ToolError('flows_record_already_walking', {
      params: { plan, operation: encodeHandle('record_run', id) },
    });
  }
  const { proposed } = saved.plan;
  const chosen = choosePaths(ctx, plan, proposed, args.paths);
  let origin: string | null = null;
  try {
    const run = await getScenarioRun(ctx, { project_id: saved.projectId, run_id: id });
    origin = originOf(ctx, run.target_url);
  } catch (error) {
    // the target is a fact of the card, not a condition of it: the backend decides at the approval
    if (!(error instanceof LoadcraftApiError)) throw error;
  }
  return {
    id,
    plan,
    saved,
    chosen,
    proposed,
    facts: {
      n: chosen.length,
      walk: plan,
      origin,
      paths: chosen.map((path) => ({
        name: content(ctx, nameOf(path), 200),
        steps: stepCount(path),
      })),
    },
  };
}

/** The walk of the approved paths, after the person's yes: the approval goes on the channel, then the walk is followed. */
async function walk(
  ctx: ToolContext,
  args: Args,
  seen: Assessed,
): Promise<ToolOutcome<RecordRunData>> {
  const { id, saved, chosen, proposed } = seen;
  // the names as the live view shows them: masked like the frames of the walk (FIX-77); the
  // approval below sends the paths as the planner wrote them
  const shown = (path: Readonly<Record<string, unknown>>): string =>
    content(ctx, nameOf(path), 200);
  const walked: WalkSaved = {
    names: chosen.map(shown),
    steps: Object.fromEntries(proposed.map((path) => [shown(path), stepCount(path)])),
  };
  // The approval is this call's alone: it is never saved, so no later call can send it.
  const approval = chosen.map((path) => ({ ...path }));
  try {
    return await awaitOperation(ctx, recordRunOperation, id, {
      maxWaitS: args.max_wait_s,
      saved: { ...saved, walk: walked },
      respond: (state, frame) =>
        state.phase === 'walk' ? respondWalk(frame, approval) : undefined,
    });
  } catch (error) {
    const link = ctx.services.links.describeRun(saved.projectId, id).url;
    throw channelRefusal(error, link, ctx) ?? error;
  }
}

export const flowsRecordJourneys = transitionalModuleTool(FLOWS_RECORD_JOURNEYS, {
  title: 'Approve and record flows from a description',
  description:
    'Flows from a description, approval and browser walk: approves the plan flows_describe_journeys ' +
    "returned (all paths, or the ones the user chose) and follows LoadCraft's browser as it " +
    'walks each path and records its API calls. The flows are saved once, at the end: the result ' +
    'gives the state of every path and the saved flows with their links, or the handle ' +
    '(record_run:<id>) to pass to wait. When the agent asks for help (a one-time code, a ' +
    'CAPTCHA) it returns needs_user with the live preview link: only the user who started the ' +
    'run can take over the browser, in the LoadCraft app. It does not plan paths ' +
    '(flows_describe_journeys does), and the approval needs the WebSocket channel to LoadCraft.',
  input,
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  run: (ctx, args) =>
    runOnACard<typeof args, RecordJourneysFacts, RecordRunData>(
      FLOWS_RECORD_JOURNEYS,
      {
        async card(cardCtx, cardArgs) {
          const seen = await assess(cardCtx, cardArgs);
          return { facts: seen.facts };
        },
        cardView: cardViewRecordJourneys,
        async run(runCtx, runArgs, facts) {
          const seen = await assess(runCtx, runArgs);
          // what the yes was given to is what is sent: another plan or other paths is a new card
          if (facts === null || canonical(seen.facts) !== canonical(facts)) {
            throw new ToolError('flows_record_changed', { params: { plan: seen.plan } });
          }
          return walk(runCtx, runArgs, seen);
        },
      },
      ctx,
      args,
    ),
  render: viewOfCarded<RecordJourneysFacts, RecordRunData>(cardViewRecordJourneys, renderRecordRun),
});
