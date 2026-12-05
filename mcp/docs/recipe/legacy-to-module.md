# Recipe: move a legacy tool onto the module blocks

For a tool still written with `defineTool` in `src/tools/<camelName>.ts` (listed in `LEGACY_TOOLS` of `src/tools/index.ts`).
Its behaviour stays. Only the arguments become the catalog's. Worked on `results_get_errors`.

Rules of the page. Run every command from `mcp/`. Heavy tests go through the test queue prefix of your brief (`Q` below, written
inline, never a shell variable). After each command run `echo "exit $?"`: it must print `exit 0` unless a step says otherwise.
Write English in code. A table decides every choice; no row fits: STOP.

## Which tools this recipe is for

| The legacy tool                                                                                               | Verdict                                                                                                      |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| level 1 read, one or two reads, no long operation, no secret, every argument maps one to one to the catalog   | yes                                                                                                          |
| level 2 or 3, a card of consent, a write, a long operation (`startOperation`), a secret, a file written, a UI | STOP; a tool that asks and is on the allow-list of `src/tools/kit/transitionalConsent.ts`: `transitional.md` |
| the catalog lacks the tool, or its arguments are not the ones the legacy input needs                          | STOP                                                                                                         |

## STOP

Send exactly four lines to the coordinator and wait:

```
STOP <reason> <tool_name>
found: <one sentence, with the line you saw>
need: <what the coordinator must give or decide>
state: branch <name>; <"nothing committed" | "commit <sha>">; files changed: <list | "none">
```

Reasons: `catalog` (the tool or an argument is missing or differs from what the legacy tool needs), `consent` (a write or a card),
`long` (a long operation), `secret`, `outside` (you would change a file this page does not list), `red` (a test outside the
tool's own files is red, or one is red after three different attempts).

## Steps

1. **Catalog.** The brief names a catalog version (a folder with `katalog.json`). Check its `sha256sum`. Copy its four files into
   `catalog/`, then `npm run gen:catalog`. Open the entry of the tool in `catalog/katalog.json`: `class` read, `consent.level` 1,
   `secret` false, `requires_user_interaction` false, no `startOperation`. Anything else: STOP `consent`.
2. **Map the arguments.** Put the legacy zod input beside the catalog `arguments` and fill this table for every legacy argument:

   | Legacy argument                              | Catalog argument                                 | Do                                                                                                     |
   | -------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
   | a run (`execution`)                          | `run_id` (`uuid\|run_handle`, from `ids.run_id`) | `runIdArgument()` in `input`; in `run`: `const { id, run } = await runOf(ctx, projectId, args.run_id)` |
   | `project`                                    | none                                             | drop it; `const projectId = projectIdOf(ctx, undefined)`                                               |
   | any other, same name, same type, same bounds | the same                                         | copy the zod line and its `describe` text (the catalog `doc` wins when they differ)                    |
   | any other that the catalog does not name     | none                                             | STOP `catalog`                                                                                         |
   | a catalog argument the legacy tool lacks     | named                                            | STOP `catalog`                                                                                         |

   `format` is added by `moduleTool`: do not write it. Optional exactly as the catalog says (`required: true` marks the rest).

3. **Find every place that names the tool.** Run `grep -rIn "<tool_name>\|<camelName>" .. --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude=katalog.json`.
   Keep the list: you will touch every line that names an old argument, and check the others.
4. **Test first.** Create `test/tools/<module>/<object>.test.ts` (look at `test/tools/results/getErrors.test.ts`): copy the legacy
   tests of the tool out of its old test file (`test/tools.<something>.test.ts`) and change only the arguments (`execution` becomes
   `run_id`, `project` is removed). Use the module rig (`resultsRig` in `test/tools/results/rig.ts`; the other modules have theirs).
   Keep every assertion on the text and on the data. Add: the first case `expectCatalogEntry(<tool>)`; the legacy argument names are
   refused (`it.each`, no request made); the run from the state (`stateFile`); a run that is not found; a text of the target with a
   control sequence and a credential after `Authorization: Bearer` (`SHAPE_CANARY`) is masked. Delete the moved tests from the old
   file and its imports. Run `Q npx vitest run test/tools/<module>/<object>.test.ts`: it fails (the file of step 5 does not exist).
5. **The tool file.** Create `src/tools/<module>/<object>.ts` on `moduleTool(<META>, { title, input, run, render })`. `<META>` is
   `<TOOL_NAME_UPPER>` of `./meta.generated.js`. Copy the body of the legacy `run` and change only: the project and the run as in
   step 2, the imports (`../kit/transitional.js`, never `../registry.js`), and the `update.log.values` (the catalog's templates name
   the slots; a list in the data fills `{groups}` by its length, so give a value only for a slot the data lacks). `render` is the
   view the legacy tool had (`render: renderXxx`; a legacy `args.format === 'data'` branch goes: `moduleTool` does it). Keep the
   `title`. Keep the readers and the view files as they are (`src/tools/<module>/*.ts`, `src/render/views/*.ts`).
6. **`maskNames`.** The legacy option `maskNames: true` has no place in `moduleTool`. Open `src/tools/shownNames.ts` and read
   `SHOWN_KEYS`. None of those keys in the data of the tool: drop the option and say so in line 4 of the report. A key is there:
   STOP `secret`.
7. **Remove the legacy tool.** Delete `src/tools/<camelName>.ts` with `git rm`. In `src/tools/index.ts` delete its `import` and its
   line in `LEGACY_TOOLS`. In `src/tools/<module>/index.ts` add the import and the line, in alphabetical order.
8. **Lists of the tests.** Edit exactly these, each by the grep of step 3:
   - `test/tools/<module>/debts.ts`: delete the line `<tool_name>: 'legacy'` and fix the count in the sentence above it, and the
     counts in `test/tools/<module>/contract.test.ts`.
   - `test/tools/<module>/coverage.test.ts`: add one call per operation of the tool to `calls`.
   - `test/tools/<module>/canary.ts`: add a case; delete the legacy case of the tool from `test/security/canaryCases.ts`.
   - `src/workspace/logSlotDebt.ts`: delete the line of the tool when it is there.
   - `test/registry.log.test.ts`: delete the tool from `ARGS` and from `ADDED`; the counts of the legacy tools
     (tools, and two log entries per tool) go down by one tool. `test/surface.baseline.test.ts` and `test/catalog.generated.test.ts`: the count of
     today's tools goes down by one, and the name goes into `movedToModules`.
   - Texts of other tools that tell the model to call this tool with an old argument (`src/render/i18n/*.ts`, the tests that pin
     them): change the argument name only.
   - `docs/tools/<module>/*.md`: move the tool from "of today" to the written ones, with its arguments and operations.
   - The skill (`../skills/loadcraft-test/**`) and `../evals`: grep the old argument name next to the tool name. A match is a
     sentence to change; no match: leave them.
9. **Generated lists.** `Q npm run update:surface` (it can print a failed test of the count before you fix step 8: run it again
   after, then `npx prettier --write test/fixtures/surface-baseline.json test/fixtures/surface`), then `Q npm run update:shared`.
   `git diff --stat` must show the pinned entry of the tool moved from `surface-baseline.json` to `surface/<module>.json`.
10. **Format and check.** `npx prettier --write <your files>`; `npm run lint`; `npm run typecheck`; `npm run check:catalog`. Never add
    `eslint-disable`, `@ts-ignore`, `as any`.
11. **Build.** `npm run build`; `npm run check:dist`.
12. **Gate** (exit codes decide; step 8 test lists are the first suspects of a red):

    ```bash
    Q npx vitest run test/tools/<module>; echo "exit $?"
    Q npx vitest run test/security -t <tool_name>; echo "exit $?"
    Q npx vitest run test/genTools/contract.test.ts test/surface.baseline.test.ts test/sharedLists.test.ts test/catalog.generated.test.ts test/registry.log.test.ts test/registry.logSlots.test.ts; echo "exit $?"
    Q npx vitest run test/architecture; echo "exit $?"
    Q npx vitest run test/liveGate.scenarios.test.ts; echo "exit $?"
    git add <your files, by name>
    Q npm run test:skills -- no-target-names playbook-skill; echo "exit $?"
    Q npx vitest run test/e2e test/checkNames.test.ts; echo "exit $?"
    npm run check:dist; echo "exit $?"
    ```

    Run the last two only when a text of a view or of a dictionary changed. A red test of a file you did not touch: STOP `red`.

13. **Commit and report.** One commit, files added by name, never `-A`: `feat(mcp): <task id> <tool_name> - moved onto the module
blocks`. Then the four lines of the delivery (sha; tests with exit codes; what went in; deviations) and three manual tests.

## Mistakes seen

- The test of a tool still passes `execution` after the move: the schema is strict, so it fails with "unrecognized key".
- A count (35 tools, 70 entries) not lowered: a test of the registry fails on a number, not on a behaviour.
- `maskNames` kept in a `moduleTool` spec: it does not compile; a view that prints a name of a third party needs `thirdParty()`.
- A hash or a name from the model sent to the backend without `.trim()` where the legacy tool trimmed it.
