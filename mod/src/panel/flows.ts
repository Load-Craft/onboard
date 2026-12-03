/**
 * The Flows block of the Build group: the flows of the project (`flows_list`, one row each with its status
 * and reasons) and, for the flow the person is on, its steps (`flows_get`, the outline). Pure functions of
 * the data and of the time, with no `$`: what a read is kept as, the rows and details a block draws, and
 * the phrase an action puts in the prompt.
 *
 * What is kept of a flow is its id, name, type, version, step count, status, reasons, the docs version it
 * is pinned to and what it was built from; of a step its number, kind, name, method and path. All of it
 * is text the server already masked, and passes the sieve again here. The phrases are fixed: a flow goes
 * into one only by the name this keeps. The steps live in the module's own memory (`StepsMemory`), never
 * in an atom, the store or the model's reach.
 */

import type { Translator } from '../../../mcp/src/context.js';
import type { Json } from '../data/facts.js';
import { panelTexts } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str, type Dict } from '../view/tree.js';
import type { PanelData } from './data.js';
import { KEY } from './keys.js';
import { ITEM_ID } from './place.js';
import { phrase } from './phrases.js';
import { sectionBlock, type BodyContext, type Cell } from './project.js';
import type { Block, Detail, ListRow } from './shell.js';

/** Flows the panel keeps; the rest is counted (`more`). */
export const MAX_FLOWS = 50;
/** Steps of one flow the panel keeps; the rest is counted. */
export const MAX_STEPS = 100;
/** From this many columns the table draws the source column and the full title of the docs column. */
const SOURCE_FROM = 90;
const MARK = '⚠';
const STATUS_GLYPH: Readonly<Record<string, string>> = {
  ready: '✓',
  stale: MARK,
  incomplete: MARK,
  failing: '✕',
  unchecked: '○',
};
const STATUS_COLOR: Readonly<Record<string, 'success' | 'warning' | 'error' | undefined>> = {
  ready: 'success',
  stale: 'warning',
  incomplete: 'warning',
  failing: 'error',
  unchecked: undefined,
};
const STATUSES = new Set(['ready', 'stale', 'failing', 'incomplete', 'unchecked']);
const REASON = /^[a-z][a-z_]{0,31}$/u;
const SPECS = new Set(['current', 'outdated', 'unpinned']);
/** An id the panel sends back to the server and keeps as a key: one word of letters, digits and `-`. */
const FLOW_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
/** A flow read again no sooner than this after it was read. */
const FRESH_MS = 60_000;

// ---- what a read is kept as -----------------------------------------------------------------------

const reasonsOf = (value: unknown): string[] =>
  list(value).flatMap((item) => (typeof item === 'string' && REASON.test(item) ? [item] : []));

const count = (value: unknown): number | null => {
  const n = finite(value);
  return n === undefined ? null : Math.max(0, Math.round(n));
};

/**
 * The flows of `flows_list` with `from_panel`, read at `stamp`; `undefined` for any other data (an error,
 * text, an answer without the list).
 */
export function parseFlows(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['flows'])) return undefined;
  const used = new Set<string>();
  const items = list(data['flows'])
    .slice(0, MAX_FLOWS)
    .flatMap((item, index): Json[] => {
      if (!isDict(item)) return [];
      const name = safe(str(item['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const id = str(item['id']);
      const keyed = id !== undefined && FLOW_ID.test(id) && ITEM_ID.test(id) && !used.has(id);
      const key = keyed ? id : `f${String(index + 1)}`;
      used.add(key);
      const status = str(item['status']);
      const spec = str(item['spec_status']);
      const docs = str(item['docs_id']);
      const source = str(item['source']);
      const kind = str(item['flow_type']);
      return [
        {
          key,
          ...(keyed ? { id } : {}),
          name,
          ...(kind === undefined ? {} : { type: safe(kind, LIMIT.short) }),
          version: count(item['version']),
          steps: count(item['steps']),
          status: status !== undefined && STATUSES.has(status) ? status : 'ready',
          reasons: reasonsOf(item['reasons']),
          running: item['running'] === true,
          spec: spec !== undefined && SPECS.has(spec) ? spec : null,
          docs: docs !== undefined && ITEM_ID.test(docs) ? docs : null,
          source: source === undefined || source === '' ? null : safe(source, LIMIT.short),
        },
      ];
    });
  const total = count(data['total']) ?? items.length;
  return { stamp, items, more: Math.max(0, total - items.length) };
}

// ---- the steps of one flow ------------------------------------------------------------------------

export interface StepFact {
  /** Outline number: `3`, `4.2`. */
  readonly num: string;
  readonly kind: 'request' | 'pause' | 'other';
  readonly name: string;
  readonly method?: string;
  readonly path?: string;
}

/** What the panel kept of the steps of one flow, and how the read of them ended. */
export interface StepsEntry {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
  readonly steps: readonly StepFact[];
  /** Every step the flow has, kept or not. */
  readonly total: number;
}

/** The steps kept, by the key of the flow. In the module's memory only. */
export type StepsMemory = Readonly<Record<string, StepsEntry>>;

export const EMPTY_STEPS: StepsMemory = {};

function stepOf(item: unknown): StepFact | undefined {
  if (!isDict(item)) return undefined;
  const num = str(item['num']);
  if (num === undefined || safe(num, LIMIT.short) === '') return undefined;
  const kind = item['kind'] === 'request' || item['kind'] === 'pause' ? item['kind'] : 'other';
  const method = str(item['method']);
  const path = str(item['path']);
  const cleanMethod = method === undefined ? '' : safe(method, LIMIT.short);
  const cleanPath = path === undefined ? '' : safe(path, LIMIT.rowValue);
  return {
    num: safe(num, LIMIT.short),
    kind,
    name: safe(str(item['name']) ?? '', LIMIT.rowValue),
    ...(cleanMethod === '' ? {} : { method: cleanMethod }),
    ...(cleanPath === '' ? {} : { path: cleanPath }),
  };
}

/** The steps of `flows_get` (data) read at `stamp`; `undefined` for any other data. */
export function parseSteps(data: unknown, stamp: string): StepsEntry | undefined {
  if (!isDict(data) || !isDict(data['outline']) || !Array.isArray(data['outline']['steps'])) {
    return undefined;
  }
  const outline: Dict = data['outline'];
  const steps = list(outline['steps'])
    .flatMap((item) => {
      const step = stepOf(item);
      return step === undefined ? [] : [step];
    })
    .slice(0, MAX_STEPS);
  return { stamp, steps, total: Math.max(count(outline['stepCount']) ?? 0, steps.length) };
}

export function keepSteps(memory: StepsMemory, key: string, entry: StepsEntry): StepsMemory {
  return { ...memory, [key]: entry };
}

/** A read that failed: the steps kept are the ones before, and the flow is read again at the next visit. */
export function failSteps(memory: StepsMemory, key: string, why: string): StepsMemory {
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

/** Every flow's steps marked as built on something that changed. */
export function markStepsStale(memory: StepsMemory): StepsMemory {
  return Object.fromEntries(
    Object.entries(memory).map(([key, entry]): [string, StepsEntry] => [
      key,
      entry.stale === true || entry.stamp === '' ? entry : { ...entry, stale: true },
    ]),
  );
}

/** Whether the steps of `key` are to be read: never read, failed, marked stale, or read over a minute ago. */
export function stepsNeedRead(memory: StepsMemory, key: string, nowMs: number): boolean {
  const entry = memory[key];
  if (entry === undefined || entry.stamp === '' || entry.failed === true || entry.stale === true) {
    return true;
  }
  const read = Date.parse(entry.stamp);
  return Number.isNaN(read) || nowMs - read > FRESH_MS;
}

// ---- the facts of a flow, read back ---------------------------------------------------------------

interface FlowFact {
  readonly key: string;
  readonly id?: string;
  readonly name: string;
  readonly steps: number | null;
  readonly status: string;
  readonly reasons: readonly string[];
  readonly running: boolean;
  readonly spec: string | null;
  readonly docs: string | null;
  readonly source: string | null;
  readonly type: string | null;
}

function flowFacts(known: PanelData): FlowFact[] {
  return known.items.flatMap((item: unknown): FlowFact[] => {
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
        steps: finite(item['steps']) ?? null,
        status: str(item['status']) ?? 'ready',
        reasons: list(item['reasons']).filter(
          (reason): reason is string => typeof reason === 'string',
        ),
        running: item['running'] === true,
        spec: str(item['spec']) ?? null,
        docs: str(item['docs']) ?? null,
        source: str(item['source']) ?? null,
        type: str(item['type']) ?? null,
      },
    ];
  });
}

interface DocsVersion {
  readonly key: string;
  readonly version: string;
  readonly current: boolean;
}

function docsVersions(docs: PanelData): DocsVersion[] {
  return docs.items.flatMap((item: unknown): DocsVersion[] => {
    if (!isDict(item)) return [];
    const key = str(item['key']);
    return key === undefined
      ? []
      : [{ key, version: str(item['version']) ?? '', current: item['current'] === true }];
  });
}

/** The id the key of a flow stands for when the flow's steps are read: the flow's own id, if it has one. */
export function flowIdOf(known: PanelData, key: string | undefined): string | undefined {
  return flowFacts(known).find((flow) => flow.key === key)?.id;
}

/** The key of the first flow: the current one until the person picks another. */
export function firstFlowKey(known: PanelData): string | undefined {
  return flowFacts(known)[0]?.key;
}

// ---- the drawing ----------------------------------------------------------------------------------

/** What the docs column says about a flow: the version it is pinned to, and whether that is an older one. */
interface DocsCell {
  readonly text: string;
  readonly older: boolean;
}

function docsOf(flow: FlowFact, versions: readonly DocsVersion[]): DocsCell {
  const pinned = flow.docs === null ? undefined : versions.find((item) => item.key === flow.docs);
  const older = flow.spec === 'outdated' || (pinned !== undefined && !pinned.current);
  if (pinned !== undefined && pinned.version !== '') {
    return { text: older ? `${MARK} ${pinned.version}` : pinned.version, older };
  }
  if (flow.spec === 'unpinned') return { text: '—', older: false };
  return { text: older ? MARK : '—', older };
}

function docsDetail(t: Translator, flow: FlowFact, versions: readonly DocsVersion[]): Detail {
  const label = t('panel.detail.docs');
  const pinned = flow.docs === null ? undefined : versions.find((item) => item.key === flow.docs);
  const current = versions.find((item) => item.current);
  const older = flow.spec === 'outdated' || (pinned !== undefined && !pinned.current);
  if (older) {
    const version =
      pinned?.version === undefined || pinned.version === '' ? undefined : pinned.version;
    const against = current === undefined || current.version === '' ? undefined : current.version;
    const value =
      version === undefined
        ? t('panel.flows.docsUnknown')
        : against === undefined
          ? t('panel.flows.docsOlderUnknown', { version })
          : t('panel.flows.docsOlder', { version, current: against });
    return { label, value: `${MARK} ${value}`, color: 'warning' };
  }
  if (pinned !== undefined && pinned.version !== '') return { label, value: pinned.version };
  return {
    label,
    value: flow.spec === 'unpinned' ? t('panel.flows.docsUnpinned') : '—',
  };
}

/** The state cell of an item of a list: its status as a glyph and a word, with a mark while an operation works on it. */
export function statusCell(t: Translator, status: string, running: boolean): Cell {
  const glyph = STATUS_GLYPH[status] ?? '○';
  const word = t(`panel.flows.state.${STATUSES.has(status) ? status : 'ready'}`);
  const color = STATUS_COLOR[status];
  const text = `${glyph} ${word}${running ? ' ↻' : ''}`;
  return color === undefined ? { text } : { text, color };
}

const stateCell = (t: Translator, flow: FlowFact): Cell => statusCell(t, flow.status, flow.running);

/** One step as a line of details: its number, then `METHOD path` for a request, else its name. */
function stepDetail(t: Translator, step: StepFact): Detail {
  if (step.kind === 'request' && (step.method !== undefined || step.path !== undefined)) {
    return { label: step.num, value: [step.method, step.path].filter(Boolean).join(' ') };
  }
  const name =
    step.name === '' ? (step.kind === 'pause' ? t('panel.flows.pause') : '—') : step.name;
  return { label: step.num, value: name };
}

function stepLines(t: Translator, entry: StepsEntry | undefined): readonly Detail[] {
  const label = t('panel.col.steps');
  if (entry === undefined || (entry.stamp === '' && entry.failed !== true)) {
    return [{ label, value: t('panel.flows.stepsReading') }];
  }
  if (entry.failed === true && entry.steps.length === 0) {
    return [{ label, value: t('panel.flows.stepsFailed'), color: 'warning' }];
  }
  if (entry.steps.length === 0) return [{ label, value: t('panel.flows.stepsNone') }];
  return entry.steps.map((step) => stepDetail(t, step));
}

/**
 * The block of Build › Flows. `docs` is what the docs section holds (the versions the flows are pinned to),
 * `steps` the steps read for the flows the person has been on.
 */
export function flowsBlock(
  known: PanelData,
  ctx: BodyContext,
  docs: PanelData,
  steps: StepsMemory = EMPTY_STEPS,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = flowFacts(known);
  const versions = docsVersions(docs);
  const stale = facts.filter((flow) => flow.status === 'stale').length;
  const incomplete = facts.filter((flow) => flow.status === 'incomplete').length;
  const wide = ctx.columns >= SOURCE_FROM;
  const alerts = [
    ...(stale > 0 ? [t.plural('panel.summary.flowsStale', stale)] : []),
    ...(incomplete > 0 ? [t.plural('panel.summary.flowsIncomplete', incomplete)] : []),
  ];
  return sectionBlock(known, ctx, {
    section: 'flows',
    title: t('panel.section.flows'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      { title: t('panel.col.state') },
      { title: t('panel.col.steps'), right: true },
      { title: t(wide ? 'panel.col.docsVersion' : 'panel.col.docsShort') },
      ...(wide ? [{ title: t('panel.col.source') }] : []),
    ],
    line: (flow) => {
      const docsCell = docsOf(flow, versions);
      return {
        key: flow.key,
        cells: [
          { text: flow.name },
          stateCell(t, flow),
          { text: flow.steps === null ? '—' : String(flow.steps) },
          docsCell.older ? { text: docsCell.text, color: 'warning' } : { text: docsCell.text },
          ...(wide ? [{ text: flow.source ?? '—' }] : []),
        ],
      };
    },
    details: (flow) => [
      {
        label: t('panel.detail.source'),
        value:
          [flow.source, flow.type].filter((part) => part !== null && part !== '').join(' · ') ||
          '—',
      },
      docsDetail(t, flow, versions),
      ...flow.reasons.flatMap((reason): Detail[] =>
        reason === 'needs_input' || reason === 'old_docs'
          ? [
              {
                label: t('panel.detail.reason'),
                value: t(`panel.flows.reason.${reason}`),
                color: 'warning' as const,
              },
            ]
          : [],
      ),
      ...(flow.running
        ? [{ label: t('panel.detail.running'), value: t('panel.flows.running') }]
        : []),
      ...(flow.id === undefined ? [] : stepLines(t, steps[flow.key])),
    ],
    actions: (flow) => {
      const said = flowPhrase(t, flow);
      return said === undefined
        ? []
        : [
            {
              act: 'flowAction',
              hotkey: KEY.item,
              text: t('panel.act.puts', { phrase: said }),
            },
          ];
    },
    rowExtra: (flow): Partial<ListRow> => {
      const entry = steps[flow.key];
      const kept = entry?.steps.length ?? 0;
      const beyond = entry === undefined ? 0 : Math.max(0, entry.total - kept);
      return flow.id === undefined ? {} : { steps: { beyond } };
    },
    summary: t.plural('panel.summary.flows', known.items.length + known.more),
    alert: alerts.length === 0 ? undefined : alerts.join(' · '),
    empty: { text: t('panel.flows.empty'), phrase: t('panel.phrase.buildFlows') },
  });
}

// ---- the action -----------------------------------------------------------------------------------

/** The sentence the flow's action puts in the prompt: rebuild it when it is outdated, else show it. */
function flowPhrase(t: Translator, flow: FlowFact): string | undefined {
  return phrase(t, flow.status === 'stale' ? 'rebuildFlow' : 'showFlow', { name: flow.name });
}

/** The phrase of the action on the flow with key `itemKey`, or `undefined` when the data holds no such flow. */
export function flowActionPhrase(
  t: Translator,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  const flow =
    itemKey === undefined ? undefined : flowFacts(known).find((item) => item.key === itemKey);
  return flow === undefined ? undefined : flowPhrase(t, flow);
}
