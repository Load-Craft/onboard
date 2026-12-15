// Reads behind `process_get_status`: who is calling, which backend answers, and the state of one project.
// Each read keeps only what the status view shows; the scenario list of the backend carries every
// scenario's full artifact, which never leaves this file.

// Namespace import: the bundler keeps only what is used; `import { z } from 'zod'` pulls in all of zod.
import * as z from 'zod';

import { LoadcraftApiError } from '../http/apiError.js';
import { getMeta, hasCapability } from '../http/compat.js';
import { callOperation } from '../http/operation.js';
import type { ToolContext } from '../context.js';
import { runVerdict, type ExecutionStatus, type VerdictState } from '../report/verdict.js';
import { must, type ApiContext } from './context.js';
import { inheritedOf } from '../contract/environmentInheritance.js';
import { LIST_LIMIT } from './lookup.js';
import { reads, type ResponseOf } from '../contract/reads.js';
import { unmetSteps, type SetupStep } from '../contract/setupGate.js';

export interface Compat {
  readonly backendVersion: string;
  readonly apiRevision: number;
}

// Steps of the setup gate, in the backend's order.
export { SETUP_STEPS, type SetupStep } from '../contract/setupGate.js';

export interface SetupState {
  readonly complete: boolean;
  /** Unmet gate steps, in gate order. */
  readonly missing: SetupStep[];
}

/** What the project holds that flows can be built from, as the setup gate lists its evidence. */
export interface EvidenceState {
  /** An API documentation (OpenAPI or AsyncAPI). */
  readonly docs: boolean;
  /** A HAR recording. */
  readonly recording: boolean;
}

/**
 * How the last connection test of an environment ended, from the backend's `last_probe`: `ok` when
 * every probed address answered, `failed` with the code of the first that did not, `never` when no
 * test ran. No address and no free text: the code is a short word or `unknown`.
 */
export interface EnvProbe {
  readonly state: 'ok' | 'failed' | 'never';
  /** When the backend ran the test (ISO); absent for `never` and for a record without a time. */
  readonly at?: string;
  /** Status of the first probe that did not answer (`blocked`, `unreachable`, `tls_error`…); only for `failed`. */
  readonly code?: string;
}

const PROBE_CODE = /^[a-z][a-z_]{0,31}$/u;

// `last_probe` as `POST …/test-connection` writes it.
const lastProbeSchema = reads<
  ResponseOf<'/api/v1/projects/{project_id}/environments', 'get'>['items'][number]['last_probe']
>()(
  z
    .looseObject({
      checked_at: z.string().optional().catch(undefined),
      ok: z.boolean().optional().catch(undefined),
      results: z
        .array(z.looseObject({ kind: z.string().catch(''), status: z.string().catch('') }))
        .optional()
        .catch(undefined),
    })
    .nullish()
    .catch(null),
);

/** The probe state of one environment, from its `last_probe` column. */
export function probeOf(lastProbe: unknown): EnvProbe {
  const probe = lastProbeSchema.parse(lastProbe);
  if (probe === null || probe === undefined) return { state: 'never' };
  const at = probe.checked_at === undefined ? {} : { at: probe.checked_at };
  const results = probe.results ?? [];
  const bad = results.find((result) => result.status !== 'ok');
  if (bad !== undefined) {
    return { state: 'failed', ...at, code: PROBE_CODE.test(bad.status) ? bad.status : 'unknown' };
  }
  if (results.length > 0 || probe.ok === true) return { state: 'ok', ...at };
  if (probe.ok === false) return { state: 'failed', ...at, code: 'unknown' };
  return { state: 'never' };
}

export interface EnvironmentState {
  /** The backend's id; for a warning's item, not part of the data block. */
  readonly id: string;
  readonly name: string;
  readonly isDefault: boolean;
  readonly protected: boolean;
  readonly active: boolean;
  /** Load limits of the environment; a limit the environment does not set is absent. */
  readonly caps: { readonly maxVu?: number; readonly maxRps?: number };
  /** How the last connection test of the environment ended. */
  readonly probe: EnvProbe;
}

export interface SlotState {
  /** Key of the slot, the value of the `slot` parameter of the data tools. */
  readonly slot: string;
  readonly label: string;
  /**
   * `bound`: a dataset is pinned; `missing`: the self-check waits for it; `open`: neither. The
   * scenario list does not carry pinned datasets, so this reader gives `missing` or `open`.
   */
  readonly state: 'bound' | 'missing' | 'open';
}

export interface ScenarioState {
  readonly id: string;
  readonly name: string;
  readonly sourceFlowId: string | null;
  readonly version: number | null;
  /** Status of the last self-check (`passed`, `waiting_for_data`, …); null before the first one. */
  readonly selfCheck: string | null;
  /** The version of the scenario the last self-check ran on; null before the first or when not told. */
  readonly selfCheckVersion?: number | null;
  readonly slots: SlotState[];
}

export interface RunState {
  readonly id: string;
  readonly status: string;
  readonly scenarioId: string | null;
  readonly compositeId: string | null;
  /** ISO time the load started, or the time the run was created before that; empty when the run carries neither. */
  readonly when: string;
  /** Absent for a status the verdict rule does not know. */
  readonly verdict?: VerdictState;
  /** The environment the run's manifest names, as the backend wrote it; absent when the run has no manifest or none is named. */
  readonly environment?: string;
}

const nullable = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? null);

const identitySchema = reads<ResponseOf<'/api/v1/auth/me', 'get'>>()(
  z.object({ user_id: nullable(z.string()) }),
);

/** The principal of the API token (`GET /api/v1/auth/me`). */
export async function getIdentity(api: ApiContext): Promise<{ userId: string | null }> {
  const data = await must(api.services.http.GET('/api/v1/auth/me', { signal: api.signal }));
  return { userId: identitySchema.parse(data).user_id };
}

/** A scope an API token carries: `read` reads, `run` starts and stops work, `write` changes anything else. */
export type TokenScope = 'read' | 'run' | 'write';
const TOKEN_SCOPES: readonly TokenScope[] = ['read', 'run', 'write'];

/** The API token the plugin calls with: when it stops working and what it may do. */
export interface TokenState {
  /** When the token expires (ISO); every token does. */
  readonly expiresAt: string;
  /** Its scopes, in the order `read`, `run`, `write`. */
  readonly scopes: readonly TokenScope[];
}

/** A backend whose tokens carry scopes and an expiry, and read their own entry at `/api-tokens/self`. */
const TOKEN_SCOPES_CAPABILITY = 'api_token_scopes';

const ownTokenSchema = reads<ResponseOf<'/api/v1/auth/api-tokens/self', 'get'>>()(
  z.object({ expires_at: z.string(), scopes: z.array(z.string()).catch([]) }),
);

/**
 * The entry of the calling token (`GET /api/v1/auth/api-tokens/self`; the list of the user's tokens
 * answers a browser session only). Undefined on a backend without token scopes; null when the credential
 * is not an API token, which the backend answers with 404.
 */
export async function getOwnToken(api: ApiContext): Promise<TokenState | null | undefined> {
  if (!(await hasCapability(api.services.http, TOKEN_SCOPES_CAPABILITY))) return undefined;
  try {
    const data = await must(
      api.services.http.GET('/api/v1/auth/api-tokens/self', { signal: api.signal }),
    );
    const entry = ownTokenSchema.parse(data);
    return {
      // One spelling of the instant (`toISOString` throws on a date the backend could not have meant).
      expiresAt: new Date(entry.expires_at).toISOString(),
      scopes: TOKEN_SCOPES.filter((scope) => entry.scopes.includes(scope)),
    };
  } catch (error) {
    if (error instanceof LoadcraftApiError && error.status === 404) return null;
    throw error;
  }
}

/** Version facts of the backend; throws `backend_too_old` when the plugin cannot work with it. */
export async function getCompat(api: ApiContext): Promise<Compat> {
  const meta = await getMeta(api.services.http);
  return { backendVersion: meta.version, apiRevision: meta.api_revision };
}

/**
 * The gate's verdict (`setup_complete`) and the unmet steps, judged as the gate judges them
 * (the setup gate): an empty category or a missing timestamp is unmet, `needs_review` is not.
 */
export async function getSetupState(api: ApiContext, projectId: string): Promise<SetupState> {
  return (await getSetupFacts(api, projectId)).setup;
}

/** The gate's verdict and the evidence the project holds, from one read of the setup status. */
export async function getSetupFacts(
  api: ApiContext,
  projectId: string,
): Promise<{ readonly setup: SetupState; readonly evidence: EvidenceState }> {
  const data = await must(
    api.services.http.GET('/api/v1/projects/{project_id}/setup/status', {
      params: { path: { project_id: projectId } },
      signal: api.signal,
    }),
  );
  return {
    setup: {
      complete: data.setup_complete,
      missing: unmetSteps(data),
    },
    evidence: {
      docs: data.evidence?.has_openapi === true || data.evidence?.has_asyncapi === true,
      recording: data.evidence?.has_har === true,
    },
  };
}

const capSchema = z.number().positive().optional().catch(undefined);
export const capsSchema = reads<
  ResponseOf<'/api/v1/projects/{project_id}/environments', 'get'>['items'][number]['workload_caps']
>()(
  z
    .object({ max_vu: capSchema, max_rps: capSchema })
    .nullish()
    .catch(null)
    .transform((caps) => ({
      ...(caps?.max_vu === undefined ? {} : { maxVu: caps.max_vu }),
      ...(caps?.max_rps === undefined ? {} : { maxRps: caps.max_rps }),
    })),
);

/** Environments, the default first, then by name (the backend's order). */
export async function listEnvironmentStates(
  api: ApiContext & Pick<ToolContext, 'secrets'>,
  projectId: string,
): Promise<EnvironmentState[]> {
  return (await listEnvironmentFacts(api, projectId)).states;
}

/** The environments and whether any of them has a frontend address, from one read. */
export async function listEnvironmentFacts(
  api: ApiContext & Pick<ToolContext, 'secrets'>,
  projectId: string,
): Promise<{ readonly states: EnvironmentState[]; readonly frontend: boolean }> {
  // The list holds the environments' own secrets: they are registered with the call before any
  // later refusal of LoadCraft can quote them.
  const data = await callOperation(
    api.services.http,
    'list_project_environments_api_v1_projects__project_id__environments_get',
    { path: { project_id: projectId } },
    { signal: api.signal, secrets: api.secrets },
  );
  return {
    states: data.items.map((item) => {
      const inherited = inheritedOf(item);
      return {
        id: item.id,
        name: item.name,
        isDefault: item.is_default,
        // what runs on it are held to: its own protection and limits, or those its parent passes on
        protected: inherited.effective_protected,
        active: item.is_active,
        caps: capsSchema.parse(inherited.effective_workload_caps),
        probe: probeOf(item.last_probe),
      };
    }),
    frontend: data.items.some((item) => (item.frontend_url?.trim() ?? '') !== ''),
  };
}

const scenarioList = reads<ResponseOf<'/api/v1/projects/{project_id}/gatling/scenarios', 'get'>>()(
  z.object({
    scenarios: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        source_flow_id: nullable(z.string()),
        current_version: nullable(z.number()),
        self_check: z
          .object({
            status: z.string(),
            scenario_version: nullable(z.number()),
            missing_slots: z.array(z.string()).catch([]),
          })
          .nullish()
          .catch(null),
        feeder_slots: z
          .array(z.object({ slot: z.string(), label: nullable(z.string()) }))
          .catch([]),
      }),
    ),
  }),
);

/** Up to `LIST_LIMIT` scenarios: name, source flow, version, self-check and data slots. */
export async function listScenarioStates(
  api: ApiContext,
  projectId: string,
): Promise<ScenarioState[]> {
  const data = await must(
    api.services.http.GET('/api/v1/projects/{project_id}/gatling/scenarios', {
      params: { path: { project_id: projectId }, query: { limit: LIST_LIMIT } },
      signal: api.signal,
    }),
  );
  return scenarioList.parse(data).scenarios.map((scenario) => {
    const missing = new Set(scenario.self_check?.missing_slots ?? []);
    return {
      id: scenario.id,
      name: scenario.name,
      sourceFlowId: scenario.source_flow_id,
      version: scenario.current_version,
      selfCheck: scenario.self_check?.status ?? null,
      selfCheckVersion: scenario.self_check?.scenario_version ?? null,
      slots: scenario.feeder_slots.map((slot) => ({
        slot: slot.slot,
        label: slot.label ?? slot.slot,
        state: missing.has(slot.slot) ? 'missing' : 'open',
      })),
    };
  });
}

const EXECUTION_STATUSES: readonly ExecutionStatus[] = [
  'pending',
  'building',
  'running',
  'completed',
  'failed',
  'cancelled',
];

const isExecutionStatus = (value: string): value is ExecutionStatus =>
  (EXECUTION_STATUSES as readonly string[]).includes(value);

const slaVerdictSchema = z
  .object({
    status: z.enum(['passed', 'failed', 'refused', 'not_judged', 'not_declared']),
    reason: nullable(z.string()),
  })
  .nullish()
  .catch(null)
  .transform((verdict) => verdict ?? null);

const executionList = reads<
  ResponseOf<'/api/v1/projects/{project_id}/gatling/executions', 'get'>
>()(
  z.object({
    executions: z.array(
      z.object({
        id: z.string(),
        status: z.string(),
        scenario_id: nullable(z.string()),
        composite_id: nullable(z.string()),
        started_at: nullable(z.string()),
        created_at: nullable(z.string()),
        source: nullable(z.string()),
        run_exit_code: nullable(z.number()),
        result_has_errors: nullable(z.boolean()),
        sla_verdict: slaVerdictSchema,
        run_manifest: z
          .object({ target_environment_name: nullable(z.string()) })
          .nullish()
          .catch(null),
      }),
    ),
  }),
);

/** A run the plugin starts as a step of its own, not a test of the user. */
const SELF_CHECK_SOURCE = 'self_check';

/**
 * The newest tests of the project (self-check runs left out), newest first. The verdict ignores
 * the invariant report, which the list carries only in summary form; `results_get_report` reads it.
 */
export async function listRecentRuns(api: ApiContext, projectId: string): Promise<RunState[]> {
  const data = await must(
    api.services.http.GET('/api/v1/projects/{project_id}/gatling/executions', {
      params: { path: { project_id: projectId }, query: { limit: LIST_LIMIT } },
      signal: api.signal,
    }),
  );
  return executionList
    .parse(data)
    .executions.filter((run) => run.source !== SELF_CHECK_SOURCE)
    .map((run) => {
      const environment = run.run_manifest?.target_environment_name ?? '';
      const base = {
        id: run.id,
        status: run.status,
        scenarioId: run.scenario_id,
        compositeId: run.composite_id,
        when: run.started_at ?? run.created_at ?? '',
        ...(environment === '' ? {} : { environment }),
      };
      if (!isExecutionStatus(run.status)) return base;
      const verdict = runVerdict({
        status: run.status,
        run_exit_code: run.run_exit_code,
        sla_verdict: run.sla_verdict,
        result_has_errors: run.result_has_errors,
      });
      return { ...base, verdict: verdict.state };
    });
}

/** Whether an AI analysis of the run is stored; the backend answers 404 while there is none. */
export async function hasAnalysis(
  api: ApiContext,
  projectId: string,
  executionId: string,
): Promise<boolean> {
  try {
    await must(
      api.services.http.GET(
        '/api/v1/projects/{project_id}/gatling/executions/{execution_id}/analysis',
        {
          params: { path: { project_id: projectId, execution_id: executionId } },
          signal: api.signal,
        },
      ),
    );
    return true;
  } catch (error) {
    if (error instanceof LoadcraftApiError && error.status === 404) return false;
    throw error;
  }
}

const resultsList = reads<ResponseOf<'/api/v1/projects/{project_id}/gatling/results', 'get'>>()(
  z.object({
    results: z.array(z.object({ execution_id: z.string(), p95: nullable(z.number()) })),
  }),
);

/**
 * The p95 (ms) of the newest runs of the project, by run id: the headline numbers `run_list` shows.
 * A run the list does not hold, or holds without a p95, is absent. An extra read: a backend that
 * does not answer it leaves the map empty, not the status without its answer.
 */
export async function listRunP95(
  api: ApiContext,
  projectId: string,
): Promise<ReadonlyMap<string, number>> {
  try {
    const data = await must(
      api.services.http.GET('/api/v1/projects/{project_id}/gatling/results', {
        params: { path: { project_id: projectId }, query: { limit: LIST_LIMIT } },
        signal: api.signal,
      }),
    );
    return new Map(
      resultsList
        .parse(data)
        .results.flatMap((row) => (row.p95 === null ? [] : [[row.execution_id, row.p95] as const])),
    );
  } catch (error) {
    if (api.signal.aborted || !(error instanceof LoadcraftApiError)) throw error;
    return new Map();
  }
}

/** Where a run stands against the baseline of its scenario and load. */
export interface BaselineFacts {
  /** `none`: no baseline yet; `this`: the run is the baseline; `set`: another run is. */
  readonly baseline: 'none' | 'this' | 'set';
  /** How much slower (positive) or faster the run's p95 is than the baseline's, in percent, to a tenth. */
  readonly p95DeltaPct?: number;
  /** How many percentage points more (positive) of the requests failed than in the baseline, to a tenth. */
  readonly errorDeltaPp?: number;
}

const baselineAnswer = reads<
  ResponseOf<'/api/v1/projects/{project_id}/gatling/executions/{execution_id}/baseline', 'get'>
>()(
  z.object({
    state: z.string(),
    baseline: z
      .object({
        execution_id: z.string(),
        is_this_execution: z.boolean(),
        has_measurements: z.boolean().catch(false),
      })
      .nullish()
      .catch(null),
  }),
);

const metricPair = z.object({ a: nullable(z.number()), b: nullable(z.number()) });
const comparisonAnswer = reads<
  ResponseOf<'/api/v1/projects/{project_id}/gatling/executions/compare', 'get'>
>()(
  z.object({
    comparable: z.boolean().nullish().catch(null),
    metrics: z.record(z.string(), metricPair.catch({ a: null, b: null })),
  }),
);

const tenthOf = (value: number): number =>
  (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;

/**
 * The baseline of a run and, when another run is the baseline and the two can be compared, the
 * change in p95 and in the share of failed requests against it. Two reads of the project's own
 * runs (the baseline of the run, the comparison with it); a read that fails or has nothing to say
 * leaves its part out, and a baseline that cannot be read leaves out the whole answer (undefined).
 */
export async function readBaselineFacts(
  api: ApiContext,
  projectId: string,
  runId: string,
): Promise<BaselineFacts | undefined> {
  let pinned: z.infer<typeof baselineAnswer>;
  try {
    pinned = baselineAnswer.parse(
      await must(
        api.services.http.GET(
          '/api/v1/projects/{project_id}/gatling/executions/{execution_id}/baseline',
          { params: { path: { project_id: projectId, execution_id: runId } }, signal: api.signal },
        ),
      ),
    );
  } catch (error) {
    if (api.signal.aborted || !(error instanceof LoadcraftApiError)) throw error;
    return undefined;
  }
  const { baseline } = pinned;
  if (pinned.state === 'not_established' || baseline === null || baseline === undefined) {
    return { baseline: 'none' };
  }
  if (baseline.is_this_execution) return { baseline: 'this' };
  if (pinned.state === 'unmeasured' || !baseline.has_measurements) return { baseline: 'set' };
  try {
    const body = comparisonAnswer.parse(
      await must(
        api.services.http.GET('/api/v1/projects/{project_id}/gatling/executions/compare', {
          params: {
            path: { project_id: projectId },
            query: { a: baseline.execution_id, b: runId },
          },
          signal: api.signal,
        }),
      ),
    );
    if (body.comparable === false) return { baseline: 'set' };
    const p95 = body.metrics['p95'];
    const failed = body.metrics['ko_count'];
    const total = body.metrics['total_requests'];
    const p95DeltaPct =
      p95?.a != null && p95.b !== null && p95.a > 0
        ? tenthOf(((p95.b - p95.a) / p95.a) * 100)
        : undefined;
    const errorDeltaPp =
      failed?.a != null &&
      failed.b !== null &&
      total?.a != null &&
      total.a > 0 &&
      total.b !== null &&
      total.b > 0
        ? tenthOf((failed.b / total.b - failed.a / total.a) * 100)
        : undefined;
    return {
      baseline: 'set',
      ...(p95DeltaPct === undefined ? {} : { p95DeltaPct }),
      ...(errorDeltaPp === undefined ? {} : { errorDeltaPp }),
    };
  } catch (error) {
    if (api.signal.aborted || !(error instanceof LoadcraftApiError)) throw error;
    return { baseline: 'set' };
  }
}
