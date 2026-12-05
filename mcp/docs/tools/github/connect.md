# github_connect (module github)

Says where the project is connected to GitHub. Since the backend's access rule of 3ef608766 no API token may connect a project to GitHub: `POST /api/v1/projects/{project_id}/github/connect` and `…/connect/token` answer every API token with the session-only 403 (`needs_browser_session`), by design, and only a person signed in to the LoadCraft web app connects a repository (GitHub Sync of the project). Both operations are in `excluded` of the catalog. Level 1, class `read`, no card; never on the install allow list.

## Arguments

None. The arguments of the earlier flow (`repo`, `branch`, `env_file`, `token_key`) and any other are refused as unknown by the strict schema, so no token file is ever read for a request that cannot succeed.

## Answer

Every call is the error `needs_browser_session` at once: the message every session-only refusal has, and the hint of this tool (`error.needs_browser_session.hint.github_connect`) with the GitHub Sync page of the project (`links.githubSync`, `/projects/{id}/gatling/github`), or the list of projects when the workspace knows no project. Nobody is asked, no file is read, no request is sent, nothing is written to the state.
