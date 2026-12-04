// `project_list_notes` (module project): List the notes the agent learned about the project.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. The notes are what the agent of LoadCraft learned while it walked the application, so their
// texts pass the mask of a third party's text (`content`) before the view.
// Log: args "", result "{count} notes": the data of the result carries the fields. The only argument
// is the mod's `from_panel` (the catalog's), besides `format`.

import type { OpOutput } from '../../http/operation.js';
import { renderListNotes, type NoteItem, type NotesData } from '../../render/project/listNotes.js';
import {
  callBackend,
  LIMITS,
  projectIdOf,
  thirdParty,
  type CallContext,
} from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { FROM_PANEL_INPUT } from '../panelRead.js';
import { PROJECT_LIST_NOTES } from './meta.generated.js';

/** The notes the data carries; the count says how many the project has. */
const NOTES_SHOWN = 50;
/** The longest note text kept, and the longest page path or step words. */

/** GET /projects/{project_id}/agent-guidance (REST API v1) */
export function listAgentGuidance(
  ctx: CallContext,
  path: { readonly project_id: string },
): Promise<OpOutput<'list_agent_guidance_api_v1_projects__project_id__agent_guidance_get'>> {
  return callBackend(ctx, 'list_agent_guidance_api_v1_projects__project_id__agent_guidance_get', {
    path,
  });
}

type Entry =
  OpOutput<'list_agent_guidance_api_v1_projects__project_id__agent_guidance_get'>[number];

function noteOf(ctx: CallContext, entry: Entry): NoteItem {
  const scope = entry.scope?.kind ?? 'url_path';
  const at = scope === 'plan_step' ? entry.scope?.plan_step : entry.scope?.url_path;
  return {
    id: entry.id ?? null,
    text: thirdParty(ctx, entry.text, LIMITS.sentence),
    scope,
    at:
      at === null || at === undefined || at.trim() === '' ? null : thirdParty(ctx, at, LIMITS.name),
    learned_from_run: entry.learned_from_run ?? null,
    created_at: entry.created_at ?? null,
  };
}

export const projectListNotes = moduleTool(PROJECT_LIST_NOTES, {
  title: 'List the notes the agent learned about the project',
  // the project is the one this workspace works on; the only argument is the mod's `from_panel`
  input: { ...FROM_PANEL_INPUT },
  async run(ctx) {
    const projectId = projectIdOf(ctx, undefined);
    const entries = await listAgentGuidance(ctx, { project_id: projectId });
    const notes = entries.slice(0, NOTES_SHOWN).map((entry) => noteOf(ctx, entry));
    const data: NotesData = {
      project_id: projectId,
      count: entries.length,
      shown: notes.length,
      notes,
    };
    return { status: 'done', data };
  },
  render: renderListNotes,
});
