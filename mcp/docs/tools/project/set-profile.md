# project_set_profile — contract

Tool: `project_set_profile` (module `project`, `moduleTool` on the kit's consent card; level 2, class write,
`readOnlyHint: false`, `destructiveHint: false`, not marked `anthropic/requiresUserInteraction`, never on the install allow list,
reversible by the same tool; text view and `format: "data"`; the description, the annotations, the card and log templates are the
catalog's, through `meta.generated.ts`). Design of the card: `docs/consent-card.md`. Matches the catalog: yes.

Moved from the legacy `defineTool` (`src/tools/projectSetProfile.ts`: removed). The sense of consent is the same: a card with each
field's current and new value, then the window of the client; only the yes writes; a profile or fields that changed since the card
make a new card. The legacy tool already had no `confirm`: the strict schema refuses it, and so it refuses `project`.

## Arguments (the catalog's, strict)

- `fields`: object, required. The profile fields to set; each key is a field of the contract (`app_architecture`, `api_protocol`,
  `auth_method`, `auth_token_endpoint`, `graphql_endpoint`, the `has_*` flags, `uses_csrf`, `self_check_enabled`, `idp_domains`,
  `known_third_party_domains`, `additional_notes`), each value of the type and the values the contract allows. A key outside the list,
  a value outside the contract and an empty object are refused before anything is sent. A field not named keeps its value.
- The project is not an argument: it is the bound one.

## Operations

Card (call 1 and the repeat; reads only): `GET /projects/{id}` for the stored profile (the current values; a field the backend does
not store shows the default of the contract).

After the person's yes: the profile is read again and compared with the card; then `PUT /projects/{id}` with the whole stored profile
and the fields changed (the backend replaces the profile with it). A call whose values are the ones stored makes no card and sends
nothing ("nothing to change"); the warning of the analysis still shrinks by the fields it named.

## The card

Facts (hashed): the project, each field with its current and its new value, the fields already set, the fields the analysis was
unsure of that this call does not set, a digest of the stored profile. Texts in the values (a note, a path, a domain) are shown masked:
the credentials in them are replaced and registered as secrets of the call; the same masked values are in the card on every call, so
the frozen card still matches the repeat. The write sends the values as given.

## format=data (the result)

Unchanged from the legacy tool: `project` (`id`, `name`), `n`, `fields` (the names written), `changes` (`field`, `current`, `value`,
the texts masked), `unchanged`, `stillUncertain`. A card: `consent`, `level`, `card` (the same facts).

## State

`problems`: the warning `profile_fields_uncertain` shrinks by the fields set or confirmed, and closes with the last one. The log entry
keeps the previous values as the undo: `project_set_profile` with `{fields: <previous values>}` (a new card; level 2).

## Log and undo

args `Set {n} profile fields of the project`, result `{n} fields set: {fields}`, `consent.via: client_dialog`; undo reversible, by
the same tool.

## Tests (test/tools/project/setProfile.test.ts, test/tools.projectProfile.test.ts)

Ordinary: the card (current and new values, nothing written), the yes writes once and keeps every other field, the undo through a new
card. Edge: a profile changed after the card, a card for other fields, a card older than 30 minutes and one that lived through other
calls, the same call after the write, a field already set, `unknown` as an architecture, the warning of the analysis. Adversary: the
catalog entry, `confirm` and `project` refused, a field outside the contract and an empty `fields` refused with no request, a value
outside the contract, a declined / unticked / cancelled dialog and a client that cannot ask write nothing, a credential in
`additional_notes` masked on the card.
