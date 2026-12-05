// The numbers on the run_start consent card read as correct sentences: a noun after a number takes the plural
// form of its language, and the row count of the data check says whether the rows suffice.

import { describe, expect, it } from 'vitest';

import { createTranslator } from '../src/render/i18n/index.js';
import { cardViewRunStart, type RunStartFacts } from '../src/render/run/start.js';
import type { Profile } from '../src/profiles/presets.js';

const RAMP = (vusers: number): Profile => ({ type: 'ramp', vusers, ramp: 60, hold: 60 });

function facts(over: Partial<RunStartFacts> = {}): RunStartFacts {
  const load = RAMP(500);
  return {
    target: 'checkout',
    target_kind: 'composition',
    origin: 'https://api.perf.example.com',
    env: 'perf',
    protected: false,
    caps: {},
    label: 'Ramp load',
    requested: load,
    effective: load,
    clamped: false,
    thresholds: [],
    dataCheck: [],
    planned_s: 600,
    running: null,
    ...over,
  };
}

const cost = (locale: 'pl' | 'en', f: RunStartFacts): string =>
  cardViewRunStart(f, createTranslator(locale)).cost ?? '';

const dataLine = (locale: 'pl' | 'en', have: number | null, need: number | null): string => {
  const lines = cardViewRunStart(
    facts({ dataCheck: [{ slot: 'Accounts', dataset: 'd', have, need }] }),
    createTranslator(locale),
  ).lines;
  return (lines.find((line) => line.includes('Accounts')) ?? '').replace(/\s/gu, ' ');
};

describe('run_start card: plural forms of the virtual users', () => {
  it.each([
    [1, 'wirtualny użytkownik'],
    [2, 'wirtualni użytkownicy'],
    [4, 'wirtualni użytkownicy'],
    [5, 'wirtualnych użytkowników'],
    [12, 'wirtualnych użytkowników'],
    [22, 'wirtualni użytkownicy'],
    [101, 'wirtualnych użytkowników'],
  ])('pl: %i takes %s', (n, noun) => {
    expect(cost('pl', facts({ effective: RAMP(n) }))).toBe(`${n} ${noun} przez około 10 min`);
  });

  it.each([
    [1, '1 virtual user for about 10 min'],
    [2, '2 virtual users for about 10 min'],
  ])('en: %i', (n, text) => {
    expect(cost('en', facts({ effective: RAMP(n) }))).toBe(text);
  });

  it('a rate load names no users: the number is already new users per second', () => {
    const constant: Profile = { type: 'constant', vusers: 20, hold: 60 };
    expect(cost('pl', facts({ effective: constant }))).toBe('20 nowych/s przez około 10 min');
    expect(cost('en', facts({ effective: constant }))).toBe('20 new/s for about 10 min');
  });
});

describe('run_start card: the data check says whether the rows suffice', () => {
  it('pl: enough rows (more than needed) reads as enough', () => {
    expect(dataLine('pl', 2000, 300)).toContain('Accounts: wystarczy: 2 000 wierszy, potrzeba 300');
  });

  it('pl: exactly the needed rows is enough', () => {
    expect(dataLine('pl', 300, 300)).toContain('wystarczy: 300 wierszy, potrzeba 300');
  });

  it.each([
    [1, 'wystarczy: 1 wiersz'],
    [2, 'wystarczy: 2 wiersze'],
    [5, 'wystarczy: 5 wierszy'],
    [22, 'wystarczy: 22 wiersze'],
  ])('pl: %i rows that suffice take the right form', (have, text) => {
    expect(dataLine('pl', have, 1)).toContain(text);
  });

  it('pl: too few rows says how many of how many are needed', () => {
    expect(dataLine('pl', 120, 300)).toContain('Accounts: za mało: 120 z 300 potrzebnych wierszy');
    expect(dataLine('pl', 0, 1)).toContain('za mało: 0 z 1 potrzebnego wiersza');
  });

  it('pl: an unknown row count counts as none', () => {
    expect(dataLine('pl', null, 300)).toContain('za mało: 0 z 300 potrzebnych wierszy');
  });

  it('pl: a slot that needs no rows is only named', () => {
    expect(dataLine('pl', 500, null)).toBe('Sprawdzenie danych przeszło: Accounts');
  });

  it('en: enough and too few', () => {
    expect(dataLine('en', 2000, 300)).toContain('Accounts: enough: 2,000 rows, 300 needed');
    expect(dataLine('en', 1, 1)).toContain('enough: 1 row, 1 needed');
    expect(dataLine('en', 120, 300)).toContain('Accounts: too few: 120 of 300 rows needed');
    expect(dataLine('en', 0, 1)).toContain('too few: 0 of 1 row needed');
  });
});

describe('run_start card: the limit of the environment in plural forms', () => {
  it.each([
    [1, '1 użytkownik'],
    [3, '3 użytkownicy'],
    [500, '500 użytkowników'],
  ])('pl: limit %i', (n, text) => {
    const lines = cardViewRunStart(facts({ caps: { maxVu: n } }), createTranslator('pl')).lines;
    expect(lines.join('\n')).toContain(`limity ${text}`);
  });
});
