// `process_watch` (module process): For the LoadCraft mod: waits up to timeout_s for a change of
// the workspace state or of the tracked operation; returns at once on a change. Models do not call
// it.
// The name, the description, the class, the consent level, the annotations and the log templates are the
// catalog's (meta.generated.ts); this file holds the input, the wait and the view.
// It reads the state file and the live socket of a running test, and the tracked operation from REST at most once
// in 5 s; with nothing tracked it asks the backend nothing (`ops/watch.ts`). A call without `from_panel`
// is refused: the model has nothing to look for here.
// Log: args "{timeout_s}s", result "changed {changed}": the data of the result carries the fields.

import * as z from 'zod';

import { ToolError } from '../../errors.js';
import { snapshotOperation, type OperationSnapshot } from '../../ops/operation.js';
import { formatCursor, watchState, type LiveAnswer, type WatchReason } from '../../ops/watch.js';
import { renderDataBlock } from '../../render/dataBlock.js';
import { moduleTool } from '../moduleTool.js';
import { ALL_OPERATION_KINDS } from '../operationKinds.js';
import { progressData, type ProgressData } from './getStatus.js';
import { PROCESS_WATCH } from './meta.generated.js';

/** The data of an answer (`format: "data"`, contract number `v: 1`). */
export interface WatchData {
  readonly v: 1;
  /** `<epoch>.<revision>.<seq>`: the `since` of the next call. */
  readonly cursor: string;
  readonly changed: boolean;
  readonly timedOut: boolean;
  /** The mod reads the whole state: the cursor was missing, of another file or of a restarted server. */
  readonly full?: true;
  /** A third wait on the connection took this one's place. */
  readonly superseded?: true;
  readonly reasons?: readonly WatchReason[];
  /** The newest `live_metrics` frame of a running test (the tracked one's first): users now and requests per second. */
  readonly live?: LiveAnswer;
  /** The tracked operation as `process_get_status` with `operation` gives it, read from REST at most once in 5 s. */
  readonly operation?: OperationSnapshot;
  /** The bars, as `process_get_status` gives them with `progress`. */
  readonly progress?: ProgressData;
  /** What the mod is to read again: the status, once, through its gate. */
  readonly read?: readonly 'status'[];
}

export const processWatch = moduleTool(PROCESS_WATCH, {
  title: 'For the LoadCraft mod',
  input: {
    since: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        'The cursor of the previous answer; without it the answer is the current state and a cursor.',
      ),
    timeout_s: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(20)
      .describe('Seconds to wait for a change (1-25).'),
    operation: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'An operation handle (<kind>:<id>) whose phase and status changes also end the wait.',
      ),
    from_panel: z
      .boolean()
      .default(false)
      .describe('Set only by the LoadCraft mod; a call without it is refused.'),
  },
  async run(ctx, args) {
    if (!args.from_panel) throw new ToolError('watch_mod_only');
    const result = await watchState(ctx, {
      since: args.since,
      timeoutS: args.timeout_s,
      operation: args.operation,
      readOperation: async (handle) => ({
        ...(await snapshotOperation(ctx, ALL_OPERATION_KINDS, handle)),
        v: 1,
      }),
    });
    const cursor = formatCursor(result.cursor);
    if (result.kind === 'timeout') {
      const data: WatchData = { v: 1, cursor, changed: false, timedOut: true };
      return { status: 'done', data };
    }
    if (result.kind === 'superseded') {
      const data: WatchData = { v: 1, cursor, changed: false, timedOut: false, superseded: true };
      return { status: 'done', data };
    }
    const data: WatchData = {
      v: 1,
      cursor,
      changed: true,
      timedOut: false,
      ...(result.full ? { full: true as const } : {}),
      reasons: result.reasons,
      ...(result.live === undefined ? {} : { live: result.live }),
      ...(result.operation === undefined ? {} : { operation: result.operation }),
      progress: progressData(ctx),
      ...(result.read ? { read: ['status' as const] } : {}),
    };
    return { status: 'done', data };
  },
  render(data: WatchData, t, args) {
    if (args.format === 'data') return renderDataBlock(data);
    if (data.superseded === true) return t('process_watch.superseded');
    if (data.timedOut) return t('process_watch.timed_out');
    if (data.full === true) return t('process_watch.full');
    return t('process_watch.changed', { reasons: (data.reasons ?? []).join(', ') });
  },
});
