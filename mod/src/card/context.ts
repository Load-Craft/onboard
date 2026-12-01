/**
 * The one place that turns the state of a deck (what is expanded, what runs, where the card stands in
 * the queue) and the place into the context of the view, so the band, the pane list, the gallery and
 * the conversation draw the same card the same way. Pure.
 */

import { choiceOf } from './choice.js';
import { isExpanded, marksOf, pageOf, visible, waitingBehind, type Deck } from './deck.js';
import {
  ROLE_PRIORITY,
  tierOf,
  type CardRole,
  type CardSpec,
  type RenderBase,
  type RenderContext,
} from './types.js';

/** Roles of a waiting card that are worth an icon in the counter of the queue: a failure must not wait unseen. */
const URGENT: ReadonlySet<CardRole> = new Set(['failure']);

/** The role of the most urgent card that waits behind `card`, when it is a failure. */
function urgentBehind(cards: readonly CardSpec[], card: CardSpec): CardRole | undefined {
  const others = cards.filter((item) => item.key !== card.key);
  const first = others.reduce<CardSpec | undefined>(
    (best, item) =>
      best === undefined ||
      (item.priority ?? ROLE_PRIORITY[item.role]) < (best.priority ?? ROLE_PRIORITY[best.role])
        ? item
        : best,
    undefined,
  );
  return first !== undefined && URGENT.has(first.role) ? first.role : undefined;
}

/**
 * The context of the view for `card` in `deck` at `base`. A card in the conversation is a record: it
 * is never compact and its details are open. A list of cards in the pane draws each compact until
 * the person opens it; so does VS Code and a bar under 50 columns.
 */
export function contextOf(deck: Deck, card: CardSpec, base: RenderBase): RenderContext {
  const cards = visible(deck, base.now);
  const expanded = isExpanded(deck, card.key);
  const urgent = urgentBehind(cards, card);
  const waiting = waitingBehind(deck, card, base.now);
  const tier = tierOf(base.width);
  const narrow = base.surface === 'vscode' || tier === 'compact';
  const collapsible = base.place !== 'chat' && (base.place === 'pane' || narrow);
  // The marks and the page of every list of the card that has a name.
  const lists = card.body.flatMap((block) =>
    block.kind === 'choice' && block.id !== undefined ? [block.id] : [],
  );
  const marks = Object.fromEntries(lists.map((id) => [id, marksOf(deck, card, id)]));
  const pages = Object.fromEntries(
    lists
      .filter((id) => choiceOf(card, id) !== undefined)
      .map((id) => [id, pageOf(deck, card.key, id)]),
  );
  return {
    locale: base.locale,
    width: base.width,
    surface: base.surface,
    place: base.place,
    now: base.now,
    tier,
    compact: collapsible && !expanded,
    expanded,
    collapsible,
    busy: deck.busy.filter((item) => item.card === card.key).map((item) => item.button),
    position: {
      index: Math.max(
        0,
        cards.findIndex((item) => item.key === card.key),
      ),
      total: cards.length,
      ...(urgent === undefined ? {} : { urgent }),
    },
    ...(waiting === 0 ? {} : { waiting }),
    ...(lists.length === 0 ? {} : { marks, pages }),
    ...(base.scope === undefined ? {} : { scope: base.scope }),
    autoFocus: base.autoFocus ?? true,
    ...(base.chosen === undefined ? {} : { chosen: base.chosen }),
  };
}
