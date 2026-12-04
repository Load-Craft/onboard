# Errors of the tools of module traffic

The codes of the tools of module `traffic` start with `traffic_`; the codes every tool shares, and the general rules, are in [errors-and-resume.md](errors-and-resume.md). Error results start with `[code]` on the first line: look the code up below, then read the hint line under it.

| Code | Meaning and action |
| ---- | ------------------ |
| `traffic_invalid_file` | `traffic_import_snapshot`: the `.json` file is not a JSON object (the message says near which byte the parser stopped, never what the file holds). Nothing was sent. Ask the user to fix the file; `traffic_list_snapshots` with `include: ["format_sample"]` shows the packet format. |
| `traffic_token_name_taken` | `traffic_create_token`: an active push token already has that name. Nothing was created. Choose another name, or revoke the old token (`traffic_delete`, `kind: token`). |
| `traffic_token_file_failed` | `traffic_create_token`: the token was issued but its secret could not be written to `loadcraft/secrets/` (a file there, a link out of the project, no right to write). The token was revoked (the message says if not, and which one to revoke). Fix the folder and ask again with a new card. |
| `traffic_token_no_secret` | `traffic_create_token`: LoadCraft issued the token without a secret; it was revoked. Nothing was written. Try again. |
| `traffic_token_changed` | `traffic_create_token`: the push tokens changed after the card. Nothing was created. Call again for a card of the current state. |
