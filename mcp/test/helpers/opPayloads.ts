// The payloads of the operations of a state file, in the shape the `operations` section of the cache gives them:
// handle -> { savedAt, value: { kind, id, startedAt, saved } }. They live in the rows of the processes
// (`process[key].operations[i].payload`); an ended row has dropped its payload, so only running rows count.
import { OP_ENDED } from '../../src/workspace/processState.js';
import { entryOfRow } from '../../src/workspace/rows.js';

type Row = Parameters<typeof entryOfRow>[0];

export interface PayloadEntry {
  savedAt: string;
  value: { kind: string; id: string; startedAt: number; saved?: unknown };
}

/** `file` is the parsed state file (or its text). */
export function opPayloadsOf(file: unknown): Record<string, PayloadEntry> {
  const parsed = (typeof file === 'string' ? JSON.parse(file) : file) as {
    process?: Record<string, { operations?: Row[] }>;
  };
  const out: Record<string, PayloadEntry> = {};
  for (const p of Object.values(parsed.process ?? {})) {
    for (const row of p.operations ?? []) {
      if (OP_ENDED.has(row.status)) continue;
      const entry = entryOfRow(row);
      if (entry === undefined) continue;
      out[row.handle] = {
        savedAt: new Date(entry.savedAt).toISOString(),
        value: entry.value as PayloadEntry['value'],
      };
    }
  }
  return out;
}
