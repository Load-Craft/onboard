# run: start_saved — contract

Tool: `run_start_saved` (module `run`, `moduleTool` on the consent card of a tool that sends load to the target; class costly,
level 3, reason `traffic`, `target_traffic` `run`, kind process; text view and `format: "data"`; the description, the annotations,
the marker of a person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of the gate:
`docs/consent-card.md` ("A tool that sends the load of a run to the target"). Matches the catalog: yes (argument, annotations,
`install_allow: false`, `requires_user_interaction: true`, level 3 for `traffic`). Never on the pre-allowed install list.

## Consent

The first call makes the card and starts nothing; the repeat with the same arguments asks the person in the dialog of the client,
every time, and only their yes starts the run. No argument carries consent (`confirm`, `consent`, `token`, `force` are refused as
unknown), and no argument changes the run: the environment, the load and the target are those the saved run stores. A client that cannot
ask (a session with no person) is refused with `consent_missing` and gets no card. The client's own prompt for the marker stays on top.

## Argument (the catalog's)

- `saved_run_id`: a UUID, required (`run_get_saved` lists the saved runs). An unknown one is `not_found`.
- Not offered: `max_wait_s` (the call follows the run for the usual 100 s, then returns the handle for `process_wait`).

## Operations

Card and start (reads): `GET …/gatling/saved-runs/{id}` (name, target, environment, address, load, schedule, bindings), the project's
environments (protection and limits, as `run_start` reads them), the project's runs (a busy environment), and the data pre-flight of
the target under the stored load (`POST …/feeders/preflight` or `…/executions/preflight`: it only reads, so the card may send it).
Start, after the yes: `POST …/gatling/saved-runs/{id}/execute`, which takes no body. The run is then followed through the run's own
state, like `run_start` (kind `test_run`).

## Safety: what is refused before any question

The execute request has no body, so the plugin cannot lower the load. Therefore, in `card` and again before the start:

- a saved run with no environment (it would use the project default at run time), no target, no load, or a load of a kind the plugin
  cannot weigh against limits (not one of the profile types, no users): `run_saved_unreadable`;
- an environment whose limits cannot be read: `environment_caps_unreadable`;
- a protected environment that sets no limits, or any environment whose limits the stored load is above: `run_saved_over_limits`
  (the way out is `run_start`, which lowers the load, or `run_save` to lower the stored load); a spike or a stress the limits cannot fit
  is refused as `run_start` refuses it (`spike_not_possible`, `stress_over_limit`);
- an environment under a run (the workspace's, another session's or the application's): `run_environment_busy`, `run_already_running`,
  `run_build_elsewhere`; the same target with the same load, run by this workspace, is joined, not started twice;
- data the backend's pre-flight calls short: `data_not_ready`; a pre-flight that cannot be answered refuses the call.

## The card

Facts (hashed): the saved run's id and name, the target, the origin of its address (never the path, the query or a credential), the
environment (name, protection, limits), the stored load (type and numbers), the schedule (the cron expression and whether it is on,
paused or off), the run under way that the yes would join, and a digest of the nine fields the catalog binds the card to (target,
environment, address, load, cron, schedule on, pause, feeder bindings). The bindings themselves are never shown. A saved run edited
after the card is a new card. Lines: Saved run, Target, Environment, Load (with "within the limits" when the environment has limits),
the schedule ("this saved run also runs on a schedule", and that the schedule is not changed), and cost and undo from the catalog.

After the yes `run` reads everything again under the start lock of the environment and compares the facts with the card's: a difference
is `run_saved_changed`, and any refusal above applies to the fresh reads. Nothing is started on facts that are no longer true.

## format=data (the result)

As `run_start`'s finished run (`execution`, `target`, `environment`, `label`, `requested`, `effective` (equal: nothing is clamped),
`clamped: false`, `thresholds` as stored, `dataCheck`, `link`, `end`), plus `saved_run` (`id`, `name` masked), `run_id` (the id of the
run) and `status` (how it ended). A run still going returns the handle `test_run:<id>` and the lines of the start. No value of a feeder
binding, no environment variable and no part of the address but its origin is copied.

## Log, state and undo

args `Start saved run {name}`, result `run {run_id}: {status}` (`status` is `completed`, `cancelled` or `running`). The entry of call 1
is `queued`; the one that ran after the yes carries `consent.via: client_dialog`. State: `ids.run_id`, the check `steps.run.started` (and
`steps.run.finished` when the run ended) and the row of the operation (written by the block of a long operation). No `problems` are
written. Undo: `process_cancel` stops the run; the traffic sent stays.

## UI

The mod reads the state: a run started here is recorded exactly as `run_start` records its run (`ids.run_id` and the `test_run`
operation), so it appears in the mod's run view and progress with no change of the mod. No new component.

## Test cases

`test/tools/kit/consentRun.test.ts`: which entries the gate serves, the other conditions, scaffold and cast.
`test/tools/run/startSaved.test.ts`: the card (all lines, the origin only, the schedule note, a protected environment within its limits,
a scenario target); the yes starts once with exactly the stored load and follows it to the end or to a handle; no/declined/cancelled; a
client that cannot ask; every field of the binding changed after the card is a new card; the saved run, the environment or a run
changing while the start waits for its turn is refused; no confirming argument; refusals before any question (over limits, no limits,
unreadable limits, unprotected over limits, spike, unreadable saved runs, unknown saved run, busy environments, joined run, data
shortage before and after the yes, a pre-flight that fails); a 500 and a 422 of the start quoting a secret; secrets in names, address,
cron and bindings; Polish. Sentinel cases in `test/tools/run/canary.ts`.
