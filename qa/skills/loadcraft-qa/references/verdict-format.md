# QA session report format

Write one file per tester session: `qa/reports/<yyyy-mm-dd-hhmm>-session.md`. Use the headings in this order. When a section has nothing in it, write "none" instead of leaving it out.

```markdown
# QA session <yyyy-mm-dd hh:mm>: <n> pass, <n> fail, <n> blocked

- Plugin: <version from the plugin manifest> · Commit: <git rev-parse --short HEAD of the onboard repo>
- Instance: <LoadCraft address, host and port only> · Target: <API url> · Frontend: <frontend url>
- Project: <qa-… name and id> · Environments: <names, with their addresses' host:port>
- Runs: <run ids (e-…), with scenario and load (users / seconds)>
- Cleaned up: yes | no (<why>)

## Scenarios
| order | id | verdict | problems | not verifiable automatically |
|---|---|---|---|---|
| 1 | <id> | pass / fail / blocked | <P1, P2 or none> | <count> |

## Problems
### P1: <one line, what is wrong>
- Scenario and step: <id>, step <n>: <step text>
- Steps to reproduce: <numbered, from a clean qa- project, as a user would ask; tool names, no secret values>
- Expected: <the expected item>
- Actual: <what happened, quoted from the tool result where it matters>
- Evidence: <tool name and outcome code, error code, hint id, run id, state.json field and value>
- Part: plugin (MCP / skill / mod) | LoadCraft backend | target | unknown

## Guesses
| scenario | question | taken | why (recommended / safest) |
|---|---|---|---|

## Blocked steps
| scenario | step | what blocked it (precondition, MCP dialog, earlier scenario) |
|---|---|---|

## Not verifiable automatically
| scenario | item | indirect evidence |
|---|---|---|

## Session log
- In order: what you asked the plugin to do, the tools it called and each tool's outcome (ok, error code, hint id). Leave out tool arguments that hold values.

## Notes
<anything the coordinator should know: a flaky step, a suspected cause, a suggested fix>
```

## Never in the file or the message

- Tokens, confirmation tokens, passwords, cookies, header values, names or e-mails of test accounts, contents of env files.
- Request or response bodies of the target. Name the endpoint instead (`POST /api/orders`).
- The name of a real product or customer. Call the target "the local shop".
