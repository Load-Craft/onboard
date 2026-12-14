// `project_delete` (module project): says where LoadCraft projects are deleted.
// The name, the description, the class, the consent level, the annotations and the card and log templates are the
// catalog's (meta.generated.ts); this file holds the input and the answer.
// LoadCraft deletes a project only for its owner signed in to the web app: `DELETE …/projects/{id}` and `POST
// …/projects/batch-delete` answer every API token with the session-only 403 (`_require_owner`, by design), and
// this server always calls with an API token. So the tool reads nothing, makes no card, asks nobody and sends
// nothing: after the local rules of the arguments, every call is `needs_browser_session` at once, with the
// settings of the project (Danger Zone) when it names one project by id, else the list of projects. It used to
// read the projects, show the card and ask the person, and only then meet the 403 on its third call.
// The catalog keeps the tool on the consent card (level 3, `delete`), so the card hook is where the answer is
// given: the kit calls it first on every call, and nothing after it runs.
// Arguments (the catalog's): kind (project), ids (ids, comma-separated, 1-5), names (comma-separated, 1-5); exactly one.

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { commaList } from '../flows/commaList.js';
import { refuseRule } from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { PROJECT_DELETE } from './meta.generated.js';

/** Most projects one call names. */
const MAX_PROJECTS = 5;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The ids the arguments name, checked locally: exactly one of ids and names, at most 5, ids that are uuids. */
function idsOf(args: {
  readonly ids?: string | undefined;
  readonly names?: string | undefined;
}): string[] {
  const ids = commaList(args.ids).map((id) => id.toLowerCase());
  const names = commaList(args.names);
  if (ids.length > 0 && names.length > 0) refuseRule('project_delete_one_of');
  if (ids.length === 0 && names.length === 0) refuseRule('project_delete_none');
  if (ids.length > MAX_PROJECTS || names.length > MAX_PROJECTS) {
    refuseRule('project_delete_too_many');
  }
  if (ids.some((id) => !UUID.test(id))) refuseRule('project_delete_ids');
  return ids;
}

/** Where the person deletes: the settings of the one project named by id, else the list of projects. */
function sessionOnly(
  ctx: ToolContext,
  args: { readonly ids?: string | undefined; readonly names?: string | undefined },
): Promise<never> {
  const ids = idsOf(args);
  const [only] = ids;
  const link =
    ids.length === 1 && only !== undefined
      ? ctx.services.links.projectSettings(only)
      : ctx.services.links.projects();
  // `name` picks the hint of this tool (`error.needs_browser_session.hint.project_delete`)
  return Promise.reject(
    new ToolError('needs_browser_session', { params: { name: 'project_delete', link: link.url } }),
  );
}

export const projectDelete = moduleTool(PROJECT_DELETE, {
  title: 'Say where LoadCraft projects are deleted (the LoadCraft web app)',
  input: {
    kind: z.enum(['project']).default('project').describe('What to delete: project.'),
    ids: z
      .string()
      .min(1)
      .max(4000)
      .optional()
      .describe('The projects to delete, ids comma-separated (1-5).'),
    names: z
      .string()
      .min(1)
      .max(8000)
      .optional()
      .describe('Exact names of the projects, comma-separated (1-5).'),
  },
  // every call ends here: no API token may delete a project
  card: sessionOnly,
  // never called: the card hook above always answers with the error
  cardView: (facts: never) => facts,
  run: sessionOnly,
  render: (data: never): string => data,
});
