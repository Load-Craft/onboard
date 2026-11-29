// The regeneration of a scenario in the fake backend: `POST …/scenarios/{id}/regenerate-async` and its
// cancel. A regeneration is a job on the test clock; its frames go out on the `scenario` channel (the
// channel the generation uses, run id the key), and when the clock reaches its end the scenario is at
// the next version (a failed or cancelled run leaves it as it was). LoadCraft then starts the
// self-check of the new version by itself: the scenario detail shows a check in progress for a while
// and then the planned verdict. The routes are registered after the generation's and the self-check's
// (their hooks are chained, not replaced); registration is idempotent per fake.

import { FakeHttpError, type Fake } from '../server.js';
import { scenarioDetailHooks, scenarioReadHooks } from './data.js';
import { registerScenarioRoutes } from './scenarios.js';
import { failureDocument, registerSelfCheckRoutes, selfCheckDocument } from './selfCheck.js';
import { SKLEP_COLLECTIONS, type SklepScenario } from '../worlds/sklep.js';

export interface RegenerationScript {
  /** The run ends this long after the start; default 8 s. */
  readonly endAfterMs?: number;
  /** How it ends: a new version (default), an `error` frame, cancelled by a test. */
  readonly outcome?: 'complete' | { readonly error: string; readonly status_code?: number };
  /** How long the automatic self-check runs after the end; default 5 s. */
  readonly checkMs?: number;
  /** The verdict of the self-check; default `passed`. */
  readonly verdict?: 'passed' | 'failed';
  /** The failing request and message of a `failed` verdict. */
  readonly failure?: { readonly request: string; readonly message: string };
  /** LoadCraft does not start the self-check by itself: only a POST starts one. */
  readonly noAutoCheck?: boolean;
  /** No frames at all; the version is bumped all the same. */
  readonly silent?: boolean;
}

export interface Regeneration {
  readonly runId: string;
  readonly scenarioId: string;
  readonly body: Record<string, unknown>;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly cancelled: boolean;
}

export interface RegenerationFake {
  /** The script of the next regeneration of the scenario. */
  script(scenarioId: string, ...runs: RegenerationScript[]): void;
  runs(): readonly Regeneration[];
}

interface Run {
  readonly runId: string;
  readonly scenarioId: string;
  readonly body: Record<string, unknown>;
  readonly startedAt: number;
  readonly endsAt: number;
  readonly script: RegenerationScript;
  applied: boolean;
  cancelled: boolean;
  /** The version the scenario got. */
  version: number | null;
}

const registered = new WeakMap<Fake, RegenerationFake>();
const DEFAULT_END_MS = 8_000;
const DEFAULT_CHECK_MS = 5_000;

export function registerScenarioRegenerateRoutes(fake: Fake): RegenerationFake {
  const known = registered.get(fake);
  if (known !== undefined) return known;
  registerScenarioRoutes(fake);
  registerSelfCheckRoutes(fake);

  const scripts = new Map<string, RegenerationScript[]>();
  const started: Run[] = [];
  const scenarios = () => fake.store.collection<SklepScenario>(SKLEP_COLLECTIONS.scenarios);

  /** Applies every regeneration that has ended: the next version, once. */
  const settle = (): void => {
    for (const run of started) {
      if (run.applied) continue;
      const job = fake.jobs.find(run.runId);
      if (job === undefined || !job.finished) continue;
      run.applied = true;
      if (
        run.cancelled ||
        (run.script.outcome !== undefined && run.script.outcome !== 'complete')
      ) {
        continue;
      }
      const scenario = scenarios().get(run.scenarioId);
      if (scenario === undefined) continue;
      run.version = scenario.current_version + 1;
      scenarios().update(run.scenarioId, { current_version: run.version });
    }
  };
  const priorRead = scenarioReadHooks.get(fake);
  scenarioReadHooks.set(fake, () => {
    priorRead?.();
    settle();
  });
  const priorDetail = scenarioDetailHooks.get(fake);
  scenarioDetailHooks.set(fake, (scenario) => {
    const base = priorDetail === undefined ? { ...scenario } : priorDetail(scenario);
    const run = [...started]
      .reverse()
      .find((one) => one.scenarioId === scenario.id && one.version !== null);
    if (run === undefined || run.version === null || run.script.noAutoCheck === true) return base;
    const sinceEnd = fake.jobs.find(run.runId)?.elapsedMs ?? 0;
    const checkMs = run.script.checkMs ?? DEFAULT_CHECK_MS;
    const passing = base.self_check ?? scenario.self_check ?? selfCheckDocument({});
    if (sinceEnd - (run.endsAt - run.startedAt) < checkMs) {
      return {
        ...base,
        self_check: selfCheckDocument({ status: 'running', scenario_version: run.version }),
      };
    }
    if (run.script.verdict === 'failed') {
      return {
        ...base,
        self_check: selfCheckDocument({
          status: 'failed',
          scenario_version: run.version,
          failure: failureDocument(
            run.script.failure?.request ?? 'GET /products',
            run.script.failure?.message ?? 'status 500',
            null,
            500,
          ),
        }),
      };
    }
    return { ...base, self_check: { ...passing, status: 'passed', scenario_version: run.version } };
  });

  const control: RegenerationFake = {
    script(scenarioId, ...runs) {
      scripts.set(scenarioId, [...(scripts.get(scenarioId) ?? []), ...runs]);
    },
    runs() {
      settle();
      return started.map((run) => ({
        runId: run.runId,
        scenarioId: run.scenarioId,
        body: run.body,
        startedAt: run.startedAt,
        endsAt: run.endsAt,
        cancelled: run.cancelled,
      }));
    },
  };
  registered.set(fake, control);

  const base = '/api/v1/projects/{project_id}/gatling/scenarios/{scenario_id}/regenerate-async';
  fake.route('POST', base, (req, store, jobs) => {
    store
      .collection(SKLEP_COLLECTIONS.projects)
      .require(req.params.project_id, `Project not found: ${req.params.project_id}`);
    settle();
    const scenario = scenarios().get(req.params.scenario_id);
    if (scenario === undefined) throw new FakeHttpError(404, { detail: 'Scenario not found' });
    const script = scripts.get(scenario.id)?.shift() ?? {};
    const endMs = script.endAfterMs ?? DEFAULT_END_MS;
    const outcome = script.outcome ?? 'complete';
    const job = jobs.start('scenario_regeneration', {
      steps: [
        { afterMs: 0, state: 'running' },
        { afterMs: endMs, state: outcome === 'complete' ? 'done' : 'failed' },
      ],
    });
    const run: Run = {
      runId: job.id,
      scenarioId: scenario.id,
      body: (req.body ?? {}) as Record<string, unknown>,
      startedAt: job.startedAt,
      endsAt: job.startedAt + endMs,
      script,
      applied: false,
      cancelled: false,
      version: null,
    };
    started.push(run);
    if (script.silent !== true) {
      const last =
        outcome === 'complete'
          ? {
              type: 'gatling-scenario:complete',
              payload: { run_id: job.id, scenario_id: scenario.id, status: 'completed' },
            }
          : {
              type: 'gatling-scenario:error',
              payload: {
                error: outcome.error,
                recoverable: false,
                ...(outcome.status_code === undefined ? {} : { status_code: outcome.status_code }),
              },
            };
      fake.channel('scenario', { run_id: job.id }).attach(
        job,
        [
          {
            afterMs: Math.floor(endMs / 2),
            frame: {
              type: 'gatling-scenario:progress',
              payload: {
                status: 'in_progress',
                progress: 50,
                current_step: 'generate_skeleton',
                step_label: 'Generating code',
              },
            },
          },
          { afterMs: endMs, frame: last },
        ],
        () => !run.cancelled,
      );
    }
    return { status: 200, body: { run_id: job.id, status: 'started' } };
  });

  fake.route('POST', `${base}/{run_id}/cancel`, (req, _store, jobs) => {
    const run = started.find((one) => one.runId === req.params.run_id);
    const job = jobs.find(req.params.run_id);
    if (run === undefined || job === undefined || job.finished) {
      throw new FakeHttpError(404, {
        detail: `No running regeneration for run: ${req.params.run_id}`,
      });
    }
    run.cancelled = true;
    fake.channel('scenario', { run_id: run.runId }).emit({
      type: 'gatling-scenario:cancelled',
      payload: { run_id: run.runId, status: 'cancelled' },
    });
    return { status: 200, body: { run_id: run.runId, status: 'cancelling' } };
  });

  return control;
}
