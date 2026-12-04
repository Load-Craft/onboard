// What the memory of process_watch keeps per connection: the newest frames and REST readings, never more.

import { describe, expect, it } from 'vitest';

import { REST_KEPT, keepNewest } from '../src/ops/watch.js';

describe('keepNewest', () => {
  it('drops the oldest entries beyond the limit and keeps the order of the rest', () => {
    const map = new Map(Array.from({ length: REST_KEPT + 3 }, (_, at) => [`h${String(at)}`, at]));
    keepNewest(map, REST_KEPT);
    expect(map.size).toBe(REST_KEPT);
    expect([...map.keys()][0]).toBe('h3');
    expect([...map.keys()].at(-1)).toBe(`h${String(REST_KEPT + 2)}`);
  });

  it('leaves a map within the limit as it is', () => {
    const map = new Map([['a', 1]]);
    keepNewest(map, REST_KEPT);
    expect([...map]).toEqual([['a', 1]]);
  });

  it('keeps the readings of a few operations: the mod follows one at a time', () => {
    expect(REST_KEPT).toBeGreaterThanOrEqual(2);
    expect(REST_KEPT).toBeLessThanOrEqual(16);
  });
});
