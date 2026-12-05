/**
 * The band while the user is asked: the one thing that waits for a human. The words say so in
 * yellow; the request the server wrote (`needs_user`) follows, masked, and is cut from its end. The
 * words "your decision" are never cut; the `+n` of what goes on behind is not either. Nothing here answers for the user or opens anything: the
 * decision is taken in the chat or in the question of the client. Pure: no `$`, no clock, no exception.
 */

import { bandTexts, type Locale } from '../i18n.js';
import { safe } from '../safe.js';
import type { ModState } from '../state/types.js';
import type { Tree } from '../view/band.js';
import { GAP, guardMark, head, rowOf, size, widthOf, type Piece, type Style } from './head.js';
import type { Mode } from './mode.js';

const MARK = '⏸';
const WAITING: Style = { color: 'warning', weight: 'bold' };
/** How much of the request a form must leave room for before it is taken over a narrower one. */
const MIN_REQUEST = 12;
/** The most of a request the band keeps, before the width cuts it. */
const REQUEST_LIMIT = 300;

interface Form {
  readonly title: boolean;
  readonly scope: boolean;
  readonly short: boolean;
}

const FORMS: readonly Form[] = [
  { title: true, scope: true, short: false },
  { title: false, scope: true, short: false },
  { title: false, scope: true, short: true },
  { title: false, scope: false, short: true },
];

/** The row of the decision for `width` cells. */
export function decisionTree(
  mode: Extract<Mode, { kind: 'decision' }>,
  state: ModState,
  locale: Locale,
  width: number,
): Tree {
  const t = bandTexts(locale);
  // What goes on behind the decision: `+n` at the end, which the request gives way to.
  const more = mode.more > 0 ? ` +${String(mode.more)}` : '';
  const columns = width - size(more);
  const request = mode.text === undefined ? '' : safe(mode.text, REQUEST_LIMIT);
  const fixed = (form: Form): Piece[] => {
    const scope = form.scope ? head(state, form.title) : guardMark(state);
    const words = t(form.short ? 'band.decision.short' : 'band.decision.long');
    return [
      ...scope,
      ...(scope.length > 0 ? [{ text: GAP, style: WAITING }] : []),
      { text: `${MARK} ${words}${request === '' ? '' : ': '}`, style: WAITING },
    ];
  };
  const room = (form: Form): number => columns - widthOf(fixed(form));
  const need = Math.min(size(request), MIN_REQUEST);
  const form = FORMS.find((candidate) => room(candidate) >= need) ?? FORMS[FORMS.length - 1];
  if (form === undefined) return rowOf([]);
  const pieces = fixed(form);
  if (request !== '') {
    const left = Math.max(room(form), MIN_REQUEST);
    pieces.push({ text: safe(request, left), style: WAITING });
  }
  if (more !== '') pieces.push({ text: more, style: { dimColor: true } });
  return rowOf(pieces);
}
