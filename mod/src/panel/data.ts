/**
 * What the panel keeps of a section in `$.state`: the same `Loaded` the lists use, with rows as plain
 * data. In memory only. The cells of a dataset never come here (they live in the module's own memory,
 * and never reach an atom, the store or the model), and neither does anything a person typed.
 */

import type { Json, Loaded } from '../data/facts.js';

/**
 * What a section keeps: the rows, and for the Runs section the series of the pair the list was read with
 * (`series`, plain data like the rows).
 */
export type PanelData = Loaded<Json> & { readonly series?: Json };

export const EMPTY_PANEL_DATA: PanelData = { stamp: '', items: [], more: 0 };

/** The data marked as built on something that changed: the next visit to the section reads it again. */
export function loadedStale<T>(known: Loaded<T>): Loaded<T> {
  return known.stale === true ? known : { ...known, stale: true };
}
