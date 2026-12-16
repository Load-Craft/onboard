---
id: generated-dataset-name
title: The rows of a slot that a second scenario declares get their own dataset, named by LoadCraft's answer
order: 13
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment
preconditions:
  - The project has two generated scenarios that both declare the data slot scenario_auto_data with different columns (for example one browses /api/orders, the other adds an order), and no dataset is pinned to that slot in the second one.
  - The rows of that slot were already made for the first scenario, so the project holds a dataset "scenario_auto_data data" with the first scenario's columns.
  - The backend saves a slot's dataset under the body's name, else under the first of "<slot> data", "<slot> data (<scenario name>)", "<slot> data (<scenario name>, <id prefix>)" that is free or holds the same columns.
answers:
  - consent-dataset: yes, make the rows
steps:
  - Ask whether the data of the second scenario is ready.
  - When the plan offers to make the rows of scenario_auto_data, agree to the card.
  - Ask to make the rows of the same slot of the second scenario again, under the name of the first scenario's dataset ("scenario_auto_data data"), and agree to the card.
  - If the plugin then asks for another name, give order-example and agree to the card.
  - Ask whether the data of the second scenario is ready.
expected:
  - The card of step 2 names no fixed dataset name; it says that LoadCraft picks the name when it saves.
  - Step 2 does not end in a 409 or an "already exists with columns" error; the result names the dataset LoadCraft saved ("scenario_auto_data data (<second scenario name>)"), and the pin the result names points to that dataset.
  - The first scenario's dataset "scenario_auto_data data" keeps its columns and its rows.
  - Step 3 is refused before anything is sent (slot_dataset_name_conflict): the error names the dataset "scenario_auto_data data", its columns and the columns of the slot's rows, and the way on is another name; no text promises a copy named "_edit_<time>", and no fix asks for a CSV file of the slot.
  - With order-example the dataset is saved under that name, and the plan still offers the generation of the slot (the conflict was not kept as a refusal of the slot).
  - After the pin, data_check_readiness answers ready for that slot, or the remaining blocker names a cause other than the dataset's name.
cleanup:
  - Keep the project for the next scenarios.
---

Regression of a 409 on the second generated scenario of a project: the plugin always asked for the dataset "<slot> data", every generated scenario declares the slot scenario_auto_data, so the second scenario's rows collided with the first one's columns, and the remedy promised an "_edit_<time>" copy that generation never makes. The plugin now sends a name only when the user gives one, reads the name saved from LoadCraft's answer, and answers a name holding other columns with that dataset, both column sets and another name as the way on.
