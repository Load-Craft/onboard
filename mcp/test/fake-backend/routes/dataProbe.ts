// `POST …/gatling/feeders/{feeder_id}/probe` of the fake backend: one sign-in (or lookup) of a slot against the
// target, with row 1 of the dataset. The fake signs in by itself and answers what a test planted (the default is a
// sign-in that works); a protected environment is refused without `confirm_protected`, as the backend does. Every
// request is kept for the test to compare, the credential never being in it.

import type { components } from '../../../src/http/generated/api.js';
import { FakeHttpError, type Fake } from '../server.js';
import type { Store } from '../store.js';
import { SHOP_COLLECTIONS, type ShopScenario } from '../worlds/shop.js';
import {
  effectiveOfEnvironment,
  type StoredEnvironment as Environment,
} from '../environmentView.js';

type ProbeBody = components['schemas']['ProbeFeederBody'];
type ProbeResult = components['schemas']['ProbeResult'];

const PLANS = 'data_probe_plans';
const CALLS = 'data_probe_calls';

/** What the next probe of a dataset answers: a result, or a refusal with a status and a body. */
export interface ProbePlan {
  readonly result?: Partial<ProbeResult>;
  readonly refuse?: { readonly status: number; readonly body: { readonly detail: unknown } };
}

export const SIGN_IN: ProbeResult = {
  kind: 'auth',
  ok: true,
  status_code: 200,
  latency_ms: 140,
  detail: 'POST /auth/login → 200',
  sampled: 'user1@… (row 1)',
};

export function planProbe(store: Store, feederId: string, plan: ProbePlan): void {
  const plans = store.collection<{ id: string; plan: ProbePlan }>(PLANS);
  plans.delete(feederId);
  plans.insert({ id: feederId, plan });
}

/** The bodies of the probes the fake took, in order. */
export function probeBodies(store: Store): ProbeBody[] {
  return store
    .collection<{ id: string; body: ProbeBody }>(CALLS)
    .list()
    .map((call) => call.body);
}

const registered = new WeakSet<Fake>();

export function registerDataProbeRoutes(fake: Fake): void {
  if (registered.has(fake)) return;
  registered.add(fake);
  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/gatling/feeders/{feeder_id}/probe',
    (req, store) => {
      store
        .collection(SHOP_COLLECTIONS.projects)
        .require(req.params.project_id, `Project not found: ${req.params.project_id}`);
      const feederId = req.params.feeder_id;
      store.collection(SHOP_COLLECTIONS.feeders).require(feederId, 'Feeder not found');
      const body = req.body as ProbeBody;
      store.collection<{ id: string; body: ProbeBody }>(CALLS).insert({ id: store.newId(), body });
      const plan =
        store.collection<{ id: string; plan: ProbePlan }>(PLANS).get(feederId)?.plan ?? {};
      const scenario = store
        .collection<ShopScenario>(SHOP_COLLECTIONS.scenarios)
        .get(body.scenario_id);
      if (scenario === undefined) throw new FakeHttpError(404, { detail: 'Scenario not found' });
      if (!(body.slot in scenario.slot_bindings)) {
        throw new FakeHttpError(404, { detail: `Slot '${body.slot}' not found in scenario` });
      }
      const environments = store.collection<Environment>(SHOP_COLLECTIONS.environments);
      const env =
        body.environment_id == null
          ? environments.list().find((one) => one.is_default)
          : environments.get(body.environment_id);
      if (env === undefined) {
        throw new FakeHttpError(409, {
          detail: { code: 'environment_not_found', message: 'no environment' },
        });
      }
      // protected by its own flag or by its parent's, as the backend reads it
      if (
        effectiveOfEnvironment(store, env).effective_protected &&
        body.confirm_protected !== true
      ) {
        throw new FakeHttpError(409, {
          detail: {
            code: 'protected_environment_requires_confirmation',
            message: 'The environment is protected: confirm to probe it.',
            environment_name: env.name,
          },
        });
      }
      if (plan.refuse !== undefined) throw new FakeHttpError(plan.refuse.status, plan.refuse.body);
      return { status: 200, body: { ...SIGN_IN, ...plan.result } };
    },
  );
}
