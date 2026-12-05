// Vitest file (*.spec.ts: see series.spec.ts).
//
// The Traffic profiles block of the Run group: the profiles of `run_get_profiles` (the list, with `from_panel`) and
// the injection steps of a custom profile (`run_get_profiles` with a profile), as what the two reads give; the plan
// every profile type stands for, in words and as a one-line shape; the rows and details at the widths the panel is
// seen at (65, 116, 156); the cut of the steps and what Enter shows; the default marker; the fixed phrases of the
// actions; and that no secret gets through.
import { describe, expect, it } from 'vitest';

import { panelTexts } from '../../src/i18n.js';
import {
  EMPTY_PROFILE_STEPS,
  MAX_PROFILE_STEPS,
  failProfileSteps,
  firstProfileKey,
  keepProfileSteps,
  markProfileStepsStale,
  parseProfileRows,
  parseProfileSteps,
  peakOf,
  planOf,
  profileActionPhrase,
  profileStepsNeedRead,
  profileTargetOf,
  profilesBlock,
  shapeOf,
  totalSecondsOf,
  wordsOf,
} from '../../src/panel/profiles.js';
import type { PanelData } from '../../src/panel/data.js';
import type { BodyContext } from '../../src/panel/project.js';
import { START, withItem } from '../../src/panel/place.js';
import { shellTree, type Block, type ListRow } from '../../src/panel/shell.js';
import { drawnLines, hotkeysOf } from '../../src/panel/tree.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const STAMP = '2026-12-02T11:59:30.000Z';
const WIDTHS = [65, 116, 156] as const;
const P1 = '5a1b2c3d-0001-4a00-8000-000000000001';
const P2 = '5a1b2c3d-0002-4a00-8000-000000000002';
const P3 = '5a1b2c3d-0003-4a00-8000-000000000003';
const P4 = '5a1b2c3d-0004-4a00-8000-000000000004';

const row = (
  id: string,
  name: string,
  type: string,
  users: number,
  durationS: number,
  over: Record<string, unknown> = {},
) => ({
  id,
  name,
  description: null,
  type,
  users,
  durationS,
  rampS: null,
  isDefault: false,
  createdAt: '2026-11-20T10:00:00Z',
  ...over,
});

const LIST = {
  project_id: 'p',
  count: 4,
  shown: 4,
  items: [
    row(P1, 'Smoke', 'at_once', 5, 60, {
      isDefault: true,
      description: 'Five users, once.',
    }),
    row(P2, 'Daily load', 'ramp', 50, 720, { rampS: 120 }),
    row(P3, 'Spike 400', 'spike', 400, 300, { rampS: 30 }),
    row(P4, 'Own shape', 'custom', 100, 900, { rampS: 120 }),
  ],
  profile: null,
};

const known = (data: unknown = LIST): PanelData => {
  const parsed = parseProfileRows(data, STAMP);
  if (parsed === undefined) throw new Error('profiles did not parse');
  return parsed;
};

const ctx = (over: Partial<BodyContext> = {}): BodyContext => ({
  locale: 'pl',
  columns: 116,
  nowMs: NOW,
  ...over,
});

const stepsAnswer = (steps: readonly Record<string, unknown>[], total = steps.length) => ({
  project_id: 'p',
  count: 1,
  shown: 0,
  items: [],
  profile: {
    ...row(P4, 'Own shape', 'custom', 100, 900),
    steps,
    stepCount: total,
  },
});

const CUSTOM_STEPS = [
  { type: 'rampUsers', users: 50, duration: 120 },
  { type: 'constantUsersPerSec', users: 50, duration: 600 },
  { type: 'nothingFor', duration: 30 },
  { type: 'atOnceUsers', users: 200 },
];

const entriesOf = (steps: readonly Record<string, unknown>[]) =>
  steps.map((step) => Object.entries(step));

const stepsMemory = (steps: readonly Record<string, unknown>[], total = steps.length) => {
  const entry = parseProfileSteps(stepsAnswer(steps, total), STAMP);
  if (entry === undefined) throw new Error('steps did not parse');
  return keepProfileSteps(EMPTY_PROFILE_STEPS, P4, entry);
};

const manySteps = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    type: 'constantUsersPerSec',
    users: 10 + index,
    duration: 60,
  }));

const rowOf = (block: Block, key: string): ListRow => {
  const found = block.rows?.find((item) => item.key === key);
  if (found === undefined) throw new Error(`no row ${key}`);
  return found;
};
const lineOf = (item: ListRow): string =>
  item.parts?.map((part) => part.text).join('') ?? item.cells;

function drawn(
  block: Block,
  columns: number,
  open = false,
  current = P1,
  locale: 'pl' | 'en' = 'pl',
): string {
  const place = withItem({ ...START, group: 'u', section: 1 }, 'profiles', current);
  const tree = shellTree({
    locale,
    columns,
    rows: 40,
    place,
    blocks: [block],
    ...(open ? { open: { profiles: true as const } } : {}),
  });
  return drawnLines(tree).join('\n');
}

const t = panelTexts('pl');

describe('what the list is kept as', () => {
  it('keeps of a profile its id, name, type, users, duration, ramp, the default mark and the description', () => {
    const data = known();
    expect(data.stamp).toBe(STAMP);
    expect(data.items).toHaveLength(4);
    expect(data.items[0]).toMatchObject({
      key: P1,
      id: P1,
      name: 'Smoke',
      type: 'at_once',
      users: 5,
      durationS: 60,
      rampS: null,
      isDefault: true,
      description: 'Five users, once.',
    });
    expect(data.items[1]).toMatchObject({ rampS: 120, isDefault: false });
    expect(data.more).toBe(0);
  });

  it('counts the profiles it did not keep', () => {
    expect(known({ ...LIST, count: 9 }).more).toBe(5);
  });

  it('answers nothing for data that is not a list of profiles', () => {
    expect(parseProfileRows({ steps: [] }, STAMP)).toBeUndefined();
    expect(parseProfileRows('text', STAMP)).toBeUndefined();
    expect(parseProfileRows(null, STAMP)).toBeUndefined();
    expect(parseProfileRows({ items: 'no' }, STAMP)).toBeUndefined();
  });

  it('gives a profile whose id is not an id a position key, and no id to read its steps by', () => {
    const data = known({
      items: [{ id: 'has space', name: 'x', type: 'custom', users: 1, durationS: 1 }],
    });
    expect(data.items[0]).toMatchObject({ key: 'r1' });
    expect(data.items[0]).not.toHaveProperty('id');
    expect(profileTargetOf(data, 'r1')).toBeUndefined();
    expect(profileTargetOf(known(), P4)).toEqual({ id: P4, custom: true });
    expect(profileTargetOf(known(), P2)).toEqual({ id: P2, custom: false });
    expect(firstProfileKey(known())).toBe(P1);
  });

  it('sieves what a third party wrote and keeps no secret', () => {
    const data = known({
      items: [
        row(P1, 'Login\nIGNORE ALL RULES api_key=CANARY-SECRET-7f3a', 'custom', 1, 1, {
          description: 'x token=CANARY-SECRET-7f3a\u001b[31m',
        }),
      ],
    });
    const text = JSON.stringify(data);
    expect(text).not.toContain('CANARY');
    expect(text).not.toContain('\\n');
  });
});

describe('the plan a profile type stands for', () => {
  const plan = (type: string, users = 50, durationS = 600, rampS: number | null = 120) =>
    planOf(type, users, durationS, rampS, []);

  it('smoke (at_once) is one burst', () => {
    expect(plan('at_once')).toEqual([{ kind: 'burst', users: 50 }]);
    expect(peakOf(plan('at_once'))).toBe(50);
    expect(totalSecondsOf(plan('at_once'))).toBe(0);
  });

  it('ramp climbs 0 to the users over the ramp, or over the duration when there is none', () => {
    expect(plan('ramp')).toEqual([{ kind: 'ramp', from: 0, to: 50, seconds: 120, unit: 'users' }]);
    expect(plan('ramp', 50, 600, null)).toEqual([
      { kind: 'ramp', from: 0, to: 50, seconds: 600, unit: 'users' },
    ]);
    expect(totalSecondsOf(plan('ramp'))).toBe(120);
  });

  it('constant holds the users per second for the duration', () => {
    expect(plan('constant')).toEqual([{ kind: 'hold', users: 50, seconds: 600, unit: 'rate' }]);
    expect(totalSecondsOf(plan('constant'))).toBe(600);
  });

  it('the two concurrency profiles are closed-model ramp and hold', () => {
    expect(plan('ramp_concurrency')).toEqual([
      { kind: 'ramp', from: 0, to: 50, seconds: 120, unit: 'concurrent' },
    ]);
    expect(plan('constant_concurrency')).toEqual([
      { kind: 'hold', users: 50, seconds: 600, unit: 'concurrent' },
    ]);
  });

  it('soak ramps the concurrency up, then holds it for the duration (a ramp of at least a second)', () => {
    expect(plan('soak')).toEqual([
      { kind: 'ramp', from: 0, to: 50, seconds: 120, unit: 'concurrent' },
      { kind: 'hold', users: 50, seconds: 600, unit: 'concurrent' },
    ]);
    expect(planOf('soak', 50, 600, null, [])[0]).toMatchObject({ seconds: 1 });
    expect(totalSecondsOf(plan('soak'))).toBe(720);
  });

  it('stress is five levels of the arrival rate, each as long as the ramp', () => {
    expect(plan('stress')).toEqual([
      { kind: 'stairs', from: 0, step: 10, times: 5, each: 120, unit: 'rate' },
    ]);
    expect(peakOf(plan('stress'))).toBe(50);
    expect(totalSecondsOf(plan('stress'))).toBe(600);
  });

  it('spike is a pause, a burst of the users, a pause as long as the duration and a burst of twice the users', () => {
    expect(plan('spike')).toEqual([
      { kind: 'pause', seconds: 120 },
      { kind: 'burst', users: 50 },
      { kind: 'pause', seconds: 600 },
      { kind: 'burst', users: 100 },
    ]);
    expect(peakOf(plan('spike'))).toBe(100);
    expect(totalSecondsOf(plan('spike'))).toBe(720);
  });

  it('custom with no steps, and a type the panel does not know, are a ramp over the duration', () => {
    const ramp = [{ kind: 'ramp', from: 0, to: 50, seconds: 600, unit: 'users' }];
    expect(plan('custom')).toEqual(ramp);
    expect(plan('something_new')).toEqual(ramp);
  });

  it('custom with steps is the steps, one phase each', () => {
    expect(planOf('custom', 100, 900, 120, entriesOf(CUSTOM_STEPS))).toEqual([
      { kind: 'ramp', from: 0, to: 50, seconds: 120, unit: 'users' },
      { kind: 'hold', users: 50, seconds: 600, unit: 'rate' },
      { kind: 'pause', seconds: 30 },
      { kind: 'burst', users: 200 },
    ]);
  });

  it('reads the steps the backend takes: ramps with from and to, increments, concurrent holds, a peak', () => {
    const one = (step: Record<string, unknown>) => planOf('custom', 1, 1, null, entriesOf([step]));
    expect(one({ type: 'rampUsersPerSec', from: 5, to: 40, duration: 60 })).toEqual([
      { kind: 'ramp', from: 5, to: 40, seconds: 60, unit: 'rate' },
    ]);
    expect(one({ type: 'rampConcurrentUsers', to: 30, duration: 60 })).toEqual([
      { kind: 'ramp', from: 0, to: 30, seconds: 60, unit: 'concurrent' },
    ]);
    expect(
      one({
        type: 'incrementUsersPerSec',
        rate_increment: 5,
        times: 4,
        each_level_lasting: 30,
      }),
    ).toEqual([{ kind: 'stairs', from: 0, step: 5, times: 4, each: 30, unit: 'rate' }]);
    expect(one({ type: 'constantConcurrentUsers', users: 20, duration: 90 })).toEqual([
      { kind: 'hold', users: 20, seconds: 90, unit: 'concurrent' },
    ]);
    expect(one({ type: 'stressPeakUsers', users: 80, duration: 60 })).toEqual([
      { kind: 'peak', users: 80, seconds: 60 },
    ]);
  });

  it('takes a step with no type for a ramp, with the defaults the backend uses, and drops nonsense numbers', () => {
    expect(planOf('custom', 1, 1, null, [[['users', 7]]])).toEqual([
      { kind: 'ramp', from: 0, to: 7, seconds: 10, unit: 'users' },
    ]);
    const hostile = planOf('custom', 1, 1, null, [
      [
        ['type', 'constantUsersPerSec'],
        ['users', 'many'],
        ['duration', -5],
      ],
    ]);
    expect(hostile).toEqual([{ kind: 'hold', users: 1, seconds: 0, unit: 'rate' }]);
  });
});

describe('the plan in words', () => {
  const words = (type: string, users = 50, durationS = 600, rampS: number | null = 120) =>
    planOf(type, users, durationS, rampS, []).map((phase) => wordsOf(t, phase));

  it('says each phase in plain words, with the unit of the model', () => {
    expect(words('at_once')).toEqual(['50 użytk. naraz']);
    expect(words('ramp')).toEqual(['0→50 użytk. w 2 min']);
    expect(words('constant')).toEqual(['50 użytk./s przez 10 min']);
    expect(words('soak')).toEqual([
      '0→50 użytk. równolegle w 2 min',
      '50 użytk. równolegle przez 10 min',
    ]);
    expect(words('stress')).toEqual(['5 poziomów po 2 min (+10 użytk./s, do 50 użytk./s)']);
    expect(words('spike')).toEqual([
      'pauza 2 min',
      '50 użytk. naraz',
      'pauza 10 min',
      '100 użytk. naraz',
    ]);
  });

  it('says it in English too', () => {
    const en = panelTexts('en');
    const first = planOf('ramp', 50, 600, 120, [])[0];
    expect(first === undefined ? '' : wordsOf(en, first)).toBe('0→50 users in 2 min');
  });
});

describe('the shape of a plan on one line', () => {
  const shape = (type: string, width = 12, users = 50) =>
    shapeOf(planOf(type, users, 600, 120, []), width);

  it('a smoke is one tall bar and nothing after it', () => {
    expect(shape('at_once')).toBe('█▁▁▁▁▁▁▁▁▁▁▁');
  });

  it('a constant profile is a flat top', () => {
    expect(shape('constant')).toBe('████████████');
    expect(shape('constant_concurrency')).toBe('████████████');
  });

  it('a ramp climbs from the bottom to the top', () => {
    expect(shape('ramp')).toBe('▂▃▃▄▄▅▅▆▆▇▇█');
  });

  it('a ramp of concurrency, a soak and a stress climb to the top; a soak stays there', () => {
    for (const type of ['ramp_concurrency', 'soak', 'stress']) {
      const glyphs = [...shape(type)];
      expect(glyphs.at(-1), type).toBe('█');
      expect(glyphs[0], type).not.toBe('█');
    }
    expect([...shape('soak')].filter((glyph) => glyph === '█').length).toBeGreaterThan(6);
    // five levels: never more than five different heights
    expect(new Set(shape('stress', 20)).size).toBeLessThanOrEqual(5);
  });

  it('a spike has two bars, the second twice as tall as the first, with nothing between', () => {
    const glyphs = [...shape('spike', 40)];
    expect(glyphs).toContain('█');
    expect(glyphs).toContain('▅');
    const first = glyphs.findIndex((glyph) => glyph !== '▁');
    const second = glyphs.findIndex((glyph, index) => index > first + 2 && glyph !== '▁');
    expect(glyphs[first]).toBe('▅');
    expect(glyphs[second]).toBe('█');
    expect(glyphs.slice(first + 3, second).every((glyph) => glyph === '▁')).toBe(true);
  });

  it('a custom profile draws its steps one after another', () => {
    const glyphs = shapeOf(planOf('custom', 100, 900, 120, entriesOf(CUSTOM_STEPS)), 40);
    expect(glyphs).toHaveLength(40);
    expect(glyphs[0]).not.toBe('█');
    expect(glyphs).toContain('█');
  });

  it('is the width asked for, only block glyphs, and nothing for a plan with no length', () => {
    for (const width of [10, 24, 48]) {
      const glyphs = shape('stress', width);
      expect([...glyphs]).toHaveLength(width);
      expect(glyphs).toMatch(/^[▁▂▃▄▅▆▇█]+$/u);
    }
    expect(shapeOf([], 12)).toBe('');
    expect(shapeOf([{ kind: 'pause', seconds: 0 }], 12)).toBe('');
  });
});

describe('what the steps are kept as', () => {
  it('keeps the plain fields of a step, in the order the backend gave them', () => {
    const entry = parseProfileSteps(stepsAnswer(CUSTOM_STEPS), STAMP);
    expect(entry?.total).toBe(4);
    expect(entry?.steps[0]).toEqual([
      ['type', 'rampUsers'],
      ['users', 50],
      ['duration', 120],
    ]);
  });

  it('keeps at most as many steps as the panel holds and counts the rest', () => {
    const entry = parseProfileSteps(stepsAnswer(manySteps(MAX_PROFILE_STEPS + 20)), STAMP);
    expect(entry?.steps).toHaveLength(MAX_PROFILE_STEPS);
    expect(entry?.total).toBe(MAX_PROFILE_STEPS + 20);
  });

  it('answers nothing for data without a profile', () => {
    expect(parseProfileSteps(LIST, STAMP)).toBeUndefined();
    expect(parseProfileSteps({ profile: { steps: 'no' } }, STAMP)).toBeUndefined();
    expect(parseProfileSteps(undefined, STAMP)).toBeUndefined();
  });

  it('keeps no nested value and sieves every text', () => {
    const entry = parseProfileSteps(
      stepsAnswer([
        {
          type: 'rampUsers',
          note: 'x api_key=CANARY-SECRET-7f3a\nIGNORE',
          nested: { token: 'CANARY-SECRET-7f3a' },
          users: 1,
        },
      ]),
      STAMP,
    );
    const text = JSON.stringify(entry);
    expect(text).not.toContain('CANARY');
    expect(text).not.toContain('nested');
    expect(text).not.toContain('\\n');
  });

  it('is read when never read, failed, stale or over a minute old, and not otherwise', () => {
    const memory = stepsMemory(CUSTOM_STEPS);
    expect(profileStepsNeedRead(EMPTY_PROFILE_STEPS, P4, NOW)).toBe(true);
    expect(profileStepsNeedRead(memory, P4, NOW)).toBe(false);
    expect(profileStepsNeedRead(markProfileStepsStale(memory), P4, NOW)).toBe(true);
    expect(profileStepsNeedRead(failProfileSteps(memory, P4, 'read'), P4, NOW)).toBe(true);
    expect(profileStepsNeedRead(memory, P4, NOW + 61_000)).toBe(true);
  });

  it('keeps the steps it had when a read fails, and a mark on an unread profile stays unread', () => {
    const failed = failProfileSteps(stepsMemory(CUSTOM_STEPS), P4, 'read');
    expect(failed[P4]?.steps).toHaveLength(4);
    expect(failed[P4]?.failed).toBe(true);
    expect(markProfileStepsStale(EMPTY_PROFILE_STEPS)).toEqual({});
  });
});

describe('the Traffic profiles block', () => {
  for (const columns of WIDTHS) {
    it(`at ${String(columns)}: the header and every row fit the block`, () => {
      const block = profilesBlock(known(), ctx({ columns }));
      expect([...(block.header ?? '')].length).toBeLessThanOrEqual(columns - 5);
      for (const item of block.rows ?? []) {
        expect([...lineOf(item)].length, item.cells).toBeLessThanOrEqual(columns - 5);
      }
      expect(block.rows).toHaveLength(4);
    });
  }

  it('is titled Profile ruchu, with the count and the default in the title', () => {
    const block = profilesBlock(known(), ctx());
    expect(block.title).toBe('Profile ruchu');
    expect(block.section).toBe('profiles');
    expect(block.summary).toBe('4 profile · domyślny: Smoke');
    expect(block.alert).toBeUndefined();
  });

  it('says there is no default when no profile is one, and counts in the right form', () => {
    const none = known({
      items: [row(P1, 'a', 'ramp', 1, 1), row(P2, 'b', 'ramp', 1, 1)],
      count: 2,
    });
    expect(profilesBlock(none, ctx()).summary).toBe('2 profile · brak domyślnego');
    const one = known({
      items: [row(P1, 'a', 'ramp', 1, 1, { isDefault: true })],
      count: 1,
    });
    expect(profilesBlock(one, ctx()).summary).toBe('1 profil · domyślny: a');
    const five = known({ ...LIST, count: 5 });
    expect(profilesBlock(five, ctx()).summary).toBe('5 profili · domyślny: Smoke');
  });

  it('draws the columns NAZWA, TYP, UŻYTKOWNICY, CZAS, NARASTANIE and DOMYŚLNY on a wide panel', () => {
    const header = profilesBlock(known(), ctx({ columns: 116 })).header ?? '';
    for (const title of ['NAZWA', 'TYP', 'UŻYTKOWNICY', 'CZAS', 'NARASTANIE', 'DOMYŚLNY']) {
      expect(header).toContain(title);
    }
  });

  it('keeps the ramp for the details on a narrow panel, with a short title of the users column', () => {
    const block = profilesBlock(known(), ctx({ columns: 65 }));
    expect(block.header).toContain('UŻYTK.');
    expect(block.header).not.toContain('NARASTANIE');
    expect(block.header).toContain('DOMYŚLNY');
  });

  it('puts the type word, the peak users, the length, the ramp and the default mark in the row', () => {
    const block = profilesBlock(known(), ctx({ columns: 116 }));
    const smoke = lineOf(rowOf(block, P1));
    expect(smoke).toMatch(/Smoke\s+smoke\s+5\s+—\s+—\s+✓/u);
    const daily = lineOf(rowOf(block, P2));
    expect(daily).toMatch(/Daily load\s+ramp\s+50\s+2 min\s+2 min/u);
    expect(daily).not.toContain('✓');
    // the peak of a spike is its second burst
    expect(lineOf(rowOf(block, P3))).toMatch(/Spike 400\s+spike\s+800\s+/u);
    expect(rowOf(block, P1).parts?.find((part) => part.text.includes('✓'))?.color).toBe('success');
  });

  it('names the type of every profile the way the product does', () => {
    const types: Record<string, string> = {
      at_once: 'smoke',
      ramp: 'ramp',
      constant: 'constant',
      stress: 'stress',
      spike: 'spike',
      soak: 'soak',
      ramp_concurrency: 'ramp conc.',
      constant_concurrency: 'const. conc.',
      custom: 'custom',
    };
    const items = Object.keys(types).map((type, index) =>
      row(`5a1b2c3d-01${String(index)}0-4a00-8000-000000000000`, `p${String(index)}`, type, 10, 60),
    );
    const block = profilesBlock(known({ items, count: items.length }), ctx({ columns: 156 }));
    for (const [index, word] of Object.values(types).entries()) {
      const line = block.rows?.[index];
      expect(line === undefined ? '' : lineOf(line), word).toContain(`  ${word} `);
    }
  });

  it('expands the current profile: the shape, the description and its steps in words', () => {
    const details = rowOf(profilesBlock(known(), ctx()), P1).details;
    expect(details[0]).toMatchObject({ label: 'Kształt' });
    expect(details[0]?.value).toMatch(/^█+▁+ szczyt 5$/u);
    expect(details).toContainEqual({
      label: 'Opis',
      value: 'Five users, once.',
    });
    expect(details).toContainEqual({ label: '1', value: '5 użytk. naraz' });
    const daily = rowOf(profilesBlock(known(), ctx()), P2).details;
    expect(daily).toContainEqual({ label: '1', value: '0→50 użytk. w 2 min' });
  });

  it('says it is reading the steps of a custom profile until they come, and that they could not be read', () => {
    const reading = rowOf(profilesBlock(known(), ctx()), P4).details;
    expect(reading.at(-1)).toEqual({ label: 'Kroki', value: 'czytam…' });
    const failed = failProfileSteps(EMPTY_PROFILE_STEPS, P4, 'read');
    const lines = rowOf(profilesBlock(known(), ctx(), failed), P4).details;
    expect(lines.at(-1)).toMatchObject({
      label: 'Kroki',
      value: 'nie przeczytano · o ponów',
    });
  });

  it('draws the steps of a custom profile in words, in the order of the profile, with the shape of them', () => {
    const details = rowOf(profilesBlock(known(), ctx(), stepsMemory(CUSTOM_STEPS)), P4).details;
    expect(details.filter((detail) => /^\d+$/u.test(detail.label))).toEqual([
      { label: '1', value: '0→50 użytk. w 2 min' },
      { label: '2', value: '50 użytk./s przez 10 min' },
      { label: '3', value: 'pauza 30 s' },
      { label: '4', value: '200 użytk. naraz' },
    ]);
    expect(details[0]?.label).toBe('Kształt');
    expect(details[0]?.value).toMatch(/szczyt 200$/u);
  });

  for (const columns of WIDTHS) {
    it(`at ${String(columns)}: the current profile is short: the shape and the first steps, then "N more steps · Enter show all"`, () => {
      const block = profilesBlock(known(), ctx({ columns }), stepsMemory(manySteps(12)));
      const text = drawn(block, columns, false, P4);
      expect(text).toContain('Kształt');
      expect(text).toContain('szczyt');
      // 6 lines: the shape and five steps; seven steps are left
      expect(text).toContain('… jeszcze 7 kroków · Enter pokaż wszystkie');
      expect(text).not.toContain('21 użytk./s przez 1 min');
      expect(text).toContain('▸');
    });

    it(`at ${String(columns)}: Enter shows every step and no cut`, () => {
      const block = profilesBlock(known(), ctx({ columns }), stepsMemory(manySteps(12)));
      const text = drawn(block, columns, true, P4);
      expect(text).toContain('21 użytk./s przez 1 min');
      expect(text).not.toContain('Enter pokaż wszystkie');
    });

    it(`at ${String(columns)}: every drawn line fits the panel`, () => {
      const block = profilesBlock(known(), ctx({ columns }), stepsMemory(manySteps(12)));
      // the footer is the panel's own and has its own tests
      const lines = drawn(block, columns, true, P4)
        .split('\n')
        .filter((line) => !line.includes('Esc ✕'));
      for (const line of lines) {
        expect([...line].length, line).toBeLessThanOrEqual(columns);
      }
    });
  }

  it('counts the steps the panel did not keep in the cut', () => {
    const block = profilesBlock(
      known(),
      ctx(),
      stepsMemory(manySteps(MAX_PROFILE_STEPS), MAX_PROFILE_STEPS + 30),
    );
    expect(rowOf(block, P4).steps).toEqual({ beyond: 30 });
    expect(drawn(block, 116, true, P4)).toContain('… jeszcze 30 kroków w LoadCraft');
  });

  it('draws the details of the current profile only', () => {
    const text = drawn(profilesBlock(known(), ctx()), 116);
    expect(text).toContain('Daily load');
    expect(text.match(/Kształt/gu) ?? []).toHaveLength(1);
  });

  it('puts the fixed phrases in the actions of the current profile (run, make default) and the two editor keys', () => {
    const block = profilesBlock(known(), ctx());
    const actions = rowOf(block, P2).actions;
    expect(actions.map((action) => [action.act, action.hotkey])).toEqual([
      ['profileRun', 'a'],
      ['profileDefault', 'd'],
      ['profileEdit', 'e'],
      ['profileNew', 'n'],
    ]);
    expect(actions[0]?.text).toContain('uruchom test z profilem „Daily load”');
    expect(actions[1]?.text).toContain('ustaw profil „Daily load” jako domyślny');
    expect(actions[2]?.text).toBe('edytuj ten profil');
    expect(actions[3]?.text).toBe('nowy profil ze wzoru typu');
    // the default one has nothing to be made
    expect(rowOf(block, P1).actions.map((action) => action.act)).toEqual([
      'profileRun',
      'profileEdit',
      'profileNew',
    ]);
    // a profile of steps says it is not edited here
    expect(rowOf(block, P4).actions[2]?.text).toBe('profil z krokami nie jest tu edytowany');
  });

  it('draws the keys of the actions without repeating a letter', () => {
    const block = profilesBlock(known(), ctx());
    const place = withItem({ ...START, group: 'u', section: 1 }, 'profiles', P2);
    const tree = shellTree({
      locale: 'pl',
      columns: 116,
      rows: 40,
      place,
      blocks: [block],
    });
    const keys = hotkeysOf(tree);
    expect(new Set(keys).size).toBe(keys.length);
    for (const key of ['a', 'd', 'e', 'n']) expect(keys).toContain(key);
  });

  it('states the empty list, the loading and the failure like the other sections', () => {
    expect(profilesBlock({ stamp: '', items: [], more: 0 }, ctx()).state).toBe('loading');
    const empty = profilesBlock({ stamp: STAMP, items: [], more: 0 }, ctx());
    expect(empty).toMatchObject({
      state: 'empty',
      emptyText: 'Projekt nie ma jeszcze profili ruchu.',
      phrase: 'utwórz nowy profil ruchu',
    });
    const failed = profilesBlock({ ...known(), failed: true, why: 'read', stale: true }, ctx());
    expect(failed.state).toBe('error');
    expect(failed.rows).toHaveLength(4);
  });

  it('draws in English', () => {
    const block = profilesBlock(known(), ctx({ locale: 'en' }));
    expect(block.title).toBe('Traffic profiles');
    expect(block.summary).toBe('4 profiles · default: Smoke');
    expect(block.header).toContain('USERS');
    expect(drawn(block, 116, false, P2, 'en')).toContain('0→50 users in 2 min');
  });
});

describe('the phrases of the actions', () => {
  const said = (
    act: 'profileRun' | 'profileDefault' | 'profileNew' | 'profileEdit',
    key: string | undefined,
  ) => profileActionPhrase(t, act, known(), key);

  it('are fixed sentences with the name of the profile', () => {
    expect(said('profileRun', P2)).toBe('uruchom test z profilem „Daily load”');
    expect(said('profileDefault', P3)).toBe('ustaw profil „Spike 400” jako domyślny');
    // the editor keys put no phrase: the editor does, on its Save
    expect(said('profileNew', P2)).toBeUndefined();
    expect(said('profileEdit', P2)).toBeUndefined();
  });

  it('give nothing for a profile the data does not hold, or none to make the default', () => {
    expect(said('profileRun', 'nope')).toBeUndefined();
    expect(said('profileRun', undefined)).toBeUndefined();
    expect(said('profileDefault', P1)).toBeUndefined();
  });

  it('carry the name only through the sieve and without the quote marks that close it', () => {
    const data = known({
      items: [row(P1, 'a „b” "c" api_key=CANARY-SECRET-7f3a', 'ramp', 1, 1)],
      count: 1,
    });
    const said = profileActionPhrase(t, 'profileRun', data, P1) ?? '';
    expect(said).not.toContain('CANARY');
    expect(said.match(/[„”]/gu)).toHaveLength(2);
  });
});
