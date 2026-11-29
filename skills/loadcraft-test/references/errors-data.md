# Errors of the tools of module data

The codes of the tools of module `data` start with `data_`; the codes every tool shares, and the general rules, are in [errors-and-resume.md](errors-and-resume.md). Error results start with `[code]` on the first line: look the code up below, then read the hint line under it.

| Code | Meaning and action |
| ---- | ------------------ |
| `data_update_kind` | `data_update_dataset` was asked for a dataset that is not made of rows (jdbc, redis, custom). Nothing changed. Tell the user; they edit it in the app. |
| `data_file_changed` | The file changed after the card was made, so nothing was uploaded. Call `data_update_dataset` again for a card of the file as it is now. |
| `data_regenerate_no_recipe` | `data_regenerate_dataset` was asked for a dataset with no saved recipe. Nothing changed. Load rows from a CSV with `data_update_dataset` (card, the user's yes), or ask the user. |
| `data_unknown_column` | `data_regenerate_column` was asked for a column the dataset does not have. Nothing was sent. The message lists the dataset's columns: call again with one of them. |
| `data_dataset_in_use` | `data_delete` was asked for a dataset that scenarios or compositions still read. Nothing changed. Tell the user who uses it; only if they want it gone anyway, call again with `force: true` (a new card). |
| `data_generate_failed` | `data_generate_dataset`: LoadCraft could not generate the dataset (the message quotes its cause, masked), or lost the run. Nothing was saved. Run it again with the user's yes, or generate for a scenario or a slot instead. |
| `data_check_binding_none` | `data_check_dataset`: no scenario slot is bound to the dataset, so there is nothing to sign in to. Nothing was sent. Bind it with `data_set_bindings`. |
| `data_check_binding_unknown` | `data_check_dataset`: the scenario and slot given do not use the dataset (the message lists where it is used). Nothing was sent. |
| `data_check_binding_ambiguous` | `data_check_dataset`: the dataset is used in more than one place (listed in the message). Nothing was sent. Call again with `scenario_id` and `slot` of one. |
| `data_check_unsupported_source` | `data_check_dataset`: the dataset is not a file dataset; a database dataset is tested in the application. Nothing was sent. |
| `data_check_env_changed` | `data_check_dataset`: the environment is protected now and the card the person agreed to did not say so. Nothing was probed. Call again: a protected environment is a separate card. |
| `data_check_changed` | `data_check_dataset`: the dataset, its use or the environment changed after the card. Nothing was probed. Call again for a card of the current state. |
| `data_create_changed` | `data_create_dataset`: the slot, its columns or the rows differ from the card the user agreed to, so nothing was saved. Call it again for a card of the current state and show it. |
| `data_column_is_secret` | `data_regenerate_column` was asked for a column that looks like a secret (by its name or by what LoadCraft says it holds). Nothing was sent. Credentials are made by `data_create_accounts` or loaded from the user's file with `data_create_dataset`, never generated into a column; tell the user. |
