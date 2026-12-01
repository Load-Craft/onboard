/**
 * The arguments of the read-only status calls the next panel makes to fill its lists: the first 20
 * flows, the first 20 runs, the outline of one flow. Pure, with no `$`. The call itself (`$.mcp.call`),
 * the gate and the order of the reads belong to the panel that uses it; nothing imports this yet, and
 * nothing here reads the server in the background (see facts.ts).
 */

import type { WantedRead } from './lists.js';

/** A list read again no sooner than this after the last read of it, whatever the state says. */
export const LIST_READ_GAP_MS = 2_000;

/** What `process_get_status` takes for a read: data only, marked as the mod's own, nothing that writes. */
export type ReadArgs = Readonly<Record<string, unknown>>;

export function readArgs(wanted: WantedRead): ReadArgs {
  switch (wanted.kind) {
    case 'flows':
      return { format: 'data', from_panel: true, detail: 'flows' };
    case 'runs':
      return { format: 'data', from_panel: true, detail: 'runs' };
    case 'outline':
      return { format: 'data', from_panel: true, result: { kind: 'flow', id: wanted.flow } };
  }
}
