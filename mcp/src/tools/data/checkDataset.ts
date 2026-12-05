// `data_check_dataset` (module data): Check a dataset against the target: sign in with row 1, look
// up entities (database: test the connection). Sends requests to the target.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Consent: level 2, level 3 when the environment is protected (`asksForProbe`): `card` reads the
// environment and says so with `escalation: 'protected_env'`. The yes of a level-2 card never probes a
// protected environment: `run` reads the environment again, refuses when its protection differs from
// the card (`data_check_env_changed`), and sends `confirm_protected` true only when the card it was
// given was the level-3 one; a backend that asks for the confirmation anyway is the same refusal, with
// no retry. The secret rules of the gate hold: the backend signs in with row 1 by itself, so the
// request names the slot and the environment and nothing of the row, and every cell of a secret
// column of the dataset is registered with the secret scope of the call before the card is made, so
// a password the backend echoes back in `detail` or `sampled` is masked.
// Only a file dataset is checked here: a database dataset needs the credentials of its connection
// sent to the backend, which this tool does not do (`data_check_unsupported_source`).
// Log: args "Check dataset {name} against {env}", result "sign-in: {ok}; {found}/{checked} entities
// found". Nothing is written to the state but the journal. No undo: the probes only read.
// Card: "Check dataset {name} against {env}"; fields: Dataset, Environment, Signs in as, Requests.

import * as z from 'zod';

import { canonical } from '../../consent/confirmCard.js';
import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import type { OpOutput } from '../../http/operation.js';
import {
  cardViewCheckDataset,
  renderCheckDataset,
  type CheckDatasetData,
  type CheckDatasetFacts,
  type CheckResult,
} from '../../render/data/checkDataset.js';
import { isSecretField } from '../../security/secretFields.js';
import { callBackend, content, type BodyOf, type CallContext } from '../moduleCall.js';
import { fromState, projectIdOf } from '../moduleState.js';
import { moduleTool, uuidArgument } from '../moduleTool.js';
import { withStartLock } from '../run/start.js';
import { getEnvironment } from '../project/getEnvs.js';
import { inheritedOf } from '../../contract/environmentInheritance.js';
import { getScenario } from '../scenario/get.js';
import { datasetIdOf } from './datasetId.js';
import { getFeeder, getFeederUsedIn } from './getDataset.js';
import { DATA_CHECK_DATASET } from './meta.generated.js';

/** POST /projects/{project_id}/gatling/feeders/{feeder_id}/probe (REST API v1) */
export function probeFeederAgainstTarget(
  ctx: CallContext,
  path: { readonly project_id: string; readonly feeder_id: string },
  body: BodyOf<'probe_feeder_against_target_api_v1_projects__project_id__gatling_feeders__feeder_id__probe_post'>,
): Promise<
  OpOutput<'probe_feeder_against_target_api_v1_projects__project_id__gatling_feeders__feeder_id__probe_post'>
> {
  return callBackend(
    ctx,
    'probe_feeder_against_target_api_v1_projects__project_id__gatling_feeders__feeder_id__probe_post',
    { path, body },
  );
}

/** POST /projects/{project_id}/gatling/feeders/jdbc/test-connection (REST API v1) */
export function gatlingFeederJdbcTestConnection(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: BodyOf<'gatling_feeder_jdbc_test_connection_api_v1_projects__project_id__gatling_feeders_jdbc_test_connection_post'>,
): Promise<
  OpOutput<'gatling_feeder_jdbc_test_connection_api_v1_projects__project_id__gatling_feeders_jdbc_test_connection_post'>
> {
  return callBackend(
    ctx,
    'gatling_feeder_jdbc_test_connection_api_v1_projects__project_id__gatling_feeders_jdbc_test_connection_post',
    { path, body },
  );
}

/** POST /projects/{project_id}/gatling/feeders/{feeder_id}/jdbc/preview (REST API v1) */
export function gatlingFeederJdbcPreview(
  ctx: CallContext,
  path: { readonly project_id: string; readonly feeder_id: string },
): Promise<
  OpOutput<'gatling_feeder_jdbc_preview_api_v1_projects__project_id__gatling_feeders__feeder_id__jdbc_preview_post'>
> {
  return callBackend(
    ctx,
    'gatling_feeder_jdbc_preview_api_v1_projects__project_id__gatling_feeders__feeder_id__jdbc_preview_post',
    { path },
  );
}

const NAME_LIMIT = 120;
const DETAIL_LIMIT = 200;
const SAMPLED_LIMIT = 80;
/** Scenarios read to find where a dataset is used. */
const SCENARIOS_READ = 20;
const LISTED = 10;
/** Cells of a secret column registered with the secret scope: every row the content has, up to this many. */
const SECRET_ROWS = 5000;
const CONFIRMATION = 'protected_environment_requires_confirmation';

interface Args {
  readonly dataset_id?: string | undefined;
  readonly env?: string | undefined;
  readonly scenario_id?: string | undefined;
  readonly slot?: string | undefined;
}

/** The rows of a dotenv-style CSV text: quotes with doubled quotes, any line ending. */
function rowsOf(text: string, separator: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let at = 0; at < text.length; at += 1) {
    const ch = text.charAt(at);
    if (quoted) {
      if (ch === '"' && text.charAt(at + 1) === '"') {
        cell += '"';
        at += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === separator) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text.charAt(at + 1) === '\n') at += 1;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** Registers every cell of every secret column with the secret scope: the backend may echo one back. */
function registerSecretCells(
  ctx: ToolContext,
  text: string | null | undefined,
  separator: string,
  isSecret: (column: string) => boolean,
): void {
  if (text === null || text === undefined || text === '') return;
  const [header = [], ...records] = rowsOf(text, separator === '' ? ',' : separator);
  const secretAt = header.flatMap((column, index) => (isSecret(column.trim()) ? [index] : []));
  for (const record of records.slice(0, SECRET_ROWS)) {
    for (const index of secretAt) {
      const cell = (record[index] ?? '').trim();
      if (cell !== '') ctx.secrets.add(cell);
    }
  }
}

function originOf(ctx: ToolContext, raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  for (const candidate of [raw, `https://${raw}`]) {
    try {
      const url = new URL(candidate);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        return content(ctx, url.origin, NAME_LIMIT);
      }
    } catch {
      // the next candidate
    }
  }
  return null;
}

interface Binding {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly slot: string;
}

/** Where the dataset is used: the slots of the scenarios its consumers list that are bound to it. */
async function bindingsOf(
  ctx: ToolContext,
  projectId: string,
  datasetId: string,
): Promise<Binding[]> {
  const used = await getFeederUsedIn(ctx, { project_id: projectId, feeder_id: datasetId });
  const scenarios = used.consumers.filter((consumer) => consumer.kind === 'scenario');
  const found: Binding[] = [];
  for (const consumer of scenarios.slice(0, SCENARIOS_READ)) {
    const scenario = await getScenario(ctx, { project_id: projectId, scenario_id: consumer.id });
    for (const [slot, bound] of Object.entries(scenario.slot_bindings ?? {})) {
      if (bound === datasetId) {
        found.push({ scenarioId: consumer.id, scenarioName: scenario.name, slot });
      }
    }
  }
  return found;
}

const listOf = (ctx: ToolContext, bindings: readonly Binding[]): string =>
  bindings
    .slice(0, LISTED)
    .map(
      (one) =>
        `"${content(ctx, one.scenarioName, NAME_LIMIT)}" (slot ${content(ctx, one.slot, NAME_LIMIT)})`,
    )
    .join(', ');

interface Assessed {
  readonly projectId: string;
  readonly facts: CheckDatasetFacts;
}

/** Reads the environment, the dataset and where it is used: the facts the card is bound to. */
async function assess(ctx: ToolContext, args: Args): Promise<Assessed> {
  const projectId = projectIdOf(ctx, undefined);
  const datasetId = datasetIdOf(ctx, args.dataset_id);
  const given = args.env?.toLowerCase();
  const stateEnv = fromState(ctx, 'choices.run.env_id') ?? fromState(ctx, 'ids.env_id');
  const environmentId = given ?? (typeof stateEnv === 'string' ? stateEnv : undefined);
  if (environmentId === undefined)
    throw new ToolError('missing_argument', { params: { name: 'env' } });
  const environment = await getEnvironment(ctx, {
    project_id: projectId,
    environment_id: environmentId,
  });
  const feeder = await getFeeder(ctx, { project_id: projectId, feeder_id: datasetId });
  // every cell of a secret column is known to the call before anything is shown or sent
  const semantics = feeder.column_semantics ?? {};
  const isSecret = (column: string): boolean =>
    semantics[column] === 'credential' || isSecretField(column);
  registerSecretCells(ctx, feeder.content, feeder.separator ?? ',', isSecret);
  if (feeder.feeder_type !== 'csv') {
    throw new ToolError('data_check_unsupported_source', {
      params: { name: content(ctx, feeder.name, NAME_LIMIT) },
    });
  }
  const bindings = await bindingsOf(ctx, projectId, datasetId);
  if (bindings.length === 0) {
    throw new ToolError('data_check_binding_none', {
      params: { name: content(ctx, feeder.name, NAME_LIMIT) },
    });
  }
  const wanted = bindings.filter(
    (one) =>
      (args.scenario_id === undefined || one.scenarioId === args.scenario_id.toLowerCase()) &&
      (args.slot === undefined || one.slot === args.slot),
  );
  if (wanted.length === 0) {
    throw new ToolError('data_check_binding_unknown', {
      params: { used: listOf(ctx, bindings) },
    });
  }
  const [chosen] = wanted;
  if (chosen === undefined || wanted.length > 1) {
    throw new ToolError('data_check_binding_ambiguous', {
      params: { name: content(ctx, feeder.name, NAME_LIMIT), used: listOf(ctx, wanted) },
    });
  }
  return {
    projectId,
    facts: {
      name: content(ctx, feeder.name, NAME_LIMIT),
      env: content(ctx, environment.name, NAME_LIMIT),
      dataset: {
        id: datasetId,
        columns: feeder.columns.map((column) => ({
          name: content(ctx, column, NAME_LIMIT),
          secret: isSecret(column),
        })),
      },
      environment: {
        id: environment.id,
        // its own flag or the one its parent passes on: what the backend asks the confirmation for
        protected: inheritedOf(environment).effective_protected,
        origin: originOf(ctx, environment.base_url),
      },
      scenario: { id: chosen.scenarioId, name: content(ctx, chosen.scenarioName, NAME_LIMIT) },
      slot: content(ctx, chosen.slot, NAME_LIMIT),
      slot_key: chosen.slot,
    },
  };
}

function resultOf(
  ctx: ToolContext,
  answer: OpOutput<'probe_feeder_against_target_api_v1_projects__project_id__gatling_feeders__feeder_id__probe_post'>,
): CheckResult {
  return {
    kind: content(ctx, answer.kind, 40),
    ok: answer.ok,
    status_code: answer.status_code,
    latency_ms: answer.latency_ms,
    detail: content(ctx, answer.detail, DETAIL_LIMIT),
    sampled: answer.sampled === null ? null : content(ctx, answer.sampled, SAMPLED_LIMIT),
  };
}

export const dataCheckDataset = moduleTool(DATA_CHECK_DATASET, {
  title: 'Check a dataset against the target',
  input: {
    dataset_id: uuidArgument()
      .optional()
      .describe('The dataset; default: the only one in this workspace.'),
    env: uuidArgument()
      .optional()
      .describe('The environment to check against; default: the one chosen for runs.'),
    scenario_id: uuidArgument()
      .optional()
      .describe(
        'The scenario whose slot uses the dataset; needed only when the dataset is bound in more than one.',
      ),
    slot: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('The slot of that scenario; needed only when the dataset fills more than one.'),
  },
  async card(ctx, args) {
    const { facts } = await assess(ctx, args);
    return {
      facts,
      // the yes of this card is the only one that may confirm a protected environment
      ...(facts.environment.protected ? { escalation: 'protected_env' } : {}),
    };
  },
  cardView: cardViewCheckDataset,
  async run(ctx, args, facts) {
    if (facts === null) throw new TypeError('data_check_dataset: only a call with a card is run');
    const projectId = projectIdOf(ctx, undefined);
    const datasetId = datasetIdOf(ctx, args.dataset_id);
    return withStartLock(projectId, `data-check:${datasetId}`, async () => {
      const now = await assess(ctx, args);
      // a protected environment is probed only on the yes of the level-3 card: any difference is a new card
      if (now.facts.environment.protected !== facts.environment.protected) {
        throw new ToolError('data_check_env_changed', { params: { env: now.facts.env } });
      }
      if (canonical(now.facts) !== canonical(facts)) {
        throw new ToolError('data_check_changed', { params: { name: now.facts.name } });
      }
      let answer;
      try {
        answer = await probeFeederAgainstTarget(
          ctx,
          { project_id: projectId, feeder_id: datasetId },
          {
            scenario_id: facts.scenario.id,
            slot: facts.slot_key,
            environment_id: facts.environment.id,
            confirm_protected: facts.environment.protected,
          },
        );
      } catch (error) {
        // never retried with the confirmation: the card the person said yes to did not name a protected environment
        if (
          error instanceof LoadcraftApiError &&
          error.status === 409 &&
          error.code === CONFIRMATION
        ) {
          throw new ToolError('data_check_env_changed', {
            params: { env: now.facts.env },
            cause: error,
          });
        }
        throw error;
      }
      const results = [resultOf(ctx, answer)];
      const lookups = results.filter((one) => one.kind !== 'auth');
      const data: CheckDatasetData = {
        dataset_id: datasetId,
        name: facts.name,
        env: { id: facts.environment.id, name: facts.env, protected: facts.environment.protected },
        scenario_id: facts.scenario.id,
        slot: facts.slot,
        results,
        ok: results.every((one) => one.ok),
      };
      return {
        status: 'done' as const,
        data,
        update: {
          log: {
            values: {
              name: data.name,
              env: facts.env,
              found: lookups.filter((one) => one.ok).length,
              checked: lookups.length,
            },
          },
        },
      };
    });
  },
  render: renderCheckDataset,
});
