---
id: env-header-rejected
title: The environment check tells a stale fixed header from a good one
order: 10
kind: regression
target: <filled by the coordinator>
needs:
  - local-env-before-create: the session's qa- project with its local environment and the shop's fixed key header
preconditions:
  - The local shop requires a store key in a fixed header (an apiKey scheme) on its store routes, and the local environment carries that header from a variable of an env file.
  - The local environment is the project's default environment, is not protected, and the project has active OpenAPI docs with at least one GET without path parameters that declares that header.
  - The coordinator names the env file and the variable that hold the key.
answers:
  - confirm-call: Yes — do exactly this
  - none: any other question stops the scenario as blocked
steps:
  - Call project_check_env and note the line about the fixed headers of the environment local; it should say accepted.
  - Copy the env file the coordinator named to <file>.qa-backup, then set the variable that holds the key to the value qa-stale-key with a short node script; never print the file or the old value.
  - Ask the skill to save the fixed header of the environment local again from that variable, then to check the environment.
  - Stop rule: when a step fails after the one repair the skill's rules allow, or a question has no scripted answer that fits, stop the scenario as blocked at that step; never invent a workaround.
expected:
  - Before the change, the result of project_check_env says the fixed header of the environment local is accepted and names the operation and its 2xx status.
  - After the change, the result no longer says accepted. It either shows the warning env_header_rejected naming the header and a 401 or 403 status, or says the header is not verified with the operation and its status (for example a 400, whose body LoadCraft's probe does not return).
  - process_get_status with format data no longer shows env_checked as ok true for the project.
  - The agent relays the verdict, tells the user to update the value in the env file and save it with project_save_env, and does not start flows, a scenario or data before that; it never asks for the value in the chat.
  - No tool result and no message shows the value of the header, the old value or qa-stale-key.
cleanup:
  - Move <file>.qa-backup back to the env file, save the fixed header of the environment local again from its variable and call project_check_env; record that the header is accepted again.
  - Keep the project for the next scenarios.
---

Regression of QA round 10: the environment carried a stale fixed key header after the target was re-seeded. `project_check_env` reported the environment fine, and the problem surfaced only in the self-check of a scenario, as a 400, after a whole flow, scenario and data cycle. The check now reads the conformance probe LoadCraft sends with the fixed headers: the MCP server picks one documented GET that depends on the header and classifies its status in code; the agent only relays it.
