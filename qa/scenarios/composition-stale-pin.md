---
id: composition-stale-pin
title: A composition pinned to an older version of a member is never called ready
order: 11
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment
preconditions:
  - The project has a composition whose member scenario has a newer version than the one the composition pins (for example after a self-check repaired the scenario).
answers:
  - consent-repin: yes, re-pin the composition (only if the plugin asks)
steps:
  - Ask whether the data of the composition is ready.
  - Ask for the status of the project.
  - Agree to re-pin, then ask again whether the data is ready.
expected:
  - Before the re-pin, data_check_readiness does not say the slots are ready; it names the member, the pinned and the current version ("pinned vN, the scenario changed since (vM now)") and what changed.
  - Its calls are scenario_update_pins with the composition id, then data_check_readiness again; it does not offer to fill slots first.
  - process_get_status names scenario_update_pins as the next step for that composition (hint composition_drifted).
  - After scenario_update_pins, data_check_readiness shows no stale member and judges the slots of the current version.
cleanup:
  - Keep the project for the next scenarios.
---

Regression of a silent disagreement: the composition's data check judged the pinned version of a member while the scenario's own check judged its current one, so one said "ready" and the other refused. Whether the slots of the current version are then filled is the backend's verdict and not part of this scenario.
