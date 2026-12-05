import { describe, expect, it } from 'vitest';

import { createTranslator } from '../src/render/i18n/index.js';
import { VIEW_WIDTH } from '../src/render/primitives.js';
import {
  renderSuggestJourneys,
  type SuggestionsData,
  type SuggestionView,
} from '../src/render/views/suggestJourneys.js';

const rung = (n: number): SuggestionView => ({
  name: `Rung ${String(n)} of the shop`,
  steps: Array.from({ length: n }, (_, i) => `Step ${String(i + 1)}`),
  patternType: 'journey_slice',
});

const MIXED: SuggestionView[] = [
  { name: 'Buying', steps: ['Log in', 'Add to cart', 'Pay'], patternType: 'semantic' },
  { name: 'Cart area', steps: ['Open cart', 'Empty cart'], patternType: 'tag_group' },
  { name: 'Lifecycle', steps: ['Create item', 'Read item', 'Delete item'], patternType: 'crud' },
  { name: 'No token', steps: ['List items'], patternType: 'auth_rejection' },
  rung(1),
  rung(2),
  rung(3),
  rung(4),
];

function data(suggestions: SuggestionView[], rest: Partial<SuggestionsData> = {}): SuggestionsData {
  return {
    suggestions,
    more: 0,
    coverage: { covered: 10, total: 10, uncovered: [], more: 0 },
    failedUnits: [],
    refined: true,
    ...rest,
  };
}

const render = (view: SuggestionsData, locale: 'en' | 'pl' = 'en'): string =>
  renderSuggestJourneys(view, createTranslator(locale));

const lineOf = (text: string, start: string): string =>
  text.split('\n').find((line) => line.replace(/^\d+\. +/u, '').startsWith(start)) ?? '';

describe('numbers', () => {
  it('starts every proposal with its number in the order of the list, not the ladder', () => {
    const text = render(data(MIXED));
    const rows = text.split('\n').filter((line) => /^\d+\. /u.test(line));
    expect(rows.map((line) => line.split(' ')[0])).toEqual(['1.', '2.', '3.', '4.']);
    expect(lineOf(text, 'Buying')).toMatch(/^1\. Buying {2,}\[journey\]/u);
    expect(text).not.toMatch(/^5\. /mu);
  });

  it('keeps the steps under their own column when a number comes before the name', () => {
    const lines = render(
      data([
        {
          name: 'Buying',
          steps: Array.from({ length: 12 }, (_, i) => `Do step ${String(i)}`),
          patternType: 'crud',
        },
      ]),
    ).split('\n');
    const first = lines.findIndex((line) => line.startsWith('1. Buying'));
    const column = (lines[first] ?? '').indexOf('[CRUD]');
    expect(column).toBeGreaterThan(0);
    expect((lines[first + 1] ?? '').search(/\S/u)).toBe(column);
  });
});

describe('proposal kinds', () => {
  it('names the kind of every proposal with a short label, in both languages', () => {
    const en = render(data(MIXED), 'en');
    expect(lineOf(en, 'Buying')).toContain('[journey]');
    expect(lineOf(en, 'Cart area')).toContain('[feature]');
    expect(lineOf(en, 'Lifecycle')).toContain('[CRUD]');
    expect(lineOf(en, 'No token')).toContain('[expects 401]');
    const pl = render(data(MIXED), 'pl');
    expect(lineOf(pl, 'Buying')).toContain('[ścieżka]');
    expect(lineOf(pl, 'Cart area')).toContain('[funkcja]');
  });

  it('draws arrows only where the order is the plan', () => {
    const text = render(data(MIXED));
    expect(lineOf(text, 'Buying')).not.toContain('→');
    expect(lineOf(text, 'Buying')).toContain('Log in · Add to cart · Pay');
    expect(lineOf(text, 'Cart area')).not.toContain('→');
    expect(lineOf(text, 'Lifecycle')).toContain('Create item → Read item → Delete item');
  });

  it('says once that the order of unordered proposals is set at build time', () => {
    const en = render(data(MIXED), 'en');
    expect(en.match(/the generator sets the order of steps/g)).toHaveLength(1);
    expect(render(data(MIXED), 'pl')).toContain('kolejność kroków ustala generator');
    expect(render(data([rung(1), rung(2)]))).not.toContain('generator');
  });
});

describe('the ladder of slices', () => {
  const text = render(data(MIXED));

  it('is one entry with the count and the range, its rungs indented under it', () => {
    const header = text
      .slice(text.indexOf('ladder:'), text.indexOf('in this order:'))
      .replace(/\n\s*/g, ' ');
    expect(header).toContain('4 rungs');
    expect(header).toContain('Rung 1 of the shop');
    expect(header).toContain('Rung 4 of the shop');
    expect(header).toContain('1 step');
    expect(header).toContain('4 steps');
    expect(text.split('\n').filter((line) => line.startsWith('Rung'))).toEqual([]);
  });

  it('still lists every rung name, unchanged, for the build', () => {
    for (const n of [1, 2, 3, 4]) expect(text).toContain(`Rung ${String(n)} of the shop`);
  });

  // Plugin 5.1: the rungs were names only; the order of their steps and the note of the generator
  // (what a rung leaves out and why) were in the state and in no view.
  it('shows the order of the steps of every rung: the first whole, the next ones by what they add', () => {
    const lines = text.split('\n');
    expect(lines.find((line) => line.startsWith('  „Rung 1 of the shop”'))).toMatch(
      /^ {2}„Rung 1 of the shop” \(1 step\): Step 1$/u,
    );
    expect(lines.find((line) => line.startsWith('  „Rung 3 of the shop”'))).toMatch(
      /^ {2}„Rung 3 of the shop” \(3 steps\): \+ Step 3$/u,
    );
    // every line of the entry is indented: the live gate never takes a rung for a proposal
    const entry = lines.slice(lines.findIndex((line) => line.startsWith('ladder:')) + 1);
    const ladder = entry.slice(
      0,
      entry.findIndex((line) => !line.startsWith(' ')),
    );
    expect(ladder.length).toBeGreaterThan(4);
    expect(ladder.every((line) => line.startsWith('  '))).toBe(true);
  });

  it('shows a rung that does not extend the one before it whole, in order', () => {
    const jump: SuggestionView = {
      name: 'Other branch',
      steps: ['Open', 'Pick', 'Pay'],
      patternType: 'journey_slice',
    };
    const out = render(data([rung(2), jump]));
    expect(out).toContain('„Other branch” (3 steps): Open → Pick → Pay');
  });

  it('cuts a long rung to its first steps and says how many more there are', () => {
    const long = render(data([rung(1), rung(40)]));
    const line = long
      .slice(long.indexOf('  „Rung 40 of the shop”'))
      .split('\n')
      .filter((one, index) => index === 0 || /^ {4,}\S/u.test(one))
      .join(' ');
    expect(line).toContain('+ Step 2 → Step 3');
    expect(line).toContain('Step 6 … +34');
    expect(line).not.toContain('Step 7');
  });

  it("shows the generator's note of a rung under it, once when the next rung repeats it", () => {
    const note = 'Leaves out DELETE /cart: no earlier step produces {id}.';
    const withNote = (n: number, text: string): SuggestionView => ({ ...rung(n), note: text });
    const out = render(data([withNote(1, note), withNote(2, note), withNote(3, 'Other note.')]));
    expect(out.split(note)).toHaveLength(2);
    expect(out).toContain('Other note.');
    expect(out.split('\n').find((line) => line.includes(note))).toMatch(/^ {4}/u);
  });

  it('keeps every line of a ladder of 20 rungs of 267 steps within the width', () => {
    const big = Array.from({ length: 20 }, (_, i) => ({
      ...rung(Math.round(((i + 1) * 267) / 20)),
      note: 'Structural journey slice ending at a milestone; dependency-closed because every request in the prefix has its producer earlier in the same prefix.',
    }));
    const out = render(data(big));
    for (const line of out.split('\n')) expect(line.length).toBeLessThanOrEqual(VIEW_WIDTH);
    expect(out.split('\n').length).toBeLessThan(90);
  });

  it('keeps a lone rung an ordinary entry', () => {
    const single = render(data([rung(2)]));
    expect(single).not.toContain('ladder');
    expect(lineOf(single, 'Rung 2')).toContain('Step 1 → Step 2');
  });

  it('is announced in Polish with a plural of the count', () => {
    const pl = render(data(MIXED), 'pl');
    expect(lineOf(pl, 'drabina:')).toContain('4 szczeble');
  });
});

describe('the list is not cut', () => {
  it('shows 27 proposals of a real mix whole: 7 entries and one ladder', () => {
    const many = [...MIXED.slice(0, 3), ...Array.from({ length: 20 }, (_, i) => rung(i + 1))];
    const text = render(data(many));
    expect(text).not.toContain('more');
    for (let n = 1; n <= 20; n += 1) expect(text).toContain(`Rung ${String(n)} of the shop`);
  });

  it('says what happens to the rest when entries beyond the limit are left out', () => {
    const lots = Array.from({ length: 30 }, (_, i) => ({
      name: `Journey ${String(i)}`,
      steps: ['Do it'],
      patternType: 'semantic',
    }));
    const text = render(data(lots));
    expect(text).toContain('… 5 more, saved for the build — say what to look for');
  });
});

describe('API coverage line', () => {
  it('is printed also at 100%, in the same place', () => {
    const text = render(
      data(MIXED, { coverage: { covered: 10, total: 10, uncovered: [], more: 0 } }),
    );
    expect(text).toContain('10 of 10 operations · 0 outside the journeys');
    const partial = render(
      data(MIXED, { coverage: { covered: 8, total: 10, uncovered: ['X'], more: 0 } }),
    );
    const at = (t: string): number =>
      t.split('\n').findIndex((l) => l.includes(' of 10 operations'));
    expect(at(text)).toBe(at(partial));
  });

  it('is skipped when the project has no operations at all', () => {
    const text = render(
      data(MIXED, { coverage: { covered: 0, total: 0, uncovered: [], more: 0 } }),
    );
    expect(text).not.toContain('operations');
  });
});
