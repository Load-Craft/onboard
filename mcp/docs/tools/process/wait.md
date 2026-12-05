# process_wait (module process)

Wait on a running operation by handle; returns the starting tool's result, or the handle again when the call times out. Level 1, a read, on the module blocks (`src/tools/process/wait.ts`, moved from the legacy `defineTool`; behaviour identical).

## Arguments (the catalog's, strict)

`operation` (string 1-200, required: the handle exactly as a tool returned it, `<kind>:<id>`, or the plan handle `flows_describe_journeys` returned, `r-xxxxxxxx`), `max_wait_s` (integer 0-3600, default 100; a larger value counts as 100). Any other argument is refused as unknown.

## Behaviour

The kind of the handle decides what is awaited and how the finished result looks (`ops/operation.ts`, every kind of `tools/operationKinds.ts`: test_run, functional_run, record_run and its re-drive, scenario_generation, self_check, refine ...): the text is the one the tool that started the operation draws. One call waits at most 100 s; a client abort ends the wait and never the operation. A handle that is no handle, or has no entry in this workspace, is a named refusal. It reads and writes the state as the operation layer does (operations, steps, problems, pending); it has no operation of its own.

## Tests

`test/tools/process/wait.test.ts` (the arguments and the refusals) and, through this tool, the wait of every kind in the tests of the tools that start them and in `test/tools.waitCancel.test.ts`.
