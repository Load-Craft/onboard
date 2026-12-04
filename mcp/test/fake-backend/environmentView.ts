// An environment as the fake answers it: what the store keeps (its own fields) plus what it inherits from
// its parent, computed at the time of the answer as the backend does it
// (the backend's environment inheritance): protected by its own flag or by its parent's
// (`effective_protection`), held to its own caps when it sets any, else to its parent's.

import type { components } from '../../src/http/generated/api.js';
import type { Fake, Store } from './server.js';

type EnvironmentResponse = components['schemas']['EnvironmentResponse'];

/** What the fake stores of an environment: its own fields only. */
export type StoredEnvironment = Omit<
  EnvironmentResponse,
  'effective_protected' | 'effective_workload_caps'
>;

/** The name of the collection of environments (`SHOP_COLLECTIONS.environments`). */
const ENVIRONMENTS = 'environments';

type Caps = EnvironmentResponse['workload_caps'];

/** `has_configured_caps`: a key that is present and not null is a limit. */
function hasCaps(caps: Caps | undefined): boolean {
  return caps != null && (caps['max_vu'] != null || caps['max_rps'] != null);
}

/** The protection and the caps a run on `env` is held to. */
export function effectiveOfEnvironment(
  store: Store,
  env: StoredEnvironment,
): Pick<EnvironmentResponse, 'effective_protected' | 'effective_workload_caps'> {
  const parent =
    env.parent_environment_id == null
      ? undefined
      : store.collection<StoredEnvironment>(ENVIRONMENTS).get(env.parent_environment_id);
  const own = env.workload_caps ?? null;
  return {
    effective_protected: env.protected === true || parent?.protected === true,
    effective_workload_caps:
      !hasCaps(own) && hasCaps(parent?.workload_caps) ? (parent?.workload_caps ?? null) : own,
  };
}

/** The environment as the backend answers it. */
export function environmentView(store: Store, env: StoredEnvironment): EnvironmentResponse {
  return { ...env, ...effectiveOfEnvironment(store, env) };
}

/**
 * Makes the next `count` reads of the project's environment list answer as a backend from before the
 * environment inheritance did: its own fields only, without `effective_protected` and
 * `effective_workload_caps` (an answer the snapshot no longer allows, so outside the contract).
 */
export function answerListWithoutInheritance(fake: Fake, projectId: string, count = 5): void {
  const items = fake.store
    .collection<StoredEnvironment>(ENVIRONMENTS)
    .list((env) => env.project_id === projectId);
  for (let at = 0; at < count; at += 1) {
    fake.faults.next(
      'GET',
      `/api/v1/projects/${projectId}/environments`,
      { status: 200, body: { items, total: items.length } },
      { outsideContract: true },
    );
  }
}
