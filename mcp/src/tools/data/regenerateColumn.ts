// `data_regenerate_column` (module data): Regenerate one column of a dataset with a generator or
// AI; preview=true saves nothing.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. Consent: level 2, costly, and a level 1 for the call the tool's predicate names (preview=true
// with a generator: no model, nothing saved): that call runs at once, every other call (a preview with
// llm, which calls the model, and every saving call) is a card and only the person's yes sends the
// request (docs/consent-card.md). The backend keeps the content that was as an earlier revision.
// Operation: POST .../feeders/{id}/regenerate-column {column_name, source, config, preview_only}; the
// run id of the body is never sent. A preview answers the first rows of the new column, a saving call
// the dataset. Before the card (and before a lowered call) the dataset is read: its name, its row
// count and whether the column exists (`data_unknown_column`, nothing sent).
// Log: args "Regenerate column {column} of {name}", result "column {column}: {rows} rows".
// Undo (`update.log.undo_args`, saving call only): `data_restore_dataset` with the dataset.
// Arguments (the catalog's): dataset_id (default: the only dataset of the workspace), column, source
// (default faker), config (the keys of the source, below), preview (default false).

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { OPERATIONS } from '../../http/generated/operations.js';
import type { OpOutput } from '../../http/operation.js';
import {
  cardViewRegenerateColumn,
  renderRegenerateColumn,
  type ColumnSource,
  type RegenerateColumnData,
  type RegenerateColumnFacts,
} from '../../render/data/regenerateColumn.js';
import { MIN_SECRET_LENGTH } from '../../security/mask.js';
import { isSecretField } from '../../security/secretFields.js';
import {
  callBackend,
  LIMITS,
  optionalRead,
  projectIdOf,
  refuseRule,
  thirdParty,
  type BodyOf,
  type CallContext,
} from '../kit/transitional.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { datasetIdOf } from './datasetId.js';
import { getFeederPreview } from './getDataset.js';
import { DATA_REGENERATE_COLUMN } from './meta.generated.js';
import { guessRecipeGenerators } from './getGenerators.js';
import { getFeeder } from './updateDataset.js';

/** POST /projects/{project_id}/gatling/feeders/{feeder_id}/regenerate-column (REST API v1) */
export function regenerateSingleFeederColumn(
  ctx: CallContext,
  path: { readonly project_id: string; readonly feeder_id: string },
  body: BodyOf<'regenerate_single_feeder_column_api_v1_projects__project_id__gatling_feeders__feeder_id__regenerate_column_post'>,
): Promise<
  OpOutput<'regenerate_single_feeder_column_api_v1_projects__project_id__gatling_feeders__feeder_id__regenerate_column_post'>
> {
  return callBackend(
    ctx,
    'regenerate_single_feeder_column_api_v1_projects__project_id__gatling_feeders__feeder_id__regenerate_column_post',
    { path, body },
  );
}

const NAME_LIMIT = 120;
const VALUE_LIMIT = 120;
const WARNING_LIMIT = 200;
const SAMPLE_SIZE = 10;
const WARNINGS_SHOWN = 5;
const COLUMNS_SHOWN = 30;
const HINT_MAX = 200;
const VALUES_MAX = 100;
const VALUE_MAX = 200;
const PROMPT_MAX = 2000;
const DECIMALS_MAX = 6;

/** The settings each source takes (the backend reads these and ignores any other key). */
const SETTINGS: Readonly<Record<ColumnSource, readonly string[]>> = {
  faker: ['hint'],
  enum: ['values'],
  uuid: [],
  range: ['min', 'max', 'decimals'],
  llm: ['prompt'],
};

type Settings = Readonly<Record<string, unknown>>;

interface Checked {
  /** The settings as the model gave them (the card shows them), or undefined when it gave none. */
  readonly shown: Settings | undefined;
  /** The `config` of the request, in the backend's own keys, or undefined when there is none. */
  readonly sent: Settings | undefined;
}

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= max;

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The settings of the source, checked before anything is read or sent: only the keys the source
 * takes, each of the right kind (`enum` needs its values). A key the source does not take is refused,
 * not ignored: the backend would ignore it and the model would believe it worked.
 */
function checkSettings(
  ctx: CallContext,
  source: ColumnSource,
  given: Settings | undefined,
): Checked {
  const allowed = SETTINGS[source];
  const settings = given ?? {};
  for (const key of Object.keys(settings)) {
    if (allowed.includes(key)) continue;
    const params = { key: thirdParty(ctx, key, LIMITS.word), source };
    if (allowed.length === 0) refuseRule('regenerate_column_config_none', params);
    refuseRule('regenerate_column_config_key', { ...params, allowed: allowed.join(', ') });
  }
  const number = (key: string): number | undefined => {
    const value = settings[key];
    if (value === undefined) return undefined;
    if (!isNumber(value)) refuseRule('regenerate_column_number', { key });
    return value;
  };
  let sent: Settings | undefined;
  if (source === 'faker' && settings['hint'] !== undefined) {
    if (!isText(settings['hint'], HINT_MAX)) refuseRule('regenerate_column_hint');
    sent = { generation_hint: settings['hint'] };
  } else if (source === 'enum') {
    const values = settings['values'];
    if (values === undefined) refuseRule('regenerate_column_enum_needs_values');
    if (
      !Array.isArray(values) ||
      values.length < 1 ||
      values.length > VALUES_MAX ||
      !values.every((value) => isText(value, VALUE_MAX))
    ) {
      refuseRule('regenerate_column_values');
    }
    sent = { values };
  } else if (source === 'range') {
    const min = number('min');
    const max = number('max');
    const decimals = number('decimals');
    if (
      decimals !== undefined &&
      (!Number.isInteger(decimals) || decimals < 0 || decimals > DECIMALS_MAX)
    ) {
      refuseRule('regenerate_column_decimals');
    }
    if (min !== undefined && max !== undefined && min > max)
      refuseRule('regenerate_column_range_order');
    const kept = {
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
      ...(decimals === undefined ? {} : { decimals }),
    };
    sent = Object.keys(kept).length === 0 ? undefined : kept;
  } else if (source === 'llm' && settings['prompt'] !== undefined) {
    if (!isText(settings['prompt'], PROMPT_MAX)) refuseRule('regenerate_column_prompt');
    sent = { prompt: settings['prompt'] };
  }
  return { shown: Object.keys(settings).length === 0 ? undefined : settings, sent };
}

/**
 * The calls the catalog lowers to level 1: a preview with a generator saves nothing and calls no
 * model. A function of the arguments alone: neither the backend nor the dataset can lower a call.
 */
const isLowered = (args: { readonly preview: boolean; readonly source: ColumnSource }): boolean =>
  args.preview && args.source !== 'llm';

type Feeder = OpOutput<'get_feeder_api_v1_projects__project_id__gatling_feeders__feeder_id__get'>;

/** The column names the backend's guess takes (its own pattern); any other name is not asked. */
const GUESSABLE = /^[a-zA-Z_][a-zA-Z0-9_]*$/u;

/** What the faker is told about the kind of the column: the model's own hint, one guessed from the column name, or none. */
interface Hint {
  readonly kind: string | null;
  readonly guessed: boolean;
}

interface Prepared {
  readonly path: { readonly project_id: string; readonly feeder_id: string };
  readonly feeder: Feeder;
  readonly checked: Checked;
  /** The `config` of the request: the given settings, or the guessed hint. */
  readonly config: Settings | undefined;
  /** Only for the source faker; null for the others. */
  readonly hint: Hint | null;
}

/** The POSTs `card` may send: the guess of the generators only reads (it creates nothing, no model is called). */
const CARD_READS: readonly string[] = [
  OPERATIONS
    .guess_recipe_generators_api_v1_projects__project_id__gatling_feeders_generators_guess_post
    .path,
];

/**
 * The kind of a column the data hub would guess from its name (the read of `data_get_generators`), best effort: a
 * failure of the read leaves the column without a hint, never fails the call.
 */
async function guessedKind(
  ctx: ToolContext,
  projectId: string,
  column: string,
): Promise<string | null> {
  try {
    const answer = await guessRecipeGenerators(
      ctx,
      { project_id: projectId },
      { columns: [{ name: column }] },
    );
    const kind = answer.columns[0]?.rule?.generation_hint;
    return typeof kind === 'string' && kind.trim() !== '' ? kind : null;
  } catch (error) {
    if (error instanceof LoadcraftApiError) return null;
    throw error;
  }
}

/** A column that holds a secret (by its name or by what the backend says it is) is never regenerated here. */
function refuseSecret(ctx: ToolContext, column: string): never {
  throw new ToolError('data_column_is_secret', {
    params: { column: thirdParty(ctx, column, NAME_LIMIT) },
  });
}

/** Everything a call checks locally, then the dataset: the column must be one of its own. */
async function prepare(
  ctx: ToolContext,
  args: {
    readonly dataset_id?: string | undefined;
    readonly column: string;
    readonly source: ColumnSource;
    readonly config?: Settings | undefined;
  },
): Promise<Prepared> {
  const checked = checkSettings(ctx, args.source, args.config);
  // by its name, before anything is read or sent
  if (isSecretField(args.column)) refuseSecret(ctx, args.column);
  const path = {
    project_id: projectIdOf(ctx, undefined),
    feeder_id: datasetIdOf(ctx, args.dataset_id),
  };
  const feeder = await getFeeder(ctx, path);
  if (!feeder.columns.includes(args.column)) {
    throw new ToolError('data_unknown_column', {
      params: {
        name: thirdParty(ctx, feeder.name, NAME_LIMIT),
        column: thirdParty(ctx, args.column, NAME_LIMIT),
        columns: feeder.columns
          .slice(0, COLUMNS_SHOWN)
          .map((column) => thirdParty(ctx, column, NAME_LIMIT))
          .join(', '),
      },
    });
  }
  if (feeder.column_semantics?.[args.column] === 'credential') refuseSecret(ctx, args.column);
  let hint: Hint | null = null;
  let config = checked.sent;
  if (args.source === 'faker') {
    if (checked.sent !== undefined) {
      hint = { kind: String(checked.sent['generation_hint']), guessed: false };
    } else if (GUESSABLE.test(args.column)) {
      const kind = await guessedKind(ctx, path.project_id, args.column);
      hint = { kind, guessed: kind !== null };
      if (kind !== null) config = { generation_hint: kind };
    } else {
      hint = { kind: null, guessed: false };
    }
  }
  return { path, feeder, checked, config, hint };
}

const cellText = (value: unknown): string =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : '';

type Row = Readonly<Record<string, unknown>>;

/**
 * The new values of the column, masked, or none when the column looks like a secret. The cells of
 * every secret column the rows carry are registered first, so a quote of one in a plain cell is masked.
 */
function sampleOf(
  ctx: CallContext,
  feeder: Feeder,
  column: string,
  rows: readonly Row[],
): { readonly sample: readonly string[]; readonly hidden: boolean } {
  const secret = (name: string): boolean =>
    isSecretField(name) || feeder.column_semantics?.[name] === 'credential';
  const names = new Set(rows.flatMap((row) => Object.keys(row)));
  for (const name of names) {
    if (!secret(name)) continue;
    for (const row of rows) {
      const cell = cellText(row[name]).trim();
      if (cell.length >= MIN_SECRET_LENGTH) ctx.secrets.add(cell);
    }
  }
  if (secret(column)) return { sample: [], hidden: true };
  return {
    sample: rows
      .slice(0, SAMPLE_SIZE)
      .map((row) => thirdParty(ctx, cellText(row[column]), VALUE_LIMIT)),
    hidden: false,
  };
}

export const dataRegenerateColumn = moduleTool(DATA_REGENERATE_COLUMN, {
  title: 'Regenerate one column of a dataset with a generator or AI',
  input: {
    dataset_id: uuidArgument()
      .optional()
      .describe('The dataset; default: the only one in this workspace.'),
    column: z.string().min(1).max(200).describe('The column to regenerate.'),
    source: z
      .enum(['faker', 'enum', 'uuid', 'range', 'llm'])
      .default('faker')
      .describe('How to fill it: faker, enum, uuid, range, or llm (AI: one paid model call).'),
    config: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'Settings of the source (faker: hint; enum: values; range: min and max; llm: prompt).',
      ),
    preview: z.boolean().default(false).describe('true: show the new values and save nothing.'),
  },
  lowered: isLowered,
  readsByPost: CARD_READS,
  async card(ctx, args) {
    const { feeder, checked, hint } = await prepare(ctx, args);
    const facts: RegenerateColumnFacts = {
      dataset_id: feeder.id,
      name: thirdParty(ctx, feeder.name, NAME_LIMIT),
      column: thirdParty(ctx, args.column, NAME_LIMIT),
      source: args.source,
      preview: args.preview,
      rows: feeder.record_count,
      settings:
        checked.shown === undefined
          ? null
          : thirdParty(ctx, JSON.stringify(checked.shown), LIMITS.sentence),
      hint:
        hint === null
          ? null
          : {
              kind: hint.kind === null ? null : thirdParty(ctx, hint.kind, NAME_LIMIT),
              guessed: hint.guessed,
            },
    };
    return { facts };
  },
  cardView: cardViewRegenerateColumn,
  async run(ctx, args, facts) {
    // `null` facts: the lowered call, which went on without a card. Whatever the arguments say, it
    // sends a preview, and a call that is not lowered never gets here without a card.
    const lowered = facts === null;
    if (lowered && !isLowered(args)) {
      throw new TypeError('data_regenerate_column: only a lowered call goes on without a card');
    }
    const { path, feeder, config: given, hint } = await prepare(ctx, args);
    // after the yes the hint is the one the card showed, not a second guess that could come out otherwise
    const config =
      facts?.hint?.guessed === true && facts.hint.kind !== null
        ? { generation_hint: facts.hint.kind }
        : given;
    const preview = lowered || args.preview;
    const answer = await regenerateSingleFeederColumn(ctx, path, {
      column_name: args.column,
      source: args.source,
      preview_only: preview,
      ...(config === undefined ? {} : { config: { ...config } }),
    });
    const previewRows: readonly Row[] | null =
      'preview_rows' in answer ? answer.preview_rows : null;
    // A preview answers the new rows; a saving call answers the dataset, and its first rows are read
    // again (best effort: a failure leaves the values out, never the result).
    const rows: readonly Row[] =
      previewRows ??
      (await optionalRead(() => getFeederPreview(ctx, path, { rows: SAMPLE_SIZE, offset: 0 })).then(
        (part) => (part.state === 'read' ? part.value.rows : []),
      ));
    const { sample, hidden } = sampleOf(ctx, feeder, args.column, rows);
    const name = thirdParty(ctx, 'preview_rows' in answer ? feeder.name : answer.name, NAME_LIMIT);
    const column = thirdParty(ctx, args.column, NAME_LIMIT);
    const data: RegenerateColumnData = {
      dataset_id: feeder.id,
      name,
      column,
      source: args.source,
      preview,
      rows: 'preview_rows' in answer ? feeder.record_count : answer.record_count,
      sample,
      sample_hidden: hidden,
      hint:
        hint === null
          ? null
          : {
              kind: hint.kind === null ? null : thirdParty(ctx, hint.kind, NAME_LIMIT),
              guessed: hint.guessed,
            },
      warnings:
        'preview_rows' in answer
          ? answer.warnings
              .slice(0, WARNINGS_SHOWN)
              .map((warning) => thirdParty(ctx, warning, WARNING_LIMIT))
          : [],
    };
    return {
      status: 'done',
      data,
      ...(preview ? { inert: true as const } : {}),
      update: {
        log: {
          values: { name, column, rows: data.rows },
          ...(preview ? {} : { undo_args: { dataset_id: feeder.id } }),
        },
      },
    };
  },
  render: renderRegenerateColumn,
});
