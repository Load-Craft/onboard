import { describe, expect, it } from 'vitest';

import type { ColumnSpec, ScenarioSlots, SlotSpec } from '../../../src/api/data.js';
import { mergeSlots } from '../../../src/tools/data/readPlan.js';

const column = (name: string, type: string | null = null): ColumnSpec => ({
  name,
  type,
  cardNetworks: [],
  min: null,
  max: null,
});

const slot = (key: string, columns: readonly ColumnSpec[]): SlotSpec => ({
  slot: key,
  label: null,
  columns: columns.map((one) => one.name),
  strategy: 'circular',
  identityKind: null,
  role: 'data',
  specs: [...columns],
});

const scenario = (name: string, slots: readonly SlotSpec[]): ScenarioSlots => ({
  id: `id-${name}`,
  name,
  slots: [...slots],
  bindings: {},
});

describe('mergeSlots', () => {
  it('gives a slot two scenarios share the union of their columns, as the backend does for a composition', () => {
    // Two members read the same slot key with different columns (one flow also reads an address):
    // the dataset for the slot of the composition has to carry every column either member reads.
    const browse = scenario('Browse', [
      slot('order_data', [column('product_code'), column('quantity', 'integer')]),
    ]);
    const profile = scenario('Profile', [
      slot('order_data', [column('quantity', 'integer'), column('street'), column('city')]),
    ]);
    const [merged] = mergeSlots([browse, profile], true);
    expect(merged?.columns).toEqual(['product_code', 'quantity', 'street', 'city']);
    expect(merged?.specs.map((one) => one.name)).toEqual([
      'product_code',
      'quantity',
      'street',
      'city',
    ]);
    expect(merged?.usedBy).toEqual(['Browse', 'Profile']);
  });

  it('keeps a slot one scenario reads as it is, and a slot read twice with the same columns once', () => {
    const one = scenario('One', [slot('users', [column('email'), column('password', 'password')])]);
    const two = scenario('Two', [slot('users', [column('email'), column('password', 'password')])]);
    const merged = mergeSlots([one, two], false);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.columns).toEqual(['email', 'password']);
    expect(merged[0]?.specs).toEqual([column('email'), column('password', 'password')]);
    expect(merged[0]?.usedBy).toEqual([]);
  });
});
