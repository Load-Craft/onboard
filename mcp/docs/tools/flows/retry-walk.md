# flows: retry_walk — contract

Tool: `flows_retry_walk` (module `flows`, `moduleTool` on the consent card of a tool that sends load to the target; class costly, level 3,
reason `traffic`, `target_traffic` `run`, no lowering; text view and `format: "data"`; the description, the annotations, the marker of a
person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of the gate: `docs/consent-card.md`.
Matches the catalog: yes (arguments, annotations, `install_allow: false`, `requires_user_interaction: true`). Never on the pre-allowed
install list.

## Consent

Both parts ask, in the client's dialog, every time; no argument carries the yes, and a session with no person is refused
(`consent_missing`). `part=path` makes the browser act in the target again; `part=flow` costs one model call and drives nothing, but the
catalog fixes the level at 3 for the tool. The card says which of the two it is in its first line.

## Arguments (the catalog's)

- `walk_id`: the walk, as its uuid, `record_run:<uuid>` or the short handle `r-xxxxxxxx` of a walk of this workspace; default the walk
  of the workspace (`ids.walk_id`), else `missing_argument`.
- `path_index`: integer, required.
- `part`: `path` or `flow`, required, no default.
- `from_step`: integer, only with `part=path` (the step the replay runs to; the backend suggests one without it). With `part=flow` it is
  `invalid_arguments` (rule `retry_walk_from_step`), before any request.

## Operations

Read, for the card and again after the yes: `GET …/scenario-from-description/runs/{run_id}` (the walk, its paths), `GET …/runs/{run_id}/timeline`
(the notes at the path; a read that fails because the review is gone counts as no notes), and for `part=path`
`GET …/runs/{run_id}/paths/{path_index}/redrive-preview` (`from_step`). Writes, after the yes: `part=path`: `POST …/paths/{path_index}/retry-drive`
(`{from_step}` when given; the backend reads the saved notes itself and answers 202 with the attempt); `part=flow`: `POST …/flows/{path_index}/retry`
(synchronous). The new flow is read (`GET` of the flow) for its name and version.

Refused in `card`, before any question: a walk that still runs or waits for its approval (`flows_walk_running`), a path the walk does not have
(`flows_walk_path_unknown`), a re-drive the backend's preview refuses with a 4xx (`flows_walk_cannot_retry`, the backend's reason masked).
After the yes the same reads run again under the lock of the walk, and the call goes on only when the facts of the card still hold
(`flows_retry_changed`; a walk running again is `flows_walk_running`).

## Following a re-drive: why `record_run` was extended

A re-drive outlives one call, so it is a long operation. No kind of the operation block fits as it is, and a new kind is not possible: the state
schema lists the kinds, and a build that does not know a value rejects the whole file (a standing rule: no new `OPERATION_KINDS` value). The
kind `record_run` already owns what a re-drive needs: the walk's handle (`record_run:<walk>`), its channel (`describe`), the stop message and the
REST recovery of the run. So the kind gained one more phase, `redrive`, next to the plan and the first walk. It is purely additive: the frames,
the recovery and the end of a first walk are unchanged (their tests run unchanged), and the free-form `saved` part of the entry gets one optional
field, `redrive` (`pathIndex`, `attempt`, `fromStep`, `startedAt`), which an older build strips.

What differs from a first walk, and is written down because it is easy to get wrong: the run is already `completed`, its channel replays the old
terminal frame to every new socket, and its row says `completed` from the first moment. So the end of a re-drive is never read from the status of
the run or from a terminal frame of the walk. It is `redrive_result` or `redrive_cancelled` of this attempt, or, through REST, the run's row
without the `redrive` marker and with the path at the attempt this call started. While the row shows the marker of this attempt the re-drive is
running; a marker this call cannot place, or no marker with the attempt not yet there, is running until ten minutes after the start and `lost`
(`flows_redrive_lost`) after that. Cancel is the stop message the walk uses (`process_cancel`): the path in progress ends and nothing is saved
over the flow. Frames of the re-drive other than started, cancelled and result (a diverged replay, a part of the user's) are not read; the wait
shows the re-drive running.

## The card

Facts (hashed): the walk (id, status, origin of the address), the part, the path (name, status, steps, attempts), the number of notes at the
path, and for `part=path` the preview (from step, replayed and skipped steps, the last step, the warning). A walk edited, a step count or a
note added after the card is a new card. Lines: what it does, Walk, Path, Notes, Drives again from (path only), Warning (path only); the cost
is the catalog's ("LLM agent; real actions in the target when part=path").

## format=data (the result)

`walk_id`, `path_index`, `part`, `attempt` (null for `flow`), `from_step` (null when not given), `status` (`saved`, `partial`, `failed`,
`stopped`, `cancelled`), `flow` (`{id, name, version}` or null), `note` (masked, at most 300; for a failure the text of LoadCraft is withheld and
only logged).

## View

```
Path 2: new flow "Checkout" v3.
To undo: flows_delete removes the flow [..] (all its versions); what the walk did in the target stays.
```

While it runs: `Path 2: re-drive started (attempt 2, from step 4).` and the handle for `process_wait`. Polish in `flows.pl.ts`.

## Log, state and undo

args `Retry path {path_index} of the walk`, result `path {path_index}: {status}`. The entry of the first call is `queued`; the one after the yes
carries `consent.via: client_dialog`. A saved flow joins `ids.flow_ids` and sets `flows_built`. Undo (`update.log.undo_args`): `flows_delete` of
the new flow; what the walk did in the target stays, and a re-drive of a path that changes data in the target changes it again (the preview's
warning names the steps).

## UI

The mod shows operations from the state file: a re-drive appears there as the operation `record_run:<walk>` with its progress line. The card is
the client's own dialog.

## Test cases

`test/tools/flows/retryWalk.test.ts`: the card of both parts and the first line; `from_step` previewed; defaults; the yes starts one re-drive and
follows it (the POST body, the data, the log entry, the state); the old terminal frame and the old `completed` row are never the end; a re-drive
that ended while nobody listened is read from the path; one that never started is running and then lost; cancel sends the stop message; a failed,
a stopped and a partial result; the browsers busy; `part=flow`; every refusal before a question; no, a closed dialog and a session with no
person; arguments outside the catalog; a changed walk, step count or note is a new card; a walk that runs again or changes while the yes waits
is refused; Polish; secrets in names, address, notes, warning and the quoted 4xx. The first-walk tools' tests run unchanged. Sentinel cases in
`test/tools/flows/canary.ts`.
