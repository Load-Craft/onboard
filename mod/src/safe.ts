/**
 * The mask for every text the mod shows or logs: one line (`inline`: breaks, escape sequences,
 * control and bidi characters go), what looks like a credential and every secret the caller
 * registered masked, cut to a length. A `SafeText` is made here and nowhere else.
 */

import { inline, oneLine } from '../../mcp/src/render/primitives.js';
import { maskText } from '../../mcp/src/security/traceMask.js';

declare const safeBrand: unique symbol;

/**
 * A text that went through the sieve: one line, no control character, cut to a length, a registered
 * secret masked. A plain `string` is not assignable to it; `safe()` and `sieve()` make one.
 */
export type SafeText = string & { readonly [safeBrand]: true };

/** The longest a text of each kind may run; a longer one is cut with an ellipsis. */
export const LIMIT = {
  default: 200,
  title: 160,
  label: 60,
  part: 80,
  line: 600,
  rowLabel: 40,
  rowValue: 120,
  summary: 160,
  full: 1_500,
  reason: 160,
  ask: 800,
  value: 120,
  param: 120,
  short: 24,
  badge: 40,
  chip: 24,
  cell: 60,
  name: 40,
} as const;

/** Makes a `SafeText` of any string: one line, masked, cut to `max` characters. */
export interface Sieve {
  readonly text: (raw: string, max?: number) => SafeText;
}

// The one place a string becomes a SafeText: it has been through `oneLine`, the masks and `inline`.
const branded = (clean: string): SafeText => clean as SafeText;

/**
 * The sieve. `mask` is the caller's own masking (the registered secrets of a session, for example
 * `Masker.text`); it sees the text on one line and runs first. Then the shape mask of the server
 * (`maskText`: a credential after its name, a token, an address with a password) hides what no one
 * registered, so a text is masked here exactly as the server masks the text it hands the model.
 * The masks read the text first as it came (the order the server uses: it masks, a view puts the
 * text on one line after) and then on one line, where a value that a control character cut in two
 * is whole again; a control or an escape sequence never decides what the shapes can see.
 */
export function sieve(mask: (text: string) => string = (text) => text): Sieve {
  return {
    text: (raw, max = LIMIT.default) => {
      const first = maskText(mask(raw)).text;
      return branded(inline(maskText(mask(oneLine(first))).text, max));
    },
  };
}

/** The sieve with no registered secrets: the shape mask of the server only. */
export const safe: Sieve['text'] = sieve().text;
