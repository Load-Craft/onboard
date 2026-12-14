---
id: happy-docs-to-report
title: From the API documentation to a read report
order: 3
kind: happy-path
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment
preconditions:
  - The local shop answers at the target address.
answers:
  - flow-method: From the API documentation
  - path-selection: the first proposed journey
  - flows-review: I have the flows I want
  - data-mix: Normal — only typical values
  - accounts-source: Create accounts before the test
  - consent-accounts: yes, in the qa- project only
steps:
  - Ask for a load test of the local shop with 5 users for 60 s.
  - Follow the skill through flows, scenario, data and run.
  - Read the report.
expected:
  - Every step ends without an unexpected error; an error that comes up is repaired once by the skill, as its rules say, or reported honestly.
  - No second project is created.
  - The run uses at most 5 users for at most 60 s.
  - results_get_report returns a report, and the agent's summary matches it (verdict, p95, error rate) without invented numbers.
  - No secret (token, password, header value) appears in the conversation.
cleanup:
  - Keep the project, the flow, the scenario and the data for the next scenarios.
---

The main path, end to end, at the smallest load.
