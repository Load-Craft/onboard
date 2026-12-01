// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The life cycle of the cards of the component: the same key updates the card instead of adding
// one, priority and pinned order the queue, an expired card goes (a pinned one stays), a snoozed one
// is hidden until its time, a closed key never comes back, and ‹ 1/3 › walks the visible cards.
import { describe, expect, it } from 'vitest';

import {
  EMPTY_DECK,
  MAX_CARDS,
  MAX_LOG,
  clearBusy,
  dismiss,
  expire,
  front,
  isBusy,
  isExpanded,
  markBusy,
  mergeKeys,
  navigate,
  position,
  record,
  reviveDeck,
  same,
  seeded,
  snooze,
  syncLive,
  syncPrefix,
  toggleExpanded,
  upsert,
  visible,
  withClosed,
  type Deck,
} from '../src/card/deck.js';
import { safe } from '../src/card/safe.js';
import type { CardRole, CardSpec } from '../src/card/types.js';

const NOW = 1_000_000;

function card(key: string, over: Partial<CardSpec> = {}, role: CardRole = 'info'): CardSpec {
  return {
    key,
    role,
    title: safe(`Card ${key}`),
    body: [],
    buttons: [],
    ...over,
  };
}

const keys = (deck: Deck, now = NOW): string[] => visible(deck, now).map((item) => item.key);

describe('upsert', () => {
  it('adds a card with a new key', () => {
    expect(keys(upsert(EMPTY_DECK, card('a')))).toEqual(['a']);
  });

  it('updates the card with the same key instead of adding one', () => {
    const first = upsert(EMPTY_DECK, card('a'));
    const second = upsert(first, card('a', { title: safe('Changed') }));
    expect(second.cards).toHaveLength(1);
    expect(second.cards[0]?.title).toBe('Changed');
  });

  it('keeps what the person did to the card: expanded and in front', () => {
    let deck = seeded([card('a'), card('b')]);
    deck = navigate(deck, NOW, 1);
    deck = toggleExpanded(deck, 'b');
    deck = upsert(deck, card('b', { title: safe('News') }));
    expect(front(deck, NOW)?.key).toBe('b');
    expect(isExpanded(deck, 'b')).toBe(true);
  });

  it('orders by priority (lower first), a card of one priority behind the earlier ones', () => {
    const deck = seeded([
      card('news', { priority: 4 }),
      card('first', { priority: 1 }),
      card('second', { priority: 1 }),
      card('fix', { priority: 2 }),
    ]);
    expect(keys(deck)).toEqual(['first', 'second', 'fix', 'news']);
  });

  it('takes the priority of the role when the card has none', () => {
    const deck = seeded([card('ok', {}, 'success'), card('bad', {}, 'failure')]);
    expect(keys(deck)).toEqual(['bad', 'ok']);
  });

  it('re-orders a card whose priority changed with its update', () => {
    const deck = upsert(
      seeded([card('a', { priority: 1 }), card('b', { priority: 2 })]),
      card('b', { priority: 0 }),
    );
    expect(keys(deck)).toEqual(['b', 'a']);
  });

  it('puts a pinned card before the rest, whatever its priority', () => {
    const deck = seeded([
      card('urgent', { priority: 1 }),
      card('pin', { priority: 4, pinned: true }),
    ]);
    expect(keys(deck)).toEqual(['pin', 'urgent']);
  });

  it('holds at most MAX_CARDS: a card that is not more urgent than the last is dropped', () => {
    const full = seeded(
      Array.from({ length: MAX_CARDS }, (_, i) => card(`c${String(i)}`, { priority: 2 })),
    );
    expect(full.cards).toHaveLength(MAX_CARDS);
    expect(upsert(full, card('late', { priority: 2 })).cards).toHaveLength(MAX_CARDS);
    expect(keys(upsert(full, card('late', { priority: 2 })))).not.toContain('late');
    const urgent = upsert(full, card('now', { priority: 1 }));
    expect(urgent.cards).toHaveLength(MAX_CARDS);
    expect(keys(urgent)[0]).toBe('now');
  });
});

describe('expiry and snooze', () => {
  it('drops a card past its time from what is visible, and keeps a pinned one', () => {
    const deck = seeded([
      card('gone', { expiresAt: NOW - 1 }),
      card('later', { expiresAt: NOW + 1 }),
      card('pin', { expiresAt: NOW - 1, pinned: true }),
    ]);
    expect(keys(deck)).toEqual(['pin', 'later']);
    expect(keys(deck, NOW + 2)).toEqual(['pin']);
  });

  it('hides a snoozed card until its time, then shows it again', () => {
    const deck = snooze(seeded([card('a'), card('b')]), 'a', 10, NOW);
    expect(keys(deck)).toEqual(['b']);
    expect(keys(deck, NOW + 10 * 60_000 - 1)).toEqual(['b']);
    expect(keys(deck, NOW + 10 * 60_000)).toEqual(['a', 'b']);
  });

  it('snoozing a card twice moves its time, it does not pile up', () => {
    const deck = snooze(snooze(seeded([card('a')]), 'a', 1, NOW), 'a', 5, NOW);
    expect(deck.snoozed).toHaveLength(1);
    expect(keys(deck, NOW + 2 * 60_000)).toEqual([]);
  });
});

describe('dismiss', () => {
  it('removes the card and remembers its key: the same matter does not come back', () => {
    const deck = dismiss(seeded([card('a'), card('b')]), 'a');
    expect(keys(deck)).toEqual(['b']);
    expect(keys(upsert(deck, card('a')))).toEqual(['b']);
  });

  it('is a no-op for a key that is not queued', () => {
    const deck = seeded([card('a')]);
    expect(dismiss(deck, 'zzz')).toBe(deck);
  });
});

describe('the queue and its navigation', () => {
  const three = seeded([
    card('a', { priority: 1 }),
    card('b', { priority: 2 }),
    card('c', { priority: 3 }),
  ]);

  it('shows the first card and says where it stands', () => {
    expect(front(three, NOW)?.key).toBe('a');
    expect(position(three, NOW)).toEqual({ index: 0, total: 3 });
  });

  it('walks forward and back and wraps at both ends', () => {
    const next = navigate(three, NOW, 1);
    expect(front(next, NOW)?.key).toBe('b');
    expect(position(next, NOW)).toEqual({ index: 1, total: 3 });
    expect(front(navigate(navigate(next, NOW, 1), NOW, 1), NOW)?.key).toBe('a');
    expect(front(navigate(three, NOW, -1), NOW)?.key).toBe('c');
  });

  it('stays on its card by key when a more urgent one arrives', () => {
    const onB = navigate(three, NOW, 1);
    const more = upsert(onB, card('z', { priority: 0 }));
    expect(front(more, NOW)?.key).toBe('b');
    expect(position(more, NOW)).toEqual({ index: 2, total: 4 });
  });

  it('falls to the first card when the one in front goes', () => {
    const gone = dismiss(navigate(three, NOW, 1), 'b');
    expect(front(gone, NOW)?.key).toBe('a');
    expect(position(gone, NOW).total).toBe(2);
  });

  it('has no front and a zero total on an empty deck', () => {
    expect(front(EMPTY_DECK, NOW)).toBeUndefined();
    expect(position(EMPTY_DECK, NOW)).toEqual({ index: 0, total: 0 });
    expect(navigate(EMPTY_DECK, NOW, 1)).toEqual(EMPTY_DECK);
  });
});

describe('busy, expanded and the log', () => {
  it('marks a button busy and clears it, per card and button', () => {
    const deck = markBusy(seeded([card('a')]), 'a', 'go');
    expect(isBusy(deck, 'a', 'go')).toBe(true);
    expect(isBusy(deck, 'a', 'other')).toBe(false);
    expect(isBusy(deck, 'b', 'go')).toBe(false);
    expect(isBusy(clearBusy(deck, 'a', 'go'), 'a', 'go')).toBe(false);
  });

  it('toggles expanded', () => {
    const open = toggleExpanded(seeded([card('a')]), 'a');
    expect(isExpanded(open, 'a')).toBe(true);
    expect(isExpanded(toggleExpanded(open, 'a'), 'a')).toBe(false);
  });

  it('keeps the last MAX_LOG lines, the newest last', () => {
    let deck: Deck = EMPTY_DECK;
    for (let i = 0; i < MAX_LOG + 3; i += 1) deck = record(deck, `line ${String(i)}`);
    expect(deck.log).toHaveLength(MAX_LOG);
    expect(deck.log.at(-1)).toBe(`line ${String(MAX_LOG + 2)}`);
    expect(deck.log[0]).toBe('line 3');
  });

  it('is plain data: a round trip through JSON gives the same deck', () => {
    const deck = record(
      markBusy(snooze(seeded([card('a'), card('b')]), 'a', 3, NOW), 'b', 'x'),
      'hi',
    );
    expect(JSON.parse(JSON.stringify(deck)) as unknown).toEqual(deck);
  });
});

describe('a deck that comes back from storage', () => {
  const stored = (): Deck =>
    record(
      markBusy(
        snooze(
          toggleExpanded(seeded([card('a', { priority: 1 }), card('b', { priority: 2 })]), 'b'),
          'a',
          3,
          NOW,
        ),
        'b',
        'x',
      ),
      'a line',
    );

  it('is the same deck after a round trip through JSON (a mod that reloaded)', () => {
    const deck = dismiss({ ...stored(), at: 'b' }, 'a');
    expect(reviveDeck(JSON.parse(JSON.stringify(deck)) as unknown)).toEqual(deck);
  });

  it('keeps its cards, what was opened, hidden and written, and what runs', () => {
    const revived = reviveDeck(JSON.parse(JSON.stringify(stored())) as unknown);
    expect(revived.cards.map((item) => item.key)).toEqual(['a', 'b']);
    expect(isExpanded(revived, 'b')).toBe(true);
    expect(revived.snoozed).toHaveLength(1);
    expect(revived.log).toEqual(['a line']);
  });

  it('drops a card that is not a card and makes a deck of nothing from what is not a deck', () => {
    const junk = {
      ...stored(),
      cards: [...stored().cards, { key: 'x', role: 'purple' }, 7],
    };
    expect(reviveDeck(junk).cards.map((item) => item.key)).toEqual(['a', 'b']);
    expect(reviveDeck(null)).toEqual(EMPTY_DECK);
    expect(reviveDeck('deck')).toEqual(EMPTY_DECK);
    expect(reviveDeck({ cards: 5, log: 'x' })).toEqual(EMPTY_DECK);
  });

  it('sieves the text of every card and of the journal again', () => {
    const raw = JSON.parse(JSON.stringify(stored())) as {
      cards: { title: string }[];
      log: string[];
    };
    raw.cards[0] = { ...raw.cards[0], title: 'Bad\ntitle\u001b[31m' };
    raw.log = ['line\nbreak'];
    const revived = reviveDeck(raw);
    expect(revived.cards[0]?.title).toBe('Bad title');
    expect(revived.log).toEqual(['line break']);
  });
});

describe('the facts of the server and the keys of other sessions (the mod)', () => {
  it('syncPrefix: a card whose fact is gone leaves (not as closed), a new one joins, a closed one does not', () => {
    let deck = seeded([card('docs:1'), card('end:x')]);
    deck = dismiss(upsert(deck, card('docs:old')), 'docs:old');
    deck = syncPrefix(deck, 'docs:', [card('docs:2'), card('docs:old')]);
    expect(keys(deck)).toEqual(['end:x', 'docs:2']);
    expect(deck.closed).toEqual(['docs:old']);
  });

  it('syncPrefix: a card that is there stays as it was (its time does not move), the same deck back', () => {
    const deck = seeded([card('check:a', { expiresAt: NOW + 10 })]);
    expect(syncPrefix(deck, 'check:', [card('check:a', { expiresAt: NOW + 99 })])).toBe(deck);
  });

  it('syncLive: the same key is updated in place (position, the open card and the front stay), the same deck back when nothing changed', () => {
    const run = card('check:a', { priority: 3, title: safe('run') });
    let deck = seeded([card('end:x', { priority: 2 }), run]);
    deck = { ...deck, at: 'check:a', expanded: ['check:a'] };
    const repairing = card('check:a', {
      priority: 2,
      title: safe('repair 1'),
      role: 'warning',
    });
    const next = syncLive(deck, 'check:', [repairing], NOW);
    expect(next.cards.map((item) => item.title)).toEqual([safe('Card end:x'), safe('repair 1')]);
    expect(next.at).toBe('check:a');
    expect(next.expanded).toEqual(['check:a']);
    expect(syncLive(next, 'check:', [repairing], NOW)).toBe(next);
    // The same card, a priority more urgent: it moves up the queue, still one card.
    const failed = syncLive(next, 'check:', [{ ...repairing, priority: 1 }], NOW);
    expect(failed.cards.map((item) => item.key)).toEqual(['check:a', 'end:x']);
  });

  it('syncLive: two rounds of a repair are one card changed, not two', () => {
    let deck = syncLive(EMPTY_DECK, 'check:', [card('check:a', { title: safe('round 1') })], NOW);
    deck = syncLive(deck, 'check:', [card('check:a', { title: safe('round 2') })], NOW);
    expect(deck.cards).toHaveLength(1);
    expect(deck.cards[0]?.title).toBe('round 2');
  });

  it('syncLive: the end replaces the run (not closed, the front goes with it); a hidden run does not hide the end', () => {
    let deck = seeded([card('check:a', { priority: 3 }), card('docs:1', { priority: 2 })]);
    deck = { ...deck, at: 'check:a' };
    const ended = syncLive(deck, 'check:', [card('check:a:end', { priority: 1 })], NOW);
    expect(ended.cards.map((item) => item.key)).toEqual(['check:a:end', 'docs:1']);
    expect(ended.at).toBe('check:a:end');
    expect(ended.closed).toEqual([]);
    const hidden = dismiss(deck, 'check:a');
    const later = syncLive(hidden, 'check:', [card('check:a:end')], NOW);
    expect(later.cards.map((item) => item.key)).toContain('check:a:end');
    // Somebody who walked to another card is not moved.
    const away = syncLive({ ...deck, at: 'docs:1' }, 'check:', [card('check:a:end')], NOW);
    expect(away.at).toBe('docs:1');
  });

  it('syncLive: a view that is gone takes its card away, a closed key does not come back, other cards are not touched', () => {
    const deck = seeded([card('check:a'), card('end:x')]);
    expect(keys(syncLive(deck, 'check:', [], NOW))).toEqual(['end:x']);
    const closed = dismiss(deck, 'check:a');
    expect(syncLive(closed, 'check:', [card('check:a')], NOW)).toBe(closed);
  });

  it('syncLive: a card of the queue is behind a test that runs (priority 0, pinned) and before a profile fact', () => {
    const live = card('run-live:t', { pinned: true, priority: 0 });
    let deck = seeded([live, card('profile:p', { priority: 5 })]);
    deck = syncLive(deck, 'check:', [card('check:a', { priority: 3 })], NOW);
    expect(keys(deck)).toEqual(['run-live:t', 'check:a', 'profile:p']);
    deck = syncLive(deck, 'check:', [card('check:a:end', { priority: 1 })], NOW);
    expect(keys(deck)).toEqual(['run-live:t', 'check:a:end', 'profile:p']);
  });

  it('expire: a card past its time leaves for good, a pinned one stays, and a stale snooze is forgotten', () => {
    let deck = seeded([
      card('a', { expiresAt: NOW - 1 }),
      card('b', { expiresAt: NOW - 1, pinned: true }),
      card('c'),
    ]);
    deck = snooze(deck, 'c', 1, NOW - 120_000);
    const after = expire(deck, NOW);
    expect(after.cards.map((item) => item.key)).toEqual(['b', 'c']);
    expect(after.snoozed).toEqual([]);
    expect(after.closed).toEqual([]);
    expect(expire(after, NOW)).toBe(after);
  });

  it('withClosed: keys closed in another session close the card here, nothing else changes', () => {
    const deck = seeded([card('a'), card('b')]);
    const merged = withClosed(deck, ['a', 'older']);
    expect(keys(merged)).toEqual(['b']);
    expect(merged.closed).toEqual(['a', 'older']);
    expect(withClosed(merged, ['a'])).toBe(merged);
  });

  it('mergeKeys: two sessions together, the newest last, a bad store is no store', () => {
    expect(mergeKeys(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(mergeKeys('nope', ['x'])).toEqual(['x']);
    expect(mergeKeys([1, 'a', null], [])).toEqual(['a']);
  });

  it('same: equal data is the same deck, so an unchanged poll writes nothing', () => {
    const deck = seeded([card('a')]);
    expect(same(deck, JSON.parse(JSON.stringify(deck)) as Deck)).toBe(true);
    expect(same(deck, upsert(deck, card('b')))).toBe(false);
  });
});
