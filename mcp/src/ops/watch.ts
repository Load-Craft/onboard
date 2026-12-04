// The wait of `process_watch`: looks at the state file of the workspace and returns at once on a change.
// The file is the first source (no request to the backend): a look every `POLL_MS` at its inode, size and
// time (a write replaces the file by a rename, so file events are not relied on), and a read of `revision`
// only when that moved. After the first change the wait goes on for `JOIN_MS`, so what came in together is one answer.
// At most `MAX_WAITS` waits hang on one connection (the process's services): a third takes the oldest's place.
//
// While a test run is running (a row of the file), a wait also holds the live socket of the run (`api/liveFeed.ts`)
// and every `live_metrics` frame wakes it: the frames are the events the server keeps in its memory, counted by
// `seq`. The tracked operation is read from REST (`readOperation`) at most once in `REST_MS`, the first time at
// once; nothing is asked of the backend when no operation is tracked, and no socket is open without a running test.
// The most a wait wakes is once in `JOIN_MS` (5 a second); the socket sends about one frame a second.

import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';

import * as z from 'zod';

import type { LiveFrame, LiveHold, LiveListener, ToolContext } from '../context.js';
import { stateFilePath, type OperationRow } from '../workspace/cache.js';
import { listLive, listEnded } from './liveProgress.js';
import type { OperationSnapshot } from './operation.js';

export const POLL_MS = 250;
export const JOIN_MS = 200;
export const MAX_WAITS = 2;
/** The tracked operation is read from REST no more often than this. */
export const REST_MS = 5000;
/** The newest observations kept to say what changed since an older cursor. */
const RING = 32;
/** The runs whose last frame is kept. */
const FRAMES_KEPT = 8;
/**
 * The operations whose last REST reading is kept. The mod follows one operation at a time (the one the state names);
 * a few more cover a switch back and forth. An older one is read again when it is followed again.
 */
export const REST_KEPT = 8;

/** Drops the oldest entries of `map` (in the order they were set) beyond `keep`. */
export function keepNewest<K, V>(map: Map<K, V>, keep: number): void {
  for (const old of [...map.keys()].slice(0, Math.max(0, map.size - keep))) map.delete(old);
}
/** A running test whose row is older than its expected length plus this is no longer followed. */
const OVERRUN_MS = 600_000;
const UNPLANNED_S = 3600;
/** The phases of an operation that is over: it is read no more. */
const OVER = new Set(['completed', 'failed', 'cancelled', 'abandoned', 'done', 'lost']);

export type WatchReason = 'state' | 'progress' | 'operation' | 'live' | 'ended' | 'runs';

/**
 * Where the state is: the file (`epoch`, `revision`) and the events of the server (`start`, `seq`). `start` names
 * the run of the server process and `seq` counts its events (frames, phases of the tracked operation): a cursor
 * of another `start` was made by a server that has restarted, whose events are gone, so it is read in full.
 */
export interface Cursor {
  /** `undefined` for a file that was never written. */
  readonly epoch: string | undefined;
  readonly revision: number;
  readonly start: string;
  readonly seq: number;
}

const NO_EPOCH = '-';
const CURSOR = /^(-|[0-9a-f]{8,32})\.(\d{1,12})\.([0-9a-f]{8})-(\d{1,12})$/u;

/** `<epoch>.<revision>.<start>-<seq>`. */
export function formatCursor(cursor: Cursor): string {
  return `${cursor.epoch ?? NO_EPOCH}.${String(cursor.revision)}.${cursor.start}-${String(cursor.seq)}`;
}

export function parseCursor(text: string): Cursor | undefined {
  const found = CURSOR.exec(text);
  if (
    found?.[1] === undefined ||
    found[2] === undefined ||
    found[3] === undefined ||
    found[4] === undefined
  )
    return undefined;
  return {
    epoch: found[1] === NO_EPOCH ? undefined : found[1],
    revision: Number(found[2]),
    start: found[3],
    seq: Number(found[4]),
  };
}

/** What a look at the file found, kept to tell what a later one changed. */
export interface Observation {
  readonly cursor: Cursor;
  /** The bars, the bars that ended and the self-check views, as text: a change of it is a change of the progress. */
  readonly bars: string;
  /** The digest of the file besides the progress (`contentDigest`): a change of it is a change of the state. */
  readonly content: string;
  /** `status|stage` of every operation row, by handle. */
  readonly operations: ReadonlyMap<string, string>;
  /** Rows of test runs that ended. */
  readonly runsEnded: number;
  /** The id of the newest journal entry: a new one is a write of a tool. */
  readonly lastEntry: string | undefined;
}

const ENDED = new Set(['done', 'failed', 'cancelled', 'lost']);
const isEnded = (status: string | undefined): boolean =>
  status !== undefined && ENDED.has(status.split('|')[0] ?? '');
const rowKey = (row: OperationRow): string => `${row.status}|${row.progress?.stage ?? ''}`;

export function observe(
  ctx: ToolContext,
  server: { readonly start: string; readonly seq: number },
): Observation {
  // one read of the file: the cursor, the operations, the bars and the digest all come from it
  const state = ctx.state.snapshot();
  const now = ctx.clock.now();
  const finished = state.finishedOperations();
  const operations = new Map<string, string>();
  for (const row of [...state.runningOperations(), ...finished])
    operations.set(row.handle, rowKey(row));
  return {
    cursor: { epoch: state.epoch(), revision: state.revision(), ...server },
    bars: JSON.stringify([listLive(state, now), listEnded(state, now), state.selfCheckViews()]),
    content: state.contentDigest(),
    operations,
    runsEnded: finished.filter((row) => row.kind === 'test_run').length,
    lastEntry: state.process()?.log.at(-1)?.id,
  };
}

/**
 * Why the state of `next` is not the one of `previous`, and whether the status is to be read again. `state` only
 * when the file changed besides the progress: a long call writes its bar about once a second, and `state` makes
 * every section of the mod's panel stale (read again from the backend while the panel is open).
 */
export function difference(
  previous: Observation,
  next: Observation,
  tracked: string | undefined,
): { reasons: WatchReason[]; read: boolean } {
  const reasons: WatchReason[] = previous.content === next.content ? [] : ['state'];
  if (previous.bars !== next.bars) reasons.push('progress');
  if (tracked !== undefined && previous.operations.get(tracked) !== next.operations.get(tracked)) {
    reasons.push('operation');
  }
  const ended = [...next.operations].some(
    ([handle, status]) => isEnded(status) && !isEnded(previous.operations.get(handle)),
  );
  if (ended) reasons.push('ended');
  const runs = next.runsEnded > previous.runsEnded;
  if (runs) reasons.push('runs');
  return { reasons, read: ended || runs || previous.lastEntry !== next.lastEntry };
}

export interface WatchRequest {
  readonly since: string | undefined;
  readonly timeoutS: number;
  readonly operation: string | undefined;
  /** One reading of an operation (`process_get_status` with `operation`); asked at most once in `REST_MS`. */
  readonly readOperation?: (handle: string) => Promise<OperationSnapshot>;
}

/** The numbers of the newest `live_metrics` frame of a run. */
export interface LiveAnswer {
  readonly handle: string;
  readonly rps: number;
  readonly users: number;
  /** ISO time the frame was read. */
  readonly at: string;
}

export type WatchResult =
  | {
      readonly kind: 'changed';
      readonly cursor: Cursor;
      readonly full: boolean;
      readonly reasons: readonly WatchReason[];
      readonly read: boolean;
      readonly live?: LiveAnswer;
      readonly operation?: OperationSnapshot;
    }
  | { readonly kind: 'timeout'; readonly cursor: Cursor }
  | { readonly kind: 'superseded'; readonly cursor: Cursor };

interface Waiter {
  superseded: boolean;
  readonly controller: AbortController;
  /** Aborted by an event of the server's memory; replaced once the wait has seen it. */
  woken: AbortController;
}

interface FrameStamp {
  readonly seq: number;
  readonly users: number;
  readonly rps: number;
  readonly at: number;
}

interface RestState {
  at: number | undefined;
  inflight: boolean;
  json: string | undefined;
  snapshot: OperationSnapshot | undefined;
  /** The `seq` of the last change of the snapshot. */
  seq: number;
}

/** The waits and the memory of one connection: the process of the server. */
interface Hub {
  readonly start: string;
  /** The events of the memory so far. */
  seq: number;
  readonly waiters: Waiter[];
  readonly seen: Map<string, Observation>;
  /** The newest frame of each run, by operation handle. */
  readonly frames: Map<string, FrameStamp>;
  readonly rest: Map<string, RestState>;
  /** Operations read to their end: not read again. */
  readonly over: Set<string>;
  readonly listener: LiveListener;
}

const hubs = new WeakMap<object, Hub>();

function hubOf(connection: object): Hub {
  let hub = hubs.get(connection);
  if (hub === undefined) {
    const made: Hub = {
      start: randomBytes(4).toString('hex'),
      seq: 0,
      waiters: [],
      seen: new Map(),
      frames: new Map(),
      rest: new Map(),
      over: new Set(),
      listener: (frame: LiveFrame): void => {
        const handle = `test_run:${frame.id}`;
        made.seq += 1;
        made.frames.delete(handle);
        made.frames.set(handle, {
          seq: made.seq,
          users: frame.users,
          rps: frame.rps,
          at: frame.at,
        });
        keepNewest(made.frames, FRAMES_KEPT);
        notify(made);
      },
    };
    hub = made;
    hubs.set(connection, hub);
  }
  return hub;
}

/** Wakes the waits that hang: something came into the memory of the server. */
function notify(hub: Hub): void {
  for (const waiter of hub.waiters) waiter.woken.abort();
}

function remember(hub: Hub, observation: Observation): void {
  const key = formatCursor(observation.cursor);
  hub.seen.delete(key);
  hub.seen.set(key, observation);
  for (const old of [...hub.seen.keys()].slice(0, Math.max(0, hub.seen.size - RING)))
    hub.seen.delete(old);
}

function signatureOf(path: string): string {
  try {
    const stat = statSync(path);
    return `${String(stat.ino)}:${String(stat.size)}:${String(stat.mtimeMs)}`;
  } catch {
    return 'absent';
  }
}

const sameFile = (a: Cursor, b: Cursor): boolean =>
  a.epoch === b.epoch && a.revision === b.revision;

const here = (hub: Hub): { start: string; seq: number } => ({ start: hub.start, seq: hub.seq });

/** What the events of the memory since `fromSeq` say: the newest frame (the tracked run's first) and the new reading. */
function memoryChanges(
  hub: Hub,
  fromSeq: number,
  tracked: string | undefined,
): { live?: LiveAnswer; operation?: OperationSnapshot } {
  let newest: [string, FrameStamp] | undefined;
  for (const entry of hub.frames) {
    if (entry[1].seq <= fromSeq) continue;
    if (
      newest === undefined ||
      entry[0] === tracked ||
      (newest[0] !== tracked && entry[1].seq > newest[1].seq)
    )
      newest = entry;
  }
  const reading = tracked === undefined ? undefined : hub.rest.get(tracked);
  return {
    ...(newest === undefined
      ? {}
      : {
          live: {
            handle: newest[0],
            rps: newest[1].rps,
            users: newest[1].users,
            at: new Date(newest[1].at).toISOString(),
          },
        }),
    ...(reading?.snapshot !== undefined && reading.seq > fromSeq
      ? { operation: reading.snapshot }
      : {}),
  };
}

function hasMemoryChange(hub: Hub, fromSeq: number, tracked: string | undefined): boolean {
  const memory = memoryChanges(hub, fromSeq, tracked);
  return memory.live !== undefined || memory.operation !== undefined;
}

function changed(
  hub: Hub,
  previous: Observation | undefined,
  next: Observation,
  tracked: string | undefined,
  fromSeq: number,
): WatchResult {
  const full = previous === undefined || previous.cursor.epoch !== next.cursor.epoch;
  if (previous === undefined || full) {
    return { kind: 'changed', cursor: next.cursor, full, reasons: ['state'], read: true };
  }
  const moved = !sameFile(previous.cursor, next.cursor);
  const base = moved ? difference(previous, next, tracked) : { reasons: [], read: false };
  const reasons: WatchReason[] = [...base.reasons];
  const memory = memoryChanges(hub, fromSeq, tracked);
  if (memory.live !== undefined) reasons.push('live');
  if (memory.operation !== undefined && !reasons.includes('operation')) reasons.push('operation');
  return {
    kind: 'changed',
    cursor: next.cursor,
    full: false,
    reasons,
    read: base.read,
    ...memory,
  };
}

const savedProject = z.object({ saved: z.object({ project: z.object({ id: z.string() }) }) });

interface RunningTest {
  readonly handle: string;
  readonly id: string;
  readonly projectId: string;
  readonly plannedS: number;
}

/** The test runs the file says are running, with the project each belongs to (from the saved data of its entry). */
function runningTests(ctx: ToolContext, hub: Hub): RunningTest[] {
  const found: RunningTest[] = [];
  const now = ctx.clock.now();
  for (const row of ctx.state.runningOperations()) {
    if (row.kind !== 'test_run' || row.status !== 'running' || hub.over.has(row.handle)) continue;
    const plannedS = row.expected_s ?? UNPLANNED_S;
    if (now - Date.parse(row.started_at) > plannedS * 1000 + OVERRUN_MS) continue;
    const entry = savedProject.safeParse(ctx.state.get('operations', row.handle)?.value);
    if (!entry.success) continue;
    found.push({
      handle: row.handle,
      id: row.handle.slice(row.kind.length + 1),
      projectId: entry.data.saved.project.id,
      plannedS,
    });
  }
  return found;
}

/** Holds the socket of every test run that runs now, and lets go of those that no longer do. */
function syncHolds(ctx: ToolContext, hub: Hub, mine: Map<string, LiveHold>): void {
  const wanted = runningTests(ctx, hub);
  for (const run of wanted) {
    const current = mine.get(run.handle);
    if (current !== undefined && !current.closed()) continue;
    const held = ctx.services.holdLive?.(ctx, run.projectId, run.id, run.plannedS, hub.listener);
    if (held !== undefined) mine.set(run.handle, held);
  }
  for (const [handle, held] of mine) {
    if (wanted.some((run) => run.handle === handle)) continue;
    held.release();
    mine.delete(handle);
  }
}

/** One reading of the tracked operation when the last is `REST_MS` old; the result is an event when it differs. */
function readTracked(ctx: ToolContext, hub: Hub, request: WatchRequest): void {
  const { operation: handle, readOperation } = request;
  if (handle === undefined || readOperation === undefined || hub.over.has(handle)) return;
  let reading = hub.rest.get(handle);
  if (reading === undefined) {
    reading = { at: undefined, inflight: false, json: undefined, snapshot: undefined, seq: 0 };
    hub.rest.set(handle, reading);
    keepNewest(hub.rest, REST_KEPT);
  }
  const now = ctx.clock.now();
  if (reading.inflight || (reading.at !== undefined && now - reading.at < REST_MS)) return;
  const current = reading;
  current.at = now;
  current.inflight = true;
  readOperation(handle).then(
    (snapshot) => {
      current.inflight = false;
      const json = JSON.stringify(snapshot);
      if (OVER.has(snapshot.phase ?? '')) hub.over.add(handle);
      if (json === current.json) return;
      current.json = json;
      current.snapshot = snapshot;
      hub.seq += 1;
      current.seq = hub.seq;
      notify(hub);
    },
    (error: unknown) => {
      current.inflight = false;
      if (!ctx.signal.aborted) ctx.log.info('the tracked operation could not be read', { error });
    },
  );
}

/**
 * Waits for a change of the state file or of what the server holds in memory. Answers at once when `since` is
 * missing, of another file or of a server that restarted (a full read), or older than the file or the events
 * (what changed since, from what this connection saw).
 */
export async function watchState(ctx: ToolContext, request: WatchRequest): Promise<WatchResult> {
  const hub = hubOf(ctx.services);
  const start = observe(ctx, here(hub));
  remember(hub, start);
  const since = request.since === undefined ? undefined : parseCursor(request.since);
  if (
    since === undefined ||
    since.epoch !== start.cursor.epoch ||
    since.start !== hub.start ||
    since.seq > hub.seq ||
    since.revision > start.cursor.revision
  ) {
    return changed(hub, undefined, start, request.operation, hub.seq);
  }
  if (since.revision < start.cursor.revision || since.seq < hub.seq) {
    const previous =
      hub.seen.get(formatCursor(since)) ??
      (since.revision === start.cursor.revision ? start : undefined);
    const result = changed(hub, previous, start, request.operation, since.seq);
    // events of other operations moved `seq` only: nothing here changed, so the wait begins
    if (result.kind !== 'changed' || result.full || result.reasons.length > 0) return result;
  }
  const waiter: Waiter = {
    superseded: false,
    controller: new AbortController(),
    woken: new AbortController(),
  };
  hub.waiters.push(waiter);
  while (hub.waiters.length > MAX_WAITS) {
    const oldest = hub.waiters.shift();
    if (oldest === undefined) break;
    oldest.superseded = true;
    oldest.controller.abort();
  }
  const signal = AbortSignal.any([ctx.signal, waiter.controller.signal]);
  const path = stateFilePath(ctx.config.stateRoot);
  const deadline = ctx.clock.now() + request.timeoutS * 1000;
  const holds = new Map<string, LiveHold>();
  let signature = signatureOf(path);
  let moved = false;
  try {
    syncHolds(ctx, hub, holds);
    for (;;) {
      if (!moved && hasMemoryChange(hub, start.cursor.seq, request.operation)) moved = true;
      const left = deadline - ctx.clock.now();
      if (!moved && left <= 0) return { kind: 'timeout', cursor: start.cursor };
      if (!moved) {
        readTracked(ctx, hub, request);
        for (const held of holds.values()) held.poke();
      }
      try {
        await ctx.clock.sleep(
          moved ? JOIN_MS : Math.min(POLL_MS, left),
          moved ? signal : AbortSignal.any([signal, waiter.woken.signal]),
        );
      } catch (error) {
        if (signal.aborted || !waiter.woken.signal.aborted) throw error;
        waiter.woken = new AbortController();
      }
      if (moved) {
        const next = observe(ctx, here(hub));
        remember(hub, next);
        return changed(hub, start, next, request.operation, start.cursor.seq);
      }
      const now = signatureOf(path);
      if (now === signature) continue;
      signature = now;
      if (!sameFile(observe(ctx, here(hub)).cursor, start.cursor)) {
        moved = true;
        syncHolds(ctx, hub, holds);
      }
    }
  } catch (error) {
    if (waiter.superseded) return { kind: 'superseded', cursor: start.cursor };
    throw error;
  } finally {
    const at = hub.waiters.indexOf(waiter);
    if (at >= 0) hub.waiters.splice(at, 1);
    for (const held of holds.values()) held.release();
  }
}
