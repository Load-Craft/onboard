/**
 * When the panel is open and the watch says what it shows has changed, the sections of the group in view are
 * read again: a state value that changes is a refresh. Pure scheduling, with no `$`: the clock, the gate and
 * the read come in through `RereadEnv`.
 *
 * The rules: a change is not answered at once but after `REREAD_MS`, so that a burst of changes is one read;
 * a section has at most one wait and one read at a time; a change that a read of the section covers (the read
 * is running, or ended just before the change was seen: the file changed because of that read) asks for
 * nothing more, so a read that itself writes the state cannot start the next one; a panel that is closed
 * (or a section that is not in view when the wait ends) reads nothing, the data is only marked.
 */

import type { StatusReads } from '../state/reader.js';
import { statusCovered } from '../watch.js';
import type { Section } from './place.js';

/** The wait between the change and the read. */
export const REREAD_MS = 1_000;
/** The gate was busy: the read is tried again after this long, this many times in all. */
export const REREAD_RETRY_MS = 1_500;
export const REREAD_ATTEMPTS = 3;

/** When the reads of a section last began and ended, and whether one runs. */
export type ReadSpan = StatusReads;

export interface RereadEnv {
  /** The panel is open. */
  readonly isOpen: () => boolean;
  /** The sections in view: the group the panel is at, with what it needs read beside them. */
  readonly inView: () => readonly Section[];
  readonly now: () => Promise<number>;
  readonly after: (ms: number, run: () => Promise<void>) => void;
  readonly span: (section: Section) => ReadSpan;
  /** Reads the section again (through the gate); false when the gate was busy and nothing was read. */
  readonly read: (section: Section) => Promise<boolean>;
}

/** The sections that wait for their read. */
export interface RereadState {
  readonly waiting: Set<Section>;
}

export const newRereadState = (): RereadState => ({ waiting: new Set() });

async function attempt(
  state: RereadState,
  env: RereadEnv,
  section: Section,
  seenAt: number,
  left: number,
): Promise<void> {
  if (!env.isOpen() || !env.inView().includes(section)) return;
  if (statusCovered(seenAt, env.span(section))) return;
  const done = await env.read(section);
  if (!done && left > 1) {
    state.waiting.add(section);
    env.after(REREAD_RETRY_MS, async () => {
      state.waiting.delete(section);
      await attempt(state, env, section, seenAt, left - 1);
    });
  }
}

/**
 * The watch saw a change at `seenAt` that makes `sections` stale: each of them in view is read again after
 * the wait, when the panel is open. A closed panel schedules nothing.
 */
export function rereadStale(
  state: RereadState,
  env: RereadEnv,
  sections: readonly Section[],
  seenAt: number,
): void {
  if (!env.isOpen()) return;
  const view = env.inView();
  for (const section of sections) {
    if (!view.includes(section) || state.waiting.has(section)) continue;
    state.waiting.add(section);
    env.after(REREAD_MS, async () => {
      state.waiting.delete(section);
      await attempt(state, env, section, seenAt, REREAD_ATTEMPTS);
    });
  }
}
