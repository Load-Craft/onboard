// `data_create_dataset` with `scenario` and `slot` alone: the rows of a slot of plain data or of new
// identities (a slot the backend judged `fresh`: a sign-up creates the accounts, each value is used
// once), made the way the LoadCraft frontend makes them, from the columns of one scenario's slot
// (`…/slots/{slot}/generate-feeder`, without the model's enrichment). That writes a dataset of the
// project under the name the call gives, or else under one the backend picks (the result reads the
// name saved from the answer, never a guess), and sends nothing to the target system. A dataset of
// that name with other columns is refused before anything is sent, or by the backend's 409: the
// error names the dataset, its columns and the slot's, the way on is another name, and the slot is
// not refused. A slot no scenario of the target can be the source of, a slot with a secret column
// and a slot whose generation the backend refused before are sent to a file; a new refusal is kept, so the plan names a file for that slot from then
// on instead of offering the generation again. A slot with columns the run's environment supplies is
// generated for the environment of the plan (`environment_id`), so those columns are left out; the
// backend's refusal of that environment, or of a slot it supplies wholly, is the environment's
// matter, not the slot's, and is not kept.

import {
  generateSlotData,
  identityOf,
  isPlainDataSlot,
  type Dataset,
  type SavedSlotDataset,
} from '../../api/data.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { inline } from '../../render/primitives.js';
import { content } from '../moduleCall.js';
import type { RunTarget } from '../../resolve/handles.js';
import { freshWayOn } from '../../render/freshWayOn.js';
import { blockedColumns } from './freshSlot.js';
import { dataSlotRemedy } from './plan.js';
import { keepRefusal, readSlots, refusalsOf, type SlotsRead } from './readPlan.js';

/** Statuses of the backend's answer with which the generation is a refusal for this slot. */
const REFUSALS: ReadonlySet<number> = new Set([400, 404, 409, 422]);

/** The code of the backend's refusal of columns it never makes up (a login, a secret, an id). */
const NEVER_FABRICATED = 'never_fabricated_columns';
/**
 * Codes of the backend's 409 when the environment a call names cannot be a run's target
 * (`RunTargetUnavailable`, the same as the pre-flight's); another 409 of the route is its own
 * refusal (a dataset of the name with other columns), never a refusal of the slot.
 */
const RUN_TARGET_UNAVAILABLE: ReadonlySet<string> = new Set([
  'environment_not_found',
  'environment_foreign_to_project',
  'no_default_environment',
  'multiple_default_environments',
  'environment_base_url_blank',
]);
const COLUMNS_SHOWN = 20;
/** The most of the backend's refusal the error quotes. */
const DETAIL_LIMIT = 300;
const COLUMN_LIMIT = 80;

/**
 * The columns a `never_fabricated_columns` refusal names, read from its list (`details.columns`),
 * never from its sentence; each is the backend's text, so masked and on one line. Null when the
 * refusal is another one or its list is not a list of names.
 */
function neverFabricatedColumns(ctx: ToolContext, error: LoadcraftApiError): string[] | null {
  if (error.code !== NEVER_FABRICATED) return null;
  const details = error.details;
  const columns =
    typeof details === 'object' && details !== null && 'columns' in details
      ? details.columns
      : undefined;
  if (!Array.isArray(columns) || columns.length === 0) return null;
  const names = (columns as unknown[]).filter((column) => typeof column === 'string');
  if (names.length !== columns.length) return null;
  const shown = names.slice(0, COLUMNS_SHOWN).map((column) => content(ctx, column, COLUMN_LIMIT));
  return names.length > COLUMNS_SHOWN
    ? [...shown, `+${String(names.length - COLUMNS_SHOWN)}`]
    : shown;
}

export interface SlotDataPlan {
  readonly slots: SlotsRead;
  /** The scenario whose slot the rows are made from. */
  readonly scenarioId: string;
  /** Rows to make: the call's count, else what the slot needs. */
  readonly rows: number | null;
  /** The name the call gives the dataset; null: the backend picks it, and its answer names it. */
  readonly name: string | null;
  /** The columns the rows get: the slot's, less those the environment supplies. */
  readonly columns: readonly string[];
  /** A dataset of the name the call gives exists with the same columns: it gets the rows again. */
  readonly existing: boolean;
  /** The slot holds new identities (the backend's verdict): each value is used once. */
  readonly fresh: boolean;
  /**
   * The environment the generation is told, so it leaves out the columns that environment
   * supplies; absent when the slot has none.
   */
  readonly environment?: { readonly id: string; readonly name: string };
}

/** Checks that the slot's rows can be made from its columns, and from which scenario. Sends nothing. */
export async function planSlotData(
  ctx: ToolContext,
  args: { projectId: string; target: RunTarget; slot: string; rows?: number; name?: string },
): Promise<SlotDataPlan> {
  const slots = await readSlots(ctx, { projectId: args.projectId, target: args.target });
  const verdict = slots.verdicts.find((item) => item.slot === args.slot);
  if (verdict === undefined) {
    throw new ToolError('slot_unknown', {
      params: {
        slot: args.slot,
        available: [...new Set(slots.verdicts.map((item) => item.slot))].join(', '),
      },
    });
  }
  const declared = slots.scenarios.flatMap((scenario) =>
    scenario.slots.filter((spec) => spec.slot === args.slot),
  );
  const identity = identityOf(declared);
  if (identity === 'mixed')
    throw new ToolError('slot_mixed_identities', { params: { slot: args.slot } });
  const fresh = identity === 'fresh';
  const plain = fresh || declared.some(isPlainDataSlot);
  const remedy = dataSlotRemedy(args.slot, {
    verdicts: slots.verdicts,
    members: slots.scenarios,
    proposed: [],
    hubReply: null,
    refused: refusalsOf(ctx, args.projectId, args.target.id),
    environmentId: slots.environmentId,
  });
  if (remedy.kind === 'generated_only') {
    throw freshRefusal(ctx, args.slot, remedy.columns, remedy.detail);
  }
  if (!plain || remedy.kind !== 'slot_generates') {
    const detail = inline(remedy.kind === 'file_only' ? (remedy.detail ?? '') : '', 200);
    const reason = !plain
      ? ctx.t('error.slot_data_unavailable.reason.accounts')
      : ctx.t(
          `data.fix.data_from_file.${remedy.kind === 'file_only' ? remedy.reason : 'no_source'}`,
          {
            detail,
            supplied: (remedy.kind === 'file_only' ? (remedy.supplied ?? []) : [])
              .map((column) => inline(column))
              .join(', '),
          },
        );
    const columns = remedy.kind === 'file_only' ? remedy.columns : verdict.columns;
    throw new ToolError('slot_data_unavailable', {
      params: {
        slot: args.slot,
        reason,
        columns: columns.map((column) => inline(column)).join(', '),
      },
    });
  }
  const environment =
    remedy.environmentId === undefined
      ? undefined
      : { id: remedy.environmentId, name: slots.environmentName ?? remedy.environmentId };
  // Every column of the slot comes from the environment: the backend has nothing to generate.
  const source = slots.scenarios
    .find((scenario) => scenario.id === remedy.scenarioId)
    ?.slots.find((spec) => spec.slot === args.slot);
  if (environment !== undefined && source !== undefined && source.columns.length === 0) {
    throw suppliesAll(ctx, args.slot, environment.name);
  }
  const columns = source?.columns ?? verdict.columns;
  const name = args.name ?? null;
  const named = name === null ? [] : slots.datasets.filter((dataset) => dataset.name === name);
  // The backend refuses a dataset of the name with other columns (409): refused here, unsent.
  if (named.some((dataset) => holdsOtherColumns(dataset, columns))) {
    throw datasetNameConflict(ctx, { slot: args.slot, name, datasets: slots.datasets, columns });
  }
  return {
    slots,
    scenarioId: remedy.scenarioId,
    rows: args.rows ?? verdict.need,
    name,
    columns,
    existing: named.length > 0,
    fresh,
    ...(environment === undefined ? {} : { environment }),
  };
}

/**
 * Whether a dataset is committed to another column set than `columns`: the backend compares the
 * sets, and a dataset whose columns it cannot read is no conflict.
 */
export function holdsOtherColumns(
  dataset: Pick<Dataset, 'columns'>,
  columns: readonly string[],
): boolean {
  if (dataset.columns.length === 0) return false;
  const held = new Set(dataset.columns);
  const asked = new Set(columns);
  return held.size !== asked.size || [...asked].some((column) => !held.has(column));
}

const DATASETS_SHOWN = 5;

/**
 * The refusal of a name whose dataset holds other columns. With a name given: that dataset, its
 * columns and the slot's. Without one, the backend found no free name among those it documents for
 * the slot (`<slot> data`, then with the scenario's name, then with its id as well): the datasets
 * holding them. The datasets come from the read of the project; when the read shows none, the
 * backend's own text (`detail`) names it. The way on is another name; the slot was not refused.
 */
export function datasetNameConflict(
  ctx: Pick<ToolContext, 'secrets'>,
  args: {
    readonly slot: string;
    readonly name: string | null;
    readonly datasets: readonly Pick<Dataset, 'name' | 'columns'>[];
    readonly columns: readonly string[];
    readonly detail?: string;
  },
): ToolError {
  const listed = (names: readonly string[]): string =>
    names.map((column) => content(ctx, column, COLUMN_LIMIT)).join(', ');
  const base = `${args.slot} data`;
  const holders = args.datasets.filter(
    (dataset) =>
      (args.name === null
        ? dataset.name === base || dataset.name.startsWith(`${base} (`)
        : dataset.name === args.name) && holdsOtherColumns(dataset, args.columns),
  );
  const detail = inline(args.detail ?? '', DETAIL_LIMIT);
  if (args.name !== null) {
    const holder = holders[0];
    return new ToolError('slot_dataset_name_conflict', {
      params: {
        slot: args.slot,
        name: content(ctx, args.name, COLUMN_LIMIT),
        existing: holder === undefined ? detail : listed(holder.columns),
        columns: listed(args.columns),
      },
    });
  }
  const shown = holders
    .slice(0, DATASETS_SHOWN)
    .map((dataset) => `"${content(ctx, dataset.name, COLUMN_LIMIT)}" (${listed(dataset.columns)})`);
  const more =
    holders.length > DATASETS_SHOWN ? [`+${String(holders.length - DATASETS_SHOWN)}`] : [];
  return new ToolError('slot_dataset_names_taken', {
    params: {
      slot: args.slot,
      datasets: shown.length === 0 ? detail : [...shown, ...more].join('; '),
      columns: listed(args.columns),
    },
  });
}

/** The environment supplies every column of the slot: there is nothing to generate. */
function suppliesAll(ctx: ToolContext, slot: string, environment: string): ToolError {
  return new ToolError('slot_data_environment_supplies_all', {
    params: { slot, environment: content(ctx, environment, COLUMN_LIMIT) },
  });
}

/**
 * The refusal of the rows of a slot of new identities: LoadCraft cannot make them, and a file is
 * never read for such a slot, so the way on names no file (see freshSlot.ts).
 */
function freshRefusal(
  ctx: ToolContext,
  slot: string,
  columns: readonly string[],
  detail: string | undefined,
): ToolError {
  return new ToolError('fresh_slot_refused', {
    params: {
      slot,
      detail:
        detail === undefined
          ? ctx.t('error.fresh_slot_refused.no_source')
          : inline(detail, DETAIL_LIMIT),
      way: freshWayOn(ctx.t, columns),
    },
  });
}

/**
 * Makes the rows; a refusal of the backend is kept for the plan and answered with a file, or, for a
 * slot of new identities, with the way on that slot has.
 */
export async function makeSlotData(
  ctx: ToolContext,
  args: { projectId: string; target: RunTarget; slot: string },
  plan: SlotDataPlan,
): Promise<SavedSlotDataset> {
  try {
    const saved = await generateSlotData(ctx, args.projectId, plan.scenarioId, args.slot, {
      rows: plan.rows,
      ...(plan.name === null ? {} : { name: plan.name }),
      ...(plan.environment === undefined ? {} : { environmentId: plan.environment.id }),
    });
    await keepRefusal(ctx, args.projectId, args.target.id, args.slot, null);
    return saved;
  } catch (error) {
    if (!(error instanceof LoadcraftApiError) || !REFUSALS.has(error.status)) throw error;
    const environment = plan.environment;
    if (environment !== undefined) {
      // The environment's matter, not the slot's: nothing is kept, the plan offers the rows again.
      if (error.status === 409 && RUN_TARGET_UNAVAILABLE.has(error.code)) {
        throw new ToolError('slot_data_environment_unavailable', {
          params: {
            slot: args.slot,
            environment: content(ctx, environment.name, COLUMN_LIMIT),
            detail: inline(error.message, DETAIL_LIMIT),
          },
        });
      }
      // The slot declares columns and no model is asked: a 400 is the environment supplying all.
      if (error.status === 400) throw suppliesAll(ctx, args.slot, environment.name);
    }
    // A dataset of the name holds other columns: the name's matter, not the slot's, so nothing is
    // kept and the way on is another name.
    if (error.status === 409) {
      throw datasetNameConflict(ctx, {
        slot: args.slot,
        name: plan.name,
        datasets: plan.slots.datasets,
        columns: plan.columns,
        detail: error.message,
      });
    }
    await keepRefusal(ctx, args.projectId, args.target.id, args.slot, error.message);
    const columns = plan.slots.verdicts.find((item) => item.slot === args.slot)?.columns ?? [];
    const refused = neverFabricatedColumns(ctx, error);
    if (plan.fresh) {
      // The list of a `never_fabricated_columns` refusal names the columns; its sentence may name
      // others, so it is not quoted then.
      throw freshRefusal(
        ctx,
        args.slot,
        refused ?? blockedColumns(error.message, columns),
        refused === null
          ? error.message
          : ctx.t('error.fresh_slot_refused.never', { columns: refused.join(', ') }),
      );
    }
    if (refused !== null) {
      throw new ToolError(NEVER_FABRICATED, {
        params: {
          slot: args.slot,
          columns: refused.join(', '),
          all: columns.map((column) => inline(column)).join(', '),
        },
      });
    }
    throw new ToolError('slot_data_refused', {
      params: { slot: args.slot, detail: error.message, columns: columns.join(', ') },
    });
  }
}
