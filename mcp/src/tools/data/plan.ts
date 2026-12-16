// The data plan as data: slot rows, the fixes before the test and the verdict "ready". Pure: the
// tool reads the backend, this file decides what the facts mean.

import {
  identityOf,
  isFreshIdentitySlot,
  isPlainDataSlot,
  isSecretColumn,
  SECRET_NAME,
  type ColumnSpec,
  type Dataset,
  type ProposedAction,
  type ScenarioSlots,
  type SlotSpec,
  type SlotStatus,
  type SlotVerdictState,
} from '../../api/data.js';
import type {
  PlanColumn,
  PlanFix,
  PlanSlot,
  DataPlanView,
  SlotFault,
  StalePinView,
} from '../../render/views/data.js';
import type { StalePin } from '../../api/compositionDrift.js';
import { blockedColumns } from './freshSlot.js';

/**
 * Statuses with which the test cannot start. `short_rows` is not one of them by itself: the number
 * of rows a run needs depends on its load, which `run_start` checks; it blocks only when the
 * backend says the run refuses it (`blocking`, see `blocks`). This is the plugin's own rule, not
 * the backend's `all_clear`, which leaves `column_mismatch` and `stale_pin` out.
 */
export const BLOCKING: ReadonlySet<SlotStatus> = new Set<SlotStatus>([
  'missing',
  'column_mismatch',
  'stale_pin',
  'empty_column',
  'parse_error',
]);

/** Faults whose fix is their name alone (`column_mismatch` names its columns, `mismatchFix`). */
const FAULTS: ReadonlySet<string> = new Set<SlotFault>([
  'stale_pin',
  'empty_column',
  'parse_error',
]);

const isFault = (status: SlotStatus): status is Exclude<SlotFault, 'column_mismatch'> =>
  FAULTS.has(status);

/** The slot stops the test: a blocking status, or too few rows the backend says the run refuses. */
export const blocks = (slot: Pick<PlanSlot, 'state' | 'blocking'>): boolean =>
  BLOCKING.has(slot.state) || (slot.state === 'short_rows' && slot.blocking === true);

/** States of a registration slot a dataset it does not read can explain. */
const FRESH_FILE_STATES: ReadonlySet<SlotStatus> = new Set<SlotStatus>([
  'missing',
  'column_mismatch',
  'empty_column',
]);

const capitalized = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** `Visa, Mastercard` for a card column, `1–5` for a numeric range, nothing otherwise. */
export function qualifierOf(spec: ColumnSpec | undefined): string | null {
  if (spec === undefined) return null;
  if (spec.cardNetworks.length > 0) return spec.cardNetworks.map(capitalized).join(', ');
  if (spec.min !== null && spec.max !== null) return `${String(spec.min)}–${String(spec.max)}`;
  return null;
}

export interface PlanFacts {
  readonly target: DataPlanView['target'];
  readonly environment: string | null;
  readonly verdicts: readonly SlotVerdictState[];
  /**
   * The pre-flight's own `ready`. False: the run would refuse its data, and the plan is not ready
   * whatever its slots read.
   */
  readonly backendReady: boolean;
  /** Slot specs of the target's scenarios, each with the scenarios that read it. */
  readonly specs: readonly (SlotSpec & { readonly usedBy: readonly string[] })[];
  readonly scenarioIds: readonly string[];
  /** The scenarios the target runs, in its order, each with its own slots. */
  readonly members: readonly Pick<ScenarioSlots, 'id' | 'slots'>[];
  readonly datasets: readonly Dataset[];
  readonly proposed: readonly ProposedAction[];
  /** The first sentence of the data hub's reply (why it proposes nothing); null when not asked. */
  readonly hubReply: string | null;
  /** Slots whose generation the backend refused (kept since that call), with its reason. */
  readonly refused?: ReadonlyMap<string, string>;
  /** The id of the environment the plan is for (the one named, else the default one); null: none known. */
  readonly environmentId?: string | null;
  /** Enabled members of a composition whose pin drifted from their scenario; absent or empty: none. */
  readonly stale?: readonly StalePin[];
}

/**
 * Why `data_create_dataset` cannot make the rows of a slot of plain data from its columns.
 * `environment_columns`: no environment of the plan is known, and without one the slot's generation
 * makes every column the scenario declares, also a secret one the run's environment supplies, and
 * the backend never invents a secret.
 */
export type NoGeneration = 'no_source' | 'secret_columns' | 'environment_columns';

/** What fills a missing slot of plain data. */
export type DataSlotRemedy =
  /**
   * `data_create_dataset` makes the rows from the columns of this member's slot. `environmentId`:
   * the environment the generation is told, so it leaves out the columns that environment supplies;
   * present only when the slot has such columns.
   */
  | {
      readonly kind: 'slot_generates';
      readonly scenarioId: string;
      readonly environmentId?: string;
    }
  /** A call the data hub's suggestion lists fills the slot (a dataset from rules, a pin). */
  | { readonly kind: 'suggested' }
  /** Only a file with the columns; no tool can make the slot's rows. */
  | {
      readonly kind: 'file_only';
      readonly reason: NoGeneration | 'refused';
      readonly columns: string[];
      /** For `environment_columns`: the secret columns the environment supplies. */
      readonly supplied?: string[];
      /** What the backend said when it refused to generate the rows. */
      readonly detail?: string;
      /** The data hub's own reason, when it was asked and said one. */
      readonly hub?: string;
    }
  /**
   * A slot of new identities LoadCraft cannot make the rows of. It reads only rows LoadCraft
   * generated, so a file is no way on (see freshSlot.ts).
   */
  | {
      readonly kind: 'generated_only';
      /** The columns the generation cannot make; empty when nothing names one. */
      readonly columns: string[];
      /** What the backend said when it refused to generate the rows. */
      readonly detail?: string;
    };

export interface RemedyFacts {
  readonly verdicts: readonly SlotVerdictState[];
  readonly members: readonly Pick<ScenarioSlots, 'id' | 'slots'>[];
  /** The hub's proposals; empty when the hub was not asked (`suggested` is then never chosen). */
  readonly proposed: readonly ProposedAction[];
  readonly hubReply: string | null;
  readonly refused?: ReadonlyMap<string, string>;
  /** The environment the plan is for (`PlanFacts.environmentId`); absent or null: none known. */
  readonly environmentId?: string | null;
}

/** Kinds of the hub's actions a call of the suggestion carries out for a slot. */
const APPLIED_KINDS: ReadonlySet<string> = new Set(['create_dataset', 'bind']);

/**
 * The one answer to "what fills this missing slot of plain data", used by every text that names a
 * way on (the plan's fix and its calls, the refusal of `data_create_dataset` and of
 * `data_create_accounts`): the generation from the slot's columns is named only when it can work.
 */
export function dataSlotRemedy(slot: string, facts: RemedyFacts): DataSlotRemedy {
  const verdict = facts.verdicts.find((item) => item.slot === slot);
  const required = verdict?.columns ?? [];
  const declared = [
    ...new Set(
      facts.members.flatMap((member) =>
        member.slots.filter((spec) => spec.slot === slot).flatMap((spec) => spec.columns),
      ),
    ),
  ];
  const fileOnly = (reason: NoGeneration | 'refused', detail?: string): DataSlotRemedy => ({
    kind: 'file_only',
    reason,
    columns: required.length > 0 ? [...required] : declared,
    ...(reason === 'environment_columns'
      ? { supplied: suppliedSecrets(verdict?.supplied?.map((entry) => entry.column) ?? []) }
      : {}),
    ...(detail === undefined ? {} : { detail }),
    ...(facts.hubReply === null ? {} : { hub: facts.hubReply }),
  });
  const refused = facts.refused?.get(slot);
  const fresh =
    identityOf(
      facts.members.flatMap((member) => member.slots.filter((spec) => spec.slot === slot)),
    ) === 'fresh';
  if (fresh && refused !== undefined) {
    return {
      kind: 'generated_only',
      columns: blockedColumns(refused, required.length > 0 ? required : declared),
      detail: refused,
    };
  }
  if (refused !== undefined) return fileOnly('refused', refused);
  const source = generationSourceOf(slot, required, facts.members, facts.environmentId ?? null);
  if ('scenarioId' in source) return { kind: 'slot_generates', ...source };
  if (fresh) return { kind: 'generated_only', columns: [] };
  if (facts.proposed.some((action) => action.slot === slot && APPLIED_KINDS.has(action.kind))) {
    return { kind: 'suggested' };
  }
  return fileOnly(source.none);
}

/** The columns of a list that hold secret material, by name. */
const suppliedSecrets = (columns: readonly string[]): string[] =>
  columns.filter((column) => isSecretColumn(column));

/**
 * The scenario whose slot the rows of a slot of plain data or of new identities are made from, or
 * why there is none. The backend generates from one scenario's slot, with that slot's columns: the
 * first member, in the order the target runs them, that declares the slot as such and has every
 * column the target requires (for a composition, the columns of all its members), so the dataset
 * passes the run's column check. A slot of plain data with a secret column is left to a file: the
 * backend never invents one. The columns the run's environment supplies are not data columns
 * (`withSuppliedColumns` left them out). Told that environment (`environmentId`), the backend's
 * generation leaves them out too (backend #2719), so the source carries the id; without one it
 * still makes them, and one that is secret leaves a slot of plain data to a file (or a rule set)
 * without it. A slot of new identities invents the e-mail and the password of the
 * account its flow creates; what it may not invent (a token, a key) the backend refuses itself,
 * and that refusal is kept like any other.
 */
export function generationSourceOf(
  slot: string,
  required: readonly string[],
  members: readonly Pick<ScenarioSlots, 'id' | 'slots'>[],
  environmentId: string | null = null,
):
  | { readonly scenarioId: string; readonly environmentId?: string }
  | { readonly none: NoGeneration } {
  const declared = members.flatMap((member) =>
    member.slots
      .filter((spec) => spec.slot === slot && (isPlainDataSlot(spec) || isFreshIdentitySlot(spec)))
      .map((spec) => ({
        id: member.id,
        columns: spec.columns,
        supplied: spec.supplied ?? [],
        fresh: isFreshIdentitySlot(spec),
      })),
  );
  const covering = declared.find((candidate) =>
    required.every((column) => candidate.columns.includes(column)),
  );
  if (covering === undefined) return { none: 'no_source' };
  if (!covering.fresh && covering.columns.some((column) => SECRET_NAME.test(column))) {
    return { none: 'secret_columns' };
  }
  if (covering.supplied.length > 0 && environmentId !== null) {
    return { scenarioId: covering.id, environmentId };
  }
  if (!covering.fresh && suppliedSecrets(covering.supplied).length > 0) {
    return { none: 'environment_columns' };
  }
  return { scenarioId: covering.id };
}

const sameColumns = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((name) => b.includes(name));

/** The dataset a slot reads: the one pinned to it, or the one the generation made for its columns. */
function datasetOf(
  verdict: SlotVerdictState,
  spec: SlotSpec | undefined,
  facts: PlanFacts,
): Dataset | undefined {
  if (verdict.datasetId !== null) {
    return facts.datasets.find((dataset) => dataset.id === verdict.datasetId);
  }
  if (verdict.status !== 'auto' || spec === undefined) return undefined;
  return facts.datasets.find(
    (dataset) =>
      dataset.autoLinkedScenarioId !== null &&
      facts.scenarioIds.includes(dataset.autoLinkedScenarioId) &&
      (sameColumns(dataset.columns, spec.columns) ||
        sameColumns(dataset.columns, [...spec.columns, ...(spec.supplied ?? [])])),
  );
}

/** What the target's members say the slot holds (see `identityOf`). */
const slotIdentity = (slot: string, facts: Pick<PlanFacts, 'members'>) =>
  identityOf(facts.members.flatMap((member) => member.slots.filter((spec) => spec.slot === slot)));

/**
 * The state of a slot and the columns its dataset lacks. The backend's verdict decides, and a
 * `column_mismatch` names the columns it found missing. A slot it reads as pinned is compared here
 * too, column by column, with the dataset pinned to it: the plan shows the columns the scenarios read
 * now (a composition's check judges the version a member is pinned to, which may read fewer), and a
 * dataset without one of them is never shown as pinned and filled. The check only ever adds a block.
 */
function stateOf(
  verdict: SlotVerdictState,
  spec: SlotSpec | undefined,
  dataset: Dataset | undefined,
): { state: SlotStatus; missing: readonly string[] } {
  if (verdict.status !== 'bound' || verdict.datasetId === null || dataset === undefined) {
    return { state: verdict.status, missing: verdict.missing ?? [] };
  }
  const lacking = (spec?.columns ?? []).filter((column) => !dataset.columns.includes(column));
  return lacking.length === 0
    ? { state: 'bound', missing: [] }
    : { state: 'column_mismatch', missing: lacking };
}

function planSlot(verdict: SlotVerdictState, facts: PlanFacts): PlanSlot {
  const spec = facts.specs.find((candidate) => candidate.slot === verdict.slot);
  const dataset = datasetOf(verdict, spec, facts);
  const { state, missing } = stateOf(verdict, spec, dataset);
  const columns: PlanColumn[] = (spec?.columns ?? []).map((name) => ({
    name,
    qualifier: qualifierOf(spec?.specs.find((item) => item.name === name)),
  }));
  const described = new Set(columns.filter((c) => c.qualifier !== null).map((c) => c.name));
  const sources = (dataset?.generators ?? [])
    .filter((entry) => !described.has(entry.column))
    .map((entry) => entry.generator);
  return {
    slot: verdict.slot,
    label: spec?.label ?? verdict.label ?? verdict.slot,
    state,
    columns,
    sources: [...new Set(sources)],
    exclusive: spec?.strategy === 'queue' || dataset?.exclusive === true,
    usedBy: [...(spec?.usedBy ?? [])],
    ...(verdict.supplied === undefined ? {} : { supplied: [...verdict.supplied] }),
    ...(slotIdentity(verdict.slot, facts) === 'fresh' ? { fresh: true as const } : {}),
    ...(missing.length === 0 ? {} : { missing: [...missing] }),
    ...(state === 'short_rows' && verdict.blocking === true ? { blocking: true as const } : {}),
  };
}

/** Name of the dataset a proposal would fill the slot from; undefined when nothing names it. */
function proposedDataset(slot: string, facts: PlanFacts): string | undefined {
  for (const action of facts.proposed) {
    if (action.slot === slot && action.name !== null) return action.name;
    if (action.kind === 'provision_accounts' && action.dataset !== null) {
      const dataset = facts.datasets.find((item) => item.id === action.dataset);
      if (dataset !== undefined) return dataset.name;
    }
  }
  return undefined;
}

function fixOf(slot: PlanSlot, facts: PlanFacts): PlanFix | undefined {
  if (!blocks(slot)) return undefined;
  const base = { slot: slot.slot, label: slot.label };
  if (slot.state === 'short_rows') return { kind: 'short_rows', ...base };
  const spec = facts.specs.find((candidate) => candidate.slot === slot.slot);
  const identity = slotIdentity(slot.slot, facts);
  // "Wrong columns" or an empty column of a registration slot whose columns match: the dataset is
  // not one the slot reads, which a fault's words would hide.
  if (identity === 'fresh' && FRESH_FILE_STATES.has(slot.state)) {
    const file = fileOfFreshSlot(slot.slot, facts);
    if (file !== undefined) return freshFileFix(slot, file, facts);
  }
  if (slot.state === 'column_mismatch') return mismatchFix(slot, facts);
  if (isFault(slot.state)) return { kind: slot.state, ...base };
  if (identity === 'mixed') return { kind: 'slot_mixed', ...base };
  if (spec?.identityKind === 'existing' && facts.environment !== null) {
    const dataset = proposedDataset(slot.slot, facts);
    return {
      kind: 'accounts_must_exist',
      ...base,
      ...(dataset === undefined ? {} : { dataset }),
      environment: facts.environment,
    };
  }
  // A slot the backend judged to be plain data or new identities: `data_create_dataset` makes its
  // rows when a scenario of the target can be their source (or the hub's suggestion fills it);
  // otherwise it comes from a file. The accounts of the other slots come from `data_create_accounts`
  // or a file.
  if (spec !== undefined && (isPlainDataSlot(spec) || identity === 'fresh')) {
    return dataFix(slot, facts);
  }
  return { kind: 'dataset_missing', ...base };
}

/**
 * The dataset without a recipe bound to a blocking slot of new identities. The backend never reads a
 * file for such a slot (a file counts as accounts that already exist); the list does not tell a file
 * from rows a generation saved without a recipe, so the fix says it as a condition.
 */
function fileOfFreshSlot(slot: string, facts: PlanFacts): Dataset | undefined {
  const verdict = facts.verdicts.find((item) => item.slot === slot);
  if (verdict?.datasetId == null) return undefined;
  const dataset = facts.datasets.find((item) => item.id === verdict.datasetId);
  return dataset !== undefined && !dataset.hasRecipe ? dataset : undefined;
}

/** A slot of new identities bound to a file: the file is not read; the rows LoadCraft makes are. */
function freshFileFix(slot: PlanSlot, file: Dataset, facts: PlanFacts): PlanFix {
  const remedy = dataSlotRemedy(slot.slot, facts);
  return {
    kind: 'fresh_file',
    slot: slot.slot,
    label: slot.label,
    dataset: file.name,
    generate: remedy.kind === 'slot_generates',
    columns: remedy.kind === 'generated_only' ? remedy.columns : [],
  };
}

/**
 * A dataset without columns the slot reads: the fix names them, and the ways on are a dataset that
 * has them, pinned instead (`data_set_bindings`), or, where `data_create_dataset` can make the slot's
 * rows from its columns, new rows.
 */
function mismatchFix(slot: PlanSlot, facts: PlanFacts): PlanFix {
  const generate =
    slot.fresh !== true && dataSlotRemedy(slot.slot, facts).kind === 'slot_generates';
  return {
    kind: 'column_mismatch',
    slot: slot.slot,
    label: slot.label,
    missing: [...(slot.missing ?? [])],
    generate,
  };
}

function dataFix(slot: PlanSlot, facts: PlanFacts): PlanFix {
  const base = { slot: slot.slot, label: slot.label };
  const remedy = dataSlotRemedy(slot.slot, facts);
  if (remedy.kind === 'slot_generates') {
    const fresh = slotIdentity(slot.slot, facts) === 'fresh';
    return { kind: 'data_generate', ...base, ...(fresh ? { fresh: true as const } : {}) };
  }
  if (remedy.kind === 'suggested') return { kind: 'data_missing', ...base };
  if (remedy.kind === 'generated_only') {
    return {
      kind: 'fresh_generated_only',
      ...base,
      columns: remedy.columns,
      ...(remedy.detail === undefined ? {} : { detail: remedy.detail }),
    };
  }
  return {
    kind: 'data_from_file',
    ...base,
    reason: remedy.reason,
    columns: remedy.columns,
    ...(remedy.supplied === undefined ? {} : { supplied: remedy.supplied }),
    ...(remedy.detail === undefined ? {} : { detail: remedy.detail }),
    ...(remedy.hub === undefined ? {} : { hub: remedy.hub }),
  };
}

export function composePlan(facts: PlanFacts): DataPlanView {
  const slots = facts.verdicts.map((verdict) => planSlot(verdict, facts));
  const slotFixes = slots.flatMap((slot) => fixOf(slot, facts) ?? []);
  const stale = (facts.stale ?? []).map(stalePinView);
  // The backend's own `ready` is the last word: a run it would refuse is not ready, also when no
  // slot above says why (then the fix says so).
  const fixes: PlanFix[] =
    !facts.backendReady && slotFixes.length === 0 && stale.length === 0
      ? [{ kind: 'backend_not_ready' }]
      : slotFixes;
  return {
    target: facts.target,
    environment: facts.environment,
    slots,
    fixes,
    // A stale pin blocks the test whatever its slots say: the verdicts of a composition are those of
    // its pinned members, which its run sends, while the scenarios have moved on.
    ready: facts.backendReady && stale.length === 0 && slots.every((slot) => !blocks(slot)),
    ...(stale.length === 0 ? {} : { stale }),
    proposed: [...facts.proposed],
    steps: [],
  };
}

function stalePinView(pin: StalePin): StalePinView {
  return {
    scenario: pin.scenarioName,
    pinned: pin.pinned,
    current: pin.current,
    fields: [...pin.fields],
  };
}
