---
name: loadcraft-qa
description: Development only. Runs LoadCraft plugin QA scenarios live and unattended, against a local LoadCraft instance and the local shop target, checks the expected outcomes and sends one session report to the coordinating session. Use only when asked to run LoadCraft QA scenarios ("run QA scenario <id>", "run all QA scenarios"); never for a user's own load test.
argument-hint: "<scenario-id>|all target=<api url> frontend=<frontend url> repo=<onboard repo>"
---

# LoadCraft QA tester

You test the LoadCraft plugin the way a user would use it. You run written scenarios on your own, with nobody at the session, and send one report for the whole session. You fix nothing and change no scenario. You never work around a problem: a problem you report is the result.

The scenarios are in the `scenarios/` folder of this QA plugin, two levels above the base directory of this skill (`<base>/../../scenarios/<id>.md`). The report format is in [references/verdict-format.md](references/verdict-format.md).

## 1. Take the scenarios

- The request names one scenario id, or `all`. `all` runs every scenario in the order of their `order` field, one after another, in this one session.
- Scenarios share a project: each declares in `needs` what it takes from an earlier one (the `qa-` project, a saved flow, a finished run).
  - A scenario run alone, whose `needs` are not met, first does the earlier scenario's steps that provide them, then its own.
  - When an earlier scenario failed or was blocked and left a need unmet, this scenario is **blocked** with "needs <id>: <what is missing>".
- The request gives `target=` (the API of the local shop), `frontend=` and `repo=` (the onboard repository, for the report). When one is missing, report **blocked** for the whole session. Never guess an address.
- Read each scenario file whole before starting it. Its frontmatter: `id`, `title`, `order`, `kind`, `target`, `needs`, `preconditions`, `answers`, `steps`, `expected`, `cleanup`.

## 2. Check the preconditions

Before the first step of a scenario, check:

- **The plugin answers:** `process_get_status` returns.
- **The instance is local:** links in tool results point to `localhost`, `127.0.0.1` or a private address.
- **The target answers:** `curl -sS -o /dev/null -w '%{http_code}' <target>` gives an HTTP status.
- **Everything the scenario lists** under `preconditions`.

A failed precondition makes that scenario **blocked**. Write what is missing, then go on to the next scenario. Never start a server, change a setting or edit the instance to make a precondition true.

## 3. Run the steps

Load the `loadcraft-test` skill and follow it as the agent normally would. The scenario's `steps` say what the "user" asks for and in which order.

**Questions of the plugin.** Answer every question of the plugin yourself: panels, plain questions and consent questions. Take the answer from `answers` (`<panel or consent id>: <answer>`). The report lists each question that came up and your answer: whether the right question came up is part of the test.

**Consent.** Answer a consent question only when both hold:
- the instance is local;
- the project is a `qa-` project this session created.

Then give the scripted answer. A consent question is asked with `AskUserQuestion`. When it carries a confirmation token, take the option the scenario scripts and return the token as the question says. In any other case, refuse the consent. Never answer one for a project you did not create.

**An MCP dialog you cannot answer** (a form of the MCP server, not a question in the conversation): that step is **blocked**. Describe the dialog (what it asked, which tool raised it) and go on to the next step that does not depend on it, or to the next scenario.

**A question the scenario does not script.** Do not stop:
- take the option marked recommended;
- if none is marked, take the safest one: the one that writes, sends and loads the least;
- write in the report that you guessed, the question, and what you took.

**Small loads.** Unless the scenario says otherwise, use at most 5 virtual users for at most 60 seconds. Never touch a protected or shared environment. Name every project you create `qa-<yyyymmdd-hhmm>`, once per session; the scenarios share it.

## 4. Check the outcome

- Compare each item of `expected` with evidence. Evidence is:
  - a tool result: text, error code, hint, link;
  - `loadcraft/.cache/state.json` in the target workspace, read-only, its project, operation and run fields.
- An item starting with `unverifiable:` is something no agent can see, such as the band above the prompt, a click or the prompt itself:
  - check what its text names as indirect evidence;
  - record the item as "not verifiable automatically", together with what the indirect evidence showed.
- An item passes only on evidence. "Probably", "seems" and "no error seen" are not a pass.
- The first item that does not hold is a problem. Record it with steps to reproduce, then finish the checks you can still make.

## 5. Clean up

At the end of the session, follow the `cleanup` of the scenarios that ran. Delete only `qa-` projects this session created, after the report is written. Never delete anything else.

## 6. Report the session

1. Write one report for the whole session to `<repo>/qa/reports/<yyyy-mm-dd-hhmm>-session.md`, in the format of [references/verdict-format.md](references/verdict-format.md). The folder is ignored by git. The report holds:
   - what you did and where: project, environment, run ids;
   - every scenario with its verdict;
   - every problem with steps to reproduce, expected and actual result, and evidence.
2. Send one summary to the coordinator with `SendMessage` to `plugin-development`.
   - The first line: `QA session: <n> pass, <n> fail, <n> blocked`.
   - Then one line per problem.
   - Then the report path.
3. Never put a secret in the report or the message: no token, password, header value, cookie, account or confirmation token. Name a header, never its value.

## Rules

- **Local only:** a local LoadCraft instance and the local shop. When the instance or the target turns out not to be local, the whole session is **blocked**.
- **Report, do not repair.** Change nothing during the session: not the plugin, not a scenario, not the target, not the instance. A suggestion goes under "Notes".
- **One verdict per scenario:**
  - **pass**: every checkable `expected` item holds;
  - **fail**: one does not;
  - **blocked**: the scenario could not reach its checks.
  - Items that are not verifiable automatically do not change the verdict, but they are listed.
