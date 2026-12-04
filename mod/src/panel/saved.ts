/**
 * The Tests block of the Run group: the saved runs of the project (`run_get_saved`, one row each with the
 * scenario, the load it copied from a profile, the environment, the schedule and the last run) and, for the
 * saved run the person is on, its data slots (`run_get_saved` with that saved run). Pure functions of the data
 * and of the time, with no `$`: what a read is kept as, a cron expression in words, the load in words, the rows
 * and details a block draws, and the phrase an action puts in the prompt.
 *
 * What comes from elsewhere. The scenario names and the data set names come from the lists of the Build group;
 * the last runs of a test come from the list of runs, matched by the name of the saved run (the list of runs
 * names the saved run it came from and carries no id of it), so two tests with one name are not tied to any
 * run. A saved run that names an environment the project no longer has shows none.
 *
 * The load. A saved run stores the wizard's own workload (`type`, `vusers`, `ramp`, `hold`); the plan it stands
 * for is made by the rules the product applies to a stored workload (the table of `loadOf`), reusing the phases
 * of `profiles.ts`, so a saved test and the profile it was copied from read the same.
 *
 * What is kept: the id, name, target, environment (name, protection), load and schedule of a saved run, and of
 * its slots the name, the state and the id of the data set. All of it is text the server already masked and
 * passes the sieve again here. The slots live in the module's own memory (`SavedDetailMemory`), never in an
 * atom, the store or the model's reach. The phrases are fixed: a saved run goes into one only by its name.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { ms } from '../../../mcp/src/render/primitives.js';
import type { Json } from '../data/facts.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str } from '../view/tree.js';
import type { PanelData } from './data.js';
import { KEY } from './keys.js';
import { ITEM_ID } from './place.js';
import { phrase } from './phrases.js';
import { peakOf, planOf, totalSecondsOf, wordsOf, type Phase } from './profiles.js';
import { duration } from './settings.js';
import { ageText, sectionBlock, valueBudget, type BodyContext, type Cell } from './project.js';
import type { Block, Detail, ListRow, RowAction } from './shell.js';
import type { ActName } from './tree.js';

/** Saved runs the panel keeps; the rest is counted (`more`). */
export const MAX_SAVED = 50;
/** Slots of one saved run the panel keeps. */
const MAX_SLOTS = 20;
/** Runs of a test the details show. */
const LAST_RUNS = 3;
/** From this many columns the table draws the scenario column and the full titles. */
const WIDE_FROM = 90;
/** An id the panel sends back to the server and keeps as a key: one word of letters, digits and `-`. */
const SAVED_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
/** The slots of a saved run are read again no sooner than this after they were read. */
const FRESH_MS = 60_000;
const MARK = '⚠';
const PAUSE = '⏸';
const RUNNING = '↻';
const NO = '—';
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** The lines of the details shown before Enter. */
const SHORT = 12;
const DETAIL_INDENT = 3;
const DEFAULT_SECONDS = 60;
const MAX_NUMBER = 1_000_000_000;

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.min(MAX_NUMBER, Math.max(0, Math.round(n)));
};

const text = (value: unknown, max: number): string | null => {
  const raw = str(value);
  if (raw === undefined) return null;
  const clean = safe(raw, max);
  return clean === '' ? null : clean;
};

// ---- what the list is kept as ---------------------------------------------------------------------

/**
 * The saved runs of `run_get_saved` (the list) with `from_panel`, read at `stamp`; `undefined` for any other
 * data (an error, text, an answer without the list).
 */
export function parseSavedRows(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['items'])) return undefined;
  const used = new Set<string>();
  const items = list(data['items'])
    .slice(0, MAX_SAVED)
    .flatMap((item, index): Json[] => {
      if (!isDict(item)) return [];
      const name = safe(str(item['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const id = str(item['id']);
      const keyed = id !== undefined && SAVED_ID.test(id) && ITEM_ID.test(id) && !used.has(id);
      const key = keyed ? id : `r${String(index + 1)}`;
      used.add(key);
      const kind = str(item['targetKind']);
      const targetId = str(item['targetId']);
      const environment = isDict(item['environment']) ? item['environment'] : undefined;
      const envName = text(environment?.['name'], LIMIT.name);
      const load = isDict(item['workload']) ? item['workload'] : undefined;
      const plan = isDict(item['schedule']) ? item['schedule'] : {};
      return [
        {
          key,
          ...(keyed ? { id } : {}),
          name,
          targetKind: kind === 'scenario' || kind === 'composition' ? kind : null,
          targetId: targetId !== undefined && UUID.test(targetId) ? targetId.toLowerCase() : null,
          environment:
            envName === null
              ? null
              : {
                  name: envName,
                  protected: environment?.['protected'] === true,
                  isDefault: environment?.['isDefault'] === true,
                },
          load:
            load === undefined
              ? null
              : {
                  type: text(load['type'], LIMIT.short),
                  vusers: count(load['vusers']),
                  ramp: count(load['ramp']),
                  hold: count(load['hold']),
                },
          enabled: plan['enabled'] === true,
          cron: text(plan['cron'], LIMIT.name),
          paused: plan['paused'] === true,
          autoPaused: plan['autoPaused'] === true,
          nextRunAt: text(plan['nextRunAt'], LIMIT.short),
          lastRunAt: text(plan['lastRunAt'], LIMIT.short),
          failures: count(plan['consecutiveFailures']) ?? 0,
          lastError: text(plan['lastError'], LIMIT.rowValue),
        },
      ];
    });
  const total = count(data['count']) ?? items.length;
  return { stamp, items, more: Math.max(0, total - items.length) };
}

// ---- the slots of one saved run -------------------------------------------------------------------

export type SlotState = 'pinned' | 'reconciled' | 'stale' | 'unknown';

export interface SlotFact {
  readonly slot: string;
  readonly state: SlotState;
  /** The id of the data set the slot is bound to; null for none. */
  readonly datasetId: string | null;
}

/** What the panel kept of the slots of one saved run, and how the read of them ended. */
export interface SavedDetailEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly slots: readonly SlotFact[];
  /** Every slot the saved run has, kept or not. */
  readonly total: number;
}

/** The slots kept, by the key of the saved run. In the module's memory only. */
export type SavedDetailMemory = Readonly<Record<string, SavedDetailEntry>>;

export const EMPTY_SAVED_DETAIL: SavedDetailMemory = {};

const STATES: ReadonlySet<string> = new Set(['pinned', 'reconciled', 'stale']);

/** The slots of `run_get_saved` (one saved run) read at `stamp`; `undefined` for any other data. */
export function parseSavedDetail(data: unknown, stamp: string): SavedDetailEntry | undefined {
  if (!isDict(data) || !isDict(data['saved'])) return undefined;
  const one = data['saved'];
  const slots = list(one['slots'])
    .slice(0, MAX_SLOTS)
    .flatMap((entry): SlotFact[] => {
      if (!isDict(entry)) return [];
      const slot = safe(str(entry['slot']) ?? '', LIMIT.short);
      if (slot === '') return [];
      const state = str(entry['state']);
      const dataset = str(entry['datasetId']);
      return [
        {
          slot,
          state: state !== undefined && STATES.has(state) ? (state as SlotState) : 'unknown',
          datasetId: dataset !== undefined && UUID.test(dataset) ? dataset.toLowerCase() : null,
        },
      ];
    });
  return {
    stamp,
    slots,
    total: Math.max(count(one['slotCount']) ?? 0, slots.length),
  };
}

export function keepSavedDetail(
  memory: SavedDetailMemory,
  key: string,
  entry: SavedDetailEntry,
): SavedDetailMemory {
  return { ...memory, [key]: entry };
}

/** A read that failed: the slots kept are the ones before, and the saved run is read again at the next visit. */
export function failSavedDetail(
  memory: SavedDetailMemory,
  key: string,
  why: string,
): SavedDetailMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: {
      stamp: before?.stamp ?? '',
      slots: before?.slots ?? [],
      total: before?.total ?? 0,
      failed: true,
      why,
      stale: true,
    },
  };
}

/** Every saved run's slots marked as built on something that changed. */
export function markSavedDetailStale(memory: SavedDetailMemory): SavedDetailMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, SavedDetailEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

/** Whether the slots of `key` are to be read: never read, failed, marked stale, or read over a minute ago. */
export function savedDetailNeedsRead(
  memory: SavedDetailMemory,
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

// ---- the facts of a saved run, read back ----------------------------------------------------------

interface LoadFacts {
  readonly type: string | null;
  readonly vusers: number | null;
  readonly ramp: number | null;
  readonly hold: number | null;
}

interface Fact {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly targetKind: 'scenario' | 'composition' | null;
  readonly targetId: string | null;
  readonly environment: {
    readonly name: string;
    readonly protected: boolean;
    readonly isDefault: boolean;
  } | null;
  readonly load: LoadFacts | null;
  readonly enabled: boolean;
  readonly cron: string | null;
  readonly paused: boolean;
  readonly autoPaused: boolean;
  readonly nextRunAt: string | null;
  readonly lastRunAt: string | null;
  readonly failures: number;
  readonly lastError: string | null;
}

function loadFactsOf(value: unknown): LoadFacts | null {
  if (!isDict(value)) return null;
  return {
    type: str(value['type']) ?? null,
    vusers: finite(value['vusers']) ?? null,
    ramp: finite(value['ramp']) ?? null,
    hold: finite(value['hold']) ?? null,
  };
}

function factsOf(known: PanelData): Fact[] {
  return known.items.flatMap((item: unknown): Fact[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    const name = str(item['name']);
    if (key === undefined || name === undefined) return [];
    const id = str(item['id']);
    const kind = str(item['targetKind']);
    const environment = isDict(item['environment']) ? item['environment'] : undefined;
    const envName = str(environment?.['name']);
    return [
      {
        key,
        ...(id === undefined ? {} : { id }),
        name,
        targetKind: kind === 'scenario' || kind === 'composition' ? kind : null,
        targetId: str(item['targetId']) ?? null,
        environment:
          envName === undefined
            ? null
            : {
                name: envName,
                protected: environment?.['protected'] === true,
                isDefault: environment?.['isDefault'] === true,
              },
        load: loadFactsOf(item['load']),
        enabled: item['enabled'] === true,
        cron: str(item['cron']) ?? null,
        paused: item['paused'] === true,
        autoPaused: item['autoPaused'] === true,
        nextRunAt: str(item['nextRunAt']) ?? null,
        lastRunAt: str(item['lastRunAt']) ?? null,
        failures: finite(item['failures']) ?? 0,
        lastError: str(item['lastError']) ?? null,
      },
    ];
  });
}

/** What to read for the saved run with `key`: its id; `undefined` when the data holds no such saved run with an id. */
export function savedTargetOf(
  known: PanelData,
  key: string | undefined,
): { readonly id: string } | undefined {
  const fact = factsOf(known).find((item) => item.key === key);
  return fact?.id === undefined ? undefined : { id: fact.id };
}

/** The key of the first saved run: the current one until the person picks another. */
export function firstSavedKey(known: PanelData): string | undefined {
  return factsOf(known)[0]?.key;
}

const scheduled = (fact: Fact): boolean => fact.enabled && fact.cron !== null;

// ---- a cron expression in words -------------------------------------------------------------------

const DAY_NAMES: Readonly<Record<string, number>> = {
  sun: 0,
  mon: 1,
  tue: 2,
  wed: 3,
  thu: 4,
  fri: 5,
  sat: 6,
};

const two = (value: number): string => String(value).padStart(2, '0');

/** A whole number field within `low` to `high`; `undefined` for anything else. */
function numberIn(field: string, low: number, high: number): number | undefined {
  if (!/^\d{1,2}$/u.test(field)) return undefined;
  const n = Number(field);
  return n >= low && n <= high ? n : undefined;
}

/** The numbers a list field (`1,3,5` or `1-5`, names allowed for days) names; `undefined` when it is anything else. */
function listIn(field: string, low: number, high: number, names = false): number[] | undefined {
  const out: number[] = [];
  for (const part of field.split(',')) {
    const range = /^([^-]+)-([^-]+)$/u.exec(part);
    const edge = (word: string): number | undefined =>
      names && Object.hasOwn(DAY_NAMES, word.toLowerCase())
        ? DAY_NAMES[word.toLowerCase()]
        : numberIn(word, low, high);
    if (range === null) {
      const one = edge(part);
      if (one === undefined) return undefined;
      out.push(one);
      continue;
    }
    const from = edge(range[1] ?? '');
    const to = edge(range[2] ?? '');
    if (from === undefined || to === undefined || from > to) return undefined;
    for (let day = from; day <= to; day += 1) out.push(day);
  }
  return out.length === 0 ? undefined : out;
}

const DAY_PLURAL = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

function daysWords(t: Translator, field: string, short: boolean): string | undefined {
  const raw = listIn(field, 0, 7, true);
  if (raw === undefined) return undefined;
  const days = [...new Set(raw.map((day) => day % 7))].sort((a, b) => a - b);
  const same = (want: readonly number[]): boolean =>
    days.length === want.length && want.every((day, index) => days[index] === day);
  if (same([1, 2, 3, 4, 5])) return t(short ? 'panel.cron.weekdaysShort' : 'panel.cron.weekdays');
  if (same([0, 6])) return t('panel.cron.weekend');
  if (same([0, 1, 2, 3, 4, 5, 6])) return undefined;
  if (days.length === 1) {
    const only = days[0] ?? 0;
    return t(
      short
        ? `panel.cron.dayShort.${DAY_PLURAL[only] ?? 'sun'}`
        : `panel.cron.on.${DAY_PLURAL[only] ?? 'sun'}`,
    );
  }
  return days.map((day) => t(`panel.cron.dayShort.${DAY_PLURAL[day] ?? 'sun'}`)).join(', ');
}

/**
 * A five-field cron expression in plain words ("daily 02:00", "on weekdays 09:00", "every 15 min"); the
 * expression itself, after "cron", for anything it cannot say (a month, both a day of the month and of the week,
 * six fields, a value out of range). `short` is the form of a narrow table.
 */
export function cronWords(t: Translator, cron: string, short = false): string {
  const raw = (): string => t('panel.cron.raw', { cron });
  const fields = cron.trim().split(/\s+/u);
  if (fields.length !== 5) return raw();
  const [minute = '', hour = '', dom = '', month = '', dow = ''] = fields;
  if (month !== '*') return raw();
  const step = /^\*\/(\d{1,2})$/u.exec(minute);
  if (step !== null && hour === '*' && dom === '*' && dow === '*') {
    const n = Number(step[1]);
    return n >= 1 && n <= 59 ? t('panel.cron.everyMin', { n }) : raw();
  }
  if (minute === '*' && hour === '*' && dom === '*' && dow === '*')
    return t('panel.cron.everyMinute');
  const at = numberIn(minute, 0, 59);
  if (at === undefined) return raw();
  if (hour === '*' && dom === '*' && dow === '*') {
    return at === 0 ? t('panel.cron.everyHour') : t('panel.cron.everyHourAt', { at: two(at) });
  }
  const hourStep = /^\*\/(\d{1,2})$/u.exec(hour);
  if (hourStep !== null && at === 0 && dom === '*' && dow === '*') {
    const n = Number(hourStep[1]);
    return n >= 1 && n <= 23 ? t('panel.cron.everyHours', { n }) : raw();
  }
  const hours = listIn(hour, 0, 23);
  if (hours === undefined || hour.includes('-')) return raw();
  const times = hours.map((h) => `${two(h)}:${two(at)}`).join(', ');
  if (dom === '*' && dow === '*')
    return t(short ? 'panel.cron.dailyShort' : 'panel.cron.daily', {
      time: times,
    });
  if (dom === '*') {
    const days = daysWords(t, dow, short);
    return days === undefined ? raw() : `${days} ${times}`;
  }
  const day = numberIn(dom, 1, 31);
  if (dow === '*' && day !== undefined) {
    return t(short ? 'panel.cron.monthShort' : 'panel.cron.month', {
      day,
      time: times,
    });
  }
  return raw();
}

// ---- the load in words ----------------------------------------------------------------------------

/** The load a saved run stands for: its plan, the most users it asks for, and how long it takes (0: no length). */
export interface LoadLook {
  /** The workload type, as the wizard names it. */
  readonly type: string;
  readonly plan: readonly Phase[];
  readonly peak: number;
  readonly total: number;
}

/** The workload types the wizard has, as the words the panel shows them. */
const TYPE_WORDS: Readonly<Record<string, string>> = {
  smoke: 'smoke',
  ramp: 'ramp',
  ramp_hold: 'ramp+hold',
  constant: 'constant',
  stress: 'stress',
  spike: 'spike',
  soak: 'soak',
  ramp_concurrency: 'ramp conc.',
  constant_concurrency: 'const. conc.',
};

/**
 * The plan of a stored workload: the rules the product applies to a `{type, vusers, ramp, hold}` workload (an
 * unset hold is a minute; a ramp that is not set takes the length; soak and spike keep their ramp as a phase of
 * its own), on the phases of a profile. A production plan is fitted from traffic: it has the total of its users
 * and no plan the panel can draw. `undefined` for a workload that was not stored or names no users.
 */
export function loadOf(load: LoadFacts | null): LoadLook | undefined {
  if (load === null || load.type === null || load.vusers === null) return undefined;
  const users = Math.max(0, Math.round(load.vusers));
  const ramp = Math.max(0, Math.round(load.ramp ?? 0));
  const hold = Math.max(0, Math.round(load.hold ?? 0));
  const type = load.type;
  const make = (plan: readonly Phase[]): LoadLook => ({
    type,
    plan,
    peak: peakOf(plan),
    total: totalSecondsOf(plan),
  });
  switch (type) {
    case 'production':
      return { type, plan: [], peak: users, total: 0 };
    case 'smoke':
      return make(planOf('at_once', users, hold || ramp || DEFAULT_SECONDS, null, []));
    case 'constant':
    case 'constant_concurrency':
      return make(planOf(type, users, hold || DEFAULT_SECONDS, null, []));
    case 'ramp_hold': {
      const length = hold || DEFAULT_SECONDS;
      return make([
        {
          kind: 'ramp',
          from: 0,
          to: users,
          seconds: ramp || length,
          unit: 'users',
        },
        { kind: 'hold', users, seconds: length, unit: 'users' },
      ]);
    }
    case 'spike':
    case 'soak':
      return make(planOf(type, users, hold || DEFAULT_SECONDS, Math.max(ramp, 1), []));
    default: {
      // ramp, stress, ramp_concurrency (and a type the panel does not know): the ramp is the length
      const length = ramp || hold || DEFAULT_SECONDS;
      return make(planOf(type, users, length, ramp || length, []));
    }
  }
}

function typeWord(t: Translator, type: string): string {
  if (type === 'production') return t('panel.saved.production');
  return Object.hasOwn(TYPE_WORDS, type) ? (TYPE_WORDS[type] ?? type) : type;
}

function loadCell(t: Translator, load: LoadFacts | null, wide: boolean): string {
  const look = loadOf(load);
  if (look === undefined) return NO;
  const users = String(look.peak);
  if (look.total <= 0) return wide ? `${users} ${t('panel.profiles.unit.users')}` : users;
  return wide
    ? `${users} ${t('panel.profiles.unit.users')} / ${duration(look.total)}`
    : `${users}/${duration(look.total)}`;
}

function loadLine(t: Translator, load: LoadFacts | null): string {
  const look = loadOf(load);
  if (look === undefined) return t('panel.saved.noLoad');
  if (look.type === 'production') {
    return `${typeWord(t, look.type)}: ${t('panel.saved.productionPlan', { users: look.peak })}`;
  }
  return `${typeWord(t, look.type)}: ${look.plan.map((phase) => wordsOf(t, phase)).join(', ')}`;
}

// ---- time -----------------------------------------------------------------------------------------

/** `2026-12-03 02:00 UTC`: the instant in UTC; empty when it is no time. */
function instantText(at: string): string {
  const ms = Date.parse(at);
  return Number.isNaN(ms) ? '' : `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** `in 14 h`: how long after `nowMs` the time is; empty when it is no time or has passed. */
function untilText(t: Translator, at: string, nowMs: number): string {
  const then = Date.parse(at);
  if (Number.isNaN(then) || then < nowMs) return '';
  const span = then - nowMs;
  if (span < MINUTE_MS) return t('panel.until.soon');
  if (span < HOUR_MS) return t('panel.until.min', { n: Math.floor(span / MINUTE_MS) });
  if (span < DAY_MS) return t('panel.until.hour', { n: Math.floor(span / HOUR_MS) });
  return t('panel.until.day', { n: Math.floor(span / DAY_MS) });
}

/** The compact age of a narrow table: the words of the long one without "ago". */
const compactAge = (value: string): string => value.replace(/\s+(temu|ago)$/u, '');

// ---- the runs of a test ---------------------------------------------------------------------------

/** What a block needs beyond the data of its section. */
export interface SavedExtras {
  /** The names of scenarios and compositions by id. */
  readonly names: ReadonlyMap<string, string>;
  /** The data of the runs section: the last runs of a test are those that name it. */
  readonly runs: PanelData;
  /** The data of the data sets section: the names of the sets the slots are bound to. */
  readonly datasets: PanelData;
}

const EMPTY_DATA: PanelData = { stamp: '', items: [], more: 0 };

export const EMPTY_SAVED_EXTRAS: SavedExtras = {
  names: new Map(),
  runs: EMPTY_DATA,
  datasets: EMPTY_DATA,
};

interface RunOfTest {
  readonly run: string | null;
  readonly status: string;
  readonly running: boolean;
  readonly sla: string | null;
  readonly createdAt: string | null;
  readonly p95Ms: number | null;
}

/** The runs of the list, by the name of the saved run they came from, the newest first. */
function runsByName(runs: PanelData): ReadonlyMap<string, readonly RunOfTest[]> {
  const out = new Map<string, RunOfTest[]>();
  for (const item of runs.items) {
    if (!isDict(item)) continue;
    const name = str(item['savedRun']);
    if (name === undefined) continue;
    const headline = finite(item['p95Ms']);
    const run: RunOfTest = {
      run: str(item['run']) ?? null,
      status: str(item['status']) ?? 'unknown',
      running: item['running'] === true,
      sla: str(item['sla']) ?? null,
      createdAt: str(item['createdAt']) ?? null,
      p95Ms: headline ?? null,
    };
    out.set(name, [...(out.get(name) ?? []), run]);
  }
  for (const [name, found] of out) {
    out.set(
      name,
      [...found].sort((a, b) => Date.parse(b.createdAt ?? '') - Date.parse(a.createdAt ?? '') || 0),
    );
  }
  return out;
}

/** Whether the run ended well: completed with an SLA that did not fail. */
const verdictOf = (run: RunOfTest): 'running' | 'passed' | 'failed' | 'other' =>
  run.running
    ? 'running'
    : run.status === 'failed' || run.sla === 'failed'
      ? 'failed'
      : run.status === 'completed'
        ? 'passed'
        : 'other';

// ---- the drawing ----------------------------------------------------------------------------------

const fit = (value: string, width: number): string => {
  const glyphs = [...value];
  if (glyphs.length <= width) return value;
  return width <= 1 ? glyphs.slice(0, width).join('') : `${glyphs.slice(0, width - 1).join('')}…`;
};

function scheduleCell(t: Translator, fact: Fact, wide: boolean): Cell {
  if (!scheduled(fact) || fact.cron === null) return { text: NO };
  const words = cronWords(t, fact.cron, !wide);
  if (fact.paused) return { text: `${PAUSE} ${words}`, color: 'warning' };
  return { text: words };
}

function scenarioName(t: Translator, fact: Fact, extras: SavedExtras): string {
  const known = fact.targetId === null ? undefined : extras.names.get(fact.targetId);
  if (known !== undefined) return known;
  return fact.targetKind === null ? NO : t(`panel.saved.target.${fact.targetKind}`);
}

function datasetName(extras: SavedExtras, id: string): string | undefined {
  for (const item of extras.datasets.items) {
    if (isDict(item) && str(item['id'])?.toLowerCase() === id) return str(item['name']);
  }
  return undefined;
}

function slotLines(
  t: Translator,
  entry: SavedDetailEntry | undefined,
  extras: SavedExtras,
): Detail[] {
  const label = t('panel.col.data');
  if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
    return [{ label, value: t('panel.flows.stepsReading') }];
  }
  if (entry.failed === true && entry.slots.length === 0) {
    return [{ label, value: t('panel.flows.stepsFailed'), color: 'warning' }];
  }
  if (entry.slots.length === 0) return [{ label, value: t('panel.saved.noSlots') }];
  const lines = entry.slots.map((slot, index): Detail => {
    const set = slot.datasetId === null ? undefined : datasetName(extras, slot.datasetId);
    const target =
      slot.state === 'stale' && slot.datasetId === null
        ? t('panel.saved.slotStale')
        : (set ?? t('panel.saved.slotOther'));
    const how = slot.state === 'reconciled' ? ` (${t('panel.saved.slotReconciled')})` : '';
    return {
      label: index === 0 ? label : '',
      value: `${slot.slot} → ${target}${how}`,
      ...(slot.state === 'stale' ? { color: 'warning' as const } : {}),
    };
  });
  const beyond = Math.max(0, entry.total - entry.slots.length);
  if (beyond > 0) lines.push({ label: '', value: t('panel.saved.slotsMore', { n: beyond }) });
  return lines;
}

function runLines(t: Translator, runs: readonly RunOfTest[], nowMs: number): Detail[] {
  const label = t('panel.detail.savedRuns');
  if (runs.length === 0) return [{ label, value: t('panel.saved.noRuns') }];
  const lines = runs.slice(0, LAST_RUNS).map((run, index): Detail => {
    const verdict = verdictOf(run);
    const sign =
      verdict === 'running'
        ? RUNNING
        : verdict === 'failed'
          ? run.sla === 'failed'
            ? t('panel.runs.sla.failed')
            : `✕ ${t('panel.saved.runFailed')}`
          : verdict === 'passed'
            ? run.sla === 'passed'
              ? t('panel.runs.sla.passed')
              : '✓'
            : NO;
    const age = ageText(t, run.createdAt ?? undefined, nowMs);
    const parts = [
      run.run ?? NO,
      sign,
      run.p95Ms === null ? null : `p95 ${ms(run.p95Ms, t.locale)}`,
      age === '' ? null : age,
    ].filter((part): part is string => part !== null);
    return {
      label: index === 0 ? label : '',
      value: parts.join(' · '),
      ...(verdict === 'failed' ? { color: 'error' as const } : {}),
    };
  });
  lines.push({
    label: '',
    value: t('panel.saved.jump', {
      group: t('panel.group.w'),
      section: t('panel.section.runs'),
    }),
  });
  return lines;
}

/**
 * The block of Run › Tests. `detail` is what the module kept of the slots of the saved runs the person has been
 * on; `extras` what the lists of other sections give (scenario names, runs, data sets).
 */
export function savedBlock(
  known: PanelData,
  ctx: BodyContext,
  detail: SavedDetailMemory,
  extras: SavedExtras,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = factsOf(known);
  const wide = ctx.columns >= WIDE_FROM;
  const byName = runsByName(extras.runs);
  const names = new Map<string, number>();
  for (const fact of facts) names.set(fact.name, (names.get(fact.name) ?? 0) + 1);
  const runsOf = (fact: Fact): readonly RunOfTest[] =>
    names.get(fact.name) === 1 ? (byName.get(fact.name) ?? []) : [];
  const total = known.items.length + known.more;
  const withSchedule = facts.filter(scheduled);
  const pausedCount = withSchedule.filter((fact) => fact.paused).length;
  const autoCount = facts.filter((fact) => scheduled(fact) && fact.autoPaused).length;
  const summary = [
    t.plural('panel.summary.saved', total),
    withSchedule.length > 0
      ? t('panel.summary.savedScheduled', { count: withSchedule.length })
      : null,
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  // A schedule the backend stopped after failures needs a look; one the person paused is only said.
  const alert =
    autoCount > 0
      ? t.plural('panel.summary.savedAuto', autoCount)
      : pausedCount > 0
        ? t.plural('panel.summary.savedPaused', pausedCount)
        : undefined;
  const shortOf = new Map<string, number>();
  const budget = valueBudget(ctx.columns, DETAIL_INDENT);
  return sectionBlock<Fact>(known, ctx, {
    section: 'tests',
    title: t('panel.section.tests'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      ...(wide ? [{ title: t('panel.col.scenario'), yields: true as const }] : []),
      { title: t(wide ? 'panel.col.load' : 'panel.col.loadShort') },
      { title: t(wide ? 'panel.col.environment' : 'panel.col.envShort') },
      { title: t('panel.col.schedule') },
      { title: t('panel.col.lastRun') },
    ],
    line: (fact) => {
      const env = fact.environment;
      const envCell: Cell =
        env === null
          ? { text: NO }
          : env.protected
            ? {
                text: `${MARK} ${wide ? env.name : fit(env.name, 5)}`,
                color: 'error',
              }
            : { text: wide ? env.name : fit(env.name, 7) };
      const last = runsOf(fact)[0];
      const age = ageText(t, last?.createdAt ?? fact.lastRunAt ?? undefined, ctx.nowMs);
      const verdict = last === undefined ? undefined : verdictOf(last);
      const shown = age === '' ? '' : wide ? age : compactAge(age);
      const lastCell: Cell =
        verdict === 'running'
          ? { text: RUNNING }
          : verdict === 'failed'
            ? { text: `✕ ${shown}`.trimEnd(), color: 'error' }
            : verdict === 'passed'
              ? { text: `✓ ${shown}`.trimEnd(), color: 'success' }
              : { text: shown === '' ? NO : shown };
      return {
        key: fact.key,
        cells: [
          { text: fact.name },
          ...(wide ? [{ text: scenarioName(t, fact, extras) }] : []),
          { text: loadCell(t, fact.load, wide) },
          envCell,
          scheduleCell(t, fact, wide),
          lastCell,
        ],
      };
    },
    details: (fact) => {
      const entry = detail[fact.key];
      const lines: Detail[] = [
        {
          label: t(
            fact.targetKind === 'composition' ? 'panel.detail.composition' : 'panel.col.scenario',
          ),
          value: scenarioName(t, fact, extras),
        },
        { label: t('panel.col.load'), value: loadLine(t, fact.load) },
      ];
      const env = fact.environment;
      lines.push({
        label: t('panel.col.environment'),
        value:
          env === null
            ? t('panel.saved.envUnknown')
            : env.isDefault
              ? `${env.name} (${t('panel.saved.envDefault')})`
              : env.name,
      });
      if (env?.protected === true) {
        lines.push({
          label: t('panel.detail.protection'),
          value: t('panel.envs.protectedWhy'),
          color: 'error',
        });
      }
      if (scheduled(fact) && fact.cron !== null) {
        const words = cronWords(t, fact.cron);
        const rawForm = words.startsWith(t('panel.cron.raw', { cron: '' }));
        lines.push({
          label: t('panel.col.schedule'),
          value: `${fact.paused ? `${PAUSE} ` : ''}${words}${rawForm ? '' : ` (cron ${fact.cron})`}`,
          ...(fact.paused ? { color: 'warning' as const } : {}),
        });
        if (fact.autoPaused) {
          lines.push({
            label: MARK,
            value: t('panel.saved.autoPaused', { n: fact.failures }),
            color: 'warning',
          });
        }
        if (fact.lastError !== null) {
          lines.push({
            label: t('panel.detail.failure'),
            value: fact.lastError,
            color: 'warning',
          });
        }
        const instant = fact.nextRunAt === null ? '' : instantText(fact.nextRunAt);
        if (!fact.paused && instant !== '' && fact.nextRunAt !== null) {
          const until = untilText(t, fact.nextRunAt, ctx.nowMs);
          lines.push({
            label: t('panel.detail.nextStart'),
            value: until === '' ? instant : `${instant} (${until})`,
          });
        }
      } else {
        lines.push({
          label: t('panel.col.schedule'),
          value: t('panel.saved.noSchedule'),
        });
      }
      lines.push(...slotLines(t, entry, extras));
      lines.push(...runLines(t, runsOf(fact), ctx.nowMs));
      shortOf.set(fact.key, SHORT);
      // A value is cut to what the block has left of its width, as the other sections cut theirs.
      return lines.map((line) => ({ ...line, value: fit(line.value, budget) }));
    },
    rowExtra: (fact): Partial<ListRow> => {
      const short = shortOf.get(fact.key);
      return short === undefined ? {} : { short };
    },
    actions: (fact) => savedActions(t, fact),
    summary,
    alert,
    empty: { text: t('panel.saved.empty'), phrase: t('panel.phrase.saveTest') },
  });
}

// ---- the actions ----------------------------------------------------------------------------------

const ACTS = [
  { act: 'savedRun', hotkey: KEY.item },
  { act: 'savedSchedule', hotkey: KEY.schedule },
] as const;

function savedActions(t: Translator, fact: Fact): RowAction[] {
  return ACTS.flatMap(({ act, hotkey }): RowAction[] => {
    const said = sentenceOf(t, act, fact);
    return said === undefined ? [] : [{ act, hotkey, text: t('panel.act.puts', { phrase: said }) }];
  });
}

/** The sentence an action puts in the prompt: fixed, with the name of the saved run. */
function sentenceOf(t: Translator, act: ActName, fact: Fact | undefined): string | undefined {
  if (fact === undefined) return undefined;
  if (act === 'savedRun') return phrase(t, 'runSaved', { name: fact.name });
  if (act === 'savedSchedule') {
    if (!scheduled(fact)) return undefined;
    return phrase(t, fact.paused ? 'resumeSaved' : 'pauseSaved', {
      name: fact.name,
    });
  }
  return undefined;
}

/** The phrase of the action `act` on the saved run with key `itemKey`; `undefined` when it has none to give. */
export function savedActionPhrase(
  t: Translator,
  act: ActName,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  const fact =
    itemKey === undefined ? undefined : factsOf(known).find((item) => item.key === itemKey);
  return sentenceOf(t, act, fact);
}
