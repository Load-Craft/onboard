/**
 * The loop that waits for changes of the workspace: one call of `process_watch` at a time, each
 * hanging on the server until something changes (a write of the state file, a live frame of a
 * running test, the tracked operation) or `WATCH_TIMEOUT_S` passes. It takes the place of the poll
 * of the operation (poll.ts, every 5 s) and of the read of the bars (every 2 s): both stay, as the
 * fallback, and run while `watching()` is false.
 *
 * No `$` and no timer global here: the clock, the call and what an answer does come in through
 * `WatchEnv`, so a test can move time by hand and count the calls by tool. The loop itself is what
 * the table of the return to the poll says:
 *
 * - no tool on the server, or an answer of another `v`: the poll, and one try again in five minutes;
 * - two failures in a row: the poll for a minute; the first failure after that minute goes straight
 *   back to the poll;
 * - no answer after `timeout_s` + 10 s: the call is let go (nothing can abort it), the poll, and the
 *   next try after a minute; the answer of the call let go, if it ever comes, is dropped;
 * - more than `FLOOD_ANSWERS` answers in `FLOOD_WINDOW_MS` with no live frame and no progress among them:
 *   the poll for a minute (answers of live frames are the rate of a test, answers of progress the rate of the
 *   bars of calls that run, several at once; neither is a flood, and `MIN_GAP_MS` bounds both);
 * - no project bound: the loop ends, and starts again when the state says one is.
 */

import { SECTIONS, type Section } from './panel/place.js';
import type { StatusReads } from './state/reader.js';
import { parseDataBlock } from './state/signal.js';

/** The longest the server waits in one call; an idle workspace costs `3600 / 25` calls an hour. */
export const WATCH_TIMEOUT_S = 25;
/** A call is not made sooner than this after the last answer, whatever it said. */
export const MIN_GAP_MS = 250;
/** A call with no answer after this long is dead: it cannot be aborted, so it is let go. */
export const DEAD_AFTER_MS = (WATCH_TIMEOUT_S + 10) * 1000;
/** How long the poll runs after failures, a flood or a dead call. */
export const FALLBACK_MS = 60_000;
/** How long the poll runs when the server has no such tool (a new session or a reconnect fixes it). */
export const UNSUPPORTED_RETRY_MS = 300_000;
/** The first failure is tried again after this long. */
export const RETRY_MS = 1_000;
/** A wait that was superseded is not asked again at once: another wait took its place. */
export const SUPERSEDED_PAUSE_MS = 1_000;
/** More than this many answers with no live frame in `FLOOD_WINDOW_MS` are a flood. */
export const FLOOD_ANSWERS = 20;
export const FLOOD_WINDOW_MS = 10_000;
/** Failures in a row that end the watch for `FALLBACK_MS`. */
export const FAILURES_TO_FALLBACK = 2;

/** What the mod asks `process_watch` for; `since` is the cursor of the last answer, opaque. */
export interface WatchArgs {
  readonly format: 'data';
  readonly from_panel: true;
  readonly timeout_s: number;
  readonly since?: string;
  readonly operation?: string;
}

/** The newest live frame of a running test, as the server worded it. */
export interface WatchLive {
  readonly handle: string;
  readonly rps: number;
  readonly users?: number;
}

/** An answer of contract 1 (`v: 1`), in the part the mod uses. `reasons` and `read` are open lists. */
export interface WatchAnswer {
  readonly cursor: string;
  readonly changed: boolean;
  readonly timedOut: boolean;
  /** The cursor was missing or of another file or server: the mod reads the whole status. */
  readonly full: boolean;
  readonly superseded: boolean;
  readonly reasons: readonly string[];
  readonly live?: WatchLive;
  /** The snapshot of the tracked operation, in the shape of `process_get_status` with `operation`. */
  readonly operation?: unknown;
  /** The bars, in the shape of `process_get_status` with `progress`. */
  readonly progress?: unknown;
  /** What the mod is to read again: `status` (the only item the server sends). */
  readonly read: readonly string[];
}

export type WatchFailure = 'unsupported' | 'error';

const isDict = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const strings = (value: unknown): readonly string[] =>
  Array.isArray(value)
    ? (value as unknown[]).filter((item): item is string => typeof item === 'string')
    : [];

function liveOf(value: unknown): WatchLive | undefined {
  if (!isDict(value)) return undefined;
  const { handle, rps, users } = value;
  if (typeof handle !== 'string' || handle === '') return undefined;
  if (typeof rps !== 'number' || !Number.isFinite(rps) || rps < 0) return undefined;
  const count =
    typeof users === 'number' && Number.isFinite(users) && users >= 0
      ? Math.round(users)
      : undefined;
  return { handle, rps, ...(count === undefined ? {} : { users: count }) };
}

/** Words an MCP server uses for a tool it does not have. */
const NO_SUCH_TOOL = /unknown[ _]tool|tool .{0,80}not found|no such tool|\[unknown_tool\]|-32601/iu;

function errorText(answer: unknown): string {
  if (!isDict(answer) || !Array.isArray(answer['content'])) return '';
  const [first] = answer['content'] as unknown[];
  return isDict(first) && typeof first['text'] === 'string' ? first['text'].slice(0, 400) : '';
}

/**
 * What `$.mcp.call` of `process_watch` resolved to. A server that does not have the tool, or that
 * answers another `v`, is `unsupported`; anything else that is not an answer is an `error`. The text of
 * an error is read only to tell the first from the second and is never kept.
 */
export function parseWatch(answer: unknown): WatchAnswer | WatchFailure {
  const data = parseDataBlock(answer);
  if (data === undefined) {
    return isDict(answer) && answer['isError'] === true && NO_SUCH_TOOL.test(errorText(answer))
      ? 'unsupported'
      : 'error';
  }
  if (!isDict(data)) return 'error';
  if (data['v'] !== 1) return isDict(data) && data['v'] !== undefined ? 'unsupported' : 'error';
  const { cursor } = data;
  if (typeof cursor !== 'string' || cursor === '' || cursor.length > 100) return 'error';
  const live = liveOf(data['live']);
  return {
    cursor,
    changed: data['changed'] === true,
    timedOut: data['timedOut'] === true,
    full: data['full'] === true,
    superseded: data['superseded'] === true,
    reasons: strings(data['reasons']),
    ...(live === undefined ? {} : { live }),
    ...(data['operation'] === undefined ? {} : { operation: data['operation'] }),
    ...(data['progress'] === undefined ? {} : { progress: data['progress'] }),
    read: strings(data['read']),
  };
}

/** Where the session stands, as the loop asks before every call. */
export interface Target {
  /** A project is bound (the phase is not `unbound`): without one the loop does not run. */
  readonly bound: boolean;
  /** The operation the state follows, handed to the server so that it reads its numbers. */
  readonly operation?: string;
}

/** What the loop needs of the world; the mod fills it from `$`, a test from a fake clock. */
export interface WatchEnv {
  now(): Promise<number>;
  after(ms: number, run: () => Promise<void>): unknown;
  /** One call of `process_watch`. It may throw, and it may never come back. */
  call(args: WatchArgs): Promise<unknown>;
  target(): Promise<Target>;
  /** Every result that came back, to count for the connection (the alarm of the band). */
  answered(raw: unknown): Promise<void>;
  /** What a changed answer says (not a timeout, not a superseded wait); never throws, but may. */
  apply(answer: WatchAnswer): Promise<void>;
}

export interface WatchLoop {
  /** Starts the loop when a project is bound and none runs; otherwise does nothing. */
  kick(): void;
  /** True while the server's waits are what moves the mod; false while the poll must run. */
  watching(): boolean;
  /**
   * The operation the newest call asked the server to follow. A wait that hangs keeps the one it was
   * made with, so an operation that appeared since is read by the poll until the next call names it.
   */
  tracking(): string | undefined;
}

export function createWatchLoop(env: WatchEnv): WatchLoop {
  /** Whether a loop runs (a step is waiting or a call hangs); `generation` names the one that counts. */
  let running = false;
  let generation = 0;
  let proven = false;
  let cursor: string | undefined;
  let failures = 0;
  /** No call before this time (the pause after failures, a flood, a dead call). */
  let notBefore = 0;
  let lastAnswerAt = Number.NEGATIVE_INFINITY;
  let inflight: number | undefined;
  let calls = 0;
  let stamps: number[] = [];
  let tracked: string | undefined;

  const fall = (now: number, ms: number): void => {
    proven = false;
    notBefore = now + ms;
  };

  /** Counts an answer toward the flood; true when they are one. A live frame or a bar that moved is not counted. */
  const flooded = (now: number, answer: WatchAnswer): boolean => {
    if (answer.live !== undefined || answer.reasons.includes('progress')) return false;
    stamps = [...stamps.filter((at) => now - at < FLOOD_WINDOW_MS), now];
    return stamps.length > FLOOD_ANSWERS;
  };

  /** A call that has not come back by `DEAD_AFTER_MS` is let go: the loop starts anew after a minute. */
  const watchdog = async (mine: number, id: number): Promise<void> => {
    if (mine !== generation || inflight !== id) return;
    inflight = undefined;
    generation += 1;
    const next = generation;
    const now = await env.now();
    fall(now, FALLBACK_MS);
    env.after(FALLBACK_MS, () => step(next));
  };

  /** One turn of the loop: the delay before the next one, or `undefined` when the loop ends or was let go. */
  const turn = async (mine: number): Promise<number | undefined> => {
    const now = await env.now();
    const target = await env.target();
    if (!target.bound) {
      running = false;
      proven = false;
      return undefined;
    }
    const wait = Math.max(notBefore - now, lastAnswerAt + MIN_GAP_MS - now);
    if (wait > 0) return wait;
    calls += 1;
    const id = calls;
    inflight = id;
    env.after(DEAD_AFTER_MS, () => watchdog(mine, id));
    tracked = target.operation;
    const args: WatchArgs = {
      format: 'data',
      from_panel: true,
      timeout_s: WATCH_TIMEOUT_S,
      ...(cursor === undefined ? {} : { since: cursor }),
      ...(target.operation === undefined ? {} : { operation: target.operation }),
    };
    let raw: unknown;
    try {
      raw = await env.call(args);
    } catch {
      raw = undefined;
    }
    // Let go while it hung: the answer is dropped, and the loop that took over goes on.
    if (mine !== generation || inflight !== id) return undefined;
    inflight = undefined;
    const end = await env.now();
    lastAnswerAt = end;
    await env.answered(raw).catch(() => undefined);
    const parsed = parseWatch(raw);
    if (parsed === 'unsupported') {
      failures = 0;
      cursor = undefined;
      fall(end, UNSUPPORTED_RETRY_MS);
      return UNSUPPORTED_RETRY_MS;
    }
    if (parsed === 'error') {
      failures += 1;
      if (failures < FAILURES_TO_FALLBACK) return RETRY_MS;
      // The first failure after the minute is the second of the next round.
      failures = FAILURES_TO_FALLBACK - 1;
      fall(end, FALLBACK_MS);
      return FALLBACK_MS;
    }
    failures = 0;
    cursor = parsed.cursor;
    if (flooded(end, parsed)) {
      stamps = [];
      fall(end, FALLBACK_MS);
      return FALLBACK_MS;
    }
    proven = true;
    if (parsed.superseded) return SUPERSEDED_PAUSE_MS;
    if (!parsed.timedOut) {
      try {
        await env.apply(parsed);
      } catch {
        // The drawing is a nicety; the loop goes on.
      }
    }
    return 0;
  };

  const step = async (mine: number): Promise<void> => {
    if (mine !== generation) return;
    let delay: number | undefined;
    try {
      delay = await turn(mine);
    } catch {
      delay = RETRY_MS;
    }
    if (delay === undefined || mine !== generation) return;
    env.after(delay, () => step(mine));
  };

  return {
    kick() {
      if (running) return;
      running = true;
      generation += 1;
      const mine = generation;
      env.after(0, () => step(mine));
    },
    watching: () => running && proven,
    tracking: () => tracked,
  };
}

// ---- What an answer asks the mod to do besides drawing ----------------------------------------------

/** An answer that came this long after a read of the status began (or ended) needs no read of its own. */
export const STATUS_COVER_MS = 700;
/**
 * A read the answer asks for waits this long, so that the read a tool hook starts right after the
 * tool's result (the file is written first, the result comes a moment later) can cover it.
 */
export const STATUS_DEBOUNCE_MS = 1_500;

/** True when the answer says to read the status again (a whole picture, or a change the status counts). */
export const wantsStatus = (answer: WatchAnswer): boolean =>
  answer.full || answer.read.includes('status');

/**
 * True when a read of the status already shows what the answer announces: one that began after the
 * write. The server wrote the file about `STATUS_COVER_MS` before the answer came, so only a read that
 * began after that point read the new file. One that began earlier may have read the file as it was,
 * however long it ran after, so it covers nothing: the status is read again (behind a read still
 * running, the gate queues it for when that one ends). Judged when the wait is over, so a read that
 * begins after the answer covers it too.
 */
export function statusCovered(answerAt: number, reads: StatusReads): boolean {
  return (reads.began ?? Number.NEGATIVE_INFINITY) >= answerAt - STATUS_COVER_MS;
}

const ALL_SECTIONS: readonly Section[] = Object.values(SECTIONS).flat();

/**
 * The reasons after which what a section lists may have changed: the state file changed besides the progress
 * (`state`; the server leaves it out of a write of a bar or of the progress of a row, which a long call makes
 * about once a second), an operation ended (`ended`) or a test run did (`runs`).
 */
const SECTION_REASONS: ReadonlySet<string> = new Set(['state', 'ended', 'runs']);

/**
 * The sections of the panel that an answer makes stale: all of them for a whole picture, a change of the
 * state, an end or a run. A frame (`live`), a bar (`progress`) and a number of the tracked operation
 * (`operation`) change none. The panel reads a stale section again when it is entered.
 */
export function staleSections(answer: WatchAnswer): readonly Section[] {
  return answer.full || answer.reasons.some((reason) => SECTION_REASONS.has(reason))
    ? ALL_SECTIONS
    : [];
}
