# data: regenerate_column — contract

Tool: `data_regenerate_column` (module `data`, `moduleTool` on a consent card that a level 1 lowers; class costly, level 2, kind
process; text view and `format: "data"`; the description, the annotations, the card and log templates are the catalog's, through
`meta.generated.ts`). Design of the card and of the lowering: `docs/consent-card.md` ("A level-2 tool that a level 1 lowers").
Matches the catalog: yes (arguments, annotations, `install_allow: false`, `requires_user_interaction: false`, consent level 2 with
`by_argument` level 1).

## Consent: which call asks

The catalog says level 2, and level 1 for "preview=true with a generator (no LLM, saves nothing)". The tool says which call that is, by
a pure predicate over its validated arguments, before anything is read:

- lowered (level 1, runs at once, no card, nobody asked, no consent in the log): `preview === true` and `source !== 'llm'`;
- every other call is a card (level 2): a preview with `llm` (it calls the model, which costs) and every saving call.

The backend never lowers a call: the predicate sees the arguments only. The lowered call sends one request with `preview_only: true`,
saves nothing (the dataset is compared before and after in the tests), writes no operation row and no problem to the state, and its
outcome is `inert`. No argument carries consent: `confirm`, `consent`, `token`, `level` and `run_id` are refused as unknown arguments.

## Arguments (the catalog's)

- `dataset_id?`: a UUID, default the only dataset the state of the workspace knows, else `missing_argument`.
- `column`: string 1–200, required; one of the dataset's own columns, else `data_unknown_column` (nothing sent; the message lists the
  columns of the dataset through `content()`). Checked for the lowered call too.
- `source`: `faker` (default), `enum`, `uuid`, `range` or `llm`.
- `config?`: an object; the keys it may hold depend on the source, any other key is `invalid_arguments` (rules `regenerate_column_*`),
  before any request:
  - `faker`: `hint`, a text 1–200 (sent as the backend's `generation_hint`); none is fine (the backend picks a hint from the column);
  - `enum`: `values`, required, a list of 1–100 texts of 1–200 characters;
  - `range`: `min`, `max` (numbers, `min` not above `max`), `decimals` (a whole number 0–6), each optional;
  - `llm`: `prompt`, a text 1–2000, optional;
  - `uuid`: no key.
- `preview`: boolean, default false.
- Not offered: the run id of the request body (it only feeds a live view of the app).

## Operations

Before the card and before a lowered call (reads only): `GET …/gatling/feeders/{id}` (name, row count, columns, column kinds). Then
`POST …/gatling/feeders/{id}/regenerate-column` with `{column_name, source, config?, preview_only}`: `preview_only` is `true` for the
lowered call and for a preview after the yes, `false` for a saving call after the yes. The answer of a preview carries the first 20 rows
(`preview_rows`, secret-looking values already replaced by the backend) and `warnings`; the answer of a saving call is the dataset (its
`record_count`; its content is never read). The backend keeps the content that was as an earlier revision. A saving call then reads
the first 10 rows (`GET …/feeders/{id}/preview`, best effort: a failure leaves the values out, never the result).

## The card

Facts (hashed, no cell): `dataset_id`, `name`, `column`, `source`, `preview`, `rows` (the dataset's rows now), `settings` (the accepted
`config` as one masked line, or null). Lines follow the catalog's card fields: Dataset (name, id, rows), Column, With (generator and its
source, or AI), Settings (only when given), Preview only. Cost line: a generator is free; AI is about one LLM call (the catalog's cost
sentence, split by source). Undo line: `data_restore_dataset` puts the previous content back; for a preview nothing is saved. A change of
the dataset (its row count) after the card is a new card.

## format=data (the result)

`dataset_id`, `name` (third party), `column` (third party), `source`, `preview`, `rows` (a preview: the dataset's rows as read; a saving
call: `record_count` of the answer, as the backend gives it), `sample` (up to 10 new values of the column, each at most 120, masked
through `content()`; empty when the column looks like a secret or is a credential column of the dataset), `sample_hidden`, `warnings`
(the backend's, at most 5, masked). The answer of the backend has no row count for a preview and no values for a saving call, so `rows`
comes from the read of the dataset and the values of a saving call from the second read above.

## View

```
Column email of "users" regenerated with faker: 200 rows.
- first.last@example.test
- (up to 5 values, one per line)
To undo: data_restore_dataset with the dataset. A second call of it switches back.
```

A preview: `Preview of column email of "users" with faker (nothing saved):` and the values; a secret-looking column shows one line
instead of the values. Warnings follow as `Warning: …` lines. The Polish view is in `data.pl.ts`.

## Log and undo

args `Regenerate column {column} of {name}`, result `column {column}: {rows} rows` (the fields are in the data). The entry of call 1 is
`queued`; the one that ran after the yes carries `consent.via: client_dialog`; the lowered call carries no consent. Undo (a saving call
only): `data_restore_dataset` with the dataset (`update.log.undo_args`); a preview has none.

## State

Reads `ids.project_id`, `ids.dataset_ids`. The call is one synchronous request, so it starts no operation: `operations` and `problems`
of the state are not written, by any call (the lowered one included); a failure is the error the model gets.

## UI

Text only. A dataset is edited by the person in the app; the plugin's mod has no dataset list or column view to attach this to, and
the card is shown by the client's own dialog.

## Test cases

`test/tools/kit/consentLowered.test.ts`: which entries the kit serves, the lowered call (no card, no question, no facts, nothing
written, decided by the arguments alone), every other call asks, fail closed.
`test/tools/data/regenerateColumn.test.ts`: preview with a generator runs without a card and sends `preview_only`; preview with `llm`
asks; a saving call asks and the yes sends one request; another argument or a changed dataset is a new card; the undo run for real;
no/declined/cancelled; no confirming argument; a client without elicitation; Polish; an unknown column refused locally (lowered
too) with masked column names; every bad `config` key and value; the keys of each source as sent; arguments outside the catalog;
default dataset, unknown dataset; the backend's refusal of a secret column; values hidden for a secret-looking column; secrets, a JWT
and instructions in new values and names masked; a 500 quoting the token and a 400 quoting it; no operation or problem in the state.
Sentinel cases in `test/tools/data/canary.ts`.

## Hint of the faker and secret columns (DATA-REGEN-COL-HINT)

- Source faker without `config.hint`: the tool asks the data hub for the kind of this one column (`POST …/feeders/generators/guess`,
  the read of `data_get_generators`; allowed in `card` through `readsByPost`, best effort: a failed read means no hint) and sends it as
  `generation_hint`. The card and the result say `Hint: <kind> (guessed from the column name)`; with no guess they say that no hint was
  found and suggest `config.hint`. A hint the model gave always wins and nothing is guessed. Only names the backend takes
  (`^[a-zA-Z_][a-zA-Z0-9_]*$`) are asked. After the yes the hint is the one the card showed; a guess that differs on the repeat is a new card.
- A column that looks like a secret (the rule that hides sample values: `isSecretField` of its name, or the backend's meaning `credential`)
  is refused locally with `data_column_is_secret` for a preview and a save, before any request that writes; the sentence points to the
  accounts tools.
