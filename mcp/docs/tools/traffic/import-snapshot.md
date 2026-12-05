# traffic: import_snapshot — contract

Tool: `traffic_import_snapshot` (module `traffic`, `moduleTool` on a consent card that a level 1 lowers; class write, level 2, kind
composite; text view and `format: "data"`; the description, the annotations, the card and log templates are the catalog's, through
`meta.generated.ts`). Design of the card and of the lowering: `docs/consent-card.md` ("A level-2 tool that a level 1 lowers").
Matches the catalog: yes (arguments, annotations, `install_allow: false`, `requires_user_interaction: false`, level 2 with
`by_argument` level 1).

## Consent: which call asks

- lowered (level 1, runs at once, no card, nobody asked, no consent in the log): `save === false`. The file is only validated through
  the preview route; nothing is stored and the state is not written.
- every other call (`save` true, the default) is a card (level 2): only the person's yes uploads the file.

The predicate sees the arguments only. No argument carries consent: `confirm`, `consent`, `token`, `level` are refused as unknown
arguments, and so are `project_id` and `run_id`.

## Arguments (the catalog's)

- `file`: string 1–260, required; a relative path inside the project directory. The extension decides the format: `.json` or `.csv`,
  any other is `unsupported_file_type`. The file is read through the workspace reader (no symlink, no path outside the project, at
  most 15 MB, the backend's own limit of one file of an upload, which carries it in base64 in a body of at most 20 MB:
  `file_too_large`, `file_not_found`, `not_a_file`).
- `mapping`: object, optional, for any file: the answers to LoadCraft's questions about the file and any column it should read
  otherwise. Keys exactly those of the backend's `FileImportMapping` (`time_column`, `time_key`, `time_format`, `time_marks`,
  `count_column`, `count_kind`, `decimal_mark`, `missing`, `route_column`, `quality_column`, `unit`, `timezone`, `query`,
  `entry_route`, `start`, `bucket_seconds`); any other key is `invalid_arguments` (nothing sent). A value is a text of at most 200
  characters (`bucket_seconds`: a whole number above 0) or null; the backend judges what it means (a zone, a word such as `gap`, an
  instant) and refuses it as a 422. A field left out keeps LoadCraft's proposal. The same checks run for both modes. (Until the
  backend's card #2493 this was `meta`, the settings of a CSV upload; the backend has no such upload any more.)
- `save`: boolean, default true.

## Operations

`save=false`: `POST …/production-traffic/snapshots/preview`, body `{format: "file", files: [{name, data}], mapping,
browser_timezone: null}`: one file, `name` its base name (said back in a refusal, never stored), `data` its bytes as they are on
disk, in base64 (never decoded and encoded again: a BOM or UTF-16 reaches LoadCraft as it is written), `mapping` the answers given
(`{}` without any). There is no browser, so `browser_timezone` is null: times without a zone are asked, and a packet without one
is in UTC. LoadCraft tells what the file is (a JSON packet, a table, a Grafana export, a Prometheus answer). The answer is
`{file, snapshot}`: `snapshot` the preview of what a save would store, or null while `file.questions` holds a question LoadCraft
cannot answer from the file itself (the zone of times without one, gap or zero, the start and the bucket of bare numbers, the key
of a time). `save=true` after the yes: `POST …/production-traffic/snapshots`, the same body: 201 stored, 200 the same packet was
stored already and the existing snapshot comes back (nothing new), 422 `mapping_incomplete` while a question is open. The plugin
reads the status of that one answer, because the body does not tell the two apart.

A JSON file that does not parse, or is no object, is `traffic_invalid_file`, locally: the message names the file and, when the parser
says so, the byte near which it stopped; it never quotes the file. The parse serves the card only; the bytes sent are the file's.
The packet's own fields are judged by the backend.

## Questions

While LoadCraft asks something about the file, the call ends with the questions: no card, nobody asked, nothing stored, no state
written (for both modes). The data is `mode: "questions"`, `file`, `format`, `read_as` (what LoadCraft read the file as: `table`,
`grafana_export`, `prometheus_answer`, `access_log`) and `questions`: per question its `field` (the key of `mapping` that answers
it), `text` (LoadCraft's words, masked), `options` (the answers to choose from when they are the file's own, the keys of a JSON
line, masked) and `proposed` (what LoadCraft proposes for the field, masked, or null). The columns, the cells and the lines of the
file are never copied. The view lists them and tells the model to ask the user and call again with `mapping`.

## The card

Already stored (DEDUP): the card first sends the backend's own preview (`POST …/snapshots/preview`, allowed in `card` by
`readsByPost`: it stores nothing, and it is the route of save=false). Its `snapshot.already_saved` is the snapshot of the file
uploads a save would answer with (a table: the same bytes read with the same answers; a JSON packet: its packet_id, or without
one its content); one there ends the call at once as `Already stored as snapshot [id] (same content), nothing new.`: no card,
nobody asked, no save request. Open questions end it too, with the questions (above). A refused preview is the refusal of
save=false (no card). The backend's `content_sha256` (the digest of the packet's canonical form, not of the file's bytes) is a
fact of the card, so a file whose canonical content changed is a new card. The backend's 200 stays handled.

Facts (hashed): `file`, `format`, `size`, `sha256` of the file as read, for JSON the packet's window and unit as masked text, the
answers of `mapping` given as one masked line (`Settings: …`, absent without answers). Lines follow the catalog's card fields: File, Save, File content (size and the first 16 hex
digits of the sha256). A changed file is a new card; a file that changed between the repeat and the yes is refused (`file_changed`)
and uploads nothing. Cost line: the catalog's "uploads the file". Undo: `traffic_delete` with `kind=snapshot`.

## format=data (the result)

Preview: `mode: "preview"`, `file`, `format`, `window_start`, `window_end`, `bucket_seconds`, `unit`, `timezone` (masked),
`entry_route` (masked, or null), `source_kind` (masked), `routes` (the number of routes of the report), `content_sha256`, `quality`
(the report's counts: `buckets`, `gaps`, `partials`, `resets`, `rows`, `total_count`, `unusable`; the report's lists of intervals are
counted, never listed).
Saved: `mode: "saved"`, `snapshot_id`, `created` (true for 201, false for 200), the same summary fields (from the snapshot's summary,
`routes` is its route count) and the same `quality` counts.
No series point, no cell of the file and no text of `source.query` is ever copied; the query of the file's source is not read into any
text.

## View

```
Traffic file traffic/june.csv is valid (nothing saved): 2026-06-01 00:00 → 2026-06-08 00:00, 60 s buckets, requests, 12 routes.
Quality: 10080 buckets, 3 gaps, 0 resets.
```

Saved: `Saved as snapshot [id].`, the same two lines, and `To undo: traffic_delete …`; a 200: `Already stored as snapshot [id] (same
content), nothing new.` and the two lines, without the undo line. The Polish view is in `traffic.pl.ts`. Moments are UTC.

## Log and undo

args `Import traffic snapshot from {file}`, result `snapshot {name}: quality {quality}`: `name` is the file's base name, `quality` is
`N buckets, G gaps`, both given in `log.values` (the data's `quality` is an object, so no data field fills the slot). The entry of
call 1 is `queued`; the one that ran after the yes carries `consent.via: client_dialog`; the lowered call carries no consent. Undo (a
new snapshot only): `traffic_delete` with `kind: snapshot` and the new snapshot's id (`update.log.undo_args`); a preview and a 200 have none.

## State

Reads `ids.project_id`. A new snapshot (201) sets `choices.run.traffic_snapshot_id` and the check `steps.traffic.snapshot`, closes the
warning `traffic_snapshot_gaps` and opens it again when the report has gaps (module `traffic`, severity warning, the snapshot as its
ref). A preview and a 200 write nothing to the state. The call is one request, so no operation row is written.

## UI

Text only. The plugin's mod has no view that lists traffic snapshots, so there is nothing to refresh from the state; the card is
shown by the client's own dialog.

## Test cases

`test/tools/traffic/importSnapshot.test.ts`: save=false for a CSV and a JSON packet runs without a card and sends the file envelope
to the preview route (also for a client that cannot ask); a UTF-16 table goes as its bytes; the data counts; gaps counted and no
problem from a preview; LoadCraft's questions as the answer (view, data, log), answered through `mapping`, masked, and no card
while one is open; the card (CSV and JSON) with its facts; a JSON packet in other bytes is already stored, a table in other bytes
is a new card; the yes uploads once (201), the state, the entry and its undo, run for real; the data of a saved call; a 200 (nothing new, no
undo, no state change, `created: false`); a report with gaps opens and a clean save closes the warning; no/declined/cancelled; a
client without elicitation; another argument or a changed file is a new card; no confirming argument; Polish; `mapping` rules for both
modes (a key outside the mapping, a value of the wrong kind); answers sent as given; a path outside the project, an absolute path,
a missing file, another type; a file over 15 MB; invalid JSON and JSON that is no object, without echoing the file; arguments outside the
catalog; secrets in `source.query`, `entry_route` and `source.kind` masked or never copied; a 500 quoting the token; a 422 after the yes.
Sentinel cases in `test/tools/traffic/canary.ts`.
