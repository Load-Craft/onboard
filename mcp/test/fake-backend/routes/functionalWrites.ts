// Write routes of the module functional (src/tools/functional/) for the functional flows and templates: create,
// update, the version snapshot of a flow. They work over the records the seeding functions of
// `routes/functional.ts` fill (`seedFlows`, `seedFlowVersions`, `seedTemplates`), so a test reads back what
// a tool wrote with the read routes. Rules follow the backend: an update is partial (omitted or null fields
// stay as they are); a version label already used for the flow is a 500; an unknown flow or template a 404.
// Registration is idempotent per fake.

import type { components } from '../../../src/http/generated/api.js';
import type { Fake, Store } from '../server.js';
import { FakeHttpError } from '../server.js';
import { SHOP_COLLECTIONS } from '../worlds/shop.js';
import {
  answered,
  put,
  read,
  type FlowDetailBody,
  type FlowVersionBody,
  type RunDetailBody,
  type Seeded,
  requireProject,
  type TemplateDetailBody,
} from './functional.js';

type FlowCreate = components['schemas']['TestFlowCreate'];
type FlowUpdate = components['schemas']['TestFlowUpdate'];
type VersionCreate = components['schemas']['TestFlowVersionCreate'];
type TemplateCreate = components['schemas']['TestTemplateCreate'];
type TemplateUpdate = components['schemas']['TestTemplateUpdate'];

const registered = new WeakSet<Fake>();

/** What the next functional run the project starts does: it is under way, or it ends as given. */
export interface StartPlan {
  readonly status?: RunDetailBody['status'];
  readonly error_message?: string | null;
  /** A failure instead of a start: a status and the `detail` text. */
  readonly failure?: { readonly status: number; readonly detail: unknown };
  /** The sentences the start answers in `warnings` (default: none). */
  readonly warnings?: readonly string[];
}

/** The runs the project starts answer as planned (default: the run ends at once, every flow passed). */
export function seedStartPlan(store: Store, plan: StartPlan): void {
  put(store, 'start-plan', plan);
}

/** Moves a run the fake holds to another status (a run that was under way ends). */
export function setRunStatus(store: Store, runId: string, status: RunDetailBody['status']): void {
  const runs = [...answered(read<Seeded<readonly RunDetailBody[]>>(store, 'runs') ?? [])];
  put(
    store,
    'runs',
    runs.map((run) => (run.id === runId ? { ...run, status } : run)),
  );
}
const STAMP = '2026-11-27T12:00:00Z';

const flows = (store: Store): FlowDetailBody[] => [
  ...answered(read<Seeded<readonly FlowDetailBody[]>>(store, 'flows') ?? []),
];
const templates = (store: Store): TemplateDetailBody[] => [
  ...answered(read<Seeded<readonly TemplateDetailBody[]>>(store, 'templates') ?? []),
];

/** The fields of an update that are given (not omitted, not null). */
function given<T extends object>(body: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined && value !== null),
  ) as Partial<T>;
}

/** The versions (snapshots) a flow holds, newest first. */
export function flowVersionsOf(store: Store, flowId: string): FlowVersionBody[] {
  return [
    ...answered(read<Seeded<readonly FlowVersionBody[]>>(store, `flow-versions:${flowId}`) ?? []),
  ];
}

export function registerFunctionalWriteRoutes(fake: Fake): void {
  if (registered.has(fake)) return;
  registered.add(fake);

  fake.route('POST', '/api/v1/test-flows', (req, store) => {
    const body = req.body as FlowCreate;
    const created: FlowDetailBody = {
      id: store.newId(),
      name: body.name,
      description: body.description ?? null,
      openapi_spec_id: body.openapi_spec_id,
      version: 'main',
      blocks: body.blocks ?? [],
      edges: body.edges ?? [],
      entry_block_id: body.entry_block_id ?? null,
      timeout_ms: body.timeout_ms,
      retry_count: body.retry_count,
      retry_delay_ms: body.retry_delay_ms,
      variables: body.variables ?? {},
      tags: body.tags ?? [],
      blocks_count: (body.blocks ?? []).length,
      is_active: true,
      created_at: STAMP,
      updated_at: STAMP,
      created_by: null,
    };
    put(store, 'flows', [...flows(store), created]);
    return { status: 201, body: created };
  });

  fake.route('PUT', '/api/v1/test-flows/{flow_id}', (req, store) => {
    const all = flows(store);
    const index = all.findIndex((flow) => flow.id === req.params.flow_id);
    const current = all[index];
    if (current === undefined) throw new FakeHttpError(404, { detail: 'Test flow not found' });
    const changes = given(req.body as FlowUpdate);
    const updated = {
      ...current,
      ...changes,
      blocks_count: (changes.blocks ?? current.blocks ?? []).length,
      updated_at: STAMP,
    } as FlowDetailBody;
    all[index] = updated;
    put(store, 'flows', all);
    return { status: 200, body: updated };
  });

  // A snapshot of the flow as it is now under a label; a label the flow already has is a 500.
  fake.route('POST', '/api/v1/test-flows/{flow_id}/versions', (req, store) => {
    const current = flows(store).find((flow) => flow.id === req.params.flow_id);
    if (current === undefined) throw new FakeHttpError(404, { detail: 'Test flow not found' });
    const body = req.body as VersionCreate;
    const versions = flowVersionsOf(store, current.id);
    if (versions.some((entry) => entry.version === body.version)) {
      throw new FakeHttpError(500, { detail: 'Version label already used for this flow' });
    }
    const created: FlowVersionBody = {
      id: store.newId(),
      flow_id: current.id,
      version: body.version,
      created_at: STAMP,
      change_reason: body.change_reason ?? null,
      created_by: null,
    };
    put(store, `flow-versions:${current.id}`, [created, ...versions]);
    const snapshots =
      read<Record<string, FlowDetailBody>>(store, `flow-snapshots:${current.id}`) ?? {};
    put(store, `flow-snapshots:${current.id}`, { ...snapshots, [body.version]: { ...current } });
    return {
      status: 201,
      body: {
        ...created,
        blocks_snapshot: structuredClone(current.blocks ?? []),
        edges_snapshot: structuredClone(current.edges ?? []),
      },
    };
  });

  fake.route('POST', '/api/v1/test-templates', (req, store) => {
    const body = req.body as TemplateCreate;
    const created: TemplateDetailBody = {
      id: store.newId(),
      name: body.name,
      description: body.description ?? null,
      openapi_spec_id: body.openapi_spec_id ?? null,
      api_description: body.api_description,
      flow_definition: body.flow_definition,
      assertions: body.assertions ?? [],
      assertions_count: (body.assertions ?? []).length,
      endpoint_ids: body.endpoint_ids ?? [],
      tags: body.tags ?? [],
      is_active: true,
      created_at: STAMP,
      updated_at: STAMP,
      created_by: null,
    };
    put(store, 'templates', [...templates(store), created]);
    return { status: 201, body: created };
  });

  fake.route('PUT', '/api/v1/test-templates/{template_id}', (req, store) => {
    const all = templates(store);
    const index = all.findIndex((template) => template.id === req.params.template_id);
    const current = all[index];
    if (current === undefined) throw new FakeHttpError(404, { detail: 'Test template not found' });
    const changes = given(req.body as TemplateUpdate);
    const updated = {
      ...current,
      ...changes,
      assertions_count: (changes.assertions ?? current.assertions ?? []).length,
      updated_at: STAMP,
    } as TemplateDetailBody;
    all[index] = updated;
    put(store, 'templates', all);
    return { status: 200, body: updated };
  });

  // The start of a functional run (ad hoc, or the retry of a finished one) and its cancel. A run is kept
  // in the same list the read routes serve, with the flows and test types it was started with.
  const cancelRoute = '/api/v1/projects/{project_id}/executions/{execution_id}/cancel';
  fake.route('POST', cancelRoute, (req, store) => {
    requireProject(store, req.params.project_id);
    const found = [...answered(read<Seeded<readonly RunDetailBody[]>>(store, 'runs') ?? [])].find(
      (run) => run.id === req.params.execution_id,
    );
    if (found === undefined) throw new FakeHttpError(404, { detail: 'Execution not found' });
    setRunStatus(store, found.id, 'cancelled');
    return { status: 200, body: { cancelled: true, message: null } };
  });
  const planOf = (store: Store): StartPlan => read<StartPlan>(store, 'start-plan') ?? {};
  const runsOf = (store: Store): RunDetailBody[] => [
    ...answered(read<Seeded<readonly RunDetailBody[]>>(store, 'runs') ?? []),
  ];
  const createRun = (
    store: Store,
    projectId: string,
    flowIds: readonly string[],
    typeIds: readonly string[],
    environmentId: string | null,
    retryOf: string | null,
  ): RunDetailBody => {
    const plan = planOf(store);
    if (plan.failure !== undefined) {
      throw new FakeHttpError(plan.failure.status, { detail: plan.failure.detail });
    }
    const status = plan.status ?? 'completed';
    const ended = status !== 'running' && status !== 'pending';
    const run: RunDetailBody = {
      id: store.newId(),
      project_id: projectId,
      status,
      execution_type: 'adhoc',
      template_id: null,
      template_name: null,
      environment_id: environmentId,
      environment_name: null,
      triggered_by: 'user-1',
      created_at: STAMP,
      started_at: STAMP,
      completed_at: ended ? STAMP : null,
      duration_ms: ended ? 12_000 : 0,
      total_flows: flowIds.length,
      completed_flows: ended ? flowIds.length : 0,
      passed_flows: status === 'completed' ? flowIds.length : 0,
      failed_flows: status === 'failed' ? flowIds.length : 0,
      total_validations: flowIds.length * typeIds.length,
      passed_validations: status === 'completed' ? flowIds.length * typeIds.length : 0,
      failed_validations: 0,
      error_message: plan.error_message ?? null,
      langgraph_thread_id: null,
      flow_versions: Object.fromEntries(flowIds.map((id) => [id, 1])),
      runtime_params: {},
      config_snapshot: {
        flow_ids: [...flowIds],
        test_type_ids: [...typeIds],
        environment_id: environmentId,
        ...(retryOf === null ? {} : { retry_of: retryOf }),
      },
    };
    put(store, 'runs', [...runsOf(store), run]);
    return run;
  };

  fake.route('POST', '/api/v1/projects/{project_id}/execute', (req, store) => {
    requireProject(store, req.params.project_id);
    const body = req.body as components['schemas']['ExecuteAdhocRequest'];
    const known = new Set(flows(store).map((flow) => flow.id));
    const types = new Set(
      store
        .collection<{ id: string }>(SHOP_COLLECTIONS.testTypes)
        .list()
        .map((t) => t.id),
    );
    if (
      body.flow_ids.some((id) => !known.has(id)) ||
      (body.test_type_ids ?? []).some((id) => !types.has(id))
    ) {
      throw new FakeHttpError(404, { detail: 'Flow or test type not found' });
    }
    const run = createRun(
      store,
      req.params.project_id,
      body.flow_ids,
      body.test_type_ids ?? [],
      body.environment_id ?? null,
      null,
    );
    return {
      status: 200,
      body: {
        execution_id: run.id,
        message: 'Execution started',
        status: run.status,
        warnings: [...(planOf(store).warnings ?? [])],
      },
    };
  });

  fake.route(
    'POST',
    '/api/v1/projects/{project_id}/executions/{execution_id}/retry',
    (req, store) => {
      requireProject(store, req.params.project_id);
      const old = runsOf(store).find((run) => run.id === req.params.execution_id);
      if (old === undefined) throw new FakeHttpError(404, { detail: 'Execution not found' });
      if (old.status === 'pending' || old.status === 'running') {
        throw new FakeHttpError(400, {
          detail: `Cannot retry execution with status: ${old.status}`,
        });
      }
      const snapshot = old.config_snapshot as { flow_ids?: string[]; test_type_ids?: string[] };
      const run = createRun(
        store,
        req.params.project_id,
        snapshot.flow_ids ?? Object.keys(old.flow_versions),
        snapshot.test_type_ids ?? [],
        old.environment_id,
        old.id,
      );
      return {
        status: 200,
        body: {
          execution_id: run.id,
          message: 'Execution started',
          status: run.status,
          warnings: [...(planOf(store).warnings ?? [])],
        },
      };
    },
  );
}
