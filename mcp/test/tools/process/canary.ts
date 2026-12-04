// Sentinel cases of the tools of module process (test/security/canaryCases.ts finds them here). The
// reads of `process_get_status` taint what the backend answers; `process_set_choices` sends no request (`local`), so there is no answer to taint: the case proves that a value that
// looks like a secret is refused and reaches neither the result, the log nor the state file.

import type { Case } from '../../security/canaryCases.js';
import { SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { BACKEND_CANARY, SHAPE_CANARY } from '../../helpers/canary.js';

const RAMP_2000 = { type: 'ramp_concurrency', vusers: 2000, ramp: 600 } as const;

export const CANARY_CASES: readonly Case[] = [
  { tool: 'process_get_status', label: 'summary', stage: 'executed', args: () => ({}) },
  {
    tool: 'process_get_status',
    label: 'format data, names tainted',
    stage: 'executed',
    names: true,
    args: () => ({ format: 'data', detail: 'runs' }),
  },
  {
    tool: 'process_get_status',
    label: 'preflight',
    stage: 'data',
    args: () => ({
      preflight: {
        composition_id: 'checkout',
        environment_id: SHOP_WORLD_IDS.environments.perf,
        profile: RAMP_2000,
      },
      format: 'data',
    }),
  },
  {
    tool: 'process_set_choices',
    label: 'a secret-shaped text in a field of the flows group, refused',
    stage: 'project',
    local: true,
    refusedAs: 'invalid_arguments',
    args: () => ({
      choices: {
        flows: {
          account_ref: `Authorization: Bearer ${SHAPE_CANARY}, password: ${BACKEND_CANARY}`,
        },
      },
    }),
  },
  {
    tool: 'process_watch',
    label: 'the first read of the mod: the state file only, nothing sent to the backend',
    stage: 'project',
    local: true,
    args: () => ({ from_panel: true, format: 'data' }),
  },
  {
    tool: 'process_watch',
    label: 'a call without from_panel, refused',
    stage: 'project',
    local: true,
    refusedAs: 'watch_mod_only',
    args: () => ({ format: 'data' }),
  },
];
