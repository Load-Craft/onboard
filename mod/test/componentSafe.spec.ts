// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The text of the card component goes through one sieve and nowhere else: a `SafeText` is made by
// `safe`/`sieve` only (a raw string is refused by type), the sieve makes a line of it, cuts it and
// masks a registered secret, and a card stored as data comes back through the same sieve.
import { describe, expect, expectTypeOf, it } from 'vitest';

import { Masker } from '../../mcp/src/security/mask.js';
import { ask } from '../src/card/actions.js';
import { reviveCard, safe, sieve } from '../src/card/safe.js';
import type { ActionSpec, CardSpec, SafeText } from '../src/card/types.js';

const CANARY = 'CANARY-SECRET-7f3a';

describe('SafeText', () => {
  it('is a string, but a raw string is not a SafeText', () => {
    expectTypeOf<SafeText>().toExtend<string>();
    expectTypeOf<string>().not.toExtend<SafeText>();
  });

  it('is what every text field of a card takes, and nothing else', () => {
    expectTypeOf<CardSpec['title']>().toEqualTypeOf<SafeText | undefined>();
    expectTypeOf<Extract<ActionSpec, { kind: 'ask' }>['text']>().toEqualTypeOf<SafeText>();
    expectTypeOf<Extract<ActionSpec, { kind: 'copy' }>['value']>().toEqualTypeOf<SafeText>();
    const [button] = [] as CardSpec['buttons'][number][];
    expectTypeOf(button?.label).toEqualTypeOf<SafeText | undefined>();
  });
});

describe('the sieve', () => {
  it('makes one line of a text: breaks, escapes and invisible characters go', () => {
    expect(safe('a\nb\t c\u001b[31mred\u001b[0m​z')).toBe('a b credz');
  });

  it('cuts a long text to the limit with an ellipsis', () => {
    const cut = safe('x'.repeat(50), 10);
    expect([...cut]).toHaveLength(10);
    expect(cut.endsWith('…')).toBe(true);
  });

  it('masks a registered secret: the one the caller hands the sieve, wherever it stands in the text', () => {
    const masker = new Masker();
    masker.add(CANARY);
    const sifted = sieve((text) => masker.text(text));
    expect(sifted.text(`id ${CANARY}\nend`, 200)).not.toContain(CANARY);
    expect(sifted.text(`id ${CANARY}\nend`, 200)).toContain('[redacted]');
    expect(sifted.text(`${CANARY}${CANARY}`)).not.toContain(CANARY);
  });

  it('masks the shapes a credential has in a reason of a server, with no secret registered, as the server does', () => {
    expect(safe('refused the header Authorization: Bearer abc.def-123')).toBe(
      'refused the header Authorization: Bearer [redacted]',
    );
    // the server hides a header value to the end of the line: what follows it is not told apart
    expect(safe('sent x-api-key=sk_live_0123456789 and went on')).toBe('sent x-api-key=[redacted]');
    expect(safe('password: hunter2')).toBe('password: [redacted]');
  });

  it('leaves a text with no secret as it is', () => {
    expect(sieve().text('nothing to hide')).toBe('nothing to hide');
    expect(safe('p95 ≈ 412 ms · errors 0.6%')).toBe('p95 ≈ 412 ms · errors 0.6%');
  });
});

const card: CardSpec = {
  key: 'end:e-1',
  role: 'failure',
  title: safe('Title'),
  meta: { parts: [safe('qa'), safe('e-1')], at: 1_000 },
  body: [
    { kind: 'line', text: safe('A line') },
    { kind: 'rows', rows: [{ label: safe('p95'), value: safe('412 ms') }] },
    { kind: 'details', summary: safe('short'), full: safe('long text') },
  ],
  buttons: [
    { id: 'a', label: safe('Ask'), tone: 'primary', action: ask(safe('Why?')) },
    {
      id: 'b',
      label: safe('Off'),
      disabled: { reason: safe('nothing to run') },
      action: { kind: 'pane', tab: 'run' },
    },
    { id: 'c', label: safe('Copy'), action: { kind: 'copy', value: safe('e-1') } },
    {
      id: 'd',
      label: safe('Custom'),
      shortcut: 'x',
      action: { kind: 'custom', name: 'demo.slow', params: { ms: 10, loud: true, note: 'n' } },
    },
    { id: 'e', label: safe('Later'), action: { kind: 'snooze', minutes: 5 } },
  ],
  priority: 2,
  expiresAt: 5_000,
  pinned: true,
};

describe('a card stored as data', () => {
  it('holds no function: it survives a round trip through JSON and a mod reload', () => {
    const revived = reviveCard(JSON.parse(JSON.stringify(card)) as unknown);
    expect(revived).toEqual(card);
  });

  it('is sieved again when it is read back, so a text written by hand is not trusted', () => {
    const stored = JSON.parse(JSON.stringify(card)) as { title: string };
    stored.title = 'Bad\nline\u001b[31m';
    expect(reviveCard(stored)?.title).toBe('Bad line');
  });

  it('masks a registered secret in what is read back', () => {
    const masker = new Masker();
    masker.add(CANARY);
    const stored = JSON.parse(JSON.stringify(card)) as { title: string };
    stored.title = `key ${CANARY}`;
    expect(
      JSON.stringify(
        reviveCard(
          stored,
          sieve((text) => masker.text(text)),
        ),
      ),
    ).not.toContain(CANARY);
  });

  it('is refused when it is not a card: no key, an unknown role or action, a bad custom name', () => {
    const base = JSON.parse(JSON.stringify(card)) as Record<string, unknown>;
    const withButtons = (buttons: unknown): unknown => ({ ...base, buttons });
    expect(reviveCard(null)).toBeUndefined();
    expect(reviveCard('card')).toBeUndefined();
    expect(reviveCard({ ...base, key: '' })).toBeUndefined();
    expect(reviveCard({ ...base, role: 'purple' })).toBeUndefined();
    expect(
      reviveCard(withButtons([{ id: 'a', label: 'x', action: { kind: 'eval', code: '1' } }])),
    ).toBeUndefined();
    expect(
      reviveCard(
        withButtons([
          { id: 'a', label: 'x', action: { kind: 'custom', name: 'Bad Name', params: {} } },
        ]),
      ),
    ).toBeUndefined();
    expect(
      reviveCard(
        withButtons([
          { id: 'a', label: 'x', action: { kind: 'custom', name: 'ok', params: { f: {} } } },
        ]),
      ),
    ).toBeUndefined();
    expect(
      reviveCard(withButtons([{ id: 'a', label: 'x', action: { kind: 'snooze', minutes: -1 } }])),
    ).toBeUndefined();
  });

  it('is refused when an ask does not say it is a question and not a consent', () => {
    const bare = {
      ...card,
      buttons: [
        { id: 'a', label: safe('Ask'), action: { kind: 'ask', text: safe('Start the run now.') } },
      ],
    };
    expect(reviveCard(JSON.parse(JSON.stringify(bare)) as unknown)).toBeUndefined();
  });

  it('keeps keepOpen on a choice, and only there', () => {
    const open = {
      ...card,
      buttons: [
        { id: 'a', label: safe('Go'), action: { kind: 'pane', tab: 'run', keepOpen: true } },
        {
          id: 'b',
          label: safe('Copy'),
          action: { kind: 'copy', value: safe('x'), keepOpen: true },
        },
      ],
    };
    const revived = reviveCard(JSON.parse(JSON.stringify(open)) as unknown);
    expect(revived?.buttons[0]?.action).toEqual({ kind: 'pane', tab: 'run', keepOpen: true });
    expect(revived?.buttons[1]?.action).toEqual({ kind: 'copy', value: 'x' });
  });

  it('is refused when two buttons share an id', () => {
    const twice = { ...card, buttons: [card.buttons[0], card.buttons[0]] };
    expect(reviveCard(JSON.parse(JSON.stringify(twice)) as unknown)).toBeUndefined();
  });
});
