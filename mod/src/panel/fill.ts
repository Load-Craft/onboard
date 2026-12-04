/**
 * Putting a phrase in the prompt, as decisions: whether the box may take it and what the footer tells
 * the person afterwards. The panel only fills; the person reads, may edit and sends. Pure: no `$`.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { LIMIT, safe } from '../safe.js';

/** The prompt box as `$.prompt.read()` gives it (the part this reads). */
export interface Draft {
  readonly text: string;
}

/** A phrase never writes over what the person has typed. */
export function fillPlan(draft: Draft): { readonly fill: boolean } {
  return { fill: draft.text.trim() === '' };
}

export type FillOutcome =
  | { readonly kind: 'filled' }
  /** The box holds a draft. */
  | { readonly kind: 'draft'; readonly phrase: string }
  /** The box did not take the text (`isFilled: false`, as when a dialog holds the keys). */
  | { readonly kind: 'refused'; readonly phrase: string };

/** What the footer says after a fill; a draft or a refusal keeps the phrase in view to retype. */
export function fillNotice(t: Translator, outcome: FillOutcome): string {
  if (outcome.kind === 'filled') return t('panel.fill.done');
  return t('panel.fill.draft', { phrase: safe(outcome.phrase, LIMIT.line) });
}
