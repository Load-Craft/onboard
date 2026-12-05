// Moves the process kept under '_new' (the log and the operations written before a project
// existed) under the key of the project that was just created, and binds the workspace to it. One write:
// removing '_new', creating (or merging into) process[projectId] and setting `bound_project_id` happen under
// one lock, so a reader sees either the state before or the state after, never a half.
//
// This is the only move of '_new' in the plugin; the state schema has no move of its own.
import { NEW_KEY, type Process, type State } from './processState.js';
import type { ProcessStore, StateWriteResult } from './reducer.js';

type Check = NonNullable<Process['steps']['project']['checks'][string]>;

const union = <T>(first: readonly T[], second: readonly T[]): T[] => [
  ...new Set([...first, ...second]),
];

/** Items of both lists, the first occurrence of an `id` wins, ordered by time (ties keep list order). */
function mergeEntries<T extends { id: string; at: string }>(
  first: readonly T[],
  second: readonly T[],
): T[] {
  const seen = new Set<string>();
  return [...first, ...second]
    .filter((item) => !seen.has(item.id) && Boolean(seen.add(item.id)))
    .map((item, index) => ({ item, index }))
    .sort((a, b) => Date.parse(a.item.at) - Date.parse(b.item.at) || a.index - b.index)
    .map(({ item }) => item);
}

/** A check is the newer verdict: the later `at` wins, the project's on a tie. */
const newer = (kept: Check, other: Check): Check =>
  Date.parse(other.at) > Date.parse(kept.at) ? other : kept;

function mergeSteps(existing: Process['steps'], fresh: Process['steps']): Process['steps'] {
  const out: Record<string, unknown> = {};
  for (const module of Object.keys(existing) as (keyof Process['steps'])[]) {
    const kept = existing[module];
    const other = fresh[module];
    const checks: Record<string, Check | undefined> = { ...other.checks };
    for (const [name, check] of Object.entries(kept.checks)) {
      const rival = checks[name];
      if (check !== undefined) checks[name] = rival === undefined ? check : newer(check, rival);
    }
    out[module] = { ...kept, status: kept.status === 'todo' ? other.status : kept.status, checks };
  }
  return out as Process['steps'];
}

/**
 * The project already has a process (an earlier adoption, or calls made after the project was created): what
 * `_new` carries joins it. The project's own values win where it has one: ids (lists are united, scenario_ids
 * merged), choices (per field), checks (the later one wins), labels. Log and reads of both sides are joined
 * without duplicates and ordered by time; operations are matched by handle (the more recently updated one
 * wins).
 */
function merge(existing: Process, fresh: Process): Process {
  const operations = new Map(existing.operations.map((o) => [o.handle, o]));
  for (const o of fresh.operations) {
    const held = operations.get(o.handle);
    if (held === undefined || Date.parse(o.updated_at) > Date.parse(held.updated_at)) {
      operations.set(o.handle, o);
    }
  }
  return {
    ...existing,
    ids: {
      ...fresh.ids,
      ...existing.ids,
      flow_ids: union(existing.ids.flow_ids, fresh.ids.flow_ids),
      dataset_ids: union(existing.ids.dataset_ids, fresh.ids.dataset_ids),
      scenario_ids: { ...fresh.ids.scenario_ids, ...existing.ids.scenario_ids },
    },
    labels: { ...fresh.labels, ...existing.labels },
    choices: {
      flows: { ...fresh.choices.flows, ...existing.choices.flows },
      scenario: { ...fresh.choices.scenario, ...existing.choices.scenario },
      run: { ...fresh.choices.run, ...existing.choices.run },
      data: { ...fresh.choices.data, ...existing.choices.data },
      functional: { ...fresh.choices.functional, ...existing.choices.functional },
    },
    steps: mergeSteps(existing.steps, fresh.steps),
    operations: [...operations.values()],
    problems: [...existing.problems, ...fresh.problems],
    log: mergeEntries(existing.log, fresh.log),
    reads: mergeEntries(existing.reads, fresh.reads),
    reads_total: existing.reads_total + fresh.reads_total,
  };
}

/** The state after the move; the same object when there is nothing under '_new' (so nothing is written). */
export function rebindState(state: State, projectId: string): State {
  const fresh = state.process[NEW_KEY];
  if (fresh === undefined) return state;
  const rest = Object.fromEntries(Object.entries(state.process).filter(([key]) => key !== NEW_KEY));
  const existing = rest[projectId];
  const moved: Process =
    existing === undefined
      ? { ...fresh, ids: { ...fresh.ids, project_id: projectId } }
      : merge(existing, fresh);
  return { ...state, bound_project_id: projectId, process: { ...rest, [projectId]: moved } };
}

/** One write of the state file; idempotent (a second call finds no '_new' and writes nothing). */
export function bindProject(store: ProcessStore, newId: string): Promise<StateWriteResult> {
  return store.writeState((state) => rebindState(state, newId));
}

/**
 * The state after the projects `projectIds` were deleted in LoadCraft: their processes are gone, and
 * `bound_project_id` too when it named one of them. The same object when the file holds none of them
 * (so nothing is written).
 */
export function forgetProjectsState(state: State, projectIds: readonly string[]): State {
  const gone = new Set(projectIds);
  const kept = Object.entries(state.process).filter(([key]) => !gone.has(key));
  const unbind = state.bound_project_id !== undefined && gone.has(state.bound_project_id);
  if (kept.length === Object.keys(state.process).length && !unbind) return state;
  const { bound_project_id: bound, ...rest } = state;
  return {
    ...(unbind ? rest : { ...rest, ...(bound === undefined ? {} : { bound_project_id: bound }) }),
    process: Object.fromEntries(kept),
  };
}

/** One write of the state file that forgets deleted projects; idempotent. */
export function forgetProjects(
  store: ProcessStore,
  projectIds: readonly string[],
): Promise<StateWriteResult> {
  return store.writeState((state) => forgetProjectsState(state, projectIds));
}
