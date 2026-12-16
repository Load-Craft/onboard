// Texts of the tools of module data, English: the key set of data.pl.ts. A key starts with the
// name of a tool of the module (`data_list.`) or with `data.` for a text its tools share.

import type { Entry } from './core.js';

export const dataEn = {
  'data.semantics.identity': 'identity',
  'data.semantics.secret': 'secret',
  'data.consumption.shared': 'shared',
  'data.consumption.exclusive': 'exclusive',
  'data.semantics.entity-ref': 'reference',
  'data.semantics.synthetic': 'plain',
  'data.semantics.derived': 'derived',
  'data_get_dataset.header':
    'Dataset "{name}" [{id}]: {type}, {rows}, {consumption}, strategy {strategy}; {origin}',
  'data_get_dataset.rows': { one: '{count} row', other: '{count} rows' },
  'data_get_dataset.uploaded': 'uploaded',
  'data_get_dataset.generated': 'generated{edited}',
  'data_get_dataset.generated_for': 'generated for scenario {scenario}{edited}',
  'data_get_dataset.edited': ', edited by hand',
  'data_get_dataset.columns': 'columns: {columns}',
  'data_get_dataset.more_columns': '+{count} more',
  'data_get_dataset.recipe': 'recipe: {recipe}',
  'data_get_dataset.description': 'description: {text}',
  'data_get_dataset.rows_range': 'rows {from}-{to} of {total}',
  'data_get_dataset.rows_none': 'rows: none to show ({total} in the dataset)',
  'data_get_dataset.rows_unavailable': 'rows: unavailable',
  'data_get_dataset.hidden': '(hidden columns: {columns})',
  'data_get_dataset.consumers': 'used by ({count}): {items}',
  'data_get_dataset.consumers_none': 'used by: nothing',
  'data_get_dataset.consumers_unavailable': 'used by: unavailable',
  'data_get_dataset.history': 'revisions ({count}): {items}',
  'data_get_dataset.history_none': 'revisions: none',
  'data_get_dataset.history_unavailable': 'revisions: unavailable',
  'data_get_dataset.by': 'by {who}',
  'data_get_dataset.snippet': 'feed snippet:',
  'data_get_dataset.snippet_unavailable': 'feed snippet: unavailable',
  'data_get_dataset.redis_ok': 'redis pool: {remaining} remaining',
  'data_get_dataset.redis_error': 'redis pool: not readable ({detail})',
  'data_get_dataset.redis_unavailable': 'redis pool: unavailable',
  'data_get_generators.refused': 'not generated: {reason}',
  'data_get_generators.refused_declarable':
    'not generated: {reason}; can be declared as data you supply',
  'data_get_generators.more_choices': '+{count} more',
  'data_get_slots.kind.scenario': 'scenario',
  'data_get_slots.kind.composition': 'composition',
  'data_get_slots.slots': { one: '{count} slot', other: '{count} slots' },
  'data_get_slots.header': 'Data slots of {kind} {id}: {slots}, {bound} bound',
  'data_get_slots.header_unknown':
    'Data slots of {kind} {id}: {slots} (bindings unknown: the {kind} could not be read)',
  'data_get_slots.empty.scenario': 'This scenario has no data slots.',
  'data_get_slots.empty.composition': 'This composition has no data slots.',
  'data_get_slots.identity.existing': 'existing logins',
  'data_get_slots.identity.fresh': 'new sign-ups',
  'data_get_slots.columns': 'columns {columns}',
  'data_get_slots.more': '+{count} more',
  'data_get_slots.bound': 'bound to "{name}"',
  'data_get_slots.bound_id': 'bound to dataset {id}',
  'data_get_slots.stale': 'stale binding (the dataset no longer fits)',
  'data_get_slots.unbound': 'not bound',
  'data_get_slots.never': 'never generated: {columns}',
  'data_get_slots.generated_rows': {
    one: '{count} generated row rides in the scenario',
    other: '{count} generated rows ride in the scenario',
  },
  'data_get_slots.options': 'compatible datasets ({count}): {items}',
  'data_get_slots.options_none_fresh':
    'compatible datasets: none (a registration slot is offered only datasets LoadCraft made, never a file)',
  'data_get_slots.options_none': 'compatible datasets: none',
  'data_get_slots.option_rows': { one: '{count} row', other: '{count} rows' },
  'data_get_generators.header': { one: '{count} generator:', other: '{count} generators:' },
  'data_get_generators.header_columns': { one: '{count} column:', other: '{count} columns:' },
  'data_get_generators.empty': 'The backend lists no generators.',
  'data_get_generators.choices': 'choices: {choices}',
  'data_get_generators.default_choice': '{value} (default)',
  'data_get_generators.generator': 'generator {rule}',
  'data_get_generators.no_generator': 'no generator named',
  'data_get_generators.min': 'from {value}',
  'data_get_generators.max': 'up to {value}',
  'data_get_generators.values': { one: 'of {count} value', other: 'of {count} values' },
  'data_get_generators.ref': 'refers to {column}',
  'data_get_copilot_history.header': {
    one: '{count} message of the data hub conversation:',
    other: '{count} messages of the data hub conversation:',
  },
  'data_get_copilot_history.header_cut':
    'the latest {shown} of {total} messages of the data hub conversation:',
  'data_get_copilot_history.empty': 'The data hub has no saved conversation for this project.',
  'data_get_copilot_history.role.user': 'you',
  'data_get_copilot_history.role.other': '{role}',
  'data_get_copilot_history.actions': 'proposed: {kinds}',
  'data_get_copilot_history.chips': { one: '{count} quick reply', other: '{count} quick replies' },
  'data_list_datasets.header': { one: '{count} dataset:', other: '{count} datasets:' },
  'data_list_datasets.empty': 'This project has no datasets.',
  'data_list_datasets.rows': { one: '{count} row', other: '{count} rows' },
  'data_list_datasets.facts':
    '{type}, {rows}, {consumption}, strategy {strategy}; {origin}; columns: {columns}',
  'data_list_datasets.uploaded': 'uploaded',
  'data_list_datasets.generated': 'generated{edited}',
  'data_list_datasets.generated_for': 'generated for scenario {scenario}{edited}',
  'data_list_datasets.edited': ', edited by hand',
  'data_list_datasets.more_columns': '+{count} more',
  'data_list_datasets.more': 'showing the first {shown} of {total} datasets',
  // data_set_slot_label
  'data_set_slot_label.done': 'Slot "{slot}" is now labelled "{label}".',
  'data_set_slot_label.was': 'label was: "{previous}"',
  'data_set_slot_label.was_none': 'the slot had no label',
  'data_set_slot_label.unchanged':
    'Slot "{slot}": nothing to change, the label is already "{label}".',
  'data_set_slot_label.not_undoable.no_previous':
    'The slot had no label and a label cannot be cleared, so this change cannot be undone from the log.',
  'data_set_slot_label.not_undoable.secret':
    'The previous label held a secret, so it is not kept: this change cannot be undone from the log.',
  // data_restore_dataset
  'data_restore_dataset.done':
    'Dataset "{name}" is back to its previous content: {rows} rows, {columns} columns.',
  'data_restore_dataset.undo': 'Call it again to switch back to the content that was replaced.',
  // data_update_dataset
  'data_update_dataset.card.title': 'Update dataset "{name}"',
  'data_update_dataset.card.name': 'rename: "{from}" -> "{to}"',
  'data_update_dataset.card.description': 'new description: "{to}"',
  'data_update_dataset.card.description_clear': 'clear the description',
  'data_update_dataset.card.file':
    'replace the rows with the file {file}: {rows} rows, {size} bytes, sha256 {sha}…; columns: {columns}',
  'data_update_dataset.card.cost.none': 'nothing is uploaded; only the definition changes',
  'data_update_dataset.card.cost.upload': 'uploads the file ({size} bytes) to LoadCraft',
  'data_update_dataset.card.copy':
    'the dataset is used in {consumers} places: LoadCraft saves the change as a copy "{copy}" and leaves the original as it is',
  'data_update_dataset.card.copy_name': '{name}_edit_<time of the save>',
  'data_update_dataset.card.copy_rebound':
    'the sequential compositions that read it are bound to the copy',
  'data_update_dataset.card.copy_unbound':
    'nothing is bound to the copy: every place that reads the dataset keeps its current rows until you bind the copy there',
  'data_update_dataset.card.undo.copy': 'delete the copy (data_delete); nothing is bound to it',
  'data_update_dataset.card.undo.copy_rows':
    'bind the compositions back to the original, then delete the copy (data_delete)',
  'data_update_dataset.card.undo.definition':
    'data_update_dataset with the previous name and description',
  'data_update_dataset.card.undo.rows':
    'data_restore_dataset puts the previous rows back (a name or a description changed in the same call is not undone)',
  'data_update_dataset.unchanged':
    'Dataset "{name}": nothing to change, the values are already as given.',
  'data_update_dataset.done': 'Dataset "{name}" updated: {parts}.',
  'data_update_dataset.part.name': 'name',
  'data_update_dataset.part.description': 'description',
  'data_update_dataset.part.rows': 'rows',
  'data_update_dataset.was_name': 'name was: "{previous}"',
  'data_update_dataset.was_description': 'description was: "{previous}"',
  'data_update_dataset.was_description_none': 'the dataset had no description',
  'data_update_dataset.rows_now': 'now {rows} rows, {columns} columns',
  'data_update_dataset.undo.definition':
    'To undo: data_update_dataset with the previous values (it asks for consent again).',
  'data_update_dataset.undo.rows':
    'To undo the rows: data_restore_dataset. A second call of it switches back.',
  'data_update_dataset.undo.withheld':
    'This change cannot be undone from the log: a previous value holds a secret.',
  'data_update_dataset.undo.none': 'Nothing to undo.',
  'data_update_dataset.copy':
    'Dataset "{original}" has several consumers, so it stays as it was: the change ({parts}) went to a copy "{name}" ({id}).',
  'data_update_dataset.copy_unused':
    'Nothing uses the copy yet. To undo, delete the copy (data_delete).',
  'data_update_dataset.copy_rebound':
    'Compositions {names} now use the copy. To undo: bind them back to the original, then delete the copy (data_delete).',
  // data_regenerate_dataset
  'data_regenerate_dataset.card.title': 'Regenerate rows of dataset "{name}"',
  'data_regenerate_dataset.card.mode.expand':
    'add new rows up to {after} (now {now}); the existing rows stay',
  'data_regenerate_dataset.card.mode.reroll':
    'replace all {now} rows with {after} fresh ones from the recipe',
  'data_regenerate_dataset.card.recipe': 'recipe: {recipe}',
  'data_regenerate_dataset.card.cost':
    'runs the recipe generators for {rows} rows; a column made by a model calls the LLM',
  'data_regenerate_dataset.card.undo': 'data_restore_dataset puts the previous rows back',
  'data_regenerate_dataset.done.expand':
    'Dataset "{name}" expanded from {before} to {rows} rows ({columns} columns).',
  'data_regenerate_dataset.done.reroll':
    'Dataset "{name}" rerolled: {rows} fresh rows instead of {before} ({columns} columns).',
  'data_regenerate_dataset.undo':
    'To undo: data_restore_dataset with the dataset. A second call of it switches back.',
  // data_regenerate_column
  'data_regenerate_column.card.title': 'Regenerate column {column} of {name}',
  'data_regenerate_column.card.dataset': 'Dataset: "{name}" [{id}] ({rows} rows)',
  'data_regenerate_column.card.column': 'Column: {column}',
  'data_regenerate_column.card.with.generator': 'With: generator {source}',
  'data_regenerate_column.card.with.llm': 'With: AI (llm)',
  'data_regenerate_column.card.settings': 'Settings: {settings}',
  'data_regenerate_column.card.preview.yes': 'Preview only: yes (nothing is saved)',
  'data_regenerate_column.card.preview.no':
    'Preview only: no (the column is replaced in every row)',
  'data_regenerate_column.card.cost.generator': 'a generator is free',
  'data_regenerate_column.card.cost.llm': 'AI is about one LLM call',
  'data_regenerate_column.card.undo': 'data_restore_dataset puts the previous content back',
  'data_regenerate_column.card.undo.preview': 'a preview saves nothing',
  'data_regenerate_column.done':
    'Column {column} of "{name}" regenerated with {source}: {rows} rows.',
  'data_regenerate_column.preview':
    'Preview of column {column} of "{name}" with {source} (nothing saved):',
  'data_regenerate_column.sample': '- {value}',
  'data_regenerate_column.hidden': 'The values are not shown: the column looks like a secret.',
  'data_regenerate_column.warning': 'Warning: {warning}',
  'data_regenerate_column.hint.guessed': 'Hint: {kind} (guessed from the column name)',
  'data_regenerate_column.hint.given': 'Hint: {kind}',
  'data_regenerate_column.hint.none':
    'No hint was found for this column, so the generator guesses by itself: give config.hint (for example "locale") for the kind you want.',
  'error.data_column_is_secret.message':
    'Column "{column}" looks like a secret, so it is not regenerated here.',
  'error.data_column_is_secret.hint':
    "Nothing was sent. Credentials are made by data_create_accounts or loaded from the user's file with data_create_dataset, never generated into a column.",
  'data_regenerate_column.undo':
    'To undo: data_restore_dataset with the dataset. A second call of it switches back.',
  'error.data_unknown_column.message':
    'Dataset "{name}" has no column "{column}". Its columns: {columns}.',
  'error.data_unknown_column.hint': 'Nothing was sent. Call again with one of these columns.',
  'error.data_update_kind.message':
    'Dataset "{name}" is of type {type}: only datasets made of rows (csv, tsv, ssv, json) can be edited here.',
  'error.data_update_kind.hint': 'Nothing was changed. The user edits this dataset in the app.',
  'error.data_file_changed.message':
    'The file {file} changed after the card was made, so nothing was uploaded.',
  'error.data_file_changed.hint': 'Call the tool again to get a card for the file as it is now.',
  'error.data_regenerate_no_recipe.message':
    'Dataset "{name}" has no saved recipe, so LoadCraft cannot generate rows for it.',
  'error.data_regenerate_no_recipe.hint':
    'Nothing was changed. Load rows from a file with data_update_dataset, or ask the user.',
  // data_delete
  'data_delete.card.title': 'Delete dataset "{name}"',
  'data_delete.card.item': {
    one: 'the dataset {id} with its {rows} row',
    other: 'the dataset {id} with its {rows} rows',
  },
  'data_delete.card.users_none': 'no scenario or composition reads it',
  'data_delete.card.users_unknown':
    'who reads it could not be checked (the backend refuses the delete when something does, unless forced)',
  'data_delete.card.users': {
    one: 'read by {count} scenario or composition, which keeps running without it: {names}',
    other: 'read by {count} scenarios and compositions, which keep running without it: {names}',
  },
  'data_delete.card.forced': 'forced: it goes although they still use it',
  'data_delete.card.stays': 'stay: the scenarios, the compositions, past runs and their results',
  'data_delete.card.undo': 'it is deleted for good; generate or load the data again',
  'data_delete.done': 'Dataset "{name}" deleted ({count}).',
  'error.data_dataset_in_use.message':
    'Dataset "{name}" is still read by {count} scenarios or compositions: {users}.',
  'error.data_dataset_in_use.hint':
    'Nothing was changed. Tell the user who still uses it. Only if they want it gone anyway, call data_delete again with force: true.',
  'data_delete.stays': 'The scenarios, the compositions and past runs stay. This cannot be undone.',
  // data_ask_copilot
  'data_ask_copilot.card.title': 'Ask the data hub copilot',
  'data_ask_copilot.card.for.scenario': 'about the scenario "{name}" ({id})',
  'data_ask_copilot.card.for.composition': 'about the composition "{name}" ({id})',
  'data_ask_copilot.card.message': 'asks: "{message}"',
  'data_ask_copilot.card.profile': 'with the load profile: {profile}',
  'data_ask_copilot.card.no_profile': 'with no load profile (none is chosen)',
  'data_ask_copilot.card.proposes': 'it proposes actions; none is applied or saved',
  'data_ask_copilot.card.cost': 'one to three model calls (LLM) for this turn',
  'data_ask_copilot.card.undo': 'the data stays as it is',
  'data_ask_copilot.header.scenario': 'Data hub copilot on the scenario "{name}":',
  'data_ask_copilot.header.composition': 'Data hub copilot on the composition "{name}":',
  'data_ask_copilot.reply': 'reply: {reply}',
  'data_ask_copilot.no_actions': 'It proposes no actions.',
  'data_ask_copilot.actions': {
    one: '{count} action proposed (nothing is applied): {kinds}',
    other: '{count} actions proposed (nothing is applied): {kinds}',
  },
  'data_ask_copilot.issues': 'issues: {issues}',
  'data_ask_copilot.chips': 'it suggests asking: {chips}',
  'data_generate_dataset.card.title.flow': 'Generate a dataset with AI for the flow {target}',
  'data_generate_dataset.card.title.scenario':
    'Generate a dataset with AI for the scenario {target}',
  'data_generate_dataset.card.title.slot':
    'Generate a dataset with AI for the slot {slot} of the scenario {target}',
  'data_generate_dataset.card.for.flow': 'For: the data the steps of the flow {target} need',
  'data_generate_dataset.card.for.scenario': 'For: the data of the scenario {target}',
  'data_generate_dataset.card.for.slot': 'For: the slot {slot} of the scenario {target}',
  'data_generate_dataset.card.rows': 'Rows: {rows}, file type {type}',
  'data_generate_dataset.card.name': 'The new dataset is named {name}',
  'data_generate_dataset.card.name.picked':
    'LoadCraft picks the name of the dataset when it saves (a free name, or the dataset of the same columns it made before); the result names it',
  'data_generate_dataset.card.enrich.on': 'A model enriches the values',
  'data_generate_dataset.card.enrich.off': 'No model enriches the values',
  'data_generate_dataset.card.cost': 'about one LLM generation per dataset',
  'data_generate_dataset.card.undo': 'data_delete removes the new dataset (it asks the user too)',
  'data_generate_dataset.progress.start': 'Starting the dataset generation',
  'data_generate_dataset.progress.step': 'Dataset generation: {step} ({percent}%)',
  'data_generate_dataset.step.prepare': 'preparing',
  'data_generate_dataset.step.generate': 'generating the rows',
  'data_generate_dataset.step.format': 'formatting',
  'data_generate_dataset.step.save': 'saving',
  'data_generate_dataset.done.created':
    'Generated the dataset {name}: {rows} rows, {columns} columns.',
  'data_generate_dataset.done.refreshed':
    'Refreshed the dataset {name} of the slot: {rows} rows, {columns} columns.',
  'data_generate_dataset.fewer': 'You asked for {asked} rows; LoadCraft made {rows}.',
  'data_generate_dataset.columns': 'Columns: {names}{more}',
  'data_generate_dataset.undo': 'To remove it: data_delete with this dataset (it asks the user).',
  'error.data_generate_failed.message': 'LoadCraft could not generate the dataset: {cause}',
  'error.data_generate_failed.hint':
    'Nothing was saved. Run it again when the user wants to, or generate for a scenario or a slot instead.',
  // data_check_dataset
  'data_check_dataset.card.title': 'Check dataset {name} against {env}',
  'data_check_dataset.card.protected':
    'PROTECTED environment "{env}": the check signs in there with a real account of the dataset.',
  'data_check_dataset.card.dataset': 'Dataset: "{name}", columns: {columns}',
  'data_check_dataset.card.env': 'Environment: "{env}" at {origin}',
  'data_check_dataset.card.env.noOrigin': 'Environment: "{env}"',
  'data_check_dataset.card.signs':
    'Signs in as: slot "{slot}" of the scenario "{scenario}" (row 1 of the dataset; no value is shown)',
  'data_check_dataset.card.requests': 'Requests: one sign-in plus up to 3 lookups per id column',
  'data_check_dataset.card.cost': 'traffic: one sign-in and a few lookups',
  'data_check_dataset.card.undo': 'the probes only read; nothing to undo',
  'data_check_dataset.kind.auth': 'sign-in',
  'data_check_dataset.ok': '{what} ok{numbers}',
  'data_check_dataset.failed': '{what} failed{numbers}',
  'data_check_dataset.done': 'Dataset "{name}" on {env}: {results}.',
  'data_check_dataset.used': 'Used: {sampled}',
  'error.data_check_binding_none.message':
    'Dataset "{name}" is bound to no slot of any scenario, so there is nothing to sign in to.',
  'error.data_check_binding_none.hint':
    'Nothing was sent. Bind it with data_set_bindings, then check it.',
  'error.data_check_binding_unknown.message':
    'The scenario and slot asked for do not use this dataset. It is used in: {used}.',
  'error.data_check_binding_unknown.hint':
    'Nothing was sent. Pass scenario_id and slot of one of those, or neither when there is one.',
  'error.data_check_binding_ambiguous.message':
    'Dataset "{name}" is used in more than one place: {used}.',
  'error.data_check_binding_ambiguous.hint':
    'Nothing was sent. Call again with scenario_id and slot of the one to check.',
  'error.data_check_unsupported_source.message':
    'Dataset "{name}" is not a file dataset: this tool signs in with row 1 of a file dataset only.',
  'error.data_check_unsupported_source.hint':
    'Nothing was sent. A database dataset is tested in the application.',
  'error.data_check_env_changed.message':
    'Environment "{env}" is protected now, and the card the person agreed to did not say so: nothing was probed.',
  'error.data_check_env_changed.hint':
    'Nothing was sent. Call again: the card for a protected environment is a separate question.',
  'error.data_check_changed.message':
    'Dataset "{name}", its use or the environment changed after the card was shown, so nothing was probed.',
  'error.data_check_changed.hint': 'Nothing was sent. Call again for a card of the current state.',
  // data_suggest_actions (card)
  'data.suggestCard.title': 'Suggest the test data for {target}',
  'data.suggestCard.cost': 'up to 3 LLM calls (none when the data is ready)',
  'data.suggestCard.undo': 'it applies nothing: the suggestion is only read',
  // data_create_dataset (card)
  'data.createCard.title': 'Create dataset {name}',
  'data.createCard.title.picked': 'Create a dataset with the rows of slot {slot}',
  'data.createCard.cost': 'uploads the file when the source is a file',
  'data.createCard.undo': 'data_delete removes the new dataset',
  'data.createCard.dataset.named': 'dataset "{name}"',
  'data.createCard.dataset.picked': 'the dataset with the rows of slot {slot}',
  'error.data_create_changed.message':
    'What {dataset} would be made from changed after the card was shown, so nothing was saved.',
  'error.data_create_changed.hint':
    'Nothing was saved. Call again for a card of the current state.',
} as const satisfies Readonly<Record<string, Entry>>;
