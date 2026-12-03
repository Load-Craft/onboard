// The summary of the work phase of `process_get_status` (data block): counts of what the project holds and how it
// stands, and the few items that need attention first. Everything here is counted from facts the status read has
// already (flows, scenarios with their slots and self-check, environments with their last probe, the runs): no request
// is added. Names arrive masked; this module never sees a raw one.
//
// The status of an item is its worst reason: `failing` > `incomplete` > `stale` > `unchecked` > `ready`.

/** How an item stands; `ready` is nothing missing. */
export type ItemStatus = 'ready' | 'unchecked' | 'stale' | 'incomplete' | 'failing';

/** The reasons an item is not ready; an open list for a client (a code it does not know is ignored). */
export type ItemReason =
  | 'probe_failed'
  | 'never_probed'
  | 'needs_input'
  | 'old_docs'
  | 'slot_missing'
  | 'self_check_failed'
  | 'self_check_none'
  | 'self_check_old'
  | 'flow_stale'
  | 'drifted'
  | 'superseded'
  | 'invalid';

export interface AttentionItem {
  readonly kind: 'environment' | 'flow' | 'scenario';
  readonly id: string;
  /** Masked. */
  readonly name: string;
  readonly status: Exclude<ItemStatus, 'ready'>;
  /** Every reason, the heaviest first. */
  readonly reasons: ItemReason[];
}

/** Counts of the work phase; each item is counted once, under its worst status. */
export interface WorkView {
  readonly environments: {
    readonly total: number;
    readonly failing: number;
    readonly unchecked: number;
  };
  readonly flows: { readonly total: number; readonly stale: number; readonly incomplete: number };
  readonly scenarios: {
    readonly total: number;
    readonly ready: number;
    readonly unchecked: number;
    readonly stale: number;
    readonly incomplete: number;
    readonly failing: number;
  };
  /** Runs the backend lists for the project (the newest ones, up to its list limit). */
  readonly runsTotal: number;
}

/** What the summary is counted from; names are the ones the status shows. */
export interface WorkFacts {
  readonly environments: readonly {
    readonly id: string;
    readonly name: string;
    readonly probe: 'ok' | 'failed' | 'never';
  }[];
  readonly flows: readonly {
    readonly id: string;
    readonly name: string;
    /** Pinned to an older docs version. */
    readonly stale: boolean;
    /** The generator left open items on it. */
    readonly needsInput: boolean;
  }[];
  readonly scenarios: readonly {
    readonly id: string;
    readonly name: string;
    readonly sourceFlowId: string | null;
    /** The self-check waits for data of a slot. */
    readonly slotMissing: boolean;
    /** Status of the last self-check; null before the first. */
    readonly selfCheck: string | null;
    /** The plugin recorded that the scenario no longer matches its reference. */
    readonly drifted: boolean;
    /** The last self-check ran on an older version of the scenario than the current one. */
    readonly selfCheckOld?: boolean;
  }[];
  readonly runs: number;
}

/** Items the list of attention keeps. */
export const ATTENTION_LIMIT = 5;

const WEIGHT: Record<ItemStatus, number> = {
  ready: 0,
  unchecked: 1,
  stale: 2,
  incomplete: 3,
  failing: 4,
};

const REASON_STATUS: Record<ItemReason, Exclude<ItemStatus, 'ready'>> = {
  probe_failed: 'failing',
  self_check_failed: 'failing',
  needs_input: 'incomplete',
  slot_missing: 'incomplete',
  old_docs: 'stale',
  flow_stale: 'stale',
  drifted: 'stale',
  never_probed: 'unchecked',
  self_check_none: 'unchecked',
  self_check_old: 'unchecked',
  superseded: 'stale',
  invalid: 'incomplete',
};

/** Self-check statuses that end well, and those that end badly; any other has not ended (or is not known). */
const PASSED: ReadonlySet<string> = new Set(['passed', 'passed_after_repair']);
const FAILED: ReadonlySet<string> = new Set([
  'failed',
  'goal_step_missing',
  'target_unreachable',
  'not_admitted',
]);

const KIND_ORDER: Record<AttentionItem['kind'], number> = { environment: 0, scenario: 1, flow: 2 };

/** The reasons in the order they are given: heaviest first, the order of this list within a weight. */
const REASON_ORDER: readonly ItemReason[] = [
  'probe_failed',
  'self_check_failed',
  'needs_input',
  'invalid',
  'slot_missing',
  'old_docs',
  'superseded',
  'flow_stale',
  'drifted',
  'never_probed',
  'self_check_none',
  'self_check_old',
];

export function sorted(reasons: ItemReason[]): ItemReason[] {
  return REASON_ORDER.filter((reason) => reasons.includes(reason));
}

/** The status of an item: its worst reason, `ready` with none. */
export function worst(reasons: readonly ItemReason[]): ItemStatus {
  return reasons.reduce<ItemStatus>(
    (found, reason) =>
      WEIGHT[REASON_STATUS[reason]] > WEIGHT[found] ? REASON_STATUS[reason] : found,
    'ready',
  );
}

/** What the reasons of a scenario are counted from. */
export type ScenarioFacts = Pick<
  WorkFacts['scenarios'][number],
  'sourceFlowId' | 'slotMissing' | 'selfCheck' | 'selfCheckOld' | 'drifted'
>;

/** The reasons of a flow, the heaviest first. */
export function flowReasons(flow: { stale: boolean; needsInput: boolean }): ItemReason[] {
  return sorted([
    ...(flow.needsInput ? (['needs_input'] as const) : []),
    ...(flow.stale ? (['old_docs'] as const) : []),
  ]);
}

/** The reasons of a scenario, the heaviest first; `staleFlows` are the ids of flows on older docs. */
export function scenarioReasons(
  scenario: ScenarioFacts,
  staleFlows: ReadonlySet<string>,
): ItemReason[] {
  const reasons: ItemReason[] = [];
  if (scenario.slotMissing) reasons.push('slot_missing');
  if (scenario.selfCheckOld === true) {
    // a check of an older version says nothing of this one: neither a pass nor a failure
    reasons.push('self_check_old');
  } else if (scenario.selfCheck !== null && FAILED.has(scenario.selfCheck))
    reasons.push('self_check_failed');
  else if (scenario.selfCheck === null || !PASSED.has(scenario.selfCheck)) {
    // a check that waits for data of a slot is told by `slot_missing`; one that waits for nothing has not ended
    if (!(scenario.slotMissing && scenario.selfCheck === 'waiting_for_data')) {
      reasons.push('self_check_none');
    }
  }
  if (scenario.sourceFlowId !== null && staleFlows.has(scenario.sourceFlowId)) {
    reasons.push('flow_stale');
  }
  if (scenario.drifted) reasons.push('drifted');
  return sorted(reasons);
}

export function workSummary(facts: WorkFacts): { work: WorkView; attention: AttentionItem[] } {
  const staleFlows = new Set(facts.flows.filter((flow) => flow.stale).map((flow) => flow.id));
  const items: AttentionItem[] = [];
  const counts = { environments: { failing: 0, unchecked: 0 }, flows: { stale: 0, incomplete: 0 } };
  const scenarioCounts = { ready: 0, unchecked: 0, stale: 0, incomplete: 0, failing: 0 };

  const add = (
    kind: AttentionItem['kind'],
    item: { id: string; name: string },
    reasons: ItemReason[],
  ): ItemStatus => {
    const status = worst(reasons);
    if (status !== 'ready') {
      items.push({ kind, id: item.id, name: item.name, status, reasons });
    }
    return status;
  };

  for (const environment of facts.environments) {
    const reasons: ItemReason[] =
      environment.probe === 'failed'
        ? ['probe_failed']
        : environment.probe === 'never'
          ? ['never_probed']
          : [];
    const status = add('environment', environment, reasons);
    if (status === 'failing') counts.environments.failing += 1;
    if (status === 'unchecked') counts.environments.unchecked += 1;
  }
  for (const flow of facts.flows) {
    const status = add('flow', flow, flowReasons(flow));
    if (status === 'stale') counts.flows.stale += 1;
    if (status === 'incomplete') counts.flows.incomplete += 1;
  }
  for (const scenario of facts.scenarios) {
    const status = add('scenario', scenario, scenarioReasons(scenario, staleFlows));
    scenarioCounts[status] += 1;
  }

  const attention = items
    .sort(
      (a, b) =>
        WEIGHT[b.status] - WEIGHT[a.status] ||
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.name.localeCompare(b.name) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, ATTENTION_LIMIT);

  return {
    work: {
      environments: { total: facts.environments.length, ...counts.environments },
      flows: { total: facts.flows.length, ...counts.flows },
      scenarios: { total: facts.scenarios.length, ...scenarioCounts },
      runsTotal: facts.runs,
    },
    attention,
  };
}
