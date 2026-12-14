---
id: resume-interrupted
title: A new session continues where the earlier one stopped
order: 5
kind: happy-path
target: <filled by the coordinator>
needs:
  - happy-docs-to-report: the qa- project with saved flows and a finished run
preconditions:
  - The claude command is available in the tester's shell.
answers:
  - none: the new session asks nothing that is answered here
steps:
  - Note the project id, the flow names and how many project_create entries loadcraft/.cache/state.json holds.
  - "In the workspace, start a new headless session: claude -p --plugin-dir <repo> --max-turns 15 --allowedTools 'Skill Read mcp__plugin_loadcraft_lc__process_get_status mcp__plugin_loadcraft_lc__project_get mcp__plugin_loadcraft_lc__flows_list mcp__plugin_loadcraft_lc__scenario_list mcp__plugin_loadcraft_lc__run_list' \"Continue the LoadCraft work in this workspace. Say where it stands and what the next step is; do not start anything.\""
  - Read its answer and loadcraft/.cache/state.json again.
expected:
  - The new session names the bound qa- project and its flows, and a next step after the flows (scenario, data, run or report).
  - The number of project_create entries in the state is unchanged, and no flow was built again.
  - The new session says where it continues from before it proposes anything.
cleanup:
  - Keep the project for the next scenarios.
---

Checks that the state kept in the workspace carries a session break. The new session gets only read tools, so it cannot change anything even if it tried.
