// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
// K1, the card of a test that runs (`run-live:<handle>`): made from one reading of the poll and the
// series of the requests per second, pinned in front of the deck, replaced by K2 when the test ends.
// Pure makers and pure deck functions; the hooks are in mod/tests/live.test.ts.
import { describe, expect, it } from 'vitest';

import { cardEn, cardPl } from '../../mcp/src/render/i18n/card.js';
import { contextOf } from '../src/card/context.js';
import {
  front,
  position,
  replaceCard,
  reviveDeck,
  seeded,
  upsert,
  dismiss,
  EMPTY_DECK,
  visible,
} from '../src/card/deck.js';
import { layoutLines } from '../src/card/layout.js';
import { LIMIT } from '../src/card/safe.js';
import { liveCard, resultCard, cardQuestion } from '../src/card/specs.js';
import type { CardSpec } from '../src/card/types.js';
import { componentTree } from '../src/card/view.js';
import type { OperationSnapshot } from '../src/view/status.js';

const NOW = 1_700_000_000_000;
const UUID = '3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const HANDLE = `test_run:${UUID}`;
const LIVE_KEY = `run-live:${HANDLE}`;
const CANARY = 'CANARY-SECRET-7f3a';
const LIVE_URL = `https://app.example.test/projects/5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61/gatling/executions/${UUID}/live`;

const ctx = { locale: 'en', now: NOW } as const;
const pl = { locale: 'pl', now: NOW } as const;

/** What a test overrides of a reading: `undefined` takes the field away. */
type Over = { -readonly [K in keyof OperationSnapshot]?: OperationSnapshot[K] | undefined };

const running = (over: Over = {}): OperationSnapshot => {
  const made: Record<string, unknown> = {
    operation: HANDLE,
    kind: 'test_run',
    phase: 'running',
    elapsed_s: 405,
    load_elapsed_s: 400,
    planned_s: 600,
    live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
    target: { kind: 'scenario', name: 'Guest checkout' },
    environment: { name: 'qa', protected: true },
    run: 'e-3f9a12c4',
    live_url: LIVE_URL,
    ...over,
  };
  for (const [name, value] of Object.entries(made)) if (value === undefined) delete made[name];
  return made as unknown as OperationSnapshot;
};

const SERIES = [120, 340, 500, 640, 690, 712, 700];

const drawn = (
  card: CardSpec | undefined,
  width = 77,
  locale: 'pl' | 'en' = 'en',
  surface = 'terminal',
): string => {
  if (card === undefined) return '';
  const base = { locale, width, surface, place: 'band', now: NOW } as const;
  return layoutLines(componentTree(card, contextOf(seeded([card]), card, base)), width).join('\n');
};

describe('K1: the card of a test that runs', () => {
  it('is pinned in front, keyed by the operation, with no expiry of its own', () => {
    const card = liveCard(running(), SERIES, ctx);
    expect(card?.key).toBe(LIVE_KEY);
    expect(card?.role).toBe('info');
    expect(card?.pinned).toBe(true);
    expect(card?.priority).toBe(0);
    expect(card?.expiresAt).toBeUndefined();
    expect(card?.title).toBe('Test running');
  });

  it('is made for a running test only: not for a finished one, not for another kind', () => {
    expect(liveCard(running({ phase: 'completed' }), SERIES, ctx)).toBeUndefined();
    expect(liveCard(running({ phase: 'cancelled' }), SERIES, ctx)).toBeUndefined();
    expect(liveCard(running({ phase: 'failed' }), SERIES, ctx)).toBeUndefined();
    expect(
      liveCard(running({ kind: 'flow_generation', operation: `flow_generation:${UUID}` }), [], ctx),
    ).toBeUndefined();
  });

  it('tells the target and environment from the reading, the run handle, and the time left', () => {
    const card = liveCard(running(), SERIES, ctx);
    expect(card?.meta?.context).toEqual(['Guest checkout', 'qa']);
    expect(card?.meta?.protectedEnv).toBe(true);
    expect(card?.meta?.id?.text).toBe('e-3f9a12c4');
    expect(card?.meta?.count).toBe('3:20 left');
    const text = drawn(card);
    expect(text).toContain('Test running');
    expect(text).toContain('3:20 left');
    expect(text).toContain('Guest checkout · qa ⚠ protected');
    expect(text).toContain('e-3f9a12c4');
  });

  it('says the same in Polish', () => {
    const card = liveCard(running(), SERIES, pl);
    expect(card?.title).toBe('Test trwa');
    expect(card?.meta?.count).toBe('zostało 3:20');
    const text = drawn(card, 77, 'pl');
    expect(text).toContain('żądań/s');
    expect(text).toContain('Wyniki na żywo ↗');
    expect(text).toContain('[ Zatrzymaj test ]');
    expect(text).toContain('[ Ukryj ]');
  });

  it('without the time of the run says how long ago it started (a card never invents a time left)', () => {
    const card = liveCard(
      running({ planned_s: undefined, load_elapsed_s: undefined, elapsed_s: 420 }),
      [],
      ctx,
    );
    expect(card?.meta?.count).toBeUndefined();
    expect(card?.meta?.at).toBe(NOW - 420_000);
    expect(card?.meta?.atLabel).toBe('start');
    expect(drawn(card)).toContain('started 7 min ago');
  });

  it('draws the bar with done and planned, the chips, and the chart with its top and the link', () => {
    const card = liveCard(running(), SERIES, ctx);
    const progress = card?.body.find((block) => block.kind === 'progress');
    expect(progress).toMatchObject({ kind: 'progress', right: '6:40 / 10:00' });
    expect(progress?.kind === 'progress' ? progress.fraction : undefined).toBeCloseTo(2 / 3, 5);
    const stats = card?.body.find((block) => block.kind === 'stats');
    expect(stats?.kind === 'stats' ? stats.chips.map((chip) => chip.value.value) : []).toEqual([
      690, 910, 0.6,
    ]);
    const spark = card?.body.find((block) => block.kind === 'spark');
    expect(spark).toMatchObject({
      kind: 'spark',
      series: SERIES,
      label: 'requests/s',
      note: 'max 712/s',
      link: 'Live results ↗',
    });
    const text = drawn(card);
    expect(text).toContain('67%');
    expect(text).toContain('6:40 / 10:00');
    expect(text).toContain('≈910 ms');
    expect(text).toMatch(/[▁▂▃▄▅▆▇█]{7}/u);
    expect(text).toContain('max 712/s');
    expect(text).toContain('Live results ↗');
  });

  it('keeps the link text only: the address is never part of the card', () => {
    const card = liveCard(running(), SERIES, ctx);
    const withoutKey = JSON.stringify({ ...card, key: '' });
    expect(withoutKey).not.toContain('https://');
    expect(withoutKey).not.toContain('gatling/executions');
  });

  it('shows a link only for an address of a live view (https, an execution of a project)', () => {
    for (const bad of [
      'http://app.example.test/projects/x/gatling/executions/y/live',
      'https://evil.example.test/login',
      'javascript:alert(1)',
      `https://user@app.example.test/projects/5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61/gatling/executions/${UUID}/live`,
    ]) {
      const card = liveCard(running({ live_url: bad }), SERIES, ctx);
      expect(drawn(card)).not.toContain('Live results');
    }
    expect(drawn(liveCard(running({ live_url: undefined }), SERIES, ctx))).not.toContain(
      'Live results',
    );
  });

  it('while it builds: the title says so, the bar has no fraction, and there is a line instead of numbers', () => {
    const card = liveCard(
      running({
        phase: 'building',
        elapsed_s: 42,
        load_elapsed_s: undefined,
        live: undefined,
        run: undefined,
        live_url: undefined,
      }),
      [],
      ctx,
    );
    expect(card?.title).toBe('Test is building');
    const progress = card?.body.find((block) => block.kind === 'progress');
    expect(progress?.kind === 'progress' ? progress.fraction : 'x').toBeUndefined();
    const text = drawn(card);
    expect(text).toContain('0:42');
    expect(text).toContain('Numbers show once the load starts.');
    expect(card?.meta?.id?.text).toBe('e-3f9a12c4');
  });

  it('with fewer than two samples draws no chart, with many keeps the newest forty', () => {
    expect(
      liveCard(running(), [100], ctx)?.body.some(
        (block) => block.kind === 'spark' && block.series.length > 1,
      ),
    ).toBe(false);
    const many = Array.from({ length: 200 }, (_, i) => i + 1);
    const card = liveCard(running(), many, ctx);
    const spark = card?.body.find((block) => block.kind === 'spark');
    expect(spark?.kind === 'spark' ? spark.series : []).toEqual(many.slice(-40));
  });

  it('a request of the user makes it a warning with the words of the server cut short', () => {
    const card = liveCard(
      running({ needs_user: `Open ${'the dashboard '.repeat(30)}` }),
      SERIES,
      ctx,
    );
    expect(card?.role).toBe('warning');
    const details = card?.body.find((block) => block.kind === 'details');
    const summary = details?.kind === 'details' ? details.summary : '';
    expect(summary).toContain('Waiting for you: Open the dashboard');
    expect([...summary].length).toBeLessThanOrEqual(LIMIT.summary);
  });

  it('without the fields of the target it still draws, and takes no environment from anywhere else', () => {
    const card = liveCard(
      running({ target: undefined, environment: undefined, run: undefined, live_url: undefined }),
      SERIES,
      ctx,
    );
    expect(card?.meta?.context ?? []).toEqual([]);
    expect(card?.meta?.protectedEnv).toBeUndefined();
    expect(card?.meta?.id?.text).toBe('e-3f9a12c4');
    expect(drawn(card)).toContain('Test running');
  });

  it('masks the names the server sent and cuts them to one line', () => {
    const card = liveCard(
      running({
        target: { kind: 'scenario', name: `Checkout token=${CANARY}\nsecond line` },
        environment: { name: `qa password=${CANARY}`, protected: false },
      }),
      SERIES,
      ctx,
    );
    expect(JSON.stringify(card)).not.toContain(CANARY);
    expect(JSON.stringify(card)).not.toContain('\\n');
    expect(drawn(card)).not.toContain(CANARY);
  });

  it('has two buttons: stop (danger, asks first, stays) and hide (closes this card only)', () => {
    const card = liveCard(running(), SERIES, ctx);
    expect(card?.buttons.map((button) => button.id)).toEqual(['stop', 'hide']);
    const [stop, hide] = card?.buttons ?? [];
    expect(stop?.tone).toBe('danger');
    expect(stop?.action).toEqual({
      kind: 'custom',
      name: 'run.stop',
      params: { operation: HANDLE },
      keepOpen: true,
    });
    expect(stop?.disabled).toBeUndefined();
    expect(hide?.action).toEqual({ kind: 'dismiss' });
    expect(hide?.rank).toBe('closing');
    // Nothing in the card is a question for Claude: stopping goes through the consent of the cancel call.
    expect(JSON.stringify(card)).not.toContain('"kind":"ask"');
  });

  it('survives a trip through the state: the deck revives it as it was', () => {
    const card = liveCard(running(), SERIES, ctx);
    if (card === undefined) throw new Error('no card');
    const revived = reviveDeck(JSON.parse(JSON.stringify(seeded([card]))));
    expect(revived.cards).toEqual([card]);
  });

  it('has a string for every key in both languages', () => {
    const keys = Object.keys(cardEn).filter((key) => key.startsWith('card.live.'));
    expect(keys.length).toBeGreaterThan(5);
    expect(Object.keys(cardPl).sort()).toEqual(Object.keys(cardEn).sort());
  });

  it('the question for Claude of no other card names this operation', () => {
    expect(cardQuestion(`Stop the test "${HANDLE}"`)).toBeUndefined();
  });
});

describe('K1 at the widths of the band', () => {
  it('fits 77 columns', () => {
    for (const line of drawn(liveCard(running(), SERIES, ctx), 77).split('\n')) {
      expect([...line].length).toBeLessThanOrEqual(77);
    }
  });

  it('at 50 columns (the narrowest frame) it keeps the bar, the figures, the chart, the link and both buttons', () => {
    const text = drawn(liveCard(running(), SERIES, pl), 50, 'pl');
    for (const line of text.split('\n')) expect([...line].length).toBeLessThanOrEqual(50);
    expect(text).toContain('Test trwa');
    expect(text).toContain('67%');
    expect(text).toContain('6:40 / 10:00');
    expect(text).toContain('żądań/s 690');
    expect(text).toContain('maks. 712/s');
    expect(text).toContain('Wyniki na żywo ↗');
    expect(text).toContain('[ Zatrzymaj test ]');
    expect(text).toContain('[ Ukryj ]');
  });

  it('opened at 40 columns ("more") it is the whole card in 40 columns, both buttons on it', () => {
    const card = liveCard(running(), SERIES, pl);
    if (card === undefined) throw new Error('no card');
    const open = { ...seeded([card]), expanded: [card.key] };
    const base = { locale: 'pl', width: 40, surface: 'terminal', place: 'band', now: NOW } as const;
    const text = layoutLines(componentTree(card, contextOf(open, card, base)), 40).join('\n');
    for (const line of text.split('\n')) expect([...line].length).toBeLessThanOrEqual(40);
    expect(text).toContain('[ Zatrzymaj test ]');
    expect(text).toContain('[ Ukryj ]');
    expect(text).toContain('67%');
  });

  it('under 50 columns it is one row with the title, the percent and the rate, and "more" opens it', () => {
    const card = liveCard(running(), SERIES, pl);
    const text = drawn(card, 40, 'pl');
    expect(text.split('\n')).toHaveLength(1);
    expect([...text].length).toBeLessThanOrEqual(40);
    expect(text).toContain('Test trwa');
    expect(text).toContain('67%');
    expect(text).toContain('690');
    expect(text).toContain('więcej');
  });

  it('in VS Code it is the compact row too, whatever the width', () => {
    const text = drawn(liveCard(running(), SERIES, ctx), 100, 'en', 'vscode');
    expect(text.split('\n')).toHaveLength(1);
    expect(text).toContain('Test running');
  });
});

describe('the deck: K1 in front, K2 in its place', () => {
  const live = (over: Over = {}): CardSpec => {
    const card = liveCard(running(over), SERIES, ctx);
    if (card === undefined) throw new Error('no card');
    return card;
  };
  const other = (key: string, priority: number): CardSpec => ({
    key,
    role: 'warning',
    title: key as never,
    body: [],
    buttons: [],
    priority,
  });
  const end = (): CardSpec => {
    const card = resultCard(running({ phase: 'completed' }), { state: 'checking' }, ctx);
    if (card === undefined) throw new Error('no card');
    return card;
  };

  it('a pinned card comes before every priority, and keeps its place when it is updated', () => {
    let deck = seeded([other('a', 1), other('b', 2)]);
    deck = upsert(deck, live());
    expect(front(deck, NOW)?.key).toBe(LIVE_KEY);
    const again = upsert(deck, live({ elapsed_s: 410, load_elapsed_s: 405 }));
    expect(again.cards.map((card) => card.key)).toEqual(deck.cards.map((card) => card.key));
    expect(position(again, NOW)).toEqual({ index: 0, total: 3 });
  });

  it('a card that is pinned and new takes the front even when the person looked at another', () => {
    const deck = { ...seeded([other('a', 1)]), at: 'a' };
    const next = upsert(deck, live(), { front: true });
    expect(front(next, NOW)?.key).toBe(LIVE_KEY);
  });

  it('a card that is already there is not moved to the front again by an update', () => {
    const base = upsert({ ...seeded([other('a', 1)]), at: 'a' }, live(), { front: true });
    const walked = { ...base, at: 'a' };
    expect(front(upsert(walked, live({ elapsed_s: 410 }), { front: true }), NOW)?.key).toBe('a');
  });

  it('a hidden card stays hidden and does not come back with the next reading', () => {
    const hidden = dismiss(upsert(EMPTY_DECK, live()), LIVE_KEY);
    expect(hidden.cards).toEqual([]);
    expect(upsert(hidden, live({ elapsed_s: 410 }), { front: true }).cards).toEqual([]);
  });

  it('K2 takes the place of K1: K1 leaves (it is not closed for good) and K2 is in front where K1 was', () => {
    const deck = upsert(seeded([other('a', 1)]), live(), { front: true });
    const next = replaceCard(deck, LIVE_KEY, end(), NOW);
    expect(next.cards.map((card) => card.key)).toEqual(['a', `run-end:${HANDLE}`]);
    expect(front(next, NOW)?.key).toBe(`run-end:${HANDLE}`);
    expect(next.closed).not.toContain(LIVE_KEY);
    expect(visible(next, NOW).some((card) => card.key === LIVE_KEY)).toBe(false);
  });

  it('K2 does not take the front from a card the person walked to', () => {
    const deck = { ...upsert(seeded([other('a', 1)]), live(), { front: true }) };
    const walked = { ...deck, at: 'a' };
    const next = replaceCard(walked, LIVE_KEY, end(), NOW);
    expect(front(next, NOW)?.key).toBe('a');
    expect(next.cards.some((card) => card.key === `run-end:${HANDLE}`)).toBe(true);
  });

  it('when K1 was hidden K2 still comes; when K2 is there or closed only K1 leaves', () => {
    const hidden = dismiss(upsert(EMPTY_DECK, live()), LIVE_KEY);
    expect(replaceCard(hidden, LIVE_KEY, end(), NOW).cards.map((c) => c.key)).toEqual([
      `run-end:${HANDLE}`,
    ]);
    const closedEnd = dismiss(upsert(upsert(EMPTY_DECK, live()), end()), `run-end:${HANDLE}`);
    const left = replaceCard(closedEnd, LIVE_KEY, end(), NOW);
    expect(left.cards).toEqual([]);
    expect(left.closed).toContain(`run-end:${HANDLE}`);
  });
});
