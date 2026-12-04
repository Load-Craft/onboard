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
  // The contract marks both optional (they have defaults on the server), so the schema reads them
  // as optional and `inheritedOf` refuses an answer without them.
  z.looseObject({
    effective_protected: z.boolean().optional(),
    effective_workload_caps: z.record(z.string(), z.unknown()).nullable().optional(),
  }),
);

export interface Inherited {
  readonly effective_protected: boolean;
  readonly effective_workload_caps: Readonly<Record<string, unknown>> | null;
}

/** The inherited protection and limits of one environment answer; `backend_too_old` when it lacks them. */
export function inheritedOf(item: object): Inherited {
  const parsed = inherited.safeParse(item);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    throw lacksField(typeof field === 'string' ? field : 'effective_protected');
  }
  const { effective_protected: isProtected, effective_workload_caps: caps } = parsed.data;
  if (isProtected === undefined) throw lacksField('effective_protected');
  if (caps === undefined) throw lacksField('effective_workload_caps');
  return { effective_protected: isProtected, effective_workload_caps: caps };
}
