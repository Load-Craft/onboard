// `confirmOnce`: a call without `confirm` writes nothing and ends with the question and a token; only that
// token, handed back for the same action before it expires, lets the call go on, once. A no ends in the
// refusal; any other value (another action's token, a used or expired one, a made-up one) is
// `confirmation_invalid`.

import { beforeEach, describe, expect, it } from 'vitest';

import {
  CONFIRM_TTL_MINUTES,
  confirmOnce,
  forgetConfirmations,
  QuestionForUser,
} from '../src/consent/ask.js';
import { ToolError } from '../src/errors.js';

const refusal = new Error('refused');

function clockAt(start = 1_000_000) {
  let now = start;
  return {
    clock: { now: () => now } as never,
    advance(ms: number) {
      now += ms;
    },
  };
}

/** The token the first call of `id`/`message` hands out with its question. */
function ask(clock: never, id: string, message: string): QuestionForUser {
  try {
    confirmOnce({ clock }, id, message, refusal);
  } catch (error) {
    if (error instanceof QuestionForUser) return error;
    throw error;
  }
  throw new Error('confirmOnce did not ask');
}

function codeOf(run: () => void): string | undefined {
  try {
    run();
  } catch (error) {
    return error instanceof ToolError ? error.code : (error as Error).message;
  }
  return undefined;
}

beforeEach(() => {
  forgetConfirmations();
});

describe('confirmOnce', () => {
  it('asks without confirm: the question is the message and a token comes with it', () => {
    const { clock } = clockAt();
    const question = ask(clock, 'env:1', 'Send header X to https://app.example.com?');
    expect(question.question).toBe('Send header X to https://app.example.com?');
    expect(question.token).toMatch(/^[0-9a-f]{24}$/u);
  });

  it('goes on with the token of this very action, and only once', () => {
    const { clock } = clockAt();
    const { token } = ask(clock, 'env:1', 'm');
    expect(() => {
      confirmOnce({ clock, confirm: token }, 'env:1', 'm', refusal);
    }).not.toThrow();
    expect(codeOf(() => confirmOnce({ clock, confirm: token }, 'env:1', 'm', refusal))).toBe(
      'confirmation_invalid',
    );
  });

  it('refuses a token given for another object or other words', () => {
    const { clock } = clockAt();
    const { token } = ask(clock, 'env:1', 'Change https://a.example.com to https://b.example.com?');
    for (const [id, message] of [
      ['env:2', 'Change https://a.example.com to https://b.example.com?'],
      ['env:1', 'Change https://a.example.com to https://c.example.com?'],
    ] as const) {
      expect(codeOf(() => confirmOnce({ clock, confirm: token }, id, message, refusal))).toBe(
        'confirmation_invalid',
      );
    }
  });

  it('refuses an expired token', () => {
    const time = clockAt();
    const { token } = ask(time.clock, 'env:1', 'm');
    time.advance(CONFIRM_TTL_MINUTES * 60_000 + 1);
    expect(
      codeOf(() => confirmOnce({ clock: time.clock, confirm: token }, 'env:1', 'm', refusal)),
    ).toBe('confirmation_invalid');
  });

  it('refuses a made-up token', () => {
    const { clock } = clockAt();
    expect(
      codeOf(() => confirmOnce({ clock, confirm: 'a'.repeat(24) }, 'env:1', 'm', refusal)),
    ).toBe('confirmation_invalid');
  });

  it('a no ends in the refusal of the tool', () => {
    const { clock } = clockAt();
    ask(clock, 'env:1', 'm');
    for (const no of ['no', 'NO', ' no ']) {
      expect(() => {
        confirmOnce({ clock, confirm: no }, 'env:1', 'm', refusal);
      }).toThrow(refusal);
    }
  });

  it('binds to the binding text when one is given, not to the wording of the question', () => {
    const { clock } = clockAt();
    let token = '';
    try {
      confirmOnce({ clock }, 'card:1', 'Question shown at 10:00', refusal, 'card');
    } catch (error) {
      token = (error as QuestionForUser).token;
    }
    expect(() => {
      confirmOnce({ clock, confirm: token }, 'card:1', 'Question shown at 10:01', refusal, 'card');
    }).not.toThrow();
  });
});
