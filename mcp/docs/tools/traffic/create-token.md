# traffic: create_token — contract

Tool: `traffic_create_token` (module `traffic`, `moduleTool` on the gate of a tool that issues a secret, `asksForSecret`; class
write+secret, level 3, reason `secret`, `target_traffic` null; text view and `format: "data"`; the description, the annotations, the
marker of a person's approval, the card and log templates are the catalog's, through `meta.generated.ts`). Design of the gate:
`docs/consent-card.md`. Matches the catalog: yes (argument, annotations, `install_allow: false`, `requires_user_interaction: true`).
Never on the pre-allowed install list.

## Consent

A card and the person's yes in the client's dialog, every time; no argument carries it, a session with no person is refused
(`consent_missing`). The kit refuses a card, an answer, a state update or an error that holds the secret (consent-card.md).

## Argument (the catalog's)

- `name`: text, 1 to 100, required: the label of the token in the list (`{label: name}`). A name an active token has (compared trimmed,
  without case) is `traffic_token_name_taken`, in `card`, before any question; a revoked token's name may be used again.

## Operations

Read, for the card and again after the yes: `GET …/production-traffic/tokens` (the name, how many tokens are active). Write, after the
yes, under a lock of the project: `POST …/production-traffic/tokens {label}` (201, `IssuedIngestToken`), then the file. The contract
marks `secret` of that answer (`SECRET_PATHS`): `callBackend` registers it with the secret scope of the call before the answer is
returned, so every later output masks it, and the call is covered by `architecture.secretReads`.

## The file

`loadcraft/secrets/traffic-push-<token id>.env`, content `LOADCRAFT_INGEST_TOKEN=<secret>\n`, written by
`workspace/secretFile.ts` (a new, minimal helper: no existing one writes a secret): mode 0600 and `O_EXCL` (an existing file or a symlink,
dangling or not, is never opened, so nothing is overwritten or followed), the folder made with mode 0700 and a `.gitignore` of `*`, every
folder resolved through its symlinks and kept inside the project, a half-written file removed. The name is the token's id (checked to be
hex and hyphens), not its prefix: the prefix is a piece of the secret and a name is shown everywhere. The path is relative in every output.

## When the write fails

The token was issued and the file cannot be written (a file in the place, a link out of the project, no right to write, a backend that
issued no secret): the token is revoked at once (`DELETE …/tokens/{id}`, best effort) and the error (`traffic_token_file_failed`,
`traffic_token_no_secret`) says whether that worked and, if not, which token to revoke by hand. No error carries the secret.

## The card

Facts (hashed): the name and the number of active tokens. Lines: Name, "Secret written to: loadcraft/secrets/traffic-push-<id>.env (mode
0600, ignored by git)", the active tokens now. A change of the count after the card is a new card. No cost line (the catalog has none).

## format=data (the result)

`token_id`, `name` (masked), `prefix` (the public prefix when it is short; null when it is as long as 14 characters, which is a piece of the
secret: the mask of the call hides any start of the secret, so a cut prefix would show as a mark), `path`, `created_at`. Never the secret,
its length, or a hash of it.

## View

```
Push token "ci-pusher" created. Its secret is in loadcraft/secrets/traffic-push-<id>.env: give that file to the system that pushes traffic; it is shown nowhere else.
To revoke it: traffic_delete with kind "token" and item_id <id>.
```

Polish in `traffic.pl.ts`.

## Log, state and undo

args `Create a traffic push token`, result `token {name} created; secret in {path}`. The entry after the yes carries `consent.via:
client_dialog`; its detail is the masked request and answer. Nothing else is written to the state (the catalog's `state_writes` is empty).
Undo (`update.log.undo_args`): `traffic_delete` with `kind: token` and the token's id.

## UI

Text only.

## Test cases

`test/tools/kit/consentSecret.test.ts`: the gate and its rules. `test/tools/traffic/createToken.test.ts` (written first, adversarial): the
secret is searched for, in every encoding and in pieces of nine characters, in the answer, the data, the card, the state, the journal and
its detail, the log of the server and every other file of the workspace; the file mode, the folder, the `.gitignore`; an existing file, a
symlink, a symlink folder out of the project, a file in place of the folder, a folder that cannot be written, a backend with no secret and
an unsafe id each revoke the token and leak nothing; a revoking that fails too; 500s that quote the secret; the name taken before any
question; no, a closed dialog, no person; arguments outside the catalog; a changed count is a new card; Polish. Sentinel cases in
`test/tools/traffic/canary.ts`.
