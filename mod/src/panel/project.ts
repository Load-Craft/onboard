/**
 * The Project group of the panel: the versions of the API docs (`project_get_docs` with `versions`) and
 * the environments (`process_get_status`, whose data lists each with how its last connection check
 * ended). Pure functions of the data and of the time, with no `$`: what a read is kept as, the body a
 * section draws (list, details, the states), what needs attention and the phrase each action puts in
 * the prompt.
 *
 * What is kept of an environment is its name, whether it is protected and how its check ended: never an
 * address, a header or a value (the status carries none, and a field it did not name is not taken). Every
 * text of the server passes the sieve. The phrases are fixed: an environment goes into one only by the
 * name this keeps, the docs phrase carries no word of the data.
 */

import type { Translator } from '../../../mcp/src/context.js';
import type { Json } from '../data/facts.js';
import { panelTexts, type Locale } from '../i18n.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str, type Dict } from '../view/tree.js';
import type { PanelData } from './data.js';
import { KEY } from './keys.js';
import {
  EMPTY_MEMORY,
  type EndpointsFacts,
  type EnvDetails,
  type ProjectMemory,
} from './memory.js';
import { ITEM_ID, type Section } from './place.js';
import { phrase } from './phrases.js';
import type { Block, Detail, ListRow, RowAction, RowPart } from './shell.js';
import { failureReason, stateOf } from './states.js';
import type { ActName } from './tree.js';

/** Versions and environments the panel keeps (the read shows at most as many versions). */
const MAX_ITEMS = 50;
/** Columns from which the docs draw all five of their columns. */
const WIDE_FROM = 60;
const GAP = '  ';
const NAME_MIN = 6;
/** Columns kept for ` +N` after the names, for the longest label of a line and the least a list of names gets. */
const MORE_ROOM = 4;
const LABEL_ROOM = 18;
const NAMES_MIN = 12;
const MARK = '⚠';
/** A section read within this time is not read again on entry. */
const FRESH_MS = 60_000;
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/u;
const REASON = /^[a-z][a-z_]{0,31}$/u;
const STATES = new Set(['ready', 'stale', 'failing', 'incomplete', 'unchecked']);

// ---- what a read is kept as -----------------------------------------------------------------------

const timeOf = (value: unknown): string | undefined => {
  const raw = str(value);
  return raw !== undefined && ISO_TIME.test(raw) && !Number.isNaN(Date.parse(raw))
    ? raw
    : undefined;
};

/** `id` when it may stand as the id of an item (the place keeps it), else a key of the position. */
function keyOf(raw: string | undefined, used: Set<string>, fallback: string): string {
  const key = raw !== undefined && ITEM_ID.test(raw) && !used.has(raw) ? raw : fallback;
  used.add(key);
  return key;
}

const reasonsOf = (value: unknown): string[] =>
  list(value).flatMap((item) => (typeof item === 'string' && REASON.test(item) ? [item] : []));

/**
 * The versions of `project_get_docs` with `versions: true`, read at `stamp`; `undefined` for any other
 * data (an answer of another mode, an error, text).
 */
export function parseDocs(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || data['mode'] !== 'versions' || !Array.isArray(data['versions'])) {
    return undefined;
  }
  const used = new Set<string>();
  const items = list(data['versions'])
    .slice(0, MAX_ITEMS)
    .flatMap((item, index): Json[] => {
      if (!isDict(item)) return [];
      const status = str(item['status']);
      const at = timeOf(item['at']);
      return [
        {
          key: keyOf(str(item['id']), used, `v${String(index + 1)}`),
          version: safe(str(item['version']) ?? '', LIMIT.name),
          current: item['is_current'] === true,
          status: status !== undefined && STATES.has(status) ? status : 'ready',
          reasons: reasonsOf(item['reasons']),
          pinned: finite(item['pinned_flows']) ?? null,
          endpoints: finite(item['endpoints_count']) ?? null,
          ...(at === undefined ? {} : { at }),
        },
      ];
    });
  const count = finite(data['count']) ?? items.length;
  return { stamp, items, more: Math.max(0, Math.round(count) - items.length) };
}

/**
 * The environments of `process_get_status` (data), read at `stamp`: name, protection and how the last
 * connection check ended. `undefined` for data without the list.
 */
export function parseEnvs(data: unknown, stamp: string): PanelData | undefined {
  if (!isDict(data) || !Array.isArray(data['environments'])) return undefined;
  const used = new Set<string>();
  const items = list(data['environments'])
    .slice(0, MAX_ITEMS)
    .flatMap((item, index): Json[] => {
      if (!isDict(item)) return [];
      const name = safe(str(item['name']) ?? '', LIMIT.name);
      if (name === '') return [];
      const check = isDict(item['check']) ? item['check'] : undefined;
      const state = str(check?.['state']);
      const kind = state === 'ok' || state === 'failed' || state === 'never' ? state : 'unknown';
      const at = timeOf(check?.['at']);
      const code = str(check?.['code']);
      return [
        {
          key: keyOf(name, used, `env-${String(index)}`),
          name,
          protected: item['protected'] === true,
          check: kind,
          ...(at === undefined ? {} : { at }),
          ...(kind === 'failed'
            ? { code: code !== undefined && REASON.test(code) ? code : 'unknown' }
            : {}),
          reasons: kind === 'failed' ? ['probe_failed'] : kind === 'never' ? ['never_probed'] : [],
        },
      ];
    });
  return { stamp, items, more: 0 };
}

/** Whether entering the section reads it: never read, failed, marked stale, or read over a minute ago. */
export function needsRead(known: PanelData, nowMs: number): boolean {
  if (known.stamp === '' || known.failed === true || known.stale === true) return true;
  const read = Date.parse(known.stamp);
  return Number.isNaN(read) || nowMs - read > FRESH_MS;
}

// ---- the facts of an item, read back --------------------------------------------------------------

interface DocsFact {
  readonly key: string;
  readonly version: string;
  readonly current: boolean;
  readonly stale: boolean;
  readonly reasons: readonly string[];
  readonly pinned: number | null;
  readonly endpoints: number | null;
  readonly at?: string;
}

interface EnvFact {
  readonly key: string;
  readonly name: string;
  readonly protected: boolean;
  readonly check: 'ok' | 'failed' | 'never' | 'unknown';
  readonly code?: string;
  readonly at?: string;
  readonly reasons: readonly string[];
}

const dicts = (known: PanelData): Dict[] =>
  known.items.flatMap((item: unknown): Dict[] => (isDict(item) ? [item] : []));

function docsFacts(known: PanelData): DocsFact[] {
  return dicts(known).flatMap((item): DocsFact[] => {
    const key = str(item['key']);
    if (key === undefined) return [];
    const at = str(item['at']);
    return [
      {
        key,
        version: str(item['version']) ?? '',
        current: item['current'] === true,
        stale: item['status'] !== undefined && item['status'] !== 'ready',
        reasons: list(item['reasons']).filter(
          (reason): reason is string => typeof reason === 'string',
        ),
        pinned: finite(item['pinned']) ?? null,
        endpoints: finite(item['endpoints']) ?? null,
        ...(at === undefined ? {} : { at }),
      },
    ];
  });
}

function envFacts(known: PanelData): EnvFact[] {
  return dicts(known).flatMap((item): EnvFact[] => {
    const key = str(item['key']);
    const name = str(item['name']);
    if (key === undefined || name === undefined) return [];
    const check = item['check'];
    const at = str(item['at']);
    const code = str(item['code']);
    return [
      {
        key,
        name,
        protected: item['protected'] === true,
        check: check === 'ok' || check === 'failed' || check === 'never' ? check : 'unknown',
        ...(code === undefined ? {} : { code }),
        ...(at === undefined ? {} : { at }),
        reasons: list(item['reasons']).filter(
          (reason): reason is string => typeof reason === 'string',
        ),
      },
    ];
  });
}

/** What needs attention in the group: versions with flows still on them, environments not checked or failed. */
export function attentionCount(docs: PanelData, envs: PanelData): number {
  return (
    docsFacts(docs).filter((version) => version.stale).length +
    envFacts(envs).filter((env) => env.check === 'never' || env.check === 'failed').length
  );
}

// ---- the drawing ----------------------------------------------------------------------------------

export interface BodyContext {
  readonly locale: Locale;
  /** `bodyColumns` of the pane. */
  readonly columns: number;
  readonly nowMs: number;
  /** The section is being read again. */
  readonly refreshing?: boolean;
  /** The long operations in progress that work on a named object: their kind and what they work on. */
  readonly operations?: readonly { readonly kind: string; readonly label: string }[];
}

type Color = RowPart['color'];

export interface Cell {
  readonly text: string;
  readonly color?: Color;
  readonly right?: true;
}

interface Line {
  readonly key: string;
  readonly cells: readonly Cell[];
  readonly details: readonly Detail[];
  readonly actions: readonly RowAction[];
}

const size = (value: string): number => [...value].length;

function clip(value: string, width: number): string {
  if (size(value) <= width) return value;
  return width <= 1
    ? [...value].slice(0, width).join('')
    : `${[...value].slice(0, width - 1).join('')}…`;
}

const padded = (value: string, width: number, right: boolean): string => {
  const fill = ' '.repeat(Math.max(0, width - size(value)));
  return right ? fill + value : value + fill;
};

/** Columns taken from the width of a block: border, padding and the marker of a row. */
const FRAME = 5;

interface Table {
  readonly header: string;
  readonly rows: readonly Pick<ListRow, 'key' | 'cells' | 'parts'>[];
}

/**
 * Lays the columns out in the width a block has: the first gives way (its text is cut), then the last.
 * The titles are upper case; the columns marked `right` are aligned to their right edge.
 */
function table(
  header: readonly { readonly title: string; readonly right?: true; readonly yields?: true }[],
  lines: readonly Line[],
  total: number,
): Table {
  const count = header.length;
  const widths = header.map((column, index) =>
    Math.max(size(column.title), ...lines.map((line) => size(line.cells[index]?.text ?? ''))),
  );
  const gaps = (count - 1) * size(GAP);
  let excess = widths.reduce((sum, width) => sum + width, 0) + gaps - (total - FRAME);
  if (excess > 0 && count > 0) {
    const give = Math.max(
      0,
      header.findIndex((column) => column.yields === true),
    );
    const first = widths[give] ?? 0;
    const cut = Math.min(excess, Math.max(0, first - NAME_MIN));
    widths[give] = first - cut;
    excess -= cut;
  }
  if (excess > 0 && count > 1) {
    const last = widths[count - 1] ?? 0;
    widths[count - 1] = Math.max(1, last - excess);
  }
  const lay = (cells: readonly Cell[]): { text: string; parts: RowPart[] } => {
    const parts = cells.map((cell, index): RowPart => {
      const width = widths[index] ?? 0;
      const right = header[index]?.right === true;
      const fitted = padded(clip(cell.text, width), width, right);
      const text = index === count - 1 ? fitted : fitted + GAP;
      return cell.color === undefined ? { text } : { text, color: cell.color };
    });
    return { text: parts.map((part) => part.text).join(''), parts };
  };
  return {
    header: lay(header.map((column) => ({ text: column.title.toUpperCase() }))).text.trimEnd(),
    rows: lines.map((line) => {
      const laid = lay(line.cells);
      const colored = laid.parts.some((part) => part.color !== undefined);
      return { key: line.key, cells: laid.text, ...(colored ? { parts: laid.parts } : {}) };
    }),
  };
}

/** `2 h ago`: how long before `nowMs` the time was; empty when it is no time. */
export function ageText(t: Translator, at: string | undefined, nowMs: number): string {
  const then = at === undefined ? Number.NaN : Date.parse(at);
  if (Number.isNaN(then)) return '';
  const span = Math.max(0, nowMs - then);
  if (span < MINUTE_MS) return t('panel.age.now');
  if (span < HOUR_MS) return t('panel.age.min', { n: Math.floor(span / MINUTE_MS) });
  if (span < DAY_MS) return t('panel.age.hour', { n: Math.floor(span / HOUR_MS) });
  return t('panel.age.day', { n: Math.floor(span / DAY_MS) });
}

export interface Spec<F extends { readonly key: string }> {
  readonly section: Section;
  readonly title: string;
  readonly facts: readonly F[];
  readonly header: (wide: boolean) => readonly {
    readonly title: string;
    readonly right?: true;
    /** The column that gives way first when the width is short (the first by default). */
    readonly yields?: true;
  }[];
  readonly line: (fact: F, wide: boolean) => Omit<Line, 'details' | 'actions'>;
  readonly details: (fact: F) => readonly Detail[];
  readonly actions: (fact: F) => readonly RowAction[];
  /** What a row carries besides its columns, details and actions. */
  readonly rowExtra?: (fact: F) => Partial<ListRow>;
  readonly summary: string;
  readonly alert: string | undefined;
  readonly empty: { readonly text: string; readonly phrase?: string };
}

export function sectionBlock<F extends { readonly key: string }>(
  known: PanelData,
  ctx: BodyContext,
  spec: Spec<F>,
): Block {
  const wide = ctx.columns >= WIDE_FROM;
  const all = table(
    spec.header(wide),
    spec.facts.map((fact) => ({
      ...spec.line(fact, wide),
      details: spec.details(fact),
      actions: spec.actions(fact),
    })),
    ctx.columns,
  );
  const rows: ListRow[] = all.rows.map((item, index) => {
    const fact = spec.facts[index];
    return {
      ...item,
      details: fact === undefined ? [] : spec.details(fact),
      actions: fact === undefined ? [] : spec.actions(fact),
      ...(fact === undefined || spec.rowExtra === undefined ? {} : spec.rowExtra(fact)),
    };
  });
  const base = {
    section: spec.section,
    title: spec.title,
    summary: known.stamp === '' ? '' : spec.summary,
    ...(known.stamp === '' || spec.alert === undefined ? {} : { alert: spec.alert }),
    // Only a read that runs says so; a mark "read again at the next visit" (`stale`) says nothing.
    ...(ctx.refreshing === true ? { refreshing: true as const } : {}),
  };
  if (known.failed === true && rows.length > 0) {
    return {
      ...base,
      state: 'error',
      reason: failureReason(known.why),
      header: all.header,
      rows,
    };
  }
  const state = stateOf(known, spec.empty);
  if (state !== undefined) return { ...base, ...state };
  return { ...base, state: 'rows', header: all.header, rows };
}

/** `GET 31 · POST 12`: the counts by method, the methods in the usual order. */
function methodCounts(endpoints: EndpointsFacts): string {
  return endpoints.byMethod.map((entry) => `${entry.method} ${String(entry.count)}`).join(' · ');
}

/**
 * The lines under Enter for the endpoints of a version: every endpoint as `METHOD  path`, grouped under its tag
 * when the endpoints carry any (an untagged one goes last, in a group of its own with no name), and what the
 * read did not list.
 */
function endpointLines(t: Translator, endpoints: EndpointsFacts): Detail[] {
  const width = Math.max(0, ...endpoints.items.map((item) => item.method.length));
  const line = (item: EndpointsFacts['items'][number]): Detail => ({
    label: '',
    value: `${item.method.padEnd(width)}  ${item.path}`,
  });
  const tagged = endpoints.items.some((item) => item.tag !== null);
  const lines: Detail[] = [];
  if (!tagged) {
    lines.push(...endpoints.items.map(line));
  } else {
    const tags = [...new Set(endpoints.items.map((item) => item.tag))].sort((a, b) =>
      a === null ? 1 : b === null ? -1 : a.localeCompare(b),
    );
    for (const tag of tags) {
      const group = endpoints.items.filter((item) => item.tag === tag);
      lines.push({
        label: '',
        value: tag === null ? `# (${String(group.length)})` : `# ${tag} (${String(group.length)})`,
      });
      lines.push(...group.map(line));
    }
  }
  const unlisted = endpoints.total - endpoints.items.length;
  if (unlisted > 0)
    lines.push({
      label: '',
      value: t('panel.detail.endpointsMore', { n: unlisted }),
    });
  return lines;
}

/** The block of Project › API docs. `memory` holds the endpoints of the current version, when they were read. */
export function docsBlock(
  known: PanelData,
  ctx: BodyContext,
  memory: ProjectMemory = EMPTY_MEMORY,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = docsFacts(known);
  /** The endpoints read for this version: only the row of the version they were read for shows them. */
  const endpointsOf = (version: DocsFact): EndpointsFacts | undefined =>
    memory.endpoints !== undefined &&
    memory.endpoints.docsId === version.key &&
    memory.endpoints.total > 0
      ? memory.endpoints
      : undefined;
  const baseDetails = (version: DocsFact): Detail[] => {
    const age = ageText(t, version.at, ctx.nowMs);
    const endpoints = endpointsOf(version);
    return [
      {
        label: t('panel.detail.flows'),
        value:
          version.pinned === null
            ? '—'
            : version.pinned === 0
              ? t('panel.detail.flowsNone')
              : t('panel.detail.flowsPinned', { n: version.pinned }),
      },
      ...(endpoints !== undefined
        ? [
            {
              label: t('panel.detail.endpoints'),
              value: methodCounts(endpoints),
            },
          ]
        : version.endpoints === null
          ? []
          : [
              {
                label: t('panel.detail.endpoints'),
                value: String(version.endpoints),
              },
            ]),
      ...(age === '' ? [] : [{ label: t('panel.detail.imported'), value: age }]),
      ...version.reasons.flatMap((reason): Detail[] =>
        reason === 'superseded'
          ? [
              {
                label: MARK,
                value: t('panel.docs.reason.superseded'),
                color: 'warning' as const,
              },
            ]
          : [],
      ),
    ];
  };
  const count = (value: number | null): string => (value === null ? '—' : String(value));
  const attention = facts.filter((version) => version.stale).length;
  return sectionBlock(known, ctx, {
    section: 'docs',
    title: t('panel.section.docs'),
    facts,
    header: (wide) => [
      { title: t('panel.col.version') },
      { title: t('panel.col.state') },
      { title: t('panel.col.flows'), right: true },
      ...(wide
        ? [
            { title: t('panel.col.endpoints'), right: true as const },
            { title: t('panel.col.imported') },
          ]
        : []),
    ],
    line: (version, wide) => {
      const age = ageText(t, version.at, ctx.nowMs);
      const state: Cell = version.current
        ? { text: `✓ ${t('panel.docs.current')}`, color: 'success' }
        : version.stale
          ? { text: `${MARK} ${t('panel.docs.superseded')}`, color: 'warning' }
          : { text: `○ ${t('panel.docs.superseded')}` };
      return {
        key: version.key,
        cells: [
          { text: version.version === '' ? '—' : version.version },
          state,
          { text: count(version.pinned) },
          ...(wide ? [{ text: count(version.endpoints) }, { text: age === '' ? '—' : age }] : []),
        ],
      };
    },
    details: (version) => {
      const endpoints = endpointsOf(version);
      return [
        ...baseDetails(version),
        ...(endpoints === undefined ? [] : endpointLines(t, endpoints)),
      ];
    },
    // Before Enter the list of endpoints is cut off: the counts by method show, the endpoints themselves are under Enter.
    rowExtra: (version) =>
      endpointsOf(version) === undefined ? {} : { short: baseDetails(version).length },
    actions: () => [
      {
        act: 'importDocs',
        hotkey: KEY.hint,
        text: t('panel.act.puts', { phrase: t('panel.phrase.importDocs') }),
      },
    ],
    summary: t.plural('panel.summary.versions', known.items.length + known.more),
    alert: attention > 0 ? t('panel.summary.docsAttention', { n: attention }) : undefined,
    empty: { text: t('panel.docs.empty'), phrase: t('panel.phrase.importDocs') },
  });
}

function checkCell(t: Translator, env: EnvFact, nowMs: number): Cell {
  const age = ageText(t, env.at, nowMs);
  switch (env.check) {
    case 'ok':
      return { text: age === '' ? '✓' : `✓ ${age}`, color: 'success' };
    case 'never':
      return { text: `${MARK} ${t('panel.envs.never')}`, color: 'warning' };
    case 'failed':
      return {
        text: `✕ ${env.code ?? 'unknown'}${age === '' ? '' : `, ${age}`}`,
        color: 'error',
      };
    case 'unknown':
      return { text: '—' };
  }
}

/** The authentication of an environment as one detail: its type and whether the credentials are set. */
function authDetail(t: Translator, env: EnvDetails): Detail {
  const type = env.auth.type;
  const label = t('panel.detail.auth');
  switch (env.auth.state) {
    case 'set':
      return {
        label,
        value: type === null ? t('panel.envs.authSet') : `${type} · ${t('panel.envs.authSet')}`,
      };
    case 'missing':
      return {
        label,
        value: `${MARK} ${type === null ? '' : `${type} · `}${t('panel.envs.authMissing')}`,
        color: 'warning',
      };
    case 'none':
      return { label, value: t('panel.envs.authNone') };
    case null:
      return { label, value: type ?? '—' };
  }
}

/**
 * The names of a list on one line: all of them when they fit in `budget` columns, else the first ones and
 * `+N` for the rest. `none` when there is nothing, `unread` (how many) when the count came without names.
 */
export function namesSummary(
  names: readonly string[],
  count: number,
  budget: number,
  none: string,
  unread: string,
): string {
  if (names.length === 0) return count > 0 ? unread : none;
  const shown: string[] = [];
  let width = 0;
  for (const [index, name] of names.entries()) {
    const add = size(name) + (shown.length === 0 ? 0 : size(', '));
    const last = index === names.length - 1 && count <= names.length;
    if (shown.length > 0 && width + add + (last ? 0 : MORE_ROOM) > budget) break;
    shown.push(name);
    width += add;
  }
  const more = count - shown.length;
  return `${shown.join(', ')}${more > 0 ? ` +${String(more)}` : ''}`;
}

/** Columns a value has in a detail line: the block, minus its frame, the indent and the longest label. */
export const valueBudget = (columns: number, indent: number): number =>
  Math.max(NAMES_MIN, columns - FRAME - indent - LABEL_ROOM);

/** What the read of the details adds to an environment: the lines before the check, and the lines after it. */
function envExtras(
  t: Translator,
  extra: EnvDetails | undefined,
  defaultLine: boolean,
  budget: number,
): { readonly head: Detail[]; readonly tail: Detail[] } {
  if (extra === undefined) return { head: [], tail: [] };
  const caps = extra.caps;
  const headerLine = namesSummary(
    extra.headers,
    extra.headerCount,
    budget,
    t('panel.http.none'),
    t.plural('panel.settings.headers', extra.headerCount),
  );
  const limits = [
    ...(caps === null || caps.maxVu === null ? [] : [t.plural('panel.envs.capUsers', caps.maxVu)]),
    ...(caps === null || caps.maxRps === null ? [] : [t('panel.envs.capRps', { n: caps.maxRps })]),
  ];
  return {
    head: [
      { label: t('panel.detail.address'), value: extra.address ?? '—' },
      authDetail(t, extra),
      { label: t('panel.detail.headers'), value: headerLine },
      // Where the table has no column for it, the default environment says so here.
      ...(defaultLine && extra.isDefault
        ? [{ label: t('panel.detail.default'), value: t('panel.envs.defaultYes') }]
        : []),
    ],
    // Under Enter: the rest of what the project holds for it, and every header name on its own line.
    tail: [
      ...(extra.frontend === null
        ? []
        : [{ label: t('panel.detail.front'), value: extra.frontend }]),
      {
        label: t('panel.detail.proxy'),
        value: extra.proxy ? t('panel.envs.proxyYes') : t('panel.envs.proxyNone'),
      },
      ...(limits.length === 0
        ? []
        : [{ label: t('panel.detail.limits'), value: limits.join(' · ') }]),
      ...(extra.variableCount === 0
        ? []
        : [
            {
              label: t('panel.detail.variables'),
              value: namesSummary(
                extra.variables,
                extra.variableCount,
                budget,
                t('panel.http.none'),
                t.plural('panel.settings.variables', extra.variableCount),
              ),
            },
          ]),
      ...(headerLine.includes(' +')
        ? extra.headers.map((name) => ({ label: t('panel.detail.header'), value: name }))
        : []),
    ],
  };
}

/**
 * The block of Project › Environments. `memory` holds what `project_get_envs` added (the masked address, the
 * state of the authentication, the header names, which one is the default); without it the block is what the
 * status alone gives.
 */
export function envsBlock(
  known: PanelData,
  ctx: BodyContext,
  memory: ProjectMemory = EMPTY_MEMORY,
): Block {
  const t = panelTexts(ctx.locale);
  const facts = envFacts(known);
  const attention = facts.filter((env) => env.check === 'never' || env.check === 'failed').length;
  const extraOf = (name: string): EnvDetails | undefined =>
    memory.envs?.find((env) => env.name === name);
  const withDefault = memory.envs !== undefined && ctx.columns >= WIDE_FROM;
  return sectionBlock(known, ctx, {
    section: 'envs',
    title: t('panel.section.envs'),
    facts,
    header: () => [
      { title: t('panel.col.name') },
      { title: t('panel.col.check') },
      { title: t('panel.col.protection') },
      ...(withDefault ? [{ title: t('panel.col.default') }] : []),
    ],
    line: (env) => ({
      key: env.key,
      cells: [
        { text: env.name },
        checkCell(t, env, ctx.nowMs),
        env.protected
          ? { text: `${MARK} ${t('panel.envs.protected')}`, color: 'error' }
          : { text: '' },
        ...(withDefault
          ? [
              extraOf(env.name)?.isDefault === true
                ? { text: '✓', color: 'success' as const }
                : { text: '' },
            ]
          : []),
      ],
    }),
    details: (env) => {
      const { head, tail } = envExtras(
        t,
        extraOf(env.name),
        !withDefault,
        valueBudget(ctx.columns, 3),
      );
      return [
        ...head,
        ...(env.protected
          ? [
              {
                label: t('panel.detail.protection'),
                value: t('panel.envs.protectedWhy'),
                color: 'error' as const,
              },
            ]
          : []),
        { label: t('panel.detail.check'), value: checkCell(t, env, ctx.nowMs).text },
        ...env.reasons.flatMap((reason): Detail[] =>
          reason === 'never_probed' || reason === 'probe_failed'
            ? [
                {
                  label: t('panel.detail.reason'),
                  value: t(`panel.envs.reason.${reason}`),
                  color: 'warning' as const,
                },
              ]
            : [],
        ),
        ...tail,
      ];
    },
    actions: (env) => {
      const said = phrase(t, 'checkEnv', { name: env.name });
      return said === undefined
        ? []
        : [{ act: 'checkEnv', hotkey: KEY.check, text: t('panel.act.puts', { phrase: said }) }];
    },
    summary: t.plural('panel.summary.envs', known.items.length + known.more),
    alert: attention > 0 ? t('panel.summary.envsAttention', { n: attention }) : undefined,
    empty: { text: t('panel.envs.empty') },
  });
}

// ---- the actions ----------------------------------------------------------------------------------

/**
 * The phrase an action puts in the prompt, or `undefined` when it has none to give: the environment
 * the check is for must be one the data holds (`itemKey` is its key). Fixed sentences, in the dictionary.
 */
export function actionPhrase(
  t: Translator,
  act: ActName,
  known: PanelData,
  itemKey: string | undefined,
): string | undefined {
  if (act === 'importDocs') return t('panel.phrase.importDocs');
  const env =
    itemKey === undefined ? undefined : envFacts(known).find((item) => item.key === itemKey);
  return env === undefined ? undefined : phrase(t, 'checkEnv', { name: env.name });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * The id of the docs version the project works on now (the one marked current), when the data holds it as an id
 * the endpoints can be read by; `undefined` otherwise.
 */
export function currentDocsId(known: PanelData): string | undefined {
  const current = docsFacts(known).find((version) => version.current);
  return current !== undefined && UUID.test(current.key) ? current.key : undefined;
}

/** The key of the first environment, for a check asked before the ring stood on any row. */
export function firstEnvKey(known: PanelData): string | undefined {
  return envFacts(known)[0]?.key;
}

/** The key of the first item of a section: the current one until the person picks another. */
export function firstKey(known: PanelData): string | undefined {
  const first: unknown = known.items[0];
  return isDict(first) ? str(first['key']) : undefined;
}
