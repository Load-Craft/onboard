// Vitest file (*.spec.ts: see series.spec.ts).
//
// The editor of a traffic profile inside its block: opening for an edit or for a new profile, what the
// type selects, the validation of each field against the limits of `run_save_profile`, the live preview,
// the one fixed phrase the save puts in the prompt (and when it gives none), how a custom profile is
// handled, and that the editor draws native elements and sends nothing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { panelTexts } from '../../src/i18n.js';
import {
  EDITOR_LIMITS,
  EDITOR_TYPES,
  checkEditor,
  editEditor,
  editorPhrase,
  editorView,
  fieldsOf,
  newEditor,
  setField,
  type EditorState,
} from '../../src/panel/profileEditor.js';
import { parseProfileRows, profileFactOf, profilesBlock } from '../../src/panel/profiles.js';
import { START, withItem } from '../../src/panel/place.js';
import { shellTree } from '../../src/panel/shell.js';
import {
  buttonsOf,
  drawnLines,
  hotkeysOf,
  minWidth,
  textOfPanel,
  type PanelNode,
} from '../../src/panel/tree.js';

const pl = panelTexts('pl');
const en = panelTexts('en');
const STAMP = '2026-12-02T11:59:30.000Z';
const P1 = '5a1b2c3d-0001-4a00-8000-000000000001';
const P2 = '5a1b2c3d-0002-4a00-8000-000000000002';
const P3 = '5a1b2c3d-0003-4a00-8000-000000000003';

const LIST = {
  project_id: 'p',
  count: 3,
  shown: 3,
  items: [
    {
      id: P1,
      name: 'Smoke',
      type: 'at_once',
      users: 5,
      durationS: 60,
      rampS: null,
      isDefault: true,
    },
    {
      id: P2,
      name: 'Daily load',
      type: 'ramp',
      users: 50,
      durationS: 720,
      rampS: 120,
      isDefault: false,
    },
    {
      id: P3,
      name: 'Own shape',
      type: 'custom',
      users: 100,
      durationS: 900,
      rampS: 120,
      isDefault: false,
    },
  ],
  profile: null,
};
const known = () => {
  const parsed = parseProfileRows(LIST, STAMP);
  if (parsed === undefined) throw new Error('did not parse');
  return parsed;
};
const opened = (key: string): EditorState => {
  const fact = profileFactOf(known(), key);
  if (fact === undefined) throw new Error('no such profile');
  const state = editEditor(fact);
  if (state === 'custom') throw new Error('custom');
  return state;
};
const filled = (state: EditorState, values: Record<string, string>): EditorState =>
  Object.entries(values).reduce(
    (current, [field, value]) => setField(current, field as never, value),
    state,
  );

describe('opening the editor', () => {
  it('starts an edit from the values the profile has, with its name fixed', () => {
    const state = opened(P2);
    expect(state).toMatchObject({
      mode: 'edit',
      name: 'Daily load',
      type: 'ramp',
      users: '50',
      ramp: '2 min',
      duration: '12 min',
    });
  });

  it('does not open a custom profile: it has steps the editor cannot write, and a run refuses them', () => {
    const fact = profileFactOf(known(), P3);
    expect(fact?.type).toBe('custom');
    expect(fact === undefined ? undefined : editEditor(fact)).toBe('custom');
    expect(EDITOR_TYPES).not.toContain('custom');
  });

  it('starts a new profile from the template of a type, with no name', () => {
    const state = newEditor();
    expect(state).toMatchObject({ mode: 'new', name: '', type: 'ramp' });
    expect(state.users).toBe('50');
    expect(setField(state, 'type', 'constant')).toMatchObject({
      type: 'constant',
      users: '10',
      duration: '10 min',
    });
  });

  it('fills what an edit lacks from the template when the type changes, and keeps what it has', () => {
    const smoke = opened(P1);
    expect(smoke.ramp).toBe('');
    const ramp = setField(smoke, 'type', 'ramp');
    expect(ramp.users).toBe('5');
    expect(ramp.ramp).toBe('2 min');
  });
});

describe('the fields each type shows', () => {
  it.each([
    ['at_once', ['users']],
    ['constant', ['users', 'duration']],
    ['constant_concurrency', ['users', 'duration']],
    ['ramp', ['users', 'ramp', 'duration']],
    ['ramp_concurrency', ['users', 'ramp', 'duration']],
    ['soak', ['users', 'ramp', 'duration']],
    ['stress', ['users', 'ramp', 'duration']],
    ['spike', ['users', 'ramp', 'duration']],
  ] as const)('%s', (type, fields) => {
    expect(fieldsOf(type)).toEqual(fields);
  });
});

describe('validation', () => {
  const base = filled(newEditor(), { name: 'Evening' });
  const errorsOf = (state: EditorState) => checkEditor(pl, state).errors;

  it('accepts a complete new profile and returns the numbers', () => {
    const checked = checkEditor(pl, base);
    expect(checked.errors).toEqual({});
    expect(checked.values).toEqual({ users: 50, ramp: 120, duration: 600 });
  });

  it('asks for a name in words, and refuses quotes, a cut name and a masked one', () => {
    expect(errorsOf(setField(base, 'name', '  '))['name']).toBe('podaj nazwę');
    expect(errorsOf(setField(base, 'name', 'Say „hi”'))['name']).toBe('bez cudzysłowów');
    expect(errorsOf(setField(base, 'name', 'x'.repeat(101)))['name']).toBe('najwyżej 100 znaków');
    expect(
      errorsOf(setField(base, 'name', 'key sk-abcdefghijklmnopqrstuvwxyz0123456789'))['name'],
    ).toBe('nazwa zawiera tekst, który zostałby zamaskowany');
  });

  it('checks users as a whole number within the limits of the save tool', () => {
    expect(errorsOf(setField(base, 'users', ''))['users']).toBe('podaj wartość');
    expect(errorsOf(setField(base, 'users', 'dużo'))['users']).toBe('liczba całkowita, np. 100');
    expect(errorsOf(setField(base, 'users', '1.5'))['users']).toBe('liczba całkowita, np. 100');
    expect(errorsOf(setField(base, 'users', '0'))['users']).toBe('co najmniej 1');
    expect(errorsOf(setField(base, 'users', '1000001'))['users']).toBe('najwyżej 1000000');
    expect(errorsOf(setField(base, 'users', '1000000'))['users']).toBeUndefined();
    expect(errorsOf(setField(base, 'users', '1'))['users']).toBeUndefined();
  });

  it.each(['ramp', 'duration'] as const)('reads %s as a length of time with a unit', (field) => {
    const check = (raw: string) => checkEditor(pl, setField(base, field, raw));
    expect(check('90').values?.[field]).toBe(90);
    expect(check('90 s').values?.[field]).toBe(90);
    expect(check('2 min').values?.[field]).toBe(120);
    expect(check('2m').values?.[field]).toBe(120);
    expect(check('1 h').values?.[field]).toBe(3600);
    expect(check('24 h').values?.[field]).toBe(86400);
    expect(check('25 h').errors[field]).toBe('najwyżej 24 h');
    expect(check('0').errors[field]).toBe('co najmniej 1 s');
    expect(check('').errors[field]).toBe('podaj wartość');
    expect(check('soon').errors[field]).toBe('czas, np. 90 s, 2 min, 1 h');
  });

  it('does not check or require the fields a type does not show', () => {
    const smoke = filled(base, {
      type: 'at_once',
      ramp: 'rubbish',
      duration: '',
    });
    const checked = checkEditor(pl, smoke);
    expect(checked.errors).toEqual({});
    expect(checked.values).toEqual({ users: 10 });
  });

  it('says the errors in English too', () => {
    expect(checkEditor(en, setField(base, 'users', '0')).errors['users']).toBe('at least 1');
  });

  it('keeps the limits of the save tool: the same numbers and the same types as its schema', () => {
    const source = readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'mcp', 'src', 'tools', 'run', 'saveProfile.ts'),
      'utf8',
    );
    expect(source).toContain(`.max(${String(EDITOR_LIMITS.users.max)})`);
    expect(source).toContain(`.max(${String(EDITOR_LIMITS.duration.max)})`);
    expect(source).toContain('.max(120)');
    const enumBody = /type: z\s*\.enum\(\[([^\]]*)\]/u.exec(source)?.[1] ?? '';
    const listed = [...enumBody.matchAll(/'([a-z_]+)'/gu)].map((m) => m[1]);
    expect(listed.filter((type) => type !== 'custom')).toEqual([...EDITOR_TYPES]);
  });
});

describe('the preview', () => {
  const lines = (state: EditorState) =>
    editorView(pl, state, 100).preview.map((d) => `${d.label} ${d.value}`);

  it('shows the shape and the steps in words, and changes with the values', () => {
    const state = filled(newEditor(), {
      name: 'A',
      users: '100',
      ramp: '2 min',
      duration: '10 min',
    });
    const before = lines(state);
    expect(before.some((line) => /^Kształt [▁▂▃▄▅▆▇█]+ szczyt 100$/u.test(line))).toBe(true);
    expect(before).toContain('1 0→100 użytk. w 2 min');
    const after = lines(setField(state, 'users', '200'));
    expect(after).toContain('1 0→200 użytk. w 2 min');
    expect(after).not.toEqual(before);
    expect(lines(setField(state, 'type', 'at_once'))).toContain('1 10 użytk. naraz');
  });

  it('shows no shape while a number is not valid, and says so', () => {
    const state = filled(newEditor(), { name: 'A', users: 'x' });
    expect(editorView(pl, state, 100).preview).toEqual([
      { label: 'Podgląd', value: 'popraw pola, aby zobaczyć kształt' },
    ]);
  });
});

describe('the phrase', () => {
  const full = filled(newEditor(), {
    name: 'Evening',
    type: 'ramp',
    users: '100',
    ramp: '2 min',
    duration: '10 min',
  });

  it('creates: one fixed sentence with the name, the type and the numbers', () => {
    expect(editorPhrase(pl, full)).toEqual({
      phrase:
        'utwórz profil ruchu „Evening”: typ ramp, 100 użytkowników, narastanie 2 min, czas 10 min',
    });
    expect(editorPhrase(en, full)).toEqual({
      phrase:
        'create the traffic profile “Evening”: type ramp, 100 users, ramp-up 2 min, duration 10 min',
    });
  });

  it('saves an edit with the same sentence under the name of the profile', () => {
    const edit = filled(opened(P2), { users: '100', duration: '10 min' });
    expect(editorPhrase(pl, edit)).toEqual({
      phrase:
        'zapisz profil ruchu „Daily load”: typ ramp, 100 użytkowników, narastanie 2 min, czas 10 min',
    });
  });

  it('names only the fields the type shows, and says one user in the singular', () => {
    const smoke = filled(full, { type: 'at_once', users: '1' });
    expect(editorPhrase(pl, smoke)).toEqual({
      phrase: 'utwórz profil ruchu „Evening”: typ at_once, 1 użytkownik',
    });
  });

  it('gives no phrase for an edit that changes nothing, nor for values that are not valid', () => {
    expect(editorPhrase(pl, opened(P2))).toEqual({ why: 'unchanged' });
    expect(editorPhrase(pl, setField(full, 'users', '0'))).toEqual({
      why: 'invalid',
    });
    expect(editorPhrase(pl, setField(full, 'name', ''))).toEqual({
      why: 'invalid',
    });
  });

  it('a change of a field a type does not show is not a change', () => {
    const smoke = opened(P1);
    expect(editorPhrase(pl, setField(smoke, 'duration', '5 min'))).toEqual({
      why: 'unchanged',
    });
  });
});

describe('the editor in the block', () => {
  const ctx = {
    locale: 'pl',
    columns: 100,
    nowMs: Date.parse('2026-12-02T12:00:00Z'),
  } as const;
  const tree = (state: EditorState | undefined, columns = 100): PanelNode => {
    const place = withItem({ ...START, group: 'u', section: 1 }, 'profiles', P2);
    return shellTree({
      locale: 'pl',
      columns,
      rows: 40,
      place,
      blocks: [
        profilesBlock(
          known(),
          { ...ctx, columns },
          undefined,
          state === undefined ? undefined : editorView(pl, state, columns),
        ),
      ],
    });
  };
  const nodes = (node: PanelNode): PanelNode[] =>
    node.type === 'Box' ? [node, ...node.children.flatMap(nodes)] : [node];

  it('draws nothing of the editor while it is closed, and offers e and n on the row', () => {
    const root = tree(undefined);
    expect(nodes(root).some((n) => n.type === 'Input' || n.type === 'Select')).toBe(false);
    expect(hotkeysOf(root)).toEqual(expect.arrayContaining(['e', 'n', 'a', 'd']));
  });

  it('draws a Select for the type, Inputs for the numbers and Zapisz and Anuluj as Buttons', () => {
    const root = tree(filled(opened(P2), { users: '100' }));
    const all = nodes(root);
    const select = all.find((n) => n.type === 'Select');
    expect(select).toMatchObject({ type: 'Select', field: 'type' });
    const inputs = all.flatMap((n) => (n.type === 'Input' ? [n.field] : []));
    expect(inputs).toEqual(['users', 'ramp', 'duration']);
    const labels = buttonsOf(root).map((b) => b.props.label);
    expect(labels).toEqual(expect.arrayContaining(['Zapisz', 'Anuluj']));
    expect(all.find((n) => n.type === 'Input' && n.field === 'users')).toMatchObject({
      props: { value: '100' },
    });
  });

  it('shows the error in words next to the field', () => {
    const root = tree(filled(opened(P2), { users: '0' }));
    const text = drawnLines(root as never).join('\n');
    expect(text).toContain('co najmniej 1');
  });

  it('takes the row actions away while the editor is open, so no hotkey is typed twice', () => {
    const root = tree(newEditor());
    const keys = hotkeysOf(root);
    expect(keys).not.toContain('e');
    expect(keys).not.toContain('n');
    expect(keys).not.toContain('d');
    expect(new Set(keys).size).toBe(keys.length);
    expect(textOfPanel(root)).toContain('Nowy profil ruchu');
  });

  it.each([65, 116, 156])('fits %i columns: nothing needs more than the pane gave', (columns) => {
    const root = tree(filled(newEditor(), { name: 'Evening', users: 'x' }), columns);
    expect(minWidth(root)).toBeLessThanOrEqual(columns);
  });
});
