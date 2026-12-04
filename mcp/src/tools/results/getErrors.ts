// `results_get_errors` (module results): the error groups of a run (status or kind, how many
// requests, which endpoints) or one group by its hash, with the console lines folded into it. The
// requests behind a group, with what they sent and got back, are the job of `results_get_traces`;
// the view points there.
// The name, the description, the class, the consent level, the annotations and the log templates
// are the catalog's (meta.generated.ts); this file holds the input, the reads and the view. The
// reads and the masking of every text of the run are in `failures.ts`.
// Log: args "{run_id}", result "{groups} error groups": the log values carry the handle, the number
// of groups is the length of the list `groups` of the data.

import * as z from 'zod';

import type { ErrorsData } from '../../render/views/failures.js';
import { renderErrors } from '../../render/views/failures.js';
import { projectIdOf, runIdArgument, runOf } from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { readRunError, readRunErrors } from './failures.js';
import { RESULTS_GET_ERRORS } from './meta.generated.js';

export const resultsGetErrors = moduleTool(RESULTS_GET_ERRORS, {
  title: 'Get the errors of a run',
  input: {
    run_id: runIdArgument(),
    hash: z
      .string()
      .min(1)
      .max(120)
      .optional()
      .describe(
        'One error group by its hash from an earlier list (http-400, unmet_check); without it, every group.',
      ),
  },
  async run(ctx, args) {
    const projectId = projectIdOf(ctx, undefined);
    const { id, run } = await runOf(ctx, projectId, args.run_id);
    if (args.hash !== undefined) {
      const group = await readRunError(ctx, projectId, id, args.hash.trim());
      const data: ErrorsData = {
        run,
        one: true,
        groups: [group],
        seriesSource: 'prometheus',
        retention: null,
      };
      return { status: 'done', data, update: { log: { values: { run_id: run } } } };
    }
    const errors = await readRunErrors(ctx, projectId, id);
    const data: ErrorsData = {
      run,
      one: false,
      groups: errors.groups,
      seriesSource: errors.seriesSource,
      retention: errors.retention,
    };
    return {
      status: 'done',
      data,
      update: { log: { values: { run_id: run } } },
    };
  },
  render: renderErrors,
});
