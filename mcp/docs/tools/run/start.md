# run: start — contract

Tool: `run_start` (module `run`, `moduleTool` on the consent card of a tool that sends load to the target; class costly, level 3,
reason `traffic`, `target_traffic` `run`, kind process; text view and `format: "data"`; the description, the annotations, the marker of
a person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of the gate:
`docs/consent-card.md` ("A tool that sends the load of a run to the target"). Matches the catalog: yes. Never on the pre-allowed
install list. Source: `src/tools/run/startRun.ts`; the shared reads and refusals are in `src/tools/run/start.ts` (`assessRun`).

## Consent

Every call makes the card and starts nothing; the repeat with the same arguments asks the person in the dialog of the client, and only
their yes starts the run. No argument carries consent: `confirm_capped` is an unknown argument, as are `scenario`, `environment` (names)
and `project`. A client that cannot ask (a session with no person) is refused with `consent_missing` and gets no card. The mod does not
ask a second question for this tool.

## Arguments (the catalog's)

- `composition_id`: the id or the name of a composition or a scenario; default the run target chosen for the workspace.
- `environment_id`: a UUID, required; never picked for the user.
- `profile`: the load; default the profile chosen for the workspace. `thresholds`: optional.
- `max_wait_s`: 0 to 3600, default 100; a longer wait returns the handle for `process_wait`. It is part of the card's facts: a call with
  another value is a new card.

## Safety: what is refused before any question

All in `card`: a protected environment with no limits (`environment_needs_caps`), a spike or a stress the limits cannot fit
(`spike_not_possible`, `stress_over_limit`), an environment under a run (`run_environment_busy`, `run_already_running`,
`run_build_elsewhere`), data short for the load that will be sent (`data_not_ready`; this check now precedes the question). After the
yes, `run` takes the start lock of the environment, reads everything again and starts only when the card's facts still hold; otherwise
`run_start_changed` and nothing is started.

## The card

Facts (hashed): the target (name, kind, origin of its address, never the path or a credential), the environment (name, protection,
limits), the load asked and the load as it will run (both numbers when the limits lower it), the thresholds, the data verdict, the
planned time, and a run under way that the yes would join. A changed fact is a new card. Lines: PROTECTED (first, when protected), the
load, thresholds, data check, cost and undo.

## After the yes

The start, the follow-up and the result text are those of the earlier tool (`test_run` operation, `process_wait` for the handle,
`results_get_report` for the report); a run lowered by the limits is recorded as clamped and the report says so.
