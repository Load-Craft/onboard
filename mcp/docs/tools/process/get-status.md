# process_get_status (module process)

Get the process state: step, next action, running operations, problems. Start here and after /clear. Level 1, a read, on the module blocks (`src/tools/process/getStatus.ts`, moved from the legacy `defineTool`; the behaviour of every branch is the same). The tool is always loaded; the mod, the skill and every subagent call it.

## Arguments (the catalog's, strict)

- `detail`: `summary` (default), `flows`, `scenarios`, `data` or `runs`; one section to list in full (up to 20 numbered items; a longer list ends with `… N more — say what to look for`). Not yet in the catalog: `journeys` (the saved proposals, narrowed by a `query`).
- `operation`: string 1-200; an operation handle as a tool returned it (`<kind>:<id>`); one snapshot of that operation instead of the status, nothing is waited for. A snapshot of a test run also names what the run saved when it started, with no read more: `target` (`kind`, `name`), `environment` (`name`, `protected`), `run` (the short handle) and `live_url` (the live view); the names are masked and cut to one short line.
- `progress`: boolean, default false; with `format: "data"` the long operations in progress, read from the state file only (asks the backend nothing).
- `preflight`: object with the arguments `run_start` takes: `composition_id` (id or name; default the run target chosen for this workspace), `environment_id` (uuid, required), `profile` (default the profile chosen for runs). The facts a start with these arguments would act on: limits of the environment, the profile after them, whether consent is needed, whether the data is enough, whether the environment is free. Starts nothing, records nothing, holds nothing. It goes through the same resolution and the same dry run as `run_start`. The old `{scenario, environment}` names are refused.
- `result`: object `{kind: report | diagnosis | flow, id}`; with `format: "data"` the data one result view is made from. Read-only; a call without `format: "data"` is refused (`result_needs_data`).
- `from_panel`: boolean, default false; set only by the mod (the description is the catalog's). A read with it writes nothing to the state and no journal entry.
- `format`: `text` (default) or `data`.

The project is the one this workspace is bound to (there is no `project` argument: it is refused as unknown). Without a binding the tool still answers, with the identity, the compatibility and the first step (`project_create`).

## Operations

The reads of the catalog entry (meta, readiness, liveness, the identity and the session, the API tokens) and, for a bound project, the project, its statistics and its setup status; the flows, scenarios, compositions, environments and runs the status counts; a `preflight` adds the environment, the runs of the environment and the data pre-flights of `run_start`.

## Data for a client that draws

With `format: "data"` a bound project's answer carries `checks`: `{ envChecked?: { ok: boolean | null, at, note? } }`, the answer of the last environment check, read from the state file (no request more). `envChecked` is absent when no check ran or a change of the environments took it back; `note` is masked and cut to one line. An unbound workspace has no `checks`. The text of the status does not change.

## State

Reads the process state (step, ids, choices, operations, problems, self-check views, pending). Writes only the warnings `flows_on_old_docs` and the missing inputs of flows (`problems`), and only for a text read: a call with `format: "data"` or `from_panel` writes nothing.

## Log

Args `detail={detail}`; the result slots stay as before (listed in `logSlotDebt.ts`, a read leaves no log entry when it succeeds).

## Test cases

- Ordinary: the summary and each detail, in English and in Polish (snapshots); an unbound workspace; the self-check, the path data, the operations, the results, the preflight.
- Edge: `project`, the old preflight, a preflight without an environment, an unknown key or kind: refused before anything is read; a preflight by composition name and by id give the same facts.
- Adversary: a secret in the name of a flow, a scenario, an environment or a run is masked in the text and in the data; scenario code never reaches the answer.
