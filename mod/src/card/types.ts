/**
 * The card component of the mod: one reusable card, described by data. The band above the prompt
 * draws the cards of the mod with it (card/specs.ts makes them); the gallery draws its data sets with
 * the same code.
 *
 * - A card is plain data (`CardSpec`): no function, so it can be kept in `$.state` and survives a
 *   reload of the mod. Every text of it is a `SafeText`: a raw string is refused by type, and the
 *   one way to make one is the sieve of `safe.ts`.
 * - A button is data too: an id, a label, a tone and an `ActionSpec` that says what a press does
 *   (ask Claude a fixed question, open a tab, run a command, copy a value, open the details, close
 *   the card, hide it for a while, or call a function the mod registered under a name).
 * - The same tree draws in the band above the prompt, in a list in the pane, in the gallery and in a
 *   row of the conversation; `RenderContext` says where, and how wide.
 */

import type { ThemeColor, TreeText } from '../view/tree.js';

declare const safeBrand: unique symbol;

/**
 * A text that went through the sieve: one line, no control character, cut to a length, a registered
 * secret masked. A plain `string` is not assignable to it; `safe()` and `sieve()` make one.
 */
export type SafeText = string & { readonly [safeBrand]: true };

/** What a button of a card is for: the accent of the surface, the colour of an error, or nothing. */
export type ButtonTone = 'primary' | 'danger' | 'neutral';

export type CardRole = 'success' | 'failure' | 'warning' | 'info' | 'neutral';

/** The tabs of the panel a card can open. */
export type PaneTab = 'run' | 'project' | 'results' | 'path';

/** A parameter of a registered function: plain data, so that the card stays JSON. */
export type Param = string | number | boolean;
export type Params = Readonly<Record<string, Param>>;

/**
 * What a press does. Data only; the mod (or the gallery) decides how each kind is carried out.
 * `ask` is a FIXED text for Claude and never a consent; `custom` names a function the mod
 * registers, and the card holds that name and plain parameters, never the function.
 */
export type ActionSpec =
  | { readonly kind: 'ask'; readonly text: SafeText; readonly keepOpen?: true }
  | { readonly kind: 'pane'; readonly tab: PaneTab; readonly keepOpen?: true }
  | {
      readonly kind: 'command';
      readonly name: string;
      readonly args?: SafeText;
      readonly keepOpen?: true;
    }
  | { readonly kind: 'copy'; readonly value: SafeText }
  | { readonly kind: 'expand' }
  | { readonly kind: 'dismiss' }
  | { readonly kind: 'snooze'; readonly minutes: number }
  | {
      readonly kind: 'custom';
      readonly name: string;
      readonly params: Params;
      readonly keepOpen?: true;
    };

export type ActionKind = ActionSpec['kind'];

export const ACTION_KINDS: readonly ActionKind[] = [
  'ask',
  'pane',
  'command',
  'copy',
  'expand',
  'dismiss',
  'snooze',
  'custom',
];

/** Where a button stands in the footer: the main one first, the closing one last, the rest between. */
export type ButtonRank = 'primary' | 'normal' | 'closing';

export type ButtonSpec = {
  /** What a press is for; also the key of the button, so it is unique on a card. */
  readonly id: string;
  readonly label: SafeText;
  /** The label on a narrow bar (at most 10 columns); absent: the label is all there is. */
  readonly short?: SafeText;
  /** Absent: `primary` for a primary tone, `closing` for dismiss and snooze, `normal` otherwise. */
  readonly rank?: ButtonRank;
  /** Absent: neutral. */
  readonly tone?: ButtonTone;
  /** One digit or lowercase letter that presses the button while its site holds the keyboard. */
  readonly shortcut?: string;
  /** The button stays on the card, dim; a press says why it does nothing. */
  readonly disabled?: { readonly reason: SafeText };
  /**
   * The button sends the marks of the list `choice` of the card: it is off, with `need` as the reason,
   * while nothing is marked, and `{count}` in its label is the number of marks. With `exactly` it is on
   * only for that many marks: fewer (but some) give `needMore` as the reason, more give `needFewer`
   * (each falls back to `need`).
   */
  readonly requires?: {
    readonly choice: string;
    readonly need: SafeText;
    readonly exactly?: number;
    readonly needMore?: SafeText;
    readonly needFewer?: SafeText;
  };
  readonly action: ActionSpec;
};

/**
 * A number as data: the card formats it, so that a column has one form (fixed decimals, the
 * thousands separator of the language). `null` is "no value": `—`.
 */
export type Num = {
  readonly value: number | null;
  /** `rate` 0 decimals from 100, else 1; `ms` whole, from 10 000 ms seconds; `pct` 1 decimal; `int` whole, millions as `mln`; `clock` seconds as m:ss. */
  readonly format: 'rate' | 'ms' | 'pct' | 'int' | 'clock';
  /** Drawn as `≈412 ms`. */
  readonly approx?: true;
  /** A sign beside the value (`✓ ✗ ?`), in a cell of its own, so the values above and below do not move. */
  readonly mark?: Mark;
};

export type Mark = 'ok' | 'bad' | 'unknown';

/** A cell of a table: a text, a number, or the sign of a threshold. */
export type Cell = SafeText | Num | { readonly sign: Mark };

/**
 * What stands under the title, in the places it always stands in: the context (target, environment)
 * on the left of the second row, the handle on its right, the time (or a count) on the right of the
 * title row.
 */
export type MetaSpec = {
  /** Deprecated: the old single line; read as `context`. */
  readonly parts?: readonly SafeText[];
  /** Target, then environment: only the first is cut when the row is short. */
  readonly context?: readonly SafeText[];
  /** The environment is a protected one: `⚠ chronione` after it (`⚠` alone when narrow). */
  readonly protectedEnv?: boolean;
  /** Right in the context row: a handle (`never` cut, it has a row of its own if it does not fit) or an id of an operation (cut in the middle). */
  readonly id?: { readonly text: SafeText; readonly cut: 'never' | 'middle' };
  /** Epoch milliseconds the matter happened at; drawn right in the title row as "start 7 min temu". */
  readonly at?: number;
  readonly atLabel?: 'start' | 'end' | 'checked' | 'reading';
  /** Right in the title row instead of the time: "3 pola", "zostało 3:20". */
  readonly count?: SafeText;
};

/** A figure of the row of chips: the label (dim) and the value. */
export type Chip = {
  readonly label: SafeText;
  /** The label when the row does not fit (`/s`, `bł.`). */
  readonly short?: SafeText;
  readonly value: Num;
};

export type TableColumn = {
  readonly align: 'left' | 'right';
  /** The widest the column gets, in columns. */
  readonly max: number;
  readonly dim?: true;
  /** Dim words before every cell of the column ("próg"); dropped on a narrow card. */
  readonly lead?: SafeText;
  /** The column takes the room that is left, so the one after it stands at the right edge. */
  readonly fill?: true;
};

/** A row of a list to choose from: a button of its own (the label gets `☑`/`☐` when `checked` is set) and cells beside it. */
export type ChoiceItem = {
  readonly button: ButtonSpec;
  /** What a mark of the row names (a journey); never drawn. A list that is marked (`ChoiceBlock.id`) needs it on every row. */
  readonly key?: string;
  readonly checked?: boolean;
  readonly cells?: readonly Cell[];
  /** The cells a narrow card keeps; absent: the last one. */
  readonly narrowCells?: readonly Cell[];
};

/**
 * A list to choose from. Without `id` it is a plain list: each row is a button with an action of its
 * own (the methods of building flows). With `id` the rows are MARKED: a press of a row toggles its mark
 * (kept in the deck, not in the card), `window` rows show at a time and the rest is paged, at most `max`
 * rows can be marked, and a button with `requires` sends the marks.
 */
export type ChoiceBlock = {
  readonly kind: 'choice';
  readonly items: readonly ChoiceItem[];
  /** The name of the list on the card; the marks and the page of it are kept in the deck under it. */
  readonly id?: string;
  /** Marks at most; absent: any number. */
  readonly max?: number;
  /** Rows shown at a time on a wide card (a narrow one shows `NARROW_WINDOW` at most); absent: all of them. */
  readonly window?: number;
  /** The line over the rows; `{marked}`, `{total}` and `{limit}` are filled in when it is drawn. */
  readonly counter?: SafeText;
  /** What a mark past `max` says (a toast); absent: the general sentence about the limit of a build. */
  readonly limitNote?: SafeText;
};

export type BlockSpec =
  | { readonly kind: 'line'; readonly text: SafeText }
  /** Deprecated: read as a `grid` of text values. */
  | {
      readonly kind: 'rows';
      readonly rows: readonly { readonly label: SafeText; readonly value: SafeText }[];
    }
  /** The short form (`summary`) in the card, the full text after "more". */
  | { readonly kind: 'details'; readonly summary: SafeText; readonly full: SafeText }
  /** The result: one badge in reverse video (none when `badge` is empty) and at most one sentence, a count on the right. */
  | {
      readonly kind: 'status';
      readonly badge: SafeText;
      readonly tone: CardRole;
      readonly note?: SafeText;
      readonly aside?: SafeText;
      /** The aside when the row is short; without it the aside has a row of its own. */
      readonly asideShort?: SafeText;
    }
  | { readonly kind: 'stats'; readonly chips: readonly Chip[] }
  /** Pairs of label and value, 2 to 4 to a row by the width; values line up to the right in their column. */
  | {
      readonly kind: 'grid';
      readonly pairs: readonly {
        readonly label: SafeText;
        readonly value: Num | SafeText;
      }[];
      readonly perRow?: 'auto' | 1 | 2 | 3 | 4;
    }
  | {
      readonly kind: 'table';
      readonly columns: readonly TableColumn[];
      readonly rows: readonly (readonly Cell[])[];
      /** "i 1 więcej", right in the last row. */
      readonly more?: SafeText;
    }
  /** Names in columns; what does not fit is counted ("i 15 więcej"). */
  | { readonly kind: 'names'; readonly items: readonly SafeText[]; readonly more: number }
  /** A bar to the full width; without `fraction` a moving piece ("building"). */
  | {
      readonly kind: 'progress';
      readonly fraction?: number;
      readonly right: SafeText;
    }
  /** A small chart of the latest samples with its top, and a link. */
  | {
      readonly kind: 'spark';
      readonly series: readonly number[];
      readonly label?: SafeText;
      readonly note?: SafeText;
      readonly link?: SafeText;
    }
  | ChoiceBlock;

export type CardSpec = {
  /** The matter the card is about: the same key UPDATES the card instead of adding one. */
  readonly key: string;
  readonly role: CardRole;
  readonly title?: SafeText;
  /** What the compact row says after the title (`67% · 690/s`): the one glance a card gives in one row. */
  readonly glance?: SafeText;
  readonly meta?: MetaSpec;
  readonly body: readonly BlockSpec[];
  readonly buttons: readonly ButtonSpec[];
  /** 1 first; absent: that of the role. */
  readonly priority?: number;
  /** Epoch milliseconds after which the card is gone (unless pinned). */
  readonly expiresAt?: number;
  /** Stays in front of the queue and does not expire. */
  readonly pinned?: boolean;
};

/** Where the card is drawn: the band above the prompt, a list in the pane, the gallery, a row of the conversation. */
export type Place = 'band' | 'pane' | 'chat' | 'gallery';

/** A button of the tree the gallery draws; a press hands its `id` to the gallery. */
export interface ComponentButton {
  readonly type: 'Button';
  readonly key: string;
  readonly label: string;
  /** The id of the button of the spec, or a built-in one (`@prev`, `@next`, `@more`). */
  readonly id: string;
  /** One digit or lowercase letter; absent on a surface with no hotkeys. */
  readonly hotkey?: string;
  /** `[ label ]` when false, the label alone when true. */
  readonly plain: boolean;
  readonly dimColor?: true;
  /** The button runs now: it is dim and a second press is ignored. */
  readonly busy?: true;
  /** The colour of the button: the accent of the surface, the colour of an error, or none. */
  readonly tone?: ButtonTone;
  /** The ring of the site starts here once the site takes the keyboard. */
  readonly autoFocus?: true;
}

/** The props of a box: the frame (colour of a theme key), the gaps and how a row is shared. */
export interface ComponentBoxProps {
  readonly flexDirection: 'row' | 'column';
  readonly columnGap?: number;
  readonly borderStyle?: 'round';
  readonly borderColor?: ThemeColor;
  readonly paddingLeft?: number;
  readonly paddingRight?: number;
  readonly justifyContent?: 'flex-start' | 'flex-end' | 'space-between';
  readonly width?: number;
  readonly minWidth?: number;
  readonly flexGrow?: number;
  readonly flexShrink?: number;
  readonly flexWrap?: 'nowrap' | 'wrap';
}

export interface ComponentBox {
  readonly type: 'Box';
  readonly props: ComponentBoxProps;
  readonly children: readonly ComponentNode[];
}

export type ComponentNode = TreeText | ComponentBox | ComponentButton;

/**
 * How much room a card has, from one function of the width (`tierOf`): `compact` under 50 columns
 * (one row), `narrow` 50 to 59, `standard` 60 to 99, `wide` from 100.
 */
export type Tier = 'compact' | 'narrow' | 'standard' | 'wide';

/** The one place the thresholds live. */
export function tierOf(width: number): Tier {
  if (width < 50) return 'compact';
  if (width < 60) return 'narrow';
  return width < 100 ? 'standard' : 'wide';
}

/** What the view draws a card with. */
export interface RenderContext {
  readonly locale: 'pl' | 'en';
  /** Columns the tree is laid out in. */
  readonly width: number;
  /** `terminal`, `desktop` or `vscode`; VS Code buttons have no hotkeys. */
  readonly surface: string;
  readonly place: Place;
  /** Epoch milliseconds: how long ago a meta line says. */
  readonly now: number;
  /** The tier of `width` (`tierOf`); a card that is not compact at 40 columns is laid out as `narrow`. */
  readonly tier: Tier;
  /** One row (icon, title, "more") instead of the frame. */
  readonly compact: boolean;
  /** The person opened the card: the full text of the details. */
  readonly expanded: boolean;
  /** Left alone the card would be compact here, so an open one needs a way back ("less"). */
  readonly collapsible: boolean;
  /** Ids of the buttons that run now. */
  readonly busy: readonly string[];
  /**
   * Where the card stands in the queue; a total of 1 or less draws no navigation. `urgent` is the
   * role of the most urgent card that waits (a failure, a warning): its icon stands in the counter.
   */
  readonly position: {
    readonly index: number;
    readonly total: number;
    readonly urgent?: CardRole;
  };
  /**
   * How many other cards of the project wait for their turn (not put off, not closed): a card of the
   * project says "3 more to fix in the project". Absent or 0: nothing waits.
   */
  readonly waiting?: number;
  /** The marks of the lists of the card, by the name of the list (`ChoiceBlock.id`), in the order they were made. */
  readonly marks?: Readonly<Record<string, readonly string[]>>;
  /** The page of the lists of the card, from 0. */
  readonly pages?: Readonly<Record<string, number>>;
  /** Prefix of the keys of the buttons, when several cards share one site. */
  readonly scope?: string;
  /** A card of the conversation whose choice was made: the label chosen; its buttons are inactive. */
  readonly chosen?: string;
  /** The first button of this card takes the ring when the site takes the keyboard. */
  readonly autoFocus: boolean;
}

/** Kinds of action that are a choice: after one succeeds the card closes (unless `keepOpen`, or the answer is a changed card). */
export const CHOICE_KINDS: ReadonlySet<ActionKind> = new Set(['ask', 'pane', 'command', 'custom']);

/** The action with `keepOpen` set; a kind that is not a choice has nothing to keep and comes back as it was. */
export function kept(action: ActionSpec): ActionSpec {
  switch (action.kind) {
    case 'ask':
    case 'pane':
    case 'command':
    case 'custom':
      return { ...action, keepOpen: true };
    default:
      return action;
  }
}

/** What a story is told about the place and the size; the deck says the rest (expanded, busy, position). */
export type RenderBase = Pick<RenderContext, 'locale' | 'width' | 'surface' | 'place' | 'now'> & {
  readonly scope?: string;
  readonly autoFocus?: boolean;
  readonly chosen?: string;
};

/** The icon of each role, drawn before the title, so that the card reads without colour. */
export const ROLE_ICON: Readonly<Record<CardRole, string>> = {
  success: '✓',
  failure: '✗',
  warning: '⚠',
  info: 'ℹ',
  neutral: '•',
};

/** The theme key of each role: the frame, the title and the rule (theme keys follow light and dark). */
export const ROLE_COLOUR: Readonly<Record<CardRole, ThemeColor>> = {
  success: 'success',
  failure: 'error',
  warning: 'warning',
  info: 'suggestion',
  neutral: 'inactive',
};

/**
 * The colour a button draws its label in, by tone. A button takes no colour of its own: the label
 * of a danger button is a `Text` child, a primary one is marked `variant="primary"` (the accent of
 * the surface, so no key here) and a neutral one keeps the label colour of the surface.
 */
export const TONE_COLOUR: Readonly<Partial<Record<ButtonTone, ThemeColor>>> = {
  danger: 'error',
};

/** The priority a role gives the card in the queue: a failure first, news last. */
export const ROLE_PRIORITY: Readonly<Record<CardRole, number>> = {
  failure: 1,
  warning: 2,
  info: 3,
  neutral: 3,
  success: 4,
};

/**
 * The functions of the component itself (a `custom` action with one of these names is carried out by
 * the component, not by the host): a press on a row of a marked list, and "mark what is shown".
 */
export const CHOICE_MARK = 'choice.mark';
export const CHOICE_MARK_ALL = 'choice.all';

/** Rows a narrow card (under 60 columns) shows of a list at most. */
export const NARROW_WINDOW = 3;

/** The ids of the buttons the card draws itself: the queue arrows and "more". */
export const BUILTIN = { prev: '@prev', next: '@next', more: '@more' } as const;

export const isBuiltin = (id: string): boolean => id.startsWith('@');

/** The id of the button that turns the page of the list `choice` by `by` (never a button of a spec: it carries no key of a row). */
export const pageId = (choice: string, by: -1 | 1): string => `@page:${choice}:${String(by)}`;

/** Every button of a card: those of the footer and those of the rows of a list to choose from. */
export function allButtons(card: CardSpec): readonly ButtonSpec[] {
  return [
    ...card.buttons,
    ...card.body.flatMap((block) =>
      block.kind === 'choice' ? block.items.map((item) => item.button) : [],
    ),
  ];
}
