// A slot of new identities (the backend's verdict `fresh`: a sign-up creates each account) reads
// only rows LoadCraft generated from a recipe. The backend withholds every other dataset from it,
// an uploaded CSV file included: a file carries no recipe, so it counts as accounts that already
// exist, and every user after the first would be refused (`_identity_option_mismatch` with
// `is_recipe_fabricated_credentials`). A file is therefore never a way on for such a slot; the
// words of the way on are in render/freshWayOn.ts.

import { inline } from '../../render/primitives.js';
import { targetKeyColumns } from '../../render/freshWayOn.js';

/**
 * The backend's sentences when a generation left columns empty: `… N empty values in column 'x'`,
 * and `… left ['x', 'y'] empty` for columns it never makes up.
 */
const EMPTY_COLUMN = /empty values in column '([^']+)'/gu;
const LEFT_EMPTY = /left \[([^\]]*)\] empty/gu;
const QUOTED = /'([^']+)'/gu;

/**
 * The columns a generation of the slot cannot make: those its refusal names as empty (only columns
 * of the slot, so nothing else of the backend's sentence is repeated), else the target keys of the
 * slot. Empty when neither names one.
 */
export function blockedColumns(detail: string | undefined, columns: readonly string[]): string[] {
  const text = detail ?? '';
  const named = [
    ...[...text.matchAll(EMPTY_COLUMN)].map((match) => match[1] ?? ''),
    ...[...text.matchAll(LEFT_EMPTY)].flatMap((match) =>
      [...(match[1] ?? '').matchAll(QUOTED)].map((inner) => inner[1] ?? ''),
    ),
  ].filter((column) => columns.includes(column));
  const blocked = named.length > 0 ? named : targetKeyColumns(columns);
  return [...new Set(blocked)].map((column) => inline(column));
}
