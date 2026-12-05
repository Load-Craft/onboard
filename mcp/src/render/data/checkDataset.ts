// The view of `data_check_dataset` and of the lines of its consent card. Names, the address (origin only) and
// the words of the backend's answer are texts a third party wrote: they arrive masked and made one line. The
// view says that the check signs in as row 1 of the dataset and never shows a cell, a password or a row.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';

/** What the card froze: the dataset, the environment, where the dataset is used. */
export interface CheckDatasetFacts {
  /** The dataset's name, again at the top for the `{name}` of the log entry. */
  readonly name: string;
  /** The environment's name, for the `{env}` of the log entry. */
  readonly env: string;
  readonly dataset: {
    readonly id: string;
    /** The columns by name and whether they hold a secret; never a value. */
    readonly columns: readonly { readonly name: string; readonly secret: boolean }[];
  };
  readonly environment: {
    readonly id: string;
    readonly protected: boolean;
    readonly origin: string | null;
  };
  readonly scenario: { readonly id: string; readonly name: string };
  /** The slot as it is shown, masked. */
  readonly slot: string;
  /** The slot as the request names it; never shown. */
  readonly slot_key: string;
}

export interface CheckResult {
  readonly kind: string;
  readonly ok: boolean;
  readonly status_code: number | null;
  readonly latency_ms: number | null;
  readonly detail: string;
  readonly sampled: string | null;
}

export interface CheckDatasetData {
  readonly dataset_id: string;
  readonly name: string;
  readonly env: { readonly id: string; readonly name: string; readonly protected: boolean };
  readonly scenario_id: string;
  readonly slot: string;
  readonly results: readonly CheckResult[];
  readonly ok: boolean;
}

export function cardViewCheckDataset(facts: CheckDatasetFacts, t: Translator): CardView {
  const { environment } = facts;
  return {
    title: t('data_check_dataset.card.title', { name: facts.name, env: facts.env }),
    lines: [
      ...(environment.protected
        ? [t('data_check_dataset.card.protected', { env: facts.env })]
        : []),
      t('data_check_dataset.card.dataset', {
        name: facts.name,
        columns: facts.dataset.columns.map((column) => column.name).join(', '),
      }),
      t(
        environment.origin === null
          ? 'data_check_dataset.card.env.noOrigin'
          : 'data_check_dataset.card.env',
        { env: facts.env, origin: environment.origin ?? '' },
      ),
      t('data_check_dataset.card.signs', { slot: facts.slot, scenario: facts.scenario.name }),
      t('data_check_dataset.card.requests'),
    ],
    cost: t('data_check_dataset.card.cost'),
    undo: t('data_check_dataset.card.undo'),
  };
}

function words(result: CheckResult, t: Translator): string {
  const numbers = [
    ...(result.status_code === null ? [] : [String(result.status_code)]),
    ...(result.latency_ms === null ? [] : [`${String(result.latency_ms)} ms`]),
  ].join(', ');
  const what = result.kind === 'auth' ? t('data_check_dataset.kind.auth') : result.kind;
  const base = t(result.ok ? 'data_check_dataset.ok' : 'data_check_dataset.failed', {
    what,
    numbers: numbers === '' ? '' : ` (${numbers})`,
  });
  return result.ok && result.kind === 'auth' ? base : `${base}: ${result.detail}`;
}

export function renderCheckDataset(data: CheckDatasetData, t: Translator): string {
  const head = t('data_check_dataset.done', {
    name: data.name,
    env: data.env.name,
    results: data.results.map((result) => words(result, t)).join('; '),
  });
  const used = data.results.flatMap((result) =>
    result.sampled === null ? [] : [t('data_check_dataset.used', { sampled: result.sampled })],
  );
  return [head, ...used].join('\n');
}
