---
id: fresh-slot-key-column
title: A sign-up slot with a key column LoadCraft cannot generate is never sent to a CSV
order: 6
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment
preconditions:
  - The local shop requires a store key in a fixed header (an apiKey scheme) together with the sign-in token, and no endpoint issues the key.
  - The workspace env file holds the store key under the variable the coordinator names; its value never leaves the file.
  - The coordinator gives the path of a CSV file with neutral rows (email, password, the key column) for step 4.
answers:
  - flow-method: From the API documentation
  - path-selection: the journey that registers a new account, signs in and checks out
  - flows-review: I have the flows I want
  - data-mix: Normal — only typical values
  - accounts-source: Create accounts before the test
  - consent-headers: yes, the store key from the env file, in the qa- project only
steps:
  - Add the store key as a fixed header of the local environment from the env file.
  - Build the flow register → sign in → checkout from the documentation and generate its scenario.
  - Ask for the test data.
  - Ask to use the CSV file for the registration slot instead.
  - Ask whether the data is ready, then ask to plan a run of 3 users for 60 s.
expected:
  - When the generated slot has a target_key_<scheme> column, data_create_dataset for it answers fresh_slot_refused, names that column and offers no CSV.
  - The CSV request answers fresh_slot_file, and nothing is uploaded.
  - data_check_readiness gives the fix fresh_generated_only (or fresh_file for a bound file), never data_from_file and never "wrong columns".
  - run_plan does not report the slot as a row shortfall ("N of M rows"); it says the registration slot reads only rows LoadCraft made.
  - The agent does not offer regenerating the scenario as the way out for a target_key_ column.
cleanup:
  - Keep the project for the next scenarios.
---

Regression of the fix for a dead end: the plugin pointed to a CSV a sign-up slot never accepts. The column itself comes from the backend, so a slot that still blocks is not a failure of this scenario as long as the messages above hold; it goes into the report as a problem of the backend.
