/**
 * The alarm of the band: the server cannot be reached or does not let the user in. It outranks every
 * other mode and says one thing, the cause, and one piece of advice. Only fixed words of the plugin
 * are drawn (the code picks them): nothing the server wrote reaches the row. Pure: no `$`, no
 * clock, no exception.
 *
 * The row gives way from the right by this order: the title, the advice, the project and the
 * environment (but for the mark of a protected one, which never goes),
 * the long cause for its short form. The cross and the cause are never cut by the drawing; at the
 * narrowest width the Text cuts the row at its right edge.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { bandTexts, type Locale } from '../i18n.js';
import type { ModState } from '../state/types.js';
import type { Tree } from '../view/band.js';
import { GAP, guardMark, head, rowOf, widthOf, type Piece, type Style } from './head.js';
import type { Mode } from './mode.js';

const MARK = '✗';
const ALARM: Style = { color: 'error', weight: 'bold' };
const HINT: Style = { color: 'inactive' };

interface Words {
  /** Key of the long cause and of its short form (`<key>.short`), and of the advice (`<key>.advice`). */
  readonly key: string;
  readonly params?: Readonly<Record<string, string | number>>;
}

/** What each code of the alarm says; a code with no entry (failed reads that named none) is the network. */
const WORDS: Readonly<Record<string, Words>> = {
  unauthorized: { key: 'band.alert.unauthorized' },
  forbidden: { key: 'band.alert.forbidden' },
  network_error: { key: 'band.alert.network' },
  timeout: { key: 'band.alert.network' },
  unavailable: { key: 'band.alert.unavailable', params: { status: 503 } },
  bad_gateway: { key: 'band.alert.unavailable', params: { status: 502 } },
  gateway_timeout: { key: 'band.alert.unavailable', params: { status: 504 } },
  backend_too_old: { key: 'band.alert.tooOld' },
};
const FALLBACK: Words = { key: 'band.alert.network' };

/** Keys that have no advice (`forbidden`: the cause is the whole message). */
const NO_ADVICE: ReadonlySet<string> = new Set(['band.alert.forbidden']);

/**
 * The key of the advice that goes with a code of the alarm (the long form of the alarm says it, and
 * so does the second row), or `undefined` where the cause says it all (`forbidden`). A code the band
 * has no words for, or none, is the network.
 */
export function alertAdviceKey(code: string | undefined): string | undefined {
  const words = (code === undefined ? undefined : WORDS[code]) ?? FALLBACK;
  return NO_ADVICE.has(words.key) ? undefined : `${words.key}.advice`;
}

interface Form {
  readonly title: boolean;
  readonly scope: boolean;
  readonly advice: boolean;
  readonly short: boolean;
}

const FORMS: readonly Form[] = [
  { title: true, scope: true, advice: true, short: false },
  { title: false, scope: true, advice: true, short: false },
  { title: false, scope: true, advice: false, short: false },
  { title: false, scope: false, advice: false, short: false },
  { title: false, scope: false, advice: false, short: true },
];

function pieces(state: ModState, words: Words, form: Form, t: Translator): Piece[] {
  const params = words.params ?? {};
  const scope: Piece[] = form.scope ? head(state, form.title) : guardMark(state);
  const cause = form.short ? t(`${words.key}.short`, params) : t(words.key, params);
  const row: Piece[] = [...scope];
  if (row.length > 0) row.push({ text: GAP, style: HINT });
  row.push({ text: `${MARK} ${cause}`, style: ALARM });
  if (form.advice && !NO_ADVICE.has(words.key)) {
    row.push({ text: ` · ${t(`${words.key}.advice`, params)}`, style: HINT });
  }
  return row;
}

/** The row of the alarm for `width` cells: the widest form that fits, else the narrowest. */
export function alertTree(
  mode: Extract<Mode, { kind: 'alert' }>,
  state: ModState,
  locale: Locale,
  width: number,
): Tree {
  const t = bandTexts(locale);
  const words = (mode.code === undefined ? undefined : WORDS[mode.code]) ?? FALLBACK;
  const drawn = FORMS.map((form) => pieces(state, words, form, t));
  const chosen = drawn.find((row) => widthOf(row) <= width) ?? drawn[drawn.length - 1] ?? [];
  return rowOf(chosen);
}
