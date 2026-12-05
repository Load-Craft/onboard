/**
 * The phrases the panel puts in the prompt: a fixed sentence per action, with the one or two words it
 * needs (a name, a run handle). The person reads the phrase, may change it and sends it; the model then
 * calls the tool and the consent of the tool is asked as for any call of the model. Nothing here sends,
 * and a phrase carries no value but a name and a handle.
 *
 * A name goes through the sieve (one line, masked, cut) and loses the quotes that would close it; a
 * handle must be exactly the handle of a run (`e-` and eight hex digits). A word that does not qualify
 * makes no phrase. Pure: no `$`.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { isRunHandle } from '../data/lists.js';
import { LIMIT, safe } from '../safe.js';

/** The kinds of phrase and the word each one takes. The sentences are `panel.phrase.<kind>` of the dictionary. */
export const PHRASES = {
  rerunSaved: 'name',
  rerunRun: 'handle',
  selfCheck: 'name',
  baseline: 'handle',
  checkEnv: 'name',
  compare: 'handle',
  rebuildFlow: 'name',
  showFlow: 'name',
  bindData: 'name',
  rebuildScenario: 'name',
  generateData: 'name',
  showDataset: 'name',
  runProfile: 'name',
  defaultProfile: 'name',
  runSaved: 'name',
  pauseSaved: 'name',
  resumeSaved: 'name',
} as const;

export type PhraseKind = keyof typeof PHRASES;

/** The longest name a phrase carries; a longer one is cut by the sieve. */
export const NAME_LIMIT = LIMIT.line / 6;
const QUOTES = /[„”“"`]/gu;

/** A name as it may stand between quotes: sieved, and with none of the quote marks that close it. */
export function plainName(raw: string): string {
  return safe(raw, NAME_LIMIT).replace(QUOTES, "'").trim();
}

/** The sentence for `kind`, or `undefined` when the word it needs is missing or is not what it must be. */
export function phrase(
  t: Translator,
  kind: PhraseKind,
  words: Readonly<Record<string, unknown>>,
): string | undefined {
  const need = Object.hasOwn(PHRASES, kind) ? PHRASES[kind] : undefined;
  if (need === undefined) return undefined;
  const given = words[need];
  if (typeof given !== 'string') return undefined;
  if (need === 'handle') {
    return isRunHandle(given) ? t(`panel.phrase.${kind}`, { handle: given }) : undefined;
  }
  const name = plainName(given);
  return name === '' ? undefined : t(`panel.phrase.${kind}`, { name });
}
