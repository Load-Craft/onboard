import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { ToolError } from '../errors.js';
import type { Logger } from '../log.js';
import type { SecretScope } from '../secret.js';
import { systemClock, type Clock } from '../ops/clock.js';
import {
  decodeKey,
  encodeKey,
  isHandleKey,
  entryOfRow,
  isoOf,
  newProcess,
  operationRow,
} from './rows.js';
import { resolveInside } from './paths.js';
import { processKey } from './processKey.js';
import { LIMITS, OP_ENDED, State } from './processState.js';
import { createProcessStore, type ProcessUpdateInput, type StateChange } from './reducer.js';
import * as z from 'zod';

export { ensureStateDir, writeFileAtomic } from './stateFile.js';

/** Version of the state file the cache reads and writes (the process state of the tool catalog). */
export const STATE_SCHEMA_VERSION = 4;

/**
 * The sections of the cache as tools name them. `suggestions`, `harSessions`, `drafts`, `accountSeries`, `runLoads` and
 * `selfCheckViews` are sections of the state file; `operations` is the payload of the rows of the processes (the data
 * `process_wait` resumes from, `operations[i].payload`) and takes handles only. `accountSeries` holds the series of account
 * provisioning between calls, keyed by the dataset.
 */
export const SECTIONS = [
  'suggestions',
  'harSessions',
  'drafts',
  'accountSeries',
  'operations',
  'runLoads',
  'selfCheckViews',
] as const;
export type Section = (typeof SECTIONS)[number];

export interface CacheEntry {
  savedAt: number;
  value: unknown;
}

export interface WriteOptions {
  /** For a write that may be skipped (a progress bar): waits briefly for the file lock, then fails with state_locked. */
  quick?: boolean;
}

/** The row of an operation gets the progress of its bar at most this often (each change raises its rev). */
export const MIN_ROW_PROGRESS_MS = 1000;

/** What a progress bar of a running call shows. */
export interface BarProgress {
  /** The tool of the call. */
  tool: string;
  /** The operation the call follows, once it names one. */
  handle?: string;
  stage: string;
  percent?: number;
  /** A counter like `2/3`. */
  counter?: string;
  /** When the call started, in milliseconds. */
  startedAt: number;
}

/** A bar as the state file holds it: one per running call. */
export interface ProgressRow extends BarProgress {
  /** The id of the call. */
  key: string;
  updatedAt: number;
  /** The operations the call already ended; their rows say `running` until the call ends. */
  ended?: string[];
}

export interface StateCache {
  get(section: Section, key: string): CacheEntry | undefined;
  /** Writes through the state reducer, under the file lock; resolves when the file is saved. */
  set(section: Section, key: string, value: unknown, options?: WriteOptions): Promise<void>;
  delete(section: Section, key: string, options?: WriteOptions): Promise<void>;
  /**
   * Changes one entry from what the file holds at the moment of the write: `change` gets the value the entry has
   * under the file lock (`undefined` when it has none or it is past its time to live) and answers the new value
   * (`undefined` removes the entry). Unlike `get` then `set`, a write another call made in between is seen, never
   * lost; `change` may run twice (a second writer) and must decide the same. Not for `operations`.
   */
  update(
    section: Exclude<Section, 'operations'>,
    key: string,
    change: (current: unknown) => unknown,
    options?: WriteOptions,
  ): Promise<void>;
  /** Entries of one section as `[key, entry]` pairs, in the order of the state file. */
  entries(section: Section): [string, CacheEntry][];
  /** Removes entries saved more than `maxAgeMs` ago; returns how many were removed. */
  prune(maxAgeMs: number): Promise<number>;
  /**
   * Sets the bar of a running call (`callProgress`). When the call follows an operation that has a row, the
   * row's `progress` is updated in the same write, at most once a second. The operations this call ended
   * (`endOperation`) are written with the bar (`callEnded`): their rows still say `running`, because the
   * end of an operation is written with the log entry of the call, and a reader must not take them for
   * operations nobody follows.
   */
  setProgress(call: string, bar: BarProgress, options?: WriteOptions): Promise<void>;
  /** Removes the bar of a call that ended. */
  deleteProgress(call: string, options?: WriteOptions): Promise<void>;
  /** The bar of every running call the file holds. */
  progressRows(): ProgressRow[];
  /** The rows of the operations that run (`running` or `waiting_user`), in every process of the file. */
  runningOperations(): OperationRow[];
  /** The rows of the operations that ended (`done`, `failed`, `cancelled`, `lost`), in every process. */
  finishedOperations(): OperationRow[];
  /**
   * The process of this workspace (the one the log of a call writes to) as the file holds it; a read
   * only: a tool changes the process through the `update` of its outcome.
   */
  process(): State['process'][string] | undefined;
  /** The `revision` of the state file: how many writes it has had; 0 for a file that was never written. */
  revision(): number;
  /** The `epoch` of the state file: its id, made when the file was created; undefined until the first write. */
  epoch(): string | undefined;
  /**
   * A digest of what the state file holds besides the progress: without the bars of the calls (`callProgress`,
   * `callEnded`), the progress and the time of change of the operation rows, the views of a running self-check
   * (`selfCheckViews`), the counters of a write (`revision`, a process's `rev` and `updated_at`). Two files with the
   * same digest differ only in progress, which is all a write of `setProgress` or of a self-check view changes.
   */
  contentDigest(): string;
  /**
   * One reading of the state file for a reader that needs several of its parts together (an observation of
   * `process_watch`): the readers below answer from that one read, so the revision, the operations, the bars and the
   * digest belong to the same file, and the file is parsed once.
   */
  snapshot(): StateView;
  /**
   * Notes the end of an operation: its row as it ends (`done`, `failed`, `cancelled`, `lost`). From then on
   * this call no longer sees the operation in the `operations` section, and the registry writes the row
   * with the log entry of the call, in one write that also drops the payload. Until that write nothing
   * is removed from the file, so a write that fails leaves the operation for the next `process_wait`. Recording
   * the operation again (`set`) or dropping it (`delete`) takes the note back.
   */
  endOperation(row: EndedRow): void;
  /** The end this call noted for operation `handle`, or undefined. */
  endOf(handle: string): EndedRow | undefined;
  /** Every end this call noted, as one update of the process; undefined when there is none. */
  endedOperations(): ProcessUpdateInput | undefined;
}

/** The row of an ended operation, as an update of its process carries it. */
export type EndedRow = NonNullable<ProcessUpdateInput['operations']>[number];

/** A row of an operation in its process, as the state file holds it. */
export type OperationRow = State['process'][string]['operations'][number];

export interface StateCacheOptions {
  logger: Logger;
  /** Secrets of the current call; a value that contains one of them is never written. */
  secrets: Pick<SecretScope, 'containsSecret' | 'scrub' | 'scrubDeep'>;
  /** Stamps `savedAt` and measures `prune` ages; tests inject a controlled clock. */
  clock?: Pick<Clock, 'now'>;
  /** The tool of the call; named on the rows of the operations it saves. */
  tool?: string;
  /** The address of this LoadCraft instance: a binding made for another one does not name the process. */
  appUrl?: string;
}

/** Structural check for a `Secret` (WS-03): an object exposing `reveal()`, at any depth. */
function containsSecret(value: unknown, seen: WeakSet<object> = new WeakSet()): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if ('reveal' in value && typeof value.reveal === 'function') return true;
  const items: unknown[] = Array.isArray(value) ? value : Object.values(value);
  return items.some((item) => containsSecret(item, seen));
}

type Stored = Record<string, unknown>;
type Row = OperationRow;

/** The sections that are records of the state file; `operations` is not one (its entries are rows of the processes). */
type EntryField = Exclude<Section, 'operations'>;

/** The sections whose entries live for a while after they were saved (`pruneCache` drops them on a write). */
const TTL_MS: Partial<Record<EntryField, number>> = {
  suggestions: LIMITS.suggestions.hours * 3_600_000,
  harSessions: LIMITS.harSessions.hours * 3_600_000,
  drafts: LIMITS.drafts.hours * 3_600_000,
  accountSeries: LIMITS.account_series.days * 86_400_000,
  selfCheckViews: LIMITS.self_check.hours * 3_600_000,
};

/** Where a tool's (section, key) of a record section lives in the file. */
function place(section: EntryField, key: string): { field: EntryField; key: string } {
  if (section === 'runLoads') return { field: 'runLoads', key };
  return { field: section, key: encodeKey(key) };
}

const nameOf = (field: EntryField, stored: string): string =>
  field === 'runLoads' ? stored : decodeKey(stored);

const runLoadValue = z.object({
  run_id: z.string(),
  requested_vu: z.number(),
  effective_vu: z.number(),
});

const isoEntry = z.object({ savedAt: z.string(), value: z.unknown() });

/**
 * An entry of the file as a tool sees it: the file stamps ISO times, a tool reads milliseconds. An entry past
 * the time to live of its section is not read (the next write drops it); `nowMs` undefined reads every entry.
 */
const readEntry = (field: EntryField, value: unknown, nowMs?: number): CacheEntry | undefined => {
  const checked = isoEntry.safeParse(value);
  if (!checked.success) return undefined;
  const savedAt = Date.parse(checked.data.savedAt);
  const ttl = TTL_MS[field];
  if (nowMs !== undefined && ttl !== undefined && savedAt < nowMs - ttl) return undefined;
  if (field !== 'runLoads') return { savedAt, value: checked.data.value };
  const load = runLoadValue.safeParse(checked.data.value);
  if (!load.success) return undefined;
  const { run_id: id, requested_vu: requested, effective_vu: effective } = load.data;
  return {
    savedAt,
    value: { execution_id: id, requested_vu: requested, effective_vu: effective },
  };
};

const loadOf = z.object({
  execution_id: z.string(),
  requested_vu: z.number(),
  effective_vu: z.number(),
});

/** The entry as the file holds it: `{savedAt: ISO, value}` in every section. */
function storedEntry(field: EntryField, savedAt: number, value: unknown): unknown {
  const at = isoOf(savedAt) ?? new Date(0).toISOString();
  if (field !== 'runLoads') return { savedAt: at, value };
  const load = loadOf.safeParse(value);
  return {
    savedAt: at,
    value: load.success
      ? {
          run_id: load.data.execution_id,
          requested_vu: load.data.requested_vu,
          effective_vu: load.data.effective_vu,
        }
      : value,
  };
}

/**
 * The state with the row of `handle` set (or, for `undefined`, removed) wherever it is. A row that exists keeps
 * what the reducer put on it (status, card, progress); its time and its payload (`saved` of the entry) move.
 * A new row needs room in its process: with as many fresh operations running as the list holds the write fails,
 * because the payload has nowhere else to live.
 */
function withRow(
  state: State,
  owner: string,
  handle: string,
  row: ReturnType<typeof operationRow>,
  now: string,
): State {
  const process = { ...state.process };
  let found = false;
  for (const [key, p] of Object.entries(process)) {
    const at = p.operations.findIndex((o) => o.handle === handle);
    if (at < 0) continue;
    found = true;
    const operations = [...p.operations];
    if (row === undefined) operations.splice(at, 1);
    else {
      const kept: Row = { ...(p.operations[at] as Row), updated_at: row.updated_at };
      delete kept.payload;
      operations[at] = row.payload === undefined ? kept : { ...kept, payload: row.payload };
    }
    process[key] = { ...p, operations };
  }
  if (found || row === undefined) return { ...state, process };
  const p = process[owner] ?? newProcess(owner, now);
  const operations = withRoom(p.operations, Date.parse(now));
  if (operations === undefined) {
    throw new ToolError('internal_error', {
      message: 'The list of operations is full of running operations; this one cannot be recorded.',
    });
  }
  process[owner] = { ...p, operations: [...operations, row] };
  return { ...state, process };
}

/**
 * The rows with room for one more, or undefined when there is none. A row that says `running` or
 * `waiting_user` but has not moved for longer than finished operations are kept is marked `lost` (nobody
 * follows it any more), with its time left as it was, so the reducer prunes it with the other old finished
 * rows; the reducer also drops the oldest finished rows when the list is over its limit.
 */
function withRoom(rows: readonly Row[], nowMs: number): Row[] | undefined {
  if (rows.length < LIMITS.operations) return [...rows];
  const cutoff = nowMs - LIMITS.finished_operation_hours * 3_600_000;
  const marked = rows.map((o) =>
    !OP_ENDED.has(o.status) && Date.parse(o.updated_at) < cutoff
      ? { ...o, status: 'lost' as const }
      : o,
  );
  const running = marked.filter((o) => !OP_ENDED.has(o.status)).length;
  return running < LIMITS.operations ? marked : undefined;
}

/**
 * The state with the ended operations of `call` in `callEnded` set to `handles`; an empty list removes the
 * entry, and the section goes when no entry is left.
 */
function withEnded(state: State, call: string, handles: readonly string[]): State {
  const entries = Object.entries(state.callEnded ?? {}).filter(([key]) => key !== call);
  if (handles.length > 0) entries.push([call, [...handles]]);
  const next = { ...state };
  if (entries.length === 0) delete next.callEnded;
  else next.callEnded = Object.fromEntries(entries);
  return next;
}

/** The state file of the workspace at `root`. */
export function stateFilePath(root: string): string {
  return join(root, 'loadcraft', '.cache', 'state.json');
}

/** The readers of the state file that a snapshot answers from one read. */
export type StateView = Pick<
  StateCache,
  | 'process'
  | 'revision'
  | 'epoch'
  | 'contentDigest'
  | 'runningOperations'
  | 'finishedOperations'
  | 'progressRows'
> & {
  /** The self-check views (`selfCheckViews`), as the file holds them: what a running check writes as it goes. */
  readonly selfCheckViews: () => State['selfCheckViews'];
};

/**
 * The digest of `contentDigest`: the state without its progress and the counters of a write. The self-check views
 * are progress too: a check writes its view as it goes, and its end goes in the same write as the end of its
 * operation and the entry of the journal, which change the digest.
 */
function digestOf(state: State): string {
  const process = Object.fromEntries(
    Object.entries(state.process).map(([key, p]) => [
      key,
      {
        ...p,
        // counters of a write of the process: they move with the progress of a row as with any change
        rev: undefined,
        updated_at: undefined,
        operations: p.operations.map((row) => ({
          ...row,
          progress: undefined,
          updated_at: undefined,
        })),
      },
    ]),
  );
  const rest = {
    ...state,
    process,
    revision: undefined,
    callProgress: undefined,
    callEnded: undefined,
    selfCheckViews: undefined,
  };
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}

/** The readers of one state as read (`owner`: the key of this workspace's process). */
function viewOf(state: State, owner: string): StateView {
  return {
    process: () => state.process[owner],
    revision: () => state.revision,
    epoch: () => state.epoch,
    contentDigest: () => digestOf(state),
    selfCheckViews: () => state.selfCheckViews,
    runningOperations: () =>
      Object.values(state.process).flatMap((p) =>
        p.operations.filter((o) => !OP_ENDED.has(o.status)),
      ),
    finishedOperations: () =>
      Object.values(state.process).flatMap((p) =>
        p.operations.filter((o) => OP_ENDED.has(o.status)),
      ),
    progressRows: () =>
      Object.entries(state.callProgress).map(([call, bar]) => ({
        key: call,
        tool: bar.tool,
        ...(bar.handle === undefined ? {} : { handle: bar.handle }),
        stage: bar.stage,
        ...(bar.percent === undefined ? {} : { percent: bar.percent }),
        ...(bar.counter === undefined ? {} : { counter: bar.counter }),
        startedAt: Date.parse(bar.startedAt),
        updatedAt: Date.parse(bar.updatedAt),
        ...(state.callEnded?.[call] === undefined ? {} : { ended: [...state.callEnded[call]] }),
      })),
  };
}

export function createStateCache(root: string, options: StateCacheOptions): StateCache {
  const clock = options.clock ?? systemClock;
  const statePath = (): string => stateFilePath(root);
  const empty = (): State => State.parse({ schema: STATE_SCHEMA_VERSION });

  const quarantine = (reason: string): void => {
    const path = statePath();
    // An earlier bak is never overwritten.
    const target = existsSync(`${path}.bak`) ? `${path}.${String(clock.now())}.bak` : `${path}.bak`;
    try {
      renameSync(path, target);
    } catch (cause) {
      throw new ToolError('state_unreadable', {
        message: 'The state file is unreadable; moving it aside failed.',
        hint: 'Remove loadcraft/.cache/state.json by hand.',
        cause,
      });
    }
    options.logger.warn('state file was unreadable and was moved to state.json.bak', { reason });
  };

  // The state as the file holds it. A file of an older schema is not read: the state is empty, and the file stays
  // as it is until the next write moves it aside (`state.json.bak`, see the reducer). A file that is not JSON,
  // or not a state, goes to `state.json.bak` now and the state is empty.
  const load = (): State => {
    const path = statePath();
    if (!existsSync(path)) return empty();
    resolveInside(root, join('loadcraft', '.cache', 'state.json'));
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(path, 'utf8'));
    } catch {
      quarantine('invalid JSON');
      return empty();
    }
    const schema =
      typeof parsed === 'object' && parsed !== null && 'schema' in parsed
        ? parsed.schema
        : undefined;
    if (typeof schema === 'number' && Number.isInteger(schema) && schema < STATE_SCHEMA_VERSION) {
      return empty();
    }
    if (typeof schema === 'number' && schema !== STATE_SCHEMA_VERSION) {
      throw new ToolError('state_schema_unsupported', {
        message: `The state file uses schema ${String(schema)}, which this plugin version does not know.`,
        hint: 'Update the LoadCraft plugin.',
        params: { schema: String(schema) },
      });
    }
    const checked = State.safeParse(parsed);
    if (!checked.success) {
      // A file of this schema that does not parse is the reducer's `state_unreadable`: its processes stay where
      // they are. Only a file that claims no schema at all is moved aside.
      if (schema === STATE_SCHEMA_VERSION) {
        throw new ToolError('state_unreadable', {
          message: 'The state file is unreadable.',
          hint: 'Remove loadcraft/.cache/state.json by hand.',
        });
      }
      quarantine('unexpected structure');
      return empty();
    }
    return checked.data;
  };

  // The operations this call ended: hidden from the `operations` section until the registry writes them.
  const ends = new Map<string, EndedRow>();

  // When the row of each operation last got its progress: the row moves whenever its entry is saved again, so
  // its `updated_at` cannot tell. Per cache, which is per call: one call writes the bars of its operation.
  const progressAt = new Map<string, number>();

  // The process a new operation row goes to: the one the log writes to (the bound project, else `_new`).
  const owner = (): string => processKey(root, options.appUrl);

  const storeOptions = { secrets: options.secrets, clock };
  const store = createProcessStore(root, storeOptions);
  const quickStore = createProcessStore(root, { ...storeOptions, lock: { timeoutMs: 250 } });
  // The only way to change the file: through the reducer, which keeps `process` and the keys it does not know.
  const write = async (change: StateChange, how?: WriteOptions): Promise<void> => {
    load(); // moves a file that is not a state aside first, so the reducer sees a clean slate
    await (how?.quick === true ? quickStore : store).writeState(change);
  };

  // The operations that run, as entries of the `operations` section: one per row that has not ended and that this
  // call did not end, its payload being `saved`.
  const operationEntries = (): [string, CacheEntry][] =>
    Object.values(load().process)
      .flatMap((p) => p.operations)
      .filter((row) => !OP_ENDED.has(row.status) && !ends.has(row.handle))
      .flatMap((row) => {
        const entry = entryOfRow(row);
        return entry === undefined ? [] : [[row.handle, entry] as [string, CacheEntry]];
      });

  const stored = (section: EntryField): [string, CacheEntry][] => {
    const state = load();
    const field = section;
    const nowMs = clock.now();
    const out: [string, CacheEntry][] = [];
    for (const [key, raw] of Object.entries(state[field])) {
      const entry = readEntry(field, raw, nowMs);
      if (entry !== undefined) out.push([nameOf(field, key), entry]);
    }
    return out;
  };

  return {
    get: (section, key) => {
      if (section === 'operations') {
        return operationEntries().find(([handle]) => handle === key)?.[1];
      }
      const placed = place(section, key);
      return readEntry(placed.field, load()[placed.field][placed.key], clock.now());
    },
    entries: (section) => (section === 'operations' ? operationEntries() : stored(section)),
    set: async (section, key, value, how) => {
      if (containsSecret(value)) {
        throw new ToolError('secret_not_storable', {
          message: 'A secret value cannot be written to the state file.',
        });
      }
      if (options.secrets.containsSecret(value)) {
        throw new ToolError('internal_secret_in_state', {
          message: 'A registered secret value cannot be written to the state file.',
        });
      }
      const savedAt = clock.now();
      if (section === 'operations') {
        const row = isHandleKey(key)
          ? operationRow(key, { savedAt, value }, options.tool)
          : undefined;
        if (row === undefined) {
          throw new ToolError('internal_error', {
            message: `The operations section takes the entry of an operation under its handle, not "${key}".`,
          });
        }
        ends.delete(key);
        await write((state, now) => withRow(state, owner(), key, row, now), how);
        return;
      }
      const { field, key: at } = place(section, key);
      const entry = storedEntry(field, savedAt, value);
      await write((state) => ({ ...state, [field]: { ...state[field], [at]: entry } }), how);
    },
    update: async (section, key, change, how) => {
      const { field, key: at } = place(section, key);
      const savedAt = clock.now();
      await write((state) => {
        const current = readEntry(field, state[field][at], savedAt)?.value;
        const value = change(current);
        if (
          value !== undefined &&
          (containsSecret(value) || options.secrets.containsSecret(value))
        ) {
          throw new ToolError('secret_not_storable', {
            message: 'A secret value cannot be written to the state file.',
          });
        }
        if (value === undefined) {
          if (!(at in state[field])) return state;
          const rest = Object.fromEntries(Object.entries(state[field]).filter(([k]) => k !== at));
          return { ...state, [field]: rest };
        }
        return { ...state, [field]: { ...state[field], [at]: storedEntry(field, savedAt, value) } };
      }, how);
    },
    delete: async (section, key, how) => {
      if (section === 'operations') {
        if (!isHandleKey(key)) return;
        ends.delete(key);
        const held = Object.values(load().process).some((p) =>
          p.operations.some((o) => o.handle === key),
        );
        if (!held) return;
        await write((state, now) => withRow(state, owner(), key, undefined, now), how);
        return;
      }
      const { field, key: at } = place(section, key);
      await write((state) => {
        if (!(at in state[field])) return state;
        const rest = Object.fromEntries(Object.entries(state[field]).filter(([k]) => k !== at));
        return { ...state, [field]: rest };
      }, how);
    },
    prune: async (maxAgeMs) => {
      const limit = clock.now() - maxAgeMs;
      let removed = 0;
      await write((state, now) => {
        removed = 0;
        let next: State = state;
        for (const field of [
          'suggestions',
          'harSessions',
          'drafts',
          'accountSeries',
          'runLoads',
          'selfCheckViews',
        ] as const) {
          const kept: Stored = {};
          for (const [key, raw] of Object.entries(next[field])) {
            const entry = readEntry(field, raw);
            if (entry !== undefined && entry.savedAt < limit) removed += 1;
            else kept[key] = raw;
          }
          next = { ...next, [field]: kept };
        }
        // operations that run and were last touched before the limit: the row goes with its payload
        for (const p of Object.values(next.process)) {
          for (const row of p.operations) {
            if (OP_ENDED.has(row.status) || Date.parse(row.updated_at) >= limit) continue;
            removed += 1;
            next = withRow(next, owner(), row.handle, undefined, now);
          }
        }
        return removed === 0 ? state : next;
      });
      return removed;
    },
    setProgress: async (call, bar, how) => {
      const at = clock.now();
      const handle = bar.handle;
      const last = handle === undefined ? undefined : progressAt.get(handle);
      // Decided before the write: the change may run twice (a second writer), and must decide the same.
      // At most as many as the section holds, the last ones noted: a longer list would make the write fail.
      const endedHandles = [...ends.keys()].slice(-LIMITS.operations);
      const toRow =
        handle !== undefined && (last === undefined || at - last >= MIN_ROW_PROGRESS_MS);
      await write((state, now) => {
        const shown: Record<string, unknown> = { stage: bar.stage.slice(0, 80) };
        if (bar.percent !== undefined) shown['percent'] = Math.min(100, Math.max(0, bar.percent));
        if (bar.counter !== undefined) shown['counter'] = bar.counter.slice(0, 40);
        const entry = {
          ...shown,
          tool: bar.tool.slice(0, 64),
          ...(bar.handle === undefined ? {} : { handle: bar.handle }),
          startedAt: isoOf(bar.startedAt) ?? now,
          updatedAt: now,
        } as State['callProgress'][string];
        const next = withEnded(
          { ...state, callProgress: { ...state.callProgress, [call]: entry } },
          call,
          endedHandles,
        );
        if (!toRow) return next;
        const process = { ...next.process };
        for (const [key, p] of Object.entries(process)) {
          const index = p.operations.findIndex((o) => o.handle === handle);
          const row = p.operations[index];
          // the same progress again (a heartbeat) changes nothing: no new rev for the readers of the process
          if (row === undefined || JSON.stringify(row.progress) === JSON.stringify(shown)) continue;
          const operations = [...p.operations];
          operations[index] = { ...row, progress: shown, updated_at: now };
          process[key] = { ...p, operations };
        }
        return { ...next, process };
      }, how);
      if (toRow) progressAt.set(handle, at);
    },
    deleteProgress: async (call, how) => {
      await write((state) => {
        if (!(call in state.callProgress) && state.callEnded?.[call] === undefined) return state;
        const rest = Object.fromEntries(
          Object.entries(state.callProgress).filter(([k]) => k !== call),
        );
        return withEnded({ ...state, callProgress: rest }, call, []);
      }, how);
    },
    process: () => viewOf(load(), owner()).process(),
    revision: () => load().revision,
    epoch: () => load().epoch,
    contentDigest: () => digestOf(load()),
    snapshot: () => viewOf(load(), owner()),
    endOperation: (row) => {
      ends.set(row.handle, row);
    },
    endOf: (handle) => ends.get(handle),
    endedOperations: () => (ends.size === 0 ? undefined : { operations: [...ends.values()] }),
    runningOperations: () => viewOf(load(), owner()).runningOperations(),
    finishedOperations: () => viewOf(load(), owner()).finishedOperations(),
    progressRows: () => viewOf(load(), owner()).progressRows(),
  };
}
