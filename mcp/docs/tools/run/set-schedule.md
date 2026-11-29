# run: set_schedule — contract

Tool: `run_set_schedule` (module `run`, `moduleTool` on the consent card of a tool that sends load to the target, with a level 1 for
some calls; class costly, level 3, reason `traffic`, `target_traffic` `run`, `by_argument` level 1; text view and `format: "data"`; the
description, the annotations, the marker of a person's approval, the card and log templates are the catalog's, through
`meta.generated.ts`). Design of the gate: `docs/consent-card.md`. Matches the catalog: yes (arguments, annotations, `install_allow:
false`, `requires_user_interaction: true`). Never on the pre-allowed install list.

## Consent: which call asks

A schedule starts a load run at every tick, so setting one is a level-3 call: a card and the person's yes in the dialog of the client,
every time, no argument carries it, and a session with no person is refused (`consent_missing`).

- lowered (level 1, runs at once, no card, no limits check): `cron === ""` with no `paused` (a clear), or `paused === true` with no `cron`
  (a pause). Neither can start a run.
- every other call is a card: a new cron, `paused: false` (a resume), a cron together with `paused` (either value).
- neither argument is `invalid_arguments`; so is `cron: ""` together with `paused` (a clear leaves nothing to pause). Both before any
  request.

## Arguments (the catalog's)

- `saved_run_id`: a UUID, required (`run_get_saved` lists them). An unknown one is `not_found`.
- `cron`: text, at most 100. `""` clears the schedule (the catalog has no null); without it the cron is left as it is.
- `paused`: boolean; without it the pause is left as it is.

### The cron

Five fields (minute, hour, day of month, month, day of week): values, lists, ranges, steps, month and weekday names. Anything else is
`invalid_arguments` (rule `schedule_cron`), locally. A cron that ticks more often than every 5 minutes is refused as
`run_schedule_too_often`: each tick of a saved run's schedule is a full load run on the target, so a tick every minute is a continuous
test, not a schedule. The shortest gap between two ticks of one day bounds it (a day, month or weekday field only removes ticks). The
backend would also accept six fields and any tick; the plugin does not offer them.

## Operations

Read, for the card and the call: `GET …/gatling/saved-runs/{id}`, the project's environments, the target. Writes, after the yes (or at
once for a lowered call): cron non-empty: `PUT …/saved-runs/{id}/schedule {cron_expression}` (the backend also switches the schedule on
and unpauses it); `cron: ""`: `DELETE …/saved-runs/{id}/schedule`; `paused`: `PUT …/saved-runs/{id}/pause {paused}`, after the cron when both
are given. A cron with `paused: false` sends only the cron (it unpauses already).

## Safety

A schedule runs the saved load as it stores it, so, as for `run_start_saved`, a call that will start runs (a cron or a resume, with or
without a pause) is refused in `card`, before any question, when: the saved run has no target, environment or load the plugin can weigh
(`run_schedule_unreadable`), the environment's limits cannot be read (`environment_caps_unreadable`), the environment is protected and
sets no limits, or the stored load is above its limits (`run_schedule_over_limits`; a spike or a stress the limits cannot fit as in
`run_start`). The way out is `run_save` (lower the stored load) or running it by hand with `run_start`. After the yes the call reads all of
it again under the start lock of the environment and sets the schedule only when the facts of the card still hold
(`run_schedule_changed` otherwise). A clear and a pause are never refused for limits, whatever the saved run holds.

## The card

Facts (hashed): the saved run's id and name, target, origin of its address, environment (name, protection, limits), the stored load, the
cron asked for and the pause asked for, the schedule as it is now, and a digest of the nine fields the catalog binds the card to. The next
start is volatile: it is shown ("Next start so far", the backend's value now) and is not in the hash, so a change of it alone is not a new card.
Lines: Saved run, Target, Environment, Load, Cron (and what it replaces), a note that a cron also switches the schedule on and unpauses it, Paused,
Next start; the cost is the catalog's ("one load run at every cron tick").

## format=data (the result)

`saved_run_id`, `name` (masked), `cron` (as the backend gives, masked; null without a schedule), `schedule_enabled`, `paused`, `next_run_at`
(ISO or null), `state` (`scheduled`, `paused` or `cleared`), and `undo` (the values that put it back: `cron`, `paused`; absent when nothing
changed, or when the previous cron holds a secret).

## View

```
Saved run "nightly" now runs on 0 3 * * * (next start 2026-11-29 03:00 UTC).
To undo: run_set_schedule with cron "0 2 * * *" (it asks for consent again).
```

A pause: `Saved run "nightly": schedule paused (0 3 * * *).` A clear: `Saved run "nightly": schedule cleared.` Polish in `run.pl.ts`.

## Log, state and undo

args `Schedule saved run {name}: {cron}`, result `schedule: {state}`. The entry of call 1 is `queued`; the one that ran after the yes carries
`consent.via: client_dialog`; a clear and a pause carry none. Undo (`update.log.undo_args`): `run_set_schedule` with the previous cron (`""` when
there was none) and/or the previous pause; an undo that sets a cron or resumes asks again. No operation is started and nothing but the log
entry is written to the state (a schedule is not a running operation).

## UI

Text only. The plugin's mod lists runs and progress, not schedules, and a card is shown by the client's own dialog.

## Test cases

`test/tools/kit/consentRun.test.ts`: the gate for an entry that lowers, the pairing, scaffold. `test/tools/run/setSchedule.test.ts`: a clear and
a pause run without a card (also for a client that cannot ask) and are never refused for limits; a new cron, a resume and a cron with a pause
ask; the writes in order; the card, the next start shown and not bound; every bound field changed after the card is a new card; no/declined/cancelled;
a session with no person; neither argument, a clear with a pause; every too-often and bad cron; limits (protected over, none, unreadable,
unprotected over, within), unreadable saved runs; limits or the saved run changed while the yes waits; the backend's 409 and 500 quoting the token;
secrets in name, address, cron, bindings; the undo run for real; Polish. Sentinel cases in `test/tools/run/canary.ts`.
