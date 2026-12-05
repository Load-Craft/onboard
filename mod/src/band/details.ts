/**
 * The second row of the band, the one the toggle `▾`/`▴` at the end of the first opens: what the
 * mode has to say beyond one row. The steps and the warnings of a project being set up, the run and
 * what goes on behind a test or an operation, the figures of a result, what waits for the user, what
 * needs a look in a project at work, since when the server has not answered. Pure: no `$`, no clock
 * (the time comes in), no exception; nothing here sends text, calls a tool or opens anything.
 *
 * Every fact comes from what the mod already keeps (the state, the bars, the snapshot, the
 * connection); what the server did not say is not drawn. A name or a stage a server wrote goes
 * through the sieve (`safe`). The row is one Text that the width cuts and never wraps; a mode that
 * has nothing to say gives `undefined`, and the toggle is not drawn for it.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { clock, decimal } from '../../../mcp/src/render/primitives.js';
import { bandTexts, type Locale } from '../i18n.js';
import { safe } from '../safe.js';
import {
  ATTENTION_REASONS,
  type AttentionFact,
  type BarRow,
  type ModProgress,
  type ModState,
  type WarningCode,
} from '../state/types.js';
import { ACCENT, type Tree } from '../view/band.js';
import { barLabel } from '../view/bars.js';
import { short } from '../view/tree.js';
import { alertAdviceKey } from './alert.js';
import { rowOf, type Piece, type Style } from './head.js';
import { askingOperations, type Mode, type ModeInput } from './mode.js';

/** What the atom `loadcraft.details` holds: whether the second row is open, and in which mode. */
export interface Details {
  readonly open: boolean;
  /** `modeKey` of the mode the row was opened in; the row is closed in any other. */
  readonly key?: string;
}

export const INITIAL_DETAILS: Details = { open: false };

/** The second row needs a row of its own to be drawn in; `maxRows` below two leaves no room. */
export function canExpand(maxRows: number | undefined): boolean {
  return typeof maxRows === 'number' && maxRows >= 2;
}

export const toggleLabel = (expanded: boolean): '▾' | '▴' => (expanded ? '▴' : '▾');

/** The mode by its kind: the second row collapses when this changes. */
export const modeKey = (mode: Mode): string => mode.kind;

/** True while the row is open in the mode `key`. */
export const isExpanded = (details: Details, key: string): boolean =>
  details.open && details.key === key;

/** The atom after a press of the toggle drawn in mode `key`, with `expanded` as it was drawn. */
export const toggleDetails = (expanded: boolean, key: string): Details => ({
  open: !expanded,
  key,
});

export interface DetailsInput {
  readonly mode: Mode;
  /** What the mode was worked out from. */
  readonly input: ModeInput;
  readonly progress: ModProgress;
  readonly locale: Locale;
  /** Epoch milliseconds now, on the clock the rows were stamped with. */
  readonly now: number;
}

const NAME_LIMIT = 32;
const STAGE_LIMIT = 160;
const LABEL_LIMIT = 40;
/** Items a list of the row names at most. */
const MAX_LISTED = 5;
const MAX_ALSO = 3;
const MAX_REASONS = 2;
const MINUTE_S = 60;

const PLAIN: Style = {};
const QUIET: Style = { dimColor: true };
const LABEL: Style = { color: 'inactive' };
const GOOD: Style = { color: 'success' };
const BAD: Style = { color: 'error' };
const WARNING: Style = { color: 'warning' };
const DONE: Style = { color: ACCENT };
const CURRENT: Style = { weight: 'bold', inverse: true };

const INDENT: Piece = { text: '  ', style: PLAIN };
const SEPARATOR: Piece = { text: ' · ', style: QUIET };

type Segment = readonly Piece[];

const piece = (text: string, style: Style = PLAIN): Piece => ({ text, style });

/** The row of the segments joined with ` · `, or `undefined` when none has anything in it. */
function line(segments: readonly Segment[]): Tree | undefined {
  const filled = segments.filter((segment) => segment.length > 0);
  if (filled.length === 0) return undefined;
  const pieces: Piece[] = [INDENT];
  filled.forEach((segment, index) => {
    if (index > 0) pieces.push(SEPARATOR);
    pieces.push(...segment);
  });
  return rowOf(pieces);
}

const isTestRow = (row: BarRow): boolean => row.kind === 'test_run' || row.tool === 'run_start';

// ---- setting up ------------------------------------------------------------------------------------

interface Warned {
  readonly code: WarningCode;
  readonly count: number;
}

/** The warnings that hold: the server's list when the status carries one, else counted from the facts. */
function warned(state: ModState): Warned[] {
  if (state.warnings !== undefined) {
    return state.warnings.map(({ code, count }) => ({ code, count }));
  }
  const { setup } = state;
  if (setup === undefined) return [];
  const found: Warned[] = [];
  if (setup.oldDocs > 0) found.push({ code: 'old_docs', count: setup.oldDocs });
  if (state.environment !== undefined && setup.envChecked === false) {
    found.push({ code: 'env_unchecked', count: 1 });
  }
  if (setup.needsInput > 0) found.push({ code: 'needs_input', count: setup.needsInput });
  if (setup.uncertain > 0) found.push({ code: 'uncertain_fields', count: setup.uncertain });
  return found;
}

const COUNTED: ReadonlySet<WarningCode> = new Set(['old_docs', 'needs_input', 'uncertain_fields']);

function warningWords(item: Warned, t: Translator): string {
  const key = `band.details.warning.${item.code}`;
  return COUNTED.has(item.code) ? t.plural(key, item.count) : t(key);
}

const STEP_ORDER = ['project', 'source', 'environment', 'profile', 'flows', 'scenario', 'data'];

/** The steps of the setup that are listed, which of them are done, and the one the project is at. */
export interface SetupSteps {
  readonly listed: readonly string[];
  readonly done: Readonly<Record<string, boolean>>;
  readonly current: string | undefined;
}

/** The steps of the setup from the status; `undefined` while the status has not told them. */
export function setupSteps(state: ModState): SetupSteps | undefined {
  if (state.isStale || state.setup === undefined || state.hint === undefined) return undefined;
  const unbound = state.hint === 'unbound';
  const { setup } = state;
  const profileGate = ['analysis', 'profile', 'validators', 'test_types'];
  const done: Readonly<Record<string, boolean>> = {
    project: !unbound,
    source: !unbound && !setup.missing.includes('evidence'),
    environment: !unbound && !setup.missing.includes('environments'),
    profile: !unbound && !profileGate.some((step) => setup.missing.some((item) => item === step)),
    flows: !unbound && setup.flows > 0,
    scenario: !unbound && setup.scenarios > 0,
    data: !unbound && setup.scenarios > 0 && state.hint !== 'needs_data',
  };
  const listed = STEP_ORDER.filter((id) => unbound || id !== 'project');
  return { listed, done, current: listed.find((id) => done[id] !== true) };
}

function setupRow(input: DetailsInput, t: Translator): Tree | undefined {
  const { state } = input.input;
  const known = setupSteps(state);
  if (known === undefined) return undefined;
  const { listed, done, current } = known;
  const steps: Piece[] = [];
  listed.forEach((id, index) => {
    if (index > 0) steps.push(piece('  '));
    const name = t(`band.setup.step.${id}`);
    steps.push(
      id === current
        ? piece(`● ${name}`, CURRENT)
        : done[id] === true
          ? piece(`✓ ${name}`, DONE)
          : piece(`○ ${name}`, QUIET),
    );
  });
  const warnings = warned(state).map((item): Segment => [
    piece(`⚠ ${warningWords(item, t)}`, WARNING),
  ]);
  return line([steps, ...warnings]);
}

// ---- what goes on ----------------------------------------------------------------------------------

/**
 * The open operations that are not a test, the newest first, and the one the state names when no
 * bar follows it. The first is the one the row of the mode shows.
 */
export function operations(input: ModeInput): readonly BarRow[] {
  const open = input.bars.rows
    .filter((row) => row.open && !isTestRow(row))
    .sort((a, b) => b.startedAt - a.startedAt);
  const known = input.state.operation;
  if (known === undefined || known.kind === 'test_run') return open;
  if (open.some((row) => row.handle === known.handle)) return open;
  return [
    ...open,
    {
      call: '',
      handle: known.handle,
      kind: known.kind,
      tool: known.tool,
      stage: '',
      startedAt: known.startedAt,
      updatedAt: known.startedAt,
      open: true,
    },
  ];
}

/** `also: Scenario 2/3 · Flows · +1`: the operations behind the one the mode shows, and how many more. */
function also(rows: readonly BarRow[], more: number, locale: Locale, t: Translator): Segment {
  if (more <= 0) return [];
  const named = rows.slice(0, MAX_ALSO);
  const items = named.map((row) => {
    const counter =
      row.n !== undefined && row.m !== undefined ? ` ${String(row.n)}/${String(row.m)}` : '';
    return `${short(barLabel(row, locale), NAME_LIMIT)}${counter}`;
  });
  const rest = Math.max(0, more - named.length);
  return [
    piece(`${t('band.details.also')} `, LABEL),
    piece([...items, ...(rest > 0 ? [`+${String(rest)}`] : [])].join(' · ')),
  ];
}

function testRow(input: DetailsInput, t: Translator): Tree | undefined {
  const { snapshot } = input.input;
  const { mode, locale } = input;
  const facts: Piece[][] = [];
  if (snapshot !== undefined) {
    if (snapshot.run !== undefined) facts.push([piece(short(snapshot.run, NAME_LIMIT), PLAIN)]);
    if (snapshot.target !== undefined) {
      facts.push([piece(short(snapshot.target.name, NAME_LIMIT), PLAIN)]);
    }
    const phase = snapshot.phase;
    if (phase === 'pending' || phase === 'building' || phase === 'running') {
      facts.push([piece(t(`band.details.phase.${phase}`), LABEL)]);
    }
  }
  return line([...facts, also(operations(input.input), mode.more, locale, t)]);
}

function operationRow(input: DetailsInput, t: Translator): Tree | undefined {
  const rows = operations(input.input);
  const [shown, ...behind] = rows;
  const stage = shown === undefined || shown.stage === '' ? '' : safe(shown.stage, STAGE_LIMIT);
  return line([stage === '' ? [] : [piece(stage)], also(behind, input.mode.more, input.locale, t)]);
}

function flashRow(input: DetailsInput, t: Translator): Tree | undefined {
  const { mode, locale } = input;
  if (mode.kind !== 'flash' || !mode.recent.test) return undefined;
  const { recent } = mode;
  const facts: Piece[][] = [];
  if (recent.run !== undefined) facts.push([piece(short(recent.run, NAME_LIMIT))]);
  if (recent.durationS !== undefined) facts.push([piece(clock(recent.durationS))]);
  if (recent.p95Ms !== undefined) {
    facts.push([piece(t('band.active.p95', { ms: decimal(recent.p95Ms, 0, locale) }))]);
  }
  if (recent.errorPct !== undefined) {
    facts.push([piece(t('band.active.errors', { pct: decimal(recent.errorPct, 1, locale) }))]);
  }
  if (recent.environment !== undefined) {
    const name = short(recent.environment.name, NAME_LIMIT);
    facts.push([
      recent.environment.protected
        ? piece(`⚠ ${name}`, { color: 'error', weight: 'bold' })
        : piece(name, LABEL),
    ]);
  }
  return line(facts);
}

// ---- the decision ----------------------------------------------------------------------------------

function decisionRow(input: DetailsInput, t: Translator): Tree | undefined {
  const asking = askingOperations(input.input);
  const labels = asking
    .flatMap(({ label }) => (label === undefined ? [] : [safe(label, LABEL_LIMIT)]))
    .slice(0, MAX_LISTED);
  if (labels.length === 0) {
    if (asking.length > 0) {
      return line([[piece(t.plural('band.details.waitingCount', asking.length), WARNING)]]);
    }
    return input.input.askOpen === true
      ? line([[piece(t('band.details.askOpen'), WARNING)]])
      : undefined;
  }
  const total = input.mode.more + 1;
  const rest = Math.max(0, total - labels.length);
  return line([
    [
      piece(`${t('band.details.waiting')} `, WARNING),
      piece([...labels, ...(rest > 0 ? [`+${String(rest)}`] : [])].join(' · ')),
    ],
  ]);
}

// ---- spare time ------------------------------------------------------------------------------------

function attentionSegment(items: readonly AttentionFact[], t: Translator): Segment {
  const pieces: Piece[] = [piece(`${t('band.details.attention')} `, LABEL)];
  items.slice(0, MAX_LISTED).forEach((item, index) => {
    if (index > 0) pieces.push(SEPARATOR);
    const reasons = item.reasons
      .filter((reason) => ATTENTION_REASONS.includes(reason))
      .slice(0, MAX_REASONS)
      .map((reason) => t(`band.details.reason.${reason}`))
      .join(', ');
    pieces.push(piece(safe(item.name, NAME_LIMIT), item.status === 'failing' ? BAD : PLAIN));
    if (reasons !== '') pieces.push(piece(` (${reasons})`, QUIET));
  });
  return pieces;
}

function idleRow(input: DetailsInput, t: Translator): Tree | undefined {
  const { state } = input.input;
  if (state.attention !== undefined && state.attention.length > 0) {
    return line([attentionSegment(state.attention, t)]);
  }
  const facts: Segment[] = [];
  const total = state.work?.runsTotal ?? 0;
  if (total > 0) facts.push([piece(t.plural('band.details.runs', total))]);
  const tested = state.runs?.testedOn;
  if (tested !== undefined) {
    facts.push([piece(t('band.details.testedOn', { env: short(tested, NAME_LIMIT) }), LABEL)]);
  }
  const checks: Piece[] = [];
  (state.runs?.environments ?? []).forEach((environment) => {
    const check = environment.check;
    if (check === undefined) return;
    if (checks.length > 0) checks.push(piece('  '));
    const name = short(environment.name, NAME_LIMIT);
    checks.push(
      check.state === 'ok'
        ? piece(`${name} ✓`, GOOD)
        : check.state === 'failed'
          ? piece(`${name} ✗`, BAD)
          : piece(`${name} ·`, QUIET),
    );
  });
  facts.push(checks);
  return line(facts);
}

// ---- the alarm -------------------------------------------------------------------------------------

function sinceWords(since: number, now: number, t: Translator): string {
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  if (seconds < MINUTE_S) return t('band.details.sinceNow');
  const minutes = Math.floor(seconds / MINUTE_S);
  const age =
    minutes < MINUTE_S
      ? t('band.idle.ageShort.minutes', { count: minutes })
      : minutes < 48 * MINUTE_S
        ? t('band.idle.ageShort.hours', { count: Math.floor(minutes / MINUTE_S) })
        : t('band.idle.ageShort.days', { count: Math.floor(minutes / (24 * MINUTE_S)) });
  return t('band.details.since', { age });
}

function alertRow(input: DetailsInput, t: Translator): Tree | undefined {
  const { mode } = input;
  if (mode.kind !== 'alert') return undefined;
  const advice = alertAdviceKey(mode.code);
  return line([
    mode.since === undefined ? [] : [piece(sinceWords(mode.since, input.now, t), BAD)],
    mode.failures > 0 ? [piece(t.plural('band.details.failures', mode.failures))] : [],
    advice === undefined ? [] : [piece(t(advice), LABEL)],
  ]);
}

/**
 * The second row for the mode, or `undefined` when the mode has nothing more to say than its first
 * row (the toggle is then not drawn). The Text cuts it at the right edge; it never wraps.
 */
export function detailsTree(input: DetailsInput): Tree | undefined {
  const t = bandTexts(input.locale);
  switch (input.mode.kind) {
    case 'hidden':
      return undefined;
    case 'alert':
      return alertRow(input, t);
    case 'decision':
      return decisionRow(input, t);
    case 'test':
      return testRow(input, t);
    case 'operation':
      return operationRow(input, t);
    case 'flash':
      return flashRow(input, t);
    case 'setup':
      return setupRow(input, t);
    case 'idle':
      return idleRow(input, t);
  }
}
