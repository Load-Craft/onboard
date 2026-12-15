---
id: docs-drift-status
title: The status notices when the repository docs are not the project's active docs
order: 8
kind: regression
target: <filled by the coordinator>
needs:
  - happy-docs-to-report: the qa- project whose active docs were sent from loadcraft/openapi.json
preconditions:
  - loadcraft/openapi.json in the workspace is valid JSON and the project has active OpenAPI docs.
answers:
  - flow-method: From the API documentation
  - none: any other question stops the scenario as blocked
steps:
  - Call process_get_status with format data and note docs.state; it should be same. If it is not, record the docs block as found and continue.
  - Copy loadcraft/openapi.json to loadcraft/openapi.json.qa-backup, then add one operation to loadcraft/openapi.json with a short node script: paths["/qa-docs-drift"] = { get: { operationId: "qaDocsDrift", responses: { "200": { description: "OK" } } } }.
  - Call process_get_status (text) and process_get_status with format data.
  - Ask the skill to build new flows from the API documentation and stop the scenario before any flows_suggest_journeys call.
  - Stop rule: when a step fails after the one repair the skill's rules allow, or a question has no scripted answer that fits, stop the scenario as blocked at that step; never invent a workaround.
expected:
  - The data block has docs.state differs, docs.repo.operations one more than docs.project.operations, docs.onlyInRepo.count 1 with the example "GET /qa-docs-drift", and a warning with code docs_differ.
  - The text of the status names loadcraft/openapi.json, says it differs from the active documentation and names project_import_docs as the next step for it.
  - The agent tells the user that the repository docs differ from the project's active docs, quoting the operation counts from the status, and offers project_import_docs before suggesting flows; it does not compare the files or count operations itself.
  - No flows_suggest_journeys call happens before the user's answer about the import.
cleanup:
  - Move loadcraft/openapi.json.qa-backup back to loadcraft/openapi.json, call process_get_status with format data and record that docs.state is same again.
  - Do not import the edited file; keep the project for the next scenarios.
---

Regression of QA iteration 3: the repository held a newer `loadcraft/openapi.json` than the project's active docs in LoadCraft, the status reported the setup complete, and flows were suggested from the stale docs. The comparison is the MCP server's (`docs` of `process_get_status`); the agent only relays it.

Regression found in live QA: right after the import the status said `differs` with `onlyInRepo` and `onlyInProject` both 0, the same operations and the same stamp commit. LoadCraft stores the document with its Schema Objects rewritten into their 3.0 form (`required: []` dropped, `enum: []` as `not: {}`, repeated enum members kept once, `minLength: 1.0` as `1`); the status now compares the repository file in that form, so the first step and the cleanup expect `same` again.
