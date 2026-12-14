// `project_save_env`: the environments of the bound project with their load limits, fixed headers
// and the default. Missing environments are created in the order of the request; an existing one
// is compared, and only its protection is tightened to the requested limit and its fixed headers
// set (a looser protection is never applied; a different address only with `change_address`, the
// repair of an address LoadCraft cannot reach, after the person's yes; otherwise both are
// reported). A local or private address is refused before anything is written unless the call
// carries the opt-in. Safe to repeat: an environment is never created twice, and a duplicated one
// cannot be repaired through the API.

import type { ToolContext } from '../../context.js';
import * as z from 'zod';

import { listEnvironmentRecords, type EnvironmentRecord } from '../../api/environments.js';
import { getCompat } from '../../api/status.js';
import { confirmOnce } from '../../consent/ask.js';
import { ToolError } from '../../errors.js';
import { needsInputCleared } from '../../flow/needsInput.js';
import { mergeUpdates } from '../../outcome.js';
import { transitionalModuleTool } from '../kit/transitionalConsent.js';
import {
  renderSaveEnv,
  type SaveEnvData,
  type SavedEnvironment,
} from '../../render/views/projectSetup.js';
import { createResolver } from '../../resolve/handles.js';
import type { ProcessUpdateInput } from '../../workspace/reducer.js';
import { PROJECT_SAVE_ENV } from './meta.generated.js';
import { refusePrivate } from './privateAddress.js';
import {
  addressChanges,
  addressesToWrite,
  ensureEnvironments,
  environmentInput,
  planEnvironments,
  strictFields,
  withHeaderValues,
  type EnvironmentState,
  type PlannedEnvironment,
} from './environments.js';
import { content } from '../moduleCall.js';

/** Said when the call carries a field the tool does not know. */
const INPUT_HINT =
  'send only environments and env_file; an environment takes name, api, frontend, default, ' +
  'limit, headers, private_address and change_address';

const input = strictFields(INPUT_HINT, {
  environments: z
    .array(environmentInput)
    .min(1)
    .describe(
      'Every environment to test against, the default one (given to project_create) included; ' +
        'each needs a unique name and an API address. Mark the default with default: true; ' +
        'with none marked the default environment of the project stays as it is.',
    ),
  env_file: z
    .string()
    .optional()
    .describe(
      'Env file inside the project directory (.env, .env.<name> or <name>.env) that holds the ' +
        'variables named in headers[].from_env. Default: .env.',
    ),
});

/** Longest name of an object the process keeps for display. */
const MAX_LABEL = 120;

/** The origin of an address the plan normalized; the address as it is when it is no URL. */
function originOf(address: string): string {
  try {
    return new URL(address).origin;
  } catch {
    return address;
  }
}

/**
 * Two writes go to an address the model chose, so the person says yes first, to the question the
 * call ends with, one question: a stored address `change_address` replaces (each environment, its field,
 * the stored and the new address), and a fixed header whose value comes from the env file, which
 * LoadCraft sends in every request to its environment's address (each environment with the origin
 * of the API address the header will go to, each header and the key of the env file, never a
 * value). It is asked before anything is written: a no
 * saves nothing at all.
 */
function askBeforeWrites(
  ctx: ToolContext,
  project: { readonly id: string },
  file: string,
  planned: readonly PlannedEnvironment[],
  records: readonly EnvironmentRecord[],
): void {
  const stored = new Map(records.map((record) => [record.name, record]));
  const shown = (address: string | null): string =>
    address === null ? ctx.t('initProject.env.none') : content(ctx, address, MAX_LABEL);
  const moves = planned.flatMap((environment) => {
    const record = stored.get(environment.name);
    return record === undefined
      ? []
      : addressChanges(record, environment).map((change) =>
          ctx.t('project_save_env.question.address', {
            environment: content(ctx, environment.name, MAX_LABEL),
            field: ctx.t(`initProject.field.${change.field}`),
            current: shown(change.current),
            requested: shown(change.requested),
          }),
        );
  });
  // A stored environment keeps its stored API address unless this call replaces it: its header
  // goes to the address it will have, and that is the one the question names.
  const target = (environment: PlannedEnvironment): string => {
    const record = stored.get(environment.name);
    if (record === undefined) return environment.baseUrl;
    const moved = addressChanges(record, environment).some((change) => change.field === 'api');
    return moved ? environment.baseUrl : record.baseUrl;
  };
  const headers = planned
    .filter((environment) => environment.headerRefs.length > 0)
    .map((environment) =>
      ctx.t('project_save_env.question.environment', {
        environment: content(ctx, environment.name, MAX_LABEL),
        address: content(ctx, originOf(target(environment)), MAX_LABEL),
        headers: environment.headerRefs
          .map((ref) => ctx.t('project_save_env.question.header', ref))
          .join(', '),
      }),
    );
  if (moves.length === 0 && headers.length === 0) return;
  const question = ctx.secrets.scrub(
    [
      ...(moves.length === 0 ? [] : [ctx.t('project_save_env.question.addresses'), ...moves]),
      ...(headers.length === 0
        ? []
        : [
            ctx.t('project_save_env.question', { file: content(ctx, file, MAX_LABEL) }),
            ...headers,
          ]),
    ].join('\n'),
  );
  const refusal = new ToolError('consent_missing', {
    params: { link: ctx.services.links.projects().url },
  });
  confirmOnce(ctx, `project_save_env:${project.id}`, question, refusal);
}

function savedEnvironment(
  ctx: ToolContext,
  state: EnvironmentState,
  headers: PlannedEnvironment['headerRefs'],
): SavedEnvironment {
  const { record } = state;
  const hasCaps = record.caps.maxVu !== undefined || record.caps.maxRps !== undefined;
  return {
    // the name is shown masked, its secrets registered (FIX-76)
    name: content(ctx, record.name, 120),
    default: record.isDefault,
    protected: record.protected,
    created: state.created,
    ...(state.protectionSet ? { protectionSet: true } : {}),
    ...(hasCaps ? { caps: record.caps } : {}),
    ...(headers.length === 0 ? {} : { headers }),
    ...(state.addressChanged.length === 0
      ? {}
      : {
          addressChanged: state.addressChanged.map((change) => ({
            field: change.field,
            address: content(ctx, change.requested, MAX_LABEL),
          })),
        }),
    ...(state.differs.length === 0 ? {} : { differs: state.differs }),
  };
}

/** What the call changes in the process: the default environment, the names, and the check. */
function savedUpdate(ctx: ToolContext, states: readonly EnvironmentState[]): ProcessUpdateInput {
  const fallback = states.find((state) => state.record.isDefault);
  return {
    ...(fallback === undefined ? {} : { ids: { env_id: fallback.record.id } }),
    labels: Object.fromEntries(
      states.map((state) => [
        state.record.id,
        { name: content(ctx, state.record.name, MAX_LABEL) },
      ]),
    ),
    checks: { project: { env_saved: { ok: states.length > 0 } } },
  };
}

export const projectSaveEnv = transitionalModuleTool(PROJECT_SAVE_ENV, {
  title: 'Save the environments of a LoadCraft project',
  description:
    'Save the environments of the bound project (address, limits, protection, fixed headers ' +
    'read from an env file) and make one the default: adds the missing environments (a limit ' +
    'makes an environment protected) and marks the default. Safe to repeat: nothing is created ' +
    'twice. It tightens the protection of an environment to the requested limit, but never ' +
    'loosens a protection and never deletes anything. A different address of an existing ' +
    'environment is only reported; change_address: true replaces it (repair only, for an ' +
    'address LoadCraft cannot reach), after the user says yes to the question the call ends with. A ' +
    'local or private address (localhost, 127.x, 10.x, 192.168.x, .local) is refused before ' +
    'anything is written unless the environment carries private_address: "instance_allows", ' +
    'set only after the user confirmed the instance runs with ' +
    'BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1. When the documentation requires a fixed header ' +
    'in every request (an API key) or the connection test answers 400 or 401 without one, an ' +
    'environment takes headers: [{ name, from_env }]: the name of the header and the name of ' +
    'the variable in the env file (env_file, default .env; a path from the project directory, ' +
    'such as config/app.env: a missing file is answered with the env files found) that holds its ' +
    'value. Ask the user ' +
    'for the variable name, never a value: the value is read from the file, sent to LoadCraft ' +
    'and shown nowhere. Before such a header is saved the call ends with a question for the ' +
    'user (each environment, its API address, each header and its variable, never a value); ' +
    'a no saves nothing (consent_missing): do not repeat the call on your own. The ' +
    'headers of an environment are set to the ones listed (an environment without headers in ' +
    'the call keeps its own). Then test them with project_check_env.',
  input,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  },
  async run(ctx, args) {
    const file = args.env_file ?? '.env';
    const named = planEnvironments(args.environments);
    const planned = await withHeaderValues(ctx, file, named);
    await getCompat(ctx);
    const project = await createResolver(ctx).project();
    const records = await listEnvironmentRecords(ctx, project.id);
    // Before any question or write: an address LoadCraft cannot reach makes a dead environment.
    refusePrivate(addressesToWrite(planned, records), ctx.config.appUrl);
    askBeforeWrites(ctx, project, file, planned, records);
    const states = await ensureEnvironments(ctx, project.id, planned);
    const data: SaveEnvData = {
      environments: states.map((state, index) =>
        savedEnvironment(ctx, state, planned[index]?.headerRefs ?? []),
      ),
    };
    // headers set here may supply a key the generator asked for: the warning about it is closed
    const headersSet = planned.some((environment) => environment.headerRefs.length > 0);
    const cleared = headersSet ? needsInputCleared(ctx.state.process()) : undefined;
    const saved = savedUpdate(ctx, states);
    return { status: 'done', data, update: mergeUpdates(saved, cleared) ?? saved };
  },
  render: renderSaveEnv,
});
