// The way on for a slot of new identities (the backend's verdict `fresh`: a sign-up creates each
// account) whose rows LoadCraft cannot make. Such a slot reads only rows LoadCraft generated, never a
// file (tools/data/freshSlot.ts), so the way on never names one.
//
// A column named `target_key_<scheme>` is the key of a security scheme of the API documentation the
// generation puts into the slot next to the sign-up (backend `_companion_slot`). The run reads its
// header from the run environment's fixed header first, and a column the environment supplies is
// not needed from the data (backend karta #1824); a regeneration of the scenario keeps the column.

import type { Translator } from '../context.js';

/** The backend's prefix of the column of a target application's key (`TARGET_KEY_SLOT_PREFIX`). */
export const TARGET_KEY_PREFIX = 'target_key_';

/** The columns of a target application's key among `columns`. */
export const targetKeyColumns = (columns: readonly string[]): string[] =>
  columns.filter((column) => column.startsWith(TARGET_KEY_PREFIX));

/** The words of the way on, from the columns the generation cannot make (shown as they are given). */
export function freshWayOn(t: Translator, blocked: readonly string[]): string {
  const keys = targetKeyColumns(blocked);
  if (keys.length > 0) return t('data.fresh.way.key', { keys: keys.join(', ') });
  if (blocked.length > 0) return t('data.fresh.way.columns', { columns: blocked.join(', ') });
  return t('data.fresh.way.none');
}
