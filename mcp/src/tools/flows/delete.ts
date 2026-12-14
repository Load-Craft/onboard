// `flows_delete` (module flows): Delete flows for good (kind flow; the walk notes and the review of the catalog entry
// are not deleted by this server yet), by id or by exact name.
// The name, the description, the class, the consent level, the annotations and the card and log templates are the
// catalog's (meta.generated.ts); this file holds the input, the reads and the view.
// Consent: level 3, `delete`, on the kit's card (docs/consent-card.md): the first call reads the flows and what stays
// behind them and makes the card; the repeat with the same arguments asks the person in the question the call ends with; only
// their yes sends the deletion. There is no `confirm`: the strict schema refuses it. A name of several flows makes no
// card: the answer lists each of those flows with its id, version and time, and the user picks by id. One card names at
// most 20 flows. A change of the flows (renamed, a new scenario on them, another version) is a new card. Nothing is
// sent while an operation of this workspace, or a test, runs on the flows (`delete_busy`). No undo (permanent).
// Arguments (the catalog's): kind (flow), flow_ids (ids, comma-separated, 1-100), names (comma-separated, 1-100); exactly one.
// Log: args "Delete {kind}: {names}", result "{count} {kind} deleted".

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import type { ToolOutcome } from '../../outcome.js';
import { ToolError } from '../../errors.js';
import { OLD_DOCS_CODE, oldDocsUpdate } from '../../flow/oldDocs.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { callOperation, settleAll } from '../../http/operation.js';
import { inline } from '../../render/primitives.js';
import {
  cardViewFlowsDelete,
  renderFlowsDelete,
  type FlowsDeleteData,
  type FlowsDeleteFacts,
} from '../../render/flows/delete.js';
import {
  type DeleteCount,
  type DeleteChoiceData,
  type DeleteDoneData,
  type DeleteItem,
  type FlowCounts,
} from '../../render/views/deletion.js';
import { createResolver } from '../../resolve/handles.js';
import type { ProcessUpdateInput } from '../../workspace/reducer.js';
import {
  busy,
  liveOperation,
  LIST_LIMIT,
  maskedChoice,
  namesOf,
  readRuns,
  shownName,
  testName,
  tooMany,
  unchecked,
} from '../delete/checks.js';
import { refuseRule } from '../kit/transitional.js';
import { content } from '../moduleCall.js';
import { moduleTool } from '../moduleTool.js';
import { commaList } from './commaList.js';
import { FLOWS_DELETE } from './meta.generated.js';

/** Most flows one card names: the question to the person lists each by name, id, version and time. */
const MAX_FLOWS = 20;
/** Most flows one call may name. */
const MAX_NAMED = 100;
const SHOWN_NAMES = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

interface Call {
  readonly ids: readonly string[];
  readonly names: readonly string[];
}

/** The flows the arguments name, checked locally: exactly one of ids and names, at most 100, ids that are uuids. */
function callOf(args: {
  readonly flow_ids?: string | undefined;
  readonly names?: string | undefined;
}): Call {
  const ids = commaList(args.flow_ids).map((id) => id.toLowerCase());
  const names = commaList(args.names);
  if (ids.length > 0 && names.length > 0) refuseRule('flows_delete_one_of');
  if (ids.length === 0 && names.length === 0) refuseRule('flows_delete_none');
  if (ids.length > MAX_NAMED || names.length > MAX_NAMED) refuseRule('flows_delete_too_many');
  if (ids.some((id) => !UUID.test(id))) refuseRule('flows_delete_ids');
  return { ids: ids.sort(), names: names.sort() };
}

const same = (a: string, b: string): boolean =>
  a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();

const opts = (ctx: ToolContext): { signal: AbortSignal; secrets: ToolContext['secrets'] } => ({
  signal: ctx.signal,
  secrets: ctx.secrets,
});

interface Project {
  readonly id: string;
  readonly name: string;
}

interface FlowRow {
  readonly id: string;
  readonly name: string;
  readonly current_version: number;
  readonly updated_at: string;
}

const itemOf = (flow: FlowRow): DeleteItem => ({
  id: flow.id,
  name: flow.name,
  version: flow.current_version,
  at: flow.updated_at,
});

function notFound(what: string): ToolError {
  return new ToolError('not_found', { params: { available: ` ${what}` } });
}

async function flowById(ctx: ToolContext, projectId: string, id: string): Promise<DeleteItem> {
  try {
    return itemOf(
      await callOperation(
        ctx.services.http,
        'get_flow_api_v1_projects__project_id__flows__flow_id__get',
        { path: { project_id: projectId, flow_id: id } },
        opts(ctx),
      ),
    );
  } catch (error) {
    if (error instanceof LoadcraftApiError && error.status === 404) {
      throw notFound(`No flow of this project has the id ${inline(id, 64)}.`);
    }
    throw error;
  }
}

type Resolved =
  | { readonly kind: 'items'; readonly items: DeleteItem[] }
  | { readonly kind: 'choice'; readonly data: DeleteChoiceData };

/** The flows of the call, from the newest page of the project's flows (a flow by id also outside it). */
async function resolveFlows(ctx: ToolContext, project: Project, call: Call): Promise<Resolved> {
  if (call.ids.length === 0 && call.names.length === 0) {
    throw new ToolError('invalid', { params: { detail: 'name the flows: flow_ids or names' } });
  }
  const list = await callOperation(
    ctx.services.http,
    'list_flows_api_v1_projects__project_id__flows_get',
    { path: { project_id: project.id }, query: { limit: LIST_LIMIT } },
    opts(ctx),
  );
  const partial = list.total > list.flows.length;
  // The list has no next page: past its newest 100 flows a name could match one more flow that the
  // list does not show, so a duplicate would pass for the only one. Names are then refused.
  if (partial && call.names.length > 0) {
    throw new ToolError('invalid', {
      params: {
        detail: `the project has ${String(list.total)} flows, more than one list shows; name the flows by flow_ids`,
      },
    });
  }
  const listed = new Map(list.flows.map((flow) => [flow.id, flow]));
  const byId = await settleAll(
    call.ids.map(async (id) => {
      const flow = listed.get(id);
      return flow === undefined ? flowById(ctx, project.id, id) : itemOf(flow);
    }),
  );
  const ambiguous: { name: string; matches: DeleteItem[] }[] = [];
  const byName: DeleteItem[] = [];
  for (const name of call.names) {
    const matches = list.flows.filter((flow) => same(flow.name, name)).map(itemOf);
    if (matches.length === 0) {
      // names from the backend are a third party's text (FIX-74): masked, secrets registered
      const shown = list.flows
        .slice(0, SHOWN_NAMES)
        .map((flow) => `"${content(ctx, flow.name, 80)}"`);
      throw notFound(
        `No flow is named "${content(ctx, name, 120)}"${shown.length === 0 ? '' : `; flows: ${shown.join(', ')}`}.`,
      );
    }
    if (matches.length > 1) ambiguous.push({ name, matches });
    else byName.push(...matches);
  }
  if (ambiguous.length > 0) {
    return { kind: 'choice', data: { choice: true, kind: 'flow', ambiguous } };
  }
  const seen = new Set<string>();
  const items = [...byId, ...byName].filter(
    (item) => !seen.has(item.id) && Boolean(seen.add(item.id)),
  );
  return { kind: 'items', items };
}

interface Dependents {
  readonly counts: FlowCounts;
  readonly scenarios: ReadonlySet<string> | null;
  readonly compositions: ReadonlySet<string> | null;
}

/** Scenarios built on the flows and compositions with those scenarios: they stay, pointing at a deleted flow. */
async function dependentsOf(
  ctx: ToolContext,
  projectId: string,
  flowIds: ReadonlySet<string>,
): Promise<Dependents> {
  const path = { project_id: projectId };
  let scenarios: Set<string> | null;
  let scenarioCount: DeleteCount = null;
  try {
    const data = await callOperation(
      ctx.services.http,
      'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get',
      { path, query: { limit: LIST_LIMIT } },
      opts(ctx),
    );
    scenarios = new Set(
      data.scenarios.filter((row) => flowIds.has(row.source_flow_id ?? '')).map((row) => row.id),
    );
    scenarioCount = { n: scenarios.size, more: data.scenarios.length >= LIST_LIMIT };
    // a full page may hide a scenario of these flows: which tests use them is not known
    if (scenarioCount.more) scenarios = null;
  } catch {
    scenarios = null;
  }
  let compositions: Set<string> | null = null;
  let compositionCount: DeleteCount = null;
  if (scenarios !== null) {
    const built = scenarios;
    try {
      const data = await callOperation(
        ctx.services.http,
        'list_compositions_api_v1_projects__project_id__gatling_compositions_get',
        { path, query: { limit: LIST_LIMIT } },
        opts(ctx),
      );
      compositions = new Set(
        data.compositions
          .filter((row) => row.scenarios.some((member) => built.has(member.scenario_id)))
          .map((row) => row.id),
      );
      const more = data.compositions.length >= LIST_LIMIT || scenarioCount?.more === true;
      compositionCount = { n: compositions.size, more };
      if (more) compositions = null;
    } catch {
      compositions = null;
    }
  }
  return {
    counts: { scenarios: scenarioCount, compositions: compositionCount },
    scenarios,
    compositions,
  };
}

/**
 * Refuses while an operation of this workspace runs on the project or a test runs on the flows.
 * `strict` (before deleting): a list of runs that could not be read to the end refuses too.
 */
async function refuseBusy(
  ctx: ToolContext,
  project: Project,
  dependents: Dependents,
  strict: boolean,
): Promise<boolean> {
  const target = `project "${shownName(ctx, project.name)}"`;
  const operation = liveOperation(ctx, project.id);
  if (operation !== undefined) throw busy(operation, target);
  const runs = await readRuns(ctx, project.id);
  // with no list of what is built on the flows, any test of the project may use them
  const onFlows = runs.running.find(
    (test) =>
      dependents.scenarios === null ||
      dependents.compositions === null ||
      (test.scenarioId !== null && dependents.scenarios.has(test.scenarioId)) ||
      (test.compositeId !== null && dependents.compositions.has(test.compositeId)),
  );
  if (onFlows !== undefined) throw busy(testName(onFlows), target);
  if (!runs.known && strict) throw unchecked(target);
  return !runs.known;
}

async function plan(ctx: ToolContext, project: Project, call: Call) {
  const resolved = await resolveFlows(ctx, project, call);
  if (resolved.kind === 'choice') return resolved;
  const { items } = resolved;
  if (items.length > MAX_FLOWS) throw tooMany(MAX_FLOWS, 'flows');
  const dependents = await dependentsOf(ctx, project.id, new Set(items.map((item) => item.id)));
  return { kind: 'card' as const, items, dependents };
}

/** What the deletion changes in the process: the flows leave it, and the warning is recounted. */
function processUpdate(
  ctx: ToolContext,
  gone: readonly string[],
  names: string,
): ProcessUpdateInput {
  const process = ctx.state.process();
  const removed = new Set(gone);
  const open = (process?.problems ?? []).filter((problem) => problem.code === OLD_DOCS_CODE);
  const left = open
    .flatMap((problem) => problem.flow_ids ?? [])
    .filter((id) => !removed.has(id))
    .map((id) => ({ id }));
  const warning = open.length === 0 ? undefined : oldDocsUpdate(process, left, 'flows_delete');
  return {
    ...(gone.length === 0 ? {} : { remove: { flow_ids: [...gone] } }),
    ...(warning?.problems === undefined ? {} : { problems: warning.problems }),
    log: { values: { names: names.slice(0, 120) } },
  };
}

export const flowsDelete = moduleTool(FLOWS_DELETE, {
  title: 'Delete flows of a LoadCraft project for good',
  input: {
    kind: z.enum(['flow']).default('flow').describe('What to delete: flow.'),
    flow_ids: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe('The flows to delete, ids comma-separated (1-100).'),
    names: z
      .string()
      .min(1)
      .max(8000)
      .optional()
      .describe(
        'Exact names of the flows, comma-separated (1-100); a name several flows share gets a list to pick from.',
      ),
  },
  async card(ctx, args) {
    const call = callOf(args);
    const found = await createResolver(ctx).project('');
    const project: Project = { id: found.id, name: found.name };
    const planned = await plan(ctx, project, call);
    if (planned.kind === 'choice') return { unchanged: maskedChoice(ctx, planned.data) };
    const { items, dependents } = planned;
    const testsUnknown = await refuseBusy(ctx, project, dependents, false);
    const shown = items.map((item) => ({ ...item, name: shownName(ctx, item.name) }));
    const facts: FlowsDeleteFacts = {
      kind: 'flow',
      // the card shows the names masked, the same on every call, so the frozen card still matches
      names: namesOf(shown),
      count: shown.length,
      project: { ...project, name: shownName(ctx, project.name) },
      items: shown,
      stays: dependents.counts,
      ...(testsUnknown ? { testsUnknown } : {}),
    };
    return { facts };
  },
  cardView: cardViewFlowsDelete,
  async run(ctx, _args, facts): Promise<ToolOutcome<FlowsDeleteData>> {
    const project: Project = { id: facts.project.id, name: facts.project.name };
    const items = facts.items.map(({ id, name, version, at }) => ({
      id,
      name,
      ...(version === undefined ? {} : { version }),
      ...(at === undefined ? {} : { at }),
    }));
    // a test that started after the card stops the deletion before anything is sent
    const dependents = await dependentsOf(ctx, project.id, new Set(items.map((item) => item.id)));
    await refuseBusy(ctx, project, dependents, true);
    const deletion = await callOperation(
      ctx.services.http,
      'batch_delete_flows_api_v1_projects__project_id__flows_batch_delete_post',
      { path: { project_id: project.id }, body: { flow_ids: items.map((item) => item.id) } },
      opts(ctx),
    );
    const failed = new Set(deletion.failed_ids ?? []);
    const deleted = items.filter((item) => !failed.has(item.id));
    const names = namesOf(deleted);
    const data: DeleteDoneData = {
      kind: 'flow',
      count: deleted.length,
      names,
      deleted,
      failed: [...failed],
      project,
    };
    return {
      status: 'done',
      data,
      links: [ctx.services.links.flows(project.id)],
      update: processUpdate(
        ctx,
        deleted.map((item) => item.id),
        names,
      ),
    };
  },
  render: renderFlowsDelete,
});
