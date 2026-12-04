// The consent cards kept in the cache section `drafts` (src/consent/confirmCard.ts): over a real state cache
// and file, no mock of it. Cards issued at the same time by calls of one tool do not lose each other (the
// list is read and written in one write), a card is valid for its time to live, the sixth card of a scope
// pushes out the oldest, and the cards of another project or tool are not seen.

import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CARD_TTL_MINUTES,
  CARDS_KEPT,
  currentCard,
  discardCard,
  issueCard,
  redeemCard,
} from '../src/consent/confirmCard.js';
import { createLogger } from '../src/log.js';
import { createStateCache } from '../src/workspace/cache.js';
import { noopSecretScope } from './helpers/scope.js';

let root: string;
let now: number;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lc-cards-')));
  now = Date.parse('2026-11-29T12:00:00Z');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The context of one call: every call has a cache of its own over the same file. */
function call() {
  const logger = createLogger({ level: 'error', sink: () => undefined });
  const state = createStateCache(root, {
    logger,
    secrets: noopSecretScope(),
    clock: { now: () => now },
  });
  return { state, clock: { now: () => now, sleep: () => Promise.resolve() } };
}

const SCOPE = 'data_regenerate_column';
const PROJECT = 'p-1';
const frozen = (column: string) => ({ args: `args-${column}`, facts: `facts-${column}` });

describe('consent cards kept in the state file', () => {
  it('two cards of one tool issued at the same time by two calls are both kept', async () => {
    const tokens = await Promise.all([
      issueCard(call(), SCOPE, PROJECT, frozen('a')),
      issueCard(call(), SCOPE, PROJECT, frozen('b')),
    ]);
    expect(new Set(tokens).size).toBe(2);
    const reader = call();
    expect(currentCard(reader, SCOPE, PROJECT, frozen('a'))).toMatchObject({
      ok: true,
      token: tokens[0],
    });
    expect(currentCard(reader, SCOPE, PROJECT, frozen('b'))).toMatchObject({
      ok: true,
      token: tokens[1],
    });
  });

  it('many cards issued together keep every one, up to the limit', async () => {
    const columns = ['a', 'b', 'c', 'd', 'e'];
    await Promise.all(columns.map((column) => issueCard(call(), SCOPE, PROJECT, frozen(column))));
    const reader = call();
    for (const column of columns) {
      expect(currentCard(reader, SCOPE, PROJECT, frozen(column)).ok, column).toBe(true);
    }
  });

  it('a card discarded while another is issued does not bring back or lose either', async () => {
    const first = await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    await Promise.all([
      discardCard(call(), SCOPE, PROJECT, first),
      issueCard(call(), SCOPE, PROJECT, frozen('b')),
    ]);
    const reader = call();
    expect(redeemCard(reader, SCOPE, PROJECT, first)).toMatchObject({ ok: false, reason: 'token' });
    const kept = currentCard(reader, SCOPE, PROJECT, frozen('b'));
    expect(kept.ok && kept.frozen).toEqual(frozen('b'));
  });

  it('the same arguments get one card: the repeat of a card is a new token and the old one is gone', async () => {
    const first = await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    const second = await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    expect(second).not.toBe(first);
    expect(redeemCard(call(), SCOPE, PROJECT, first)).toMatchObject({ ok: false, reason: 'token' });
    expect(redeemCard(call(), SCOPE, PROJECT, second).ok).toBe(true);
  });

  it('a card stays valid for its time to live and is refused after it', async () => {
    const token = await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    now += (CARD_TTL_MINUTES - 1) * 60_000;
    expect(currentCard(call(), SCOPE, PROJECT, frozen('a')).ok).toBe(true);
    now += 2 * 60_000;
    expect(currentCard(call(), SCOPE, PROJECT, frozen('a'))).toEqual({
      ok: false,
      reason: 'expired',
    });
    expect(redeemCard(call(), SCOPE, PROJECT, token)).toMatchObject({
      ok: false,
      reason: 'expired',
    });
  });

  it('an old card of other arguments that expired is not what a new call hears of', async () => {
    await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    now += (CARD_TTL_MINUTES + 5) * 60_000;
    expect(currentCard(call(), SCOPE, PROJECT, frozen('b'))).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(currentCard(call(), SCOPE, PROJECT, frozen('a'))).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('other arguments find the newest valid card, which differs: that is a changed card, not an expired one', async () => {
    const token = await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    const found = currentCard(call(), SCOPE, PROJECT, frozen('b'));
    expect(found).toMatchObject({ ok: true, token });
    expect(found.ok && found.frozen).toEqual(frozen('a'));
  });

  it('the sixth card of a scope pushes out the oldest, the rest stay', async () => {
    const columns = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(columns.length).toBe(CARDS_KEPT + 1);
    for (const column of columns) await issueCard(call(), SCOPE, PROJECT, frozen(column));
    const reader = call();
    expect(currentCard(reader, SCOPE, PROJECT, frozen('a'))).toMatchObject({ ok: true });
    expect(
      (currentCard(reader, SCOPE, PROJECT, frozen('a')) as { frozen: unknown }).frozen,
    ).not.toEqual(frozen('a'));
    for (const column of columns.slice(1)) {
      const kept = currentCard(reader, SCOPE, PROJECT, frozen(column));
      expect(kept.ok && kept.frozen, column).toEqual(frozen(column));
    }
  });

  it('the cards of another project or another tool are not seen', async () => {
    await issueCard(call(), SCOPE, PROJECT, frozen('a'));
    await issueCard(call(), 'other_tool', PROJECT, frozen('b'));
    const reader = call();
    expect(currentCard(reader, SCOPE, 'p-2', frozen('a'))).toEqual({
      ok: false,
      reason: 'missing',
    });
    expect(currentCard(reader, 'third_tool', PROJECT, frozen('a'))).toEqual({
      ok: false,
      reason: 'missing',
    });
    const other = currentCard(reader, 'other_tool', PROJECT, frozen('a'));
    expect(other.ok && other.frozen).toEqual(frozen('b'));
  });
});
