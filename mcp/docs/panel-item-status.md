# Item status in the lists the panel reads

A read made for the panel (`from_panel: true`) of one of the lists below carries, in each row of its data block
(`format: "data"`), the state of the item: `status`, `reasons[]` and `running?`. A call of the model (without
`from_panel`) and the text view are unchanged. The state is computed when the list is read, from what the read
already holds; it is never stored.

## Status

One closed set for every kind; the status of an item is its worst reason.

| `status`     | Reasons (`reasons[]`, an open list: a client ignores a code it does not know) |
| ------------ | ----------------------------------------------------------------------------- |
| `failing`    | `probe_failed`, `self_check_failed`                                           |
| `incomplete` | `needs_input`, `invalid`, `slot_missing`                                      |
| `stale`      | `old_docs`, `superseded`, `flow_stale`, `drifted`                             |
| `unchecked`  | `never_probed`, `self_check_none`, `self_check_old`                           |
| `ready`      | none                                                                          |

The reasons of one item are listed heaviest first. `running: true` is a mark beside the status (an operation works
on the item now), not a status.

The rules are those of `attention[]` of `process_get_status`: one implementation (`src/status/workSummary.ts`),
applied to the rows here (`src/status/itemStatus.ts`).

## Lists

| Read                                     | Row                 | Reasons come from                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `flows_list`                             | flow                | `needs_input_count` (needs_input); `spec_status: outdated` (old_docs); an older backend that does not report `spec_status` says nothing against the flow                                                                                                                                                                       |
| `scenario_list`                          | scenario            | slots and the self-check of the list (slot_missing, self_check_failed, self_check_none, self_check_old: the check ran on an older version of the scenario than the current one, so it says neither pass nor failure of this one); the state file: scenarios found drifted (drifted) and flows found on older docs (flow_stale) |
| `scenario_list_compositions`             | composition         | a member that drifted (drifted); the stored validity (invalid). `status` of the row is the composition's own, so the item status is `item_status`                                                                                                                                                                              |
| `project_get_docs` with `versions: true` | version of the docs | an older version with flows pinned to it is `stale` (`superseded`); `pinned_flows` is the count of flows pinned to the version, `null` when the flows could not be read; `flows_complete` says whether every flow of the project was read                                                                                      |
| `run_list`                               | run                 | `running: true` while the run is pending, building or running                                                                                                                                                                                                                                                                  |

`running` of flows, scenarios and compositions comes from the operations the state file lists as live: an
operation row holds the masked name of its object, so a row is matched by its masked name.

## Other fields of a flow row

A `flows_list` row of a read made for the panel also carries `docs_id` (the id of the docs version the flow is pinned
to, `null` when it has none; the same id a version of `project_get_docs` with `versions: true` has) and `source` (what
the flow was generated from, as the backend names it, masked, `null` when it names none). The call of the model does
not have them. `flows_get` with `from_panel: true` answers the outline as data like the call of the model, and leaves
the state alone.

## Requests

No request is added for flows, scenarios, compositions and runs. The list of versions of the docs reads the
project's flows once more (best effort: a failing read leaves the versions readable, the counts unknown).

## Series of a pair

`run_list` with `include: ["results"]` and `from_panel: true` also carries `series`:

```
series: { target, environment, points: [{ id, run, when, p95_ms, error_pct, verdict, baseline? }],
          trend: 'better' | 'worse' | 'flat' | 'unknown', baseline_id }
```

- The pair is the target and the environment of the newest finished run of the list; `points` are the newest 20
  finished runs of that pair, oldest first.
- `p95_ms` is the stored result's; `error_pct` is the share of failed requests (the stored result's counts, the
  run's own without one) in percent, as computed, not rounded; `verdict` is the SLA verdict.
- `baseline_id` is the run the pair has as its baseline (one read of the newest run's baseline, best effort);
  the point of that run carries `baseline: true`.
- `trend` compares the mean p95 of the newest five points with the baseline run's p95 when it is among the
  points, else with the mean of the runs before those five: more than 5 % over is `worse`, more than 5 % under
  is `better`, else `flat`; `unknown` without a reference.
