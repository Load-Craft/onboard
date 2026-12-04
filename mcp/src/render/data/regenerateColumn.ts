// The view of `data_regenerate_column` and of the lines of its consent card. The dataset name, the
// column name and the new values are texts a person, a model or the target wrote: they arrive masked
// and made one line. The cells of the dataset are never read beyond the first rows of the one column.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';
import { num } from '../primitives.js';

export type ColumnSource = 'faker' | 'enum' | 'uuid' | 'range' | 'llm';

/** The values the view shows, at most. */
export const SAMPLE_SHOWN = 5;

/** What the card froze: the dataset as it is and what the call would do to one of its columns. */
export interface RegenerateColumnFacts {
  readonly dataset_id: string;
  readonly name: string;
  readonly column: string;
  readonly source: ColumnSource;
  readonly preview: boolean;
  /** Rows of the dataset now: every one gets a new value. */
  readonly rows: number;
  /** The settings of the source as given, masked, one line; null when there are none. */
  readonly settings: string | null;
  /** The faker's hint: the given one, one guessed from the column name, or none found; null for another source. */
  readonly hint: ColumnHint | null;
}

export interface ColumnHint {
  /** The kind the faker is told; null when none was given and none could be guessed. */
  readonly kind: string | null;
  readonly guessed: boolean;
}

export interface RegenerateColumnData {
  readonly dataset_id: string;
  readonly name: string;
  readonly column: string;
  readonly source: ColumnSource;
  readonly preview: boolean;
  /** Rows of the dataset (a saved call: as the backend counts them after the call). */
  readonly rows: number;
  /** Up to 10 new values of the column, masked; empty when the column looks like a secret. */
  readonly sample: readonly string[];
  readonly sample_hidden: boolean;
  readonly hint: ColumnHint | null;
  readonly warnings: readonly string[];
}

/** What the faker is told: the given hint, the guessed one (said so), or that none was found and how to give one. */
function hintLines(hint: ColumnHint | null, t: Translator): string[] {
  if (hint === null) return [];
  if (hint.kind === null) return [t('data_regenerate_column.hint.none')];
  return [
    t(hint.guessed ? 'data_regenerate_column.hint.guessed' : 'data_regenerate_column.hint.given', {
      kind: hint.kind,
    }),
  ];
}

export function cardViewRegenerateColumn(facts: RegenerateColumnFacts, t: Translator): CardView {
  const llm = facts.source === 'llm';
  return {
    title: t('data_regenerate_column.card.title', { column: facts.column, name: facts.name }),
    lines: [
      t('data_regenerate_column.card.dataset', {
        name: facts.name,
        id: facts.dataset_id,
        rows: num(facts.rows, t.locale),
      }),
      t('data_regenerate_column.card.column', { column: facts.column }),
      llm
        ? t('data_regenerate_column.card.with.llm')
        : t('data_regenerate_column.card.with.generator', { source: facts.source }),
      ...(facts.settings === null
        ? []
        : [t('data_regenerate_column.card.settings', { settings: facts.settings })]),
      ...hintLines(facts.hint, t),
      t(`data_regenerate_column.card.preview.${facts.preview ? 'yes' : 'no'}`),
    ],
    cost: t(`data_regenerate_column.card.cost.${llm ? 'llm' : 'generator'}`),
    undo: t(`data_regenerate_column.card.undo${facts.preview ? '.preview' : ''}`),
  };
}

export function renderRegenerateColumn(data: RegenerateColumnData, t: Translator): string {
  const head = t(data.preview ? 'data_regenerate_column.preview' : 'data_regenerate_column.done', {
    column: data.column,
    name: data.name,
    source: data.source,
    rows: num(data.rows, t.locale),
  });
  return [
    head,
    ...(data.sample_hidden
      ? [t('data_regenerate_column.hidden')]
      : data.sample
          .slice(0, SAMPLE_SHOWN)
          .map((value) => t('data_regenerate_column.sample', { value }))),
    ...hintLines(data.hint, t),
    ...data.warnings.map((warning) => t('data_regenerate_column.warning', { warning })),
    ...(data.preview ? [] : [t('data_regenerate_column.undo')]),
  ].join('\n');
}
