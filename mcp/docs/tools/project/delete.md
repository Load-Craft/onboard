# project_delete — contract

Tool: `project_delete` (module `project`, `moduleTool` on the kit's consent card; level 3, reason `delete`, class destructive,
`destructiveHint: true`, marked `anthropic/requiresUserInteraction`, never on the install allow list, no undo: permanent; text
view and `format: "data"`; the description, the annotations, the card and log templates are the catalog's, through
`meta.generated.ts`). Design of the card: `docs/consent-card.md`. Matches the catalog: yes.

Moved from the legacy `defineTool` (`src/tools/projectDelete.ts`, `src/tools/delete/projects.ts`, `src/tools/delete/card.ts`: all
removed). The sense of consent is the same: a card with each project and what goes with it, then the window of the client. The token
`confirm` is gone: the strict schema refuses it, and so it refuses `project`, `approved` and any other extra argument.

## Arguments (the catalog's, strict)

- `kind`: `project` (the only value), default `project`. The other kinds the legacy tool listed (environment, member, note, token)
  are refused by the schema.
- `ids`: project ids, comma-separated text, 1-5. Each is a UUID.
- `names`: exact names of the projects, comma-separated text, 1-5 (matched without case and Unicode form). A name that several
  projects share makes no card: the answer lists each of them with its id, and the user picks by `ids`.
- Exactly one of `ids` and `names`. More than 5 projects in one call are refused before anything is read, with the sentence to split
  them over several calls (the legacy limit was 100 named and 5 on a card).
- No argument carries consent. The project is not an argument either: projects are the object, the bound one is only what
  gets unbound.

## Operations

Card (call 1 and the repeat; reads only): `GET /projects/{id}` for each id, or `GET /projects` (pages) for names; for each project the
numbers of what goes with it: flows, scenarios, compositions, documentation versions (OpenAPI and AsyncAPI), environments, load runs
and functional runs, from one cheap read each (a number that cannot be read is shown as unknown; datasets have no cheap read and
are always unknown). The list of load runs also tells whether a test of the project is under way.

After the person's yes: the busy checks once more (strict: a list of runs that cannot be read to the end refuses), then
`POST /projects/batch-delete` with the ids of the card. Ids the backend did not delete are reported as `failed`.

## The card

Refused before any card (and so before any question): an operation of this workspace running on the bound project, or a test running
on any of the projects (`delete_busy`). A list of runs that cannot be read shows on the card ("could not be checked") and refuses the
deletion after the yes (`delete_unchecked`). Facts (hashed): the names (masked), ids and counts of the projects, the name of the
bound project when it is among them, whether the runs could not be checked. A changed fact (a rename, another count) or another set
of projects is a new card, and nobody is asked. The card lines: each project (name, id) with "goes with it: flows … · scenarios … ·
compositions … · docs versions … · environments … · datasets … · runs …", the note that the repository is bound to a project on the
card and that its binding and process state go too, the unchecked runs. The question of the client carries the same lines.

## format=data (the result)

Unchanged from the legacy tool: `kind` (`project`), `count`, `names` (joined), `deleted` (`{id, name}`), `failed` (ids), and
`unbound` / `unbindFailed` when the repository was bound to a deleted project. A name shared by several projects: `choice`, `kind`,
`ambiguous` (name and matches with ids).

## Unbinding

When the bound project is deleted, `loadcraft/project.json` is removed and the process of each deleted project is forgotten in the
state file (one write). This happens after the deletion, and a failure of it is reported in the result (`unbindFailed`), never as an
error, so nobody takes the deletion for undone.

## Log and undo

args `Delete {kind}: {names}`, result `{count} {kind} deleted`, `consent.via: client_dialog`; no undo (`reversible: no`).

## Tests (test/tools/project/delete.test.ts)

Ordinary: the card (text, Polish), the yes deletes once (one batch request, the question shows what goes), `format=data`, the
binding and the process go with the bound project and stay with another, the log entry. Edge: a name of several projects, an
id or name that does not exist, five on a card, an unbinding that fails, a changed fact. Adversary: `confirm` and other extra arguments
refused, a declined / unticked / cancelled dialog, a client that cannot ask (both protocol eras), both `ids` and `names`, six projects
refused before a card, a running test or operation refused before the question, a test that starts after the card, runs that cannot be
read, the refusal of the backend for a browser walk, a credential in a project name masked in the card, the question and the
refusals, quotation marks in a name turned into apostrophes.

## Known limit

The undo recorded by `project_create` and `project_save_member` names `project_delete` with `{kind, ids: [...]}` (a list) or
`{kind: "member", user_id}`; the tool takes `ids` as a comma-separated text and only `kind: project`. That mismatch is older than this
move (the catalog narrowed the arguments).
