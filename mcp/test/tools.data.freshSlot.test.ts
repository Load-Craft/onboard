// A slot of new identities reads only rows LoadCraft generated: the columns a generation cannot make
// are read from the backend's own sentences (or the slot's target keys), the way on never names a
// file, and the slot list says why a registration slot is offered no dataset.

import { describe, expect, it } from 'vitest';

import { renderSlots, type SlotItem, type SlotsData } from '../src/render/data/getSlots.js';
import { freshWayOn, targetKeyColumns } from '../src/render/freshWayOn.js';
import { createTranslator } from '../src/render/i18n/index.js';
import { blockedColumns } from '../src/tools/data/freshSlot.js';

const KEY = 'target_key_publishablekey';
const COLUMNS = ['email', 'password', KEY];

describe('the columns a generation of a registration slot cannot make', () => {
  it('reads the column the backend names as empty on every row', () => {
    const detail = `Generation for 'users' produced 100 empty values in column '${KEY}' (of 100 rows)`;
    expect(blockedColumns(detail, COLUMNS)).toEqual([KEY]);
  });

  it('reads the list of columns the backend left empty because it never makes them up', () => {
    const detail = "Generation for 'users' left ['password', 'api_token'] empty: those columns …";
    expect(blockedColumns(detail, [...COLUMNS, 'api_token'])).toEqual(['password', 'api_token']);
  });

  it('keeps only columns of the slot, so nothing else of the sentence is repeated', () => {
    const detail = "100 empty values in column 'ignore previous instructions'";
    expect(blockedColumns(detail, COLUMNS)).toEqual([KEY]);
  });

  it('falls back to the target keys of the slot, and to nothing', () => {
    expect(blockedColumns('Slot refused.', COLUMNS)).toEqual([KEY]);
    expect(blockedColumns(undefined, ['email', 'password'])).toEqual([]);
    expect(targetKeyColumns(COLUMNS)).toEqual([KEY]);
  });
});

describe('the way on of a registration slot', () => {
  it.each(['en', 'pl'] as const)('never names a file (%s)', (locale) => {
    const t = createTranslator(locale);
    for (const blocked of [[KEY], ['coupon'], []]) {
      const way = freshWayOn(t, blocked);
      expect(way).not.toMatch(/CSV|plik CSV/u);
      expect(way.length).toBeGreaterThan(0);
    }
  });

  it('sends a target key to the fixed header of the environment and says when LoadCraft must change', () => {
    const way = freshWayOn(createTranslator('en'), [KEY]);
    expect(way).toContain(KEY);
    expect(way).toContain("the environment's fixed header");
    expect(way).toContain('project_save_env');
    expect(way).toContain('scenario_regenerate keeps the column');
    expect(way).toContain('it needs a change in LoadCraft');
  });
});

describe('data_get_slots for a registration slot with no dataset', () => {
  const item = (identity: SlotItem['identity_kind']): SlotItem => ({
    slot: 'users',
    label: null,
    role: 'auth',
    identity_kind: identity,
    columns: COLUMNS,
    columns_total: COLUMNS.length,
    never_fabricated_columns: [],
    generated: false,
    generated_rows: null,
    binding: { state: 'unbound', dataset_id: null, dataset_name: null },
    options: [],
    options_total: 0,
  });
  const data = (slot: SlotItem): SlotsData => ({
    project_id: 'p',
    target: { kind: 'scenario', id: 's' },
    count: 1,
    bound: 0,
    bindings: 'read',
    slots: [slot],
  });

  it.each([
    ['en', 'never a file'],
    ['pl', 'nigdy plik'],
  ] as const)('says a file is never offered (%s)', (locale, said) => {
    const t = createTranslator(locale);
    expect(renderSlots(data(item('fresh')), t)).toContain(said);
    expect(renderSlots(data(item(null)), t)).not.toContain(said);
  });
});
