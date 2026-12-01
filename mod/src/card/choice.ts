/**
 * The helpers of a list to choose from (`ChoiceBlock` with an `id`): which block a name or a button
 * belongs to, how many rows show at a time, how many pages there are. Pure; the deck keeps the marks
 * and the page (deck.ts), the view draws them (view.ts), a press changes them (actions.ts).
 */

import {
  NARROW_WINDOW,
  type ButtonSpec,
  type CardSpec,
  type ChoiceBlock,
  type ChoiceItem,
  type SafeText,
} from './types.js';

/** The width under which a card shows `NARROW_WINDOW` rows at most. */
const NARROW_UNDER = 60;

/** The list of the card named `id`. */
export function choiceOf(card: CardSpec, id: string): ChoiceBlock | undefined {
  return card.body.find(
    (block): block is ChoiceBlock => block.kind === 'choice' && block.id === id,
  );
}

/** The row whose button has the id `button`, with the list it stands in. */
export function rowOf(
  card: CardSpec,
  button: string,
): { readonly block: ChoiceBlock; readonly item: ChoiceItem } | undefined {
  for (const block of card.body) {
    if (block.kind !== 'choice') continue;
    const item = block.items.find((row) => row.button.id === button);
    if (item !== undefined) return { block, item };
  }
  return undefined;
}

/** Rows of the list shown at a time at `width` columns. */
export function windowOf(block: ChoiceBlock, width: number): number {
  const wanted = Math.max(1, block.window ?? block.items.length);
  return width < NARROW_UNDER ? Math.min(wanted, NARROW_WINDOW) : wanted;
}

/** Pages the list has at `width` columns (at least 1). */
export const pagesOf = (block: ChoiceBlock, width: number): number =>
  Math.max(1, Math.ceil(block.items.length / windowOf(block, width)));

/** The page that is drawn: the one kept, held between the first and the last. */
export const clampPage = (block: ChoiceBlock, width: number, page: number): number =>
  Math.min(Math.max(0, Math.trunc(page)), pagesOf(block, width) - 1);

/** The rows of the page. */
export function rowsOnPage(block: ChoiceBlock, width: number, page: number): readonly ChoiceItem[] {
  const size = windowOf(block, width);
  const at = clampPage(block, width, page) * size;
  return block.items.slice(at, at + size);
}

/** The keys of the marked rows that the list still has, in the order they were marked. */
export function liveMarks(block: ChoiceBlock, marked: readonly string[] | undefined): string[] {
  const keys = new Set(block.items.flatMap((item) => (item.key === undefined ? [] : [item.key])));
  return [...new Set(marked ?? [])].filter((key) => keys.has(key));
}

/**
 * Why a button that sends the marks of a list is off for `count` marks: nothing marked gives `need`; with
 * `exactly` set, fewer marks give `needMore` and more give `needFewer` (each falls back to `need`).
 * `undefined` when the button may be pressed.
 */
export function whyRequires(
  requires: NonNullable<ButtonSpec['requires']>,
  count: number,
): SafeText | undefined {
  if (count === 0) return requires.need;
  if (requires.exactly === undefined || count === requires.exactly) return undefined;
  return (count < requires.exactly ? requires.needMore : requires.needFewer) ?? requires.need;
}
