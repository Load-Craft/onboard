/**
 * The gallery as plain data: what the pane lists, what a press changes, and the card drawn above
 * the prompt. Pure: no `$`, no clock (the time comes in), no exception. `register.ts` turns the tree
 * into the elements `$.ui.resolve(e)` hands out (`galleryElements`) and writes the state a press asks
 * for.
 *
 * The preview is drawn by the `render` of the story (the card component) from a deck: the cards a
 * data set seeds, with what the person did to them since (opened, running, closed). The pane shows
 * the card in front, or the list of all of them; the band and the conversation draw the same tree.
 */

import type { Locale } from '../src/i18n.js';
import type { CardElements } from '../src/view/card.js';
import { text, type TreeText } from '../src/view/tree.js';
import { front, visible, type Deck } from '../src/card/deck.js';
import { componentElements } from '../src/card/elements.js';
import type { ComponentBox } from '../src/card/types.js';
import {
  DEFAULT_WIDTH,
  LOCALES,
  STORIES,
  WIDTHS,
  storyById,
  type CardDataSet,
  type CardStory,
  type Width,
} from './catalog.js';

/** The preview shows the card in front, or every card of the deck as a list. */
export type View = 'card' | 'list';
const VIEWS: readonly View[] = ['card', 'list'];

/** What the pane has chosen. */
export interface Selection {
  readonly story: string;
  readonly dataset: string;
  readonly locale: Locale;
  readonly width: Width;
  /** Absent in a selection stored by an older version: the card. */
  readonly view?: View;
}

/** The card the gallery draws above the prompt: the choice at the moment of the press, and its own deck. */
export interface Shown {
  readonly story: string;
  readonly dataset: string;
  readonly locale: Locale;
  readonly width: Width;
  readonly deck: Deck;
}

/** Where a press happened: the preview in the pane, its list, or the card above the prompt. */
export type PressPlace = 'preview' | 'list' | 'band';

export type GalleryAction =
  | { readonly kind: 'story'; readonly id: string }
  | { readonly kind: 'dataset'; readonly id: string }
  | { readonly kind: 'width'; readonly width: Width }
  | { readonly kind: 'locale'; readonly locale: Locale }
  /** The next (`by` 1) or the previous (`by` -1) one of a list, wrapping at both ends. */
  | {
      readonly kind: 'step';
      readonly of: 'story' | 'dataset' | 'width' | 'locale' | 'view';
      readonly by: 1 | -1;
    }
  /** A button of a card pressed in the preview, its list or above the prompt. */
  | {
      readonly kind: 'press';
      readonly place: PressPlace;
      readonly card: string;
      readonly id: string;
    }
  | { readonly kind: 'show' }
  | { readonly kind: 'hide' }
  /** The chosen card appended to the conversation as a notice row (drawn as the card). */
  | { readonly kind: 'chat' }
  /** A button of a card drawn in the conversation pressed; `notice` is the text of its row. */
  | {
      readonly kind: 'chat-press';
      readonly notice: string;
      /** Which row of the conversation (its request id). */
      readonly row: string;
      readonly card: string;
      readonly id: string;
    };

export interface GalleryButton {
  readonly type: 'Button';
  readonly key: string;
  readonly label: string;
  readonly action: GalleryAction;
  readonly plain: true;
  /** One lowercase letter that presses the button while the pane holds the keyboard (not on VS Code). */
  readonly hotkey?: string;
  /** The ring of the pane starts here once the pane takes the keyboard. */
  readonly autoFocus?: true;
}

export interface GalleryBox {
  readonly type: 'Box';
  readonly props: {
    readonly flexDirection: 'row' | 'column';
    readonly columnGap?: number;
    readonly width?: number;
  };
  readonly children: readonly GalleryNode[];
}

/** A card as its story draws it; a press of its buttons names the card by its key. */
export interface GalleryPreview {
  readonly type: 'Preview';
  readonly card: string;
  readonly place: 'preview' | 'list';
  readonly tree: ComponentBox;
}

export type GalleryNode = TreeText | GalleryBox | GalleryButton | GalleryPreview;

export interface GalleryContext {
  /** `bodyColumns` of the pane. */
  readonly columns: number;
  /** `terminal`, `desktop` or `vscode`: the surface the pane is drawn on. */
  readonly surface: string;
  /** `scroll.bodyRows` of the pane: the rows the body shows at once. */
  readonly bodyRows: number;
  /** `isFocused` of the pane: whether it holds the keyboard now. */
  readonly focused: boolean;
  /** The cards of the preview and what was done to them. */
  readonly deck: Deck;
  /** Epoch milliseconds, now. */
  readonly now: number;
}

export const INITIAL_SELECTION: Selection = {
  story: 'card-component',
  dataset: 'test-passed',
  locale: 'pl',
  width: DEFAULT_WIDTH,
  view: 'card',
};

/** The deck a selection starts from: the cards its data set seeds, at `now`. */
export function seedDeck(selection: Selection, now: number): Deck {
  const { dataset, selection: chosen } = resolveSelection(selection);
  return dataset.build(chosen.locale, now);
}

/** Whether a press changes what the deck is made of (another element, data set or language): the deck is seeded again. */
export function reseeds(action: GalleryAction): boolean {
  return (
    action.kind === 'story' ||
    action.kind === 'dataset' ||
    action.kind === 'locale' ||
    (action.kind === 'step' && action.of !== 'width' && action.of !== 'view')
  );
}

const GAP = 2;

/** Rows from which the pane has room for the description of a data set under the preview. */
const ROOMY = 16;

/** The item `by` places after `index` in a list of `length`, wrapping at both ends. */
const around = (index: number, by: 1 | -1, length: number): number =>
  (((index + by) % length) + length) % length;

const dataSetOf = (story: CardStory, id: string): CardDataSet | undefined =>
  story.datasets.find((set) => set.id === id);

/** The story and data set a selection names; what it names no longer (an old state) falls back to the first. */
export function resolveSelection(selection: Selection): {
  readonly story: CardStory;
  readonly dataset: CardDataSet;
  readonly selection: Selection;
} {
  const story = storyById(selection.story) ?? STORIES[0];
  const dataset =
    story === undefined ? undefined : (dataSetOf(story, selection.dataset) ?? story.datasets[0]);
  if (story === undefined || dataset === undefined) throw new Error('the catalog has no story');
  return {
    story,
    dataset,
    // A selection stored by an older version has no view: it reads as the card.
    selection: {
      ...selection,
      story: story.id,
      dataset: dataset.id,
      view:
        selection.view !== undefined && VIEWS.includes(selection.view) ? selection.view : 'card',
    },
  };
}

/** What a press changes in the choice; a press of a card changes the deck, not the choice. */
export function choose(selection: Selection, action: GalleryAction): Selection {
  switch (action.kind) {
    case 'story': {
      const story = storyById(action.id);
      const first = story?.datasets[0];
      if (story === undefined || first === undefined) return selection;
      return {
        ...selection,
        story: story.id,
        dataset: first.id,
        width: first.columns ?? selection.width,
      };
    }
    case 'dataset': {
      const { story } = resolveSelection(selection);
      const set = dataSetOf(story, action.id);
      if (set === undefined) return selection;
      // A set that asks for a width gets it; leaving such a set gives the default width back.
      const left = dataSetOf(story, selection.dataset);
      const kept = left?.columns === undefined ? selection.width : DEFAULT_WIDTH;
      return { ...selection, dataset: set.id, width: set.columns ?? kept };
    }
    case 'width':
      return { ...selection, width: action.width };
    case 'locale':
      return { ...selection, locale: action.locale };
    case 'step':
      return stepped(selection, action.of, action.by);
    case 'press':
    case 'show':
    case 'hide':
    case 'chat':
    case 'chat-press':
      return selection;
  }
}

/** The choice after the next or the previous item of one list; a list of one item stays as it is. */
function stepped(
  selection: Selection,
  of: 'story' | 'dataset' | 'width' | 'locale' | 'view',
  by: 1 | -1,
): Selection {
  const { story, dataset } = resolveSelection(selection);
  switch (of) {
    case 'story': {
      const next = STORIES[around(STORIES.indexOf(story), by, STORIES.length)];
      return next === undefined ? selection : choose(selection, { kind: 'story', id: next.id });
    }
    case 'dataset': {
      const next =
        story.datasets[around(story.datasets.indexOf(dataset), by, story.datasets.length)];
      return next === undefined ? selection : choose(selection, { kind: 'dataset', id: next.id });
    }
    case 'width': {
      const next = WIDTHS[around(WIDTHS.indexOf(selection.width), by, WIDTHS.length)];
      return next === undefined ? selection : choose(selection, { kind: 'width', width: next });
    }
    case 'locale': {
      const next = LOCALES[around(LOCALES.indexOf(selection.locale), by, LOCALES.length)];
      return next === undefined ? selection : choose(selection, { kind: 'locale', locale: next });
    }
    case 'view': {
      const next = VIEWS[around(VIEWS.indexOf(selection.view ?? 'card'), by, VIEWS.length)];
      return next === undefined ? selection : { ...selection, view: next };
    }
  }
}

const button = (
  key: string,
  label: string,
  action: GalleryAction,
  extra: { readonly hotkey?: string; readonly autoFocus?: true } = {},
): GalleryButton => ({
  type: 'Button',
  key,
  label,
  action,
  plain: true,
  ...(extra.hotkey === undefined ? {} : { hotkey: extra.hotkey }),
  ...(extra.autoFocus === undefined ? {} : { autoFocus: extra.autoFocus }),
});

const row = (children: readonly GalleryNode[]): GalleryBox => ({
  type: 'Box',
  props: { flexDirection: 'row', columnGap: GAP },
  children,
});

const column = (children: readonly GalleryNode[], width?: number): GalleryBox => ({
  type: 'Box',
  props: { flexDirection: 'column', ...(width === undefined ? {} : { width }) },
  children,
});

/** A card of a deck drawn for the band or the conversation, with its key: a press names the card by it. */
export interface DrawnCard {
  readonly key: string;
  readonly tree: ComponentBox;
}

/** The card above the prompt: the one in front of its own deck; `undefined` when nothing is shown or nothing is left. */
export function shownCard(
  shown: Shown | undefined,
  context: { readonly surface: string; readonly columns: number; readonly now: number },
): DrawnCard | undefined {
  if (shown === undefined) return undefined;
  const story = storyById(shown.story);
  const top = front(shown.deck, context.now);
  if (story === undefined || top === undefined) return undefined;
  return {
    key: top.key,
    tree: story.render(shown.deck, top, {
      locale: shown.locale,
      width: Math.min(shown.width, context.columns),
      surface: context.surface,
      place: 'band',
      now: context.now,
    }),
  };
}

/** The cards of the pane preview: the one in front, or all of them (`list`). */
function previews(
  story: CardStory,
  selection: Selection,
  context: GalleryContext,
  wide: number,
): GalleryPreview[] {
  const base = {
    locale: selection.locale,
    width: wide,
    surface: context.surface,
    now: context.now,
  } as const;
  if (selection.view === 'list') {
    return visible(context.deck, context.now).map((card, index) => ({
      type: 'Preview',
      card: card.key,
      place: 'list',
      tree: story.render(context.deck, card, {
        ...base,
        place: 'pane',
        scope: card.key,
        autoFocus: index === 0,
      }),
    }));
  }
  const top = front(context.deck, context.now);
  return top === undefined
    ? []
    : [
        {
          type: 'Preview',
          card: top.key,
          place: 'preview',
          tree: story.render(context.deck, top, { ...base, place: 'gallery' }),
        },
      ];
}

/** How many lines of the journal the pane shows. */
const LOG_LINES = 3;

/**
 * The pane: first the controls, one short row each (the element, the data set, the width, the
 * language and the view, the card above the prompt, how to get the keyboard), then the preview and
 * the journal of what the buttons did. The controls stand at the top and take six rows, so a body
 * of twelve rows never cuts one, and the preview under them is what the window of the pane scrolls
 * over. Each control steps through its list (one button, or a pair for the data sets) instead of
 * listing it, so the pane does not grow with the catalog.
 */
export function galleryTree(
  selection: Selection,
  shown: Shown | undefined,
  context: GalleryContext,
): GalleryNode {
  const resolved = resolveSelection(selection);
  const { story, dataset } = resolved;
  const current = resolved.selection;
  const wide = Math.min(current.width, context.columns);
  // VS Code draws no hotkeys; its buttons are reached with Tab and Enter.
  const key = (letter: string): { readonly hotkey?: string } =>
    context.surface === 'vscode' ? {} : { hotkey: letter };
  const position = `${String(story.datasets.indexOf(dataset) + 1)}/${String(story.datasets.length)}`;
  const cards = previews(story, current, context, wide);
  return column([
    text('LoadCraft · UI stories · dane statyczne', { bold: true, wrap: 'truncate-end' }),
    row([
      button(
        'story-next',
        `Element: ${story.name}`,
        { kind: 'step', of: 'story', by: 1 },
        key('e'),
      ),
    ]),
    row([
      button('dataset-prev', '◂ Zestaw', { kind: 'step', of: 'dataset', by: -1 }, key('p')),
      button(
        'dataset-next',
        'Zestaw ▸',
        { kind: 'step', of: 'dataset', by: 1 },
        { ...key('n'), autoFocus: true },
      ),
    ]),
    row([
      button(
        'width-next',
        `Szer. ${String(current.width)}`,
        { kind: 'step', of: 'width', by: 1 },
        key('w'),
      ),
      button(
        'locale-next',
        `Język ${current.locale}`,
        { kind: 'step', of: 'locale', by: 1 },
        key('l'),
      ),
      button(
        'view-next',
        `Widok ${current.view === 'card' ? 'karta' : 'lista'}`,
        { kind: 'step', of: 'view', by: 1 },
        key('v'),
      ),
    ]),
    row([
      button('show', 'Pokaż nad promptem', { kind: 'show' }, key('s')),
      button('chat', 'Pokaż w czacie', { kind: 'chat' }, key('c')),
      ...(shown === undefined ? [] : [button('hide', 'Ukryj kartę', { kind: 'hide' }, key('h'))]),
    ]),
    text(
      context.focused
        ? 'Esc zamyka · strzałki przewijają podgląd'
        : 'ctrl+x tab daje klawiaturę · Esc zamyka',
      { dimColor: true, wrap: 'truncate-end' },
    ),
    text(`${position} ${dataset.name} · ${String(current.width)} kolumn · ${current.locale}`, {
      bold: true,
      wrap: 'truncate-end',
    }),
    cards.length === 0
      ? text('Ten zestaw nie ma już widocznych kart.', { color: 'warning' })
      : column(cards, wide),
    ...context.deck.log
      .slice(-LOG_LINES)
      .map((entry) => text(`› ${entry}`, { dimColor: true, wrap: 'truncate-end' })),
    ...(context.bodyRows >= ROOMY
      ? [text(dataset.description, { dimColor: true, wrap: 'truncate-end' })]
      : []),
  ]);
}

/** Builds the elements of a tree; a press of a button hands its action to `press`. */
export function galleryElements(
  elements: CardElements,
  node: GalleryNode,
  press: (action: GalleryAction) => unknown,
): unknown {
  switch (node.type) {
    case 'Text':
      return elements.Text({ ...node.props, children: [...node.children] });
    case 'Box':
      return elements.Box({
        ...node.props,
        children: node.children.map((child) => galleryElements(elements, child, press)),
      });
    case 'Button':
      return elements.Button({
        key: node.key,
        label: node.label,
        plain: node.plain,
        ...(node.hotkey === undefined ? {} : { hotkey: node.hotkey }),
        ...(node.autoFocus === undefined ? {} : { autoFocus: node.autoFocus }),
        onPress: () => press(node.action),
      });
    case 'Preview':
      return componentElements(elements, node.tree, (id) =>
        press({ kind: 'press', place: node.place, card: node.card, id }),
      );
  }
}

/** The card above the prompt as elements; a press of its buttons acts on the deck of the band. */
export function shownElements(
  elements: CardElements,
  card: DrawnCard,
  press: (action: GalleryAction) => unknown,
): unknown {
  return componentElements(elements, card.tree, (id) =>
    press({ kind: 'press', place: 'band', card: card.key, id }),
  );
}

/** The start of the text of every notice row this gallery appends; the rest names the card it draws. */
export const CHAT_MARK = 'loadcraft-stories:chat';

/**
 * The text of the notice row that carries a card: the mark and the choice (element, data set,
 * language, width). The row is a system notice, so the model never reads it; where no hook draws
 * it, the person sees this line.
 */
export function chatNotice(selection: Selection): string {
  const { selection: chosen } = resolveSelection(selection);
  return [CHAT_MARK, chosen.story, chosen.dataset, chosen.locale, String(chosen.width)].join(':');
}

/** The choice a notice row names; `undefined` for any text that is not one of this gallery's rows. */
export function chatShown(notice: string):
  | {
      readonly story: string;
      readonly dataset: string;
      readonly locale: Locale;
      readonly width: Width;
    }
  | undefined {
  const parts = notice.split(':');
  const [plugin, kind, storyId, datasetId, locale, width] = parts;
  if (parts.length !== 6 || `${plugin ?? ''}:${kind ?? ''}` !== CHAT_MARK) return undefined;
  const story = storyId === undefined ? undefined : storyById(storyId);
  const set =
    story === undefined || datasetId === undefined ? undefined : dataSetOf(story, datasetId);
  const language = LOCALES.find((item) => item === locale);
  const columns = WIDTHS.find((item) => String(item) === width);
  if (story === undefined || set === undefined || language === undefined || columns === undefined) {
    return undefined;
  }
  return { story: story.id, dataset: set.id, locale: language, width: columns };
}

/**
 * The deck a row of the conversation stands for: the cards its data set seeds. The row is a record
 * of the moment it was written, so it has no store of its own and no state to change.
 */
export function chatDeck(notice: string, now: number): Deck | undefined {
  const named = chatShown(notice);
  const story = named === undefined ? undefined : storyById(named.story);
  const set =
    story === undefined || named === undefined ? undefined : dataSetOf(story, named.dataset);
  return set === undefined || named === undefined ? undefined : set.build(named.locale, now);
}

/** The card of a notice row as a tree, sized to the transcript; `undefined` when the row is not the gallery's. */
export function chatCard(
  notice: string,
  context: {
    readonly surface: string;
    readonly columns: number;
    readonly now: number;
    /** The label of the choice made on this row, once there was one. */
    readonly chosen?: string;
  },
): DrawnCard | undefined {
  const named = chatShown(notice);
  const deck = chatDeck(notice, context.now);
  const story = named === undefined ? undefined : storyById(named.story);
  const top = deck === undefined ? undefined : front(deck, context.now);
  if (named === undefined || deck === undefined || story === undefined || top === undefined) {
    return undefined;
  }
  return {
    key: top.key,
    tree: story.render(deck, top, {
      locale: named.locale,
      width: Math.min(named.width, context.columns),
      surface: context.surface,
      place: 'chat',
      now: context.now,
      ...(context.chosen === undefined ? {} : { chosen: context.chosen }),
    }),
  };
}

/** The elements of a card drawn in the conversation; a press hands the id of its button. */
export function chatElements(
  elements: CardElements,
  card: DrawnCard,
  press: (id: string) => unknown,
): unknown {
  return componentElements(elements, card.tree, press);
}
