# process_watch (module process)

For the LoadCraft mod: waits up to `timeout_s` for a change of the workspace state or of the tracked operation; returns at once on a change. Models do not call it. Level 1, a read, `audience: mod` in the catalog (the first tool of that audience), not always loaded, not on the install allow list. It watches the state file of the workspace and, while a test run runs, the live socket of the run; it asks the backend nothing unless an operation is tracked, and then at most once in 5 s.

## Arguments (the catalog's, strict)

- `since`: string 1-100, optional; the `cursor` of the previous answer. Without it, or when it is not a cursor, or when it names another state file (`epoch`) or a server that has restarted (`seq` ahead of the server's), the answer is at once and carries `full: true`.
- `timeout_s`: integer 1-25, default 20; the most the call waits. The limit is the server's: a client cannot abort a call that hangs.
- `operation`: string 1-200, optional; an operation handle (`<kind>:<id>`); a change of its phase or status ends the wait with the reason `operation`, and the operation is read from REST while the wait hangs (see below).
- `from_panel`: boolean, default false; set only by the mod. A call without it is refused with `watch_mod_only` and nothing is read.
- `format`: `text` (default) or `data`; the mod reads `data`.

## What it answers (`format: "data"`, `v: 1`)

```
{ v: 1, cursor, changed, timedOut, full?, superseded?, reasons?, live?, operation?, progress?, read? }
```

- `cursor`: `<epoch>.<revision>.<start>-<seq>`; the `since` of the next call. `epoch` and `revision` are those of the state file (`-` for a file never written); `start` names the run of the server process (8 hex) and `seq` counts the events the server holds in memory (a live frame, a change of the tracked operation). A cursor of another `start`, or with a `seq` ahead of the server's, was made by a server that has restarted (its events are gone): the answer is `full`. Treat the cursor as opaque.
- `changed`: the state is not the one `since` names. `timedOut`: nothing changed in `timeout_s`. `superseded`: a third wait on the same connection took this one's place (a mod that reloads leaves a wait hanging; at most two wait at once).
- `reasons`: `state` (the file was written), `progress` (a bar moved), `operation` (the tracked operation changed phase or status), `ended` (an operation ended), `runs` (a test run ended), `live` (a live frame of a running test came). Present when `changed`; `state` is there only when the file was written, so an answer of frames alone has `["live"]`.
- `live`: `{handle, rps, users, at}`, the newest `live_metrics` frame of a running test run (the tracked run's first; `at` is an ISO time); present with the reason `live`. `users` is the users active now.
- `operation`: the snapshot of the tracked operation, as `process_get_status` with `operation` gives it (`v: 1`; for a test run the percentile and the error share come from REST, the rate and the users from the frame); present with the reason `operation` when the reading differs from the last.
- `progress`: the block `process_get_status` gives with `progress: true` (`v: 1`, `revision`, `epoch`, bars, ended bars), read at the moment of the answer. Present whenever the file was read.
- `read`: `["status"]` when the write changed something the status counts from the backend (an operation ended, a run ended, a tool of the model wrote). The mod makes one status read through its gate; the status itself is never in this answer.

## When it returns (the first that applies)

1. `since` missing, unreadable, of another epoch or of a restarted server: at once, `full: true`.
2. `since` older than the file: at once, with the reasons computed from what the server last saw (when it did not see `since`, `state` and `read: ["status"]`).
3. A change of the file while waiting: the server waits 200 ms more and returns everything that came in (`reasons` joined).
4. `timeout_s` passed: `{changed: false, timedOut: true}`.
5. A third wait on the connection: the oldest returns at once with `superseded: true`.

## How it detects a change

The server looks at the state file (inode, size and modification time) every 250 ms while a wait hangs, and reads and compares `revision` when the signature moves. It does not rely on file events: the file is replaced by a rename. An idle workspace (no running test, no tracked operation) costs 0 requests and 0 sockets.

### While a test runs

- **Socket.** A wait looks in the state file for rows of test runs that run (a row older than its expected length plus 10 min is not followed) and holds the live socket of each (one subscription per run in the process, shared with the readings of `process_get_status`; the token goes in a header only). Every `live_metrics` frame wakes the wait; a test that another session started appears in the file, so it is followed from the moment the wait sees the row. The socket stays open for as long as a wait hangs and for 30 s after the last one ended, then closes; a frame that comes between two waits is kept and answers the next call at once. Nothing is opened without a running test.
- **REST.** The tracked operation is read at most once in 5 s (the first time when the first wait starts, then every 5 s while it is not over), and a differing snapshot ends the wait with the reason `operation` and the snapshot. A reading in progress is never joined by a second. A call that tracks nothing asks the backend nothing, however many frames come.
- **Rate.** Frames come about once a second. After the first event the wait goes on for 200 ms, so a call returns at most 5 times a second whatever the socket sends, and a mod that calls again at once sees a frame rate near 1 a second.

## Operations, state, log

No backend operation. Reads the state file (`operations`, bars, self-check views, the journal's last entry); writes nothing. A call with `from_panel` leaves no journal entry; a refused one does (an error of the model's).

## Test cases

- Follow (`watch.follow.test.ts`): a frame ends the wait with `live` (200 ms join, newest frame wins); a frame between two calls answers the next at once; a test seen in the file during a wait is followed; no socket without a running test; the socket closes 30 s after the last wait; REST at most once in 5 s however often frames wake the call; no REST without a tracked operation; a cursor of a restarted server is `full`.
- Ordinary: a write by another process during the wait ends it in under 500 ms (250 ms look + 200 ms join); an idle wait ends with `timedOut` after `timeout_s`; no `since` gives `full`; an older `since` gives the reasons at once; another epoch gives `full`; a cursor of a restarted server gives `full`.
- Connections: the third wait supersedes the oldest only; a second does not; a parallel `process_get_status` answers while a wait hangs.
- Edge: `timeout_s` 0 or 26, an unknown argument, a project argument: refused before anything is read; a call without `from_panel`: `watch_mod_only`; an unreadable file is a refusal of the state, not a hang; an abort ends the wait.
- Adversary: no secret in the answer (names of operations and labels are masked as `process_get_status` masks them); the backend receives no request during a wait.
