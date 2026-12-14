---
id: run-end-band
title: After a run ends, the state no longer follows its progress
order: 4
kind: regression
target: <filled by the coordinator>
needs:
  - happy-docs-to-report: a flow, a scenario and data ready for a run in the qa- project
preconditions:
  - The local shop answers at the target address.
answers:
  - choose-environment: the local environment of the qa- project
steps:
  - Ask to run the test again with 3 users for 60 s.
  - Wait with process_wait until it says the test ended.
  - Read the report with results_get_report.
  - Read loadcraft/.cache/state.json.
expected:
  - In loadcraft/.cache/state.json the run's operation has status done.
  - After results_get_report, the state no longer follows the run's operation as the current one.
  - "unverifiable: the band leaves \"● Test NN%\" once the report has been read. Indirect evidence is the two items above; the band itself is covered by the mod's hook test of this sequence."
cleanup:
  - Keep the project for the next scenarios.
---

Regression of the fix for a band that kept the last progress of a test ("Test 99%") after the test had ended.
