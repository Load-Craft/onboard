/**
 * Where the focus ring lands when it enters a section. The ring is the surface's own (arrows and Tab move
 * it over the rows, and the panel cannot tell the two apart); what the panel decides is that coming into
 * another section from outside it, from another section or from a tab, lands on that section's current
 * item, never on a row the ring happened to meet. Pure: no `$`.
 */

import { parseRowKey } from './shell.js';
import type { Section } from './place.js';

/**
 * The element the ring is to land on instead of `to`, or `undefined` when `to` stands: it is not a row,
 * it is in the section the ring was already in, or it is already the current item of its section.
 */
export function landingOf(
  from: string | undefined,
  to: string | undefined,
  currents: Readonly<Partial<Record<Section, string>>>,
): string | undefined {
  const target = to === undefined ? undefined : parseRowKey(to);
  if (target === undefined) return undefined;
  const before = from === undefined ? undefined : parseRowKey(from);
  if (before?.section === target.section) return undefined;
  const current = currents[target.section];
  return current === undefined || current === to ? undefined : current;
}
