/**
 * Entry point of the UI gallery, built into dev/ui-stories/register.js by `npm run build:stories`
 * (from mcp/). A development tool, loaded only with `claude --plugin-dir dev/ui-stories`: it is
 * not part of the LoadCraft plugin and nothing of the plugin names it.
 *
 * `/loadcraft-stories` opens a pane that draws the elements of mod/stories from static data sets.
 * It calls no server and no network: the one thing it draws outside the pane is the card above
 * the prompt, through its own AbovePrompt hook. Like the mod, this file is the only one that may
 * touch `$`, and `$` goes only to the functions declared here.
 */

import { atom, read, update } from 'claude-code';

import type { Locale } from '../src/i18n.js';
import type { CardElements } from '../src/view/card.js';
import {
  localDeck,
  press as pressButton,
  type Effects,
  type PressHost,
} from '../src/card/actions.js';
import { EMPTY_DECK, reviveDeck, type Deck } from '../src/card/deck.js';
import { LIMIT, safe } from '../src/card/safe.js';
import { allButtons } from '../src/card/types.js';
import { componentTexts } from './component/texts.js';
import { storyById } from './catalog.js';
import {
  INITIAL_SELECTION,
  chatCard,
  chatDeck,
  chatElements,
  chatNotice,
  choose,
  galleryElements,
  galleryTree,
  reseeds,
  resolveSelection,
  seedDeck,
  shownCard,
  shownElements,
  type GalleryAction,
  type Selection,
  type Shown,
} from './gallery.js';

/** The pane the command opens. */
const PANE_ID = 'loadcraft-stories';

/** The body the pane asks for: the controls (six rows) and a card under them; docked, 80 columns. */
const PANE_ROWS = 22;
const PANE_COLUMNS = 80;

/**
 * The choice of the pane (element, data set, width, language, view), the cards of the preview and
 * what was done to them (a deck, plain data: it survives a reload of the mod) and the card shown
 * above the prompt with a deck of its own.
 */
const selection = atom({ plugin: 'ui-stories', key: 'uistories.selection' }, INITIAL_SELECTION);
const shown = atom({ plugin: 'ui-stories', key: 'uistories.shown' }, null);
const chosen = atom({ plugin: 'ui-stories', key: 'uistories.chosen' }, {});
const decks = atom({ plugin: 'ui-stories', key: 'uistories.deck' }, null);

/** The parts of the mods API this module uses. */
interface Mods {
  readonly command: {
    register(spec: { readonly name: string; readonly description: string }): Promise<unknown>;
  };
  readonly ui: {
    resolve(e: PaneRender | AbovePromptRender | InfoNoticeRender): CardElements;
    open(pane: {
      readonly id: string;
      readonly title: string;
      readonly focus?: true;
      readonly closeOnEscape?: true;
      readonly rows?: number;
      readonly columns?: number;
    }): Promise<unknown>;
    toast(text: string): void;
    copy(args: { readonly text: string }): Promise<{ readonly isCopied: boolean }>;
  };
  readonly clock: {
    now(): Promise<number>;
    sleep(ms: number): Promise<void>;
  };
  readonly session: {
    append(input: {
      readonly message: {
        readonly type: 'system';
        readonly content: readonly { readonly type: 'text'; readonly text: string }[];
      };
    }): Promise<unknown>;
  };
}

interface PaneRender {
  readonly component: 'Pane';
  readonly requestId: string;
  readonly surface: string;
  readonly props: {
    readonly bodyColumns: number;
    readonly isFocused: boolean;
    readonly scroll: { readonly offset: number; readonly bodyRows: number };
  };
}

interface AbovePromptRender {
  readonly component: 'AbovePrompt';
  readonly surface: string;
  readonly props: { readonly bodyColumns: number; readonly hasSurvey: boolean };
}

interface InfoNoticeRender {
  readonly component: 'InfoNotice';
  readonly requestId: string;
  readonly surface: string;
  readonly viewport?: { readonly columns: number };
  readonly props: { readonly text: string };
}

interface SessionStartInput {
  readonly surface: string | null;
}

type Next<E> = (e: E) => Promise<unknown>;
type Hook<E> = ($: Mods, e: E, next: Next<E>) => Promise<unknown>;

interface On {
  (event: 'session.start', hook: Hook<SessionStartInput>): unknown;
  (event: 'command.run', matcher: { readonly command: string }, hook: Hook<object>): unknown;
  (
    event: 'ui.render',
    matcher: { readonly component: 'Pane'; readonly requestId: string },
    hook: Hook<PaneRender>,
  ): unknown;
  (
    event: 'ui.render',
    matcher: { readonly component: 'AbovePrompt' },
    hook: Hook<AbovePromptRender>,
  ): unknown;
  (
    event: 'ui.render',
    matcher: { readonly component: 'InfoNotice'; readonly plugin: '*' },
    hook: Hook<InfoNoticeRender>,
  ): unknown;
}

/** What the result of `$.session.append` says: the id of the stored row, or the refusal. */
function appended(result: unknown): string {
  if (typeof result === 'object' && result !== null) {
    if ('uuid' in result && typeof result.uuid === 'string') {
      return `dopisano wiersz do czatu: ${result.uuid.slice(0, 8)}`;
    }
    if ('deny' in result) return `czat odmówił wiersza: ${String(result.deny)}`;
  }
  return 'dopisanie do czatu: nieznany wynik';
}

/** The shown card as the gallery draws it: its deck comes back through the sieve. */
function shownOf(
  stored: {
    readonly story: string;
    readonly dataset: string;
    readonly locale: Locale;
    readonly width: Shown['width'];
    readonly deck: { readonly [key: string]: unknown };
  } | null,
): Shown | undefined {
  return stored === null
    ? undefined
    : {
        story: stored.story,
        dataset: stored.dataset,
        locale: stored.locale,
        width: stored.width,
        deck: reviveDeck(stored.deck),
      };
}

/** The deck of the preview: what is stored, or the seed of the choice before anything was stored. */
async function previewDeck($: Mods, chosen: Selection, now: number): Promise<Deck> {
  const stored = await read($, decks);
  return stored === null ? seedDeck(chosen, now) : reviveDeck(stored);
}

/** Seeds the deck of the preview when none is stored; `idle` also clears what ran before a reload. */
async function ensureDeck($: Mods, idle: boolean): Promise<void> {
  const chosen = await read($, selection);
  const seed = seedDeck(chosen, await $.clock.now());
  await update($, decks, (stored) =>
    stored === null ? seed : idle ? { ...stored, busy: [] } : stored,
  );
}

/** What the effects of an action do in the gallery: say what they would do, copy for real. */
function effectsOf($: Mods, locale: Locale, sleep: (ms: number) => Promise<void>): Effects {
  const t = componentTexts(locale);
  const story = storyById('card-component');
  const say = (text: string) => Promise.resolve(safe(text, LIMIT.reason));
  return {
    ask: (text) => say(t('effect.ask', { text: safe(text, 70) })),
    pane: (tab) => say(t('effect.pane', { tab: t(`tab.${tab}`) })),
    command: (name, args) =>
      say(t('effect.command', { name: args === undefined ? name : `${name} ${args}` })),
    copy: async (value) => (await $.ui.copy({ text: value })).isCopied,
    custom: story === undefined ? {} : story.customs(sleep),
  };
}

type Place = Extract<GalleryAction, { readonly kind: 'press' }>['place'] | 'chat';

/** What a press needs: the deck of its place, the time of the press, the toasts, the effects. */
async function hostOf(
  $: Mods,
  place: Place,
  notice: string | undefined,
): Promise<PressHost & { journal: () => Promise<string | undefined>; spoke: () => boolean }> {
  const chosen = await read($, selection);
  const at = await $.clock.now();
  const locale = resolveSelection(chosen).selection.locale;
  let spoke = false;
  const common = {
    now: () => at,
    toast: (text: string) => {
      spoke = true;
      $.ui.toast(text);
    },
    t: componentTexts(locale),
    effects: effectsOf($, locale, (ms) => $.clock.sleep(ms)),
    spoke: () => spoke,
  };
  if (place === 'band') {
    return {
      ...common,
      read: async () => {
        const stored = await read($, shown);
        return stored === null ? EMPTY_DECK : reviveDeck(stored.deck);
      },
      update: async (change) => {
        const next = await update($, shown, (stored) =>
          stored === null ? stored : { ...stored, deck: change(reviveDeck(stored.deck)) },
        );
        return next === null ? EMPTY_DECK : reviveDeck(next.deck);
      },
      journal: async () => (await previewDeck($, chosen, at)).log.at(-1),
    };
  }
  if (place === 'chat') {
    // A row of the conversation is a record: its deck lives in memory for this press only.
    const local = localDeck(
      (notice === undefined ? undefined : chatDeck(notice, at)) ?? EMPTY_DECK,
    );
    return { ...common, ...local, journal: async () => (await local.read()).log.at(-1) };
  }
  const seed = seedDeck(chosen, at);
  return {
    ...common,
    read: async () => {
      const stored = await read($, decks);
      return stored === null ? seed : reviveDeck(stored);
    },
    update: async (change) =>
      reviveDeck(
        await update($, decks, (stored) => change(stored === null ? seed : reviveDeck(stored))),
      ),
    journal: async () => (await previewDeck($, chosen, at)).log.at(-1),
  };
}

/** A press in the pane, on the card above the prompt or on a card in the conversation. */
async function run($: Mods, action: GalleryAction): Promise<void> {
  switch (action.kind) {
    case 'show': {
      const chosen = await read($, selection);
      const deck = await previewDeck($, chosen, await $.clock.now());
      await update($, shown, () => ({
        story: chosen.story,
        dataset: chosen.dataset,
        locale: chosen.locale,
        width: chosen.width,
        deck,
      }));
      return;
    }
    case 'chat': {
      const chosen = await read($, selection);
      const result = await $.session.append({
        message: { type: 'system', content: [{ type: 'text', text: chatNotice(chosen) }] },
      });
      // The row is stored once the call resolves; say so, or say why nothing was stored.
      $.ui.toast(appended(result));
      return;
    }
    case 'hide':
      await update($, shown, () => null);
      return;
    case 'press':
    case 'chat-press': {
      const place: Place = action.kind === 'press' ? action.place : 'chat';
      // A row whose choice was made is a record of it: its buttons do nothing any more.
      if (action.kind === 'chat-press' && Object.hasOwn(await read($, chosen), action.row)) return;
      const host = await hostOf($, place, action.kind === 'chat-press' ? action.notice : undefined);
      const before = await host.read();
      await pressButton(host, action.card, action.id);
      if (action.kind === 'chat-press') {
        const after = await host.read();
        const owner = before.cards.find((item) => item.key === action.card);
        const label =
          owner === undefined
            ? undefined
            : allButtons(owner).find((item) => item.id === action.id)?.label;
        if (label !== undefined && !after.cards.some((item) => item.key === action.card)) {
          await update($, chosen, (all) => ({ ...all, [action.row]: label }));
        }
      }
      // A card in the conversation keeps no journal the pane could show: say the last line.
      if (place === 'chat' && !host.spoke()) {
        const line = await host.journal();
        if (line !== undefined) $.ui.toast(line);
      }
      return;
    }
    default: {
      const next = await update($, selection, (chosen) => choose(chosen, action));
      if (reseeds(action)) {
        const seed = seedDeck(next, await $.clock.now());
        await update($, decks, () => seed);
      }
    }
  }
}

/** A press whose handler fails says so in a toast instead of vanishing. */
async function press($: Mods, action: GalleryAction): Promise<void> {
  try {
    await run($, action);
  } catch (error) {
    $.ui.toast(
      `galeria: ${action.kind} nie powiodło się: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function register(on: On): void {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'loadcraft-stories',
        description: 'Open the UI gallery: the elements of the LoadCraft interface on static data',
      });
    } catch {
      // A name that is taken does not spoil the rest of the hook.
    }
    try {
      // What ran before a reload of the module is gone: its buttons are not busy any more.
      await ensureDeck($, true);
    } catch {
      // No deck yet: the pane seeds one when it is drawn.
    }
    return next(e);
  });

  on('command.run', { command: 'loadcraft-stories' }, async ($) => {
    try {
      // `focus` is a request: the pane gets the keyboard only while the prompt holds it over an empty
      // composer, so the pane says in its first rows how to take it. `rows` and `columns` ask for
      // room for the controls and a preview (the person's own size wins).
      await $.ui.open({
        id: PANE_ID,
        title: 'UI stories',
        focus: true,
        closeOnEscape: true,
        rows: PANE_ROWS,
        columns: PANE_COLUMNS,
      });
      await ensureDeck($, false);
    } catch {
      // Another plugin holds the id, or nothing can draw: the command does nothing.
    }
    return {};
  });

  on('ui.render', { component: 'Pane', requestId: 'loadcraft-stories' }, async ($, e, next) => {
    try {
      const chosen: Selection = await read($, selection);
      const now = await $.clock.now();
      const tree = galleryTree(chosen, shownOf(await read($, shown)), {
        columns: e.props.bodyColumns,
        surface: e.surface,
        bodyRows: e.props.scroll.bodyRows,
        focused: e.props.isFocused,
        deck: await previewDeck($, chosen, now),
        now,
      });
      return galleryElements($.ui.resolve(e), tree, (action) => press($, action));
    } catch {
      return next(e);
    }
  });

  // One row of the band is this plugin's own, so the card sits beside the rows of other plugins
  // and the gallery never takes their place.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    try {
      const card = e.props.hasSurvey ? undefined : shownOf(await read($, shown));
      const drawn =
        card === undefined
          ? undefined
          : shownCard(card, {
              surface: e.surface,
              columns: e.props.bodyColumns,
              now: await $.clock.now(),
            });
      if (drawn !== undefined) {
        return shownElements($.ui.resolve(e), drawn, (action) => press($, action));
      }
    } catch {
      // Nothing to draw this time.
    }
    return next(e);
  });

  // The rows this gallery appended to the conversation (system notices, never read by the model)
  // are drawn as the card; any other notice is left to the engine.
  on('ui.render', { component: 'InfoNotice', plugin: '*' }, async ($, e, next) => {
    try {
      const label = (await read($, chosen))[e.requestId];
      const drawn = chatCard(e.props.text, {
        surface: e.surface,
        columns: e.viewport?.columns ?? 120,
        now: await $.clock.now(),
        ...(label === undefined ? {} : { chosen: label }),
      });
      if (drawn !== undefined) {
        return chatElements($.ui.resolve(e), drawn, (id) =>
          press($, {
            kind: 'chat-press',
            notice: e.props.text,
            row: e.requestId,
            card: drawn.key,
            id,
          }),
        );
      }
    } catch {
      // Nothing to draw this time.
    }
    return next(e);
  });
}
