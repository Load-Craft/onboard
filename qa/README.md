# qa/ — live QA of the LoadCraft plugin

A development tool, not part of the product. The published plugin never names `qa/`, the stand-alone skill ZIPs leave it out, and a repository archive leaves it out too (`.gitattributes`). `tests/qa-scenarios.spec.ts` checks all of this.

Who takes part:

- **The coordinator** is the `plugin-development` session. It sends the tester the order to run, reads the session report, asks other parts to confirm problems, and writes the iteration report.
- **The tester** is a Claude Code session with both plugins loaded. It runs the scenarios alone, with nobody at the session, against a local LoadCraft instance and the local shop (an e-commerce API with a web frontend). It answers the plugin's questions itself, consent included, but only from the answers written in the scenario, and only on the local instance and in its own `qa-` project.
- **The user** decides, together with the coordinator, what gets fixed and when.

| Path | What it is |
|---|---|
| `.claude-plugin/plugin.json` | the `loadcraft-qa` dev plugin |
| `skills/loadcraft-qa/SKILL.md` | how the tester runs scenarios and reports |
| `skills/loadcraft-qa/references/verdict-format.md` | the format of the session report |
| `scenarios/<id>.md` | one scenario. Frontmatter: `id, title, order, kind, target, needs, preconditions, answers, steps, expected, cleanup` |
| `reports/` | session reports of testers (ignored by git) |
| `iterations/` | iteration reports of the coordinator (ignored by git) |

## Order of the scenarios

One tester session runs them in this order. `all` means this order. Each scenario lists in `needs` what it takes from an earlier one. Scenarios 2 to 7 share the session's `qa-` project.

| order | id | kind | needs |
|---|---|---|---|
| 1 | `band-phrase-click` | indirect | nothing; runs before a project is bound |
| 2 | `local-env-before-create` | regression | nothing; creates the `qa-` project |
| 3 | `happy-docs-to-report` | happy-path | the project and its local environment |
| 4 | `run-end-band` | regression | a flow, a scenario and data ready to run |
| 5 | `resume-interrupted` | happy-path | saved flows and a finished run |
| 6 | `fresh-slot-key-column` | regression | the project and its local environment |
| 7 | `har-import` | happy-path | the project; a HAR file from the coordinator |
| 8 | `docs-drift-status` | regression | the project with active docs sent from `loadcraft/openapi.json` |
| 9 | `env-supplied-key-column` | regression | a scenario whose key column comes from the environment's fixed header |
| 10 | `env-header-rejected` | regression | the project with its local environment, its fixed key header and active docs |
| 11 | `composition-stale-pin` | regression | a composition whose member scenario moved on to a newer version than the pin |
| 12 | `readiness-column-mismatch` | regression | a slot whose pinned dataset lacks a column the slot reads; one column from the environment's fixed header |
| 13 | `generated-dataset-name` | regression | two generated scenarios declaring `scenario_auto_data` with different columns; the first one's rows already made |

Kinds:
- `regression` checks a bug fixed earlier;
- `happy-path` checks a main path;
- `indirect` checks only what an agent can see. Items marked `unverifiable:` go into the report as "not verifiable automatically", together with their indirect evidence.

## Starting a tester session

In the workspace of the local shop:

```bash
claude --plugin-dir <onboard repo> --plugin-dir <onboard repo>/qa
```

The LoadCraft plugin there points at the local instance (`loadcraft_url`, `api_url`, a token with Read, Run and Write). The user settles `BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1` on the LoadCraft backend before the session. The tester never changes it.

**Consent.** The tester answers consent questions asked with `AskUserQuestion`, including those with a confirmation token, from the scenario's `consent-*` answers. An MCP dialog the agent cannot answer makes that step blocked. The tester describes the dialog and goes on.

## Before every round (coordinator)

A round tests only what the tester's session really runs. Before sending it:

1. **Plugin.** After a plugin change on `main`, the user types `/reload-plugins` in the tester session (skills, mod, hooks) **and** reconnects the LoadCraft MCP server with `/mcp`. `/reload-plugins` alone keeps the old server process running. If in doubt, restart the session.
2. **Check the server version.** Ask the tester for a marker that only the new code shows, for example a field or a sentence the change added. Never assume that a reload worked.
3. **Backend.** Ask the backend agent which branch and commit serve the API the plugin calls. Its auto-reload may not see changes, so after a backend change the backend is restarted by hand, with the user's agreement, before the round.
4. **Environment values.** A failure on a key or a token is checked against the target first. The value stored in the project's environment can be stale; only the user changes it.
5. **Docker.** Do not start a round while the container runtime is being restarted. LoadCraft runs its load generator in containers.

## Sending the session (coordinator)

One message with `SendMessage` to the tester session:

```text
Run all QA scenarios with the loadcraft-qa skill.
target=<http://localhost:PORT of the shop API> frontend=<http://localhost:PORT of the shop frontend>
repo=<path of the onboard repository>
store key variable=<name of the env file variable>  har=<path of the HAR file>  csv=<path of the CSV file>
Confirmed by the user: BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1 on the local backend.
```

The tester answers with one summary (`QA session: <n> pass, <n> fail, <n> blocked`, one line per problem, the report path) and the file `qa/reports/<date>-session.md`.

## Process of an iteration

1. **Test.** The tester runs the session and reports. The tester fixes nothing.
2. **Confirm, do not fix.** The coordinator also fixes nothing right after the report. When a problem depends on the LoadCraft backend or another part of the application, the coordinator asks the agent of that part (for example the `loadcraft-dev` session) only to confirm the problem from its side. That agent makes no decision and implements nothing.
3. **Iteration report.** The coordinator writes `qa/iterations/<n>.md`. It holds:
   - every problem of the session;
   - which part each problem belongs to, and whether that part confirmed it;
   - steps to reproduce and evidence, without secrets.
4. **Plan.** The coordinator and the user make the repair plan from the iteration report: what is fixed, in which order, and what waits.
5. **Fixes.** One branch per fix. Each starts with a failing test (vitest, hook test or eval), then gets a PR and CI. It is merged with the user's agreement.
6. **Next iteration.** The tester runs all scenarios again. A problem is fixed only when its scenario passes.

A problem found outside a scenario becomes a new scenario, so every later iteration checks it.

## Writing a scenario

- Describe the target only as "the local shop". `target` stays `<filled by the coordinator>`. Never use the name of a real system; `tests/no-target-names.spec.ts` enforces this.
- `answers` holds `<panel id>: <option>`, using the panel ids of `skills/loadcraft-test/references/panels.md`, plus `consent-<what>: <answer>` for consent questions.
- Every `expected` item is checkable from a tool result or from `loadcraft/.cache/state.json`. Anything no agent can see starts with `unverifiable:` and names its indirect evidence.
- Loads stay small: at most 5 users for at most 60 s. Use local instances and local targets only.
