// The view of `flows_delete` and of the lines of its consent card: every flow (name, id, version and the time of its
// last change) and what stays behind them, pointing at them. The names are texts of the backend: they arrive masked
// and made one line (the tool does it). The result and the choice between flows of one name are the shared views of
// the deletions (`render/views/deletion.ts`).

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
  type FlowCounts,
} from '../views/deletion.js';

/** What the card froze. `kind`, `names` and `count` are also the slots of the log entry. */
export interface FlowsDeleteFacts {
  readonly kind: 'flow';
  /** The names of the flows, joined, as the log and the title show them. */
  readonly names: string;
  readonly count: number;
  readonly project: { readonly id: string; readonly name: string };
  readonly items: readonly DeleteItem[];
  /** What stays behind the flows, pointing at them. */
  readonly stays: FlowCounts;
  /** Whether a test runs on them could not be checked. */
  readonly testsUnknown?: boolean;
}

export function cardViewFlowsDelete(facts: FlowsDeleteFacts, t: Translator): CardView {
  return {
    title: t.plural('flows_delete.card.title', facts.count, {
      names: facts.items.map((item) => plainName(item.name)).join(', '),
    }),
    lines: [
      t('flows_delete.card.project', { project: plainName(facts.project.name) }),
      ...facts.items.map((item) => itemText('flow', item, t)),
      t('delete.goes.flow'),
      t('delete.stays.flow', {
        scenarios: countText(facts.stays.scenarios, t),
        compositions: countText(facts.stays.compositions, t),
      }),
      ...(facts.testsUnknown === true ? [t('delete.tests.unknown')] : []),
    ],
    undo: t('flows_delete.card.undo'),
  };
}

/** The data of a call that did not make a card: the flows deleted, or the choice between flows of one name. */
export type FlowsDeleteData = DeleteDoneData | DeleteChoiceData;

export function renderFlowsDelete(data: FlowsDeleteData, t: Translator): string {
  return renderDelete(data, t);
}
