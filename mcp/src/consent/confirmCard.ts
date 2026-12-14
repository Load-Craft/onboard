// The store of consent cards, one per call of a tool that asks (`tools/kit/consent.ts`; the deletions keep
// their own token in `tools/delete/card.ts`): a card keeps here exactly what the write will do (its frozen
// arguments) and a token that only the server reads. The yes is never a token the model repeats: it is the
// answer of the person in the question the call ends with, given on the repeat of the call. Up to `CARDS_KEPT` cards per tool scope and project: a session that makes
// a card for one slot and then another for the next slot keeps both, and the oldest goes when a sixth
// comes (DOKTOR-12: one card per scope let the second card wipe the first before its yes).
//
//   issueCard(ctx, scope, projectId, frozen)          → token (the card is saved; valid `CARD_TTL_MINUTES`)
//   redeemCard(ctx, scope, projectId, token)          → { ok: true, frozen } | { ok: false, reason }
//   currentCard(ctx, scope, projectId, frozen?)       → the card of these frozen arguments (else the newest)
//   discardCard(ctx, scope, projectId, token?)        → that card is gone; without a token every card of the
//                                                       scope (a new import, a 409)
//
// The token is bound to the scope, the project and the frozen arguments, with a random part, so a card
// issued again (even with the same arguments) has another token, and a used card cannot be used twice:
// the caller discards it after the write. Cards live in the cache section `drafts` under `card:` keys.

import { createHash, randomBytes } from 'node:crypto';

import * as z from 'zod';

import type { ToolContext } from '../context.js';

/** How long a card stays valid: the grant time of a level-2 card in the tool catalog. */
export const CARD_TTL_MINUTES = 30;
const TOKEN_LENGTH = 16;

type CardContext = Pick<ToolContext, 'state' | 'clock'>;

const cardSchema = z.object({
  token: z.string(),
  issuedAt: z.number(),
  frozen: z.record(z.string(), z.unknown()),
});

/** How many cards of one scope and project are kept at once; the oldest goes first. */
export const CARDS_KEPT = 5;

type StoredCard = z.infer<typeof cardSchema>;

/** The cards of the scope, oldest first; a card kept in the shape of one card per scope is read as one. */
function cardsOf(ctx: CardContext, scope: string, projectId: string): StoredCard[] {
  return cardsIn(ctx.state.get('drafts', cardKey(scope, projectId))?.value);
}

/** The cards a stored value holds: the list, or a single card kept in the older shape. */
function cardsIn(value: unknown): StoredCard[] {
  const many = z.object({ cards: z.array(cardSchema) }).safeParse(value);
  if (many.success) return many.data.cards;
  const one = cardSchema.safeParse(value);
  return one.success ? [one.data] : [];
}

/**
 * Changes the cards of the scope from what the file holds when the write is made (`StateCache.update`): the
 * newest `CARDS_KEPT` stay, and an empty list removes the entry.
 */
async function changeCards(
  ctx: CardContext,
  scope: string,
  projectId: string,
  change: (cards: StoredCard[]) => StoredCard[],
): Promise<void> {
  await ctx.state.update('drafts', cardKey(scope, projectId), (current) => {
    const next = change(cardsIn(current));
    return next.length === 0 ? undefined : { cards: next.slice(-CARDS_KEPT) };
  });
}

const expired = (ctx: CardContext, card: StoredCard): boolean =>
  ctx.clock.now() - card.issuedAt > CARD_TTL_MINUTES * 60_000;

const cardKey = (scope: string, projectId: string): string => `card:${scope}:${projectId}`;

/** JSON with the keys of every object sorted, so equal arguments give one text. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Saves the card of `frozen` next to the scope's earlier cards (the oldest beyond `CARDS_KEPT` goes). */
export async function issueCard(
  ctx: CardContext,
  scope: string,
  projectId: string,
  frozen: Readonly<Record<string, unknown>>,
): Promise<string> {
  const issuedAt = ctx.clock.now();
  const token = createHash('sha256')
    .update(
      canonical({ scope, projectId, frozen, issuedAt, nonce: randomBytes(8).toString('hex') }),
    )
    .digest('hex')
    .slice(0, TOKEN_LENGTH);
  // the same arguments get one card: an earlier card of them is replaced, the others stay
  // (an expired card stays until it is pushed out, so its repeat still hears that it expired). The list is
  // read and written in ONE write under the file lock: two cards issued at the same time (calls the model
  // sends together) each see the other's, so neither is lost.
  await changeCards(ctx, scope, projectId, (cards) => [
    ...cards.filter((card) => !sameFrozen(card.frozen, frozen)),
    { token, issuedAt, frozen },
  ]);
  return token;
}

export type Redeemed =
  | { readonly ok: true; readonly frozen: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly reason: 'missing' | 'token' }
  /** `issuedAt` (epoch ms): when the card was issued, so a view can say it was not seconds ago (DOKTOR-11). */
  | { readonly ok: false; readonly reason: 'expired'; readonly issuedAt: number };

/** The frozen arguments of the scope's card whose token is `token`, when it has not expired. */
export function redeemCard(
  ctx: CardContext,
  scope: string,
  projectId: string,
  token: string,
): Redeemed {
  const cards = cardsOf(ctx, scope, projectId);
  if (cards.length === 0) return { ok: false, reason: 'missing' };
  const card = cards.find((one) => one.token === token);
  if (card === undefined) return { ok: false, reason: 'token' };
  if (expired(ctx, card)) return { ok: false, reason: 'expired', issuedAt: card.issuedAt };
  return { ok: true, frozen: card.frozen };
}

export type Kept =
  | {
      readonly ok: true;
      readonly token: string;
      readonly frozen: Readonly<Record<string, unknown>>;
    }
  | { readonly ok: false; readonly reason: 'missing' | 'expired' };

/**
 * The scope's card as it is kept, read without its token: for a caller that finds the card by what
 * it froze (`sameFrozen`) and takes the person's yes from a channel the model does not write
 * (`consent/ask.ts`). The token of such a card never leaves the server. With `frozen`, the card of
 * those arguments; without it, or when none has them, the newest card (the caller sees it differs).
 */
export function currentCard(
  ctx: CardContext,
  scope: string,
  projectId: string,
  frozen?: unknown,
): Kept {
  const cards = cardsOf(ctx, scope, projectId);
  const same =
    frozen === undefined ? undefined : cards.find((one) => sameFrozen(one.frozen, frozen));
  // Without a card of these arguments the newest card that is still valid stands for "the arguments or the facts
  // changed"; an old card of other arguments that expired says nothing of this call and is not what it hears of.
  const card = same ?? [...cards].reverse().find((one) => !expired(ctx, one));
  if (card === undefined) return { ok: false, reason: 'missing' };
  if (expired(ctx, card)) return { ok: false, reason: 'expired' };
  return { ok: true, token: card.token, frozen: card.frozen };
}

/** Removes the card with `token`; without a token every card of the scope. */
export async function discardCard(
  ctx: CardContext,
  scope: string,
  projectId: string,
  token?: string,
): Promise<void> {
  await changeCards(ctx, scope, projectId, (cards) =>
    token === undefined ? [] : cards.filter((one) => one.token !== token),
  );
}

/** Whether two argument values are the same for a card (key order and `undefined` keys aside). */
export function sameFrozen(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
