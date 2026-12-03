/**
 * The Traffic profiles block of the Run group: the load profiles of the project (`run_get_profiles`, one row
 * each with its type, users, length, ramp and the default mark) and, for a custom profile the person is on,
 * its injection steps (`run_get_profiles` with that profile). Pure functions of the data and of the time,
 * with no `$`: what a read is kept as, the plan a profile stands for, its one-line shape, the rows and
 * details a block draws, and the phrase an action puts in the prompt.
 *
 * The plan. A profile is stored as a type and three numbers (users, duration, ramp); what each type does with
 * them is the product's own rule for a saved profile (the run wizard's model of each archetype), copied here
 * as `planOf` and held by a table test. A custom profile is its steps, read one by one. Either way the plan
 * is a list of phases (a burst, a ramp, a hold, a pause, levels); the words of a phase and the shape on one
 * line are made from it, so the words, the shape, the peak and the length always agree.
 *
 * The shape is the only drawing of the panel's own besides the state glyphs: a row of block glyphs
 * (`▁▂▃▄▅▆▇█`), one per slice of the time, as tall as the load of that slice. It is plain text.
 *
 * What is kept of a profile is its id, name, type, users, duration, ramp, default mark and description; of a
 * step its plain fields. All of it is text the server already masked and passes the sieve again here. The
 * steps live in the module's own memory (`ProfileStepsMemory`), never in an atom, the store or the model's
 * reach. The phrases are fixed: a profile goes into one only by the name this keeps.
 */

import type { Translator } from '../../../mcp/src/context.js';
import type { Json } from '../data/facts.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str } from '../view/tree.js';
import type { PanelData } from './data.js';
import { KEY } from './keys.js';
import { ITEM_ID } from './place.js';
import { phrase } from './phrases.js';
import { sectionBlock, valueBudget, type BodyContext, type Cell } from './project.js';
import { duration } from './settings.js';
import type { Block, Detail, EditorDraw, ListRow, RowAction } from './shell.js';
import type { ActName } from './tree.js';

/** Profiles the panel keeps; the rest is counted (`more`). */
export const MAX_PROFILES = 50;
/** Steps of one custom profile the panel keeps; the rest is counted. */
export const MAX_PROFILE_STEPS = 30;
/** Fields of a step the panel keeps. */
const MAX_FIELDS = 8;
/** From this many columns the table draws the ramp column and the full title of the users column. */
const RAMP_FROM = 90;
/** An id the panel sends back to the server and keeps as a key: one word of letters, digits and `-`. */
const PROFILE_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
/** The steps of a profile are read again no sooner than this after they were read. */
const FRESH_MS = 60_000;
const DETAIL_INDENT = 3;
const MAX_NUMBER = 1_000_000_000;
const MAX_SECONDS = 31_536_000;
/** The shape is at least this many and at most this many glyphs wide. */
const SHAPE_MIN = 8;
const SHAPE_MAX = 48;
/** How wide a burst is drawn, as a part of the time the rest of the plan takes (a burst has no length). */
const BURST_SHARE = 0.06;
/** A plan that is a burst alone is drawn as the burst and this many times its width of nothing. */
const BURST_TAIL = 11;
const BLOCKS = '▁▂▃▄▅▆▇█';
/** The levels of a stress profile. */
const STRESS_LEVELS = 5;
/** The defaults a custom step takes when a field is missing (the product's own). */
const STEP_DURATION = 10;

/** The words a profile type is shown as: the product's archetypes (a saved profile of `at_once` is a smoke). */
const TYPE_WORDS: Readonly<Record<string, string>> = {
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

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.max(0, Math.round(n));
};

/** A non-negative whole number out of a number or a numeric text; `undefined` for anything else. */
function amount(value: unknown): number | undefined {
  const n =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(n) ? Math.min(MAX_NUMBER, Math.max(0, Math.round(n))) : undefined;
}

const seconds = (value: number): number => Math.min(MAX_SECONDS, value);

// ---- what the list is kept as ---------------------------------------------------------------------

/**
 * The profiles of `run_get_profiles` (the list) with `from_panel`, read at `stamp`; `undefined` for any other
 * data (an error, text, an answer without the list).
 */
export function parseProfileRows(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['items'])) return undefined;
  const used = new Set<string>();
  const items = list(data['items'])
    .slice(0, MAX_PROFILES)
    .flatMap((item, index): Json[] => {
      if (!isDict(item)) return [];
      const name = safe(str(item['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const id = str(item['id']);
      const keyed = id !== undefined && PROFILE_ID.test(id) && ITEM_ID.test(id) && !used.has(id);
      const key = keyed ? id : `r${String(index + 1)}`;
      used.add(key);
      const note = safe(str(item['description']) ?? '', LIMIT.rowValue);
      return [
        {
          key,
          ...(keyed ? { id } : {}),
          name,
          type: safe(str(item['type']) ?? '', LIMIT.short),
          users: count(item['users']),
          durationS: count(item['durationS']),
          rampS: count(item['rampS']),
          isDefault: item['isDefault'] === true,
          ...(note === '' ? {} : { description: note }),
        },
      ];
    });
  const total = count(data['count']) ?? items.length;
  return { stamp, items, more: Math.max(0, total - items.length) };
}

// ---- the steps of one custom profile --------------------------------------------------------------

type StepValue = string | number | boolean | null;
/** The plain fields of a step, in the order the server gave them. */
export type StepFields = readonly (readonly [string, StepValue])[];

/** What the panel kept of the steps of one profile, and how the read of them ended. */
export interface ProfileStepsEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly steps: readonly StepFields[];
  /** Every step the profile has, kept or not. */
  readonly total: number;
}

/** The steps kept, by the key of the profile. In the module's memory only. */
export type ProfileStepsMemory = Readonly<Record<string, ProfileStepsEntry>>;

export const EMPTY_PROFILE_STEPS: ProfileStepsMemory = {};

function fieldsOf(step: unknown): StepFields | undefined {
  if (!isDict(step)) return undefined;
  return Object.entries(step)
    .slice(0, MAX_FIELDS)
    .flatMap(([name, value]): [string, StepValue][] => {
      const key = safe(name, LIMIT.short);
      if (key === '') return [];
      if (typeof value === 'string') return [[key, safe(value, LIMIT.rowValue)]];
      if (typeof value === 'number' && Number.isFinite(value)) return [[key, value]];
      if (typeof value === 'boolean' || value === null) return [[key, value]];
      return [];
    });
}

/** The steps of `run_get_profiles` (one profile) read at `stamp`; `undefined` for any other data. */
export function parseProfileSteps(data: unknown, stamp: string): ProfileStepsEntry | undefined {
  if (!isDict(data) || !isDict(data['profile']) || !Array.isArray(data['profile']['steps'])) {
    return undefined;
  }
  const profile = data['profile'];
  const steps = list(profile['steps'])
    .flatMap((step) => {
      const fields = fieldsOf(step);
      return fields === undefined ? [] : [fields];
    })
    .slice(0, MAX_PROFILE_STEPS);
  return {
    stamp,
    steps,
    total: Math.max(count(profile['stepCount']) ?? 0, steps.length),
  };
}

export function keepProfileSteps(
  memory: ProfileStepsMemory,
  key: string,
  entry: ProfileStepsEntry,
): ProfileStepsMemory {
  return { ...memory, [key]: entry };
}

/** A read that failed: the steps kept are the ones before, and the profile is read again at the next visit. */
export function failProfileSteps(
  memory: ProfileStepsMemory,
  key: string,
  why: string,
): ProfileStepsMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: {
      stamp: before?.stamp ?? '',
      steps: before?.steps ?? [],
      total: before?.total ?? 0,
      failed: true,
      why,
      stale: true,
    },
  };
}

/** Every profile's steps marked as built on something that changed. */
export function markProfileStepsStale(memory: ProfileStepsMemory): ProfileStepsMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, ProfileStepsEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

/** Whether the steps of `key` are to be read: never read, failed, marked stale, or read over a minute ago. */
export function profileStepsNeedRead(
  memory: ProfileStepsMemory,
  key: string,
  nowMs: number,
): boolean {
  const entry = memory[key];
  if (entry === undefined || entry.stamp === '' || entry.failed === true || entry.stale === true) {
    return true;
  }
  const read = Date.parse(entry.stamp);
  return Number.isNaN(read) || nowMs - read > FRESH_MS;
}

// ---- the facts of a profile, read back ------------------------------------------------------------

export interface Fact {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly type: string;
  readonly users: number;
  readonly durationS: number;
  readonly rampS: number | null;
  readonly isDefault: boolean;
  readonly description: string | null;
}

function factsOf(known: PanelData): Fact[] {
  return known.items.flatMap((item: unknown): Fact[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    const name = str(item['name']);
    if (key === undefined || name === undefined) return [];
    const id = str(item['id']);
    return [
      {
        key,
        ...(id === undefined ? {} : { id }),
        name,
        type: str(item['type']) ?? '',
        users: finite(item['users']) ?? 0,
        durationS: finite(item['durationS']) ?? 0,
        rampS: finite(item['rampS']) ?? null,
        isDefault: item['isDefault'] === true,
        description: str(item['description']) ?? null,
      },
    ];
  });
}

/**
 * What to read for the profile with `key`: its id, and whether its steps are to be read at all (only a custom
 * profile has any); `undefined` when the data holds no such profile with an id.
 */
export function profileTargetOf(
  known: PanelData,
  key: string | undefined,
): { readonly id: string; readonly custom: boolean } | undefined {
  const fact = factsOf(known).find((item) => item.key === key);
  return fact?.id === undefined ? undefined : { id: fact.id, custom: fact.type === 'custom' };
}

/** The facts of the profile with `key`; `undefined` when the data holds none. */
export function profileFactOf(known: PanelData, key: string | undefined): Fact | undefined {
  return factsOf(known).find((item) => item.key === key);
}

/** The key of the first profile: the current one until the person picks another. */
export function firstProfileKey(known: PanelData): string | undefined {
  return factsOf(known)[0]?.key;
}

// ---- the plan a profile stands for ----------------------------------------------------------------

/** What a number of users counts: arrivals, users running at once, or arrivals per second. */
export type Unit = 'users' | 'concurrent' | 'rate';

export type Phase =
  | { readonly kind: 'burst'; readonly users: number }
  | {
      readonly kind: 'ramp';
      readonly from: number;
      readonly to: number;
      readonly seconds: number;
      readonly unit: Unit;
    }
  | {
      readonly kind: 'hold';
      readonly users: number;
      readonly seconds: number;
      readonly unit: Unit;
    }
  | {
      readonly kind: 'stairs';
      readonly from: number;
      readonly step: number;
      readonly times: number;
      readonly each: number;
      readonly unit: Unit;
    }
  | { readonly kind: 'peak'; readonly users: number; readonly seconds: number }
  | { readonly kind: 'pause'; readonly seconds: number };

/** The fields of the steps `planOf` reads: any pairs, the plain values of them are what counts. */
type StepPairs = readonly (readonly [string, unknown])[];

/**
 * One custom step as a phase, by the rules the product applies to a step: the same names, and the same
 * defaults for a field that is not there (a ramp when there is no type, ten seconds when there is no length).
 */
function phaseOfStep(pairs: StepPairs): Phase {
  const field = new Map(pairs);
  const text = field.get('type');
  const type = typeof text === 'string' ? text : 'rampUsers';
  const users = amount(field.get('users')) ?? amount(field.get('rate')) ?? 1;
  const span = seconds(
    amount(field.get('duration')) ?? amount(field.get('each_level_lasting')) ?? STEP_DURATION,
  );
  const from = amount(field.get('from')) ?? amount(field.get('starting_from')) ?? 0;
  switch (type) {
    case 'nothingFor':
      return { kind: 'pause', seconds: span };
    case 'atOnceUsers':
      return { kind: 'burst', users };
    case 'rampUsersPerSec':
    case 'rampConcurrentUsers':
      return {
        kind: 'ramp',
        from,
        to: amount(field.get('to')) ?? users,
        seconds: span,
        unit: type === 'rampUsersPerSec' ? 'rate' : 'concurrent',
      };
    case 'constantUsers':
    case 'constantUsersPerSec':
      return { kind: 'hold', users, seconds: span, unit: 'rate' };
    case 'constantConcurrentUsers':
      return { kind: 'hold', users, seconds: span, unit: 'concurrent' };
    case 'incrementUsersPerSec':
    case 'incrementConcurrentUsers':
      return {
        kind: 'stairs',
        from: amount(field.get('starting_from')) ?? from,
        step: amount(field.get('rate_increment')) ?? users,
        times: Math.max(1, amount(field.get('times')) ?? 1),
        each: span,
        unit: type === 'incrementUsersPerSec' ? 'rate' : 'concurrent',
      };
    case 'stressPeakUsers':
    case 'heavisideUsers':
      return { kind: 'peak', users, seconds: span };
    default:
      return { kind: 'ramp', from: 0, to: users, seconds: span, unit: 'users' };
  }
}

/**
 * The plan of a profile: what its type does with its users, duration and ramp (the rules of a saved profile:
 * a smoke is one burst, a ramp climbs over the ramp or else over the duration, a constant profile holds an
 * arrival rate, a soak ramps its concurrency up and holds it, a stress is five levels of the rate, a spike is
 * a burst, a pause and a burst of twice the users). A custom profile is its `steps`; with none, or a type this
 * does not know, a ramp over the duration, as the product draws one.
 */
export function planOf(
  type: string,
  users: number,
  durationS: number,
  rampS: number | null,
  steps: readonly StepPairs[],
): Phase[] {
  const n = amount(users) ?? 0;
  const length = seconds(Math.max(1, amount(durationS) ?? 0));
  const ramp = amount(rampS) ?? 0;
  const lead = seconds(Math.max(1, ramp > 0 ? ramp : length));
  switch (type) {
    case 'at_once':
      return [{ kind: 'burst', users: n }];
    case 'ramp':
      return [{ kind: 'ramp', from: 0, to: n, seconds: lead, unit: 'users' }];
    case 'ramp_concurrency':
      return [{ kind: 'ramp', from: 0, to: n, seconds: lead, unit: 'concurrent' }];
    case 'constant':
      return [{ kind: 'hold', users: n, seconds: length, unit: 'rate' }];
    case 'constant_concurrency':
      return [{ kind: 'hold', users: n, seconds: length, unit: 'concurrent' }];
    case 'soak':
      return [
        {
          kind: 'ramp',
          from: 0,
          to: n,
          seconds: Math.max(1, ramp),
          unit: 'concurrent',
        },
        { kind: 'hold', users: n, seconds: length, unit: 'concurrent' },
      ];
    case 'stress':
      return [
        {
          kind: 'stairs',
          from: 0,
          step: Math.max(Math.round((n / STRESS_LEVELS) * 10) / 10, 1),
          times: STRESS_LEVELS,
          each: lead,
          unit: 'rate',
        },
      ];
    case 'spike':
      return [
        { kind: 'pause', seconds: lead },
        { kind: 'burst', users: n },
        { kind: 'pause', seconds: length },
        { kind: 'burst', users: n * 2 },
      ];
    case 'custom':
      if (steps.length > 0) return steps.map(phaseOfStep);
      return [{ kind: 'ramp', from: 0, to: n, seconds: length, unit: 'users' }];
    default:
      return [{ kind: 'ramp', from: 0, to: n, seconds: length, unit: 'users' }];
  }
}

const levelOf = (phase: Phase): number => {
  switch (phase.kind) {
    case 'burst':
    case 'hold':
    case 'peak':
      return phase.users;
    case 'ramp':
      return Math.max(phase.from, phase.to);
    case 'stairs':
      return phase.from + phase.step * phase.times;
    case 'pause':
      return 0;
  }
};

/** The most users the plan asks for at any time. */
export const peakOf = (plan: readonly Phase[]): number =>
  plan.reduce((peak, phase) => Math.max(peak, levelOf(phase)), 0);

const lengthOf = (phase: Phase): number =>
  phase.kind === 'stairs' ? phase.each * phase.times : phase.kind === 'burst' ? 0 : phase.seconds;

/** How long the plan takes, in seconds; a burst takes none. */
export const totalSecondsOf = (plan: readonly Phase[]): number =>
  plan.reduce((sum, phase) => sum + lengthOf(phase), 0);

/** The length of the first ramp of the plan, in seconds; `undefined` when it has none. */
const rampSecondsOf = (plan: readonly Phase[]): number | undefined => {
  const first = plan.find((phase) => phase.kind === 'ramp');
  return first?.kind === 'ramp' ? first.seconds : undefined;
};

// ---- the plan in words and as a shape -------------------------------------------------------------

const fmt = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(1));

/** One phase in plain words, with the unit of its model. */
export function wordsOf(t: Translator, phase: Phase): string {
  const unit = (kind: Unit): string => t(`panel.profiles.unit.${kind}`);
  switch (phase.kind) {
    case 'burst':
      return t('panel.profiles.burst', { users: fmt(phase.users) });
    case 'ramp':
      return t('panel.profiles.ramp', {
        from: fmt(phase.from),
        to: fmt(phase.to),
        unit: unit(phase.unit),
        span: duration(phase.seconds),
      });
    case 'hold':
      return t('panel.profiles.hold', {
        users: fmt(phase.users),
        unit: unit(phase.unit),
        span: duration(phase.seconds),
      });
    case 'peak':
      return t('panel.profiles.peakStep', {
        users: fmt(phase.users),
        span: duration(phase.seconds),
      });
    case 'pause':
      return t('panel.profiles.pause', { span: duration(phase.seconds) });
    case 'stairs':
      return t.plural('panel.profiles.stairs', phase.times, {
        each: duration(phase.each),
        step: fmt(phase.step),
        unit: unit(phase.unit),
        top: fmt(phase.from + phase.step * phase.times),
      });
  }
}

/** A stretch of the drawn time: how wide it is, and the load at a place of it (`at` is 0 to 1 across it). */
interface Stretch {
  readonly width: number;
  readonly at: (across: number) => number;
}

function stretchOf(phase: Phase, burst: number): Stretch | undefined {
  switch (phase.kind) {
    case 'burst':
      return { width: burst, at: () => phase.users };
    case 'ramp':
      return phase.seconds > 0
        ? {
            width: phase.seconds,
            at: (across) => phase.from + (phase.to - phase.from) * across,
          }
        : undefined;
    case 'hold':
    case 'peak':
      return phase.seconds > 0 ? { width: phase.seconds, at: () => phase.users } : undefined;
    case 'pause':
      return phase.seconds > 0 ? { width: phase.seconds, at: () => 0 } : undefined;
    case 'stairs': {
      const width = phase.each * phase.times;
      return width > 0
        ? {
            width,
            at: (across) =>
              phase.from +
              phase.step * (Math.min(phase.times - 1, Math.floor(across * phase.times)) + 1),
          }
        : undefined;
    }
  }
}

/**
 * The plan on one line of `width` glyphs: each glyph as tall as the load in its slice of the time. A burst has
 * no length, so it is drawn a little wide; a plan that is a burst alone is the burst and then nothing. Empty for
 * a plan that never loads.
 */
export function shapeOf(plan: readonly Phase[], width: number): string {
  const peak = peakOf(plan);
  const timed = totalSecondsOf(plan);
  const bursts = plan.some((phase) => phase.kind === 'burst');
  if (peak <= 0 || (timed <= 0 && !bursts) || width < 1) return '';
  const burst = timed > 0 ? Math.max(1, timed * BURST_SHARE) : 1;
  const stretches = plan.flatMap((phase): Stretch[] => {
    const one = stretchOf(phase, burst);
    return one === undefined ? [] : [one];
  });
  if (timed <= 0) stretches.push({ width: burst * BURST_TAIL, at: () => 0 });
  const total = stretches.reduce((sum, one) => sum + one.width, 0);
  const glyphs: string[] = [];
  for (let slice = 0; slice < width; slice += 1) {
    const place = ((slice + 0.5) / width) * total;
    let start = 0;
    let level = 0;
    for (const one of stretches) {
      if (place < start + one.width) {
        level = one.at((place - start) / one.width);
        break;
      }
      start += one.width;
    }
    const height = level <= 0 ? 0 : Math.min(7, Math.max(1, 1 + Math.round((level / peak) * 6)));
    glyphs.push(BLOCKS.charAt(height));
  }
  return glyphs.join('');
}

// ---- the drawing ----------------------------------------------------------------------------------

/** What the table and the details show of a profile: its plan, and the numbers that come from it. */
interface Look {
  readonly plan: readonly Phase[];
  readonly peak: number;
  readonly total: number;
  readonly ramp: number | null;
  /** The steps of a custom profile are not read (yet): the numbers are the profile's own. */
  readonly unread: boolean;
}

function lookOf(fact: Fact, entry: ProfileStepsEntry | undefined): Look {
  const custom = fact.type === 'custom';
  const steps = custom ? (entry?.steps ?? []) : [];
  const plan = planOf(fact.type, fact.users, fact.durationS, fact.rampS, steps);
  if (custom && steps.length === 0) {
    return {
      plan,
      peak: fact.users,
      total: fact.durationS,
      ramp: fact.rampS,
      unread: entry === undefined || entry.stamp === '' || entry.failed === true,
    };
  }
  return {
    plan,
    peak: peakOf(plan),
    total: totalSecondsOf(plan),
    ramp: rampSecondsOf(plan) ?? null,
    unread: false,
  };
}

export const typeWord = (type: string): string =>
  Object.hasOwn(TYPE_WORDS, type) ? (TYPE_WORDS[type] ?? type) : type === '' ? '—' : type;

const spanCell = (value: number | null): string =>
  value === null || value <= 0 ? '—' : duration(value);

function shapeLine(t: Translator, look: Look, budget: number): Detail[] {
  if (look.unread) return [];
  const peak = t('panel.profiles.peak', { peak: fmt(look.peak) });
  const width = Math.min(SHAPE_MAX, Math.max(SHAPE_MIN, budget - [...peak].length - 1));
  const glyphs = shapeOf(look.plan, width);
  return glyphs === '' ? [] : [{ label: t('panel.detail.shape'), value: `${glyphs} ${peak}` }];
}

function stepLines(
  t: Translator,
  fact: Fact,
  entry: ProfileStepsEntry | undefined,
  look: Look,
): Detail[] {
  const label = t('panel.col.steps');
  if (fact.type === 'custom') {
    if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
      return [{ label, value: t('panel.flows.stepsReading') }];
    }
    if (entry.failed === true && entry.steps.length === 0) {
      return [{ label, value: t('panel.flows.stepsFailed'), color: 'warning' }];
    }
  }
  return look.plan.map((phase, index): Detail => ({
    label: String(index + 1),
    value: wordsOf(t, phase),
  }));
}

/**
 * The block of Run › Traffic profiles. `steps` is what the module kept of the steps of the custom profiles the
 * person has been on.
 */
export function profilesBlock(
  known: PanelData,
  ctx: BodyContext,
  steps: ProfileStepsMemory = EMPTY_PROFILE_STEPS,
  editor?: EditorDraw,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = factsOf(known);
  const wide = ctx.columns >= RAMP_FROM;
  const budget = valueBudget(ctx.columns, DETAIL_INDENT);
  const chosen = facts.find((fact) => fact.isDefault);
  const total = known.items.length + known.more;
  const summary = [
    t.plural('panel.summary.profiles', total),
    chosen === undefined
      ? t('panel.summary.profilesNoDefault')
      : t('panel.summary.profilesDefault', { name: chosen.name }),
  ].join(' · ');
  const block = sectionBlock(known, ctx, {
    section: 'profiles',
    title: t('panel.section.profiles'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      { title: t('panel.col.type') },
      {
        title: t(wide ? 'panel.col.users' : 'panel.col.usersShort'),
        right: true,
      },
      { title: t('panel.col.time'), right: true },
      ...(wide ? [{ title: t('panel.col.ramp'), right: true as const }] : []),
      { title: t('panel.col.defaultProfile') },
    ],
    line: (fact) => {
      const look = lookOf(fact, steps[fact.key]);
      const mark: Cell = fact.isDefault ? { text: '✓', color: 'success' } : { text: '' };
      return {
        key: fact.key,
        cells: [
          { text: fact.name },
          { text: typeWord(fact.type) },
          { text: String(look.peak), right: true as const },
          { text: spanCell(look.total), right: true as const },
          ...(wide ? [{ text: spanCell(look.ramp), right: true as const }] : []),
          mark,
        ],
      };
    },
    details: (fact) => {
      const entry = steps[fact.key];
      const look = lookOf(fact, entry);
      return [
        ...shapeLine(t, look, budget),
        ...(fact.description === null
          ? []
          : [
              {
                label: t('panel.settings.description'),
                value: fact.description,
              },
            ]),
        ...stepLines(t, fact, entry, look),
      ];
    },
    rowExtra: (fact): Partial<ListRow> => {
      const entry = fact.type === 'custom' ? steps[fact.key] : undefined;
      const beyond = entry === undefined ? 0 : Math.max(0, entry.total - entry.steps.length);
      return { steps: { beyond } };
    },
    actions: (fact) => profileActions(t, fact),
    summary,
    alert: undefined,
    empty: {
      text: t('panel.profiles.empty'),
      phrase: t('panel.phrase.newProfile'),
    },
  });
  // The editor lives under the rows; a block with no rows (empty, loading, error) has none.
  return editor === undefined || block.state !== 'rows' ? block : { ...block, editor };
}

// ---- the actions ----------------------------------------------------------------------------------

const ACTS = [
  { act: 'profileRun', hotkey: KEY.item },
  { act: 'profileDefault', hotkey: KEY.makeDefault },
  { act: 'profileEdit', hotkey: KEY.edit },
  { act: 'profileNew', hotkey: KEY.create },
] as const;

function profileActions(t: Translator, fact: Fact): RowAction[] {
  return ACTS.flatMap(({ act, hotkey }): RowAction[] => {
    if (act === 'profileEdit') {
      // A profile of steps is not edited here; the key says so instead of opening anything.
      const key =
        fact.type === 'custom'
          ? 'panel.profiles.editor.actCustom'
          : 'panel.profiles.editor.actEdit';
      return [{ act, hotkey, text: t(key) }];
    }
    if (act === 'profileNew') {
      return [{ act, hotkey, text: t('panel.profiles.editor.actNew') }];
    }
    const said = sentenceOf(t, act, fact);
    return said === undefined ? [] : [{ act, hotkey, text: t('panel.act.puts', { phrase: said }) }];
  });
}

/** The sentence an action puts in the prompt: fixed, with the name of the profile where it needs one. */
function sentenceOf(t: Translator, act: ActName, fact: Fact | undefined): string | undefined {
  if (fact === undefined) return undefined;
  if (act === 'profileRun') return phrase(t, 'runProfile', { name: fact.name });
  if (act === 'profileDefault') {
    return fact.isDefault ? undefined : phrase(t, 'defaultProfile', { name: fact.name });
  }
  return undefined;
}

/** The phrase of the action `act` on the profile with key `itemKey`; `undefined` when it has none to give. */
export function profileActionPhrase(
  t: Translator,
  act: ActName,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  const fact =
    itemKey === undefined ? undefined : factsOf(known).find((item) => item.key === itemKey);
  return sentenceOf(t, act, fact);
}
