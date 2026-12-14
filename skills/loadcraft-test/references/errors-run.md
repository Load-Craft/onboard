# Errors of the tools of module run

The codes of the tools of module `run` start with `run_`; the codes every tool shares, and the general rules, are in [errors-and-resume.md](errors-and-resume.md). Error results start with `[code]` on the first line: look the code up below, then read the hint line under it.

| Code | Meaning and action |
| ---- | ------------------ |
| `run_save_schedule_started` | A schedule was switched on for the saved run while the call was made, so nothing was changed. Call `run_save` again: a change of the load, the environment or the address of a scheduled run gets a card, and the user confirms (panel `confirm-call`). |
| `run_saved_over_limits` | `run_start_saved`: the saved run's load is above the limits of its environment, or the environment is protected and sets no limits. A saved run starts with the load it stores and the plugin cannot lower it, so nothing was started. Start the run with `run_start` and a profile within the limits, or ask the user to lower the stored load (`run_save`). |
| `run_saved_unreadable` | `run_start_saved`: the saved run has no target, no environment (it would use the project default) or no load the plugin can weigh against the limits. Nothing was started. Use `run_start`, or complete the saved run with `run_save`. |
| `run_start_changed` | `run_start`: the environment, its limits, the data or the runs under way changed between the card and the yes. Nothing was started. Call again for a card of the current state. |
| `run_saved_changed` | `run_start_saved`: the saved run, its environment, its data or the runs under way changed after the card. Nothing was started. Call again for a card of the current state. |
| `run_schedule_too_often` | `run_set_schedule`: the cron ticks more often than every 5 minutes (each tick is a full load run). Nothing was changed. Use a less frequent cron. |
| `run_schedule_over_limits` | `run_set_schedule`: the stored load of the saved run is above the limits of its environment, or the environment is protected and sets no limits, so no schedule that starts runs was set. Lower the stored load with `run_save`, or run it by hand with `run_start`. A clear or a pause still works. |
| `run_schedule_unreadable` | `run_set_schedule`: the saved run has no target, environment or load the plugin can weigh against limits. Nothing was changed. Complete it with `run_save`. A clear or a pause still works. |
| `run_schedule_changed` | `run_set_schedule`: the saved run or its environment changed after the card. Nothing was changed. Call again for a card of the current state. |
