# scenario: regenerate — contract

Tool: `scenario_regenerate` (module `scenario`, `moduleTool` on the consent card of a tool that sends load to the target; class costly,
level 3, reason `traffic`, `target_traffic` `run`, no lowering; text view and `format: "data"`; the description, the annotations, the
marker of a person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of the gate:
`docs/consent-card.md`. Matches the catalog: yes (arguments, annotations, `install_allow: false`, `requires_user_interaction: true`).
Never on the pre-allowed install list.

## Consent

A regeneration costs a model run, and the self-check after it sends real requests (one user, one pass) to the project's default
environment, so the call is level 3: a card and the person's yes in the client's dialog, every time; no argument carries it, and a session
with no person is refused (`consent_missing`). Nothing is lowered. A protected environment is the first line of the card; no extra refusal
(the existing self-check has none).

## Arguments (the catalog's)

- `scenario_id`: the scenario, an id or a name (`resolveScenarioId`); default the only scenario of the workspace, else `missing_argument`.
- `change_reason`: text, 1 to 500, kept in the version history. Optional.

The catalog's freeze list names `scenario_ids` (the state list) and the argument is `scenario_id`; the card is bound to the facts the tool
reads, so the name pair causes no guard failure (checked).

## Operations

Read, for the card and again after the yes: `GET …/gatling/scenarios/{id}` (name, version, source flow and the version it was built from),
`GET …/flows/{id}` (the source flow: its version), `GET …/environments` (the default one: name, protection, address). The composition a
scenario belongs to is not read: the scenario detail does not name it. Write, after the yes: `POST …/gatling/scenarios/{id}/regenerate-async
{change_reason}` (answers a run id), then, once the new version exists, the self-check.

Refused in `card`, before any question: a scenario without a source flow or whose flow is gone (`scenario_regenerate_no_flow`), a project
without a default environment (`scenario_regenerate_no_env`). The backend does not expose a regeneration "already running" for a scenario;
a second call joins the one this workspace started (`matches`), and the backend refuses a second run itself. After the yes the reads run
again under a lock of the scenario and are compared with the card (`scenario_regenerate_changed`).

## Following it: two existing kinds, none new

The regeneration is the operation kind `scenario_generation`; its saved data gained one optional field, `regenerate`
(`scenarioId`, `versionBefore`), which makes the kind read its result as the scenario at a version above the old one when the channel is
silent, and stop on `…/regenerate-async/{run_id}/cancel` instead of the generation's cancel. The frames are the same `scenario` channel's.
The self-check of the new version is the self-check kind of the operation block, exactly the one `scenario_generate` and `scenario_check_self` follow. LoadCraft
starts that check by itself after a regeneration; the tool asks for one (`POST …/self-check`, a 409 "already running" is joined) only
when the scenario shows none for the new version. Both parts share one call's wait: a call that ends inside the regeneration returns the
handle `scenario_generation:<run>`; one that ends inside the self-check returns the handle of the check, with the first lines already saying the
new version. `process_wait` of the first handle ends with the regeneration; the self-check is then read with `scenario_check_self`.
Cancel: `process_cancel` of the regeneration stops it (no new version); LoadCraft has no cancel for a self-check, which ends by itself (one
user, one pass).

## The card

Facts (hashed): the scenario (id, name, version), its flow (id, name, version, the version the scenario was built from), the environment
(name, protection, origin) and the reason. A scenario saved, a flow edited or an environment changed after the card is a new card.

## format=data (the result)

`scenario_id`, `name` (masked), `version_before`, `version`, `change_reason` (masked or null), the self-check object (`status`, `passed`,
`requests_ok`, `requests`, `failed_request`, `message`; null while it has not ended) and `env` (`name`, `protected`).

## View

```
Scenario "checkout" regenerated: v3 → v4.
Self-check: passed (12/12 requests).
To undo: scenario_restore_version with version 3.
```

A failed check is a result, not an error: `Self-check: failed (3/5 requests).` with the failing request and its words. Polish in
`scenario.pl.ts`.

## Log, state and undo

args `Regenerate scenario {name} and self-check it`, result `{name} v{version}; self-check {self_check}`. The first call's entry is `queued`;
the one after the yes carries `consent.via: client_dialog`. Undo (`update.log.undo_args`): `scenario_restore_version` to `version_before`.
The operations are recorded by the block of a long operation.

## UI

The mod shows the self-check view from the state file while the check runs (the self-check kind writes it); the new version of the
scenario itself is not shown by the mod, only in the text and the data.

## Test cases

`test/tools/scenario/regenerate.test.ts`: the card; a protected environment first; the yes regenerates and follows the check (the POST body,
the version, the data, the log entry, the undo); a check LoadCraft does not start is asked for once; a failed check is a result; both handles
(regeneration and self-check) of a call that outlasts the wait; a failed regeneration; cancel of the regeneration; no cancel for the check; a
flow gone, unknown scenario, arguments outside the catalog; no, a closed dialog, no person; a changed version, flow or environment is a new
card; a change while the yes waits is refused; Polish; secrets in names, reason and address; a 500 quoting the token. Sentinel cases in
`test/tools/scenario/canary.ts`. The tests of `scenario_generate` run unchanged.
