/**
 * The life cycle of the cards of the component, as plain data and pure functions (no `$`, no clock:
 * the time comes in). A deck is what the mod would keep in `$.state`:
 *
 * - a card is a matter: the same key UPDATES the card in place instead of adding one;
 * - the queue is ordered by pinned first, then priority (lower first), then arrival; it holds at
 *   most `MAX_CARDS`, and a newcomer that is not more urgent than the last card is dropped;
 * - an expired card is not visible (a pinned one never expires), a snoozed one is hidden until its
 *   time, a closed key never comes back;
 * - `at` is the key of the card in front, so that a newcomer does not take the card away from under
 *   the person's eyes; ‹ 1/3 › walks the visible cards.
 */

import { finite, isDict, list, str } from '../view/tree.js';
import { choiceOf, liveMarks } from './choice.js';
import { LIMIT, reviveCard, sieve, type Sieve } from './safe.js';
import { ROLE_PRIORITY, type CardSpec } from './types.js';

export type Busy = { readonly card: string; readonly button: string };
export type Snoozed = { readonly card: string; readonly until: number };

export type Deck = {
  /** In the order they are drawn: pinned first, then by priority. */
  readonly cards: readonly CardSpec[];
  /** The key of the card in front; absent, or a card that is gone: the first visible one. */
  readonly at?: string;
  /** Keys of the cards the person opened ("more"). */
  readonly expanded: readonly string[];
  /** Buttons whose action runs now. */
  readonly busy: readonly Busy[];
  readonly snoozed: readonly Snoozed[];
  /** Keys the person closed, the newest last: the same matter never comes back. */
  readonly closed: readonly string[];
  /** What the buttons did, the newest last: the journal. */
  readonly log: readonly string[];
  /** The marks of the lists of the cards: key of the card, name of the list, the keys of the rows in the order they were marked. */
  readonly marks?: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  /** The page of the lists of the cards, from 0. */
  readonly pages?: Readonly<Record<string, Readonly<Record<string, number>>>>;
};

export const EMPTY_DECK: Deck = {
  cards: [],
  expanded: [],
  busy: [],
  snoozed: [],
  closed: [],
  log: [],
};

/** Cards a deck holds at most. */
export const MAX_CARDS = 8;
/** Lines of the journal kept. */
export const MAX_LOG = 5;
/** Closed keys remembered. */
export const MAX_CLOSED = 100;

const MINUTE = 60_000;

const priorityOf = (card: CardSpec): number => card.priority ?? ROLE_PRIORITY[card.role];
/** Lower is more urgent; a pinned card is before every priority. */
const rank = (card: CardSpec): number =>
  card.pinned === true ? Number.NEGATIVE_INFINITY : priorityOf(card);

function sorted(cards: readonly CardSpec[]): CardSpec[] {
  // `sort` is stable: cards of one rank keep the order they came in.
  return [...cards].sort((a, b) => rank(a) - rank(b));
}

/**
 * The card joins the deck; with a key that is there it updates the card in place (what the person
 * did to it, opened or in front, stays). A closed key is ignored. With the deck full, a card that is
 * more urgent than the last takes its place; one that is not is dropped. `front`: a card that is new
 * (not there before) comes in front, whatever the person looked at (a test that starts).
 */
export function upsert(deck: Deck, card: CardSpec, options: { readonly front?: true } = {}): Deck {
  if (deck.closed.includes(card.key)) return deck;
  if (deck.cards.some((item) => item.key === card.key)) {
    return {
      ...deck,
      cards: sorted(deck.cards.map((item) => (item.key === card.key ? card : item))),
    };
  }
  let next: Deck;
  if (deck.cards.length < MAX_CARDS) next = { ...deck, cards: sorted([...deck.cards, card]) };
  else {
    const last = deck.cards.at(-1);
    if (last === undefined || rank(card) >= rank(last)) return deck;
    next = { ...deck, cards: sorted([...deck.cards.slice(0, -1), card]) };
  }
  return options.front === true ? { ...next, at: card.key } : next;
}

/** What a deck keeps per card (`marks`, `pages`) without the card of `key`; nothing when none is left. */
function without<N extends 'marks' | 'pages'>(
  kept: Deck[N],
  name: N,
  key: string,
): Partial<Pick<Deck, N>> {
  if (kept === undefined) return {};
  const rest = Object.fromEntries(Object.entries(kept).filter(([card]) => card !== key));
  return Object.keys(rest).length === 0 ? {} : ({ [name]: rest } as Partial<Pick<Deck, N>>);
}

/** The deck without the card of `key` and what the person did to it; the key is not remembered as closed. */
function withoutCard(deck: Deck, key: string): Deck {
  const { at, marks, pages, ...bare } = deck;
  return {
    ...bare,
    ...without(marks, 'marks', key),
    ...without(pages, 'pages', key),
    ...(at === undefined || at === key ? {} : { at }),
    cards: deck.cards.filter((item) => item.key !== key),
    expanded: deck.expanded.filter((item) => item !== key),
    busy: deck.busy.filter((item) => item.card !== key),
    snoozed: deck.snoozed.filter((item) => item.card !== key),
  };
}

/**
 * `card` takes the place of the card with `oldKey` (the end of a test for the test that ran): the old
 * card leaves without being remembered as closed, and `card` joins (unless its key is there or was
 * closed) and is in front when the old one was. A person who walked to another card is not moved.
 */
export function replaceCard(deck: Deck, oldKey: string, card: CardSpec, now: number): Deck {
  const wasFront = front(deck, now)?.key === oldKey;
  const joined = upsert(withoutCard(deck, oldKey), card);
  return wasFront && joined.cards.some((item) => item.key === card.key)
    ? { ...joined, at: card.key }
    : joined;
}

/**
 * The card the person asked for now (a command, a button): it joins, or updates the card of its key, comes
 * in front, and leaves the others of its prefix (one such card at a time). A key closed before is open
 * again: asking is not the same matter as the one that was closed.
 */
export function openCard(deck: Deck, card: CardSpec, prefix: string): Deck {
  const bare = deck.cards
    .filter((item) => item.key.startsWith(prefix) && item.key !== card.key)
    .reduce((known, item) => withoutCard(known, item.key), deck);
  const opened = upsert({ ...bare, closed: bare.closed.filter((key) => key !== card.key) }, card);
  return opened.cards.some((item) => item.key === card.key) ? { ...opened, at: card.key } : opened;
}

/** A deck holding `cards`, queued in order. */
export const seeded = (cards: readonly CardSpec[]): Deck =>
  cards.reduce<Deck>((deck, card) => upsert(deck, card), EMPTY_DECK);

/**
 * The facts of the project that ask for a fix, as the start of the key of their card, in the order
 * they are fixed: the environment, the test data, the profile fields, the old documentation. Of these
 * only ONE card shows at a time (`visible`): the first that is not hidden; the rest wait in the deck.
 */
export const PROJECT_ORDER: readonly string[] = ['env:', 'data:', 'profile:', 'docs:'];

const projectRank = (card: CardSpec): number =>
  PROJECT_ORDER.findIndex((prefix) => card.key.startsWith(prefix));

/** Is this a card of the facts of the project (one of `PROJECT_ORDER`)? */
export const isProjectCard = (card: CardSpec): boolean => projectRank(card) >= 0;

/**
 * How many other cards of the project wait for their turn behind `card`: in the deck, not put off for a
 * while and not expired (a closed one is no longer in the deck). 0 for a card that is not of the project.
 */
export function waitingBehind(deck: Deck, card: CardSpec, now: number): number {
  if (!isProjectCard(card)) return 0;
  return deck.cards.filter(
    (item) =>
      item.key !== card.key &&
      isProjectCard(item) &&
      (item.expiresAt === undefined || item.expiresAt > now) &&
      !deck.snoozed.some((entry) => entry.card === item.key && entry.until > now),
  ).length;
}

/**
 * The cards the person can see now: not expired (unless pinned), not snoozed, and of the cards of the
 * project only the first in the order of the fix. A project card that is snoozed leaves its turn to
 * the next, and takes it back when its time is up.
 */
export function visible(deck: Deck, now: number): CardSpec[] {
  const shown = deck.cards.filter(
    (card) =>
      (card.pinned === true || card.expiresAt === undefined || card.expiresAt > now) &&
      !deck.snoozed.some((item) => item.card === card.key && item.until > now),
  );
  const turn = Math.min(
    ...shown.map(projectRank).filter((rank) => rank >= 0),
    Number.POSITIVE_INFINITY,
  );
  return shown.filter((card) => {
    const rank = projectRank(card);
    return rank < 0 || rank === turn;
  });
}

/** The card in front: the one `at` names while it is visible, else the first visible one. */
export function front(deck: Deck, now: number): CardSpec | undefined {
  const cards = visible(deck, now);
  return cards.find((card) => card.key === deck.at) ?? cards[0];
}

/** Where the card in front stands among the visible ones (`index` from 0). */
export function position(
  deck: Deck,
  now: number,
): { readonly index: number; readonly total: number } {
  const cards = visible(deck, now);
  const top = cards.find((card) => card.key === deck.at) ?? cards[0];
  return {
    index: top === undefined ? 0 : cards.indexOf(top),
    total: cards.length,
  };
}

/** The next (`by` 1) or the previous (`by` -1) visible card, wrapping at both ends. */
export function navigate(deck: Deck, now: number, by: 1 | -1): Deck {
  const cards = visible(deck, now);
  const top = cards.find((card) => card.key === deck.at) ?? cards[0];
  if (top === undefined) return deck;
  const next = cards[(cards.indexOf(top) + by + cards.length) % cards.length];
  return next === undefined ? deck : { ...deck, at: next.key };
}

/** The person closed the card: it leaves the deck and its key is remembered. */
export function dismiss(deck: Deck, key: string): Deck {
  if (!deck.cards.some((card) => card.key === key)) return deck;
  const { at, marks, pages, ...rest } = deck;
  return {
    ...rest,
    ...without(marks, 'marks', key),
    ...without(pages, 'pages', key),
    ...(at === undefined || at === key ? {} : { at }),
    cards: deck.cards.filter((card) => card.key !== key),
    expanded: deck.expanded.filter((item) => item !== key),
    busy: deck.busy.filter((item) => item.card !== key),
    snoozed: deck.snoozed.filter((item) => item.card !== key),
    closed: [...deck.closed.filter((item) => item !== key), key].slice(-MAX_CLOSED),
  };
}

/**
 * The cards whose key starts with `prefix` become `wanted`: one the facts no longer ask for leaves
 * (it is not remembered as closed, the fact is gone), a new one joins unless it was closed, one that
 * is there stays as it was (a key is a fact: the same key is the same fact, and its time does not
 * move with every read). The facts of the server go through here after every read.
 */
export function syncPrefix(deck: Deck, prefix: string, wanted: readonly CardSpec[]): Deck {
  const keys = new Set(wanted.map((card) => card.key));
  const kept = deck.cards.filter((card) => !card.key.startsWith(prefix) || keys.has(card.key));
  let next: Deck = kept.length === deck.cards.length ? deck : { ...deck, cards: kept };
  for (const card of wanted) {
    if (!next.cards.some((item) => item.key === card.key)) next = upsert(next, card);
  }
  return same(next, deck) ? deck : next;
}

/**
 * Like `syncPrefix`, for a matter that lives and changes: a card whose key is there is UPDATED in place
 * when it differs (it keeps its place in the order the new priority gives, what the person opened and
 * the front), so a self-check that goes from run to repair to repair is one card, not three. A card
 * that is no longer wanted leaves (not remembered as closed); a new one joins unless it was closed; when
 * the card that left was in front, the first new one takes its place (the end of a run replaces the run),
 * and a person who walked to another card is not moved. The same deck back when nothing changed.
 */
export function syncLive(
  deck: Deck,
  prefix: string,
  wanted: readonly CardSpec[],
  now: number,
): Deck {
  const keys = new Set(wanted.map((card) => card.key));
  const gone = deck.cards.filter((card) => card.key.startsWith(prefix) && !keys.has(card.key));
  const wasFront = gone.some((card) => card.key === front(deck, now)?.key);
  let next = gone.reduce((known, card) => withoutCard(known, card.key), deck);
  for (const card of wanted) {
    const there = next.cards.find((item) => item.key === card.key);
    if (there === undefined || JSON.stringify(there) !== JSON.stringify(card)) {
      next = upsert(next, card);
    }
  }
  const joined = wanted.find((card) => next.cards.some((item) => item.key === card.key));
  if (wasFront && joined !== undefined) next = { ...next, at: joined.key };
  return same(next, deck) ? deck : next;
}

/** Cards past their time leave the deck (they are not remembered as closed); a snooze past its time is forgotten. */
export function expire(deck: Deck, now: number): Deck {
  const cards = deck.cards.filter(
    (card) => card.pinned === true || card.expiresAt === undefined || card.expiresAt > now,
  );
  const snoozed = deck.snoozed.filter((item) => item.until > now);
  if (cards.length === deck.cards.length && snoozed.length === deck.snoozed.length) return deck;
  const keys = new Set(cards.map((card) => card.key));
  const gone = deck.cards.filter((card) => !keys.has(card.key));
  return {
    ...gone.reduce((known, card) => withoutCard(known, card.key), deck),
    cards,
    snoozed,
    expanded: deck.expanded.filter((key) => keys.has(key)),
    busy: deck.busy.filter((item) => keys.has(item.card)),
  };
}

/** The keys an earlier session closed join the closed ones; the same deck when nothing is new. */
export function withClosed(deck: Deck, keys: readonly string[]): Deck {
  const merged = [...new Set([...keys, ...deck.closed])].slice(-MAX_CLOSED);
  const cards = deck.cards.filter((card) => !merged.includes(card.key));
  return merged.length === deck.closed.length &&
    merged.every((key, i) => key === deck.closed[i]) &&
    cards.length === deck.cards.length
    ? deck
    : { ...deck, cards, closed: merged };
}

/** The keys of two sessions together, the newest last, at most `MAX_CLOSED`: nothing one session knew is lost. */
export function mergeKeys(stored: unknown, added: readonly string[]): string[] {
  const old = list(stored).filter((item): item is string => typeof item === 'string');
  return [...new Set([...old, ...added])].slice(-MAX_CLOSED);
}

/** Two decks that hold the same data: a write of the second would change nothing. */
export const same = (left: Deck, right: Deck): boolean =>
  left === right || JSON.stringify(left) === JSON.stringify(right);

/** The card is hidden for `minutes`; a second snooze moves its time. */
export function snooze(deck: Deck, key: string, minutes: number, now: number): Deck {
  return {
    ...deck,
    snoozed: [
      ...deck.snoozed.filter((item) => item.card !== key),
      { card: key, until: now + minutes * MINUTE },
    ],
  };
}

export const isExpanded = (deck: Deck, key: string): boolean => deck.expanded.includes(key);

/** "More" and "less". */
export function toggleExpanded(deck: Deck, key: string): Deck {
  return {
    ...deck,
    expanded: isExpanded(deck, key)
      ? deck.expanded.filter((item) => item !== key)
      : [...deck.expanded, key],
  };
}

export const isBusy = (deck: Deck, card: string, button: string): boolean =>
  deck.busy.some((item) => item.card === card && item.button === button);

export function markBusy(deck: Deck, card: string, button: string): Deck {
  return isBusy(deck, card, button) ? deck : { ...deck, busy: [...deck.busy, { card, button }] };
}

export function clearBusy(deck: Deck, card: string, button: string): Deck {
  return {
    ...deck,
    busy: deck.busy.filter((item) => item.card !== card || item.button !== button),
  };
}

// ---- the marks and the page of a list to choose from ------------------------------------------------

/** The keys marked in the list `choice` of `card`, in the order they were marked; a row that is gone is not a mark. */
export function marksOf(deck: Deck, card: CardSpec, choice: string): string[] {
  const block = choiceOf(card, choice);
  return block === undefined ? [] : liveMarks(block, deck.marks?.[card.key]?.[choice]);
}

/** The page kept for the list `choice` of the card `key` (the view holds it between the first and the last). */
export const pageOf = (deck: Deck, key: string, choice: string): number =>
  deck.pages?.[key]?.[choice] ?? 0;

/** The marks of the list set to `keys`; the same deck when they are the same. */
function withMarks(deck: Deck, card: CardSpec, choice: string, keys: readonly string[]): Deck {
  const known = marksOf(deck, card, choice);
  if (known.length === keys.length && known.every((key, at) => key === keys[at])) return deck;
  const { [card.key]: own, ...others } = deck.marks ?? {};
  const list = { ...own, [choice]: [...keys] };
  if (keys.length === 0) delete (list as Record<string, unknown>)[choice];
  const marks = Object.keys(list).length === 0 ? others : { ...others, [card.key]: list };
  const { marks: _old, ...rest } = deck;
  return Object.keys(marks).length === 0 ? rest : { ...rest, marks };
}

/**
 * A press on a row: the mark of its key turns on, or off when it was on. Over the limit of the list
 * (`max`) a new mark is refused: the deck is as it was and `limit` says why.
 */
export function toggleMark(
  deck: Deck,
  card: CardSpec,
  choice: string,
  key: string,
): { readonly deck: Deck; readonly limit: boolean } {
  const block = choiceOf(card, choice);
  if (block === undefined || !block.items.some((item) => item.key === key)) {
    return { deck, limit: false };
  }
  const marked = marksOf(deck, card, choice);
  if (marked.includes(key)) {
    return {
      deck: withMarks(
        deck,
        card,
        choice,
        marked.filter((item) => item !== key),
      ),
      limit: false,
    };
  }
  if (block.max !== undefined && marked.length >= block.max) return { deck, limit: true };
  return { deck: withMarks(deck, card, choice, [...marked, key]), limit: false };
}

/** "Mark what is shown": the `keys` join the marks, up to the limit of the list; `limit` says some did not. */
export function markKeys(
  deck: Deck,
  card: CardSpec,
  choice: string,
  keys: readonly string[],
): { readonly deck: Deck; readonly limit: boolean } {
  const block = choiceOf(card, choice);
  if (block === undefined) return { deck, limit: false };
  const marked = marksOf(deck, card, choice);
  const room = block.max === undefined ? Number.POSITIVE_INFINITY : block.max - marked.length;
  const known = new Set(block.items.flatMap((item) => (item.key === undefined ? [] : [item.key])));
  const fresh = [...new Set(keys)].filter((key) => known.has(key) && !marked.includes(key));
  return {
    deck: withMarks(deck, card, choice, [...marked, ...fresh.slice(0, Math.max(0, room))]),
    limit: fresh.length > room,
  };
}

/** The marks of the list taken away (what was sent is no longer marked). */
export const clearMarks = (deck: Deck, card: CardSpec, choice: string): Deck =>
  withMarks(deck, card, choice, []);

/** The list turned to `page`; the same deck when it is there already. */
export function withPage(deck: Deck, key: string, choice: string, page: number): Deck {
  if (pageOf(deck, key, choice) === page) return deck;
  const { [key]: own, ...others } = deck.pages ?? {};
  const list = { ...own, [choice]: page };
  if (page === 0) delete (list as Record<string, unknown>)[choice];
  const pages = Object.keys(list).length === 0 ? others : { ...others, [key]: list };
  const { pages: _old, ...rest } = deck;
  return Object.keys(pages).length === 0 ? rest : { ...rest, pages };
}

/** A line of the journal; only the last `MAX_LOG` are kept. */
export function record(deck: Deck, line: string): Deck {
  return { ...deck, log: [...deck.log, line].slice(-MAX_LOG) };
}

const strings = (value: unknown, s: Sieve): string[] =>
  list(value).flatMap((item) => (typeof item === 'string' ? [s.text(item, LIMIT.line)] : []));

/**
 * A deck from what storage hands back (`$.state`, after a reload of the mod): every card through
 * `reviveCard`, every text through the sieve; what is not a card is dropped, and what is not a deck
 * is an empty one. What ran before a reload is still marked busy; the host clears it once (`idle`).
 */
export function reviveDeck(value: unknown, s: Sieve = sieve()): Deck {
  if (!isDict(value)) return EMPTY_DECK;
  const cards = list(value['cards']).flatMap((item) => {
    const card = reviveCard(item, s);
    return card === undefined ? [] : [card];
  });
  const at = str(value['at']);
  const base = seeded(cards);
  return {
    ...base,
    ...(at === undefined ? {} : { at }),
    expanded: list(value['expanded']).filter((item): item is string => typeof item === 'string'),
    busy: list(value['busy']).flatMap((item) => {
      const card = isDict(item) ? str(item['card']) : undefined;
      const button = isDict(item) ? str(item['button']) : undefined;
      return card === undefined || button === undefined ? [] : [{ card, button }];
    }),
    snoozed: list(value['snoozed']).flatMap((item) => {
      const card = isDict(item) ? str(item['card']) : undefined;
      const until = isDict(item) ? finite(item['until']) : undefined;
      return card === undefined || until === undefined ? [] : [{ card, until }];
    }),
    closed: list(value['closed'])
      .filter((item): item is string => typeof item === 'string')
      .slice(-MAX_CLOSED),
    log: strings(value['log'], s).slice(-MAX_LOG),
    ...revivedMarks(value['marks'], base.cards),
    ...revivedPages(value['pages'], base.cards),
  };
}

/** The longest key of a row that is kept as a mark (a journey name), and the marks kept per list. */
const MAX_MARK_KEY = 200;
const MAX_MARKS = 200;

/** Marks that came back from storage: only for a card and a list that exist, only keys the list has. */
function revivedMarks(value: unknown, cards: readonly CardSpec[]): Pick<Deck, 'marks'> {
  if (!isDict(value)) return {};
  const marks: Record<string, Record<string, string[]>> = {};
  for (const card of cards) {
    const own = value[card.key];
    if (!isDict(own)) continue;
    for (const [choice, keys] of Object.entries(own)) {
      const block = choiceOf(card, choice);
      if (block === undefined) continue;
      const live = liveMarks(
        block,
        list(keys)
          .filter((key): key is string => typeof key === 'string' && key.length <= MAX_MARK_KEY)
          .slice(0, MAX_MARKS),
      );
      if (live.length > 0) marks[card.key] = { ...marks[card.key], [choice]: live };
    }
  }
  return Object.keys(marks).length === 0 ? {} : { marks };
}

/** Pages that came back from storage: a whole number from 0, for a card and a list that exist. */
function revivedPages(value: unknown, cards: readonly CardSpec[]): Pick<Deck, 'pages'> {
  if (!isDict(value)) return {};
  const pages: Record<string, Record<string, number>> = {};
  for (const card of cards) {
    const own = value[card.key];
    if (!isDict(own)) continue;
    for (const [choice, raw] of Object.entries(own)) {
      const page = finite(raw);
      if (choiceOf(card, choice) === undefined || page === undefined) continue;
      if (Number.isInteger(page) && page > 0 && page < MAX_MARKS) {
        pages[card.key] = { ...pages[card.key], [choice]: page };
      }
    }
  }
  return Object.keys(pages).length === 0 ? {} : { pages };
}
