# Recipe: move a legacy tool that asks onto the module structure, without the consent card

For a tool still written with `defineTool` in `src/tools/<camelName>.ts` (listed in `LEGACY_TOOLS` of `src/tools/index.ts`)
whose catalog entry asks: level 2 or 3, a level by argument, an escalation, traffic, a secret. The card of the module blocks is
being redesigned, so these tools move FIRST, with their consent exactly as it is today: their own `confirm_*` arguments, the
server's own question (`ask.ts`), the dialog of the mod. Worked on `scenario_suggest_split`
(`src/tools/scenario/suggestSplit.ts`, test `test/tools/scenario/suggestSplit.test.ts`).

A tool that asks nothing (level 1, no level by argument, no escalation) does NOT use this page: use `legacy-to-module.md`.

Rules of the page. Run every command from `mcp/`. Heavy tests go through the test queue prefix of your brief (`Q` below, written
inline, never a shell variable). After each command run `echo "exit $?"`: it must print `exit 0` unless a step says otherwise.
Write English in code. The move changes NOTHING a client or a person can see: the same arguments, title, description,
annotations, `_meta`, texts, requests and answers. When a step would change one of them: STOP.

## What the mode is

`transitionalModuleTool(<META>, { title, description, input, annotations, meta?, run, render })` of
`src/tools/kit/transitionalConsent.ts`. It is `defineTool` without `name`: the catalog entry `<META>` gives the name, the module
and the log templates; everything else is the tool's own, copied from the legacy file. It adds no `format` argument. It is
refused when the tool name is not in `TRANSITIONAL_CONSENT` (the allow-list in the same file, one reason per tool) or when the
tool asks nothing. The allow-list is complete: you never add a line. A line leaves it only when a tool is written on the card.

## STOP

Send exactly four lines to the coordinator and wait:

```
STOP <reason> <tool_name>
found: <one sentence, with the line you saw>
need: <what the coordinator must give or decide>
state: branch <name>; <"nothing committed" | "commit <sha>">; files changed: <list | "none">
```

Reasons: `list` (the tool name is not in `TRANSITIONAL_CONSENT`, or the catalog entry `<META>` does not exist in
`src/tools/<module>/meta.generated.ts`), `module` (the catalog puts the tool in another module than the one you were told),
`surface` (after step 6 the entry of the tool in the surface fixture differs from the old one), `behaviour` (a snapshot or a test of
the tool needs a change to pass; never run vitest with `-u`), `outside` (you would change a file this page does not list),
`red` (a test outside the tool's own files is red, or one is red after three different attempts).

## Steps

1. **Check the door.** Open `src/tools/kit/transitionalConsent.ts`: the name of the tool is a key of `TRANSITIONAL_CONSENT`. Open
   `src/tools/<module>/meta.generated.ts`: `export const <TOOL_NAME_UPPER>` exists (the catalog says which module: the legacy
   tool's catalog entry is `CATALOG.<tool_name>.module` in `src/catalog.generated.ts`). Not so: STOP `list` or `module`.
   Do not edit the catalog, the generated files, `kit/consent.ts`, `moduleTool.ts` or `docs/consent-card.md`.
2. **Find every place that names the tool.** Run `grep -rIn "<tool_name>\|<camelName>" .. --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude=katalog.json`.
   Keep the list. The places that matter are named in steps 4 and 5; the others (skill, evals, mod, docs, golden files) are texts
   and are NOT touched, because nothing the model or the person sees changes.
3. **Move the tool file.** `git mv src/tools/<camelName>.ts src/tools/<module>/<object>.ts` (`<object>` is the tool name without the module
   prefix, in camelCase: `scenario_suggest_split` becomes `suggestSplit.ts`). Then edit only:
   - the depth of the imports: `'../x.js'` becomes `'../../x.js'`; an import of `'./<module>/y.js'` becomes `'./y.js'`;
   - delete `import { defineTool } from '../registry.js';`; add `import { transitionalModuleTool } from '../kit/transitionalConsent.js';`
     and `import { <TOOL_NAME_UPPER> } from './meta.generated.js';` (imports stay in the order of the file; prettier fixes the rest);
   - replace `defineTool({` followed by the line `name: '<tool_name>',` with `transitionalModuleTool(<TOOL_NAME_UPPER>, {`
     and delete the `name` line. A `defineTool<typeof input, Data>({` keeps its type arguments only if the file needs them:
     `transitionalModuleTool(<TOOL_NAME_UPPER>, {` infers them; drop them when the compiler does not ask.
     The `input`, `title`, `description`, `annotations`, `meta`, `maskNames`, `run`, `render` and every helper stay as they are,
     including the consent code (confirm tokens, `ask.ts` calls, `confirm_*` arguments). The name of the exported constant stays.
4. **Register.** In `src/tools/index.ts` delete the `import` and the line of the tool in `LEGACY_TOOLS`. In
   `src/tools/<module>/index.ts` add the import and the line, in alphabetical order. In `test/architecture.clients.allowed.ts` change
   the path `'tools/<camelName>.ts'` to `'tools/<module>/<object>.ts'` (same line, no new one).
5. **Move the tests.**
   - `git mv test/tools.<something>.test.ts test/tools/<module>/<object>.test.ts`, with its snapshot files
     (`test/__snapshots__/<name>.*.txt` used by `toMatchFileSnapshot` to `test/tools/<module>/__snapshots__/`; check with
     `grep -rn "<snapshot name>" test` that no other test reads them). Fix only the depth of the imports and of the `./golden/...`
     paths (`'./x'` becomes `'../../x'`). Other tests that import the old file (`grep -rn "<camelName>" test`): change the path only.
   - Add the case of the pilot to the moved file (copy it from `test/tools/scenario/suggestSplit.test.ts`, the test
     "is written in the transitional consent mode"): `transitional` true, the module, the catalog name, today's annotations and
     `meta`, and the log entry of the call (`tool`, `module`, `level`, `effect`, `status`; `args` and `result` start as the
     catalog's templates do). Take the values from the catalog entry of the tool, and for `annotations` and `meta` from the
     old file. When the call of the tool in the rig needs consent arguments, use the ones the old tests use.
   - The sentinel case of the tool in `test/security/canaryCases.ts` (the object with `tool: '<tool_name>'`) moves unchanged to
     `CANARY_CASES` of `test/tools/<module>/canary.ts` (first position). When the tool has several cases, move them all.
   - Counts of the legacy registry go down by one tool: `test/surface.baseline.test.ts` (`the N of today`, `toHaveLength(N)`),
     `test/catalog.generated.test.ts` (`has exactly the N tools`, `toHaveLength(N)`, and the name added to `movedToModules`),
     `test/registry.log.test.ts` (the N tools in two titles and two `toHaveLength`/`toBe`, entries = two per tool, the line of the tool
     in `ARGS` deleted, and the moved tool added to the default `tools` of `bench`). Do NOT change
     `test/tools/kit/transitionalConsent.test.ts`: the allow-list keeps its count when a tool moves.
   - `src/workspace/logSlotDebt.ts`: leave the line of the tool as it is (the behaviour of the log is unchanged).
6. **Generated lists.** `Q npm run update:surface`, then `Q npm run update:shared`. The surface of the tool must be UNCHANGED: in
   `git diff` the pinned entry is deleted from `test/fixtures/surface-baseline.json` and added, character for character, to
   `test/fixtures/surface/<module>.json`. Check it: the two blocks are the same lines. Any other difference (a word, a field, a
   key order): STOP `surface`. `update:shared` must change nothing (the install lists do not move): when it does, STOP `surface`.
7. **Format and check.** `npx prettier --write <your files>`; `npm run lint`; `npm run typecheck`; `npm run check:catalog`.
   Never add `eslint-disable`, `@ts-ignore`, `as any`.
8. **Build.** `npm run build`; `npm run check:dist`.
9. **Gate** (exit codes decide; the lists of step 5 are the first suspects of a red; never `-u`):

   ```bash
   Q npx vitest run test/tools/<module> test/tools/kit; echo "exit $?"
   Q npx vitest run test/security; echo "exit $?"
   Q npx vitest run test/genTools/contract.test.ts test/surface.baseline.test.ts test/sharedLists.test.ts test/catalog.generated.test.ts test/registry.log.test.ts test/registry.logSlots.test.ts; echo "exit $?"
   Q npx vitest run test/architecture; echo "exit $?"
   Q npx vitest run test/liveGate.scenarios.test.ts <every other test file that step 2 found under test/>; echo "exit $?"
   git add <your files, by name>
   Q npm run test:skills -- no-target-names; echo "exit $?"
   ```

   A red test of a file you did not touch: STOP `red`. A snapshot that wants an update: STOP `behaviour`.

10. **Commit and report.** One commit, files added by name, never `-A`: `feat(mcp): <task id> <tool_name> - moved onto the module
structure in the transitional consent mode; surface and behaviour unchanged`. Then the four lines of the delivery (sha; tests with exit
    codes; what went in; deviations) and, in line 4, every place of the catalog the tool still differs from (arguments, description,
    annotations: they are today's until the card). Three manual tests are the ones of the tool as it was: a call, a refusal, a call with
    the consent path of the tool.

## Mistakes seen

- `defineTool` still imported: the tool compiles but is not a module tool; `grep -n defineTool src/tools/<module>/<object>.ts` prints nothing.
- The `name:` line left in the spec: `transitionalModuleTool` takes the name from the catalog; the compiler refuses the key.
- A `format` argument added to the input "to match the catalog": the surface changes. The mode adds none.
- The description or the annotations taken from the catalog: the surface changes. Keep the legacy text.
- A line added to `TRANSITIONAL_CONSENT`, or its count test changed: the list only shrinks.
- A snapshot regenerated with `-u`: the behaviour was meant to stay the same, so a changed snapshot is a STOP.
