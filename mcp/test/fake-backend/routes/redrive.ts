// The re-drive of one path of a finished walk in the fake backend: the preview of what would be driven
// again, the re-drive itself (`retry-drive`, answered at once, its end on the run's channel and in the
// run's row), and the rebuild of a path's flow (`flows/{path_index}/retry`, synchronous). A walk is
// planted finished (`plantFinishedWalk`); the run's row answers for it through `redriveRunDetails`
// (the describe routes ask first). While a re-drive runs the row carries the `redrive` marker and the
// channel replays `redrive_started` to a new socket instead of the terminal frame; when it ends the
// marker is gone, the path has one more attempt, and the result is the frame `redrive_result`.
// The re-drive goes on the test clock. Registration is idempotent per fake.

import type { components } from '../../../src/http/generated/api.js';
import type { Fake, Store } from '../server.js';
import { FakeHttpError } from '../server.js';
import { FLOW_COLLECTIONS } from './flows.js';

type RunDetails = components['schemas']['RunDetailsResponse'];
type SessionPath = components['schemas']['SessionPath'];
type FlowDetail = components['schemas']['FlowDetail'];

export interface PlantedPath {
  readonly name: string;
  readonly status?: SessionPath['status'];
  readonly flow_id?: string | null;
  readonly flow_version?: number | null;
  readonly step_count?: number;
  /** How many attempts the path has before any re-drive. */
  readonly attempts?: number;
  readonly failure_reason?: string | null;
}

export interface PlantedWalk {
  readonly runId: string;
  readonly projectId: string;
  /** `completed` by default; `running` for a walk not finished. */
  readonly status?: string;
  readonly targetUrl?: string;
  readonly paths: readonly PlantedPath[];
}

/** How the re-drives of a walk go. */
export interface RedrivePlan {
  /** Milliseconds from the start to the result; default 5000. */
  readonly afterMs?: number;
  readonly outcome?: 'saved' | 'failed' | 'stopped' | 'refused';
  /** The version the flow has once the re-drive saved it; default 3. */
  readonly flowVersion?: number;
  readonly failure?: string | null;
  readonly note?: string | null;
  readonly partial?: boolean;
  /** The preview's warning (the steps that send changes); default a plain one. */
  readonly warning?: string | null;
  /** The run row never loses its marker and the channel stays silent (a re-drive that never ends). */
  readonly silent?: boolean;
  /** Every agent browser is busy: the start is refused with 409. */
  readonly busy?: boolean;
  /** The start is accepted but nothing is ever driven: no marker, no new attempt (a lost re-drive). */
  readonly neverStarts?: boolean;
  /** The rebuild of the flow fails with this text (400). */
  readonly flowRetryFailure?: string;
}

const WALKS = 'redrive_walks';
const PLANS = 'redrive_plans';
const DRIVES = 'redrive_drives';

interface StoredWalk extends PlantedWalk {
  readonly id: string;
}
interface StoredPlan {
  readonly id: string;
  readonly plan: RedrivePlan;
}
interface Drive {
  readonly id: string;
  readonly jobId: string;
  readonly attempt: number;
  readonly pathIndex: number;
  readonly fromStep: number | null;
  readonly stopped: boolean;
  readonly plan: RedrivePlan;
  readonly startedAt: string;
}

/** Plants a walk that ended: its paths, its row and its channel (a task for the socket to meet). */
export function plantFinishedWalk(fake: Fake, walk: PlantedWalk): void {
  fake.store.collection<StoredWalk>(WALKS).insert({ ...walk, id: walk.runId });
  const channel = fake.channel('describe', { project_id: walk.projectId, run_id: walk.runId });
  // a finished run's socket replays its terminal frame to every new connection
  if ((walk.status ?? 'completed') === 'completed') channel.emit({ type: 'complete', result: {} });
}

/** The way the re-drives of the walk go (default: a path saved as version 3 after 5 s). */
export function seedRedrivePlan(store: Store, runId: string, plan: RedrivePlan): void {
  const plans = store.collection<StoredPlan>(PLANS);
  plans.delete(runId);
  plans.insert({ id: runId, plan });
}

const planOf = (store: Store, runId: string): RedrivePlan =>
  store.collection<StoredPlan>(PLANS).get(runId)?.plan ?? {};

const walkOf = (store: Store, runId: string): StoredWalk | undefined =>
  store.collection<StoredWalk>(WALKS).get(runId);

const driveOf = (store: Store, runId: string): Drive | undefined =>
  store.collection<Drive>(DRIVES).get(runId);

function refuse(status: number, code: string, message: string): never {
  throw new FakeHttpError(status, { detail: { code, message } });
}

/** The marker of a re-drive under way, the attempts and the flow after the ended ones, as the row shows them. */
export function redriveRunDetails(
  fake: Fake,
  projectId: string,
  runId: string,
): RunDetails | undefined {
  const walk = walkOf(fake.store, runId);
  if (walk === undefined) return undefined;
  const drive = driveOf(fake.store, runId);
  const job = drive === undefined ? undefined : fake.jobs.find<'running' | 'done'>(drive.jobId);
  const under = drive !== undefined && !drive.stopped && job?.state === 'running';
  const paths: SessionPath[] = walk.paths.map((path, index) => {
    const base: SessionPath = {
      name: path.name,
      path_index: index,
      status: path.status ?? 'saved',
      step_count: path.step_count ?? 5,
      attempts: Array.from({ length: path.attempts ?? 1 }, (_, at) => at + 1),
      flow_id: path.flow_id ?? null,
      flow_version: path.flow_version ?? null,
      failure_reason: path.failure_reason ?? null,
      not_driven: false,
      partial: false,
    };
    if (drive === undefined || drive.pathIndex !== index || under) return base;
    const saved = (drive.plan.outcome ?? 'saved') === 'saved' && !drive.stopped;
    return {
      ...base,
      attempts: Array.from({ length: drive.attempt }, (_, at) => at + 1),
      status: saved ? 'saved' : 'failed',
      flow_version: saved ? (drive.plan.flowVersion ?? 3) : (base.flow_version ?? null),
    };
  });
  return {
    run_id: runId,
    title: 'walk',
    status: walk.status ?? 'completed',
    protocol_version: 2,
    all_paths_failed: false,
    awaiting_split_approval: false,
    target_url: walk.targetUrl ?? 'https://shop.example.test/start',
    target_host: hostOf(walk.targetUrl ?? 'https://shop.example.test/start'),
    paths,
    flows_saved: [],
    redrive: under
      ? {
          attempt: drive.attempt,
          from_step: drive.fromStep,
          path_index: drive.pathIndex,
          started_at: drive.startedAt,
        }
      : null,
  };
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

const registered = new WeakSet<Fake>();

export function registerRedriveRoutes(fake: Fake): void {
  if (registered.has(fake)) return;
  registered.add(fake);
  const base = '/api/v1/projects/{project_id}/scenario-from-description/runs/{run_id}';
  const requireWalk = (store: Store, runId: string, index: number): StoredWalk => {
    const walk = walkOf(store, runId);
    if (walk === undefined)
      throw new FakeHttpError(404, { detail: `Scenario run not found: ${runId}` });
    if (index >= walk.paths.length) {
      refuse(400, 'path_index_out_of_range', `path ${String(index)} does not exist`);
    }
    return walk;
  };
  const finished = (walk: StoredWalk): void => {
    if ((walk.status ?? 'completed') === 'running' || walk.status === 'queued') {
      refuse(409, 'run_not_finished', 'the run has not finished');
    }
  };
  const underWay = (runId: string): boolean => {
    const drive = driveOf(fake.store, runId);
    return (
      drive !== undefined &&
      !drive.stopped &&
      fake.jobs.find<'running' | 'done'>(drive.jobId)?.state === 'running'
    );
  };

  fake.route('GET', `${base}/paths/{path_index}/redrive-preview`, (req, store) => {
    const index = Number(req.params.path_index);
    const walk = requireWalk(store, req.params.run_id, index);
    finished(walk);
    const plan = planOf(store, req.params.run_id);
    const boundary = 4;
    const asked = req.query['from_step'];
    const from = asked === undefined ? boundary : Number(asked);
    if (from < 1 || from > boundary) {
      refuse(400, 'from_step_after_boundary', `from_step ${String(from)} is past the boundary`);
    }
    return {
      status: 200,
      body: {
        attempt: walk.paths[index]?.attempts ?? 1,
        boundary,
        from_step: from,
        last_step: 6,
        replayed_steps: Array.from({ length: from - 1 }, (_, at) => at + 1),
        skipped_steps: [],
        mutating_steps: [2],
        warning: plan.warning === undefined ? 'Step 2 sends changes to the target.' : plan.warning,
      },
    };
  });

  fake.route('POST', `${base}/paths/{path_index}/retry-drive`, (req, store) => {
    const runId = req.params.run_id;
    const index = Number(req.params.path_index);
    const walk = requireWalk(store, runId, index);
    finished(walk);
    if (underWay(runId)) refuse(409, 'drive_in_progress', 'a re-drive is under way');
    const plan = planOf(store, runId);
    if (plan.busy === true) {
      throw new FakeHttpError(409, {
        detail: { error: 'agent_browsers_busy', message: 'every agent browser is busy', limit: 2 },
      });
    }
    const body = (req.body ?? {}) as { from_step?: number | null };
    const fromStep = body.from_step ?? null;
    const attempt = (walk.paths[index]?.attempts ?? 1) + 1;
    const job = fake.jobs.start<'running' | 'done'>('redrive', {
      steps: [
        { afterMs: 0, state: 'running' },
        { afterMs: plan.afterMs ?? 5000, state: 'done' },
      ],
    });
    if (plan.neverStarts === true) {
      return {
        status: 202,
        body: { attempt, from_step: fromStep, path_index: index, run_id: runId },
      };
    }
    const startedAt = new Date(job.startedAt).toISOString();
    const drives = store.collection<Drive>(DRIVES);
    drives.delete(runId);
    drives.insert({
      id: runId,
      jobId: job.id,
      attempt,
      pathIndex: index,
      fromStep,
      stopped: false,
      plan,
      startedAt,
    });
    const channel = fake.channel('describe', { project_id: req.params.project_id, run_id: runId });
    const flowId = walk.paths[index]?.flow_id ?? null;
    const version = plan.flowVersion ?? 3;
    const outcome = plan.outcome ?? 'saved';
    const result = {
      type: 'redrive_result',
      attempt,
      path_index: index,
      outcome,
      flow_id: outcome === 'saved' ? flowId : null,
      flow_version: outcome === 'saved' ? version : null,
      failure: outcome === 'failed' ? (plan.failure ?? 'the agent got lost') : null,
      note: plan.note ?? null,
      partial: plan.partial ?? false,
      recoverable: outcome === 'failed',
      refusal: null,
      stop_cause: outcome === 'stopped' ? 'user_stop' : null,
    } as const;
    if (plan.silent !== true) {
      channel.attach(
        job,
        [
          {
            afterMs: 0,
            frame: {
              type: 'redrive_started',
              attempt,
              from_step: fromStep,
              path_index: index,
              started_at: startedAt,
            },
          },
          { afterMs: plan.afterMs ?? 5000, frame: result },
        ],
        () => driveOf(store, runId)?.stopped !== true,
      );
      channel.onMessage((message) => {
        if ((message as { type?: string }).type !== 'stop') return;
        const drive = driveOf(store, runId);
        if (drive === undefined || drive.stopped || !underWay(runId)) return;
        store.collection<Drive>(DRIVES).update(runId, { stopped: true });
        channel.emit({ type: 'stop_accepted' });
        channel.emit({
          ...result,
          outcome: 'stopped',
          flow_id: null,
          flow_version: null,
          failure: null,
          stop_cause: 'user_stop',
          recoverable: false,
        });
      });
    }
    if (outcome === 'saved' && flowId !== null) {
      store
        .collection<FlowDetail>(FLOW_COLLECTIONS.flows)
        .update(flowId, { current_version: version });
    }
    return {
      status: 202,
      body: { attempt, from_step: fromStep, path_index: index, run_id: runId },
    };
  });

  fake.route('POST', `${base}/flows/{path_index}/retry`, (req, store) => {
    const runId = req.params.run_id;
    const index = Number(req.params.path_index);
    const walk = requireWalk(store, runId, index);
    finished(walk);
    const plan = planOf(store, runId);
    const flowId = walk.paths[index]?.flow_id ?? null;
    if (plan.flowRetryFailure !== undefined || flowId === null) {
      throw new FakeHttpError(400, { detail: plan.flowRetryFailure ?? 'Journey built no flow' });
    }
    store
      .collection<FlowDetail>(FLOW_COLLECTIONS.flows)
      .update(flowId, { current_version: plan.flowVersion ?? 3 });
    return { status: 200, body: { flow_id: flowId, note: plan.note ?? null } };
  });
}
