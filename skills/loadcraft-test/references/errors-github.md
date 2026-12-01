# Errors of the tools of module github

The codes of the tools of module `github` start with `github_`; the codes every tool shares, and the general rules, are in [errors-and-resume.md](errors-and-resume.md). Error results start with `[code]` on the first line: look the code up below, then read the hint line under it.

| Code | Meaning and action |
| ---- | ------------------ |
| `github_not_linked` | The project has no GitHub repository linked, so `github_plan_push` has nowhere to push to and `github_get_changes` nowhere to read changes from (the text says which). Tell the user it is linked with `github_connect` (a token from an env file; it asks the user) or in the LoadCraft application; `github_get_status` shows the link. Do not retry until it is linked. |
| `github_already_linked`, `github_token_rejected` | `github_connect`: the project is linked to another repository or branch already (tell the user; `github_get_status` shows it, `github_disconnect` first, then connect again), or the token in the env file was not accepted (the text gives the backend's reason and says whether the half link was removed). Nothing is asked of the user in the chat: they put a token with the `repo` scope in the env file; never ask for it in the conversation. |
