// Vitest file (*.spec.ts: see series.spec.ts).
//
// What the panel keeps: the section data in an atom (a family, one member per section, in memory) and the
// place in the store. Neither holds a secret, a name or a cell of a dataset: the cells live in the module's
// own memory (state design Q6), and the place is a version and four small fields.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PluginState, StateFamily } from 'claude-code';

import type { Loaded, RunRow } from '../../src/data/facts.js';
import { EMPTY_PANEL_DATA, loadedStale, type PanelData } from '../../src/panel/data.js';
import { storedPlace } from '../../src/panel/place.js';

/** What the types of the state declare for a member of the family. */
type Declared =
  PluginState['loadcraft']['panelData'] extends StateFamily<infer Member> ? Member : never;
// Both ways, so that the declaration and `PanelData` cannot drift apart without this file failing to compile.
const asDeclared = (known: PanelData): Declared => known;
const asData = (known: Declared): PanelData => known;

const TYPES = readFileSync(join(import.meta.dirname, '..', '..', 'types', 'index.d.ts'), 'utf8');

describe('the data of a section', () => {
  it('starts empty and unread', () => {
    expect(EMPTY_PANEL_DATA).toEqual({ stamp: '', items: [], more: 0 });
  });

  it('is marked stale without losing what it holds', () => {
    const known: PanelData = { stamp: 's1', items: [{ id: 'a' }], more: 0 };
    expect(loadedStale(known)).toEqual({ ...known, stale: true });
    expect(loadedStale(loadedStale(known))).toEqual({ ...known, stale: true });
  });

  it('is declared in the types of the state as a family with no field for cells or values', () => {
    expect(asData(asDeclared(EMPTY_PANEL_DATA))).toEqual(EMPTY_PANEL_DATA);
    const block = /panelData:\s*StateFamily<([\s\S]*?)>;/u.exec(TYPES)?.[1] ?? '';
    expect(block).not.toBe('');
    expect(block).toContain('stamp');
    expect(block).toContain('stale');
    expect(block).not.toMatch(/cell|value|secret|token|password|header|row/iu);
  });
});

describe('the types of the lists', () => {
  it('give a run the p95, the environment and the baseline mark, and a list its stale mark, all optional', () => {
    const plain: RunRow = { handle: 'e-0e55a9b3', target: 'Checkout' };
    const full: RunRow = {
      handle: 'e-0e55a9b3',
      target: 'Checkout',
      p95Ms: 412,
      environment: 'staging',
      baseline: true,
    };
    const list: Loaded<RunRow> = { stamp: 's', items: [plain, full], more: 0, stale: true };
    expect(list.items).toHaveLength(2);
    expect(plain.p95Ms).toBeUndefined();
    expect(Object.keys(full).sort()).toEqual([
      'baseline',
      'environment',
      'handle',
      'p95Ms',
      'target',
    ]);
  });
});

describe('the place in the store', () => {
  it('holds the version, the group, the section and an id, and none of the names or data around them', () => {
    const stored = storedPlace({ group: 'w', section: 1, items: { runs: 'e-0e55a9b3' } });
    expect(Object.keys(stored).sort()).toEqual(['group', 'items', 'section', 'v']);
    expect(JSON.stringify(stored)).not.toMatch(/CANARY|token|password/iu);
  });
});
