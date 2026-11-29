// The view of `flows_retry_walk` and of the lines of its consent card. The names of the paths, the
// address of the target (origin only), the warning of the backend's preview, the notes of a drive and
// the name of the new flow are texts a third party wrote: they arrive masked and made one line.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';

export type RetryPart = 'path' | 'flow';

/** What the card froze: the walk, the path and what the re-drive would replay. */
export interface RetryWalkFacts {
  readonly walk_id: string;
  /** `r-xxxxxxxx`: how the user and the other walk tools name the walk. */
  readonly handle: string;
  readonly status: string;
  /** Origin of the address the browser opened; null when the walk has none. */
  readonly origin: string | null;
  readonly part: RetryPart;
  readonly path_index: number;
  readonly path: {
    readonly name: string;
    readonly status: string;
    readonly steps: number;
    readonly attempts: number;
  };
  /** Notes of the walk at this path: the backend reads them when it drives again. */
  readonly notes: number;
  /** The backend's preview of a re-drive; null for part flow. */
  readonly preview: {
    readonly from_step: number;
    readonly replayed: number;
    readonly skipped: number;
    readonly last_step: number;
    readonly warning: string | null;
  } | null;
}

export type RetryWalkStatus = 'saved' | 'partial' | 'failed' | 'stopped' | 'cancelled';

export interface RetryWalkData {
  readonly walk_id: string;
  readonly path_index: number;
  readonly part: RetryPart;
  /** The attempt of a re-drive; null for part flow. */
  readonly attempt: number | null;
  readonly from_step: number | null;
  readonly status: RetryWalkStatus;
  /** The new flow, when the call saved one. */
  readonly flow: { readonly id: string; readonly name: string; readonly version: number } | null;
  readonly note: string | null;
}

export function cardViewRetryWalk(facts: RetryWalkFacts, t: Translator): CardView {
  const { path, preview } = facts;
  return {
    title: t('flows_retry_walk.card.title', { path_index: String(facts.path_index) }),
    lines: [
      t(`flows_retry_walk.card.what.${facts.part}`),
      t(
        facts.origin === null
          ? 'flows_retry_walk.card.walk.noTarget'
          : 'flows_retry_walk.card.walk',
        { handle: facts.handle, status: facts.status, origin: facts.origin ?? '' },
      ),
      t('flows_retry_walk.card.path', {
        index: String(facts.path_index),
        name: path.name,
        status: path.status,
        steps: String(path.steps),
        attempts: String(path.attempts),
      }),
      t('flows_retry_walk.card.notes', { count: String(facts.notes) }),
      ...(preview === null
        ? []
        : [
            t('flows_retry_walk.card.from', {
              from: String(preview.from_step),
              replayed: String(preview.replayed),
              skipped: String(preview.skipped),
              last: String(preview.last_step),
            }),
            ...(preview.warning === null
              ? []
              : [t('flows_retry_walk.card.warning', { warning: preview.warning })]),
          ]),
    ],
    cost: t('flows_retry_walk.card.cost'),
    undo: t('flows_retry_walk.card.undo'),
  };
}

export function renderRetryWalk(data: RetryWalkData, t: Translator): string {
  const path = String(data.path_index);
  const lines: string[] = [];
  switch (data.status) {
    case 'saved':
    case 'partial':
      lines.push(
        data.flow === null
          ? t('flows_retry_walk.saved.noFlow', { path })
          : t('flows_retry_walk.saved', {
              path,
              name: data.flow.name,
              version: String(data.flow.version),
            }),
      );
      if (data.status === 'partial') lines.push(t('flows_retry_walk.partial'));
      break;
    case 'failed':
      lines.push(t('flows_retry_walk.failed', { path, reason: data.note ?? '' }));
      break;
    case 'stopped':
      lines.push(t('flows_retry_walk.stopped', { path }));
      break;
    case 'cancelled':
      lines.push(t('flows_retry_walk.cancelled', { path }));
      break;
  }
  if (data.note !== null && data.status !== 'failed') {
    lines.push(t('flows_retry_walk.note', { note: data.note }));
  }
  if (data.flow !== null) lines.push(t('flows_retry_walk.undo', { id: data.flow.id }));
  return lines.join('\n');
}
