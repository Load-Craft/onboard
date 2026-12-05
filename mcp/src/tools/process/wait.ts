// `process_wait` (module process): Wait on a running operation by handle; returns the starting tool's
// result, or the handle again when the call times out.
// The name, the description, the class, the consent level, the annotations and the log templates are the
// catalog's (meta.generated.ts); this file holds the input, the wait and the view.
// It continues an operation by its handle, in the same call or in a later one. The kind of the handle decides
// what is awaited and how the finished result looks, so the text is the one the tool that started the
// operation draws (`ops/operation.ts`). One call waits at most 100 s; a client abort ends the wait and never
// the operation. The plan handle `flows_describe_journeys` returned (r-xxxxxxxx) is taken for its operation.
// State: what the operation layer writes (operations, steps, problems, pending); nothing of its own.

import * as z from 'zod';

import { maxWaitInput, resumeOperation, viewOperation } from '../../ops/operation.js';
import { isPlanHandle, planOperationHandle } from '../flows/describeJourneys.js';
import { moduleTool } from '../moduleTool.js';
import { ALL_OPERATION_KINDS } from '../operationKinds.js';
import { PROCESS_WAIT } from './meta.generated.js';

/** Any `record_run` handle: the view of the kind does not depend on the id. */
const PLAN_VIEW = 'record_run:0';

export const processWait = moduleTool(PROCESS_WAIT, {
  title: 'Wait for an operation',
  input: {
    operation: z
      .string()
      .min(1)
      .max(200)
      .describe(
        'The operation handle exactly as a tool returned it (<kind>:<id>, e.g. "test_run:0b5c77aa-…"), or the plan handle flows_describe_journeys returned (r-xxxxxxxx).',
      ),
    max_wait_s: maxWaitInput('the operation'),
  },
  run: (ctx, args) =>
    resumeOperation(
      ctx,
      ALL_OPERATION_KINDS,
      isPlanHandle(args.operation) ? planOperationHandle(ctx, args.operation) : args.operation,
      { maxWaitS: args.max_wait_s },
    ),
  render: (data, t, args) =>
    viewOperation(
      ALL_OPERATION_KINDS,
      isPlanHandle(args.operation) ? PLAN_VIEW : args.operation,
      data,
      t,
    ),
});
