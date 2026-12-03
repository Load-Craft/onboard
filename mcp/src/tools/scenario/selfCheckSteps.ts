// How far the self-checks of a call have come, counted in plan steps: what the call writes as its progress
// (`scenario_check_self` reports it to the client beside the chat as a counter and a percent). A scenario is
// as long as the plan the backend lists for its newest run; a step counts once the run has answered it.
// A repair round is a stage of the same check: the steps the earlier runs reached stay counted while the new
// run starts again from its first step, so the percent never goes back.

/** A step of a run, narrowed to what the count reads. */
interface CountedStep {
  readonly planIndex: number | null;
  readonly isPreflight: boolean;
  readonly result: 'ok' | 'failed' | 'not_run';
}

/** The state of a check, narrowed to what the count reads: its runs, oldest first. */
export interface CountedCheck {
  readonly runs: readonly {
    readonly steps: readonly CountedStep[];
    readonly stepsOmitted: number;
  }[];
}

/** A scenario of the call, with whether its check has ended. */
export interface StepsInput {
  readonly state: CountedCheck | null;
  readonly final: boolean;
}

/** Steps answered of the steps in the plan. */
export interface StepCount {
  readonly done: number;
  readonly total: number;
}

/** Never shown as complete before every check has ended: the verdict is what completes a call. */
const UNFINISHED_CAP = 0.99;

/** The plan steps of one run: each plan position once (a preflight is no step of the plan), answered or not. */
function planOfRun(run: CountedCheck['runs'][number]): { total: number; reached: number } {
  const reached = new Set<number>();
  const planned = new Set<number>();
  for (const step of run.steps) {
    if (step.isPreflight || step.planIndex === null) continue;
    planned.add(step.planIndex);
    if (step.result !== 'not_run') reached.add(step.planIndex);
  }
  return { total: planned.size + run.stepsOmitted, reached: reached.size };
}

/**
 * The steps of one check: the plan of its newest run that lists steps, and the most steps any run of the
 * check answered (a repaired scenario starts again, and is not counted from 0 again). `null` while no run
 * lists its steps (queued, or a check stored before runs).
 */
export function scenarioSteps(state: CountedCheck | null): StepCount | null {
  if (state === null) return null;
  const runs = state.runs.map(planOfRun).filter((run) => run.total > 0);
  const newest = runs.at(-1);
  if (newest === undefined) return null;
  const done = Math.max(...runs.map((run) => run.reached));
  return { done: Math.min(done, newest.total), total: newest.total };
}

export interface ChecksProgress {
  /** Steps of the scenarios that list them (a scenario whose check ended counts all of its steps); `null` when none does. */
  readonly steps: StepCount | null;
  /** 0..1: steps over steps, a scenario that lists none weighing the mean of those that do (one scenario each when none does). */
  readonly fraction: number;
}

/** The progress of all the checks of a call. */
export function checksProgress(scenarios: readonly StepsInput[]): ChecksProgress {
  const counted = scenarios.map((scenario) => ({
    final: scenario.final,
    count: scenarioSteps(scenario.state),
  }));
  const known = counted.flatMap((scenario) => (scenario.count === null ? [] : [scenario.count]));
  if (known.length === 0) {
    const ended = counted.filter((scenario) => scenario.final).length;
    const all = counted.length;
    return {
      steps: null,
      fraction: all === 0 ? 1 : Math.min(ended / all, ended === all ? 1 : UNFINISHED_CAP),
    };
  }
  const mean = Math.max(1, Math.round(known.reduce((sum, c) => sum + c.total, 0) / known.length));
  let done = 0;
  let total = 0;
  let shownDone = 0;
  let shownTotal = 0;
  for (const scenario of counted) {
    const weight = scenario.count?.total ?? mean;
    total += weight;
    done += scenario.final ? weight : (scenario.count?.done ?? 0);
    if (scenario.count !== null) {
      shownTotal += scenario.count.total;
      shownDone += scenario.final ? scenario.count.total : scenario.count.done;
    }
  }
  const ended = counted.every((scenario) => scenario.final);
  return {
    steps: { done: shownDone, total: shownTotal },
    fraction: ended ? 1 : Math.min(done / total, UNFINISHED_CAP),
  };
}
