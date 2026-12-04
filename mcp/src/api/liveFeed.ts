// The live numbers of a running test: one subscription per run to the execution socket of the
// backend, held in memory for as long as somebody reads the run.
//
// Reading never waits for the socket. `liveNow` answers at once from the last `live_metrics` frame
// and starts the connection in the background the first time it is asked; the first reading of a
// run therefore has no frame yet and the caller falls back to REST, as it does whenever the socket
// is down or silent. The token goes in the Authorization header only (see `ws/channel.ts`); the
// project is a query parameter.
//
// The subscription belongs to the process, not to the call that opened it: a client abort ends a
// wait, never the run, and the next reading finds the same socket. It ends when
//   - a reading finds the run no longer running, or `endLiveFeed` is called (finish, cancel);
//   - nobody has read or held it for `IDLE_MS` (the waits and polls that wanted it are gone, e.g. aborted);
//   - the run has outlived its planned end by `OVERRUN_S`;
// and it opens only from a reading of an operation of the workspace, never on its own.
//
// A call that waits for a change (`process_watch`) does not read, it holds: `holdLive` keeps the
// subscription for as long as the hold lasts, `IDLE_MS` after it is released, and calls its listener
// with every frame, so that the wait wakes at once. The listener belongs to the subscription and
// stays until it ends, so a frame that comes between two waits is not lost to the next one.

import type { LiveHold, LiveListener, Services, ToolContext } from '../context.js';
import type { Clock } from '../ops/clock.js';
import { openChannel } from '../ws/channel.js';
import type { ChannelHandle } from '../ws/channel.js';

/** A frame older than this is no longer "now": the numbers come from REST. */
export const LIVE_STALE_MS = 5000;
/** The subscription is closed when nobody has read it for this long. */
export const LIVE_IDLE_MS = 30_000;
/** After a failure the socket is tried again no sooner than this, and only when somebody reads. */
export const LIVE_RETRY_MS = 15_000;
/** The subscription is closed this long after the planned end of the run, whoever reads it. */
const OVERRUN_S = 600;
/** Planned length assumed for a run that has none. */
const UNPLANNED_S = 3600;
const OPEN_TIMEOUT_MS = 5000;

/** What the socket says about a run now. */
export interface LiveNow {
  /** Users active now. */
  readonly users: number;
  /** Requests per second. */
  readonly rps: number;
}

/**
 * `down`: lost, opened again after `LIVE_RETRY_MS` when read; `ended`: the backend closed the socket normally (the
 * run is over), so nothing more comes and it is not opened again for this run.
 */
type FeedState = 'opening' | 'open' | 'down' | 'ended';

interface Feed {
  readonly key: string;
  readonly projectId: string;
  readonly id: string;
  readonly stop: AbortController;
  readonly clock: Clock;
  readonly feeds: Map<string, Feed>;
  state: FeedState;
  frame: { readonly users: number; readonly rps: number; readonly at: number } | undefined;
  lastRead: number;
  /** When a failed subscription may be tried again. */
  retryAt: number;
  handle: ChannelHandle<'gatlingExecution'> | undefined;
  readonly listeners: Set<LiveListener>;
  /** How many waits hold the subscription now. */
  holds: number;
  /** Wakes the watching loop (a hold was released, so the idle time starts now). */
  nudge: (() => void) | undefined;
  closed: boolean;
}

/** One map per `Services` (one per server process): runs of one process never see another's. */
const registry = new WeakMap<Services, Map<string, Feed>>();

function feedsOf(services: Services): Map<string, Feed> {
  let feeds = registry.get(services);
  if (feeds === undefined) {
    feeds = new Map();
    registry.set(services, feeds);
  }
  return feeds;
}

function closeFeed(feed: Feed): void {
  feed.closed = true;
  feed.listeners.clear();
  feed.stop.abort();
  feed.handle?.close();
  feed.handle = undefined;
  if (feed.feeds.get(feed.key) === feed) feed.feeds.delete(feed.key);
}

async function follow(
  ctx: Pick<ToolContext, 'config' | 'log'>,
  feed: Feed,
  projectId: string,
  id: string,
): Promise<void> {
  feed.state = 'opening';
  try {
    const handle = await openChannel(
      { config: ctx.config, log: ctx.log, signal: feed.stop.signal },
      {
        channel: 'gatlingExecution',
        params: { execution_id: id },
        query: { project_id: projectId },
        signal: feed.stop.signal,
        clock: feed.clock,
        openTimeoutMs: OPEN_TIMEOUT_MS,
      },
    );
    if (feed.stop.signal.aborted) {
      handle.close();
      return;
    }
    feed.handle = handle;
    feed.state = 'open';
    for await (const frame of handle.frames) {
      if (frame.type === 'live_metrics') {
        feed.frame = {
          users: frame.data.data.active_users,
          rps: frame.data.data.rps,
          at: feed.clock.now(),
        };
        for (const listener of [...feed.listeners]) {
          try {
            listener({ projectId: feed.projectId, id: feed.id, ...feed.frame });
          } catch (error) {
            ctx.log.info('a listener of the live feed failed', { error });
          }
        }
      }
    }
    ctx.log.debug('live feed ended', { execution: id });
    if (feed.stop.signal.aborted) return;
    // a normal close of the backend (the frames ended without an error): the run is over
    feed.handle = undefined;
    feed.frame = undefined;
    feed.state = 'ended';
    return;
  } catch (error) {
    if (feed.stop.signal.aborted) return;
    ctx.log.info('live feed unavailable, the numbers come from REST', { execution: id, error });
  }
  if (feed.stop.signal.aborted) return;
  feed.handle = undefined;
  feed.frame = undefined;
  feed.state = 'down';
  feed.retryAt = feed.clock.now() + LIVE_RETRY_MS;
}

/** Closes the subscription when nobody reads or holds it any more or the run has outlived its plan. */
async function watch(feed: Feed, deadline: number): Promise<void> {
  while (!feed.stop.signal.aborted) {
    const now = feed.clock.now();
    // a hold is a reading that never stops: the idle time runs from its release
    if (feed.holds > 0) feed.lastRead = now;
    const wait = Math.min(feed.lastRead + LIVE_IDLE_MS - now, deadline - now);
    if (wait <= 0) {
      closeFeed(feed);
      return;
    }
    const woken = new AbortController();
    feed.nudge = () => {
      woken.abort();
    };
    try {
      await feed.clock.sleep(wait, AbortSignal.any([feed.stop.signal, woken.signal]));
    } catch {
      if (feed.stop.signal.aborted) return;
    }
  }
}

/** The subscription of a run, started in the background when there is none. */
function feedOf(
  ctx: Pick<ToolContext, 'config' | 'log' | 'clock' | 'services'>,
  projectId: string,
  id: string,
  plannedS: number | null,
): { readonly feed: Feed; readonly created: boolean } {
  const feeds = feedsOf(ctx.services);
  const key = `${projectId}/${id}`;
  const now = ctx.clock.now();
  const found = feeds.get(key);
  if (found !== undefined) return { feed: found, created: false };
  const feed: Feed = {
    key,
    projectId,
    id,
    stop: new AbortController(),
    clock: ctx.clock,
    feeds,
    state: 'opening',
    frame: undefined,
    lastRead: now,
    retryAt: 0,
    handle: undefined,
    listeners: new Set(),
    holds: 0,
    nudge: undefined,
    closed: false,
  };
  feeds.set(key, feed);
  void follow(ctx, feed, projectId, id);
  void watch(feed, now + ((plannedS ?? UNPLANNED_S) + OVERRUN_S) * 1000);
  return { feed, created: true };
}

/**
 * What the socket says about run `id` of project `projectId` now, or `undefined` when it says
 * nothing: no frame yet, a frame older than `LIVE_STALE_MS`, or no open socket. Never waits.
 * The first reading opens the subscription in the background; `plannedS` bounds its life.
 */
export function liveNow(
  ctx: Pick<ToolContext, 'config' | 'log' | 'clock' | 'services'>,
  projectId: string,
  id: string,
  plannedS: number | null,
): LiveNow | undefined {
  const now = ctx.clock.now();
  const { feed, created } = feedOf(ctx, projectId, id, plannedS);
  if (created) return undefined;
  feed.lastRead = now;
  if (feed.state === 'down' && now >= feed.retryAt) void follow(ctx, feed, projectId, id);
  const frame = feed.frame;
  if (feed.state !== 'open' || frame === undefined || now - frame.at > LIVE_STALE_MS) {
    return undefined;
  }
  return { users: frame.users, rps: frame.rps };
}

/**
 * Holds the subscription of run `id` for a wait: it is opened in the background when there is none and
 * kept for as long as the hold lasts, and `listener` hears every frame until the subscription ends. The
 * same listener is added once, however often a wait holds. Never waits for the socket.
 */
export function holdLive(
  ctx: Pick<ToolContext, 'config' | 'log' | 'clock' | 'services'>,
  projectId: string,
  id: string,
  plannedS: number | null,
  listener: LiveListener,
): LiveHold {
  const { feed } = feedOf(ctx, projectId, id, plannedS);
  feed.holds += 1;
  feed.listeners.add(listener);
  let released = false;
  return {
    closed: () => feed.closed,
    poke: () => {
      if (!feed.closed && feed.state === 'down' && feed.clock.now() >= feed.retryAt) {
        void follow(ctx, feed, projectId, id);
      }
    },
    release: () => {
      if (released) return;
      released = true;
      feed.holds -= 1;
      feed.lastRead = feed.clock.now();
      feed.nudge?.();
    },
  };
}

/** Closes the subscription of a run that ended, was stopped or is no longer followed. */
export function endLiveFeed(
  ctx: Pick<ToolContext, 'services'>,
  projectId: string,
  id: string,
): void {
  const feeds = registry.get(ctx.services);
  const feed = feeds?.get(`${projectId}/${id}`);
  if (feed !== undefined) closeFeed(feed);
}
