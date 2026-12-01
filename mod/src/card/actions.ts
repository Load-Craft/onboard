/**
 * What a press of a button does, as one function over an injected host (no `$` here: the gallery,
 * and later the mod, hand in the effects). The flow:
 *
 * 1. a button that is missing, disabled or already running does nothing (a disabled one says why);
 * 2. the button is marked busy (the card draws "label …", dim) and the action runs;
 * 3. the result is a changed card (the function answers a card; the same key updates it) or a short
 *    toast; a failure is a toast too, never a silence;
 * 4. busy is cleared and one line is written to the journal, whatever happened.
 *
 * `ask` is a FIXED text for Claude that says it is a question and never a consent. A `custom`
 * action names a function the host registered; the card holds the name and plain params only.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { choiceOf, clampPage, rowOf, rowsOnPage, whyRequires } from './choice.js';
import {
  EMPTY_DECK,
  clearBusy,
  dismiss,
  isBusy,
  markBusy,
  markKeys,
  marksOf,
  navigate,
  pageOf,
  record,
  snooze,
  toggleExpanded,
  toggleMark,
  upsert,
  withPage,
  type Deck,
} from './deck.js';
import { LIMIT, NOT_CONSENT, safe } from './safe.js';
import {
  allButtons,
  BUILTIN,
  CHOICE_KINDS,
  CHOICE_MARK,
  CHOICE_MARK_ALL,
  isBuiltin,
  type ActionSpec,
  type CardSpec,
  type PaneTab,
  type Params,
  type SafeText,
} from './types.js';

export { NOT_CONSENT };

/** A fixed question for Claude: `text` and the sentence that says it is not a consent. */
export function ask(text: SafeText): ActionSpec {
  if (text.includes(NOT_CONSENT)) return { kind: 'ask', text };
  const room = LIMIT.ask - NOT_CONSENT.length - 1;
  return { kind: 'ask', text: safe(`${safe(text, room)} ${NOT_CONSENT}`, LIMIT.ask) };
}

/** What an action leaves behind: a short toast, a card (the same key updates it), or nothing. */
export interface Outcome {
  readonly toast?: SafeText;
  readonly card?: CardSpec;
}

/**
 * A function the host registers by name; the card holds the name and these params. `marks` gives the keys
 * marked in a list of the card (in the order they were marked), as they are when the button is pressed.
 */
export type Custom = (
  params: Params,
  context: {
    readonly now: number;
    readonly card: CardSpec;
    readonly marks: (choice: string) => readonly string[];
  },
) => Promise<Outcome | undefined>;

/** The effects of the actions. Each may answer a short text for a toast; a rejection is a failure. */
export interface Effects {
  readonly ask: (text: SafeText) => Promise<SafeText | undefined>;
  readonly pane: (tab: PaneTab) => Promise<SafeText | undefined>;
  readonly command: (name: string, args: SafeText | undefined) => Promise<SafeText | undefined>;
  /** Whether the surface took the value. */
  readonly copy: (value: SafeText) => Promise<boolean>;
  readonly custom: Readonly<Record<string, Custom>>;
}

/** What a press needs from its surroundings. */
export interface PressHost {
  readonly read: () => Promise<Deck>;
  /** Reads, changes and writes the deck as one step (the mod's `update($, atom, change)`). */
  readonly update: (change: (deck: Deck) => Deck) => Promise<Deck>;
  readonly now: () => number;
  readonly toast: (text: SafeText) => void;
  readonly t: Translator;
  readonly effects: Effects;
  /** Columns the card is drawn in: how many rows of a list show at a time depends on it; absent: 80. */
  readonly width?: number;
}

/** Columns a card is taken to be drawn in when the host does not say. */
const DEFAULT_WIDTH = 80;

export type PressResult = 'done' | 'failed' | 'refused' | 'busy' | 'missing';

/** A deck of one in memory, for a card that is a record (a row of the conversation) and has no store. */
export function localDeck(initial: Deck = EMPTY_DECK): Pick<PressHost, 'read' | 'update'> {
  let deck = initial;
  return {
    read: () => Promise.resolve(deck),
    update: (change) => {
      deck = change(deck);
      return Promise.resolve(deck);
    },
  };
}

/** `@page:<list>:<by>`: the list and the step of a button that turns a page. */
function pageStep(id: string): { readonly choice: string; readonly by: -1 | 1 } | undefined {
  const [head, choice, by] = id.split(':');
  if (head !== '@page' || choice === undefined || (by !== '-1' && by !== '1')) return undefined;
  return { choice, by: by === '1' ? 1 : -1 };
}

function builtin(deck: Deck, card: CardSpec, id: string, now: number, width: number): Deck {
  const step = pageStep(id);
  if (step !== undefined) {
    const block = choiceOf(card, step.choice);
    if (block === undefined) return deck;
    const page = clampPage(block, width, pageOf(deck, card.key, step.choice) + step.by);
    return withPage(deck, card.key, step.choice, page);
  }
  return builtinOf(deck, card.key, id, now);
}

function builtinOf(deck: Deck, card: string, id: string, now: number): Deck {
  switch (id) {
    case BUILTIN.prev:
      return navigate(deck, now, -1);
    case BUILTIN.next:
      return navigate(deck, now, 1);
    case BUILTIN.more:
      return toggleExpanded(deck, card);
    default:
      return deck;
  }
}

async function perform(
  host: PressHost,
  card: CardSpec,
  action: ActionSpec,
  deck: Deck,
): Promise<Outcome> {
  const { effects, t } = host;
  switch (action.kind) {
    case 'ask': {
      // A question only: refuse a text that does not say so, whoever wrote the card.
      if (!action.text.includes(NOT_CONSENT))
        throw new Error('an ask must say it is not a consent');
      const toast = await effects.ask(action.text);
      return toast === undefined ? {} : { toast };
    }
    case 'pane': {
      const toast = await effects.pane(action.tab);
      return toast === undefined ? {} : { toast };
    }
    case 'command': {
      const toast = await effects.command(action.name, action.args);
      return toast === undefined ? {} : { toast };
    }
    case 'copy':
      return {
        toast: safe(
          (await effects.copy(action.value))
            ? t('card.ui.result.copied', { value: action.value })
            : t('card.ui.result.copyFailed'),
          LIMIT.reason,
        ),
      };
    case 'snooze':
      return { toast: safe(t.plural('card.ui.result.snoozed', action.minutes), LIMIT.reason) };
    case 'expand':
    case 'dismiss':
      return {};
    case 'custom': {
      const run = Object.hasOwn(effects.custom, action.name)
        ? effects.custom[action.name]
        : undefined;
      if (run === undefined) throw new Error(t('card.ui.result.noFunction', { name: action.name }));
      return (
        (await run(action.params, {
          now: host.now(),
          card,
          marks: (choice) => marksOf(deck, card, choice),
        })) ?? {}
      );
    }
  }
}

/** The deck after the action succeeded: the card closed, hidden for a while, or opened. */
function applied(deck: Deck, card: string, action: ActionSpec, now: number): Deck {
  switch (action.kind) {
    case 'expand':
      return toggleExpanded(deck, card);
    case 'dismiss':
      return dismiss(deck, card);
    case 'snooze':
      return snooze(deck, card, action.minutes, now);
    default:
      return deck;
  }
}

/** The name of the list a mark function acts on: a parameter of the button, and a list the card has. */
function listOf(card: CardSpec, params: Params): string | undefined {
  const choice = params['choice'];
  return typeof choice === 'string' && choiceOf(card, choice) !== undefined ? choice : undefined;
}

/** A press on a row of a marked list: its mark turns on or off; over the limit it says so and does nothing. */
async function marking(
  host: PressHost,
  deck: Deck,
  card: CardSpec,
  buttonId: string,
  params: Params,
): Promise<PressResult> {
  const choice = listOf(card, params);
  const row = rowOf(card, buttonId);
  const key = row?.item.key;
  const line = `${card.key}/${buttonId}: mark`;
  if (choice === undefined || row === undefined || key === undefined || row.block.id !== choice) {
    await host.update((d) => record(d, `${line} → refused (no such row)`));
    return 'refused';
  }
  const made = toggleMark(deck, card, choice, key);
  if (made.limit) {
    host.toast(
      row.block.limitNote ??
        safe(host.t('card.choice.limit', { limit: row.block.max ?? 0 }), LIMIT.reason),
    );
  }
  await host.update((d) => {
    const next = made.limit ? d : toggleMark(d, card, choice, key).deck;
    return record(next, `${line} → ${made.limit ? 'refused (limit)' : 'ok'}`);
  });
  return made.limit ? 'refused' : 'done';
}

/** "Mark what is shown": the rows of the page that is drawn, up to the limit. */
async function markingShown(
  host: PressHost,
  deck: Deck,
  card: CardSpec,
  buttonId: string,
  params: Params,
): Promise<PressResult> {
  const choice = listOf(card, params);
  const block = choice === undefined ? undefined : choiceOf(card, choice);
  const line = `${card.key}/${buttonId}: mark shown`;
  if (choice === undefined || block === undefined) {
    await host.update((d) => record(d, `${line} → refused (no such list)`));
    return 'refused';
  }
  const width = host.width ?? DEFAULT_WIDTH;
  const keys = rowsOnPage(block, width, pageOf(deck, card.key, choice)).flatMap((item) =>
    item.key === undefined ? [] : [item.key],
  );
  const made = markKeys(deck, card, choice, keys);
  if (made.limit)
    host.toast(safe(host.t('card.choice.limit', { limit: block.max ?? 0 }), LIMIT.reason));
  await host.update((d) => record(markKeys(d, card, choice, keys).deck, `${line} → ok`));
  return 'done';
}

/**
 * The button `buttonId` of the card `cardKey` was pressed. Resolves when the action has settled;
 * never rejects (a failure is a toast and a line of the journal).
 */
export async function press(
  host: PressHost,
  cardKey: string,
  buttonId: string,
): Promise<PressResult> {
  const deck = await host.read();
  const card = deck.cards.find((item) => item.key === cardKey);
  const note = (line: string): Promise<Deck> =>
    host.update((d) => record(d, `${cardKey}/${buttonId}: ${line}`));
  if (card === undefined) {
    await note('missing → refused (no such card)');
    return 'missing';
  }
  if (isBuiltin(buttonId)) {
    await host.update((d) =>
      record(
        builtin(d, card, buttonId, host.now(), host.width ?? DEFAULT_WIDTH),
        `${cardKey}/${buttonId}: builtin → ok`,
      ),
    );
    return 'done';
  }
  const spec = allButtons(card).find((item) => item.id === buttonId);
  if (spec === undefined) {
    await note('missing → refused (no such button)');
    return 'missing';
  }
  const kind = spec.action.kind;
  if (spec.disabled !== undefined) {
    host.toast(spec.disabled.reason);
    await note(`${kind} → refused (disabled)`);
    return 'refused';
  }
  const missing =
    spec.requires === undefined
      ? undefined
      : whyRequires(spec.requires, marksOf(deck, card, spec.requires.choice).length);
  if (missing !== undefined) {
    host.toast(missing);
    await note(`${kind} → refused (marks)`);
    return 'refused';
  }
  if (spec.action.kind === 'custom' && spec.action.name === CHOICE_MARK) {
    return marking(host, deck, card, buttonId, spec.action.params);
  }
  if (spec.action.kind === 'custom' && spec.action.name === CHOICE_MARK_ALL) {
    return markingShown(host, deck, card, buttonId, spec.action.params);
  }
  let started = false;
  await host.update((d) => {
    // While one button of a card runs the others of it wait.
    if (isBusy(d, cardKey, buttonId) || d.busy.some((item) => item.card === cardKey)) return d;
    started = true;
    return markBusy(d, cardKey, buttonId);
  });
  if (!started) {
    await note(`${kind} → refused (busy)`);
    return 'busy';
  }

  let outcome: Outcome = {};
  let failure: string | undefined;
  try {
    outcome = await perform(host, card, spec.action, deck);
  } catch (error) {
    failure = safe(error instanceof Error ? error.message : String(error), LIMIT.reason);
  }
  const toast =
    failure === undefined
      ? outcome.toast
      : safe(host.t('card.ui.result.failed', { reason: failure }), LIMIT.reason);
  await host.update((d) => {
    let next = clearBusy(d, cardKey, buttonId);
    if (failure === undefined) {
      next = applied(next, cardKey, spec.action, host.now());
      if (outcome.card !== undefined) next = upsert(next, outcome.card);
      // A choice closes the card once it succeeded, the next card comes forward; a changed card
      // answers instead of closing, `keepOpen` keeps it.
      else if (
        CHOICE_KINDS.has(kind) &&
        !('keepOpen' in spec.action && spec.action.keepOpen === true)
      ) {
        next = dismiss(next, cardKey);
      }
    }
    return record(
      next,
      `${cardKey}/${buttonId}: ${kind} → ${failure === undefined ? 'ok' : `failed (${failure})`}`,
    );
  });
  if (toast !== undefined) host.toast(toast);
  return failure === undefined ? 'done' : 'failed';
}
