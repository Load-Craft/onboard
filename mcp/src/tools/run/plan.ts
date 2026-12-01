// `run_plan` (module run): Plan a run: the nine load profiles for a number of users, what the limits of the
// environment do to each (clamped, or not possible), and optionally whether the data is enough. Level 1, a read.
// The name, the description, the class, the consent level and the annotations are the catalog's
// (meta.generated.ts); this file holds the input, the reads and the view.
// Arguments (the catalog's): `composition_id` (the id or the name of a composition or a scenario; left out: the run
// target chosen for this workspace, `choices.run.target`), `environment_id` (a uuid; left out: `choices.run.env_id`,
// then `ids.env_id`), `target_users`, `include_data`. The plan of a production load from a traffic snapshot is not
// part of this tool yet.
// Reads: the project, the target (compositions and scenarios), the environment and its limits, and, with
// include_data, one data check per profile that can run. It writes nothing; `run_start` takes the `profile` of an entry.

import * as z from 'zod';

import { preflightCompositionFor, preflightScenarioFor, type DataDemand } from '../../api/data.js';
import { listEnvironmentStates } from '../../api/status.js';
import { ToolError } from '../../errors.js';
import { settleAll } from '../../http/operation.js';
import { clampProfile } from '../../profiles/caps.js';
import { plannedDurationSeconds } from '../../profiles/duration.js';
import { buildPresets, type Profile } from '../../profiles/presets.js';
import { renderRunPlan, type ProfileEntry, type ProfilesData } from '../../render/views/runPlan.js';
import { createResolver } from '../../resolve/handles.js';
import { content } from '../moduleCall.js';
import { fromState, projectIdOf } from '../moduleState.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { RUN_PLAN } from './meta.generated.js';

/** A name from the backend, as a view shows it. */
const NAME_LIMIT = 120;

/** Range the backend accepts for `vusers` (`WorkloadBody`). */
const MAX_USERS = 1_000_000;

export const runPlan = moduleTool(RUN_PLAN, {
  title: 'Load profiles',
  input: {
    composition_id: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'The composition or scenario to plan: its id or name; default: the run target chosen for this workspace.',
      ),
    environment_id: uuidArgument()
      .optional()
      .describe('The environment the test will run on; default: the one chosen for runs.'),
    target_users: z
      .number()
      .int()
      .min(1)
      .max(MAX_USERS)
      .describe('How many virtual users the test is to reach.'),
    include_data: z
      .boolean()
      .default(false)
      .describe('Also check whether the data is enough for that load.'),
  },
  async run(ctx, args) {
    const resolver = createResolver(ctx);
    const projectId = projectIdOf(ctx, undefined);
    const wantedTarget = args.composition_id ?? fromState(ctx, 'choices.run.target.id');
    if (typeof wantedTarget !== 'string') {
      throw new ToolError('missing_argument', { params: { name: 'composition_id' } });
    }
    const wantedEnvironment =
      args.environment_id ?? fromState(ctx, 'choices.run.env_id') ?? fromState(ctx, 'ids.env_id');
    if (typeof wantedEnvironment !== 'string') {
      throw new ToolError('missing_argument', { params: { name: 'environment_id' } });
    }
    const [target, environment] = await settleAll([
      resolver.runScenarioTarget(projectId, wantedTarget),
      resolver.environment(projectId, wantedEnvironment),
    ]);
    const states = await listEnvironmentStates(ctx, projectId);
    const state = states.find((candidate) => candidate.name === environment.name);
    if (state === undefined) {
      throw new ToolError('not_found', { params: { available: '' } });
    }

    // A composition is checked by its feeders, a scenario on the environment it would run on (DOKTOR-02).
    const checkFor = (profile: Profile): Promise<DataDemand> =>
      target.kind === 'composition'
        ? preflightCompositionFor(ctx, projectId, target.id, profile)
        : preflightScenarioFor(ctx, projectId, target.id, profile, environment.id);
    const profiles: ProfileEntry[] = await settleAll(
      buildPresets(args.target_users).map(async (preset): Promise<ProfileEntry> => {
        const result = clampProfile(preset.profile, state.caps);
        // A refused profile cannot run, so there is nothing to check data for.
        const data: DataDemand | undefined =
          args.include_data && result.refusal === undefined
            ? await checkFor(result.profile)
            : undefined;
        return {
          n: preset.n,
          type: preset.type,
          label: preset.label,
          isDefault: preset.type === 'smoke',
          profile: preset.profile,
          applied: result.profile,
          clamped: result.clamped,
          ...(result.note === undefined ? {} : { note: result.note }),
          ...(result.refusal === undefined ? {} : { refusal: result.refusal }),
          plannedSeconds: plannedDurationSeconds(result.profile),
          ...(data === undefined ? {} : { data }),
        };
      }),
    );

    const data: ProfilesData = {
      // names from the backend are shown masked, their secrets registered (FIX-76)
      target: { kind: target.kind, name: content(ctx, target.name, NAME_LIMIT) },
      environment: {
        name: content(ctx, state.name, NAME_LIMIT),
        protected: state.protected,
        caps: state.caps,
      },
      targetUsers: args.target_users,
      dataCheck: args.include_data ? 'done' : 'off',
      profiles,
    };
    return { status: 'done', data };
  },
  render: renderRunPlan,
});
