// Shared views of `project_delete` and `flows_delete`: the choice between items of one name, the result, and the pieces
// their consent cards are written from (each item, the numbers of what goes with it or stays). Every name and id came
// from the backend or the model, so each passes through `inline`.

import type { Translator } from '../../context.js';
import { inline, VIEW_WIDTH, wrap } from '../primitives.js';

const NAME_LIMIT = 80;
const ID_LIMIT = 64;
const INDENT = '  ';

/** A number of things, or null when it could not be read with one cheap read (shown, never guessed). */
export type DeleteCount = { readonly n: number; readonly more: boolean } | null;

/** One item to delete. */
export interface DeleteItem {
  readonly id: string;
  readonly name: string;
  /** A flow: its current version and the time of its last change. */
  readonly version?: number | undefined;
  readonly at?: string | undefined;
}

/** What goes with a project. */
export interface ProjectCounts {
  readonly flows: DeleteCount;
  readonly scenarios: DeleteCount;
  readonly compositions: DeleteCount;
  readonly docs: DeleteCount;
  readonly environments: DeleteCount;
  readonly datasets: DeleteCount;
  readonly runs: DeleteCount;
}

/** What stays behind flows, pointing at them. */
export interface FlowCounts {
  readonly scenarios: DeleteCount;
  readonly compositions: DeleteCount;
}

export type DeleteKind = 'project' | 'flow';

/** Names that match more than one item: no card, the user picks by id. */
export interface DeleteChoiceData {
  readonly choice: true;
  readonly kind: DeleteKind;
  readonly ambiguous: readonly { readonly name: string; readonly matches: readonly DeleteItem[] }[];
}

export interface DeleteDoneData {
  readonly kind: DeleteKind;
  readonly count: number;
  readonly names: string;
  readonly deleted: readonly DeleteItem[];
  /** Ids the backend did not find. */
  readonly failed: readonly string[];
  readonly project?: { readonly id: string; readonly name: string };
  /** The repository was bound to a deleted project and is not any more. */
  readonly unbound?: boolean;
  /** The projects are deleted, but the repository could not be unbound from them. */
  readonly unbindFailed?: boolean;
}

export function countText(count: DeleteCount, t: Translator): string {
  if (count === null) return t('delete.count.unknown');
  return count.more ? t('delete.count.more', { n: count.n }) : String(count.n);
}

/**
 * A name from the backend on one line, its quotation marks turned into apostrophes: the texts put
 * names in quotes, and a name must not close them and pose as the facts that follow.
 */
export function plainName(name: string): string {
  return inline(name, NAME_LIMIT).replace(/["“”„«»]/gu, "'");
}

export function itemText(kind: DeleteKind, item: DeleteItem, t: Translator): string {
  const name = plainName(item.name);
  const id = inline(item.id, ID_LIMIT);
  if (kind === 'project' || item.version === undefined) {
    return t('delete.item.project', { name, id });
  }
  return t('delete.item.flow', {
    name,
    id,
    version: item.version,
    at: inline((item.at ?? '').slice(0, 16).replace('T', ' '), 20),
  });
}

function renderChoice(data: DeleteChoiceData, t: Translator): string {
  return [
    ...wrap(t.plural(`delete.choice.${data.kind}`, data.ambiguous.length), VIEW_WIDTH, 2),
    ...data.ambiguous.flatMap((entry) => [
      `${INDENT}${t(`delete.choice.name.${data.kind}`, {
        name: plainName(entry.name),
        count: entry.matches.length,
      })}`,
      ...entry.matches.map((item) => `${INDENT}${INDENT}${itemText(data.kind, item, t)}`),
    ]),
    `→ ${t(`delete.choice.next.${data.kind}`)}`,
  ].join('\n');
}

function renderDone(data: DeleteDoneData, t: Translator): string {
  const title =
    data.kind === 'project'
      ? t.plural('delete.done.project', data.count)
      : t.plural('delete.done.flow', data.count, {
          project: plainName(data.project?.name ?? ''),
        });
  return [
    ...wrap(`${title}; ${t('delete.done.irreversible')}:`, VIEW_WIDTH, 2),
    ...data.deleted.map((item) => `${INDENT}${itemText(data.kind, item, t)}`),
    ...(data.failed.length === 0
      ? []
      : wrap(
          t('delete.done.failed', {
            ids: data.failed.map((id) => inline(id, ID_LIMIT)).join(', '),
          }),
          VIEW_WIDTH,
          2,
        )),
    ...(data.unbound === true ? wrap(t('delete.done.unbound'), VIEW_WIDTH, 2) : []),
    ...(data.unbindFailed === true ? wrap(t('delete.done.unbindFailed'), VIEW_WIDTH, 2) : []),
    ...(data.kind === 'flow' && data.count > 0
      ? wrap(t('delete.done.flows.reset'), VIEW_WIDTH, 2)
      : []),
  ].join('\n');
}

export function renderDelete(data: DeleteChoiceData | DeleteDoneData, t: Translator): string {
  return 'choice' in data ? renderChoice(data, t) : renderDone(data, t);
}
