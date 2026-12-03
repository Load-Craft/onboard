# process_get_status (module process)

Get the process state: step, next action, running operations, problems. Start here and after /clear. Level 1, a read, on the module blocks (`src/tools/process/getStatus.ts`, moved from the legacy `defineTool`; the behaviour of every branch is the same). The tool is always loaded; the mod, the skill and every subagent call it.

## Arguments (the catalog's, strict)

- `detail`: `summary` (default), `flows`, `scenarios`, `data`, `runs` or `journeys`; one section to list in full (up to 20 numbered items; a longer list ends with `… N more — say what to look for`). `journeys` lists the saved journey suggestions of the workspace state (name, kind, whether a flow of that name exists), read from the state file with no request; none saved says so and names the tool that proposes them.
- `query`: string 1-200 (trimmed), optional; with `detail` flows, scenarios, runs or journeys, only the rows that contain the text, case and accents ignored (`ł` counts as `l`). Flows and scenarios (with the compositions) match the name, runs the handle, target, state or verdict, journeys the name, kind or a step. The filter reads the names as the view shows them (masked), so a value the mask hid is not found; the rows are numbered again, the cut line counts the matches, and a list the query emptied says `No <list> matches the query.` without repeating the text. Other details ignore it. It adds no request: it narrows what the call read anyway.
- `operation`: string 1-200; an operation handle as a tool returned it (`<kind>:<id>`); one snapshot of that operation instead of the status, nothing is waited for. A snapshot of a test run also names what the run saved when it started, with no read more: `target` (`kind`, `name`), `environment` (`name`, `protected`), `run` (the short handle) and `live_url` (the live view); the names are masked and cut to one short line.
- `progress`: boolean, default false; with `format: "data"` the long operations in progress, read from the state file only (asks the backend nothing).
- `preflight`: object with the arguments `run_start` takes: `composition_id` (id or name; default the run target chosen for this workspace), `environment_id` (uuid, required), `profile` (default the profile chosen for runs). The facts a start with these arguments would act on: limits of the environment, the profile after them, whether consent is needed, whether the data is enough, whether the environment is free. Starts nothing, records nothing, holds nothing. It goes through the same resolution and the same dry run as `run_start`. The old `{scenario, environment}` names are refused.
- `result`: object `{kind: report | diagnosis | flow, id}`; with `format: "data"` the data one result view is made from. Read-only; a call without `format: "data"` is refused (`result_needs_data`).
- `from_panel`: boolean, default false; set only by the mod (the description is the catalog's: "Set only by the LoadCraft mod."). A read with it writes nothing to the state and no journal entry.
- `format`: `text` (default) or `data`.

The project is the one this workspace is bound to (there is no `project` argument: it is refused as unknown). Without a binding the tool still answers, with the identity, the compatibility and the first step (`project_create`).

## Operations

The reads of the catalog entry (meta, readiness, liveness, the identity and the session, the entry of the calling API token) and, for a bound project, the project, its statistics and its setup status; the flows, scenarios, compositions, environments and runs the status counts; a `preflight` adds the environment, the runs of the environment and the data pre-flights of `run_start`.

## The API token

On a backend whose tokens carry scopes and an expiry (capability `api_token_scopes`) the status reads the entry of the token it calls with, `GET /api/v1/auth/api-tokens/self` (the list of the user's tokens, `GET /api/v1/auth/api-tokens`, answers a browser session only and refuses a token with 403). The line under the identity names its scopes (`read`, `run`, `write`) and the date it expires, with the days left; from 14 days before the date it adds what to do before then (a new token in LoadCraft, Account → API tokens, valid for up to 365 days, put in the plugin options). The data carries it as `identity.token`: `{ expiresAt, daysLeft, scopes }`; `null` when the credential is not an API token (the backend answers 404, the line says so); absent on a backend without the capability, which is not asked.

## Data for a client that draws

With `format: "data"` a bound project's answer carries `checks`: `{ envChecked?: { ok: boolean | null, at, note? } }`, the answer of the last environment check, read from the state file (no request more). `envChecked` is absent when no check ran or a change of the environments took it back; `note` is masked and cut to one line. An unbound workspace has no `checks`. The text of the status does not change.

Optional fields of the same block, each absent when its data is (a client that draws a status bar shows what is there and guesses nothing); the text view does not show them, and no request is made that the text view does not already make, except as listed:

- `recentRuns[].p95_ms`: the headline p95 of the run in ms, from the list of results `run_list` reads (one extra read, best effort: a store that does not answer leaves the runs without it). `recentRuns[].environment`: the environment the run's manifest names, masked.
- `lastRun`: `{ baseline: "none" | "this" | "set", p95_delta_pct?, error_delta_pp? }` for the first of `recentRuns`, only when it has finished. `none`: its scenario and load have no baseline; `this`: the run is the baseline; `set`: another run is, and when the comparison with it says the two are comparable, `p95_delta_pct` is the change of the p95 in percent and `error_delta_pp` the change of the share of failed requests in percentage points, both to a tenth, positive meaning worse. Two reads (the baseline of the run, the comparison), held in the memory of the server process for a minute per run; nothing is written to the state file. Absent when the baseline cannot be read.
- `environments[].check`: `{ state: "ok" | "failed" | "never", at?, code? }`, on every environment, from the environment list the status already reads (no request more). It shows how the last connection test of that environment ended: `ok` when every probed address answered, `failed` with the probe's `code` (`blocked`, `unreachable`, `tls_error`, `too_many_redirects`; any other word is `unknown`) and the time, `never` when no test ran. It carries no address.
- `environments[].checked`: `{ ok: true, at }`, when the last project check settled every environment and all answered. Deprecated: use `check` of each environment; removed in `v: 2`.
- Warnings `env_failed` and `env_unchecked` count environments by their own `check` (not by the project check in the state file): `env_failed` for those that did not answer, `env_unchecked` for those never tested; each has `item: { kind: "environment", id, name }` (name masked) when exactly one environment is concerned. The project check `project_check_env` records in the state file now passes only when every environment of the project answers.
- `work` and `attention` (phase `work` only; absent before it), counted from the lists the status already reads, no request more. `work`: `{ environments: { total, failing, unchecked }, flows: { total, stale, incomplete }, scenarios: { total, ready, unchecked, stale, incomplete, failing }, runsTotal }`; each item is counted once, under its worst status, and `runsTotal` is the runs the backend lists, whatever a `query` narrows. `attention`: at most five items `{ kind: "environment" | "flow" | "scenario", id, name, status, reasons }`, name masked, heaviest first (`failing`, `incomplete`, `stale`, `unchecked`, then environment, scenario, flow, then name). `status` is the worst of `reasons`: `probe_failed` (failing), `self_check_failed` (failing: the last self-check failed, its goal step is missing, the target was unreachable or the scenario was not admitted), `needs_input` and `slot_missing` (incomplete), `old_docs`, `flow_stale` (the source flow is on older docs) and `drifted` (the reference changed, from the drift warning in the state file) (stale), `never_probed` and `self_check_none` (unchecked: no self-check, or one that has not ended). The reasons list is open: a client ignores a code it does not know.
- In the snapshot of a test run (`operation`): `live.users`, the most concurrent users the backend stored for the run. The backend stores it when the run has finished, so it is absent while the run is in flight.

## State

Reads the process state (step, ids, choices, operations, problems, self-check views, pending). Writes only the warnings `flows_on_old_docs` and the missing inputs of flows (`problems`), and the latch `work_since` (the time of the first text read that finds the project in phase `work` by its facts; written once, never cleared, so a project that was at work stays in `phase: "work"` when its facts change), and only for a text read: a call with `format: "data"` or `from_panel` writes nothing.

## Log

Args `detail={detail}`; the result slots stay as before (listed in `logSlotDebt.ts`, a read leaves no log entry when it succeeds).

## Test cases

- Ordinary: the summary and each detail, in English and in Polish (snapshots); an unbound workspace; the self-check, the path data, the operations, the results, the preflight.
- Edge: `project`, the old preflight, a preflight without an environment, an unknown key or kind: refused before anything is read; a preflight by composition name and by id give the same facts.
- Data fields: the p95 and environment of runs; the baseline in its three states, with and without a change; absent fields for no runs, an unfinished run, an unreadable baseline, a failing results list; the baseline held for a minute and read again after; `from_panel` writes nothing; `live.users` once the run has finished, never in flight.
- Work summary and latch: every reason maps to its status and the worst wins; the order of attention and its limit of five; counts under the worst status; no request more than before (the same list of reads); `work_since` written once by a text read, never by data or `from_panel`, kept after the facts become incomplete.
- Adversary: a secret in the name of a flow, a scenario, an environment or a run is masked in the text and in the data; scenario code never reaches the answer.
