// Vitest file (see status.spec.ts for the name). The loop that waits for changes of the workspace with
// `process_watch`, on a clock that moves only when the test says; one `it` for each row of the table of
// the return to the poll.
import { describe, expect, it } from 'vitest';

import {
  DEAD_AFTER_MS,
  FALLBACK_MS,
  FLOOD_ANSWERS,
  FLOOD_WINDOW_MS,
  MIN_GAP_MS,
  UNSUPPORTED_RETRY_MS,
  WATCH_TIMEOUT_S,
  STATUS_COVER_MS,
  createWatchLoop,
  parseWatch,
  staleSections,
  statusCovered,
  wantsStatus,
} from '../src/watch.js';
import { block, changed, failure, makeKit } from './watchKit.js';

const H = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const full = (cursor = 'e1.1.s0-0'): unknown =>
  block({ v: 1, cursor, changed: true, timedOut: false, full: true, reasons: ['state'] });

describe('parseWatch', () => {
  it('reads an answer of contract 1', () => {
    const parsed = parseWatch(
      block({
        v: 1,
        cursor: 'e1.4.s0-2',
        changed: true,
        timedOut: false,
        reasons: ['live', 'operation', 'x-new'],
        live: { handle: H, rps: 640, users: 120, at: '2026-12-02T10:00:00.000Z' },
        read: ['status'],
      }),
    );
    expect(parsed).toMatchObject({
      cursor: 'e1.4.s0-2',
      changed: true,
      full: false,
      superseded: false,
      reasons: ['live', 'operation', 'x-new'],
      live: { handle: H, rps: 640, users: 120 },
      read: ['status'],
    });
  });

  it('says a version it does not know, and a server that has no such tool, are unsupported', () => {
    expect(parseWatch(block({ v: 2, cursor: 'a.1.b', changed: false, timedOut: true }))).toBe(
      'unsupported',
    );
    expect(parseWatch(failure('MCP error -32602: Tool process_watch not found'))).toBe(
      'unsupported',
    );
    expect(parseWatch(failure('[unknown_tool] process_watch'))).toBe('unsupported');
  });

  it('takes anything else that is not an answer for a failure', () => {
    expect(parseWatch(undefined)).toBe('error');
    expect(parseWatch(failure('[not_logged_in] sign in'))).toBe('error');
    expect(parseWatch(block({ v: 1, changed: true }))).toBe('error');
    expect(parseWatch(block({ v: 1, cursor: '', changed: true, timedOut: false }))).toBe('error');
    expect(parseWatch(block({ operation: H }))).toBe('error');
  });

  it('drops a live frame of a shape it does not know and keeps the rest', () => {
    const parsed = parseWatch(
      block({
        v: 1,
        cursor: 'e1.4.s0-2',
        changed: true,
        timedOut: false,
        reasons: ['live'],
        live: { handle: H, rps: 'many' },
      }),
    );
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toHaveProperty('live');
  });
});

describe('createWatchLoop', () => {
  it('waits at rest: one hanging call, no other, and the cursor goes back each time', async () => {
    const kit = makeKit();
    const loop = createWatchLoop(kit.env);
    loop.kick();
    await kit.clock.advance(0);
    expect(kit.server.calls).toHaveLength(1);
    expect(kit.server.calls[0]?.args).toEqual({
      format: 'data',
      from_panel: true,
      timeout_s: WATCH_TIMEOUT_S,
    });
    // The first answer is the whole picture and the cursor to go on from.
    kit.server.emit({ full: true });
    await kit.clock.advance(MIN_GAP_MS);
    expect(kit.server.calls).toHaveLength(2);
    expect(kit.server.calls[1]?.args.since).toBe('e1.1.s0-0');
    expect(loop.watching()).toBe(true);
    // Nothing changes: it times out and asks again, at once.
    await kit.clock.advance(WATCH_TIMEOUT_S * 1000 + MIN_GAP_MS);
    expect(kit.server.calls).toHaveLength(3);
    expect(kit.server.calls[2]?.args.since).toBe('e1.1.s0-0');
    expect(kit.applied).toHaveLength(1);
  });

  it('applies an answer that changed, and asks again no sooner than the minimum gap', async () => {
    const kit = makeKit();
    kit.server.script = (_call, n) => (n === 1 ? { answer: changed(1) } : { hang: true });
    createWatchLoop(kit.env).kick();
    await kit.clock.advance(0);
    expect(kit.applied).toHaveLength(1);
    expect(kit.server.calls).toHaveLength(1);
    await kit.clock.advance(MIN_GAP_MS - 1);
    expect(kit.server.calls).toHaveLength(1);
    await kit.clock.advance(1);
    expect(kit.server.calls).toHaveLength(2);
  });

  it('does not apply a timed out answer, nor a superseded one', async () => {
    const kit = makeKit();
    const loop = createWatchLoop(kit.env);
    loop.kick();
    await kit.clock.advance(0);
    await kit.clock.advance(WATCH_TIMEOUT_S * 1000 + MIN_GAP_MS);
    expect(kit.applied).toHaveLength(0);
    expect(kit.server.calls).toHaveLength(2);
    kit.server.answerAll(
      block({ v: 1, cursor: 'e1.0.s0-0', changed: false, timedOut: false, superseded: true }),
    );
    await kit.clock.advance(500);
    // A superseded wait does not call again at once: another wait took its place.
    expect(kit.server.calls).toHaveLength(2);
    await kit.clock.advance(1000);
    expect(kit.server.calls).toHaveLength(3);
    expect(kit.applied).toHaveLength(0);
    expect(loop.watching()).toBe(true);
  });

  it('names the tracked operation in the next call', async () => {
    const kit = makeKit();
    kit.target.operation = H;
    createWatchLoop(kit.env).kick();
    await kit.clock.advance(0);
    expect(kit.server.calls[0]?.args.operation).toBe(H);
    kit.target.operation = undefined;
    kit.server.emit();
    await kit.clock.advance(MIN_GAP_MS);
    expect(kit.server.calls[1]?.args).not.toHaveProperty('operation');
  });

  it('says which operation the newest call follows, so the poll can read one that came after it', async () => {
    const kit = makeKit();
    const loop = createWatchLoop(kit.env);
    loop.kick();
    await kit.clock.advance(0);
    expect(loop.tracking()).toBeUndefined();
    // An operation appears while the wait hangs: the wait does not know it until the next call.
    kit.target.operation = H;
    expect(loop.tracking()).toBeUndefined();
    kit.server.emit();
    await kit.clock.advance(MIN_GAP_MS);
    expect(loop.tracking()).toBe(H);
  });

  it('is one loop: a second kick, or a late answer, starts no second call', async () => {
    const kit = makeKit();
    const loop = createWatchLoop(kit.env);
    loop.kick();
    loop.kick();
    await kit.clock.advance(0);
    loop.kick();
    await kit.clock.advance(1000);
    expect(kit.server.calls).toHaveLength(1);
  });

  it('starts only with a project, and stops when it is gone', async () => {
    const kit = makeKit();
    kit.target.bound = false;
    const loop = createWatchLoop(kit.env);
    loop.kick();
    await kit.clock.advance(1000);
    expect(kit.server.calls).toHaveLength(0);
    expect(loop.watching()).toBe(false);
    // The project is bound: the state changes and the mod kicks.
    kit.target.bound = true;
    loop.kick();
    await kit.clock.advance(0);
    expect(kit.server.calls).toHaveLength(1);
    // Unbound again: the call that hangs comes back, and nothing follows it.
    kit.target.bound = false;
    kit.server.emit();
    await kit.clock.advance(5000);
    expect(kit.server.calls).toHaveLength(1);
    expect(loop.watching()).toBe(false);
    // And a project once more starts it again, once.
    kit.target.bound = true;
    loop.kick();
    loop.kick();
    await kit.clock.advance(0);
    expect(kit.server.calls).toHaveLength(2);
  });

  describe('return to the poll', () => {
    it('row 1: a server without the tool, or of another version, polls as before and tries later', async () => {
      const kit = makeKit();
      kit.server.script = () => ({
        answer: failure('MCP error -32602: Tool process_watch not found'),
      });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(0);
      expect(loop.watching()).toBe(false);
      await kit.clock.advance(UNSUPPORTED_RETRY_MS - 1000);
      expect(kit.server.calls).toHaveLength(1);
      kit.server.script = () => ({ hang: true });
      await kit.clock.advance(1000);
      expect(kit.server.calls).toHaveLength(2);
      kit.server.emit({ full: true });
      await kit.clock.advance(0);
      expect(loop.watching()).toBe(true);
    });

    it('row 1: a version of the answer it does not know is the same', async () => {
      const kit = makeKit();
      kit.server.script = () => ({
        answer: block({ v: 2, cursor: 'a.1.b', changed: true, timedOut: false }),
      });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(60_000);
      expect(loop.watching()).toBe(false);
      expect(kit.server.calls).toHaveLength(1);
      expect(kit.applied).toHaveLength(0);
    });

    it('row 2: two failures in a row make a minute of poll, and one answer a return to the watch', async () => {
      const kit = makeKit();
      kit.server.script = () => ({ throws: 'socket closed' });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(0);
      expect(kit.server.calls).toHaveLength(1);
      // The first failure is tried again soon, the second ends the watch for a minute.
      await kit.clock.advance(1000);
      expect(kit.server.calls).toHaveLength(2);
      expect(loop.watching()).toBe(false);
      await kit.clock.advance(FALLBACK_MS - 1);
      expect(kit.server.calls).toHaveLength(2);
      kit.server.script = () => ({ hang: true });
      await kit.clock.advance(1);
      expect(kit.server.calls).toHaveLength(3);
      kit.server.emit({ full: true });
      await kit.clock.advance(0);
      expect(loop.watching()).toBe(true);
    });

    it('row 2: the first failure after the minute goes back to the poll at once', async () => {
      const kit = makeKit();
      kit.server.script = () => ({ throws: 'socket closed' });
      createWatchLoop(kit.env).kick();
      await kit.clock.advance(1000 + FALLBACK_MS);
      // Two before the minute, one after it, and it is not tried again for another minute.
      expect(kit.server.calls).toHaveLength(3);
      await kit.clock.advance(FALLBACK_MS - 1000);
      expect(kit.server.calls).toHaveLength(3);
      await kit.clock.advance(1000);
      expect(kit.server.calls).toHaveLength(4);
    });

    it('row 3: a call that outlives timeout_s + 10 s is let go; the next try comes after a minute', async () => {
      const kit = makeKit();
      expect(DEAD_AFTER_MS).toBe((WATCH_TIMEOUT_S + 10) * 1000);
      // A server whose own timeout never fires: the call is never answered.
      const never = new Promise<unknown>(() => undefined);
      kit.env.call = (args) => {
        kit.server.calls.push({ tool: 'process_watch', args, at: kit.clock.now, done: false });
        return never;
      };
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(0);
      expect(kit.server.calls).toHaveLength(1);
      await kit.clock.advance(DEAD_AFTER_MS - 1);
      expect(kit.server.calls).toHaveLength(1);
      await kit.clock.advance(1);
      expect(loop.watching()).toBe(false);
      await kit.clock.advance(FALLBACK_MS - 1);
      expect(kit.server.calls).toHaveLength(1);
      await kit.clock.advance(1);
      expect(kit.server.calls).toHaveLength(2);
    });

    it('row 4: a flood of answers with no live frame makes a minute of poll', async () => {
      const kit = makeKit();
      let n = 0;
      kit.server.script = () => ({ answer: changed((n += 1)) });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(FLOOD_WINDOW_MS);
      // At most FLOOD_ANSWERS + 1 came before the loop gave up.
      expect(kit.server.calls.length).toBeLessThanOrEqual(FLOOD_ANSWERS + 1);
      expect(kit.server.calls.length).toBeGreaterThan(FLOOD_ANSWERS - 1);
      expect(loop.watching()).toBe(false);
      const calls = kit.server.calls.length;
      await kit.clock.advance(FALLBACK_MS - FLOOD_WINDOW_MS - 1000);
      expect(kit.server.calls).toHaveLength(calls);
      kit.server.script = () => ({ hang: true });
      await kit.clock.advance(FLOOD_WINDOW_MS + 2000);
      expect(kit.server.calls.length).toBe(calls + 1);
    });

    it('row 4: answers of progress are not a flood: three operations writing their bars keep the watch', async () => {
      // three calls of the model writing their progress every second: the file changes faster than the loop asks,
      // so every wait comes back at once (at most one each MIN_GAP_MS) with the reason progress
      const kit = makeKit();
      let n = 0;
      kit.server.script = () => ({ answer: changed((n += 1), { reasons: ['progress'] }) });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(60_000);
      expect(kit.server.calls.length).toBeGreaterThan(FLOOD_ANSWERS * 4);
      expect(loop.watching()).toBe(true);
    });

    it('row 4: answers of live frames are not a flood', async () => {
      const kit = makeKit();
      let n = 0;
      kit.server.script = () => ({
        answer: changed((n += 1), {
          reasons: ['live'],
          live: { handle: H, rps: 100, at: '2026-12-02T10:00:00.000Z' },
        }),
      });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(60_000);
      expect(loop.watching()).toBe(true);
      expect(kit.server.calls.length).toBeGreaterThan(FLOOD_ANSWERS * 3);
    });

    it('row 5: a failure that says the server cannot be reached is told, and counts like any other', async () => {
      const kit = makeKit();
      kit.server.script = () => ({ answer: failure('[backend_unreachable] no route') });
      const loop = createWatchLoop(kit.env);
      loop.kick();
      await kit.clock.advance(1000);
      // Each try is one answer for the connection (the alarm of the band counts them), then a minute of quiet.
      expect(kit.answered).toHaveLength(2);
      expect(loop.watching()).toBe(false);
      await kit.clock.advance(FALLBACK_MS - 2000);
      expect(kit.answered).toHaveLength(2);
    });
  });

  it('ignores the answer of a call let go, so a late one makes no second loop', async () => {
    const kit = makeKit();
    const never = new Promise<unknown>(() => undefined);
    let first = true;
    let release: (raw: unknown) => void = () => undefined;
    kit.env.call = (args) => {
      kit.server.calls.push({ tool: 'process_watch', args, at: kit.clock.now, done: false });
      if (first) {
        first = false;
        return new Promise<unknown>((resolve) => {
          release = resolve;
        });
      }
      return never;
    };
    const loop = createWatchLoop(kit.env);
    loop.kick();
    await kit.clock.advance(DEAD_AFTER_MS);
    expect(loop.watching()).toBe(false);
    release(changed(9));
    await kit.clock.advance(0);
    // Not applied, not followed by a call.
    expect(kit.applied).toHaveLength(0);
    expect(kit.server.calls).toHaveLength(1);
    await kit.clock.advance(FALLBACK_MS);
    expect(kit.server.calls).toHaveLength(2);
    expect(kit.server.calls.every((call) => call.args.since === undefined)).toBe(true);
  });

  it('a reload leaves one loop: the new instance begins with no cursor and takes the whole picture', async () => {
    const kit = makeKit();
    const old = createWatchLoop(kit.env);
    old.kick();
    await kit.clock.advance(0);
    kit.server.emit({ full: true });
    await kit.clock.advance(MIN_GAP_MS);
    expect(kit.server.calls[1]?.args.since).toBe('e1.1.s0-0');
    const fresh = createWatchLoop(kit.env);
    fresh.kick();
    await kit.clock.advance(0);
    expect(kit.server.calls[2]?.args).not.toHaveProperty('since');
    // The server holds at most two waits per connection; the third gives the oldest back as superseded.
    expect(kit.server.calls.filter((call) => !call.done)).toHaveLength(2);
    kit.server.answerAll(full('e1.2.s0-0'));
    await kit.clock.advance(MIN_GAP_MS);
    expect(fresh.watching()).toBe(true);
  });

  it('survives an apply that throws', async () => {
    const kit = makeKit();
    kit.env.apply = () => Promise.reject(new Error('drawing failed'));
    createWatchLoop(kit.env).kick();
    await kit.clock.advance(0);
    kit.server.emit();
    await kit.clock.advance(MIN_GAP_MS);
    expect(kit.server.calls).toHaveLength(2);
  });
});

describe('what an answer asks besides drawing', () => {
  const answer = (extra: Record<string, unknown>): ReturnType<typeof parseWatch> =>
    parseWatch(block({ v: 1, cursor: 'e1.1.s0-0', changed: true, timedOut: false, ...extra }));
  const parsed = (extra: Record<string, unknown>) => {
    const value = answer(extra);
    if (typeof value === 'string') throw new Error('not an answer');
    return value;
  };

  it('reads the status for a whole picture and for what the answer says the status counts', () => {
    expect(wantsStatus(parsed({ full: true }))).toBe(true);
    expect(wantsStatus(parsed({ reasons: ['ended'], read: ['status'] }))).toBe(true);
    expect(wantsStatus(parsed({ reasons: ['live'] }))).toBe(false);
    expect(wantsStatus(parsed({ reasons: ['state'] }))).toBe(false);
  });

  it('marks every section stale for a write of the state, an end, a run or a whole picture', () => {
    for (const extra of [
      { reasons: ['state'] },
      { reasons: ['ended'] },
      { reasons: ['runs'] },
      { full: true },
    ]) {
      expect(staleSections(parsed(extra))).toEqual(
        expect.arrayContaining(['docs', 'envs', 'flows', 'runs']),
      );
    }
  });

  it('marks none for a frame, a bar or a number of the tracked operation', () => {
    for (const reasons of [['live'], ['progress'], ['operation'], ['live', 'operation']]) {
      expect(staleSections(parsed({ reasons }))).toEqual([]);
    }
  });

  it('marks none for a read of the status alone: the read names no section', () => {
    expect(staleSections(parsed({ reasons: ['live'], read: ['status'] }))).toEqual([]);
  });

  it('counts only a read that began since the file was written as the read the answer asks for', () => {
    expect(statusCovered(10_000, { running: false, began: 10_000 - STATUS_COVER_MS })).toBe(true);
    expect(statusCovered(10_000, { running: true, began: 9_500 })).toBe(true);
    // began before the write: it may have read the file as it was, however long it ran after
    expect(statusCovered(10_000, { running: true, began: 1_000 })).toBe(false);
    expect(statusCovered(10_000, { running: true })).toBe(false);
    expect(statusCovered(10_000, { running: false, began: 1_000, ended: 9_500 })).toBe(false);
    expect(statusCovered(10_000, { running: false })).toBe(false);
  });
});
