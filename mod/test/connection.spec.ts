// Vitest file (*.spec.ts: see series.spec.ts).
//
// What the mod keeps of the connection: the code of a tool result that says the server cannot be
// reached or does not let the user in, and the failed reads of the status in a row. The band
// raises its alarm from these two (`bandMode`); here the facts are tested on their way in.
import type { PluginState } from 'claude-code';
import { describe, expect, it } from 'vitest';

import { ALERT_CODES, bandMode } from '../src/band/mode.js';
import {
  INITIAL_CONNECTION,
  afterRead,
  afterTool,
  connectionFacts,
  outcomeOfRead,
  type Connection,
} from '../src/state/connection.js';
import { INITIAL_BARS, INITIAL_STATE, type ModState } from '../src/state/types.js';

// The declaration the manifest points at and `Connection` must describe the same value, both ways.
type Declared = PluginState['loadcraft']['connection'];
const declaredFromConnection: Declared = INITIAL_CONNECTION;
const connectionFromDeclared: Connection = declaredFromConnection;

it('the declaration of the connection in types/index.d.ts is Connection', () => {
  expect(connectionFromDeclared).toBe(INITIAL_CONNECTION);
});

const NOW = Date.parse('2026-12-01T10:00:00.000Z');
const READY: ModState = {
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  isStale: false,
  hint: 'all_done',
};
const modeOf = (connection: Connection) =>
  bandMode(
    {
      state: READY,
      bars: INITIAL_BARS,
      connection: connectionFacts(connection),
    },
    NOW,
  ).kind;

const FAIL = { ok: false } as const;

describe('a tool result', () => {
  it('with no code, on a calm connection, changes nothing (the same object: nothing is written)', () => {
    expect(afterTool(INITIAL_CONNECTION, undefined, NOW)).toBe(INITIAL_CONNECTION);
  });

  it.each(ALERT_CODES)('with the code %s raises the alarm at once', (code) => {
    const next = afterTool(INITIAL_CONNECTION, code, NOW);
    expect(next).toMatchObject({ code, since: NOW });
    expect(modeOf(next)).toBe('alert');
  });

  it('with a code the model tells of in the chat is no alarm', () => {
    for (const code of ['target_unreachable', 'invalid_argument', 'not_found', 'user_declined']) {
      expect(modeOf(afterTool(INITIAL_CONNECTION, code, NOW))).toBe('idle');
    }
  });

  it('keeps the time of the first failure while the alarm lasts, even when the code changes', () => {
    const first = afterTool(INITIAL_CONNECTION, 'timeout', NOW);
    const again = afterTool(first, 'unavailable', NOW + 5_000);
    expect(again).toMatchObject({ code: 'unavailable', since: NOW });
  });

  it('that went through (no code, or a code of the chat) ends the alarm', () => {
    const down = afterTool(INITIAL_CONNECTION, 'network_error', NOW);
    expect(afterTool(down, undefined, NOW + 1)).toEqual(INITIAL_CONNECTION);
    expect(afterTool(down, 'target_unreachable', NOW + 1)).toEqual(INITIAL_CONNECTION);
  });

  it('that went through also ends what the failed reads began', () => {
    const reads = afterRead(afterRead(INITIAL_CONNECTION, FAIL, NOW), FAIL, NOW + 1);
    expect(modeOf(reads)).toBe('alert');
    expect(afterTool(reads, undefined, NOW + 2)).toEqual(INITIAL_CONNECTION);
  });
});

describe('a read of the status', () => {
  it('one failure is no alarm, the second in a row is', () => {
    const one = afterRead(INITIAL_CONNECTION, FAIL, NOW);
    expect(one.failures).toBe(1);
    expect(modeOf(one)).toBe('idle');
    const two = afterRead(one, FAIL, NOW + 5_000);
    expect(two).toMatchObject({ failures: 2, since: NOW });
    expect(modeOf(two)).toBe('alert');
  });

  it('a success between the failures starts the count again', () => {
    const one = afterRead(INITIAL_CONNECTION, FAIL, NOW);
    const calm = afterRead(one, { ok: true }, NOW + 1);
    expect(calm).toEqual(INITIAL_CONNECTION);
    expect(modeOf(afterRead(calm, FAIL, NOW + 2))).toBe('idle');
  });

  it('a success ends the alarm of a tool result too', () => {
    const down = afterTool(INITIAL_CONNECTION, 'unauthorized', NOW);
    expect(modeOf(down)).toBe('alert');
    expect(afterRead(down, { ok: true }, NOW + 1)).toEqual(INITIAL_CONNECTION);
  });

  it('a success on a calm connection changes nothing', () => {
    expect(afterRead(INITIAL_CONNECTION, { ok: true }, NOW)).toBe(INITIAL_CONNECTION);
  });

  it('names the cause only once the alarm is on: the code of the failed read counts from the second failure', () => {
    const one = afterRead(INITIAL_CONNECTION, { ok: false, code: 'unauthorized' }, NOW);
    expect(connectionFacts(one)).toEqual({ failures: 1 });
    const two = afterRead(one, { ok: false, code: 'unauthorized' }, NOW + 1);
    // The alarm says since when it has gone on: the first failure of the outage.
    expect(connectionFacts(two)).toEqual({ failures: 2, code: 'unauthorized', since: NOW });
  });

  it('an error of the server that is no outage is an answer: two of them in a row are no alarm', () => {
    const answered = outcomeOfRead({
      content: [{ type: 'text', text: '[not_found] no such operation' }],
      isError: true,
    });
    expect(answered).toEqual({ ok: true });
    const next = afterRead(afterRead(INITIAL_CONNECTION, answered, NOW), answered, NOW + 1);
    expect(next).toBe(INITIAL_CONNECTION);
  });

  it('the code of a tool result wins over the code of a read', () => {
    const reads = afterRead(
      afterRead(INITIAL_CONNECTION, { ok: false, code: 'timeout' }, NOW),
      { ok: false, code: 'timeout' },
      NOW + 1,
    );
    expect(connectionFacts(afterTool(reads, 'forbidden', NOW + 2)).code).toBe('forbidden');
  });
});

describe('what a read of the status answered', () => {
  const data = (value: unknown) => ({
    content: [{ type: 'text', text: JSON.stringify(value) }],
    isError: false,
  });
  const error = (text: string) => ({
    content: [{ type: 'text', text }],
    isError: true,
  });

  it('is a success when it carries the data block', () => {
    expect(outcomeOfRead(data({ asOf: 'x' }))).toEqual({ ok: true });
  });

  it('is a failure when the error carries the code of an outage, and names the code', () => {
    expect(outcomeOfRead(error('[unauthorized] the token was refused'))).toEqual({
      ok: false,
      code: 'unauthorized',
    });
  });

  it('is a failure when the error has no code at all', () => {
    expect(outcomeOfRead(error('no code here'))).toEqual({ ok: false });
  });

  it('is an answer when the error has a code the model tells of in the chat', () => {
    expect(outcomeOfRead(error('[invalid_argument] refused'))).toEqual({ ok: true });
  });

  it('is a failure when the answer is not a data block, or not an answer at all', () => {
    expect(outcomeOfRead(undefined)).toEqual({ ok: false });
    expect(outcomeOfRead('text')).toEqual({ ok: false });
    expect(outcomeOfRead({ content: [{ type: 'text', text: 'not json' }] })).toEqual({ ok: false });
  });

  it('never carries the text of the error, only its code', () => {
    const outcome = outcomeOfRead(error('[timeout] Bearer CANARY-SECRET-7f3a'));
    expect(JSON.stringify(outcome)).not.toContain('CANARY');
  });
});
