// The consent card of a module tool (docs/consent-card.md). A tool of consent level 2 or 3 never
// runs on the word of the model: its first call makes a card (what will happen, on what, the cost,
// whether it can be undone) and does nothing; a repeat with the same arguments finds the card, the
// server asks the person in a dialog of the client, and only their yes there runs the tool, once.
//
// The block joins the two mechanisms today's tools already have and adds none: the saved card of
// `consent/confirmCard.ts` (up to five per tool and project, 30 minutes, each used once) and the question of
// `consent/ask.ts` (an MCP elicitation, answered outside the arguments the model writes).
//
//   runOnACard(meta, spec, ctx, args) → the card (`consent: "needed"`), or the outcome of `run`
//   asksOnACard(meta)                 → whether the catalog entry is one this block may ask for
//   asksConditionally(meta)           → a level-1 entry that asks at level 3 for the calls that meet an escalation
//   asksUnlessLowered(meta)           → a level-2 entry that a level 1 lowers, by argument, for some calls
//   asksForRun(meta)                  → a level-3 entry that sends the load of a run to the target
//
// What keeps the rules: the card holds two hashes (arguments, facts) and no value, so the state file
// has nothing of the card to leak or to mask; `card` gets an HTTP client that refuses a write; the
// token of a card never reaches the model; `personSaysYes` is the only place that knows the channel
// of the decision.

import { createHash } from 'node:crypto';

import { confirmOnce } from '../../consent/ask.js';
import {
  CARD_TTL_MINUTES,
  canonical,
  currentCard,
  discardCard,
  issueCard,
  sameFrozen,
} from '../../consent/confirmCard.js';
import type { ToolContext, Translator } from '../../context.js';
import { ToolError } from '../../errors.js';
import type { HttpClient } from '../../http/client.js';
import type { Link, ToolOutcome } from '../../outcome.js';
import {
  isConsentCard,
  renderConsentCard,
  renderConsentQuestion,
  type CardRenewed,
  type CardView,
  type ConsentCardData,
} from '../../render/consentCard.js';
import type { ProcessUpdateInput } from '../../workspace/reducer.js';
import { projectIdOf } from '../moduleState.js';

export type { CardView, ConsentCardData } from '../../render/consentCard.js';

/** What the block reads of a catalog entry (a part of `ToolMeta`). */
export interface CardMeta {
  readonly name: string;
  readonly class: string;
  readonly secret: boolean;
  readonly consent: {
    readonly level: 1 | 2 | 3;
    readonly level3_reason: string | null;
    readonly target_traffic: string | null;
    readonly cost: string | null;
    readonly [key: string]: unknown;
  };
  readonly undo: { readonly reversible: string | null };
  readonly install_allow: boolean | null;
  /** The marker of a person's approval (the client's own prompt); a tool for the target's traffic has it. */
  readonly requires_user_interaction?: boolean | null;
}

/** The reasons of level 3 a card may carry; a tool of any other reason is out of scope. */
const CARD_REASONS: readonly (string | null)[] = [null, 'delete', 'schedule', 'external'];

/**
 * Whether a tool may be written on the card: level 2 or 3, the level fixed (not by argument), no
 * secret in or out, no traffic to the target, a reason the card knows, and never pre-allowed at
 * install. Any other tool stays a scaffold.
 */
export function asksOnACard(meta: CardMeta): boolean {
  const { consent } = meta;
  return (
    (consent.level === 2 || consent.level === 3) &&
    consent['by_argument'] === null &&
    Array.isArray(consent['escalate_to_3']) &&
    consent.target_traffic === null &&
    (CARD_REASONS.includes(consent.level3_reason) || takesSecretIn(meta)) &&
    !meta.secret &&
    !meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * A secret that goes IN: level 3 for the reason `secret` on a tool that does not issue one (`secret: false`, a class
 * of its own) but reads one the person keeps in a file and sends it on (`github_connect`). It asks every time, with
 * the marker of a person's approval set; the secret is never in the facts of the card (the tool puts the hash of the
 * file there). Fail closed: any other combination of the reason `secret` stays out of the card.
 */
function takesSecretIn(meta: CardMeta): boolean {
  return (
    meta.consent.level === 3 &&
    meta.consent.level3_reason === 'secret' &&
    !meta.secret &&
    meta.requires_user_interaction === true
  );
}

/**
 * Whether a tool of level 1 may be written on the card for the calls that meet an escalation of the
 * catalog (`consent.by_argument`, `consent.escalate_to_3`): such a call asks at level 3, every other
 * runs at once like any level-1 tool. The rest of the rules of `asksOnACard` hold.
 */
export function asksConditionally(meta: CardMeta): boolean {
  const { consent } = meta;
  const byArgument = consent['by_argument'];
  const escalations = consent['escalate_to_3'];
  return (
    consent.level === 1 &&
    typeof byArgument === 'object' &&
    byArgument !== null &&
    'level' in byArgument &&
    byArgument.level === 3 &&
    Array.isArray(escalations) &&
    escalations.length > 0 &&
    consent.target_traffic === null &&
    consent.level3_reason === null &&
    !meta.secret &&
    !meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * Whether a tool of level 2 may be written on the card for every call but the lowered ones: the catalog
 * entry says that some calls ask at level 1 (`consent.by_argument.level`), and the tool says which by a
 * pure predicate over its validated arguments (`CardSpec.lowered`). The lowered call runs at once like
 * a level-1 tool; every other call asks at level 2. The rest of the rules of `asksOnACard` hold: no
 * secret, no traffic to the target, no reason of level 3, never pre-allowed at install.
 */
export function asksUnlessLowered(meta: CardMeta): boolean {
  const { consent } = meta;
  const byArgument = consent['by_argument'];
  return (
    consent.level === 2 &&
    typeof byArgument === 'object' &&
    byArgument !== null &&
    'level' in byArgument &&
    byArgument.level === 1 &&
    Array.isArray(consent['escalate_to_3']) &&
    consent['escalate_to_3'].length === 0 &&
    consent.target_traffic === null &&
    consent.level3_reason === null &&
    !meta.secret &&
    !meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * Whether a tool that sends load to the target of a run may be written on the card: level 3 for the
 * reason `traffic`, `target_traffic` `run`, nothing by argument, no secret, the marker of a person's
 * approval set, never pre-allowed at install. The card is the only door: no argument of the model
 * carries the consent, the person answers in a dialog of the client, and a client that cannot ask
 * (or a session with no person) gets a refusal. The tool refuses what is unsafe before it makes a card.
 * An entry may also lower some calls to level 1 by argument (`lowersByArgument`, a clear or a pause of a
 * schedule): the tool then says which by `lowered`, and such a call is never refused for the limits.
 */
export function asksForRun(meta: CardMeta): boolean {
  const { consent } = meta;
  return (
    consent.level === 3 &&
    consent.level3_reason === 'traffic' &&
    consent.target_traffic === 'run' &&
    (consent['by_argument'] === null || lowersByArgument(meta)) &&
    Array.isArray(consent['escalate_to_3']) &&
    consent['escalate_to_3'].length === 0 &&
    meta.requires_user_interaction === true &&
    !meta.secret &&
    !meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * Whether a tool that issues a secret may be written on the card: level 3 for the reason `secret`, nothing
 * by argument, no escalation, no traffic to the target, the marker of a person's approval set, never
 * pre-allowed at install. The entry says it issues a secret (`secret`, and `secret` in its class); every
 * other gate refuses such an entry. The card is the only door, and the kit itself keeps the secret out
 * of the three places it could reach: the card (a fact that holds a secret the call knows is refused
 * before any question), the answer and the state update of the run, and the error of a run that failed
 * after the secret was issued (`runOnACard`). The hash that binds the card holds the arguments and the
 * facts, never a secret.
 */
export function asksForSecret(meta: CardMeta): boolean {
  const { consent } = meta;
  return (
    consent.level === 3 &&
    consent.level3_reason === 'secret' &&
    consent.target_traffic === null &&
    consent['by_argument'] === null &&
    Array.isArray(consent['escalate_to_3']) &&
    consent['escalate_to_3'].length === 0 &&
    meta.requires_user_interaction === true &&
    meta.secret &&
    meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * Whether a tool that probes the target with a credential of its own may be written on the card: level 2 for
 * the call, level 3 when the call meets the one escalation of the entry, `protected_env` (the tool reads the
 * environment in `card` and says so with `Card.escalation`, as a tool that asks by argument does), nothing by
 * argument, `target_traffic` `probe`, the marker of a person's approval, a secret in the entry (`secret`, and
 * `secret` in the class), never pre-allowed at install. No other gate serves such an entry. The rules of
 * `asksForSecret` hold for it as well: the card, the answer, the state update and the error of the run hold no
 * secret of the call. A protected environment is never probed on a level-2 card: the tool says whether the
 * environment is protected in the facts of the card, and sends the confirmation of the backend only with the
 * yes of a level-3 card.
 */
export function asksForProbe(meta: CardMeta): boolean {
  const { consent } = meta;
  const escalations = consent['escalate_to_3'];
  return (
    consent.level === 2 &&
    consent.level3_reason === null &&
    consent.target_traffic === 'probe' &&
    consent['by_argument'] === null &&
    Array.isArray(escalations) &&
    escalations.length === 1 &&
    escalations[0] === 'protected_env' &&
    meta.requires_user_interaction === true &&
    meta.secret &&
    meta.class.includes('secret') &&
    meta.install_allow !== true
  );
}

/**
 * Whether the entry says that some calls ask at level 1 (`consent.by_argument.level`): such a tool is
 * written with `lowered`, a pure predicate over its validated arguments, and a tool that has `lowered`
 * is one whose entry lowers (the pairing is checked both ways, fail closed).
 */
export function lowersByArgument(meta: CardMeta): boolean {
  const byArgument = meta.consent['by_argument'];
  return (
    typeof byArgument === 'object' &&
    byArgument !== null &&
    'level' in byArgument &&
    byArgument.level === 1
  );
}

/** Facts a card shows and is not bound to: a value that moves by itself (the next start of a schedule). */
export type Volatile = Readonly<Record<string, string | number | boolean | null>>;

/** What a call would do, read before anything is asked. */
export interface Card<C> {
  /**
   * The facts the card shows and is bound to: masked by the tool, the same on every call for the
   * same state of the backend. A fact that changes between the card and the yes makes a new card.
   */
  readonly facts: C;
  /** An escalation of the catalog entry (`consent.escalate_to_3`) this call meets: a level-3 card. */
  readonly escalation?: string;
  /**
   * Values the card shows that move by themselves: they are in the view, not in the hash that binds
   * the card, so a start of a schedule between the card and the yes does not make a new card.
   */
  readonly volatile?: Volatile;
  /** Where the person can do it by hand, for the refusal; default: the list of projects. */
  readonly link?: Link;
}

/** The values are already as given: nothing would be sent, so nothing is asked. */
export interface Unchanged<D> {
  readonly unchanged: D;
  /** What the call still writes to the state (a check that it ran), though it changed nothing in LoadCraft. */
  readonly update?: ProcessUpdateInput;
}

/**
 * The call does not meet the escalation: it runs at once as a level-1 tool, without a card. Only a tool
 * of `asksConditionally` may answer it, and only from facts `card` read from the backend, never from an
 * argument the model chose to leave out.
 */
export interface Proceed {
  readonly proceed: true;
}

/** The three functions of a tool on a card. */
export interface CardSpec<A, C, D> {
  /**
   * A tool of `asksUnlessLowered` only: whether the call is one the catalog lowers to level 1. A pure
   * function of the validated arguments, called before anything is read: the backend never lowers a
   * call, and no argument the model may leave out does (the caller names what it asks for). A lowered
   * call goes to `run` with `null` facts, which re-reads what it must check; `card` is not called.
   */
  lowered?(args: A): boolean;
  /**
   * Operations `card` may POST although they only read (a pre-flight that weighs data against a load):
   * the path templates exactly as the client names them. Any other write is still refused.
   */
  readonly readsByPost?: readonly string[];
  /** Reads only (the HTTP client it gets refuses a write). Throws to refuse before any question. */
  card(ctx: ToolContext, args: A): Promise<Card<C> | Unchanged<D> | Proceed>;
  /** The card in words, from the facts: what will happen, on what, the cost, the undo. */
  cardView(facts: C, t: Translator, volatile: Volatile): CardView;
  /**
   * Runs only after the person's yes to exactly this card; `null` facts: the call went on without a
   * card (`Proceed`), so `run` reads again what it must check.
   */
  run(ctx: ToolContext, args: A, facts: C | null): Promise<ToolOutcome<D>>;
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE', 'TRACE']);

function refuseWrite(tool: string, method: string): never {
  throw new TypeError(
    `${tool}: the card of a tool only reads; ${method} was refused before the person's yes`,
  );
}

/** The context `card` works in: the same call, with an HTTP client that sends reads only. */
function readOnly(
  tool: string,
  ctx: ToolContext,
  readsByPost: readonly string[] = [],
): ToolContext {
  type Request = (method: string, ...rest: unknown[]) => unknown;
  const allowed = (method: string, path: unknown): boolean =>
    method.toUpperCase() === 'POST' && typeof path === 'string' && readsByPost.includes(path);
  const http = new Proxy(ctx.services.http, {
    get(target, property, receiver): unknown {
      if (property === 'request') {
        const request = Reflect.get(target, property, receiver) as Request;
        return (method: string, ...rest: unknown[]): unknown =>
          READ_METHODS.has(method.toUpperCase()) || allowed(method, rest[0])
            ? Reflect.apply(request, target, [method, ...rest])
            : refuseWrite(tool, method.toUpperCase());
      }
      if (typeof property === 'string' && WRITE_METHODS.has(property)) {
        const write = Reflect.get(target, property, receiver) as (...rest: unknown[]) => unknown;
        return (...rest: unknown[]): unknown =>
          allowed(property, rest[0])
            ? Reflect.apply(write, target, rest)
            : refuseWrite(tool, property);
      }
      return Reflect.get(target, property, receiver) as unknown;
    },
  }) satisfies HttpClient;
  return { ...ctx, services: { ...ctx.services, http } };
}

/** The key the card of a call is kept under when the workspace has no project yet. */
const NO_PROJECT = '_new';

function projectKey(ctx: ToolContext): string {
  try {
    return projectIdOf(ctx, undefined);
  } catch (error) {
    if (error instanceof ToolError && error.code === 'no_project') return NO_PROJECT;
    throw error;
  }
}

const digest = (value: unknown): string =>
  createHash('sha256').update(canonical(value)).digest('hex');

/** The arguments a card is bound to: all but `format`, which only chooses the view. */
function boundArguments(args: unknown): unknown {
  if (typeof args !== 'object' || args === null) return args;
  return Object.fromEntries(Object.entries(args).filter(([name]) => name !== 'format'));
}

/** The reason of a level-3 card: the escalation the call met, else the reason of a level-3 tool. */
function reasonOf(meta: CardMeta, escalation: string | undefined): string | null {
  if (escalation === undefined) return meta.consent.level === 3 ? meta.consent.level3_reason : null;
  const known = meta.consent['escalate_to_3'];
  if (!Array.isArray(known) || !known.includes(escalation)) {
    throw new TypeError(
      `${meta.name}: escalation ${JSON.stringify(escalation)} is none of consent.escalate_to_3 of its catalog entry`,
    );
  }
  return escalation;
}

function reversibleOf(meta: CardMeta): ConsentCardData<unknown>['reversible'] {
  const { reversible } = meta.undo;
  if (reversible === 'yes' || reversible === 'no' || reversible === 'nothing') return reversible;
  throw new TypeError(`${meta.name}: a tool on a card says whether it can be undone`);
}

type LogValues = Record<string, string | number | boolean>;

/** The plain fields of the facts, for the slots of the log entry of the card (`{name}`). */
function logValues(facts: unknown): LogValues {
  if (typeof facts !== 'object' || facts === null) return {};
  const values: LogValues = {};
  for (const [key, value] of Object.entries(facts)) {
    if (key === '' || key.length > 32) continue;
    if (typeof value === 'string') values[key] = value.slice(0, 120);
    if (typeof value === 'number' || typeof value === 'boolean') values[key] = value;
  }
  return values;
}

/**
 * Where the decision comes from: the one function to change when the channel changes. Today the
 * server asks the person in a dialog of the client (`confirmOnce`): the call ends with the question
 * and comes again with the answer, which travels outside the arguments. Returns after a yes to
 * exactly `question` about the card `token`; throws `refusal` for a no and for a client that cannot ask.
 */
function personSaysYes(ctx: ToolContext, token: string, question: string, refusal: Error): void {
  confirmOnce(ctx, token, question, refusal);
}

/**
 * The run of a tool that issues a secret. What it returns (data, links, update) must hold none of the secrets the
 * call knows, and an error it throws must not quote one: the tool that issued the secret is the one that holds it,
 * and a mistake of it is refused here, with a text that has nothing of the secret in it. The secret scope of the call
 * masks every output as well; this is the fail-closed check behind it.
 */
async function runWithoutSecret<D>(
  meta: CardMeta,
  ctx: ToolContext,
  work: () => Promise<ToolOutcome<D>>,
): Promise<ToolOutcome<D>> {
  let outcome: ToolOutcome<D>;
  try {
    outcome = await work();
  } catch (error) {
    const said: unknown[] =
      error instanceof ToolError
        ? [error.message, error.hint, error.details, error.params]
        : [error instanceof Error ? error.message : error];
    if (ctx.secrets.containsSecret(said)) {
      throw new TypeError(
        `${meta.name}: an error of the run quoted a secret; its text is withheld`,
        { cause: error },
      );
    }
    throw error;
  }
  if (ctx.secrets.containsSecret(outcome)) {
    throw new TypeError(`${meta.name}: the answer of the run holds a secret; it is withheld`);
  }
  return outcome;
}

/** One call of a tool on a card: the card, or (after the person's yes to it) the tool's own outcome. */
export async function runOnACard<A, C, D>(
  meta: CardMeta,
  spec: CardSpec<A, C, D>,
  ctx: ToolContext,
  args: A,
): Promise<ToolOutcome<D | ConsentCardData<C>>> {
  // fail closed: a predicate belongs to a tool the catalog lowers, and such a tool has one
  const lowering = lowersByArgument(meta);
  if (lowering !== (spec.lowered !== undefined)) {
    throw new TypeError(
      `${meta.name}: ${lowering ? 'a tool lowered by argument needs `lowered`' : '`lowered` belongs to a tool its catalog entry lowers by argument'}`,
    );
  }
  if (spec.lowered?.(args) === true) return spec.run(ctx, args, null);
  const secretGate = asksForSecret(meta) || asksForProbe(meta);
  const read = await spec.card(readOnly(meta.name, ctx, spec.readsByPost), args);
  if ('unchanged' in read) {
    return {
      status: 'done',
      data: read.unchanged,
      inert: true,
      ...(read.update === undefined ? {} : { update: read.update }),
    };
  }
  const conditional = asksConditionally(meta);
  if ('proceed' in read) {
    // fail closed: a tool that always asks never goes on without a card
    if (!conditional) {
      throw new TypeError(
        `${meta.name}: only a tool that asks by argument may go on without a card`,
      );
    }
    return spec.run(ctx, args, null);
  }
  const { facts } = read;
  // fail closed: a card that holds a secret of the call is never shown, hashed or kept
  if (secretGate && ctx.secrets.containsSecret(facts)) {
    throw new TypeError(`${meta.name}: the facts of a card hold a secret`);
  }
  // a level-1 tool never asks at level 2: its card is the escalation, or it is no card
  if (conditional && read.escalation === undefined) {
    throw new TypeError(
      `${meta.name}: a card of a tool that asks by argument names its escalation`,
    );
  }
  const why = reasonOf(meta, read.escalation);
  const volatile = read.volatile ?? {};
  const shared = {
    tool: meta.name,
    costly: meta.consent.cost !== null,
    reversible: reversibleOf(meta),
    why,
  } as const;
  const frozen = { args: digest(boundArguments(args)), facts: digest({ facts, why }) };
  const scope = meta.name;
  const key = projectKey(ctx);
  const refusal = new ToolError('consent_missing', {
    params: { link: (read.link ?? ctx.services.links.projects()).url },
  });
  const kept = currentCard(ctx, scope, key, frozen);
  if (kept.ok && sameFrozen(kept.frozen, frozen)) {
    const question = ctx.secrets.scrub(
      renderConsentQuestion(shared, spec.cardView(facts, ctx.t, volatile), ctx.t),
    );
    try {
      personSaysYes(ctx, kept.token, question, refusal);
    } catch (error) {
      // a no, or nobody to ask: the card is gone, so the next call starts from a card again
      if (error === refusal) await discardCard(ctx, scope, key, kept.token);
      throw error;
    }
    // used before anything is sent: a card never runs twice, whatever `run` meets
    await discardCard(ctx, scope, key, kept.token);
    const outcome = secretGate
      ? await runWithoutSecret(meta, ctx, () => spec.run(ctx, args, facts))
      : await spec.run(ctx, args, facts);
    return outcome.status === 'done' ? { ...outcome, consent: 'given' } : outcome;
  }
  // a client that cannot ask the person can never get a yes: no card is made for it
  if (ctx.canAsk !== true) throw refusal;
  const renewed: CardRenewed | undefined = kept.ok
    ? 'changed'
    : kept.reason === 'expired'
      ? 'expired'
      : undefined;
  await issueCard(ctx, scope, key, frozen);
  const data: ConsentCardData<C> = {
    consent: 'needed',
    ...shared,
    level: why === null ? 2 : 3,
    card: facts,
    ...(Object.keys(volatile).length === 0 ? {} : { volatile }),
    valid_minutes: CARD_TTL_MINUTES,
    ...(renewed === undefined ? {} : { renewed }),
  };
  return {
    status: 'done',
    data,
    inert: true,
    consent: 'asked',
    update: { log: { values: logValues(facts) } },
  };
}

/**
 * The view of a tool that is not a `moduleTool` but asks on the card (a tool written before the module layer): the
 * card of a call that asked, the tool's own view of a call that ran. The question is the same as the card says.
 */
export function viewOfCarded<C, D>(
  cardView: (facts: C, t: Translator, volatile: Volatile) => CardView,
  plain: (data: D, t: Translator) => string,
): (data: D | ConsentCardData<C>, t: Translator) => string {
  return (data, t) =>
    isConsentCard(data)
      ? renderConsentCard(data, cardView(data.card, t, data.volatile ?? {}), t)
      : plain(data, t);
}
