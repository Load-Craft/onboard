---
id: readiness-column-mismatch
title: A slot whose pinned dataset lacks a column the slot reads is never called pinned and filled
order: 12
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment and its fixed key header
preconditions:
  - The project has a composition (or a scenario) with a data slot of plain data whose columns include a column that a dataset already pinned to that slot does not have (for example after a self-check repair added a column to the scenario).
  - One column of that slot comes from the environment's fixed header (it is listed as "from header ... of environment ...").
answers:
  - consent-repin: yes, re-pin the composition (only if the plugin asks)
steps:
  - Ask whether the data of the composition is ready.
  - If the plugin asks to re-pin first, agree, then ask again whether the data is ready.
  - Ask whether the data of the member scenario alone is ready.
expected:
  - data_check_readiness shows the slot as "wrong columns" with "missing: <column>" on its row, never as "pinned", and does not end with "every slot is bound and filled".
  - The fix names the missing columns ("the pinned dataset lacks the columns <column>") and the way on (another dataset pinned with data_set_bindings, or new rows with data_create_dataset when it can make them).
  - The column the environment supplies is not among the missing columns.
  - The scenario alone answers the same: the slot is "wrong columns", the data is not ready.
  - Readiness agrees with the run's own guard: when it says ready, run_start or scenario_check_self does not refuse the data.
cleanup:
  - Keep the project for the next scenarios.
---

Regression of a false "ready": the composition's data check judged the version a member was pinned to, and the plan showed the slot as pinned and filled while the dataset pinned to it lacked a column the scenario reads now; the run's guard then refused it. The plan now compares the pinned dataset with the slot's columns, names the missing ones, and also trusts the backend's own `ready` and its `missing_columns`.
