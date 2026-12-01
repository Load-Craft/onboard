/**
 * The elements a tree of the card component is drawn with (card/elements.ts), and the block of the
 * panel that lists every card. Pure: no `$`, no clock, no exception. The card above the prompt itself
 * is the component's (card/view.ts); `register.ts` hands a press of its buttons to the deck.
 */

import { cardTexts } from '../card/texts.js';
import type { CardSpec } from '../card/types.js';
import type { Locale } from '../i18n.js';
import { text, type Elements, type TreeNode, type TreeText } from './tree.js';

const GAP = 2;

/** The elements of a card's tree: `Text`, `Box` and `Button`. */
export interface CardElements extends Elements {
  Button(props: Record<string, unknown>): unknown;
}

/** What a listed card says in one line: its title and the first thing of its body (a count, a result). */
function summaryOf(card: CardSpec): string {
  if (card.meta?.count !== undefined) return card.meta.count;
  for (const block of card.body) {
    if (block.kind === 'status' && block.badge !== '') return block.badge;
    if (block.kind === 'line') return block.text;
    if (block.kind === 'details') return block.summary;
    // A list to choose from: how many rows it offers (nothing is marked in a list of the panel).
    if (block.kind === 'choice' && block.counter !== undefined) {
      return block.counter
        .replace('{marked}', '0')
        .replace('{total}', String(block.items.length))
        .replace('{limit}', String(block.max ?? block.items.length));
    }
  }
  return '';
}

/** Cards the panel lists at most. */
const MAX_LISTED = 8;

/** A press in the notices block: close the card with this key (for good, like `0` on the card). */
export interface CardCloseAction {
  readonly kind: 'card.close';
  readonly key: string;
}

/** The close button of a listed card; it is a button of the panel (`PaneButton`) with this action. */
export interface NoticeButton {
  readonly type: 'Button';
  readonly key: string;
  readonly label: string;
  readonly action: CardCloseAction;
  readonly plain: true;
  readonly dimColor: true;
}

export interface NoticeRow {
  readonly type: 'Box';
  readonly props: { readonly flexDirection: 'row'; readonly columnGap: number };
  readonly children: readonly (TreeText | NoticeButton)[];
}

/**
 * The block of the panel with every card, one line each and a button that closes it: the place to
 * read a card, and to close it, when the band is collapsed or the surface has none. Empty when there
 * is no card.
 */
export function noticesBlock(cards: readonly CardSpec[], locale: Locale): (TreeNode | NoticeRow)[] {
  if (cards.length === 0) return [];
  const t = cardTexts(locale);
  return [
    text(t('card.panel.title'), { bold: true }),
    ...cards.slice(0, MAX_LISTED).map((card, index): NoticeRow => ({
      type: 'Box',
      props: { flexDirection: 'row', columnGap: GAP },
      children: [
        text(`• ${[card.title ?? '', summaryOf(card)].filter((part) => part !== '').join(' — ')}`, {
          wrap: 'truncate-end',
        }),
        {
          type: 'Button',
          key: `notice-close-${index}`,
          label: t('card.action.close'),
          action: { kind: 'card.close', key: card.key },
          plain: true,
          dimColor: true,
        },
      ],
    })),
    text(' '),
  ];
}
