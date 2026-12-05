# functional: start_run — contract

Tool: `functional_start_run` (module `functional`, `moduleTool` on the consent card of a tool that sends load to the target; class
costly, level 3, reason `traffic`, `target_traffic` `run`, kind process, no lowering; text view and `format: "data"`; the description,
the annotations, the marker of a person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of
the gate: `docs/consent-card.md`. Matches the catalog: yes (arguments, annotations, `install_allow: false`, `requires_user_interaction: true`).
Never on the pre-allowed install list.

## Consent

The first call makes the card and starts nothing; the repeat with the same arguments asks the person in the dialog of the client, every
time, and only their yes starts the run. No argument carries consent (`confirm`, `consent`, `token` are refused as unknown, and so are
`workload` and `runtime_params`: the plugin never sends them). A session with no person is refused (`consent_missing`) and gets no card.

## Arguments (the catalog's)

- `flow_ids`, `test_type_ids`: text, ids comma-separated (the catalog has no list type). Each id is a UUID (case ignored), duplicates are
  removed, 1 to 50 ids (more is `invalid_arguments`). Defaults: the choices of this workspace (`choices.functional.flow_ids`,
  `choices.functional.test_type_ids`, lists the plugin joins); none and no choice is `missing_argument`.
- `env`: UUID. Default: `choices.functional.env_id`, else the current environment (`ids.env_id`), else `missing_argument`.
- `retry_of`: UUID of a finished run to run again. With it, `flow_ids`, `test_type_ids`, `env` and `stop_on_first_failure: true` are
  `invalid_arguments` (the backend repeats the old run's flows, test types and environment; its retry request has no other fields).
- `stop_on_first_failure`: boolean, default false.

## Operations

Reads, for the card and again after the yes: the project's environments (name, protection, address: its origin is shown, the whole address is only
hashed), each flow (`GET /test-flows/{id}`: name, version, last change), the project's test types (names), and for a retry the old run.
An unknown flow, test type or run is refused locally as `functional_run_unknown`, naming ids and nothing else; a retry of a run that is not
finished (pending or running) as `functional_run_not_finished`; an unknown environment as `not_found`. No refusal for a protected environment
beyond the warning on the card (no rule of the existing functional tools asks for one).
Start, after the yes: `POST …/execute` with exactly `{flow_ids, test_type_ids, environment_id, stop_on_first_failure}` (everything else is
left to the backend's defaults), or for a retry `POST …/executions/{retry_of}/retry` with an empty body. The run is followed through its row
(`GET …/executions/{id}`) by the operation kind `functional_run`: the call waits the usual 100 s and returns the handle
`functional_run:<id>` for `process_wait` when the run is still going; `process_cancel` sends the cancel request (requests already sent stay).

## The card

Facts (hashed): the number of flows and the environment's name, the environment (id, name, protection, origin, a digest of its whole
address), each flow (id, name, a digest of its version and last change), the test types (ids, count, names), the old run of a retry, and
`stop_on_first_failure`. A flow edited or an environment moved to another address after the card is a new card. After the yes `run` reads it all
again under the start lock of the environment and refuses (`functional_run_changed`) when the facts differ from the card's. Lines: when the
environment is protected, first `PROTECTED environment "…": these tests send real requests that may change data.`; then the environment and
its origin, the flows (at most 10 names, then a count), the test types, the stop switch, the rerun; the cost is the catalog's ("real requests:
{n} flows x {types} test types") and the undo says `process_cancel` stops it and requests already sent stay.

## format=data (the result)

`run_id`, `status`, `env` (`id`, `name` masked, `protected`), `flows` (`count` and up to 20 `{id, name}`), `test_types` (count), `retry_of`,
`stop_on_first_failure`, `summary` (the backend's counts: `total_flows`, `completed_flows`, `passed_flows`, `failed_flows`,
`total_validations`, `passed_validations`, `failed_validations`), `error` (the run's message, masked; null otherwise).

## View

```
Functional run [8f14…] started on staging: 3 flows × 4 test types.
Finished: completed. Flows: 3 passed, 0 failed of 3. Checks: 12 passed, 0 failed of 12.
```

A run still going returns the first line with the progress and the handle. Polish in `functional.pl.ts`.

## Log, state and undo

args `Start a functional run of {n} flows on {env}`, result `functional run {run_id}: {status}`; the entry of call 1 is `queued`, the one that ran
after the yes carries `consent.via: client_dialog`. State: `ids.functional_run_id`, the check `steps.functional.run_finished` when the run ended,
and the row of the operation (written by the block of a long operation; the kind `functional_run` is added to the list of the ops layer and to
the module map of the state, the state schema already had it). Undo: `process_cancel` (no argument of this tool puts anything back).

## UI

The mod reads the state, so the row of the operation `functional_run:<id>` and `ids.functional_run_id` are there as for any operation; the mod's
list of kinds that it recognizes in the text of a tool answer is not changed. No new component.

## Test cases

`test/tools/functional/startRun.test.ts`: the card (all lines, a protected environment first, defaults from the choices, missing ones, duplicates);
the yes starts once with the four fields and follows to the end (data, counts, a failed run, a run still going and its wait, the cancel); no/declined/
cancelled; a session with no person; a flow edited, an environment moved, and either changing while the yes waits; no confirming argument; Polish;
a retry (card, request, every argument refused with it, a run not finished, an unknown run); unknown flow or test type by id; unknown environment;
bad ids, an empty list, 51 ids; arguments outside the catalog; secrets in flow names, addresses, run messages; a 404 and a 500 quoting the token.
`test/tools.waitCancel.test.ts`: the new kind has a wait test and can be cancelled. Sentinel cases in `test/tools/functional/canary.ts`.
