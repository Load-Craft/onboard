// Vitest file (see status.spec.ts for the name). The budget of the reads of the server while the mod
// waits for changes with `process_watch`: the calls counted by tool on a clock that moves by hand, for a
// workspace at rest for an hour and for a session of ten tool calls of the model and a test of five minutes.
import { describe, expect, it } from 'vitest';

import { type StatusReads } from '../src/state/reader.js';
import {
  FLOOD_ANSWERS,
  MIN_GAP_MS,
  STATUS_DEBOUNCE_MS,
  WATCH_TIMEOUT_S,
  createWatchLoop,
  statusCovered,
  wantsStatus,
} from '../src/watch.js';
import { makeKit } from './watchKit.js';

const H = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** The mod as register.ts wires it, for what costs the server a request: the loop, the debounce, the reads of the status. */
function session() {
  const kit = makeKit();
  const tally: Record<string, number> = {};
  const count = (tool: string): void => void (tally[tool] = (tally[tool] ?? 0) + 1);
  let memory: StatusReads = { running: false };

  /** `readStatus`: one read of the status, 10 to 12 requests of the backend. */
  const readStatus = (): void => {
    count('process_get_status');
    memory = { running: false, began: kit.clock.now, ended: kit.clock.now + 800 };
  };

  const { server } = kit;
  kit.env.call = (args) => {
    count('process_watch');
    return server.call(args);
  };
  kit.env.apply = (answer) => {
    const at = kit.clock.now;
    if (wantsStatus(answer)) {
      kit.clock.after(STATUS_DEBOUNCE_MS, () => {
        if (!statusCovered(at, memory)) readStatus();
        return Promise.resolve();
      });
    }
    return Promise.resolve();
  };
  const loop = createWatchLoop(kit.env);
  /** What the gate remembers of the reads of the status, as a test sets it. */
  const remember = (reads: StatusReads): void => {
    memory = reads;
  };
  return { kit, loop, tally, readStatus, remember };
}

describe('a read of the status that began before the write', () => {
  it('does not cover the answer when it ends after the write: the status is read once more', async () => {
    const { kit, loop, tally, remember } = session();
    loop.kick();
    await kit.clock.advance(0);
    kit.server.emit({ full: true, read: [] });
    await kit.clock.advance(5 * SECOND);
    const before = tally['process_get_status'] ?? 0;
    // a read starts (a hook, the poll) and reads the file ...
    const began = kit.clock.now;
    await kit.clock.advance(1 * SECOND);
    // ... the operation ends and the file is written: the watch says so and asks for the status ...
    kit.server.emit({ changed: true, reasons: ['ended'], read: ['status'] });
    await kit.clock.advance(50);
    // ... and the read that began before the write ends after it
    remember({ running: false, began, ended: kit.clock.now });
    await kit.clock.advance(STATUS_DEBOUNCE_MS + SECOND);
    expect((tally['process_get_status'] ?? 0) - before).toBe(1);
  });
});

describe('the budget of the reads', () => {
  it('a workspace at rest for an hour: the waits, and not one request of the backend', async () => {
    const { kit, loop, tally, readStatus } = session();
    readStatus(); // The read as the session starts.
    const started = { ...tally };
    loop.kick();
    await kit.clock.advance(0);
    // The first answer is the whole picture; the read the session made covers it.
    kit.server.emit({ full: true, read: [] });
    await kit.clock.advance(HOUR);
    expect(tally['process_watch']).toBeLessThanOrEqual(HOUR / (WATCH_TIMEOUT_S * SECOND) + 2);
    expect(tally['process_watch']).toBeGreaterThan(HOUR / (WATCH_TIMEOUT_S * SECOND) - 2);
    // Nothing but the waits: no status, no read of the bars, no operation.
    expect(Object.keys(tally).sort()).toEqual(['process_get_status', 'process_watch']);
    expect(tally['process_get_status']).toBe(started['process_get_status']);
    expect(loop.watching()).toBe(true);
  });

  it('ten calls of the model, a test of five minutes and its end: the status is read as often as a tool hook reads it', async () => {
    const { kit, loop, tally, readStatus } = session();
    readStatus();
    loop.kick();
    await kit.clock.advance(0);
    kit.server.emit({ full: true });
    await kit.clock.advance(MIN_GAP_MS);

    // Ten tool calls of the model. The file is written, the result comes after it, the hook reads
    // the status; the watch answer arrives some 450 ms after the write. Half of the hooks read before the
    // answer, half after it (a slow result): in both orders one read is enough.
    for (let call = 0; call < 10; call += 1) {
      await kit.clock.advance(20 * SECOND);
      const wrote = kit.clock.now;
      const hookAt = call % 2 === 0 ? 50 : 1_000;
      kit.clock.after(hookAt, () => {
        readStatus();
        return Promise.resolve();
      });
      kit.clock.after(450, () => {
        kit.server.emit({ reasons: ['state'], read: ['status'], progress: { v: 1 } });
        return Promise.resolve();
      });
      await kit.clock.advance(3 * SECOND);
      expect(kit.clock.now).toBeGreaterThan(wrote);
    }
    const afterTools = tally['process_get_status'] ?? 0;
    expect(afterTools).toBeLessThanOrEqual(1 + 10);

    // A test of five minutes: a frame a second, the numbers of the operation every five seconds.
    for (let second = 1; second <= 300; second += 1) {
      await kit.clock.advance(SECOND);
      kit.server.emit(
        second % 5 === 0
          ? {
              reasons: ['live', 'operation'],
              live: { handle: H, rps: 500, users: 50, at: 'x' },
              operation: { operation: H },
            }
          : { reasons: ['live'], live: { handle: H, rps: 500, users: 50, at: 'x' } },
      );
    }
    // The end: the file says an operation and a run ended; one read of the status.
    await kit.clock.advance(MIN_GAP_MS);
    kit.server.emit({ reasons: ['ended', 'runs', 'state'], read: ['status'], progress: { v: 1 } });
    await kit.clock.advance(5 * SECOND);

    // The budget: at most 12 reads of the status (10 tools, the start, the end), no read of the bars, and
    // at most one answer of the waits a second.
    expect(tally['process_get_status']).toBeLessThanOrEqual(12);
    expect(tally['process_get_status']).toBeGreaterThanOrEqual(afterTools + 1);
    expect(tally['process_watch']).toBeLessThanOrEqual(330);
    expect(loop.watching()).toBe(true);
    // Everything the loop asked was a wait or one of the reads above.
    expect(Object.keys(tally).sort()).toEqual(['process_get_status', 'process_watch']);
  });

  it('writes of the state at the rate of a flood send the mod back to the poll for a minute', async () => {
    const { kit, loop, tally } = session();
    loop.kick();
    await kit.clock.advance(0);
    for (let n = 0; n < FLOOD_ANSWERS + 5; n += 1) {
      kit.server.emit({ reasons: ['state'] });
      await kit.clock.advance(MIN_GAP_MS);
    }
    expect(loop.watching()).toBe(false);
    // A minute of the poll: no call of the watch in it.
    const before = tally['process_watch'];
    await kit.clock.advance(MINUTE - 2 * SECOND);
    expect(tally['process_watch']).toBe(before);
  });
});
