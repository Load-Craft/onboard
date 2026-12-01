// `project_delete` (module project): Delete LoadCraft projects for good (kind project; the other kinds of the catalog
// entry are not deleted by this server yet), by id or by exact name.
// The name, the description, the class, the consent level, the annotations and the card and log templates are the
// catalog's (meta.generated.ts); this file holds the input, the reads, the deletion and the view.
// Consent: level 3, `delete`, on the kit's card (docs/consent-card.md): the first call reads the projects and what goes
// with each and makes the card; the repeat with the same arguments asks the person in the dialog of the client; only
// their yes sends the deletion. There is no `confirm`: the strict schema refuses it. A name of several projects makes no
// card: the answer lists each of those projects with its id, and the user picks by id. One card names at most 5
// projects, and a call naming more is refused before anything is read. A change of the projects (renamed, other numbers
// of what goes with them) is a new card. Nothing is sent while an operation of this workspace, or a test, runs on a
// project (`delete_busy`). Deleting the project this repository is bound to also unbinds the repository: the binding
// file goes, and so does the process of every deleted project in the state file. No undo (permanent).
// Arguments (the catalog's): kind (project), ids (ids, comma-separated, 1-5), names (comma-separated, 1-5); exactly one.
// Log: args "Delete {kind}: {names}", result "{count} {kind} deleted".

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { LoadcraftApiError } from '../../http/apiError.js';
import { callOperation, settleAll } from '../../http/operation.js';
import type { ToolOutcome } from '../../outcome.js';
import { inline } from '../../render/primitives.js';
import {
  cardViewProjectDelete,
  renderProjectDelete,
  type ProjectDeleteFacts,
} from '../../render/project/delete.js';
import type {
  DeleteChoiceData,
  DeleteDoneData,
  DeleteItem,
  ProjectCounts,
} from '../../render/views/deletion.js';
import { removeBinding } from '../../workspace/binding.js';
import { migrateState } from '../../workspace/migrate.js';
import { forgetProjects } from '../../workspace/rebind.js';
import { createProcessStore } from '../../workspace/reducer.js';
import {
  boundProject,
  busy,
  counted,
  exactCount,
  listedCount,
  liveOperation,
  LIST_LIMIT,
  maskedChoice,
  namesOf,
  readRuns,
  shownName,
  sumCounts,
  testName,
  unchecked,
  type ProjectRuns,
} from '../delete/checks.js';
import { commaList } from '../flows/commaList.js';
import { refuseRule } from '../kit/transitional.js';
import { content } from '../moduleCall.js';
import { moduleTool } from '../moduleTool.js';
import { PROJECT_DELETE } from './meta.generated.js';

/** Most projects one card names: the question to the person lists each with its numbers. */
const MAX_PROJECTS = 5;
/** Pages of the project list read at most when a name is looked up (10 000 projects). */
const PROJECT_PAGES_MAX = 100;
const SHOWN_NAMES = 10;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

interface Call {
  readonly ids: readonly string[];
  readonly names: readonly string[];
}

/** The projects the arguments name, checked locally: exactly one of ids and names, at most 5, ids that are uuids. */
function callOf(args: {
  readonly ids?: string | undefined;
  readonly names?: string | undefined;
}): Call {
  const ids = commaList(args.ids).map((id) => id.toLowerCase());
  const names = commaList(args.names);
  if (ids.length > 0 && names.length > 0) refuseRule('project_delete_one_of');
  if (ids.length === 0 && names.length === 0) refuseRule('project_delete_none');
  if (ids.length > MAX_PROJECTS || names.length > MAX_PROJECTS) {
    refuseRule('project_delete_too_many');
  }
  if (ids.some((id) => !UUID.test(id))) refuseRule('project_delete_ids');
  return { ids: ids.sort(), names: names.sort() };
}

const same = (a: string, b: string): boolean =>
  a.normalize('NFC').toLowerCase() === b.normalize('NFC').toLowerCase();

const opts = (ctx: ToolContext): { signal: AbortSignal; secrets: ToolContext['secrets'] } => ({
  signal: ctx.signal,
  secrets: ctx.secrets,
});

function notFound(what: string): ToolError {
  return new ToolError('not_found', { params: { available: ` ${what}` } });
}

async function projectById(ctx: ToolContext, id: string): Promise<DeleteItem> {
  try {
    const project = await callOperation(
      ctx.services.http,
      'get_project_api_v1_projects__project_id__get',
      { path: { project_id: id } },
      opts(ctx),
    );
    return { id: project.id, name: project.name };
  } catch (error) {
    if (error instanceof LoadcraftApiError && error.status === 404) {
      throw notFound(`No project has the id ${inline(id, 64)}.`);
    }
    throw error;
  }
}

async function allProjects(ctx: ToolContext): Promise<DeleteItem[]> {
  const projects: DeleteItem[] = [];
  for (let page = 0; page < PROJECT_PAGES_MAX; page += 1) {
    const data = await callOperation(
      ctx.services.http,
      'list_projects_api_v1_projects_get',
      { query: { limit: LIST_LIMIT, offset: page * LIST_LIMIT } },
      opts(ctx),
    );
    for (const item of data.projects) projects.push({ id: item.id, name: item.name });
    if (data.projects.length < LIST_LIMIT) break;
  }
  return projects;
}

type Resolved =
  | { readonly kind: 'items'; readonly items: DeleteItem[] }
  | { readonly kind: 'choice'; readonly data: DeleteChoiceData };

/** The projects of the call: by id, and by exact name (a name of several projects is a choice). */
async function resolveProjects(ctx: ToolContext, call: Call): Promise<Resolved> {
  const byId = await settleAll(call.ids.map((id) => projectById(ctx, id)));
  const all = call.names.length === 0 ? [] : await allProjects(ctx);
  const ambiguous: { name: string; matches: DeleteItem[] }[] = [];
  const byName: DeleteItem[] = [];
  for (const name of call.names) {
    const matches = all.filter((project) => same(project.name, name));
    if (matches.length === 0) {
      // names from the backend are a third party's text (FIX-74): masked, secrets registered
      const shown = all
        .slice(0, SHOWN_NAMES)
        .map((project) => `"${content(ctx, project.name, 80)}"`);
      throw notFound(
        `No project is named "${content(ctx, name, 120)}"${shown.length === 0 ? '' : `; projects: ${shown.join(', ')}`}.`,
      );
    }
    if (matches.length > 1) ambiguous.push({ name, matches });
    else byName.push(...matches);
  }
  if (ambiguous.length > 0) {
    return { kind: 'choice', data: { choice: true, kind: 'project', ambiguous } };
  }
  const seen = new Set<string>();
  const items = [...byId, ...byName].filter(
    (item) => !seen.has(item.id) && Boolean(seen.add(item.id)),
  );
  return { kind: 'items', items };
}

/** What goes with one project, each number from one cheap read (null when it cannot be read). */
async function countsOf(
  ctx: ToolContext,
  projectId: string,
  runs: ProjectRuns,
): Promise<ProjectCounts> {
  const path = { project_id: projectId };
  const [flows, scenarios, compositions, openapi, asyncapi, environments, functional] =
    await settleAll([
      counted(async () =>
        exactCount(
          (
            await callOperation(
              ctx.services.http,
              'list_flows_api_v1_projects__project_id__flows_get',
              { path, query: { limit: 1 } },
              opts(ctx),
            )
          ).total,
        ),
      ),
      counted(async () =>
        listedCount(
          (
            await callOperation(
              ctx.services.http,
              'list_scenarios_api_v1_projects__project_id__gatling_scenarios_get',
              { path, query: { limit: LIST_LIMIT } },
              opts(ctx),
            )
          ).scenarios.length,
        ),
      ),
      counted(async () =>
        listedCount(
          (
            await callOperation(
              ctx.services.http,
              'list_compositions_api_v1_projects__project_id__gatling_compositions_get',
              { path, query: { limit: LIST_LIMIT } },
              opts(ctx),
            )
          ).compositions.length,
        ),
      ),
      counted(async () =>
        exactCount(
          (
            await callOperation(
              ctx.services.http,
              'list_project_openapi_specs_api_v1_projects__project_id__openapi_specs_get',
              { path, query: { limit: 1 } },
              opts(ctx),
            )
          ).total,
        ),
      ),
      counted(async () =>
        exactCount(
          (
            await callOperation(
              ctx.services.http,
              'list_project_asyncapi_specs_api_v1_projects__project_id__asyncapi_specs_get',
              { path, query: { limit: 1 } },
              opts(ctx),
            )
          ).total,
        ),
      ),
      counted(async () =>
        exactCount(
          (
            await callOperation(
              ctx.services.http,
              'list_project_environments_api_v1_projects__project_id__environments_get',
              { path },
              opts(ctx),
            )
          ).total,
        ),
      ),
      counted(async () =>
        exactCount(
          (
            await callOperation(
              ctx.services.http,
              'list_executions_api_v1_projects__project_id__executions_get',
              { path, query: { limit: 1 } },
              opts(ctx),
            )
          ).total,
        ),
      ),
    ]);
  return {
    flows,
    scenarios,
    compositions,
    docs: sumCounts(openapi, asyncapi),
    environments,
    // the list of datasets carries their whole content: no cheap read counts them
    datasets: null,
    runs: sumCounts(runs.count, functional),
  };
}

/**
 * Refuses while an operation of this workspace or a test runs on one of the projects. `strict`
 * (before deleting): a list of runs that could not be read to the end refuses too.
 */
async function refuseBusy(
  ctx: ToolContext,
  items: readonly DeleteItem[],
  strict: boolean,
): Promise<{ readonly testsUnknown: boolean; readonly runs: Map<string, ProjectRuns> }> {
  const runs = new Map<string, ProjectRuns>();
  let testsUnknown = false;
  for (const item of items) {
    const target = `project "${shownName(ctx, item.name)}"`;
    const operation = liveOperation(ctx, item.id);
    if (operation !== undefined) throw busy(operation, target);
    const read = await readRuns(ctx, item.id);
    const [test] = read.running;
    if (test !== undefined) throw busy(testName(test), target);
    if (!read.known && strict) throw unchecked(target);
    if (!read.known) testsUnknown = true;
    runs.set(item.id, read);
  }
  return { testsUnknown, runs };
}

/** The unbinding of this repository from a deleted project: the binding file, and the process of each one. */
async function unbind(
  ctx: ToolContext,
  gone: readonly string[],
): Promise<{ readonly unbound: boolean; readonly unbindFailed: boolean }> {
  // From here the projects are gone for good: a failure of the clean-up is reported in the result,
  // never as an error, so nobody takes the deletion for undone and repeats it.
  try {
    // the binding goes first: the log entry of this call is then written to the process of an
    // unbound workspace, never to the process just forgotten
    const unbound = gone.some((id) => removeBinding(ctx.config.stateRoot, id, ctx.config.appUrl));
    if (gone.length > 0) {
      await forgetProjects(
        createProcessStore(ctx.config.stateRoot, {
          secrets: ctx.secrets,
          clock: ctx.clock,
          migrate: (raw) =>
            migrateState(raw, { scrubDeep: <T>(value: T): T => ctx.secrets.scrubDeep(value) }),
        }),
        gone,
      );
    }
    return { unbound, unbindFailed: false };
  } catch (error) {
    ctx.log.warn('repository not unbound after a deletion', {
      cause: error instanceof Error ? error.message : String(error),
    });
    return { unbound: false, unbindFailed: true };
  }
}

export const projectDelete = moduleTool(PROJECT_DELETE, {
  title: 'Delete LoadCraft projects for good',
  input: {
    kind: z.enum(['project']).default('project').describe('What to delete: project.'),
    ids: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe('The projects to delete, ids comma-separated (1-5 per card).'),
    names: z
      .string()
      .min(1)
      .max(8000)
      .optional()
      .describe(
        'Exact names of the projects, comma-separated (1-5 per card); a name several projects share gets a list to pick from.',
      ),
  },
  async card(ctx, args) {
    const call = callOf(args);
    const resolved = await resolveProjects(ctx, call);
    if (resolved.kind === 'choice') return { unchanged: maskedChoice(ctx, resolved.data) };
    const { items } = resolved;
    const { testsUnknown, runs } = await refuseBusy(ctx, items, false);
    const withCounts = await settleAll(
      items.map(async (item) => ({
        ...item,
        counts: await countsOf(
          ctx,
          item.id,
          runs.get(item.id) ?? { count: null, running: [], known: false },
        ),
      })),
    );
    // the card shows the names masked, the same on every call, so the frozen card still matches
    const shown = withCounts.map((item) => ({ ...item, name: shownName(ctx, item.name) }));
    const bound = boundProject(ctx);
    const boundItem = bound === undefined ? undefined : shown.find((item) => item.id === bound.id);
    const facts: ProjectDeleteFacts = {
      kind: 'project',
      names: namesOf(shown),
      count: shown.length,
      items: shown,
      ...(boundItem === undefined ? {} : { bound: boundItem.name }),
      ...(testsUnknown ? { testsUnknown } : {}),
    };
    return { facts };
  },
  cardView: cardViewProjectDelete,
  async run(ctx, _args, facts): Promise<ToolOutcome<DeleteDoneData>> {
    const items = facts.items.map(({ id, name }) => ({ id, name }));
    // a test that started after the card stops the deletion before anything is sent
    await refuseBusy(ctx, items, true);
    const answer = await callOperation(
      ctx.services.http,
      'batch_delete_projects_api_v1_projects_batch_delete_post',
      { body: { project_ids: items.map((item) => item.id) } },
      opts(ctx),
    );
    const failed = new Set(answer.failed_ids ?? []);
    const deleted = items.filter((item) => !failed.has(item.id));
    const { unbound, unbindFailed } = await unbind(
      ctx,
      deleted.map((item) => item.id),
    );
    const names = namesOf(deleted);
    const data: DeleteDoneData = {
      kind: 'project',
      count: deleted.length,
      names,
      deleted,
      failed: [...failed],
      ...(unbound ? { unbound } : {}),
      ...(unbindFailed ? { unbindFailed } : {}),
    };
    return {
      status: 'done',
      data,
      update: { log: { values: { names: names.slice(0, 120) } } },
    };
  },
  render: renderProjectDelete,
});
