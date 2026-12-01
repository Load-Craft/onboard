// The values the gallery keeps in `$.state`. The manifest's `types` field points here, so that
// `claude plugin validate` can check `atom({ plugin, key }, …)` against these declarations.
// The file must be self-contained (no import); mod/test/stories.spec.ts checks the built module.
//
// A deck is plain JSON (no function): it is read back through `reviveDeck` (mod/src/card),
// which runs every text of every card through the sieve again, so its shape is not repeated here.
declare module 'claude-code' {
  interface PluginState {
    'ui-stories': {
      /** What the pane has chosen (`Selection` in mod/stories/gallery.ts). */
      'uistories.selection': {
        readonly story: string;
        readonly dataset: string;
        readonly locale: 'en' | 'pl';
        readonly width: 40 | 77 | 120;
        /** The preview shows the card in front, or the list of every card; absent: the card. */
        readonly view?: 'card' | 'list';
      };
      /** The card drawn above the prompt (`Shown` in mod/stories/gallery.ts), with its own deck, or nothing. */
      'uistories.shown': {
        readonly story: string;
        readonly dataset: string;
        readonly locale: 'en' | 'pl';
        readonly width: 40 | 77 | 120;
        readonly deck: { readonly [key: string]: unknown };
      } | null;
      /** Rows of the conversation whose choice was made: the request id of the row and the label chosen. */
      'uistories.chosen': { readonly [row: string]: string };
      /** The cards of the preview and what was done to them (`Deck` in mod/src/card/deck.ts), or nothing yet. */
      'uistories.deck': { readonly [key: string]: unknown } | null;
    };
  }
}
