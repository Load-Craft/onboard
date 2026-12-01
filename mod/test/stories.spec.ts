// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The story catalog of the UI gallery (mod/stories): the card component's data sets are made by the
// real card factories, draw through the component's pure view function, show no secret, and the
// gallery that draws them (dev/ui-stories) can reach no backend.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { CardKind } from '../src/card/specs.js';
import { STORIES, storyById } from '../stories/catalog.js';
import { visible, type Deck } from '../src/card/deck.js';
import {
  ACTION_KINDS,
  type ActionKind,
  type CardSpec,
  type ComponentNode,
} from '../src/card/types.js';
import {
  CHAT_MARK,
  INITIAL_SELECTION,
  chatCard,
  chatNotice,
  chatShown,
  choose,
  galleryTree,
  reseeds,
  resolveSelection,
  seedDeck,
  shownCard,
  type GalleryNode,
  type Shown,
} from '../stories/gallery.js';

const REPO = join(import.meta.dirname, '..', '..');
const GALLERY = join(REPO, 'dev', 'ui-stories');
const CANARY = 'CANARY-SECRET-7f3a';
const NOW = 1_700_000_000_000;
const WIDTHS = [40, 77, 120] as const;
const LOCALES = ['en', 'pl'] as const;
const SURFACES = ['terminal', 'desktop', 'vscode'] as const;

/** The words of a card tree and how deep it is (Claude Code refuses a tree of more than 32 levels). */
function measure(node: ComponentNode): { text: string[]; depth: number } {
  if (node.type === 'Text') return { text: [...node.children], depth: 1 };
  if (node.type === 'Button') return { text: [node.label], depth: 1 };
  const parts = node.children.map(measure);
  return {
    text: parts.flatMap((part) => part.text),
    depth: 1 + Math.max(0, ...parts.map((part) => part.depth)),
  };
}

/** The keys of the buttons of a card tree, in the order drawn. */
function keysOf(node: ComponentNode): string[] {
  if (node.type === 'Button') return [node.key];
  if (node.type === 'Box') return node.children.flatMap(keysOf);
  return [];
}

const card = storyById('card-component');
if (card === undefined) throw new Error('the catalog has no card-component story');

const DATA_SETS = [
  'test-passed',
  'test-failed',
  'operation-failed',
  'check-repair',
  'old-docs',
  'uncertain-fields',
  'no-title',
  'one-button',
  'six-buttons',
  'long-title',
  'secret-masked',
  'narrow-40',
  'details',
  'disabled-reason',
  'in-progress',
  'queue-of-3',
  'update-by-key',
  'every-action',
  'pinned-expiring',
  'choice-closes',
  'k1-running',
  'k1-no-duration',
  'k1-building',
  'k1-stale',
  'k1-stopping',
  'k1-lost',
  'k2-unmet',
  'k2-met',
  'k2-verifying',
  'k2-failed',
  'k2-stopped',
  'k2-unrated',
  'k3-operation',
  'k4-running',
  'k4-repair',
  'k4-failed',
  'k4-passed',
  'k5-fields',
  'k5-many',
  'k5-k8-queue',
  'k7-down',
  'k9-methods',
  'k9-journeys',
  'k10-runs',
  'k10-empty',
  'mod-live-running',
  'mod-live-building',
  'mod-live-needs-user',
  'mod-live-old-server',
  'mod-result-checking',
  'mod-result-met',
  'mod-result-unmet',
  'mod-result-unknown',
  'mod-test-failed',
  'mod-operation-failed',
  'mod-check-running',
  'mod-check-repair',
  'mod-check-failed',
  'mod-check-passed',
  'mod-docs',
  'mod-profile',
  'mod-env-never',
  'mod-env-failed',
  'mod-data',
  'mod-attention-stack',
  'mod-attention-during-test',
  'mod-next-method',
  'mod-next-method-off',
  'mod-next-journeys',
  'mod-next-journeys-none',
  'mod-next-journeys-many',
  'mod-next-journeys-narrow',
  'mod-compare-loading',
  'mod-compare-failed',
  'mod-compare-none',
  'mod-compare-one',
  'mod-compare-two',
  'mod-compare-twenty',
  'mod-compare-unknown-verdict',
  'mod-compare-narrow',
  'mod-queue',
] as const;

/** Every kind of card the mod has; a data set stands for each (the record is checked by the compiler). */
const CARD_KINDS: Readonly<Record<CardKind, true>> = {
  'run-live': true,
  'run-end': true,
  end: true,
  docs: true,
  profile: true,
  env: true,
  data: true,
  next: true,
  check: true,
  compare: true,
};

/** What the component can do; each is derived from the data of the sets, never declared by them. */
const FEATURES = [
  'meta line',
  'key-value rows',
  'details',
  'disabled button',
  'button in progress',
  'queue of three',
  'update by key',
  'compact at 40 columns',
  'pinned',
  'expiring',
] as const;

type Feature = (typeof FEATURES)[number];

const cardsOf = (deck: Deck): readonly CardSpec[] => deck.cards;
const customsOf = (card: CardSpec): string[] =>
  card.buttons.flatMap((item) => (item.action.kind === 'custom' ? [item.action.name] : []));

function featuresOf(columns: number | undefined, deck: Deck): Feature[] {
  const cards = cardsOf(deck);
  const found: Feature[] = [];
  if (cards.some((item) => item.meta !== undefined)) found.push('meta line');
  if (
    cards.some((item) => item.body.some((block) => block.kind === 'rows' || block.kind === 'grid'))
  )
    found.push('key-value rows');
  if (cards.some((item) => item.body.some((block) => block.kind === 'details')))
    found.push('details');
  if (cards.some((item) => item.buttons.some((button) => button.disabled !== undefined))) {
    found.push('disabled button');
  }
  if (cards.some((item) => customsOf(item).includes('demo.slow'))) found.push('button in progress');
  if (cards.length >= 3) found.push('queue of three');
  if (cards.some((item) => customsOf(item).includes('demo.advance'))) found.push('update by key');
  if (columns !== undefined && columns <= 40) found.push('compact at 40 columns');
  if (cards.some((item) => item.pinned === true)) found.push('pinned');
  if (cards.some((item) => item.expiresAt !== undefined)) found.push('expiring');
  return found;
}

describe('the catalog', () => {
  it('holds the card component, the one element of the gallery', () => {
    expect(STORIES.map((story) => story.id)).toEqual(['card-component']);
    expect(card.site).toBe('AbovePrompt');
  });

  it('has a data set for each case the component is asked to show', () => {
    const ids = card.datasets.map((set) => set.id);
    expect(ids).toEqual([...DATA_SETS]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('seeds a deck with a visible card from every data set', () => {
    for (const set of card.datasets) {
      expect(visible(set.build('en', NOW), NOW).length, set.id).toBeGreaterThan(0);
    }
  });

  it('has a data set for EVERY kind of card of the mod', () => {
    for (const kind of Object.keys(CARD_KINDS)) {
      const sets = card.datasets.filter((set) => set.kind === kind);
      expect(sets.length, `kind ${kind}`).toBeGreaterThan(0);
    }
    // And no set names a kind the mod does not have.
    for (const set of card.datasets) {
      if (set.kind !== undefined) expect(Object.keys(CARD_KINDS), set.id).toContain(set.kind);
    }
  });

  it('has a data set for EVERY feature of the component, found in its data', () => {
    const covered = new Set<Feature>(
      card.datasets.flatMap((set) => featuresOf(set.columns, set.build('en', NOW))),
    );
    for (const feature of FEATURES) expect(covered.has(feature), feature).toBe(true);
  });

  it('has a button for EVERY kind of action, in the languages both', () => {
    for (const locale of LOCALES) {
      const used = new Set<ActionKind>(
        card.datasets.flatMap((set) =>
          cardsOf(set.build(locale, NOW)).flatMap((item) =>
            item.buttons.map((button) => button.action.kind),
          ),
        ),
      );
      for (const kind of ACTION_KINDS) expect(used.has(kind), `${kind} (${locale})`).toBe(true);
    }
  });

  it('has the same buttons and cards in both languages: only the words differ', () => {
    for (const set of card.datasets) {
      const shape = (locale: 'en' | 'pl'): string[] =>
        cardsOf(set.build(locale, NOW)).flatMap((item) => [
          item.key,
          item.role,
          ...item.buttons.map((button) => `${button.id}:${button.action.kind}`),
        ]);
      expect(shape('pl'), set.id).toEqual(shape('en'));
    }
  });

  it('keeps no function in a card: a deck survives JSON whole', () => {
    for (const set of card.datasets) {
      const deck = set.build('en', NOW);
      expect(JSON.parse(JSON.stringify(deck)) as unknown, set.id).toEqual(deck);
    }
  });
});

describe('each data set', () => {
  for (const set of card.datasets) {
    for (const locale of LOCALES) {
      it(`${set.id} (${locale}) is a deck with a card in front, built through the sieve`, () => {
        const deck = set.build(locale, NOW);
        expect(visible(deck, NOW).length).toBeGreaterThan(0);
        expect(deck.closed).toEqual([]);
        expect(deck.log).toEqual([]);
      });

      for (const surface of SURFACES) {
        for (const width of WIDTHS) {
          it(`${set.id} (${locale}, ${surface}, ${String(width)}) is a valid tree and holds no secret`, () => {
            const deck = set.build(locale, NOW);
            for (const item of visible(deck, NOW)) {
              const tree = card.render(deck, item, {
                locale,
                width,
                surface,
                place: 'band',
                now: NOW,
              });
              const size = measure(tree);
              expect(size.text.join('').length).toBeLessThan(100_000);
              expect(size.depth).toBeLessThanOrEqual(32);
              expect(size.text.join('\n')).not.toContain(CANARY);
              expect(JSON.stringify(tree)).not.toContain(CANARY);
              // One Button per key, as Claude Code requires.
              const keys = keysOf(tree);
              expect(new Set(keys).size).toBe(keys.length);
            }
          });
        }
      }
    }
  }

  it('masks the credential of the set that carries one: the card holds `[redacted]`, never the token', () => {
    const set = card.datasets.find((item) => item.id === 'secret-masked');
    expect(set).toBeDefined();
    const deck = set?.build('en', NOW);
    expect(JSON.stringify(deck)).toContain('[redacted]');
    expect(JSON.stringify(deck)).not.toContain('9f8e7d6c5b4a3210');
  });

  it('counts the cards that wait behind the head', () => {
    const set = card.datasets.find((item) => item.id === 'narrow-40');
    expect(visible(set?.build('en', NOW) ?? seedDeck(INITIAL_SELECTION, NOW), NOW)).toHaveLength(2);
    const three = card.datasets.find((item) => item.id === 'queue-of-3');
    expect(visible(three?.build('en', NOW) ?? seedDeck(INITIAL_SELECTION, NOW), NOW)).toHaveLength(
      3,
    );
  });

  it('asks for the narrow width itself', () => {
    expect(card.datasets.find((item) => item.id === 'narrow-40')?.columns).toBe(40);
  });

  it('seeds the same deck again for the same time (a deck is a function of the language and the time)', () => {
    for (const set of card.datasets) {
      expect(set.build('pl', NOW), set.id).toEqual(set.build('pl', NOW));
    }
  });
});

describe('the gallery plugin', () => {
  const built = join(GALLERY, 'register.js');
  const manifest = JSON.parse(
    readFileSync(join(GALLERY, '.claude-plugin', 'plugin.json'), 'utf8'),
  ) as Record<string, unknown>;

  it('is its own plugin named ui-stories, with no server and no settings', () => {
    expect(manifest['name']).toBe('ui-stories');
    expect(manifest).not.toHaveProperty('userConfig');
    expect(manifest).not.toHaveProperty('mcpServers');
    expect(existsSync(join(GALLERY, '.mcp.json'))).toBe(false);
  });

  it('loads its built module from hooks/hooks.json', () => {
    const hooks = JSON.parse(readFileSync(join(GALLERY, 'hooks', 'hooks.json'), 'utf8')) as {
      modules?: string[];
    };
    expect(hooks.modules).toEqual(['../register.js']);
  });

  it('is built, and the built module reaches no backend and no network', () => {
    const code = readFileSync(built, 'utf8');
    expect(code).toContain('loadcraft-stories');
    for (const forbidden of ['$.mcp.call', 'fetch', 'node:http', 'node:net']) {
      expect(code, forbidden).not.toContain(forbidden);
    }
    expect(code).not.toMatch(/\bmcp\.call\b/u);
    expect(code).not.toMatch(/node:(?:fs|child_process|https?|net|tls|dgram)/u);
  });

  it('keeps its state under the uistories. prefix', () => {
    const code = readFileSync(built, 'utf8');
    const keys = [...code.matchAll(/plugin:\s*"ui-stories",\s*key:\s*"([^"]+)"/gu)].map(
      (match) => match[1],
    );
    expect(keys.length).toBe(4);
    for (const key of keys) expect(key).toMatch(/^uistories\./u);
  });
});

/** The buttons of a gallery tree, in the order drawn. */
function buttons(node: GalleryNode): Extract<GalleryNode, { type: 'Button' }>[] {
  if (node.type === 'Button') return [node];
  if (node.type === 'Box') return node.children.flatMap(buttons);
  return [];
}

/** Rows a gallery node takes at `columns`: a text wraps (or is cut), a row of buttons is one line. */
function rowsOf(node: GalleryNode, columns: number): number {
  if (node.type === 'Text') {
    if (node.props.wrap === 'truncate-end') return 1;
    const length = [...node.children.join('')].length;
    return Math.max(1, Math.ceil(length / columns));
  }
  if (node.type === 'Button') return 1;
  if (node.type === 'Preview') return 1;
  if (node.props.flexDirection === 'row')
    return Math.max(1, ...node.children.map((c) => rowsOf(c, columns)));
  return node.children.reduce((sum, child) => sum + rowsOf(child, columns), 0);
}

/** The width a row of controls takes on one line: `p: label` for a button, the gap between. */
function lineWidth(node: GalleryNode): number {
  if (node.type === 'Text') return [...node.children.join('')].length;
  if (node.type === 'Button') return [...`x: ${node.label}`].length;
  if (node.type !== 'Box') return 0;
  const parts = node.children.map(lineWidth);
  return node.props.flexDirection === 'row'
    ? parts.reduce((sum, part) => sum + part, 0) + (node.props.columnGap ?? 0) * (parts.length - 1)
    : Math.max(0, ...parts);
}

/** Rows the pane draws before the preview starts; `Infinity` when the tree has no preview. */
function rowsBeforePreview(tree: GalleryNode, columns: number): number {
  if (tree.type !== 'Box') return Number.POSITIVE_INFINITY;
  let rows = 0;
  for (const child of tree.children) {
    if (/"type":"Preview"/u.test(JSON.stringify(child))) return rows;
    rows += rowsOf(child, columns);
  }
  return Number.POSITIVE_INFINITY;
}

const CONTROLS = [
  'story-next',
  'dataset-prev',
  'dataset-next',
  'width-next',
  'locale-next',
  'view-next',
  'show',
  'chat',
] as const;

/** What the pane draws from: the deck a data set seeds, and the time. */
const WORLD = { deck: seedDeck(INITIAL_SELECTION, NOW), now: NOW } as const;

describe('the pane in a short body', () => {
  for (const columns of [40, 77, 120]) {
    for (const focused of [false, true]) {
      it(`keeps every control in the first rows at ${String(columns)} columns and 12 rows (focused: ${String(focused)})`, () => {
        const tree = galleryTree(INITIAL_SELECTION, undefined, {
          columns,
          surface: 'terminal',
          bodyRows: 12,
          focused,
          ...WORLD,
        });
        const keys = buttons(tree).map((item) => item.key);
        for (const key of CONTROLS) expect(keys, key).toContain(key);
        // The controls come first: 6 rows at most, so a window of 12 rows never cuts one.
        expect(rowsBeforePreview(tree, columns)).toBeLessThanOrEqual(8);
        // A row of controls is one line, not wrapped under the next.
        for (const child of tree.type === 'Box' ? tree.children : []) {
          if (child.type === 'Box' && child.props.flexDirection === 'row') {
            expect(lineWidth(child)).toBeLessThanOrEqual(columns);
          }
        }
      });
    }
  }

  it('gives each control its own letter as hotkey on the terminal, none on VS Code', () => {
    const context = { columns: 77, bodyRows: 12, focused: true, ...WORLD };
    const terminal = buttons(
      galleryTree(
        INITIAL_SELECTION,
        { ...INITIAL_SELECTION, deck: WORLD.deck },
        { ...context, surface: 'terminal' },
      ),
    );
    const letters = terminal.map((item) => item.hotkey);
    expect(letters.every((key) => typeof key === 'string' && /^[a-z]$/u.test(key))).toBe(true);
    expect(new Set(letters).size).toBe(letters.length);
    const vscode = buttons(
      galleryTree(INITIAL_SELECTION, undefined, {
        ...context,
        surface: 'vscode',
      }),
    );
    expect(vscode.every((item) => item.hotkey === undefined)).toBe(true);
  });

  it('says how to get the keyboard only while the pane does not hold it', () => {
    const base = { columns: 77, surface: 'terminal', bodyRows: 12, ...WORLD };
    const hint = /ctrl\+x tab/u;
    const text = (focused: boolean): string =>
      JSON.stringify(galleryTree(INITIAL_SELECTION, undefined, { ...base, focused }));
    expect(text(false)).toMatch(hint);
    expect(text(true)).not.toMatch(hint);
  });
});

describe('a step of a control', () => {
  const step = (of: 'story' | 'dataset' | 'width' | 'locale' | 'view', by: 1 | -1 = 1) =>
    ({ kind: 'step', of, by }) as const;

  it('walks the data sets of the element and wraps at both ends', () => {
    const sets = card.datasets.map((set) => set.id);
    const first = resolveSelection(
      choose(INITIAL_SELECTION, { kind: 'dataset', id: sets[0] ?? '' }),
    );
    const next = choose(first.selection, step('dataset'));
    expect(next.dataset).toBe(sets[1]);
    expect(choose(first.selection, step('dataset', -1)).dataset).toBe(sets.at(-1));
    const last = choose(first.selection, {
      kind: 'dataset',
      id: sets.at(-1) ?? '',
    });
    expect(choose(last, step('dataset')).dataset).toBe(sets[0]);
  });

  it('gives the default width back when the step leaves a data set that asked for another', () => {
    const narrow = choose(INITIAL_SELECTION, {
      kind: 'dataset',
      id: 'narrow-40',
    });
    expect(narrow.width).toBe(40);
    const after = choose(narrow, step('dataset'));
    expect(after.dataset).not.toBe('narrow-40');
    expect(after.width).toBe(77);
    // A width the person chose is kept when no set asked for another.
    const wide = choose(INITIAL_SELECTION, { kind: 'width', width: 120 });
    expect(choose(wide, step('dataset')).width).toBe(120);
  });

  it('cycles the width and the language, and keeps the data set', () => {
    const wide = choose({ ...INITIAL_SELECTION, width: 120 }, step('width'));
    expect(wide.width).toBe(40);
    expect(choose(INITIAL_SELECTION, step('width')).width).toBe(120);
    expect(choose(INITIAL_SELECTION, step('locale')).locale).toBe('en');
    expect(choose(INITIAL_SELECTION, step('locale')).dataset).toBe(INITIAL_SELECTION.dataset);
  });

  it('flips the view between the card and the list, and keeps everything else', () => {
    const list = choose(INITIAL_SELECTION, step('view'));
    expect(list.view).toBe('list');
    expect(choose(list, step('view')).view).toBe('card');
    expect(list.dataset).toBe(INITIAL_SELECTION.dataset);
  });

  it('reads a selection stored with no view (an older version) as the card', () => {
    const { view, ...old } = INITIAL_SELECTION;
    void view;
    expect(resolveSelection(old).selection.view).toBe('card');
    expect(choose(old, step('view')).view).toBe('list');
  });

  it('seeds the deck again when the data set, the language or the element changes, not for the width or the view', () => {
    expect(reseeds(step('dataset'))).toBe(true);
    expect(reseeds(step('locale'))).toBe(true);
    expect(reseeds(step('story'))).toBe(true);
    expect(reseeds({ kind: 'dataset', id: 'x' })).toBe(true);
    expect(reseeds({ kind: 'locale', locale: 'en' })).toBe(true);
    expect(reseeds(step('width'))).toBe(false);
    expect(reseeds(step('view'))).toBe(false);
    expect(reseeds({ kind: 'show' })).toBe(false);
    expect(reseeds({ kind: 'press', place: 'band', card: 'k', id: 'a' })).toBe(false);
  });

  it('keeps the only element when stepping through the elements', () => {
    expect(INITIAL_SELECTION.story).toBe('card-component');
    expect(choose(INITIAL_SELECTION, step('story')).story).toBe('card-component');
    expect(choose(INITIAL_SELECTION, step('story', -1)).story).toBe('card-component');
  });
});

describe('the card drawn in the conversation', () => {
  const component = {
    ...INITIAL_SELECTION,
    story: 'card-component',
    dataset: 'test-failed',
  };

  it('names the choice in a row text that starts with the mark and reads back whole', () => {
    const notice = chatNotice(component);
    expect(notice.startsWith(`${CHAT_MARK}:`)).toBe(true);
    expect(chatShown(notice)).toEqual({
      story: 'card-component',
      dataset: 'test-failed',
      locale: 'pl',
      width: 77,
    });
  });

  it('recognises no text that is not its own row', () => {
    for (const other of [
      '',
      'Compacted conversation',
      `${CHAT_MARK}`,
      `${CHAT_MARK}:card-component:test-failed:pl`,
      `${CHAT_MARK}:card-component:no-such-set:pl:77`,
      `${CHAT_MARK}:no-such-story:test-failed:pl:77`,
      `${CHAT_MARK}:card-component:test-failed:de:77`,
      `${CHAT_MARK}:card-component:test-failed:pl:78`,
      `x${CHAT_MARK}:card-component:test-failed:pl:77`,
      `${CHAT_MARK}:card-component:test-failed:pl:77:more`,
    ]) {
      expect(chatShown(other), other).toBeUndefined();
      expect(
        chatCard(other, { surface: 'terminal', columns: 120, now: NOW }),
        other,
      ).toBeUndefined();
    }
  });

  it('draws the card of every data set of every element, in the width of the transcript', () => {
    for (const story of STORIES) {
      for (const set of story.datasets) {
        const notice = chatNotice({
          ...INITIAL_SELECTION,
          story: story.id,
          dataset: set.id,
        });
        const tree = chatCard(notice, {
          surface: 'terminal',
          columns: 50,
          now: NOW,
        });
        expect(tree, `${story.id}/${set.id}`).toBeDefined();
      }
    }
  });

  it('keeps the buttons that act in the row, and drops those that change the state of a deck', () => {
    const drawn = chatCard(chatNotice(component), {
      surface: 'terminal',
      columns: 120,
      now: NOW,
    });
    expect(drawn === undefined ? [] : keysOf(drawn.tree)).toEqual([
      'component-open-run',
      'component-ask',
      'component-rerun',
      'component-copy',
    ]);
    expect(drawn?.key).toBe('end:e-3f9a12c4');
  });
});

describe('the preview in the pane', () => {
  const context = {
    columns: 100,
    surface: 'terminal',
    bodyRows: 22,
    focused: true,
  } as const;
  const queue = { ...INITIAL_SELECTION, dataset: 'queue-of-3' };

  /** The previews of a gallery tree, in the order drawn. */
  function previews(node: GalleryNode): Extract<GalleryNode, { type: 'Preview' }>[] {
    if (node.type === 'Preview') return [node];
    if (node.type === 'Box') return node.children.flatMap(previews);
    return [];
  }

  const textOf = (node: GalleryNode): string[] => {
    if (node.type === 'Text') return [node.children.join('')];
    if (node.type === 'Box') return node.children.flatMap(textOf);
    return [];
  };

  it('shows the card in front, with ‹ 1/3 › to walk the queue', () => {
    const deck = seedDeck(queue, NOW);
    const [only, ...rest] = previews(galleryTree(queue, undefined, { ...context, deck, now: NOW }));
    expect(rest).toEqual([]);
    expect(only?.place).toBe('preview');
    expect(only?.card).toBe('end:q-1');
    expect(keysOf(only?.tree as ComponentNode)).toEqual(
      expect.arrayContaining(['component-@prev', 'component-@next']),
    );
  });

  it('shows every card as a list in the list view: compact, each under its own keys, the ring on the first', () => {
    const deck = seedDeck(queue, NOW);
    const list = previews(
      galleryTree({ ...queue, view: 'list' }, undefined, {
        ...context,
        deck,
        now: NOW,
      }),
    );
    expect(list.map((item) => item.card)).toEqual(['end:q-1', 'profile:q-2', 'end:q-3']);
    expect(list.every((item) => item.place === 'list')).toBe(true);
    expect(list.every((item) => item.tree.props.borderStyle === undefined)).toBe(true);
    const keys = list.flatMap((item) => keysOf(item.tree));
    expect(new Set(keys).size).toBe(keys.length);
    const focused = list.map((item) => JSON.stringify(item.tree).includes('"autoFocus":true'));
    expect(focused).toEqual([true, false, false]);
  });

  it('says the pane has nothing to show when every card is closed', () => {
    const empty: Deck = { ...seedDeck(queue, NOW), cards: [] };
    const tree = galleryTree(queue, undefined, {
      ...context,
      deck: empty,
      now: NOW,
    });
    expect(previews(tree)).toEqual([]);
    expect(textOf(tree).join('\n')).toMatch(/nie ma już widocznych kart/u);
  });

  it('shows the last lines of the journal under the preview', () => {
    const deck: Deck = { ...seedDeck(queue, NOW), log: ['a', 'b', 'c', 'd'] };
    const lines = textOf(galleryTree(queue, undefined, { ...context, deck, now: NOW }));
    expect(lines).toEqual(expect.arrayContaining(['› b', '› c', '› d']));
    expect(lines).not.toContain('› a');
  });

  it('draws the card above the prompt from its own deck, in the band place', () => {
    const shown: Shown = { ...queue, deck: seedDeck(queue, NOW) };
    const drawn = shownCard(shown, {
      surface: 'terminal',
      columns: 100,
      now: NOW,
    });
    expect(drawn?.key).toBe('end:q-1');
    expect(keysOf(drawn?.tree as ComponentNode)).toContain('component-@next');
    expect(shownCard(undefined, { surface: 'terminal', columns: 100, now: NOW })).toBeUndefined();
  });

  it('draws nothing above the prompt once every card of its deck is gone', () => {
    const shown: Shown = {
      ...queue,
      deck: { ...seedDeck(queue, NOW), cards: [] },
    };
    expect(shownCard(shown, { surface: 'terminal', columns: 100, now: NOW })).toBeUndefined();
  });
});
