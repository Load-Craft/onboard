// Helpers of the state file that several modules share: the keys of the cache sections, the module of each
// long-operation kind, the row an operation has in its process (with its payload) and an empty process.
// Keys of the cache sections never start with `@`; a key that does is stored with that character percent-encoded.
import * as z from 'zod';
import { Process, MODULES, NEW_KEY } from './processState.js';

/** The key a cache section stores `key` under: a leading `@` (forbidden by the schema) or `%` is percent-encoded. */
export const encodeKey = (key: string): string =>
  key.startsWith('@') ? `%40${key.slice(1)}` : key.startsWith('%') ? `%25${key.slice(1)}` : key;
/** The reverse of `encodeKey`. */
export const decodeKey = (stored: string): string =>
  stored.startsWith('%40')
    ? `@${stored.slice(3)}`
    : stored.startsWith('%25')
      ? `%${stored.slice(3)}`
      : stored;

/** The module a long operation belongs to, for each kind of long operation. */
export const OPERATION_MODULE = {
  setup_analysis: 'project',
  refine: 'flows',
  batch_generation: 'flows',
  flow_generation: 'flows',
  har_generation: 'flows',
  har_split: 'flows',
  record_run: 'flows',
  scenario_generation: 'scenario',
  self_check: 'scenario',
  test_run: 'run',
  analysis: 'results',
  account_provision: 'data',
  drift_check: 'scenario',
  test_types_generation: 'functional',
  functional_run: 'functional',
  payload_generation: 'functional',
  dataset_generation: 'data',
} as const satisfies Record<string, (typeof MODULES)[number]>;

const entrySchema = z.object({ savedAt: z.number(), value: z.unknown() });
const operationValue = z.object({
  kind: z.string(),
  id: z.string(),
  startedAt: z.number(),
  saved: z.unknown().optional(),
});
type Row = Process['operations'][number];

/** ISO time of a millisecond stamp; undefined for one a Date cannot show. */
export function isoOf(ms: number): string | undefined {
  return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString() : undefined;
}

export function isKnownKind(kind: string): kind is keyof typeof OPERATION_MODULE {
  return Object.hasOwn(OPERATION_MODULE, kind);
}

/** True for a key of the form `<kind>:<id>` of a kind the plugin knows: the operations section takes these only. */
export const isHandleKey = (key: string): boolean => {
  const at = key.indexOf(':');
  return at > 0 && isKnownKind(key.slice(0, at)) && key.length <= 160;
};

/**
 * The row of the process for an operation entry `{ savedAt, value: { kind, id, startedAt, saved } }`: `saved`
 * is the payload of the row. Undefined for a key that is not a handle of a known kind.
 */
export function operationRow(handle: string, entry: unknown, tool?: string): Row | undefined {
  const parsed = entrySchema.safeParse(entry);
  if (!parsed.success) return undefined;
  const value = operationValue.safeParse(parsed.data.value);
  if (!value.success) return undefined;
  const { kind, id, startedAt, saved } = value.data;
  if (!isKnownKind(kind) || handle !== `${kind}:${id}` || handle.length > 160) return undefined;
  const started = isoOf(startedAt);
  const stamped = isoOf(parsed.data.savedAt);
  if (started === undefined || stamped === undefined) return undefined;
  return {
    handle,
    kind,
    module: OPERATION_MODULE[kind],
    tool: (tool ?? kind).slice(0, 64),
    status: 'running',
    started_at: started,
    updated_at: stamped,
    ...(saved === undefined ? {} : { payload: saved }),
  };
}

/** The operation entry a row stands for (the shape tools read from the `operations` section); undefined for an unknown kind. */
export function entryOfRow(row: Row): { savedAt: number; value: unknown } | undefined {
  const at = row.handle.indexOf(':');
  const kind = row.handle.slice(0, at);
  const started = Date.parse(row.started_at);
  if (at < 0 || !isKnownKind(kind) || Number.isNaN(started)) return undefined;
  return {
    savedAt: Date.parse(row.updated_at),
    value: {
      kind,
      id: row.handle.slice(at + 1),
      startedAt: started,
      ...(row.payload === undefined ? {} : { saved: row.payload }),
    },
  };
}

/** A process with nothing in it yet, under a key of State (`_new` or a project id). */
export function newProcess(key: string, now: string): Process {
  return Process.parse({
    rev: 0,
    updated_at: now,
    step: 'project',
    ids: key === NEW_KEY ? {} : { project_id: key },
    steps: Object.fromEntries(MODULES.map((module) => [module, {}])),
  });
}
