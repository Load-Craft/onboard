// The user's own yes, asked by the agent with an ordinary question and handed back as a token. A
// call that needs the yes writes nothing: it ends with a question (`QuestionForUser`), which the
// registry returns as a plain result holding the question and a confirmation token. The agent asks
// the user that question word for word (in Claude Code, with its own question tool) and, only on an
// explicit yes, repeats the same call with `confirm: "<token>"`; `confirm: "no"` is a no. The token
// lives in this server's memory only, is bound to exactly one action (its id and its binding text, a
// hash: a changed address, header or count is another action), expires, and is used once.
//
// The guarantee is weaker than a dialog of the client: the yes travels through the model, so the
// rules of the skill ("never answer for the user") carry it. What stays: nothing is written before a
// valid token, a token never confirms another action, and an old or used one confirms nothing.
//
//   confirmOnce(ctx, id, message, refusal, binding?) → returns after a valid token for this action;
//                                                       a no throws `refusal`; else asks (throws)
//   answerOf(ctx, key)                               → 'yes' | 'no' | 'unasked' | 'invalid'
//   askUser(ctx, key, message)                       → throws `QuestionForUser` with a new token

import { createHash, createHmac, randomBytes } from 'node:crypto';

import type { ToolContext } from '../context.js';
import { ToolError } from '../errors.js';

/** How long a confirmation token stays valid. */
export const CONFIRM_TTL_MINUTES = 15;
/** The value of `confirm` that says no. */
export const CONFIRM_NO = 'no';
/** Tokens kept at once; the oldest go first (a session that asks and never answers). */
const TOKENS_KEPT = 200;

/** The secret of this server process: a token cannot be made outside it. */
const SECRET = randomBytes(32);

interface Pending {
  readonly key: string;
  readonly expiresAt: number;
}

/** Issued tokens, by token: server memory only, never the state file. */
const pending = new Map<string, Pending>();

type AskContext = Pick<ToolContext, 'clock'> & { readonly confirm?: string | undefined };

export type Answer = 'yes' | 'no' | 'unasked' | 'invalid';

/** A new token for the action `key`, valid `CONFIRM_TTL_MINUTES` from now. */
export function issueConfirmation(ctx: Pick<ToolContext, 'clock'>, key: string): string {
  const expiresAt = ctx.clock.now() + CONFIRM_TTL_MINUTES * 60_000;
  const nonce = randomBytes(8).toString('hex');
  const token = createHmac('sha256', SECRET)
    .update(`${key}\0${expiresAt}\0${nonce}`)
    .digest('hex')
    .slice(0, 24);
  pending.set(token, { key, expiresAt });
  while (pending.size > TOKENS_KEPT) {
    const oldest = pending.keys().next().value;
    if (oldest === undefined) break;
    pending.delete(oldest);
  }
  return token;
}

/**
 * What the call says about the action `key`: `yes` for a live token issued for exactly this action, `no`
 * for `confirm: "no"`, `unasked` without `confirm`, `invalid` for any other value (unknown, used,
 * expired, or issued for another action).
 */
export function answerOf(ctx: AskContext, key: string): Answer {
  const given = ctx.confirm;
  if (given === undefined) return 'unasked';
  if (given.trim().toLowerCase() === CONFIRM_NO) return 'no';
  const found = pending.get(given);
  if (found === undefined || found.key !== key) return 'invalid';
  if (ctx.clock.now() > found.expiresAt) {
    pending.delete(given);
    return 'invalid';
  }
  return 'yes';
}

/** The token is used: it never confirms anything again. */
function consume(token: string): void {
  pending.delete(token);
}

/** Thrown by a tool that needs the user's yes; the registry returns it as a plain result. */
export class QuestionForUser extends Error {
  override readonly name = 'QuestionForUser';

  constructor(
    readonly key: string,
    readonly question: string,
    readonly token: string,
  ) {
    super(key);
  }
}

/** Ends the call with `message` for the user and a new token for the action `key`. */
export function askUser(ctx: Pick<ToolContext, 'clock'>, key: string, message: string): never {
  throw new QuestionForUser(key, message, issueConfirmation(ctx, key));
}

/**
 * The key of the action `id` bound by `binding` (by default the question itself): a token issued for
 * one object and one wording never confirms another.
 */
export function questionKey(id: string, binding: string): string {
  const digest = createHash('sha256').update(binding).digest('hex').slice(0, 16);
  return `confirm:${createHash('sha256').update(id).digest('hex').slice(0, 16)}:${digest}`;
}

/**
 * Goes on only after the user's yes, handed back as the token of exactly this action: a call without
 * `confirm` asks (and ends here), `confirm: "no"` ends with `refusal`, a token that does not confirm
 * this action ends with `confirmation_invalid`. Nothing is written in any of those cases.
 */
export function confirmOnce(
  ctx: AskContext,
  id: string,
  message: string,
  refusal: Error,
  binding: string = message,
): void {
  const key = questionKey(id, binding);
  const answer = answerOf(ctx, key);
  if (answer === 'yes') {
    consume(ctx.confirm ?? '');
    return;
  }
  if (answer === 'no') throw refusal;
  if (answer === 'invalid') throw new ToolError('confirmation_invalid');
  askUser(ctx, key, message);
}

/** Forgets every token (tests). */
export function forgetConfirmations(): void {
  pending.clear();
}
