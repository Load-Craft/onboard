/**
 * The catalog of the UI gallery: the elements of the plugin's interface that can be looked at, each
 * with named data sets. A story knows only types and pure functions of the mod; the gallery
 * (`register.ts`, the one file that touches `$`) draws what a story gives. A data set is a function
 * of the language, because the texts of a card are made when the card is.
 */

import type { CardKind } from '../src/card/specs.js';
import type { Locale } from '../src/i18n.js';
import type { Custom } from '../src/card/actions.js';
import type { Deck } from '../src/card/deck.js';
import { COMPONENT_STORY } from './component/story.js';
import type { CardSpec, ComponentBox, RenderBase } from '../src/card/types.js';

export type SurfaceName = 'terminal' | 'desktop' | 'vscode';

/** The widths the gallery switches between: narrow, the default, wide. */
export const WIDTHS = [40, 77, 120] as const;
export type Width = (typeof WIDTHS)[number];
export const DEFAULT_WIDTH: Width = 77;

export const LOCALES: readonly Locale[] = ['pl', 'en'];

interface BaseDataSet {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** The width the set is meant for; the gallery switches to it when the set is chosen. */
  readonly columns?: Width;
}

/**
 * The cards of a data set, as the deck the mod would keep: the head is drawn, the rest is counted.
 * `now` is the time of the seed (a meta line says how long before it, an expiry how long after).
 */
export interface CardDataSet extends BaseDataSet {
  /** The kind of card of the mod this set stands for; a set of a feature of the component has none. */
  readonly kind?: CardKind;
  readonly build: (locale: Locale, now: number) => Deck;
}

interface BaseStory {
  readonly id: string;
  readonly name: string;
  readonly description: string;
}

/** A card the gallery draws: its data sets, and the renderer that draws each card of them. */
export interface CardStory extends BaseStory {
  readonly kind: 'card';
  /** The site of Claude Code that draws it. */
  readonly site: 'AbovePrompt';
  readonly datasets: readonly CardDataSet[];
  /** How a card of a deck is drawn at a place and a width. */
  readonly render: (deck: Deck, card: CardSpec, base: RenderBase) => ComponentBox;
  /** The functions its buttons call by name; `sleep` is the clock of the host. */
  readonly customs: (sleep: (ms: number) => Promise<void>) => Readonly<Record<string, Custom>>;
}

/** Every element of the gallery; one kind per element, so that a story is checked by its kind. */
export type Story = CardStory;

export type StoryCatalog = readonly Story[];

export const STORIES: StoryCatalog = [COMPONENT_STORY];

export const storyById = (id: string): Story | undefined =>
  STORIES.find((story) => story.id === id);
