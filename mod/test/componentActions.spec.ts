// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The buttons of the component carry data, and a press runs through `press()`: a button that is
// refused (missing, disabled, already running) does nothing; one that runs shows "in progress" until
// it settles; its result is a changed card or a toast; every press leaves a line in the log; and an
// `ask` is a fixed text that is a question, never a consent.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  ask,
  NOT_CONSENT,
  press,
  type Custom,
  type Effects,
  type Outcome,
  type PressHost,
} from '../src/card/actions.js';
import {
  EMPTY_DECK,
  front,
  isBusy,
  isExpanded,
  seeded,
  visible,
  type Deck,
} from '../src/card/deck.js';
import { safe } from '../src/card/safe.js';
import { componentTexts } from '../stories/component/texts.js';
import type { ActionSpec, ButtonSpec, CardSpec, SafeText } from '../src/card/types.js';

const NOW = 1_000_000;

/** Lets the press that is running reach the action it awaits. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const button = (id: string, action: ActionSpec, over: Partial<ButtonSpec> = {}): ButtonSpec => ({
  id,
  label: safe(id),
  action,
  ...over,
});

function cardWith(buttons: readonly ButtonSpec[], over: Partial<CardSpec> = {}): CardSpec {
  return { key: 'end:e-1', role: 'failure', title: safe('Failed'), body: [], buttons, ...over };
}

interface Seen {
  asked: SafeText[];
  panes: string[];
  commands: string[];
  copied: SafeText[];
  customs: Record<string, unknown>[];
  toasts: string[];
  /** The deck as it was after every write, so that the "in progress" state can be seen. */
  decks: Deck[];
}

function world(
  initial: Deck,
  extra: {
    copy?: boolean;
    custom?: Readonly<Record<string, Custom>>;
    askFails?: boolean;
  } = {},
): { host: PressHost; seen: Seen; deck: () => Deck } {
  let deck = initial;
  const seen: Seen = {
    asked: [],
    panes: [],
    commands: [],
    copied: [],
    customs: [],
    toasts: [],
    decks: [],
  };
  const effects: Effects = {
    ask: (text) => {
      seen.asked.push(text);
      return extra.askFails === true
        ? Promise.reject(new Error('no session'))
        : Promise.resolve(undefined);
    },
    pane: (tab) => {
      seen.panes.push(tab);
      return Promise.resolve(undefined);
    },
    command: (name, args) => {
      seen.commands.push(args === undefined ? name : `${name} ${args}`);
      return Promise.resolve(undefined);
    },
    copy: (value) => {
      seen.copied.push(value);
      return Promise.resolve(extra.copy ?? true);
    },
    custom: extra.custom ?? {},
  };
  const host: PressHost = {
    read: () => Promise.resolve(deck),
    update: (change) => {
      deck = change(deck);
      seen.decks.push(deck);
      return Promise.resolve(deck);
    },
    now: () => NOW,
    toast: (text) => {
      seen.toasts.push(text);
    },
    t: componentTexts('en'),
    effects,
  };
  return { host, seen, deck: () => deck };
}

describe('ask', () => {
  it('is a fixed text that says it is a question and not a consent', () => {
    const action = ask(safe('The user asks why the run failed.'));
    expect(action.kind).toBe('ask');
    expect(action.kind === 'ask' && action.text).toContain(NOT_CONSENT);
  });

  it('does not say it twice', () => {
    const once = ask(safe('Why?'));
    const twice = ask(once.kind === 'ask' ? once.text : safe(''));
    expect(twice).toEqual(once);
  });

  it('is the one sentence of the cards of the mod: the makers take it from the sieve', () => {
    const specs = readFileSync(join(import.meta.dirname, '..', 'src', 'card', 'specs.ts'), 'utf8');
    expect(specs).toContain("import { LIMIT, NOT_CONSENT, safe } from './safe.js';");
    expect(specs).not.toMatch(/const NOT_CONSENT\b/u);
  });
});

describe('press: what each kind of action does', () => {
  const all = cardWith([
    button('ask', ask(safe('Why did it fail?'))),
    button('pane', { kind: 'pane', tab: 'results' }),
    button('cmd', {
      kind: 'command',
      name: 'loadcraft-compare',
      args: safe('e-1'),
      keepOpen: true,
    }),
    button('cmd0', { kind: 'command', name: 'loadcraft-doctor', keepOpen: true }),
    button('copy', { kind: 'copy', value: safe('e-1') }),
    button('more', { kind: 'expand' }),
    button('close', { kind: 'dismiss' }),
    button('later', { kind: 'snooze', minutes: 15 }),
  ]);

  it('ask sends the fixed text, exactly, and nothing else', async () => {
    const { host, seen } = world(seeded([all]));
    await press(host, all.key, 'ask');
    expect(seen.asked).toHaveLength(1);
    expect(seen.asked[0]).toBe(
      all.buttons[0]?.action.kind === 'ask' ? all.buttons[0].action.text : '',
    );
    expect(seen.asked[0]).toContain(NOT_CONSENT);
  });

  it('pane opens the tab', async () => {
    const { host, seen } = world(seeded([all]));
    await press(host, all.key, 'pane');
    expect(seen.panes).toEqual(['results']);
  });

  it('command runs the command, with its arguments when it has them', async () => {
    const { host, seen } = world(seeded([all]));
    await press(host, all.key, 'cmd');
    await press(host, all.key, 'cmd0');
    expect(seen.commands).toEqual(['loadcraft-compare e-1', 'loadcraft-doctor']);
  });

  it('copy puts the value on the clipboard and says so in a toast', async () => {
    const { host, seen } = world(seeded([all]));
    await press(host, all.key, 'copy');
    expect(seen.copied).toEqual(['e-1']);
    expect(seen.toasts).toEqual(['Copied: e-1']);
  });

  it('copy says when the surface did not take the value', async () => {
    const { host, seen } = world(seeded([all]), { copy: false });
    await press(host, all.key, 'copy');
    expect(seen.toasts).toEqual(['Not copied: no clipboard here']);
  });

  it('expand toggles the details of the card', async () => {
    const { host, deck } = world(seeded([all]));
    await press(host, all.key, 'more');
    expect(isExpanded(deck(), all.key)).toBe(true);
    await press(host, all.key, 'more');
    expect(isExpanded(deck(), all.key)).toBe(false);
  });

  it('dismiss removes the card for good', async () => {
    const { host, deck } = world(seeded([all]));
    await press(host, all.key, 'close');
    expect(visible(deck(), NOW)).toEqual([]);
    expect(deck().closed).toContain(all.key);
  });

  it('snooze hides the card for the minutes, and says so', async () => {
    const { host, deck, seen } = world(seeded([all]));
    await press(host, all.key, 'later');
    expect(visible(deck(), NOW)).toEqual([]);
    expect(visible(deck(), NOW + 15 * 60_000)).toHaveLength(1);
    expect(seen.toasts).toEqual(['Hidden for 15 minutes']);
  });

  it('the built-in buttons walk the queue and open the details', async () => {
    const second = cardWith([], { key: 'docs:x', priority: 5 });
    const { host, deck } = world(seeded([all, second]));
    await press(host, all.key, '@next');
    expect(front(deck(), NOW)?.key).toBe('docs:x');
    await press(host, all.key, '@prev');
    expect(front(deck(), NOW)?.key).toBe(all.key);
    await press(host, all.key, '@more');
    expect(isExpanded(deck(), all.key)).toBe(true);
  });
});

describe('press: custom functions the mod registers by name', () => {
  const slow = cardWith([
    button('go', { kind: 'custom', name: 'demo.slow', params: { ms: 5, loud: true } }),
  ]);

  it('runs the function named, with the plain params of the button', async () => {
    const calls: Record<string, unknown>[] = [];
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': (params) => {
        calls.push(params);
        return Promise.resolve(undefined);
      },
    };
    const { host } = world(seeded([slow]), { custom });
    await press(host, slow.key, 'go');
    expect(calls).toEqual([{ ms: 5, loud: true }]);
  });

  it('shows "in progress" while it runs: busy in the deck, cleared when it settles', async () => {
    let release: (outcome: Outcome) => void = () => undefined;
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': () => new Promise<Outcome>((resolve) => (release = resolve)),
    };
    const { host, seen, deck } = world(seeded([slow]), { custom });
    const running = press(host, slow.key, 'go');
    await flush();
    expect(isBusy(deck(), slow.key, 'go')).toBe(true);
    release({ toast: safe('done') });
    await running;
    expect(isBusy(deck(), slow.key, 'go')).toBe(false);
    expect(seen.decks.some((d) => isBusy(d, slow.key, 'go'))).toBe(true);
    expect(seen.toasts).toEqual(['done']);
  });

  it('ignores a second press while the first still runs', async () => {
    let release: (outcome: Outcome) => void = () => undefined;
    let runs = 0;
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': () => {
        runs += 1;
        return new Promise<Outcome>((resolve) => (release = resolve));
      },
    };
    const { host, deck } = world(seeded([slow]), { custom });
    const first = press(host, slow.key, 'go');
    await flush();
    expect(await press(host, slow.key, 'go')).toBe('busy');
    release({});
    await first;
    expect(runs).toBe(1);
    expect(isBusy(deck(), slow.key, 'go')).toBe(false);
  });

  it('updates the card when the function answers a card with the same key', async () => {
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': (_params, context) =>
        Promise.resolve({ card: { ...context.card, title: safe('Updated'), role: 'success' } }),
    };
    const { host, deck } = world(seeded([slow]), { custom });
    await press(host, slow.key, 'go');
    expect(deck().cards).toHaveLength(1);
    expect(deck().cards[0]?.title).toBe('Updated');
    expect(deck().cards[0]?.role).toBe('success');
  });

  it('turns a failure into a toast and a log line, and clears the busy mark', async () => {
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': () => Promise.reject(new Error('target unreachable')),
    };
    const { host, seen, deck } = world(seeded([slow]), { custom });
    expect(await press(host, slow.key, 'go')).toBe('failed');
    expect(isBusy(deck(), slow.key, 'go')).toBe(false);
    expect(seen.toasts).toEqual(['Failed: target unreachable']);
    expect(deck().log.at(-1)).toContain('failed');
  });

  it('says so when no function of that name is registered', async () => {
    const { host, seen } = world(seeded([slow]));
    expect(await press(host, slow.key, 'go')).toBe('failed');
    expect(seen.toasts).toEqual(['Failed: no function “demo.slow” is registered']);
  });

  it('sieves the text of a failure: a message with a break and an escape is one clean line', async () => {
    const custom: Readonly<Record<string, Custom>> = {
      'demo.slow': () => Promise.reject(new Error('bad\nline\u001b[31m')),
    };
    const { host, seen } = world(seeded([slow]), { custom });
    await press(host, slow.key, 'go');
    expect(seen.toasts).toEqual(['Failed: bad line']);
  });

  it('a failing ask is a failure too, not a silence', async () => {
    const asking = cardWith([button('ask', ask(safe('Why?')))]);
    const { host, seen } = world(seeded([asking]), { askFails: true });
    expect(await press(host, asking.key, 'ask')).toBe('failed');
    expect(seen.toasts).toEqual(['Failed: no session']);
  });
});

describe('press: what is refused', () => {
  it('a disabled button runs nothing and says why', async () => {
    const off = cardWith([
      button(
        'go',
        { kind: 'pane', tab: 'run' },
        { disabled: { reason: safe('Nothing is running') } },
      ),
    ]);
    const { host, seen } = world(seeded([off]));
    expect(await press(host, off.key, 'go')).toBe('refused');
    expect(seen.panes).toEqual([]);
    expect(seen.toasts).toEqual(['Nothing is running']);
  });

  it('a button that is not on the card, or a card that is gone, is said in the log and runs nothing', async () => {
    const one = cardWith([button('go', { kind: 'pane', tab: 'run' })]);
    const { host, seen, deck } = world(seeded([one]));
    expect(await press(host, one.key, 'nope')).toBe('missing');
    expect(await press(host, 'gone', 'go')).toBe('missing');
    expect(seen.panes).toEqual([]);
    expect(deck().log).toHaveLength(2);
  });
});

describe('press: a choice closes the card', () => {
  const choice = (id: string, action: ActionSpec): CardSpec => ({
    ...cardWith([button(id, action), button('close', { kind: 'dismiss' })]),
    key: `c:${id}`,
  });
  const next = cardWith([], { key: 'next:1', priority: 9 });

  it('closes after ask, pane, command and custom succeeded, and the next card comes forward', async () => {
    const custom: Readonly<Record<string, Custom>> = {
      'demo.ok': () => Promise.resolve(undefined),
    };
    for (const action of [
      ask(safe('Why?')),
      { kind: 'pane', tab: 'run' },
      { kind: 'command', name: 'doctor' },
      { kind: 'custom', name: 'demo.ok', params: {} },
    ] as const) {
      const first = choice('go', action);
      const { host, deck } = world(seeded([first, next]), { custom });
      expect(await press(host, first.key, 'go'), action.kind).toBe('done');
      expect(
        visible(deck(), NOW).map((c) => c.key),
        action.kind,
      ).toEqual(['next:1']);
      expect(front(deck(), NOW)?.key).toBe('next:1');
    }
  });

  it('keeps the busy mark until the action ends, then the card goes', async () => {
    let release: (outcome: Outcome) => void = () => undefined;
    const custom: Readonly<Record<string, Custom>> = {
      'demo.ok': () => new Promise<Outcome>((resolve) => (release = resolve)),
    };
    const first = choice('go', { kind: 'custom', name: 'demo.ok', params: {} });
    const { host, deck } = world(seeded([first]), { custom });
    const running = press(host, first.key, 'go');
    await flush();
    expect(isBusy(deck(), first.key, 'go')).toBe(true);
    expect(visible(deck(), NOW)).toHaveLength(1);
    release({});
    await running;
    expect(visible(deck(), NOW)).toEqual([]);
  });

  it('keepOpen leaves the card', async () => {
    const first = choice('go', { kind: 'pane', tab: 'run', keepOpen: true });
    const { host, deck } = world(seeded([first]));
    await press(host, first.key, 'go');
    expect(visible(deck(), NOW)).toHaveLength(1);
  });

  it('expand, copy and the queue arrows leave the card', async () => {
    const first = choice('copy', { kind: 'copy', value: safe('e-1') });
    const withMore = { ...first, buttons: [...first.buttons, button('more', { kind: 'expand' })] };
    const { host, deck } = world(seeded([withMore, next]));
    await press(host, withMore.key, 'copy');
    await press(host, withMore.key, 'more');
    await press(host, withMore.key, '@next');
    await press(host, withMore.key, '@prev');
    expect(visible(deck(), NOW).map((c) => c.key)).toEqual([withMore.key, 'next:1']);
  });

  it('leaves the card with the error when the action fails', async () => {
    const first = choice('go', { kind: 'custom', name: 'demo.bad', params: {} });
    const custom: Readonly<Record<string, Custom>> = {
      'demo.bad': () => Promise.reject(new Error('target unreachable')),
    };
    const { host, seen, deck } = world(seeded([first]), { custom });
    expect(await press(host, first.key, 'go')).toBe('failed');
    expect(visible(deck(), NOW)).toHaveLength(1);
    expect(seen.toasts).toEqual(['Failed: target unreachable']);
  });

  it('leaves a card the function answered with a changed card (the answer is the update)', async () => {
    const first = choice('go', { kind: 'custom', name: 'demo.up', params: {} });
    const custom: Readonly<Record<string, Custom>> = {
      'demo.up': (_p, c) => Promise.resolve({ card: { ...c.card, title: safe('Updated') } }),
    };
    const { host, deck } = world(seeded([first]), { custom });
    await press(host, first.key, 'go');
    expect(deck().cards[0]?.title).toBe('Updated');
  });
});

describe('press: the journal', () => {
  it('records every press, the refused ones too, with the card, the button and the kind', async () => {
    const one = cardWith([
      button('go', { kind: 'pane', tab: 'run', keepOpen: true }),
      button('off', { kind: 'pane', tab: 'run' }, { disabled: { reason: safe('no') } }),
    ]);
    const { host, deck } = world(seeded([one]));
    await press(host, one.key, 'go');
    await press(host, one.key, 'off');
    await press(host, one.key, '@more');
    const lines = deck().log;
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('end:e-1/go: pane → ok');
    expect(lines[1]).toBe('end:e-1/off: pane → refused (disabled)');
    expect(lines[2]).toBe('end:e-1/@more: builtin → ok');
  });

  it('is an empty log on a deck nobody pressed in', () => {
    expect(EMPTY_DECK.log).toEqual([]);
  });
});
