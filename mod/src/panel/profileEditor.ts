/**
 * The editor of a traffic profile, inside the block of the profiles: what the person has typed (raw texts, in the
 * module's memory only), what each type shows, the check of every field against the limits of `run_save_profile`,
 * the preview of the load it stands for, and the one fixed phrase the save puts in the prompt. Pure functions: no
 * `$`, no tool call, nothing is sent from here. The person reads the phrase, may change it and sends it; the tool
 * then asks for consent as for any call of the model.
 *
 * What it does not do: it does not offer `custom` (a profile of steps the editor cannot write, and a run refuses a
 * stored profile with steps), it does not rename a profile (the phrase finds the profile by its name) and it does
 * not touch the default mark or the description.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { LIMIT, safe } from '../safe.js';
import { NAME_LIMIT, plainName } from './phrases.js';
import type { Fact } from './profiles.js';
import { peakOf, planOf, shapeOf, typeWord, wordsOf } from './profiles.js';
import { valueBudget } from './project.js';
import { duration } from './settings.js';
import type { Detail, EditorDraw, EditorField } from './shell.js';

/** The types the editor offers: those of the save tool but `custom`. */
export const EDITOR_TYPES = [
  'at_once',
  'ramp',
  'constant',
  'stress',
  'spike',
  'soak',
  'ramp_concurrency',
  'constant_concurrency',
] as const;

export type EditorType = (typeof EDITOR_TYPES)[number];

/** The limits of the save tool (`users`, `duration_seconds`, `ramp_duration_seconds`; a name) held by a test. */
export const EDITOR_LIMITS = {
  users: { min: 1, max: 1_000_000 },
  duration: { min: 1, max: 86_400 },
  ramp: { min: 1, max: 86_400 },
  name: { max: NAME_LIMIT },
} as const;

export type FieldName = 'name' | 'type' | 'users' | 'ramp' | 'duration';
type NumberField = 'users' | 'ramp' | 'duration';

export interface EditorState {
  readonly mode: 'new' | 'edit';
  /** The key of the row the edit started from. */
  readonly key?: string;
  readonly name: string;
  readonly type: string;
  readonly users: string;
  readonly ramp: string;
  readonly duration: string;
  /** What the profile had when the edit began: an edit that ends equal to it says nothing. */
  readonly original?: {
    readonly type: string;
    readonly users: number;
    readonly ramp: number | null;
    readonly duration: number;
  };
}

const isType = (value: string): value is EditorType =>
  (EDITOR_TYPES as readonly string[]).includes(value);

/** The numbers a type shows: a smoke is its users, a constant profile adds a length, the rest also a ramp. */
export function fieldsOf(type: string): readonly NumberField[] {
  switch (type) {
    case 'at_once':
      return ['users'];
    case 'constant':
    case 'constant_concurrency':
      return ['users', 'duration'];
    default:
      return ['users', 'ramp', 'duration'];
  }
}

const TEMPLATES: Readonly<Record<EditorType, { users: number; ramp: number; duration: number }>> = {
  at_once: { users: 10, ramp: 0, duration: 0 },
  ramp: { users: 50, ramp: 120, duration: 600 },
  ramp_concurrency: { users: 50, ramp: 120, duration: 600 },
  constant: { users: 10, ramp: 0, duration: 600 },
  constant_concurrency: { users: 10, ramp: 0, duration: 600 },
  soak: { users: 50, ramp: 120, duration: 3600 },
  stress: { users: 50, ramp: 60, duration: 600 },
  spike: { users: 100, ramp: 30, duration: 300 },
};

function templateOf(type: string, field: NumberField): string {
  const template = isType(type) ? TEMPLATES[type] : undefined;
  if (template === undefined || !fieldsOf(type).includes(field)) return '';
  return field === 'users' ? String(template.users) : duration(template[field]);
}

/** A new profile, from the template of a ramp. */
export function newEditor(): EditorState {
  return withType(
    { mode: 'new', name: '', type: 'ramp', users: '', ramp: '', duration: '' },
    'ramp',
  );
}

/** An edit of `fact`; `custom` for a profile of steps (or a type the editor does not know), which it never opens. */
export function editEditor(fact: Fact): EditorState | 'custom' {
  if (!isType(fact.type)) return 'custom';
  return {
    mode: 'edit',
    key: fact.key,
    name: fact.name,
    type: fact.type,
    users: String(fact.users),
    ramp: fact.rampS !== null && fact.rampS > 0 ? duration(fact.rampS) : '',
    duration: fact.durationS > 0 ? duration(fact.durationS) : '',
    original: {
      type: fact.type,
      users: fact.users,
      ramp: fact.rampS,
      duration: fact.durationS,
    },
  };
}

/** The type changed: a new profile takes the whole template, an edit fills only what it lacks. */
function withType(state: EditorState, type: string): EditorState {
  const fill = (field: NumberField): string =>
    state.mode === 'new' || state[field].trim() === '' ? templateOf(type, field) : state[field];
  return {
    ...state,
    type,
    users: fill('users'),
    ramp: fill('ramp'),
    duration: fill('duration'),
  };
}

/** One field typed or picked. */
export function setField(state: EditorState, field: FieldName, value: string): EditorState {
  return field === 'type' ? withType(state, value) : { ...state, [field]: value };
}

// ---- the check -------------------------------------------------------------------------------------

const SPAN = /^\s*(?:\d+\s*(?:h|min|m|s)?\s*)+$/iu;
const SPAN_PART = /(\d+)\s*(h|min|m|s)?/giu;
const SECONDS = { h: 3600, min: 60, m: 60, s: 1 } as const;
const QUOTES = /[„”“"`]/u;

/** A length of time as seconds: `90`, `90 s`, `2 min`, `2m`, `1 h`, `1 h 2 min`; `undefined` for anything else. */
function parseSpan(raw: string): number | undefined {
  if (!SPAN.test(raw)) return undefined;
  const parts = [...raw.matchAll(SPAN_PART)];
  if (parts.length > 1 && parts.some((part) => part[2] === undefined)) return undefined;
  return parts.reduce((sum, part) => {
    const unit = (part[2] ?? 's').toLowerCase() as keyof typeof SECONDS;
    return sum + Number(part[1]) * SECONDS[unit];
  }, 0);
}

export interface EditorValues {
  readonly users?: number;
  readonly ramp?: number;
  readonly duration?: number;
}

export interface EditorCheck {
  /** An error in words, by field. */
  readonly errors: Readonly<Partial<Record<FieldName, string>>>;
  /** The numbers of the fields the type shows; absent when one of them is not valid. */
  readonly values?: EditorValues;
}

function checkName(t: Translator, raw: string): string | undefined {
  const name = raw.trim();
  if (name === '') return t('panel.profiles.editor.err.nameRequired');
  if (QUOTES.test(name)) return t('panel.profiles.editor.err.nameQuote');
  if ([...name].length > EDITOR_LIMITS.name.max) {
    return t('panel.profiles.editor.err.nameLong', {
      max: String(EDITOR_LIMITS.name.max),
    });
  }
  if (safe(name, LIMIT.line) !== name) return t('panel.profiles.editor.err.nameMasked');
  return undefined;
}

function checkNumber(t: Translator, field: NumberField, raw: string): number | string {
  const limits = EDITOR_LIMITS[field];
  const span = field !== 'users';
  const trimmed = raw.trim();
  if (trimmed === '') return t('panel.profiles.editor.err.required');
  const value = span ? parseSpan(trimmed) : /^\d+$/u.test(trimmed) ? Number(trimmed) : undefined;
  if (value === undefined) {
    return t(span ? 'panel.profiles.editor.err.span' : 'panel.profiles.editor.err.users');
  }
  const shown = (n: number): string => (span ? duration(n) : String(n));
  if (value < limits.min) return t('panel.profiles.editor.err.min', { min: shown(limits.min) });
  if (value > limits.max) return t('panel.profiles.editor.err.max', { max: shown(limits.max) });
  return value;
}

/** The check of every field the type shows (and the name of a new profile). */
export function checkEditor(t: Translator, state: EditorState): EditorCheck {
  const errors: Partial<Record<FieldName, string>> = {};
  if (state.mode === 'new') {
    const bad = checkName(t, state.name);
    if (bad !== undefined) errors.name = bad;
  }
  const values: { -readonly [K in NumberField]?: number } = {};
  let numbersOk = true;
  for (const field of fieldsOf(state.type)) {
    const result = checkNumber(t, field, state[field]);
    if (typeof result === 'string') {
      errors[field] = result;
      numbersOk = false;
    } else {
      values[field] = result;
    }
  }
  return { errors, ...(numbersOk ? { values } : {}) };
}

// ---- the phrase ------------------------------------------------------------------------------------

function unchanged(state: EditorState, values: EditorValues): boolean {
  const before = state.original;
  if (state.mode !== 'edit' || before === undefined || state.type !== before.type) return false;
  return (
    values.users === before.users &&
    (values.ramp === undefined || values.ramp === before.ramp) &&
    (values.duration === undefined || values.duration === before.duration)
  );
}

/**
 * The sentence the save puts in the prompt: the name, the type and the numbers the type shows. Without one when a
 * field is not valid (`invalid`) or an edit would change nothing (`unchanged`).
 */
export function editorPhrase(
  t: Translator,
  state: EditorState,
): { readonly phrase: string } | { readonly why: 'invalid' | 'unchanged' } {
  const checked = checkEditor(t, state);
  if (Object.keys(checked.errors).length > 0 || checked.values === undefined) {
    return { why: 'invalid' };
  }
  const values = checked.values;
  if (unchanged(state, values)) return { why: 'unchanged' };
  const parts = [
    t('panel.profiles.editor.part.type', { type: state.type }),
    ...(values.users === undefined
      ? []
      : [t.plural('panel.profiles.editor.part.users', values.users)]),
    ...(values.ramp === undefined
      ? []
      : [t('panel.profiles.editor.part.ramp', { span: duration(values.ramp) })]),
    ...(values.duration === undefined
      ? []
      : [
          t('panel.profiles.editor.part.duration', {
            span: duration(values.duration),
          }),
        ]),
  ].join(', ');
  const name = plainName(state.name);
  return {
    phrase: t(state.mode === 'new' ? 'panel.phrase.createProfile' : 'panel.phrase.saveProfile', {
      name,
      parts,
    }),
  };
}

// ---- the drawing -----------------------------------------------------------------------------------

function previewOf(
  t: Translator,
  state: EditorState,
  values: EditorValues | undefined,
  columns: number,
): Detail[] {
  const label = t('panel.profiles.editor.preview');
  if (values === undefined) {
    return [{ label, value: t('panel.profiles.editor.previewBlocked') }];
  }
  const plan = planOf(state.type, values.users ?? 0, values.duration ?? 0, values.ramp ?? null, []);
  const peak = t('panel.profiles.peak', { peak: String(peakOf(plan)) });
  const width = Math.min(48, Math.max(8, valueBudget(columns, 3) - [...peak].length - 1));
  const glyphs = shapeOf(plan, width);
  return [
    ...(glyphs === '' ? [] : [{ label: t('panel.detail.shape'), value: `${glyphs} ${peak}` }]),
    ...plan.map((phase, index): Detail => ({
      label: String(index + 1),
      value: wordsOf(t, phase),
    })),
  ];
}

const FIELD_KEYS = {
  name: 'panel.profiles.editor.label.name',
  type: 'panel.profiles.editor.label.type',
  users: 'panel.profiles.editor.label.users',
  ramp: 'panel.profiles.editor.label.ramp',
  duration: 'panel.profiles.editor.label.duration',
} as const;

const HINT_KEYS = {
  name: 'panel.profiles.editor.hint.name',
  users: 'panel.profiles.editor.hint.users',
  ramp: 'panel.profiles.editor.hint.ramp',
  duration: 'panel.profiles.editor.hint.duration',
} as const;

const optionLabel = (type: string): string => {
  const word = typeWord(type);
  return word === type ? type : `${type} · ${word}`;
};

/** What the block draws of the editor: its fields with their errors, the preview, and the two buttons. */
export function editorView(t: Translator, state: EditorState, columns: number): EditorDraw {
  const checked = checkEditor(t, state);
  const err = (field: FieldName): { error?: string } => {
    const error = checked.errors[field];
    return error === undefined ? {} : { error };
  };
  const fields: EditorField[] = [
    state.mode === 'new'
      ? {
          field: 'name',
          kind: 'input',
          label: t(FIELD_KEYS.name),
          value: state.name,
          placeholder: t(HINT_KEYS.name),
          ...err('name'),
        }
      : {
          field: 'name',
          kind: 'text',
          label: t(FIELD_KEYS.name),
          value: state.name,
        },
    {
      field: 'type',
      kind: 'select',
      label: t(FIELD_KEYS.type),
      value: state.type,
      options: EDITOR_TYPES.map((type) => ({
        value: type,
        label: optionLabel(type),
      })),
    },
    ...fieldsOf(state.type).map((field): EditorField => ({
      field,
      kind: 'input',
      label: t(FIELD_KEYS[field]),
      value: state[field],
      placeholder: t(HINT_KEYS[field]),
      ...err(field),
    })),
  ];
  return {
    title:
      state.mode === 'new'
        ? t('panel.profiles.editor.titleNew')
        : t('panel.profiles.editor.titleEdit', { name: plainName(state.name) }),
    fields,
    preview: previewOf(t, state, checked.values, columns),
    save: t('panel.profiles.editor.save'),
    cancel: t('panel.profiles.editor.cancel'),
  };
}
