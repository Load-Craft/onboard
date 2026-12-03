// The status of one row of a list the mod reads for its panel (`from_panel`): `status`, `reasons[]` and
// `running?`, computed when the list is read from facts the read already holds, never stored. The rules are those
// of the work summary of `process_get_status` (`workSummary.ts`): one set of reasons, one order, one weight; this
// module only applies them to the rows of the lists. `running` is a mark on the row beside the status.

import {
  flowReasons,
  scenarioReasons,
  sorted,
  worst,
  type ItemReason,
  type ItemStatus,
  type ScenarioFacts,
} from './workSummary.js';

/** What a row of a panel list carries. */
export interface ItemState {
  readonly status: ItemStatus;
  readonly reasons: ItemReason[];
  /** An operation works on the item right now; absent otherwise. */
  readonly running?: true;
}

const stateOf = (reasons: ItemReason[]): ItemState => ({ status: worst(reasons), reasons });

/** A flow: open questions of the generator, or a pin to an older docs version. */
export function flowState(flow: { stale: boolean; needsInput: boolean }): ItemState {
  return stateOf(flowReasons(flow));
}

/** A scenario; `staleFlows` are the ids of the flows pinned to an older docs version. */
export function scenarioState(scenario: ScenarioFacts, staleFlows: ReadonlySet<string>): ItemState {
  return stateOf(scenarioReasons(scenario, staleFlows));
}

/** A composition: a member that drifted from its scenario, or a composition the backend finds invalid. */
export function compositionState(composition: {
  drifted: boolean;
  /** Null when the backend did not say. */
  valid: boolean | null;
}): ItemState {
  return stateOf(
    sorted([
      ...(composition.valid === false ? (['invalid'] as const) : []),
      ...(composition.drifted ? (['drifted'] as const) : []),
    ]),
  );
}

/**
 * A version of the documentation: an older one that flows are still pinned to is `stale` (`superseded`); the
 * current one, and an older one nothing is pinned to, are `ready`. Without the count (the flows could not be
 * read) nothing is said against the version.
 */
export function docsVersionState(version: {
  current: boolean;
  pinnedFlows: number | null;
}): ItemState {
  return stateOf(
    !version.current && version.pinnedFlows !== null && version.pinnedFlows > 0
      ? ['superseded']
      : [],
  );
}

/** The state with the mark that an operation works on the item; unchanged when none does. */
export function withRunning(state: ItemState, running: boolean): ItemState {
  return running ? { ...state, running: true } : state;
}

/** The fields a row of a panel list carries. */
export interface ItemFields {
  readonly status: ItemStatus;
  readonly reasons: ItemReason[];
  readonly running?: true;
}

/** The fields a row carries: the state's, nothing else. */
export function itemFields(state: ItemState): ItemFields {
  return {
    status: state.status,
    reasons: state.reasons,
    ...(state.running === true ? { running: true as const } : {}),
  };
}

/** The ids the problems of one code point at (`ref.id`), e.g. the scenarios found drifted. */
export function problemRefs(
  problems: readonly { code: string; ref?: { id: string } | undefined }[] | undefined,
  code: string,
): Set<string> {
  return new Set(
    (problems ?? []).flatMap((problem) =>
      problem.code === code && problem.ref !== undefined ? [problem.ref.id] : [],
    ),
  );
}

/** The flow ids the problems of one code list (`flow_ids`), e.g. the flows pinned to an older docs version. */
export function problemFlowIds(
  problems: readonly { code: string; flow_ids?: readonly string[] | undefined }[] | undefined,
  code: string,
): Set<string> {
  return new Set(
    (problems ?? []).flatMap((problem) => (problem.code === code ? (problem.flow_ids ?? []) : [])),
  );
}

/**
 * The names of the objects that operations of the given kinds work on now. An operation row carries the name of
 * its object (masked when it was written), not its id, so a row of a list is matched by its masked name.
 */
export function liveNames(
  operations: readonly { kind: string; status: string; label?: string | undefined }[],
  kinds: readonly string[],
): Set<string> {
  return new Set(
    operations.flatMap((operation) =>
      kinds.includes(operation.kind) &&
      (operation.status === 'running' || operation.status === 'waiting_user') &&
      operation.label !== undefined
        ? [operation.label]
        : [],
    ),
  );
}
