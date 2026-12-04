# project_get — contract

Tool: `project_get` (module `project`; level 1, class read, `readOnlyHint: true`, no card, no undo; text view and
`format: "data"`; the description, the annotations and the log templates are the catalog's, through `meta.generated.ts`).
Matches the catalog: yes. The catalog names one argument, `include` (string[], enum `stats|setup|telemetry`, at most 3); the
tool takes that and `format`. There is no `project` argument: the project is the bound one (`projectIdOf`, else `no_project`).

Deviations from the legacy `project_get` (`src/tools/projectGet.ts`, removed): the description is the catalog's (shorter, without
the sentence about the unsure fields); the MCP hint `openWorldHint` is no longer set (the catalog's hints give `readOnlyHint` only);
`format` is added by `moduleTool`. The argument `include` and its values are unchanged.

## Operations

- `GET /projects/{id}` (the profile): always.
- `GET /projects/{id}/setup/status` (the readiness and the provenance of the applied fields): always.
- `GET /projects/{id}/stats`: only with `include: stats`.
- `GET /projects/{id}/telemetry-source`: only with `include: telemetry`. Only the label of the log server is read; its address
  may carry credentials and is never shown.

The reads run together (`settleAll`). A missing project is `not_found`.

## format=data

`project` (`id`, `name` masked), `profile` (every field `project_set_profile` takes, by name), `uncertain` (the fields the open
warning names and the ones the backend recorded as unsettled), `provenance` (absent when none), `stats`, `setup`, `telemetry`:
present only when asked for.

## State

Reads `ids.project_id` and the open warning `profile_fields_uncertain` in `problems`. Writes nothing: the catalog lists `problems`
among its state writes, but today's tool never wrote it and the module tool does not either.

## Log

Args `include={include}` (the values of the list, comma-joined), result `{name}` (the project's name, masked as the data shows it).

## Test cases

- Ordinary: the profile with `include: stats, setup, telemetry`, Polish view, no write request.
- Edge: a stored unknown architecture shown with its meaning (en and pl); an argument the catalog does not have (`project`) refused
  with no request made.
- Adversary: the label of the log server and the name of the project carry credentials; the canary case in `canary.ts`.

## Panel read (`from_panel`)

With `from_panel: true` (the mod only) the call changes no state and writes no journal entry. The free-text profile fields pass the mask of a third party text in every call.
