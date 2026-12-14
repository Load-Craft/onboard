# Consent card of module tools

A module tool of consent level 2 or 3 is written on the block `src/tools/kit/consent.ts`. Without it
such a tool stays a scaffold: `moduleTool` is fail-closed. Tests: `test/tools/kit/consent.test.ts`,
`test/genTools/contract.test.ts`. Recipe for one tool: `docs/recipe/templates/consent.md`.

## Rules

1. The decision is the person's: the agent asks them the question the call ends with, word for word,
   and only on their explicit yes hands back the confirmation token of that question (`confirm`). The
   token travels through the model (the user's choice, 2026-12: an ordinary question of the agent instead
   of the client's elicitation dialog); the skill forbids the model to answer for the person.
2. One call, one card, one yes. No consent for a group of calls, none "in advance" in a skill.
3. A card is bound to its arguments and to the facts it showed. A change of either is a new card.
4. A card expires (30 minutes, `grant_ttl_minutes` of the catalog) and is used once.
5. A card says: what will happen, on what, the cost when the tool has one, whether it can be undone.
6. A tool with a card is never on the pre-allowed install list (`install_allow`).
7. Secrets never pass through the model: a card and the state file hold no secret value.

## The flow

```
call 1  args ──► card(ctx, args)   reads only: the HTTP client it gets refuses a write
                 no saved card, an expired one, or one for other arguments or facts
                 ──► the card is saved; the answer is its text: "nothing was done yet"
call 2  the same args ──► card(ctx, args) again ──► the saved card matches
                 ──► the answer is the question for the person and a token bound to the card
                     (server memory, 15 minutes, used once); nothing is written
call 3  the same args + confirm: "<token>" (after the person's yes)
                 ──► the card is removed ──► run(ctx, args, facts) ──► the result
                 confirm: "no" ──► [consent_missing]; the card is removed
                 a used, expired or other card's token ──► [confirmation_invalid]; nothing is written
```

- Call 1 writes nothing to LoadCraft (`inert`). Its log entry has the status `queued`.
- The model repeats the call with the same arguments. It sends no token and no flag: the card is
  found by the tool, the project and the hash of the arguments (`format` is left out).
- The question shows the lines of the card. The answer is read under the key of the card token and
  of the question text (`questionKey`): a yes to another card or another wording is no answer.
- The card is removed before `run`: a failed `run` leaves no card. The call that ran logs
  `consent.via: client_dialog`; its undo is the entry's `undo`, as for a level-1 write.
- Every client gets the question (there is no elicitation): without an answer nothing is ever written.
- `card` may answer `{ unchanged: data }` (nothing would be sent): the tool answers at once, no card.

## One mechanism, reused

The block adds no second mechanism. It joins the two files today's tools use, the way
the first deletion cards did for `project_delete` and `flows_delete` (their token store, `src/tools/delete/card.ts`, is gone: both deletions are on this block):

| Need                            | Existing code                                                      |
| ------------------------------- | ------------------------------------------------------------------ |
| save a card, its age, its token | `issueCard`, `discardCard` (`src/consent/confirmCard.ts`)          |
| read the saved card of a scope  | `currentCard` (new, in the same file: it reads without a token)    |
| compare what a card froze       | `sameFrozen`, `canonical`                                          |
| ask the person, read the answer | `confirmOnce`, `QuestionForUser`, the token (`src/consent/ask.ts`) |
| refuse                          | `consent_missing` (its text now speaks of any call)                |

The `confirm` argument is back (the first level-2 cards had one and lost it so that the model could not confirm
itself; the user chose an ordinary question of the agent over the client's dialog, knowing the yes then travels
through the model). What it adds over those cards: the token is issued only with the question, after a card was
shown, is bound to that card (its arguments and facts), lives in server memory for 15 minutes and is used once;
the card token itself never leaves the server. The deletions (`project_delete`, `flows_delete`) work the same way. No group grant (a
yes covers one write); the card keeps two hashes (arguments, facts) and no value, so the state file holds no text
of the card.

## The seam: where the decision comes from

`personSaysYes(ctx, token, question, refusal)` in `consent.ts` is the only function that knows the
channel. Today it calls `confirmOnce`. Another channel changes that function and no tool.

Retired (the owner's decision): the tools `process_set_decision` and `process_answer` and the group consent
(`coverDecision`, `covers`, the grants of the legacy gate) described an earlier design (a card in the process
state, a decision written by a panel, one yes for several calls). They are gone from the catalog and the code.
`pending[]`, `Decision`, `DecisionInput` and `covers` are gone from the schema (`catalog/stan-procesu.ts`, schema 4): an
old state file that still holds them is not read, it is kept aside as `state.json.bak` and the state starts again. Nothing
writes, reads or runs such a card. A decision kept in the state file can be written by anything
that writes the file; a token of the question is kept in server memory only, and a yes covers exactly one call.

## API

```ts
// src/tools/moduleTool.ts, the third overload: for a `ConsentMeta` only
moduleTool(META, { title, input, card, cardView, run, render }): ModuleTool // onCard: true

card(ctx, args): Promise<Card<C> | Unchanged<D>> // reads only; throw to refuse before any question
cardView(facts: C, t): CardView                  // { title, lines, cost?, undo }
run(ctx, args, facts: C): Promise<ToolOutcome<D>> // only after the yes to exactly this card
render(data: D, t, args): string

interface Card<C> {
  facts: C; // shown and hashed: masked by the tool, the same on every call
  escalation?: string; // one of consent.escalate_to_3 of the catalog entry, when this call meets it
  link?: Link; // where the person can do it by hand; default: the list of projects
}
```

The block draws the card (`src/render/consentCard.ts`): the title and the lines of the tool, then
`Cost:` (exactly when the catalog entry names a cost), the undo line worded by `undo.reversible`
(yes, no, nothing), the reason of level 3, and the next step. Call 1 answers the data
`ConsentCardData<C>`: `consent: "needed"`, `tool`, `level`, `card`, `costly`, `reversible`, `why`,
`valid_minutes`, `renewed`; `format: "data"` prints it as it is.

Fail-closed by type and at run time: `run` without `card` does not compile for a tool that asks; a
cast round the types leaves the tool a scaffold (`not_implemented`, not offered).

## Level 2 and level 3

Both take the card, the question and the confirmed call. Level 3 adds:

- the reason, on the card and in the question: `delete`, or the escalation `card` named
  (`secret_ref`, `protected_env`, `scheduled_run`), which makes a level-2 tool ask at level 3;
- `anthropic/requiresUserInteraction` on the tool (from the catalog): the client's own permission
  prompt cannot be pre-allowed either;
- one object per card: a level-3 tool takes one target, never a list;
- for a deletion, `card` refuses before any question when what depends on the object is unknown or
  busy (`delete_unchecked`, `delete_busy`).

## A level-1 tool that asks for some calls

`ConditionalMeta` (`asksConditionally` at run time): level 1, `by_argument` at level 3, a non-empty
`escalate_to_3`, no secret, no traffic to the target. The tool is written with the overload for it
(`moduleTool(meta, { card, cardView, run, render })`, spec `ConditionalToolSpec`):

- `card` answers `{ proceed: true }` when the call does not meet the escalation: the tool then runs at once
  as any level-1 tool (no card, no question, no consent in the log), and `run` gets `null` facts and checks
  again what it must. Otherwise `card` answers the facts with the `escalation`, which is always level 3; a card
  without it is a mistake of the tool (a level-1 tool never asks at level 2).
- `proceed` may be answered only from facts `card` read from the backend (the stored object has a schedule, the
  call touches this field), never from an argument the model may leave out or set: the model has no argument
  that skips the card. A tool that always asks gets a `TypeError` at run time when its card answers `proceed`.
- `card` may also answer `volatile` values (the next start of a schedule): the view shows them, the hash that
  binds the card leaves them out, so a value that moves by itself between the card and the yes does not make a
  new card. Every other fact is in the hash as before. `cardView(facts, t, volatile)`.
- the reasons of a card now include `schedule` and `external` (one sentence each, EN and PL, in the question
  and on the card); `scheduled_run`, `secret_ref` and `protected_env` stay escalations.

## A level-2 tool that a level 1 lowers for some calls

`LoweredMeta` (`asksUnlessLowered` at run time): level 2, `by_argument` at level 1, no escalation, no
secret, no traffic to the target, no reason of level 3, never pre-allowed at install. The tool is written
with the overload for it (`moduleTool(meta, { lowered, card, cardView, run, render })`, spec
`LoweredToolSpec`), and it is the opposite of the conditional tool above: it asks, except for the calls
the catalog lowers.

- `lowered(args)` is a pure predicate over the validated arguments, the same words as the catalog's
  `by_argument.when`. It is called first: a lowered call goes straight to `run` with `null` facts (no card,
  no question, no consent in the log, and `card` is not called), and `run` checks again what it must.
- The backend never lowers a call: `lowered` sees the arguments and nothing else, and `card` may not
  answer `proceed` (a `TypeError` at run time, like a tool that always asks). A call that is not lowered is
  a card, a yes and a run at level 2 as any other tool of level 2.
- A lowered call must write nothing to LoadCraft's backend that a person could want undone, and `run`
  says so with `inert: true`; the tool's contract names what the lowered call sends.
- A tool whose entry is lowered but has no `lowered` stays a scaffold (not offered), and a tool given `lowered` for an entry
  that is not lowered by argument fails at run time (`TypeError`): the predicate and the entry say the same thing, or nothing runs.

## A tool that sends the load of a run to the target

`RunMeta` (`asksForRun` at run time): level 3, `level3_reason` `traffic`, `target_traffic` `run`, nothing by
argument, no escalation, no secret, `requires_user_interaction` true, never pre-allowed at install. It is
written with the ordinary overload of a tool on a card (`moduleTool(meta, { card, cardView, run, render })`,
spec `ConsentToolSpec`); the card says why it is asked on its own: it sends real load to the target, every time.

- The decision is the person's alone, in the question the call ends with, as for any card. The only
  argument about it is `confirm`, the token of the person's yes; none lowers or changes the call. The client's own permission prompt (the marker of the
  entry) stays on top: two confirmations. Without the person's yes to the question nothing
  runs; `confirm: "no"` is `consent_missing`.
- Whatever is unsafe is refused in `card`, before any question and before any request that loads the target:
  the tool reads what the start depends on and throws. `run` reads and checks it all again after the yes, under
  the lock of the environment, and starts only when the facts of the card still hold (a mismatch is refused,
  fail closed). A tool whose start request carries no body cannot lower the load, so it refuses a load above
  the limits of its environment instead of clamping it.
- `card` gets a client that refuses every write. A request that only reads although it is a POST (a
  pre-flight that weighs data against a load) is named in `readsByPost` of the spec, by its exact path
  template; any other write is still refused.
- An entry of this kind may also lower some calls to level 1 by argument (`by_argument.level` 1: a clear or a
  pause of a schedule). It is written with `lowered`, the same pairing and fail-closed rules as for a level-2
  tool (`lowersByArgument`: an entry that lowers needs the predicate, a predicate needs an entry that lowers;
  without it the tool stays a scaffold). A lowered call runs at once, with no card, no question and no check
  of limits, so it must only be a call that cannot start a run.
- The run is followed by the block of a long operation (`startOperation` with the kind `test_run`), so it is
  recorded and followed as `run_start` does it. `run_start` itself is not on the kit yet.

## A tool that issues a secret

`asksForSecret` (`SecretMeta`): level 3 for the reason `secret`, `by_argument: null`, no escalation, `target_traffic:
null`, the marker of a person's approval, `secret` set and `secret` in the class, never pre-allowed at install. It is the
only gate that serves a secret entry; every other gate refuses one. The card is the only door and the person answers in
the question the call ends with every time (without the person's yes nothing runs). The card says why it is asked on its own
(`consent.card.why.secret`: this issues a secret, written to one local file and shown nowhere else). The kit enforces three
rules for it, each tested in `test/tools/kit/consentSecret.test.ts`:

- the card never holds a secret: a fact that holds a value the secret scope of the call knows is refused before any question
  (the hash binds the arguments and the facts, never a secret);
- the answer of the run (data, links, state update) must hold none of the secrets the call knows, and an error of the run
  must not quote one: a tool that lets one through is refused with a text that has nothing of it;
- the secret of a response is registered in the secret scope before anything renders: the tool reads it only through
  `callBackend`, whose operation the contract marks (`SECRET_PATHS`, covered by `architecture.secretReads`).

Where the secret goes is the tool's: `workspace/secretFile.ts` writes it to `loadcraft/secrets/<name>` (mode 0600, `wx`, never
overwritten, the folder `.gitignore`d, every folder resolved inside the project). A run that fails after the backend issued the
secret revokes what it issued (best effort) and says whether that worked.

## A tool that probes the target with a credential

`asksForProbe` (`ProbeMeta`): level 2 with the one escalation `protected_env` in `consent.escalate_to_3`, `by_argument: null`,
no reason of level 3, `target_traffic: 'probe'`, the marker of a person's approval, `secret` set and `secret` in the class, never
pre-allowed at install. It is the second gate of a secret entry, for a tool that does not issue or take a secret but makes the
backend sign in with one (`data_check_dataset`: row 1 of a dataset). The level is the call's, as in a tool that asks by argument:
`card` reads the environment and answers `escalation: 'protected_env'` when it is protected, which makes the card level 3 with the
text "the environment is protected"; otherwise it is a level-2 card. The rules of `asksForSecret` hold (the card, the answer, the
state update and the error of the run hold no secret of the call, and the cells of the secret columns the tool reads are registered
with the secret scope before the card is made). The gate does not know what a protected environment is: the tool must (1) say it
in the facts of the card and in the escalation, (2) read the environment again in `run` and refuse when its protection differs
from the card's, (3) send the confirmation the backend asks for (`confirm_protected`) only from facts that say protected, never
from an argument, and (4) answer a backend that asks for it anyway as a changed environment, with no retry. Tested in
`test/tools/kit/consentProbe.test.ts` (the gate, the level both ways, the secret rules) and in the tool's own test.

## Out of scope

`ConsentMeta` (`asksOnACard` at run time) is what is in scope: level 2 or 3, `by_argument: null`,
`secret: false`, `target_traffic: null`, `level3_reason` null, `delete`, `schedule` or `external`; and the
conditional, the lowered and the run tools above.

| Tools                                                       | Why not                                                                                               |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| other secret tools (`+secret`)                              | a secret that enters from the model needs a channel of its own; only an issued one has the gate above |
| traffic to the target (`target_traffic`, reason `traffic`)  | need the checks of a run (protected environment, clamped load)                                        |
| level by argument other than 1 -> 3 (`consent.by_argument`) | the block, not the tool, must decide which arguments ask                                              |
| reason `stop`                                               | not piloted                                                                                           |
| long operations (`kind: process`)                           | no module block for an operation with a handle yet (the card itself does not exclude them)            |
