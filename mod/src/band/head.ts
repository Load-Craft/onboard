/**
 * The left part of a row of the band that outranks the others (the alarm, the decision): the title,
 * the project and the environment with the mark of a protected one, drawn as every other mode draws
 * them. Pure: no `$`, no clock, no exception.
 */

import type { ModState } from '../state/types.js';
import { ACCENT, type Tree } from '../view/band.js';
import { short } from '../view/tree.js';

export type Style = Readonly<Record<string, string | number | boolean>>;

/** A piece of the row: its text and how it is drawn. */
export interface Piece {
  readonly text: string;
  readonly style: Style;
}

const NAME_LIMIT = 32;
const PROTECTED_MARK = '⚠';
export const GAP = '  ';

export const TITLE: Style = { color: ACCENT, weight: 'bold' };
export const LABEL: Style = { color: 'inactive' };
export const GUARDED: Style = { color: 'error', weight: 'bold' };

export const size = (text: string): number => [...text].length;
export const widthOf = (pieces: readonly Piece[]): number =>
  pieces.reduce((sum, piece) => sum + size(piece.text), 0);

/** `LoadCraft · shop · perf ⚠` (the project and the environment only where the status has told them). */
export function head(state: ModState, title: boolean): Piece[] {
  const pieces: Piece[] = [];
  if (title) pieces.push({ text: 'LoadCraft', style: TITLE });
  const { project, environment } = state;
  if (project !== undefined) {
    if (pieces.length > 0) pieces.push({ text: ' · ', style: LABEL });
    pieces.push({ text: short(project.name, NAME_LIMIT), style: LABEL });
    if (environment !== undefined) {
      pieces.push({ text: ' · ', style: LABEL });
      const name = short(environment.name, NAME_LIMIT);
      pieces.push(
        environment.protected
          ? { text: `${PROTECTED_MARK} ${name}`, style: GUARDED }
          : { text: name, style: LABEL },
      );
    }
  }
  return pieces;
}

/**
 * The mark of a protected environment alone, for the forms of a row that have no room for the
 * project and the environment: the mark is the last thing a row gives up, so it is never dropped.
 */
export function guardMark(state: ModState): Piece[] {
  return state.environment?.protected === true ? [{ text: PROTECTED_MARK, style: GUARDED }] : [];
}

/** The pieces as a row that the Text cuts at its right edge and never wraps. */
export function rowOf(pieces: readonly Piece[]): Tree {
  return {
    type: 'Box',
    props: { flexDirection: 'row' },
    children: [
      {
        type: 'Text',
        props: { wrap: 'truncate-end' },
        children: pieces.map((piece) => ({
          type: 'Text' as const,
          props: piece.style,
          children: [piece.text],
        })),
      },
    ],
  };
}
