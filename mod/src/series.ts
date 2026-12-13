/**
 * The series (requests per second, and p95) behind the live line of a running test, and the one function that
 * changes the progress state (`ModProgress`, the atom `loadcraft.progress`). Pure: no `$`, no clock,
 * no exception; a function that has nothing to change hands back the same object, so that the
 * caller does not write.
 *
 * The series is fed by the snapshots the poll of the operation in progress reads (poll.ts, every
 * few seconds), so it holds one sample per read and never asks the server for more. It is gathered
 * for every test the poll follows, whether or not a `run_start` call is still waiting for it: the call
 * returns when its wait runs out and the test goes on.
 */

import { shortToolName } from './state/signal.js';
import { INITIAL_PROGRESS, type ModProgress } from './state/types.js';
import { isTerminal, type OperationSnapshot } from './view/status.js';

/** The longest series kept; the oldest sample goes first. */
export const MAX_SAMPLES = 40;

const BLOCKS = '▁▂▃▄▅▆▇█';

/** `samples` with `value` appended; a missing or non-finite value adds nothing. */
export function addSample(
  samples: readonly number[],
  value: number | null | undefined,
  max = MAX_SAMPLES,
): readonly number[] {
  if (typeof value !== 'number' || !Number.isFinite(value)) return samples;
  return [...samples, value].slice(-Math.max(1, max));
}

/**
 * The newest `width` samples as blocks `▁▂▃▄▅▆▇█`, scaled from zero to the highest of them, so that
 * small noise on a steady rate stays a flat line and a ramp-up reads as a ramp. Fewer samples than
 * `width` give a shorter line; no samples (or no room) give an empty one.
 */
export function sparkline(samples: readonly number[], width: number): string {
  if (!(width >= 1)) return '';
  const shown = samples.filter((value) => Number.isFinite(value)).slice(-Math.floor(width));
  if (shown.length === 0) return '';
  const top = Math.max(0, ...shown);
  return shown
    .map((value) => {
      if (top === 0) return BLOCKS.charAt(0);
      const level = Math.round((Math.max(0, value) / top) * (BLOCKS.length - 1));
      return BLOCKS.charAt(level);
    })
    .join('');
}

/** What happens to the progress of the session. */
export type ProgressEvent =
  /** A `run_start` call began: a new series for it. */
  | { readonly kind: 'open'; readonly call: string }
  /** That call returned: its progress is gone. */
  | { readonly kind: 'close'; readonly call: string }
  /** The poll read a snapshot of the operation in progress. */
  | { readonly kind: 'snapshot'; readonly snapshot: OperationSnapshot }
  /** The mod gave up reading the operation. */
  | { readonly kind: 'end' }
  /**
   * The operation the session state follows now (`undefined`: none). A snapshot is read again only while the
   * state follows its operation; once it no longer does (the report was read, the status lists the test no
   * more, another operation took its place) the snapshot would stay as it was last read, mid-run, for good.
   */
  | { readonly kind: 'follow'; readonly handle: string | undefined }
  /** A live frame of the test came (`process_watch`): its rate and users now, no new sample of the series. */
  | {
      readonly kind: 'live';
      readonly handle: string;
      readonly rps: number;
      readonly users?: number;
    };

/** The progress without its open call: what the test that goes on has gathered so far. */
function withoutCall(progress: ModProgress): ModProgress {
  return {
    samples: progress.samples,
    ...(progress.p95 === undefined ? {} : { p95: progress.p95 }),
    ...(progress.snapshot === undefined ? {} : { snapshot: progress.snapshot }),
  };
}

/** The progress with no series and no snapshot, the open call (if any) kept. */
function emptied(progress: ModProgress): ModProgress {
  if (
    progress.samples.length === 0 &&
    (progress.p95 ?? []).length === 0 &&
    progress.snapshot === undefined
  ) {
    return progress;
  }
  return progress.call === undefined ? INITIAL_PROGRESS : { call: progress.call, samples: [] };
}

export function withProgress(progress: ModProgress, event: ProgressEvent): ModProgress {
  switch (event.kind) {
    case 'open':
      return progress.call === event.call &&
        progress.samples.length === 0 &&
        (progress.p95 ?? []).length === 0 &&
        progress.snapshot === undefined
        ? progress
        : { call: event.call, samples: [] };
    case 'close':
      // The call returns when its wait runs out, not when the test ends: what was gathered stays
      // for the line of that test, which the poll goes on reading.
      return progress.call === event.call ? withoutCall(progress) : progress;
    case 'end':
      return emptied(progress);
    case 'follow':
      return progress.snapshot === undefined || progress.snapshot.operation === event.handle
        ? progress
        : emptied(progress);
    case 'snapshot': {
      const { snapshot } = event;
      // A test run, with or without a `run_start` call waiting for it.
      if (snapshot.kind !== 'test_run') return progress;
      if (isTerminal(snapshot)) return emptied(progress);
      const same = progress.snapshot?.operation === snapshot.operation;
      return {
        ...(progress.call === undefined ? {} : { call: progress.call }),
        samples: addSample(same ? progress.samples : [], snapshot.live?.rps),
        p95: addSample(same ? (progress.p95 ?? []) : [], snapshot.live?.p95_ms),
        snapshot,
      };
    }
    case 'live': {
      // Only the test whose snapshot the line shows; the series is fed by the snapshots (a sample each).
      const { snapshot } = progress;
      if (snapshot === undefined || snapshot.operation !== event.handle || isTerminal(snapshot)) {
        return progress;
      }
      const live = snapshot.live ?? { rps: null, p95_ms: null, error_pct: null };
      const users = event.users ?? live.users;
      if (live.rps === event.rps && live.users === users) return progress;
      return {
        ...progress,
        snapshot: {
          ...snapshot,
          live: { ...live, rps: event.rps, ...(users === undefined ? {} : { users }) },
        },
      };
    }
    default:
      return progress;
  }
}

/** The id of a call of `run_start` (and of no other tool), or `undefined`. */
export function runStartCall(tool: unknown, id: unknown): string | undefined {
  return shortToolName(tool) === 'run_start' && typeof id === 'string' && id !== ''
    ? id
    : undefined;
}
