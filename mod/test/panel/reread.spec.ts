// Vitest file (*.spec.ts: see series.spec.ts).
//
// The re-read of an open panel (panel/reread.ts): when the watch says what the panel shows has changed, the
// sections of the group in view are read again after a short wait, through one read at a time; a closed panel
// reads nothing; a change that a read of the section covers asks for no second read, so a read that writes the
// state cannot start the next one.
import { describe, expect, it } from 'vitest';

import {
  REREAD_ATTEMPTS,
  REREAD_MS,
  REREAD_RETRY_MS,
  newRereadState,
  rereadStale,
  type ReadSpan,
  type RereadEnv,
} from '../../src/panel/reread.js';
import type { Section } from '../../src/panel/place.js';
import { FakeClock } from '../watchKit.js';

interface Kit {
  readonly clock: FakeClock;
  readonly reads: Section[];
  readonly env: RereadEnv;
  open: boolean;
  view: readonly Section[];
  spans: Partial<Record<Section, ReadSpan>>;
  /** What the next read answers: true done, false gate busy. */
  answers: boolean[];
  running: number;
  peak: number;
  /** How long a read takes on the clock. */
  takes: number;
  /** How many waits were scheduled. */
  scheduled: number;
}

function kit(): Kit {
  const clock = new FakeClock();
  const state: Kit = {
    clock,
    reads: [],
    open: true,
    view: ['flows', 'scenarios', 'datasets', 'docs'],
    spans: {},
    answers: [],
    running: 0,
    peak: 0,
    takes: 0,
    scheduled: 0,
    env: {
      isOpen: () => state.open,
      inView: () => state.view,
      now: () => Promise.resolve(clock.now),
      after: (ms, run) => {
        state.scheduled += 1;
        clock.after(ms, run);
      },
      span: (section) => state.spans[section] ?? { running: false },
      read: async (section) => {
        state.reads.push(section);
        state.running += 1;
        state.peak = Math.max(state.peak, state.running);
        if (state.takes > 0)
          await new Promise<void>((done) =>
            clock.after(state.takes, () => Promise.resolve(done())),
          );
        state.running -= 1;
        return state.answers.shift() ?? true;
      },
    },
  };
  return state;
}

describe('the re-read of an open panel', () => {
  it('reads a stale section of the group in view once the wait is over, and not before', async () => {
    const k = kit();
    const state = newRereadState();
    rereadStale(state, k.env, ['flows'], k.clock.now);
    await k.clock.advance(REREAD_MS - 1);
    expect(k.reads).toEqual([]);
    await k.clock.advance(1);
    expect(k.reads).toEqual(['flows']);
  });

  it('reads one section once for a burst of changes', async () => {
    const k = kit();
    const state = newRereadState();
    for (let index = 0; index < 5; index += 1) {
      rereadStale(state, k.env, ['flows'], k.clock.now);
      await k.clock.advance(100);
    }
    await k.clock.advance(REREAD_MS);
    expect(k.reads).toEqual(['flows']);
  });

  it('reads every stale section in view, and none outside it', async () => {
    const k = kit();
    rereadStale(newRereadState(), k.env, ['flows', 'scenarios', 'settings', 'runs'], 0);
    await k.clock.advance(REREAD_MS);
    expect(k.reads.sort()).toEqual(['flows', 'scenarios']);
  });

  it('reads nothing when the panel is closed, and nothing when it was closed during the wait', async () => {
    const closed = kit();
    closed.open = false;
    rereadStale(newRereadState(), closed.env, ['flows'], 0);
    await closed.clock.advance(REREAD_MS * 3);
    expect(closed.reads).toEqual([]);
    // a closed panel is only marked: not even a wait is set
    expect(closed.scheduled).toBe(0);

    const during = kit();
    rereadStale(newRereadState(), during.env, ['flows'], 0);
    await during.clock.advance(REREAD_MS / 2);
    during.open = false;
    await during.clock.advance(REREAD_MS);
    expect(during.reads).toEqual([]);
  });

  it('reads nothing for a section the person left during the wait', async () => {
    const k = kit();
    rereadStale(newRereadState(), k.env, ['flows'], 0);
    k.view = ['settings', 'docs', 'envs', 'http'];
    await k.clock.advance(REREAD_MS * 2);
    expect(k.reads).toEqual([]);
  });

  it('does not start a second read of a section while one runs', async () => {
    const k = kit();
    k.takes = 3_000;
    const state = newRereadState();
    rereadStale(state, k.env, ['flows'], 0);
    await k.clock.advance(REREAD_MS);
    expect(k.reads).toEqual(['flows']);
    // a change seen while that read runs: its wait ends while the read still runs
    k.spans['flows'] = { running: true, began: k.clock.now };
    rereadStale(state, k.env, ['flows'], k.clock.now);
    await k.clock.advance(REREAD_MS * 2);
    expect(k.peak).toBe(1);
    expect(k.reads).toEqual(['flows']);
  });

  it('does not read again for the change a read of the section made itself', async () => {
    const k = kit();
    const state = newRereadState();
    rereadStale(state, k.env, ['flows'], 0);
    await k.clock.advance(REREAD_MS);
    expect(k.reads).toEqual(['flows']);
    // the read ended now, and the watch reports the write of the file a moment after it
    k.spans['flows'] = { running: false, began: k.clock.now - 200, ended: k.clock.now };
    rereadStale(state, k.env, ['flows'], k.clock.now + 200);
    await k.clock.advance(REREAD_MS * 2);
    expect(k.reads).toEqual(['flows']);
  });

  it('reads again for a change seen well after the last read', async () => {
    const k = kit();
    const state = newRereadState();
    rereadStale(state, k.env, ['flows'], 0);
    await k.clock.advance(REREAD_MS);
    k.spans['flows'] = { running: false, began: k.clock.now - 200, ended: k.clock.now };
    await k.clock.advance(5_000);
    rereadStale(state, k.env, ['flows'], k.clock.now);
    await k.clock.advance(REREAD_MS);
    expect(k.reads).toEqual(['flows', 'flows']);
  });

  it('tries again when the gate is busy, a few times and no more', async () => {
    const k = kit();
    k.answers = [false, false, false, false, false];
    rereadStale(newRereadState(), k.env, ['flows'], 0);
    await k.clock.advance(REREAD_MS + REREAD_RETRY_MS * 10);
    expect(k.reads).toHaveLength(REREAD_ATTEMPTS);
  });

  it('stops trying once a read is done', async () => {
    const k = kit();
    k.answers = [false, true];
    rereadStale(newRereadState(), k.env, ['flows'], 0);
    await k.clock.advance(REREAD_MS + REREAD_RETRY_MS * 10);
    expect(k.reads).toHaveLength(2);
  });
});
