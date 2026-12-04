// The protection and the load limits an environment's runs are held to: its own, or those its parent
// passes on (`effective_protected`, `effective_workload_caps` of every environment answer). Every
// consent card and every limit of the plugin reads these. A server from before the inheritance does
// not send them; such an answer is `backend_too_old` here, at the read, and never "not protected" or
// "no limits" further on.

import * as z from 'zod';

import { lacksField } from '../http/compat.js';
import { reads, type ResponseOf } from './reads.js';

const inherited = reads<
  ResponseOf<'/api/v1/projects/{project_id}/environments', 'get'>['items'][number]
>()(
  z.looseObject({
    effective_protected: z.boolean(),
    effective_workload_caps: z.record(z.string(), z.unknown()).nullable(),
  }),
);

export type Inherited = z.infer<typeof inherited>;

/** The inherited protection and limits of one environment answer; `backend_too_old` when it lacks them. */
export function inheritedOf(item: object): Inherited {
  const parsed = inherited.safeParse(item);
  if (parsed.success) return parsed.data;
  const field = parsed.error.issues[0]?.path[0];
  throw lacksField(typeof field === 'string' ? field : 'effective_protected');
}
