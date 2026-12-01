# github_connect (module github)

Connect the project to a GitHub repository with a personal access token read from an env file. Level 3, reason `secret`; the secret goes IN: it is read by the plugin from a file, never given by the model (`takesSecretIn` in `src/tools/kit/consent.ts`: a level 3 for the reason `secret` on a tool that does not issue one, with the marker of a person's approval; any other combination stays out of the card). Never on the install allow list.

## Arguments (the catalog's, strict)

`repo` (owner/name or an https address on github.com without login, query or fragment; normalised to `owner/name`), `branch` (default `main`), `env_file` (relative path inside the project, no symlink out of it), `token_key` (default `GITHUB_TOKEN`). A `token`, `confirm` or any other argument is refused as unknown.

## Flow

1. The file is read first (size, sha256 of the WHOLE file; the value of `token_key` goes into the secret scope at once; a missing file, key or empty value is `env_key_missing` naming the file and the key, never a value).
2. The link is read (`github_get_status`'s read): the same repository and branch -> `unchanged` ("The project is linked to … already, nothing was sent"), no card; another repository or branch -> `github_already_linked` (disconnect first).
3. The card: repository, branch, `Token from: <file> (key <key>)`, size and sha256 of the file, a line that the token replaces the one LoadCraft has for the project, a line that it is sent once and shown nowhere. A changed file is a new card.
4. The yes: `POST /github/connect {repo_url: https://github.com/<owner>/<name>, branch, hostname: github.com, auth_method: pat}` (the backend stores the repository and the branch, calls no GitHub and never touches an existing token; `status` is `awaiting_token` or `connected`), then `POST /github/connect/token {token}` (always: it replaces the stored token).
5. A token the backend refuses (400, 422) -> `github_token_rejected` with the backend's reason (masked, as a text of LoadCraft). When the first step made a NEW link (`awaiting_token`) it is disconnected again, best effort, and the error says whether that worked; a link that kept a working token is left as it was. Any other failure of the second step undoes the half link in the same way and goes on as its own error.

## Result

`format: "data"`: `already`, `repo`, `branch`, `github_login`, `scopes`, `integration_id`, `env_file`, `token_key`. Never the token, its length, its prefix or a hash of it. Undo: `github_disconnect`. State: `steps.github.connected`.

## Known limit

A token the model writes into `repo` or `branch` while the env file cannot be read is not known to the scope: the entry of the journal then quotes the argument as the template fills it (the detail masks the shape). With a readable file the token is registered before the arguments are checked.
