// The view of `project_delete` and of the lines of its consent card: every project (name and id) with what goes with
// it, the repository binding when the bound project is among them, and the runs that could not be checked. The names
// are texts of the backend: they arrive masked and made one line (the tool does it). The result and the choice between
// projects of one name are the shared views of the deletions (`render/views/deletion.ts`).

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';
import {
  countText,
  itemText,
  plainName,
  renderDelete,
  type DeleteChoiceData,
  type DeleteDoneData,
  type DeleteItem,
  type ProjectCounts,
} from '../views/deletion.js';

/** What the card froze. `kind`, `names` and `count` are also the slots of the log entry. */
export interface ProjectDeleteFacts {
  readonly kind: 'project';
  /** The names of the projects, joined, as the log and the title show them. */
  readonly names: string;
  readonly count: number;
  /** Each project with the numbers of what goes with it. */
  readonly items: readonly (DeleteItem & { readonly counts: ProjectCounts })[];
  /** The name of the project this repository is bound to, when it is among them. */
  readonly bound?: string;
  /** Whether a test runs on them could not be checked. */
  readonly testsUnknown?: boolean;
}

export function cardViewProjectDelete(facts: ProjectDeleteFacts, t: Translator): CardView {
  return {
    title: t.plural('project_delete.card.title', facts.count, {
      names: facts.items.map((item) => plainName(item.name)).join(', '),
    }),
    lines: [
      ...facts.items.flatMap((item) => [
        itemText('project', item, t),
        `  ${t('delete.goes.project', {
          flows: countText(item.counts.flows, t),
          scenarios: countText(item.counts.scenarios, t),
          compositions: countText(item.counts.compositions, t),
          docs: countText(item.counts.docs, t),
          environments: countText(item.counts.environments, t),
          datasets: countText(item.counts.datasets, t),
          runs: countText(item.counts.runs, t),
        })}`,
      ]),
      ...(facts.bound === undefined ? [] : [t('delete.bound', { name: plainName(facts.bound) })]),
      ...(facts.testsUnknown === true ? [t('delete.tests.unknown')] : []),
    ],
    undo: t('project_delete.card.undo'),
  };
}

/** The data of a call that did not make a card: the projects deleted, or the choice between projects of one name. */
export type ProjectDeleteData = DeleteDoneData | DeleteChoiceData;

export function renderProjectDelete(data: ProjectDeleteData, t: Translator): string {
  return renderDelete(data, t);
}
