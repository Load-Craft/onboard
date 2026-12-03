// Vitest file (*.spec.ts: see series.spec.ts).
//
// The place the panel keeps between sessions: which group, which section and, once a section has
// items, the id of one. Only that and a version: no name, no data. Another version, or anything that
// is not a place, starts at Project.
import { describe, expect, it } from 'vitest';

import {
  GROUPS,
  ITEM_ID,
  PLACE_KEY,
  SECTIONS,
  START,
  itemOf,
  moveToGroup,
  moveToSection,
  parsePlace,
  parseTarget,
  placeOf,
  samePlace,
  sectionOf,
  storedPlace,
  withItem,
} from '../../src/panel/place.js';

describe('the groups and sections', () => {
  it('are the four groups of the design, the sections by digits', () => {
    expect(GROUPS).toEqual(['p', 'b', 'u', 'w']);
    expect(SECTIONS.p).toEqual(['settings', 'docs', 'envs', 'http']);
    expect(SECTIONS.b).toEqual(['flows', 'scenarios', 'datasets']);
    expect(SECTIONS.u).toEqual(['profiles', 'tests']);
    expect(SECTIONS.w).toEqual(['runs']);
  });

  it('start at the first section of Project', () => {
    expect(START).toEqual({ group: 'p', section: 1 });
    expect(sectionOf(START)).toBe('settings');
    expect(sectionOf({ group: 'b', section: 3 })).toBe('datasets');
  });
});

describe('the place in the store', () => {
  it('is kept under panel.place as { v: 2, group, section } and an item id per section when there are any', () => {
    expect(PLACE_KEY).toBe('panel.place');
    expect(storedPlace({ group: 'b', section: 2 })).toEqual({ v: 2, group: 'b', section: 2 });
    expect(
      storedPlace({ group: 'p', section: 2, items: { docs: 'v-1', envs: 'staging' } }),
    ).toEqual({ v: 2, group: 'p', section: 2, items: { docs: 'v-1', envs: 'staging' } });
  });

  it('comes back as it was written, the current item of every section included', () => {
    for (const place of [
      START,
      { group: 'b', section: 3 },
      { group: 'p', section: 2, items: { docs: 'nightly.smoke', envs: 'perf' } },
      { group: 'w', section: 1, items: { runs: 'e-0e55a9b3' } },
    ] as const) {
      expect(parsePlace(JSON.parse(JSON.stringify(storedPlace(place))))).toEqual(place);
    }
  });

  it('starts at Project for another version, a missing value or anything that is not a place', () => {
    for (const raw of [
      undefined,
      null,
      42,
      'b',
      [],
      {},
      { v: 1, group: 'b', section: 2 },
      { v: 3, group: 'b', section: 2 },
      { group: 'b', section: 2 },
      { v: '2', group: 'b', section: 2 },
      { v: 2, group: 'x', section: 1 },
      { v: 2, group: 'w', section: 2 },
      { v: 2, group: 'b', section: 0 },
      { v: 2, group: 'b', section: 1.5 },
      { v: 2, group: 'b', section: '2' },
    ]) {
      expect(parsePlace(raw), JSON.stringify(raw)).toEqual(START);
    }
  });

  it('drops an item that is not an id, a section that does not exist, and carries nothing else', () => {
    for (const item of [
      '',
      ' x',
      'a b',
      'a'.repeat(65),
      '<script>',
      'two\nlines',
      7,
      { name: 'x' },
      'CANARY-SECRET-7f3a token=1',
    ]) {
      expect(
        parsePlace({ v: 2, group: 'b', section: 1, items: { flows: item } }),
        JSON.stringify(item),
      ).toEqual({ group: 'b', section: 1 });
    }
    expect(
      parsePlace({
        v: 2,
        group: 'b',
        section: 1,
        items: { flows: 'ok-1', bogus: 'x', docs: 'CANARY token=1' },
        name: 'Checkout',
        rows: [[1]],
      }),
    ).toEqual({ group: 'b', section: 1, items: { flows: 'ok-1' } });
    expect(ITEM_ID.test('e-0e55a9b3')).toBe(true);
  });
});

describe('the current item of a section', () => {
  it('is remembered by section, and the focus goes to the section of the item', () => {
    const place = withItem({ group: 'p', section: 1 }, 'envs', 'perf');
    expect(place).toEqual({ group: 'p', section: 3, items: { envs: 'perf' } });
    const both = withItem(place, 'docs', 'v-1');
    expect(both).toEqual({ group: 'p', section: 2, items: { envs: 'perf', docs: 'v-1' } });
    expect(itemOf(both, 'envs')).toBe('perf');
    expect(itemOf(both, 'flows')).toBeUndefined();
  });

  it('refuses an id that is not an id', () => {
    const place = { group: 'p', section: 1 } as const;
    expect(withItem(place, 'docs', 'two words')).toBe(place);
  });
});

describe('moving', () => {
  it('to a group lands on the section the group was left at, or the first one, and keeps the items', () => {
    expect(moveToGroup({ group: 'p', section: 2 }, 'b')).toEqual({ group: 'b', section: 1 });
    expect(moveToGroup({ group: 'p', section: 2 }, 'b', 3)).toEqual({ group: 'b', section: 3 });
    expect(moveToGroup({ group: 'b', section: 3 }, 'w', 3)).toEqual({ group: 'w', section: 1 });
    expect(moveToGroup({ group: 'p', section: 1, items: { docs: 'v-1' } }, 'b').items).toEqual({
      docs: 'v-1',
    });
  });

  it('to a section of the current group keeps the items; a digit past the group changes nothing', () => {
    expect(moveToSection({ group: 'b', section: 1, items: { flows: 'x1' } }, 3)).toEqual({
      group: 'b',
      section: 3,
      items: { flows: 'x1' },
    });
    expect(moveToSection({ group: 'w', section: 1 }, 2)).toBeUndefined();
    expect(moveToSection({ group: 'w', section: 1 }, 0)).toBeUndefined();
  });
});

describe('the argument of /loadcraft-panel', () => {
  it('names a group by its letter or its word, in either language', () => {
    for (const [text, group] of [
      ['p', 'p'],
      ['B', 'b'],
      [' u ', 'u'],
      ['projekt', 'p'],
      ['project', 'p'],
      ['Budowa', 'b'],
      ['build', 'b'],
      ['uruchamianie', 'u'],
      ['run', 'u'],
      ['wyniki', 'w'],
      ['results', 'w'],
    ] as const) {
      expect(parseTarget(text), text).toBe(group);
    }
  });

  it('is nothing for no argument or a word that is not a group', () => {
    for (const text of ['', '   ', 'flowy', 'x', 'pp', '1', 'budowa flowy']) {
      expect(parseTarget(text), text).toBeUndefined();
    }
  });
});

describe('placeOf: where a link outside the panel opens it', () => {
  it('a group alone is the section it was left at, the items kept', () => {
    const from = { group: 'p', section: 2, items: { docs: 'v3' } } as const;
    expect(placeOf(from, { group: 'b' }, 2)).toEqual({
      group: 'b',
      section: 2,
      items: { docs: 'v3' },
    });
    expect(placeOf(from, { group: 'b' })).toEqual({
      group: 'b',
      section: 1,
      items: { docs: 'v3' },
    });
  });

  it('a section is its digit, and an item is the current item of that section', () => {
    expect(placeOf(START, { group: 'w', section: 'runs' })).toEqual({ group: 'w', section: 1 });
    expect(placeOf(START, { group: 'b', section: 'scenarios' }, 1)).toEqual({
      group: 'b',
      section: 2,
    });
    expect(placeOf(START, { group: 'w', section: 'runs', item: 'e-7c41a2d9' })).toEqual({
      group: 'w',
      section: 1,
      items: { runs: 'e-7c41a2d9' },
    });
  });

  it('keeps no item that may not be kept, and a section the group does not have is the group', () => {
    expect(placeOf(START, { group: 'w', section: 'runs', item: 'a b' })).toEqual({
      group: 'w',
      section: 1,
    });
    expect(placeOf(START, { group: 'w', section: 'flows' })).toEqual({ group: 'w', section: 1 });
  });

  it('samePlace compares the group, the section and every item', () => {
    const a = { group: 'w', section: 1, items: { runs: 'e-1' } } as const;
    expect(samePlace(a, { ...a })).toBe(true);
    expect(samePlace(a, { group: 'w', section: 1 })).toBe(false);
    expect(samePlace(a, { group: 'w', section: 1, items: { runs: 'e-2' } })).toBe(false);
    expect(samePlace(START, { group: 'p', section: 1 })).toBe(true);
  });
});
