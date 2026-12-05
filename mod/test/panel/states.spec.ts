// Vitest file (*.spec.ts: see series.spec.ts).
//
// The states every section shares, from what the panel knows of its data: loading, the reason a read
// failed (as one clean line, masked) and nothing there.
import { describe, expect, it } from 'vitest';

import { EMPTY_PANEL_DATA } from '../../src/panel/data.js';
import { failureReason, stateOf } from '../../src/panel/states.js';

const EMPTY = { text: 'No flows in the project.', phrase: 'build the flows' };

describe('stateOf', () => {
  it('is loading until the section was read', () => {
    expect(stateOf(EMPTY_PANEL_DATA, EMPTY)).toEqual({ state: 'loading' });
  });

  it('is the error with its reason when the read failed, whatever else the data holds', () => {
    expect(stateOf({ ...EMPTY_PANEL_DATA, failed: true, why: 'timeout' }, EMPTY)).toEqual({
      state: 'error',
      reason: 'timeout',
    });
    expect(
      stateOf({ stamp: 's', items: [{ id: 'a' }], more: 0, failed: true, why: 'code:502' }, EMPTY),
    ).toEqual({ state: 'error', reason: 'code:502' });
  });

  it('is the empty sentence and its phrase when the section was read and has no rows', () => {
    expect(stateOf({ stamp: 's', items: [], more: 0 }, EMPTY)).toEqual({
      state: 'empty',
      emptyText: 'No flows in the project.',
      phrase: 'build the flows',
    });
    expect(stateOf({ stamp: 's', items: [], more: 0 }, { text: 'Nothing.' })).toEqual({
      state: 'empty',
      emptyText: 'Nothing.',
    });
  });

  it('says nothing for a section that has rows: it draws its own list', () => {
    expect(stateOf({ stamp: 's', items: [{ id: 'a' }], more: 0 }, EMPTY)).toBeUndefined();
    // Stale rows are still rows; the footer says it is refreshing.
    expect(
      stateOf({ stamp: 's', items: [{ id: 'a' }], more: 0, stale: true }, EMPTY),
    ).toBeUndefined();
  });
});

describe('failureReason', () => {
  it('is one clean line, with a secret in it masked', () => {
    expect(failureReason(undefined)).toBe('unknown');
    expect(failureReason('')).toBe('unknown');
    const hostile = failureReason('boom\nsecond line\u001b[31m token=abcd1234efgh5678ijkl');
    expect(hostile).not.toContain('\n');
    expect(hostile).not.toContain(String.fromCharCode(27));
    expect(hostile).not.toContain('abcd1234efgh5678ijkl');
  });
});
