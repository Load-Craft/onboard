/**
 * The generic states of a section, from what the panel knows of its data: not read yet (loading), the
 * read failed (the reason, one line), nothing in it (the sentence and the phrase of the section). A
 * section that has rows draws its own, so for it this says nothing. Pure: no `$`.
 */

import { LIMIT, safe } from '../safe.js';
import type { PanelData } from './data.js';
import type { Block } from './shell.js';

export interface EmptyWords {
  /** What a section says when it has nothing: one sentence. */
  readonly text: string;
  /** The phrase `i` puts in the prompt, if the section has one. */
  readonly phrase?: string;
}

/** The reason of a failed read as one clean line: a kind (`read`, `no_data`) or `code:<code>`, sieved. */
export function failureReason(why: string | undefined): string {
  return why === undefined || why === '' ? 'unknown' : safe(why, LIMIT.reason);
}

type StateFields = Pick<Block, 'state' | 'emptyText' | 'phrase' | 'reason'>;

export function stateOf(known: PanelData, empty: EmptyWords): StateFields | undefined {
  if (known.failed === true) return { state: 'error', reason: failureReason(known.why) };
  if (known.stamp === '') return { state: 'loading' };
  if (known.items.length === 0) {
    return {
      state: 'empty',
      emptyText: safe(empty.text, LIMIT.line),
      ...(empty.phrase === undefined ? {} : { phrase: safe(empty.phrase, LIMIT.line) }),
    };
  }
  return undefined;
}
