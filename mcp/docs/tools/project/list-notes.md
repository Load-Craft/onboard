# project_list_notes — contract

Tool: `project_list_notes` (module `project`; level 1, class read, `readOnlyHint: true`, no card, no undo; text view and
`format: "data"`; the description, the annotations and the log templates are the catalog's, through `meta.generated.ts`).

## Arguments

None but `format` and the mod's `from_panel`. The project is the bound one (`projectIdOf`, else `no_project`).

## Operations

`GET /projects/{id}/agent-guidance`: the notes the agent learned about the project, each with its text, scope (a page path or a
step of the plan), the run it was learned in and the time it was made (`created_at`, as the backend says, else null).

## Data and view

`format: "data"`: `{project_id, count, shown, notes: [{id, text, scope, at, learned_from_run, created_at}]}`, at most 50 notes.
The texts pass the mask of a third party's text. The text view is one numbered line per note, the scope in brackets.

## Panel read (`from_panel`)

The mod sets `from_panel: true` for its panel. The call changes no state and writes no journal entry; the data and the text are the
same as for the model, the texts masked. A call of the model is unchanged.

## Out of scope

Changing a note (`project_update_note`).
