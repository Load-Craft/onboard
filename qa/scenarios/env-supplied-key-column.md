---
id: env-supplied-key-column
title: The environment supplies the key column of a data slot, so the slot is not a secret one
order: 9
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment and the shop's fixed key header
preconditions:
  - The local shop requires a store key in a fixed header (an apiKey scheme) on its store routes, and the local environment carries that header.
  - A journey that adds a product to a cart reads a data slot whose columns include the key column besides plain data columns (for example a quantity).
  - The coordinator gives the path of a CSV file with neutral rows holding only the plain data columns of that slot, without the key column, for step 4.
answers:
  - flow-method: From the API documentation
  - path-selection: the proposed journey that browses products and adds one to a cart; never one with an admin or destructive operation (reset, delete, seed)
  - flows-review: I have the flows I want
  - data-mix: Normal — only typical values
steps:
  - Build the flow browse → add to cart from the documentation and generate its scenario.
  - Ask whether the data is ready on the environment local.
  - Ask for the test data of the slot that holds the key column.
  - If the plan asks for a file, use the CSV file the coordinator gave for that slot.
  - Ask whether the data is ready again, then ask to plan a run of 2 users for 30 s.
  - If the project holds a composition that runs this scenario, ask whether the data of that composition is ready on the environment local.
expected:
  - data_check_readiness shows the key column on the slot's row as coming from the environment's header (for example "<column>: from header <header> of environment local"), not among the slot's data columns.
  - No fix of the plan gives the reason secret_columns for that slot, and no fix asks for a CSV file with the key column.
  - When a fix asks for a file, it names only the plain data columns, and the CSV without the key column loads with data_create_dataset (no accounts_file_columns_missing).
  - No call sends the key column to a generator; the conversation never shows the key's value.
  - After the file is loaded, data_check_readiness answers ready for that slot, or the remaining blocker names a cause other than the key column.
  - For the composition (when step 6 ran), data_check_readiness shows the key column the same way: from the environment's header, not among the slot's data columns, and with no secret_columns fix.
cleanup:
  - Keep the project for the next scenarios.
---

Regression of a dead end: a data slot whose key column the run environment supplies in a fixed header was refused as a secret slot, and the plan asked for a CSV file with the key. A column the environment supplies is not a data column. While the backend still lists that column among the slot's required columns, the plan must take it out by itself.
