# run_plan (module run)

Plan a run: the nine load profiles for a number of users, with what the limits of the environment do to each (clamped, or not possible) and optionally whether the data is enough. Level 1, a read, on the module blocks (`src/tools/run/plan.ts`, moved from the legacy `defineTool`). `run_start` takes the `profile` of an entry as it is.

## Arguments (the catalog's, strict)

- `composition_id` (string 1-200, optional): the id or the name of a composition or a scenario (the resolver's `runScenarioTarget` takes an id first, then a name; the same name in both kinds is ambiguous, an unknown one is the resolver's not-found naming what exists). Left out: `choices.run.target` of the state (`{kind, id}`).
- `environment_id` (uuid, optional): left out, `choices.run.env_id`, then `ids.env_id`.
- `target_users` (1-1000000, required), `include_data` (default false).
  Neither default found: `missing_argument` naming the argument. The old names `scenario` and `environment` (and `project`) are refused by the strict schema; a name is not accepted for the environment.

## Reads and state

The project (the bound one), the target (compositions and scenarios), the environment and its limits, and with `include_data` one data check per profile that can run (a composition by its feeders, a scenario on the environment). It writes nothing. The plan of a production load from a traffic snapshot is not part of this tool yet.

## View

Text and `format: "data"` as before: nothing in them echoes an argument name, so the golden views and snapshots did not change.
