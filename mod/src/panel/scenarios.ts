/**
 * The Scenarios block of the Build group: the scenarios of the project (`scenario_list`, one row each with
 * its status and reasons), its compositions (`scenario_list_compositions`, kept in the module's memory and
 * drawn as rows of their own), the data slots of the scenario the person is on (`data_get_slots`) and its last
 * self-check (the view `process_get_status` carries, also in the module's memory). Pure functions of the data
 * and of the time, with no `$`: what a read is kept as, the rows and details a block draws, and the phrase an
 * action puts in the prompt.
 *
 * What is kept of a scenario is its id, name, version, the flow it was built from, its slot count, status,
 * reasons and the status of its last check; of a slot its name, the data set it is bound to (a name and a row
 * count, never a cell) and how the binding stands. All of it is text the server already masked, and passes the
 * sieve again here. The phrases are fixed: a scenario goes into one only by the name this keeps. The slots live
 * in the module's own memory (`SlotsMemory`), never in an atom, the store or the model's reach.
 */

import type { Translator } from '../../../mcp/src/context.js';
import type { Json } from '../data/facts.js';
import { failedStep, isInFlight, type CheckStepFact } from '../data/selfCheck.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str } from '../view/tree.js';
import type { PanelData } from './data.js';
import { statusCell } from './flows.js';
import { KEY } from './keys.js';
import type { CompositionFact, ProjectMemory } from './memory.js';
import { phrase, type PhraseKind } from './phrases.js';
import { ITEM_ID } from './place.js';
import { ageText, sectionBlock, type BodyContext, type Cell } from './project.js';
import type { Block, Detail, RowAction } from './shell.js';

/** Scenarios the panel keeps; the rest is counted (`more`). */
export const MAX_SCENARIOS = 50;
/** Slots of one scenario the panel keeps. */
export const MAX_SLOTS = 30;
/** From this many columns the table draws the flows column. */
const FLOWS_FROM = 90;
/** From this many columns the check cell says how long ago the check was. */
const AGE_FROM = 110;
const MARK = '⚠';
const STATUSES = new Set(['ready', 'stale', 'failing', 'incomplete', 'unchecked']);
const REASON = /^[a-z][a-z_]{0,31}$/u;
const WORD = /^[a-z][a-z_]{0,39}$/u;
/** An id the panel sends back to the server and keeps as a key: one word of letters, digits and `-`. */
const SCENARIO_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
/** Slots read again no sooner than this after they were read. */
const FRESH_MS = 60_000;
const STATES: ReadonlySet<string> = new Set([
  'passed',
  'passed_after_repair',
  'failed',
  'interrupted',
  'running',
  'pending',
  'repairing',
  'waiting_for_data',
  'target_unreachable',
  'not_admitted',
  'skipped_protected_environment',
  'disabled',
  'goal_step_missing',
]);
const REASONS: ReadonlySet<string> = new Set([
  'slot_missing',
  'self_check_failed',
  'self_check_none',
  'self_check_old',
  'drifted',
  'flow_stale',
  'needs_input',
  'invalid',
]);

// ---- what a read is kept as -----------------------------------------------------------------------

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.max(0, Math.round(n));
};

const reasonsOf = (value: unknown): string[] =>
  list(value).flatMap((item) => (typeof item === 'string' && REASON.test(item) ? [item] : []));

/**
 * The scenarios of `scenario_list` with `from_panel`, read at `stamp`; `undefined` for any other data (an
 * error, text, an answer without the list).
 */
export function parseScenarios(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['scenarios'])) return undefined;
  const used = new Set<string>();
  const items = list(data['scenarios'])
    .slice(0, MAX_SCENARIOS)
    .flatMap((entry, index): Json[] => {
      if (!isDict(entry)) return [];
      const name = safe(str(entry['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const id = str(entry['id']);
      const keyed = id !== undefined && SCENARIO_ID.test(id) && ITEM_ID.test(id) && !used.has(id);
      const key = keyed ? id : `s${String(index + 1)}`;
      used.add(key);
      const status = str(entry['status']);
      const flow = str(entry['source_flow_id']);
      const checked: unknown = (entry as { readonly self_check?: unknown }).self_check;
      const checkStatus = isDict(checked) ? str(checked['status']) : undefined;
      return [
        {
          key,
          ...(keyed ? { id } : {}),
          name,
          version: count(entry['version']),
          flow: flow !== undefined && SCENARIO_ID.test(flow) ? flow : null,
          flowVersion: count(entry['source_flow_version']),
          slots: count(entry['slots']),
          status: status !== undefined && STATUSES.has(status) ? status : 'unchecked',
          reasons: reasonsOf(entry['reasons']),
          running: entry['running'] === true,
          check: isDict(checked)
            ? {
                status: checkStatus !== undefined && WORD.test(checkStatus) ? checkStatus : 'other',
                version: count(checked['version']),
              }
            : null,
        },
      ];
    });
  const total = count(data['count']) ?? items.length;
  return { stamp, items, more: Math.max(0, total - items.length) };
}

// ---- the slots of one scenario --------------------------------------------------------------------

export interface SlotFact {
  readonly name: string;
  readonly state: 'bound' | 'unbound' | 'stale' | 'unknown';
  /** The name of the data set the slot is bound to; `null` when unbound or when it names none. */
  readonly dataset: string | null;
  /** How many rows that data set has; never a cell. */
  readonly rows: number | null;
}

/** What the panel kept of the slots of one scenario, and how the read of them ended. */
export interface SlotsEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly slots: readonly SlotFact[];
  /** The bindings could be read: a slot with none is then really unbound. */
  readonly known: boolean;
}

/** The slots kept, by the key of the scenario. In the module's memory only. */
export type SlotsMemory = Readonly<Record<string, SlotsEntry>>;

export const EMPTY_SLOTS: SlotsMemory = {};

const BINDING_STATES: ReadonlySet<string> = new Set(['bound', 'unbound', 'stale', 'unknown']);

function slotOf(item: unknown): SlotFact | undefined {
  if (!isDict(item)) return undefined;
  const name = safe(str(item['slot']) ?? '', LIMIT.name);
  if (name === '') return undefined;
  const binding = isDict(item['binding']) ? item['binding'] : undefined;
  const state = binding === undefined ? undefined : str(binding['state']);
  const datasetId = binding === undefined ? undefined : str(binding['dataset_id']);
  const named = binding === undefined ? undefined : str(binding['dataset_name']);
  const option = list(item['options']).find(
    (entry) => isDict(entry) && datasetId !== undefined && entry['id'] === datasetId,
  );
  const dataset = named === undefined ? '' : safe(named, LIMIT.rowValue);
  return {
    name,
    state:
      state !== undefined && BINDING_STATES.has(state) ? (state as SlotFact['state']) : 'unknown',
    dataset: dataset === '' ? null : dataset,
    rows: isDict(option) ? count(option['rows']) : null,
  };
}

/** The slots of `data_get_slots` (data) read at `stamp`; `undefined` for any other data. */
export function parseSlots(data: unknown, stamp: string): SlotsEntry | undefined {
  if (!isDict(data) || !Array.isArray(data['slots'])) return undefined;
  const slots = list(data['slots'])
    .flatMap((item) => {
      const slot = slotOf(item);
      return slot === undefined ? [] : [slot];
    })
    .slice(0, MAX_SLOTS);
  return { stamp, slots, known: data['bindings'] === 'read' };
}

export const keepSlots = (memory: SlotsMemory, key: string, entry: SlotsEntry): SlotsMemory => ({
  ...memory,
  [key]: entry,
});

/** A read that failed: the slots kept are the ones before, and the scenario is read again at the next visit. */
export function failSlots(memory: SlotsMemory, key: string, why: string): SlotsMemory {
  const before = memory[key];
  return {
    ...memory,
    [key]: {
      stamp: before?.stamp ?? '',
      slots: before?.slots ?? [],
      known: before?.known ?? false,
      failed: true,
      why,
      stale: true,
    },
  };
}

/** Every scenario's slots marked as built on something that changed. */
export function markSlotsStale(memory: SlotsMemory): SlotsMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, SlotsEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

/** Whether the slots of `key` are to be read: never read, failed, marked stale, or read over a minute ago. */
export function slotsNeedRead(memory: SlotsMemory, key: string, nowMs: number): boolean {
  const entry = memory[key];
  if (entry === undefined || entry.stamp === '' || entry.failed === true || entry.stale === true) {
    return true;
  }
  const read = Date.parse(entry.stamp);
  return Number.isNaN(read) || nowMs - read > FRESH_MS;
}

// ---- the facts of a row, read back ----------------------------------------------------------------

interface Fact {
  readonly key: string;
  readonly kind: 'scenario' | 'composition';
  readonly id?: string;
  readonly name: string;
  readonly version: number | null;
  readonly flow: string | null;
  readonly flowVersion: number | null;
  readonly slots: number | null;
  readonly status: string;
  readonly reasons: readonly string[];
  readonly running: boolean;
  readonly check: { readonly status: string; readonly version: number | null } | null;
  readonly members: number | null;
  readonly enabled: number | null;
  readonly lifecycle: string | null;
  /** The state of the self-check under way (`pending`, `running`, `repairing`); `null` when none is. */
  readonly live: string | null;
  /** The kind of the operation that works on the row (`scenario_generation`); empty when only the list says so. */
  readonly op: string;
}

function scenarioFacts(known: PanelData): Fact[] {
  return known.items.flatMap((item: unknown): Fact[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    const name = str(item['name']);
    if (key === undefined || name === undefined) return [];
    const id = str(item['id']);
    const check = isDict(item['check']) ? item['check'] : undefined;
    return [
      {
        key,
        kind: 'scenario',
        ...(id === undefined ? {} : { id }),
        name,
        version: finite(item['version']) ?? null,
        flow: str(item['flow']) ?? null,
        flowVersion: finite(item['flowVersion']) ?? null,
        slots: finite(item['slots']) ?? null,
        status: str(item['status']) ?? 'unchecked',
        reasons: list(item['reasons']).filter(
          (reason): reason is string => typeof reason === 'string',
        ),
        running: item['running'] === true,
        check:
          check === undefined
            ? null
            : {
                status: str(check['status']) ?? 'other',
                version: finite(check['version']) ?? null,
              },
        members: null,
        enabled: null,
        lifecycle: null,
        live: null,
        op: '',
      },
    ];
  });
}

function compositionFacts(memory: ProjectMemory): Fact[] {
  return (memory.compositions ?? []).map((item: CompositionFact): Fact => ({
    key: item.key,
    kind: 'composition',
    ...(item.id === '' ? {} : { id: item.id }),
    name: item.name,
    version: null,
    flow: null,
    flowVersion: null,
    slots: null,
    status: item.status,
    reasons: item.reasons,
    running: false,
    check: null,
    members: item.members,
    enabled: item.enabled,
    lifecycle: item.lifecycle,
    live: null,
    op: '',
  }));
}

/** The `live` value of a row an operation works on whose self-check view says nothing of it. */
const OPERATION = 'operation';

const SELF_CHECK_REASONS: ReadonlySet<string> = new Set([
  'self_check_none',
  'self_check_old',
  'self_check_failed',
]);

/**
 * What the row says about itself once the live self-check is taken into account. The precedence: the view of
 * the state file (the newest, the one the bars show) over the status and reasons of the list, but only where
 * it says more than the list can: a check under way (`live`, the row is not "unchecked" nor "no self-check
 * yet" while it runs) or one that ended in failure on the current version (the row is failing, with the
 * reason of the failure). A finished check that passed, or one of an older version, leaves the list as it is.
 */
function withLiveCheck(fact: Fact, memory: ProjectMemory, operations: Operations): Fact {
  const check = checkOf(fact, memory);
  const op =
    operations.find((item) => OPERATION_KINDS.has(item.kind) && item.label === fact.name)?.kind ??
    '';
  if ((fact.running || op !== '') && !(check?.live === true && isInFlight(check.status))) {
    // The list only says that an operation works on the scenario; its kind comes from the operations in
    // progress when one names the scenario. Either way the row says so, not "unchecked".
    return {
      ...fact,
      live: OPERATION,
      op,
      reasons: fact.reasons.filter(
        (reason) => reason !== 'self_check_none' && reason !== 'self_check_old',
      ),
    };
  }
  if (check === undefined || !check.live) return fact;
  if (isInFlight(check.status)) {
    return {
      ...fact,
      live: check.status,
      reasons: fact.reasons.filter((reason) => !SELF_CHECK_REASONS.has(reason)),
    };
  }
  if ((check.status === 'failed' || check.status === 'interrupted') && !olderThan(check, fact)) {
    const kept = fact.reasons.filter(
      (reason) => reason !== 'self_check_none' && reason !== 'self_check_old',
    );
    return {
      ...fact,
      status: 'failing',
      reasons: kept.includes('self_check_failed') ? kept : [...kept, 'self_check_failed'],
    };
  }
  return fact;
}

type Operations = NonNullable<BodyContext['operations']>;

/** The kinds of operation that work on a scenario, which a row names. */
const OPERATION_KINDS: ReadonlySet<string> = new Set([
  'scenario_generation',
  'self_check',
  'drift_check',
]);

const factsOf = (known: PanelData, memory: ProjectMemory, operations: Operations = []): Fact[] => [
  ...scenarioFacts(known).map((fact) => withLiveCheck(fact, memory, operations)),
  ...compositionFacts(memory),
];

/** What a slots read is made for: a scenario or a composition, by its id. */
export interface SlotsTarget {
  readonly kind: 'scenario' | 'composition';
  readonly id: string;
}

/** The target of the slots read of the row with `key`, or `undefined` when the data holds no such row. */
export function scenarioTargetOf(
  known: PanelData,
  memory: ProjectMemory,
  key: string | undefined,
): SlotsTarget | undefined {
  const fact = key === undefined ? undefined : factsOf(known, memory).find((f) => f.key === key);
  return fact?.id === undefined ? undefined : { kind: fact.kind, id: fact.id };
}

/** The key of the first row: the current one until the person picks another. */
export function firstScenarioKey(known: PanelData, memory: ProjectMemory): string | undefined {
  return factsOf(known, memory)[0]?.key;
}

// ---- the last self-check of a row -----------------------------------------------------------------

interface CheckFact {
  readonly status: string;
  /** The check is the view of the state file, not only the status the list carries. */
  readonly live: boolean;
  readonly version: number | null;
  /** When the state file wrote the view; absent for a check known only from the list. */
  readonly at: string | null;
  readonly steps: readonly CheckStepFact[];
  readonly moreSteps: number;
  readonly failure: { readonly step: number | null; readonly message: string } | null;
  readonly failureHttp: number | null;
}

/**
 * The last self-check of a scenario: the view of the state file when it holds the scenario (it is the newest
 * and has the steps), else the status the list carries.
 */
function checkOf(fact: Fact, memory: ProjectMemory): CheckFact | undefined {
  if (fact.kind !== 'scenario') return undefined;
  const id = fact.id?.toLowerCase();
  const checks = memory.checks;
  const view =
    id === undefined ? undefined : checks?.scenarios.find((item) => item.id.toLowerCase() === id);
  if (view !== undefined && checks !== undefined) {
    const failed = failedStep(view);
    return {
      status: view.status,
      live: true,
      version: view.version ?? fact.check?.version ?? null,
      at: checks.savedAt === '' ? null : checks.savedAt,
      steps: view.steps,
      moreSteps: view.moreSteps,
      failure:
        view.failure === undefined
          ? null
          : { step: failed.step ?? null, message: view.failure.message },
      failureHttp: failed.http ?? null,
    };
  }
  return fact.check === null
    ? undefined
    : {
        status: fact.check.status,
        live: false,
        version: fact.check.version,
        at: null,
        steps: [],
        moreSteps: 0,
        failure: null,
        failureHttp: null,
      };
}

const olderThan = (check: CheckFact, fact: Fact): boolean =>
  check.version !== null &&
  fact.version !== null &&
  check.version < fact.version &&
  !isInFlight(check.status);

const stateWord = (t: Translator, status: string): string =>
  t(`panel.scen.state.${STATES.has(status) ? status : 'other'}`);

type Tone = 'success' | 'error' | 'warning' | undefined;

/** The glyph and the colour of a check state: passed ✓, failed ✕, under way ↻, anything the environment stopped ⚠. */
function stateLook(status: string): { glyph: string; tone: Tone } {
  if (status === 'passed' || status === 'passed_after_repair') {
    return { glyph: '✓', tone: 'success' };
  }
  if (status === 'failed' || status === 'interrupted') return { glyph: '✕', tone: 'error' };
  if (isInFlight(status)) return { glyph: '↻', tone: undefined };
  return { glyph: MARK, tone: 'warning' };
}

const withTone = (text: string, color: Tone): Cell =>
  color === undefined ? { text } : { text, color };

// ---- the drawing ----------------------------------------------------------------------------------

/** The state cell of a row: the live check's own word while one runs, else the status of the row. */
function stateCell(t: Translator, fact: Fact): Cell {
  if (fact.live === null) return statusCell(t, fact.status, fact.running);
  if (fact.live !== OPERATION) return { text: `↻ ${stateWord(t, fact.live)}` };
  const word = OPERATION_KINDS.has(fact.op)
    ? t(`panel.scen.op.${fact.op}`)
    : t('panel.scen.state.operation');
  return { text: `↻ ${word}` };
}

function flowName(flows: PanelData, id: string | null): string | null {
  if (id === null) return null;
  for (const item of flows.items) {
    if (isDict(item) && item['id'] === id) return str(item['name']) ?? null;
  }
  return null;
}

function flowLine(t: Translator, fact: Fact, flows: PanelData): string {
  if (fact.flow === null) return t('panel.scen.noFlow');
  const name = flowName(flows, fact.flow);
  if (name === null) return flows.stamp === '' ? '—' : t('panel.scen.flowMissing');
  return fact.flowVersion === null
    ? name
    : t('panel.scen.flowLine', { name, version: fact.flowVersion });
}

function dataCell(t: Translator, fact: Fact, slots: SlotsMemory): Cell {
  const entry = slots[fact.key];
  if (entry !== undefined && entry.stamp !== '') {
    if (entry.slots.length === 0) return { text: '—' };
    if (!entry.known) return { text: t.plural('panel.scen.slotsCell', entry.slots.length) };
    const missing = entry.slots.filter(
      (slot) => slot.state === 'unbound' || slot.state === 'stale',
    ).length;
    return missing > 0
      ? { text: t.plural('panel.scen.missingCell', missing), color: 'warning' }
      : { text: `✓ ${String(entry.slots.length)}`, color: 'success' };
  }
  if (fact.reasons.includes('slot_missing')) {
    return { text: `${MARK} ${t('panel.scen.cell.none')}`, color: 'warning' };
  }
  return fact.slots === null || fact.slots === 0
    ? { text: '—' }
    : { text: t.plural('panel.scen.slotsCell', fact.slots) };
}

function checkCell(
  t: Translator,
  fact: Fact,
  check: CheckFact | undefined,
  nowMs: number,
  aged: boolean,
): Cell {
  if (fact.kind === 'composition') return { text: t('panel.scen.composition') };
  if (check === undefined) return { text: `○ ${t('panel.scen.cell.none')}` };
  if (olderThan(check, fact)) {
    return { text: `${MARK} ${t('panel.scen.cell.old')}`, color: 'warning' };
  }
  const look = stateLook(check.status);
  const base = `${look.glyph} ${stateWord(t, check.status)}`;
  const age = aged && check.at !== null ? ageText(t, check.at, nowMs) : '';
  return withTone(age === '' ? base : `${base} · ${age}`, look.tone);
}

/** The lines the data of a row take: a summary, and one line per slot when they are read. */
function dataDetails(t: Translator, fact: Fact, slots: SlotsMemory): Detail[] {
  const label = t('panel.detail.data');
  const entry = slots[fact.key];
  if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
    return fact.kind === 'scenario' && (fact.slots ?? 0) === 0 && fact.slots !== null
      ? [{ label, value: t('panel.scen.noSlots') }]
      : [{ label, value: t('panel.scen.dataReading') }];
  }
  if (entry.failed === true && entry.slots.length === 0) {
    return [{ label, value: t('panel.scen.dataFailed'), color: 'warning' }];
  }
  if (entry.slots.length === 0) return [{ label, value: t('panel.scen.noSlots') }];
  const missing = entry.slots.filter(
    (slot) => slot.state === 'unbound' || slot.state === 'stale',
  ).length;
  const summary: Detail = !entry.known
    ? { label, value: t('panel.scen.dataUnknown') }
    : missing > 0
      ? {
          label,
          value: t('panel.scen.dataMissing', { missing, n: entry.slots.length }),
          color: 'warning',
        }
      : { label, value: t('panel.scen.dataAll', { n: entry.slots.length }) };
  return [
    summary,
    ...entry.slots.map((slot): Detail => {
      switch (slot.state) {
        case 'bound': {
          const dataset =
            slot.dataset === null
              ? t('panel.scen.slotBoundUnnamed')
              : t('panel.scen.slotBound', { dataset: slot.dataset });
          return {
            label: slot.name,
            value:
              slot.rows === null
                ? dataset
                : `${dataset} · ${t.plural('panel.scen.slotRows', slot.rows)}`,
          };
        }
        case 'unbound':
          return { label: slot.name, value: t('panel.scen.slotNone'), color: 'warning' };
        case 'stale':
          return { label: slot.name, value: t('panel.scen.slotStale'), color: 'warning' };
        case 'unknown':
          return { label: slot.name, value: t('panel.scen.slotUnknown') };
      }
    }),
  ];
}

function checkDetails(
  t: Translator,
  fact: Fact,
  check: CheckFact | undefined,
  nowMs: number,
): Detail[] {
  const label = t('panel.detail.selfCheck');
  if (fact.kind === 'composition') return [];
  if (check === undefined) return [{ label, value: `○ ${t('panel.scen.checkNone')}` }];
  const look = stateLook(check.status);
  const word = stateWord(t, check.status);
  if (olderThan(check, fact)) {
    return [
      {
        label,
        value: `${MARK} ${t('panel.scen.checkOld', {
          state: word,
          checked: check.version ?? '?',
          current: fact.version ?? '?',
        })}`,
        color: 'warning',
      },
    ];
  }
  const total = check.steps.length + check.moreSteps;
  const passed = check.steps.filter((step) => step.result === 'ok').length;
  const age = check.at === null ? '' : ageText(t, check.at, nowMs);
  const parts = [
    `${look.glyph} ${word}`,
    ...(check.steps.length > 0 ? [t('panel.scen.stepsPassed', { ok: passed, total })] : []),
    ...(age === '' ? [] : [age]),
  ];
  const lines: Detail[] = [
    { label, value: parts.join(' · '), ...(look.tone === undefined ? {} : { color: look.tone }) },
  ];
  if (check.failure !== null && look.tone !== 'success') {
    const where =
      check.failure.step === null
        ? ''
        : t('panel.scen.failedAt', {
            step: check.failure.step,
            http: check.failureHttp === null ? '' : ` (${String(check.failureHttp)})`,
          });
    const message = safe(check.failure.message, LIMIT.rowValue);
    const value = [where, message].filter((part) => part !== '').join(' · ');
    if (value !== '') lines.push({ label: t('panel.detail.failure'), value, color: 'error' });
  }
  return lines;
}

const STEP_GLYPH: Readonly<Record<string, string>> = { ok: '✓', failed: '✕', skipped: '–' };

function stepDetails(t: Translator, check: CheckFact | undefined): Detail[] {
  if (check === undefined) return [];
  const lines = check.steps.map((step, index): Detail => {
    const glyph = step.result === undefined ? '○' : (STEP_GLYPH[step.result] ?? '○');
    const where = [step.method, step.path].filter(Boolean).join(' ');
    const named = where === '' ? step.name : where;
    const what = named === '' ? `(${t('panel.scen.stepNoName')})` : named;
    const http = step.http === undefined ? '' : ` (${String(step.http)})`;
    return {
      label: String(index + 1),
      value: `${glyph} ${what}${http}`,
      ...(step.result === 'failed' ? { color: 'error' as const } : {}),
    };
  });
  return check.moreSteps > 0
    ? [...lines, { label: '…', value: t.plural('panel.more.beyond', check.moreSteps) }]
    : lines;
}

function reasonDetails(t: Translator, fact: Fact): Detail[] {
  return fact.reasons.flatMap((reason): Detail[] => {
    if (!REASONS.has(reason)) return [];
    const key =
      fact.kind === 'composition' && reason === 'drifted'
        ? 'panel.scen.reasonC.drifted'
        : `panel.scen.reason.${reason}`;
    return [
      {
        label: t('panel.detail.reason'),
        value: t(key),
        color: reason === 'self_check_failed' ? 'error' : 'warning',
      },
    ];
  });
}

/** The details of a row: its flow (or members), data, last self-check, reasons, the operation, the steps. */
function detailsOf(
  t: Translator,
  fact: Fact,
  flows: PanelData,
  memory: ProjectMemory,
  slots: SlotsMemory,
  nowMs: number,
): Detail[] {
  const check = checkOf(fact, memory);
  const head: Detail[] =
    fact.kind === 'composition'
      ? [
          {
            label: t('panel.detail.members'),
            value:
              fact.members === null
                ? '—'
                : [
                    t.plural('panel.scen.members', fact.members),
                    ...(fact.enabled === null
                      ? []
                      : [t('panel.scen.enabled', { n: fact.enabled })]),
                  ].join(' · '),
          },
          ...(fact.lifecycle === null
            ? []
            : [{ label: t('panel.detail.lifecycle'), value: fact.lifecycle }]),
        ]
      : [{ label: t('panel.detail.flows'), value: flowLine(t, fact, flows) }];
  return [
    ...head,
    ...dataDetails(t, fact, slots),
    ...checkDetails(t, fact, check, nowMs),
    ...reasonDetails(t, fact),
    ...(fact.running ? [{ label: t('panel.detail.running'), value: t('panel.scen.running') }] : []),
    ...stepDetails(t, check),
  ];
}

function flowsCell(t: Translator, fact: Fact): Cell {
  if (fact.kind === 'composition') {
    return { text: fact.members === null ? '—' : t('panel.scen.membersCell', { n: fact.members }) };
  }
  return { text: fact.flow === null ? '—' : '1' };
}

/**
 * The block of Build › Scenarios. `flows` is what the flows section holds (the names of the flows the
 * scenarios were built from), `memory` the compositions and the self-check view, `slots` the slots read for the
 * scenarios the person has been on.
 */
export function scenariosBlock(
  known: PanelData,
  ctx: BodyContext,
  flows: PanelData,
  memory: ProjectMemory,
  slots: SlotsMemory = EMPTY_SLOTS,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = factsOf(known, memory, ctx.operations ?? []);
  const wide = ctx.columns >= FLOWS_FROM;
  const aged = ctx.columns >= AGE_FROM;
  const stale = facts.filter((fact) => fact.status === 'stale').length;
  const incomplete = facts.filter((fact) => fact.status === 'incomplete').length;
  const failing = facts.filter((fact) => fact.status === 'failing').length;
  const alerts = [
    ...(stale > 0 ? [t.plural('panel.summary.scenStale', stale)] : []),
    ...(incomplete > 0 ? [t.plural('panel.summary.scenIncomplete', incomplete)] : []),
    ...(failing > 0 ? [t.plural('panel.summary.scenFailing', failing)] : []),
  ];
  const compositions = memory.compositions?.length ?? 0;
  // A project with compositions only still has rows: the section is empty when it has neither.
  const seen: PanelData = {
    ...known,
    items: [
      ...known.items,
      ...(memory.compositions ?? []).map((item): Json => ({ key: item.key })),
    ],
  };
  return sectionBlock(seen, ctx, {
    section: 'scenarios',
    title: t('panel.section.scenarios'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      { title: t('panel.col.state') },
      ...(wide ? [{ title: t('panel.col.flowCount'), right: true as const }] : []),
      { title: t('panel.col.data') },
      { title: t('panel.col.selfCheck') },
    ],
    line: (fact) => ({
      key: fact.key,
      cells: [
        { text: fact.name },
        stateCell(t, fact),
        ...(wide ? [{ ...flowsCell(t, fact), right: true as const }] : []),
        dataCell(t, fact, slots),
        checkCell(t, fact, checkOf(fact, memory), ctx.nowMs, aged),
      ],
    }),
    details: (fact) => detailsOf(t, fact, flows, memory, slots, ctx.nowMs),
    actions: (fact) => {
      const said = scenarioPhrase(t, fact, slots);
      const action: RowAction[] =
        said === undefined
          ? []
          : [
              {
                act: 'scenarioAction',
                hotkey: KEY.item,
                text: t('panel.act.puts', { phrase: said }),
              },
            ];
      return action;
    },
    summary: [
      t.plural('panel.summary.scenarios', known.items.length + known.more),
      ...(compositions > 0 ? [t.plural('panel.summary.compositions', compositions)] : []),
    ].join(' · '),
    alert: alerts.length === 0 ? undefined : alerts.join(' · '),
    empty: { text: t('panel.scen.empty'), phrase: t('panel.phrase.buildScenarios') },
  });
}

// ---- the action -----------------------------------------------------------------------------------

/** Whether a slot lacks data, as the slots read (the exact word) or the last check (the reason) says. */
function lacksData(fact: Fact, slots: SlotsMemory): boolean {
  const entry = slots[fact.key];
  if (entry !== undefined && entry.stamp !== '' && entry.known && entry.slots.length > 0) {
    return entry.slots.some((slot) => slot.state === 'unbound' || slot.state === 'stale');
  }
  return fact.reasons.includes('slot_missing');
}

/**
 * The sentence the action puts in the prompt: attach data when a slot lacks them, rebuild the scenario when it
 * is outdated, else run its self-check. A composition has none.
 */
function scenarioPhrase(t: Translator, fact: Fact, slots: SlotsMemory): string | undefined {
  if (fact.kind !== 'scenario') return undefined;
  const kind: PhraseKind = lacksData(fact, slots)
    ? 'bindData'
    : fact.status === 'stale'
      ? 'rebuildScenario'
      : 'selfCheck';
  return phrase(t, kind, { name: fact.name });
}

/** The phrase of the action on the row with key `itemKey`, or `undefined` when the data holds no such scenario. */
export function scenarioActionPhrase(
  t: Translator,
  known: PanelData,
  memory: ProjectMemory,
  itemKey: string | undefined,
  slots: SlotsMemory = EMPTY_SLOTS,
): string | undefined {
  const fact =
    itemKey === undefined ? undefined : factsOf(known, memory).find((item) => item.key === itemKey);
  return fact === undefined ? undefined : scenarioPhrase(t, fact, slots);
}
