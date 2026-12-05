# flows_delete (module flows)

Delete flows of a project for good (kind flow), by id or by exact name. Level 3, reason `delete`, on the kit's consent card (`src/tools/flows/delete.ts`, moved from the legacy `defineTool`; the token store of `tools/delete/card.ts` is gone). Never on the install allow list; marked `anthropic/requiresUserInteraction`.

## Arguments (the catalog's, strict)

`kind` (flow, default flow), `flow_ids` (ids, comma-separated, 1-100), `names` (exact names, comma-separated, 1-100). Exactly one of `flow_ids` and `names`; ids are uuids; at most 100 named, at most 20 on one card. `confirm` and `project` are refused as unknown arguments: the project is the bound one.

## Flow

1. The first call reads the flows (by id, or by exact name in the newest 100 of the project) and, for the card, the scenarios built on them and the compositions with those scenarios (what stays, pointing at a deleted flow). A name several flows share makes no card: the answer lists each with id, version and time, and the user picks by id. A project with more than 100 flows takes no names. An operation of this workspace, or a test, running on the flows refuses (`delete_busy`); runs that cannot be read show on the card and refuse the deletion (`delete_unchecked`).
2. The card names every flow (name, id, version, time), says that every version goes and what stays. Its facts are the card's hash: a flow renamed or another version, a new scenario on it, other numbers or other arguments make a new card.
3. The repeat with the same arguments asks the person in the dialog of the client (the question carries the same lines); only their yes sends `POST .../flows/batch-delete`, after the checks of step 1 once more. Ids the backend did not find are reported as failed. The flows leave the process state and the warning of flows on an older docs version is recounted.
4. No undo (permanent). Log: args "Delete {kind}: {names}", result "{count} {kind} deleted".

## Known limit

The undo recorded by the tools that create flows names `flows_delete` with `{kind: "flow", ids: [...]}`; the tool takes `flow_ids` as a comma-separated text. That mismatch is older than this move.
