# data: check_dataset — contract

Tool: `data_check_dataset` (module `data`, `moduleTool` on the gate of a tool that probes the target with a credential,
`asksForProbe`; class write+secret, level 2 with the escalation `protected_env`, `target_traffic` `probe`; text view and
`format: "data"`; the description, the annotations, the marker of a person's approval, the card and log templates are the catalog's,
through `meta.generated.ts`). Design of the gate: `docs/consent-card.md`. Matches the catalog: yes (arguments, annotations,
`install_allow: false`, `requires_user_interaction: true`). Never on the pre-allowed install list.

## Consent

A card and the person's yes in the client's dialog, every time; a session with no person is refused (`consent_missing`).
An environment that is not protected is a level-2 card; a protected one is a level-3 card ("asked on its own: the environment is
protected") whose first line says PROTECTED. The environment is read in `card`. The yes of a level-2 card never probes a protected
environment: `run` reads the environment again, and a different protection is `data_check_env_changed`, nothing sent. A card
that was shown for a not-protected environment and then met a protected one is a new card (the facts differ), not a yes.
`confirm_protected` is sent `true` only when the facts of the card say protected, `false` otherwise; it is not an argument. A 409
asking for the confirmation of a level-2 card is answered as `data_check_env_changed`, with no retry.

## Arguments (the catalog's)

- `dataset_id`: a UUID; default the only dataset of the workspace.
- `env`: a UUID; default the environment chosen for runs (`choices.run.env_id`, else `ids.env_id`), else `missing_argument`.
- `scenario_id` (UUID) and `slot` (text, at most 200): where the dataset is used; needed only when it is used in more than one place.

## Operations

Read, for the card and again after the yes: `GET …/environments/{id}` (name, protected, address), `GET …/gatling/feeders/{id}` (name,
columns, semantics, the content: see the secrets below), `GET …/feeders/{id}/used-in` and `GET …/gatling/scenarios/{id}` of each
scenario that lists it (the slots bound to the dataset, at most 20 scenarios). Write, after the yes, under a lock of the dataset:
`POST …/gatling/feeders/{id}/probe {scenario_id, slot, environment_id, confirm_protected}`. The answer is one result (`kind`, `ok`,
`status_code`, `latency_ms`, `detail`, `sampled`), kept as the one item of `results`.

Refused in `card`, before any question: a dataset no scenario uses (`data_check_binding_none`), a scenario or slot that is not a
binding of the dataset (`data_check_binding_unknown`), a dataset used in more than one place with none named
(`data_check_binding_ambiguous`, listing scenario and slot), a dataset that is not a file dataset (`data_check_unsupported_source`).
A project that does not allow probes is the backend's 403, after the yes.

## The secrets

The backend signs in with row 1 itself: the request names the slot and the environment and nothing of the row. The plugin does read
the content of the dataset (the feeder answer carries it). Every cell of every secret column (semantics `credential`, or a name
the secret rules recognize) is registered with the secret scope of the call before the card is made, so a password the backend
echoes in `detail`, `sampled` or an error is masked; the card shows column names only. Both texts of the answer pass the mask again
(`content`). The kit refuses a card, an answer, a state update or an error that holds a registered secret (`asksForProbe`).

## The card

Facts (hashed): the dataset name, the columns with whether each is secret, the environment (id, protection, origin), the scenario and
the slot. A change of any is a new card. Lines: PROTECTED (when it is), Dataset, Environment, Signs in as ("slot … of the scenario …;
row 1 of the dataset; no value is shown"), Requests (the catalog's line), the cost (the catalog's). No undo: the probes only read.

## format=data (the result)

`dataset_id`, `name`, `env` (`id`, `name`, `protected`), `scenario_id`, `slot`, `results` (`kind`, `ok`, `status_code`, `latency_ms`,
`detail` at most 200, `sampled` at most 80, both masked) and `ok` (every result ok).

## View

```
Dataset "konta" on perf: sign-in ok (200, 140 ms).
Used: user1@… (row 1)
```

A failed result adds the backend's words after the numbers. Polish in `data.pl.ts`.

## Log, state and undo

args `Check dataset {name} against {env}`, result `sign-in: {ok}; {found}/{checked} entities found`: `{ok}` is the `ok` of the data (all results
ok), `{found}` and `{checked}` count the lookup results (every result that is not the sign-in). The entry after the yes carries
`consent.via: client_dialog`. Nothing but the journal is written to the state: the catalog's `state_writes` names `problems`, and this tool
leaves a failed check as a result for the model to read (no problem is opened). No undo.

## UI

Text only.

## Test cases

`test/tools/kit/consentProbe.test.ts`: the gate, the two levels, the secret rules. `test/tools/data/checkDataset.test.ts` (written first,
adversarial): the passwords of the dataset (every row) are searched for in every encoding and in pieces of nine characters, in the
answers, the data, every file of the workspace (state, journal and its detail) and the log, also when the backend echoes them in `detail`,
`sampled` or the body of a 400, 403 or 500; the request holds nothing of the row; level 2 sends `confirm_protected` false, level 3 sends true
and only after its own yes; a level-2 card is not the yes of a level-3 one; the environment turned protected between card and run is refused
with nothing sent; a backend that asks for the confirmation is not retried; `confirm_protected`, the request's environment and a password
are not arguments; the binding (one, two, wrong slot or scenario, none); a database dataset; no, a closed dialog, no person; a changed
dataset or environment is a new card; Polish. Sentinel cases in `test/tools/data/canary.ts`.
