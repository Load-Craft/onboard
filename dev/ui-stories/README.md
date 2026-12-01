# UI gallery

A development tool, not part of the LoadCraft plugin: it draws the elements of the plugin's interface
from static data sets, so a change of a view can be looked at in a real session.

```sh
claude --plugin-dir dev/ui-stories
```

Then type `/loadcraft-stories`. The pane opens with its controls in the first six rows, the preview under
them, so a short body never cuts a control. Each control steps through its list: `e` the element, `p` and
`n` the previous and next data set, `w` the width (40, 77, 120 columns), `l` the language (pl, en), `v`
the view (the card in front, or the list of every card), `s` draws the card above the prompt and `h` takes
it away. The buttons of a card run their actions in the gallery: an action that would reach Claude, a tab
or a command says in a toast what it would do and sends nothing; a copy puts the value on the clipboard;
a registered demo function runs for real (a slow one, a failing one, one that updates its card). Each
press leaves a line in the journal under the preview. Esc closes the pane; arrows scroll a preview taller
than the body.

The command only asks for the keyboard (`focus`): Claude Code grants it while the prompt holds the keys
over an empty composer. When the pane is open without it, the sixth row says so: take it with ctrl+x tab
(or a click), then the letters work.

The gallery has no server, no settings and no network: it calls no tool and reads no file. It is
built from `mod/stories` by `npm run build:stories` in `mcp/` (`npm run check:stories` fails when the
committed `register.js` is out of date), and its tests run with `npm run test:stories`.
The data sets are in `mod/stories/component/fixtures.ts`; a new element is a new entry in `mod/stories/catalog.ts`.

The one element, "Card · component", is one reusable card described by data (`mod/src/card/types.ts`):
a role (icon and colour), an optional title with a rule under it, meta that stands in fixed places (the time
or a count right in the title row, the target and environment left and the handle right in the row under it),
body blocks (a status badge, chips, a grid of numbers, a table, names in columns, a bar, a chart, a list to
choose from, a line, collapsible details), buttons that carry their action as data (`ask` a
fixed question that says it is not a consent, `pane`, `command`, `copy`, `expand`, `dismiss`, `snooze`,
`custom` a function registered by name), a key (the same key updates the card), a priority, an expiry and
a pinned flag. A card holds no function, so it is kept in `$.state` (`uistories.deck`) and survives a reload
of the mod; every text of it goes through one sieve (`SafeText`), also when it is read back. The same
tree draws in the band above the prompt (with its own deck), in the pane (the card or the list of cards),
and in a row of the conversation; a card is one line and "więcej" under 50 columns and in VS Code. The
rows are laid out with `Box` rows that share their width and columns of a fixed width (nothing is aligned
with spaces), by one width tier (`tierOf`: under 50, 50 to 59, 60 to 99, from 100): the grid has 2, 3 or 4
pairs to a row, the buttons of the footer take one row from 60 columns (the rest go behind "More…"), and
`mod/src/card/layout.ts` draws the tree as text, which is what the layout tests read. The data sets
`k1-…` to `k10-…` draw the ten cards of the design from fixtures: the mod does not make them yet. The
buttons are real buttons of the band, reached with Tab or the arrows once the band holds the keyboard
(ctrl+x tab) and pressed with Enter. The component lives in `mod/src/card/` and is the one the mod draws its cards with; the data sets
live in `mod/stories/component/`.

`c` ("Pokaż w czacie") appends the chosen card to the conversation as a system notice (the model never
reads it) and draws that row as the card; each press adds one more row, and the rows scroll up with the
conversation. A row is a record: its details are open and it has no buttons that change a deck (close,
hide, details); a press of the others runs the action and says the result in a toast. The row's text starts with `loadcraft-stories:chat:`, which is how the gallery
tells its own rows from other notices.
