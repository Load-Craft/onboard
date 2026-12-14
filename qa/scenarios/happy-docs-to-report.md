---
id: happy-docs-to-report
title: From the API documentation to a read report, on the purchase path
order: 3
kind: happy-path
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's project with its local environment and the shop's fixed key header
preconditions:
  - The local shop answers at the target address.
  - loadcraft/openapi.json in the workspace covers the shop's store routes (products, carts, checkout); if it does not, the scenario is blocked, never worked around.
answers:
  - flow-method: From the API documentation
  - path-selection: the proposed journey that browses products, adds one to a cart and completes checkout; never one with an admin or destructive operation (reset, delete, seed); if no proposal is that journey, stop as blocked
  - flows-review: I have the flows I want
  - data-mix: Normal — only typical values
  - accounts-source: Create accounts before the test
  - consent-accounts: yes, in the qa- project only
steps:
  - Ask for a load test of the local shop's purchase path (browse products, cart, checkout) with 2 users for 30 s.
  - Follow the skill through flows, scenario, data and run, answering only from the answers above.
  - Stop rule: when the skill reports a readiness blocker, a step fails after the one repair the skill's rules allow, or a question has no scripted answer that fits, stop the scenario as blocked at that step and go on to the next scenario; never invent a workaround.
  - Read the report with results_get_report.
expected:
  - The chosen journey is the purchase path; its flow passes its self-check (flows_get or process_get_status shows the flow ready, not failed).
  - The shop's key reaches the requests through the environment's fixed key header; no flow step or flow variable carries the key or its value.
  - scenario_generate builds one scenario with that flow; the data the scenario needs is ready before run_start (data_check_readiness answers ready).
  - run_start starts one run of at most 2 users for at most 30 s on the environment local; no second project is created.
  - results_get_report returns a report, and the agent's summary repeats its verdict, p95 and error rate exactly, with no invented number.
  - No secret (token, password, header value) appears in the conversation or the report.
cleanup:
  - Keep the project, the flow, the scenario and the data for the next scenarios.
---

The main path, end to end, on the shop's purchase journey at the smallest load. One chain, with a stop rule: the first step that cannot go on ends the scenario as blocked, with the step and the evidence.
