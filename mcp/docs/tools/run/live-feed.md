# run: live numbers of a running test — contract

Not a tool: a source of numbers for the snapshot of a `test_run` operation (`process_get_status` with `operation`, the status bar of the
mod) and for the progress line of `process_wait`/`run_start` while the test runs. No argument, no catalog card, no new state section.

## What it does

- While a `test_run` operation is read and its run is `running`, the server keeps ONE subscription per run to the execution socket of
  the backend (channel `gatlingExecution`, frame `live_metrics`, about one a second).
- `live.users` is the number of users active NOW (`active_users` of the frame), `live.rps` the requests per second of the frame.
  The 95th percentile and the error share stay from the REST result of the run (the frame's histogram is not used).
- A frame older than 5 s, a socket that is closed or could not be opened, or no frame yet: the numbers are REST's, exactly as before
  (users then absent while the run is under way). The peak of users is a different quantity and is not put into `live.users` here.
- The first reading of a run opens the subscription in the background and does not wait for it; a tool call never waits for the socket.

## Connection

- The token goes in the `Authorization: Bearer` header only. The address carries the project (`?project_id=`), never a credential:
  `channelUrl` refuses a query parameter whose name looks like one. Origin is not sent (the channel does not require it).
- `contracts/ws-frames.json` lists the channel (flat envelope, `requires: identity`, `query: ["project_id"]`) and the one frame read.
  The generated table lists no security for this socket, so `ws/url.ts` names the exception; `test/ws.asyncapi.test.ts` fails once the
  document declares it.

## Lifetime

Opened by a reading of a running run, never without an operation. Closed when a reading finds the run no longer running, on `finish`
and on cancel, after 30 s without a reading (an aborted wait, a bar that went away), or 600 s after the planned end. After a failure it
is tried again no sooner than 15 s later, and only when somebody reads. A client abort ends a wait, not the run or the subscription.

## Tests

`test/ws.*.test.ts` (frame, header-only token, address), `test/tools/run/liveFeed.test.ts` (fold, one subscription, fallback after
silence and after a close, retry pause, close with the end, the cancel and the idle time, none without an operation, progress line,
masking unaffected). Adversary: the token never in an address; no secret in frames (only two numbers are read); names stay masked.

## Left for later

`live.peak_users` (the peak, a separate field) and the `users` of a finished run.
