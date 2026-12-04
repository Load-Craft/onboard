/**
 * Mode 2 of the band: what goes on now, in one row. A test that runs (the bar of its time, the
 * percent, the times, the users, the requests per second, the p95 with its line, the errors with
 * their colours), another long operation (its kind, the bar, the counter, the stage, the time), and
 * the result of one that ended a moment ago. What goes on behind the one shown is the `+n` at the
 * end. Pure: no `$`, no clock (the time comes in), no exception.
 *
 * Every figure comes from the snapshot the poll read, from the bars, or from the record of an end;
 * what the server did not say is not drawn (the users are drawn only when the server counts them,
 * never a planned number). The row gives way from the right by the order the design sets (`FORMS`
 * of each kind below) and never loses the percent, the p95 and the errors of a test, the verdict of
 * a result, or the mark of a protected environment, until the width leaves nothing else.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { clock, decimal } from '../../../mcp/src/render/primitives.js';
import { bandTexts, type Locale } from '../i18n.js';
import { safe } from '../safe.js';
import { sparkline } from '../series.js';
import type {
  BarRow,
  ModBars,
  ModProgress,
  ModState,
  RecentEnd,
  RunVerdict,
} from '../state/types.js';
import { ACCENT, type Tree } from '../view/band.js';
import { barCells, barLabel, BAR_CELLS, frameOf } from '../view/bars.js';
import { isTerminal, type OperationSnapshot } from '../view/status.js';
import { short } from '../view/tree.js';
import { GAP, rowOf, size, type Piece, type Style } from './head.js';
import type { Mode } from './mode.js';

type Active = Extract<Mode, { kind: 'test' | 'operation' | 'flash' }>;

export interface ActiveInput {
  readonly mode: Active;
  readonly state: ModState;
  readonly bars: ModBars;
  /** The snapshot of the test the poll follows. */
  readonly snapshot?: OperationSnapshot;
  readonly progress: ModProgress;
  readonly locale: Locale;
  readonly width: number;
  /** Epoch milliseconds now, on the clock the rows were stamped with. */
  readonly now: number;
}

const NAME_LIMIT = 32;
const ENVIRONMENT_SHORT = 10;
const PROJECT_SHORT = 12;
const PROTECTED_MARK = '⚠';
const SEPARATOR = ' · ';
/** From this many samples a line of the p95 says something. */
const MIN_SAMPLES = 3;
/** The percent of errors from which the figure is yellow, and from which it is red. */
const ERRORS_WARNING = 1;
const ERRORS_ERROR = 5;
/** Below this many cells the stage of an operation no longer says anything. */
const MIN_STAGE = 12;
const STAGE_LIMIT = 160;

const TITLE: Style = { color: ACCENT, weight: 'bold' };
const LABEL: Style = { color: 'inactive' };
const GUARDED: Style = { color: 'error', weight: 'bold' };
const GOOD: Style = { color: 'success' };
const BAD: Style = { color: 'error' };
const WARNING: Style = { color: 'warning' };
const QUIET: Style = { dimColor: true };
const BOLD: Style = { weight: 'bold' };
const PLAIN: Style = {};

const plain = (text: string, style: Style = PLAIN): Piece => ({ text, style });
const wide = (pieces: readonly Piece[]): number =>
  pieces.reduce((sum, piece) => sum + size(piece.text), 0);

/** Where the band is: the project and the environment (a protected one in red, with its sign). */
interface Scope {
  readonly project?: string;
  readonly environment?: { readonly name: string; readonly protected: boolean };
}

interface Look {
  readonly title: boolean;
  /** `mark`: only the sign of a protected environment is left of the row. */
  readonly scope: 'full' | 'mark';
  readonly project: number;
  readonly environment: number;
}

const SCOPE_WIDEST: Look = {
  title: true,
  scope: 'full',
  project: NAME_LIMIT,
  environment: NAME_LIMIT,
};

function scopePieces(scope: Scope, look: Look): Piece[] {
  const guarded = scope.environment?.protected === true;
  if (look.scope === 'mark') return guarded ? [plain(PROTECTED_MARK, GUARDED)] : [];
  const pieces: Piece[] = [];
  if (scope.project !== undefined) pieces.push(plain(short(scope.project, look.project), LABEL));
  if (scope.environment !== undefined) {
    const name = short(scope.environment.name, look.environment);
    if (pieces.length > 0) pieces.push(plain(SEPARATOR, LABEL));
    pieces.push(guarded ? plain(`${PROTECTED_MARK} ${name}`, GUARDED) : plain(name, LABEL));
  }
  return pieces;
}

/** The title, the scope and the body, apart from each other by `GAP`; the `+n` last. */
function assemble(
  look: Look,
  scope: Scope,
  body: readonly Piece[],
  more: number,
): readonly Piece[] {
  const groups: Piece[][] = [];
  if (look.title) groups.push([plain('LoadCraft', TITLE)]);
  const where = scopePieces(scope, look);
  if (where.length > 0) groups.push(where);
  if (body.length > 0) groups.push([...body]);
  const pieces = groups.flatMap((group, index) => (index === 0 ? group : [plain(GAP), ...group]));
  return more > 0 ? [...pieces, plain(` +${String(more)}`, QUIET)] : pieces;
}

/** The first of the `drawn` rows that fits `width`; else the last, which the Text cuts at its edge. */
function choose(drawn: readonly (readonly Piece[])[], width: number): readonly Piece[] {
  return drawn.find((pieces) => wide(pieces) <= width) ?? drawn[drawn.length - 1] ?? [];
}

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

/** Joins the facts with ` · `, the figures that carry a style keeping it. */
function joined(facts: readonly (readonly Piece[])[]): Piece[] {
  return facts
    .filter((fact) => fact.length > 0)
    .flatMap((fact, index) => (index === 0 ? [...fact] : [plain(SEPARATOR, QUIET), ...fact]));
}

/** `1 380`, the figures of the server as whole numbers. */
const whole = (value: number, locale: Locale): string => decimal(value, 0, locale);

// ---- a test that runs ---------------------------------------------------------------------------

interface TestForm extends Look {
  readonly remaining: boolean;
  readonly planned: boolean;
  /** Cells of the bar; 0 leaves it out. */
  readonly bar: number;
  /** Cells of the line of the p95; 0 leaves it out. */
  readonly spark: number;
  readonly users: boolean;
  readonly rps: boolean;
  readonly errors: 'long' | 'short';
}

/**
 * From the widest form to the narrowest, each one a cut of the one before: the title; the time
 * left; the line of the p95 to 6 cells and the bar to 10; the users and the requests per second;
 * the bar; the line to 3 cells and the word of the errors; the names; the planned time; the
 * project and the environment but for the mark of a protected one; the line.
 */
const TEST_FORMS: readonly TestForm[] = (() => {
  const first: TestForm = {
    ...SCOPE_WIDEST,
    remaining: true,
    planned: true,
    bar: BAR_CELLS,
    spark: 10,
    users: true,
    rps: true,
    errors: 'long',
  };
  const second = { ...first, title: false };
  const third = { ...second, remaining: false };
  const fourth = { ...third, bar: 10, spark: 6 };
  const fifth = { ...fourth, users: false, rps: false };
  const sixth = { ...fifth, bar: 0 };
  const seventh = { ...sixth, spark: 3, errors: 'short' } as const;
  const eighth = { ...seventh, environment: ENVIRONMENT_SHORT, project: PROJECT_SHORT };
  const ninth = { ...eighth, planned: false };
  const tenth = { ...ninth, scope: 'mark' } as const;
  const last = { ...tenth, spark: 0 };
  return [first, second, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth, last];
})();

function errorsStyle(pct: number): Style {
  if (pct >= ERRORS_ERROR) return BAD;
  return pct >= ERRORS_WARNING ? WARNING : PLAIN;
}

function barPieces(percent: number | undefined, cells: number, now: number): Piece[] {
  const { filled, empty } = barCells(percent, cells, frameOf(now));
  return [
    ...(filled === '' ? [] : [plain(filled, GOOD)]),
    plain(empty, percent === undefined ? GOOD : LABEL),
  ];
}

/** The percent of the load that has run; `undefined` while the server does not say. */
function percentOf(snapshot: OperationSnapshot): number | undefined {
  const { load_elapsed_s: elapsed, planned_s: planned } = snapshot;
  if (elapsed === undefined || planned === undefined || planned <= 0) return undefined;
  return Math.min(100, Math.max(0, Math.round((elapsed / planned) * 100)));
}

function testBody(
  snapshot: OperationSnapshot,
  progress: ModProgress,
  form: TestForm,
  t: Translator,
  locale: Locale,
  now: number,
): Piece[] {
  const percent = percentOf(snapshot);
  const head: Piece[] = [plain('● ', GOOD), plain(t('band.active.test'), BOLD)];
  if (percent !== undefined) {
    if (form.bar > 0) head.push(plain('  '), ...barPieces(percent, form.bar, now), plain('  '));
    else head.push(plain(' '));
    head.push(plain(`${String(percent)}%`, BOLD));
  }
  const elapsed = snapshot.load_elapsed_s ?? snapshot.elapsed_s;
  const time =
    snapshot.planned_s !== undefined && form.planned
      ? t('band.active.of', { elapsed: clock(elapsed), planned: clock(snapshot.planned_s) })
      : clock(elapsed);
  const left =
    form.remaining && snapshot.planned_s !== undefined && snapshot.load_elapsed_s !== undefined
      ? [
          plain(
            t('band.active.left', { left: clock(snapshot.planned_s - snapshot.load_elapsed_s) }),
          ),
        ]
      : [];
  const { live } = snapshot;
  const users =
    form.users && live?.users !== undefined
      ? [plain(t('band.active.users', { count: whole(live.users, locale) }))]
      : [];
  const rps =
    form.rps && live?.rps != null
      ? [plain(t('band.active.rps', { count: whole(live.rps, locale) }))]
      : [];
  const samples = progress.p95 ?? [];
  const line =
    form.spark > 0 && samples.length >= MIN_SAMPLES ? sparkline(samples, form.spark) : '';
  const p95 =
    live?.p95_ms == null
      ? []
      : [
          plain(t('band.active.p95', { ms: whole(live.p95_ms, locale) })),
          ...(line === '' ? [] : [plain(` ${line}`, QUIET)]),
        ];
  const errors =
    live?.error_pct == null
      ? []
      : [
          plain(
            t(form.errors === 'long' ? 'band.active.errors' : 'band.active.errorsShort', {
              pct: decimal(live.error_pct, 1, locale),
            }),
            errorsStyle(live.error_pct),
          ),
        ];
  const facts = joined([[plain(time)], left, users, rps, p95, errors]);
  return [...head, plain('  '), ...facts];
}

/** A test whose load has not begun (or whose snapshot is not read yet): no percent, only the wait. */
function waitingBody(seconds: number | undefined, building: boolean, t: Translator): Piece[] {
  const time = seconds === undefined ? undefined : clock(seconds);
  if (building && time !== undefined)
    return [plain(`◌ ${t('band.active.building', { time })}`, QUIET)];
  if (time === undefined) return [plain(`◌ ${t('band.active.test')}`, QUIET)];
  return [plain(`◌ ${t('band.active.starting', { time })}`, QUIET)];
}

const isTestRow = (row: BarRow): boolean => row.kind === 'test_run' || row.tool === 'run_start';

function testTree(input: ActiveInput, t: Translator): readonly Piece[] {
  const { snapshot, state, bars, now, width, progress, locale } = input;
  const live =
    snapshot !== undefined && snapshot.kind === 'test_run' && !isTerminal(snapshot)
      ? snapshot
      : undefined;
  const scope: Scope = {
    ...(state.project === undefined ? {} : { project: state.project.name }),
    ...((live?.environment ?? state.environment) === undefined
      ? {}
      : { environment: live?.environment ?? state.environment }),
  };
  const more = input.mode.more;
  const started = bars.rows.find(isTestRow)?.startedAt ?? state.operation?.startedAt;
  const loading =
    live !== undefined &&
    live.phase !== 'building' &&
    live.phase !== 'pending' &&
    (live.load_elapsed_s !== undefined || live.planned_s !== undefined);
  const drawn = TEST_FORMS.map((form) => {
    if (live !== undefined && loading) {
      return assemble(form, scope, testBody(live, progress, form, t, locale, now), more);
    }
    const seconds =
      live !== undefined
        ? live.elapsed_s
        : started === undefined
          ? undefined
          : Math.max(0, Math.round((now - started) / 1000));
    const building = live !== undefined;
    return assemble(form, scope, waitingBody(seconds, building, t), more);
  });
  return choose(drawn, width);
}

// ---- another long operation -----------------------------------------------------------------------

interface OperationForm extends Look {
  readonly bar: number;
  readonly stage: 'full' | 'cut' | 'none';
}

/**
 * The title; the bar; the stage cut to what is left; the names; the project and the environment
 * but for the mark of a protected one; the stage. The time and the counter stay.
 */
const OPERATION_FORMS: readonly OperationForm[] = (() => {
  const first: OperationForm = { ...SCOPE_WIDEST, bar: BAR_CELLS, stage: 'full' };
  const second = { ...first, title: false };
  const third = { ...second, bar: 0 };
  const fourth = { ...third, stage: 'cut' } as const;
  const fifth = { ...fourth, environment: ENVIRONMENT_SHORT, project: PROJECT_SHORT };
  const sixth = { ...fifth, scope: 'mark' } as const;
  const last = { ...sixth, stage: 'none' } as const;
  return [first, second, third, fourth, fifth, sixth, last];
})();

/** The operation the band shows: the newest of the open rows, else the one the state names. */
function shownOperation(input: ActiveInput): BarRow | undefined {
  const open = input.bars.rows.filter((row) => row.open && !isTestRow(row));
  const newest = open.reduce<BarRow | undefined>(
    (best, row) => (best === undefined || row.startedAt >= best.startedAt ? row : best),
    undefined,
  );
  if (newest !== undefined) return newest;
  const known = input.state.operation;
  if (known === undefined || known.kind === 'test_run') return undefined;
  return {
    call: '',
    handle: known.handle,
    kind: known.kind,
    tool: known.tool,
    stage: '',
    startedAt: known.startedAt,
    updatedAt: known.startedAt,
    open: true,
  };
}

function operationTree(input: ActiveInput): readonly Piece[] {
  const { state, now, width, locale } = input;
  const row = shownOperation(input);
  if (row === undefined) return [];
  const scope: Scope = {
    ...(state.project === undefined ? {} : { project: state.project.name }),
    ...(state.environment === undefined ? {} : { environment: state.environment }),
  };
  const more = input.mode.more;
  const label = capital(short(barLabel(row, locale), NAME_LIMIT));
  const counter =
    row.n !== undefined && row.m !== undefined ? `${String(row.n)}/${String(row.m)}` : '';
  const figures = [row.percent === undefined ? '' : `${String(row.percent)}%`, counter]
    .filter((part) => part !== '')
    .join(' ');
  const time = clock(Math.max(0, Math.round((now - row.startedAt) / 1000)));
  const stage = row.stage === '' ? '' : safe(row.stage, STAGE_LIMIT);
  const body = (form: OperationForm, stageText: string): Piece[] => [
    plain('◐ ', GOOD),
    plain(label, BOLD),
    ...(form.bar > 0
      ? [plain('  '), ...barPieces(row.percent, form.bar, now), plain('  ')]
      : [plain(' ')]),
    ...joined([
      figures === '' ? [] : [plain(figures)],
      stageText === '' ? [] : [plain(stageText, QUIET)],
      [plain(time)],
    ]),
  ];
  // The first form whose row fits; the stage keeps its whole text where a form says `full`, and is
  // cut to what is left (`MIN_STAGE` at least) where it says `cut`.
  let narrowest: readonly Piece[] = [];
  for (const form of OPERATION_FORMS) {
    const bare = assemble(form, scope, body(form, ''), more);
    const room = width - wide(bare) - SEPARATOR.length;
    const withStage =
      stage === '' || form.stage === 'none'
        ? undefined
        : form.stage === 'full'
          ? room >= size(stage)
            ? stage
            : undefined
          : room >= MIN_STAGE
            ? safe(stage, room)
            : undefined;
    narrowest = withStage === undefined ? bare : assemble(form, scope, body(form, withStage), more);
    const fits =
      withStage !== undefined || ((stage === '' || form.stage === 'none') && wide(bare) <= width);
    if (fits) return narrowest;
  }
  return narrowest;
}

// ---- the result of what ended ---------------------------------------------------------------------

/** The mark, the style and whether the word is the SLA, of each verdict. */
const VERDICT: Readonly<Record<RunVerdict, { mark: string; style: Style }>> = {
  sla_passed: { mark: '✓', style: GOOD },
  sla_failed: { mark: '✗', style: BAD },
  sla_not_judged: { mark: '○', style: QUIET },
  invariants_violated: { mark: '✗', style: BAD },
  completed_with_errors: { mark: '✗', style: BAD },
  run_failed: { mark: '✗', style: BAD },
  cancelled: { mark: '○', style: QUIET },
  in_progress: { mark: '◌', style: QUIET },
};

interface FlashForm extends Look {
  readonly run: boolean;
  readonly duration: boolean;
  readonly errors: boolean;
}

/** The title; the time the load ran; the handle of the run; the errors; the names; the project. */
const FLASH_FORMS: readonly FlashForm[] = (() => {
  const first: FlashForm = { ...SCOPE_WIDEST, run: true, duration: true, errors: true };
  const second = { ...first, title: false };
  const third = { ...second, duration: false };
  const fourth = { ...third, run: false };
  const fifth = { ...fourth, errors: false };
  const sixth = { ...fifth, environment: ENVIRONMENT_SHORT, project: PROJECT_SHORT };
  const last = { ...sixth, scope: 'mark' } as const;
  return [first, second, third, fourth, fifth, sixth, last];
})();

function verdictWord(verdict: RunVerdict, t: Translator): string | undefined {
  if (verdict === 'sla_passed') return t('band.active.sla.passed');
  if (verdict === 'sla_failed') return t('band.active.sla.failed');
  return verdict === 'in_progress' ? undefined : t(`band.idle.verdict.${verdict}`);
}

function testResult(recent: RecentEnd, form: FlashForm, t: Translator, locale: Locale): Piece[] {
  const verdict = recent.end === 'done' || recent.end === undefined ? recent.verdict : undefined;
  const look =
    recent.end === 'failed'
      ? { mark: '✗', style: BAD }
      : recent.end === 'cancelled'
        ? { mark: '○', style: QUIET }
        : verdict === undefined
          ? { mark: '✓', style: GOOD }
          : VERDICT[verdict];
  const named = form.run && recent.run !== undefined;
  const key =
    recent.end === 'failed' ? 'testFailed' : recent.end === 'cancelled' ? 'testStopped' : 'test';
  const words = t(`band.active.flash.${key}${named ? '' : 'Short'}`, { run: recent.run ?? '' });
  const word = verdict === undefined ? undefined : verdictWord(verdict, t);
  return joined([
    [plain(`${look.mark} ${words}`, look.style)],
    word === undefined ? [] : [plain(word, look.style)],
    recent.p95Ms === undefined
      ? []
      : [plain(t('band.active.p95', { ms: whole(recent.p95Ms, locale) }))],
    !form.errors || recent.errorPct === undefined
      ? []
      : [
          plain(
            t('band.active.errors', { pct: decimal(recent.errorPct, 1, locale) }),
            errorsStyle(recent.errorPct),
          ),
        ],
    !form.duration || recent.durationS === undefined ? [] : [plain(clock(recent.durationS), QUIET)],
  ]);
}

function operationResult(recent: RecentEnd, t: Translator, locale: Locale): Piece[] {
  const row: BarRow = {
    call: '',
    tool: recent.tool ?? '',
    ...(recent.kind === undefined ? {} : { kind: recent.kind }),
    stage: '',
    startedAt: 0,
    updatedAt: 0,
    open: false,
  };
  const end = recent.end ?? 'done';
  const label = capital(short(barLabel(row, locale), NAME_LIMIT));
  const look =
    end === 'failed'
      ? { mark: '✗', style: BAD }
      : end === 'cancelled'
        ? { mark: '○', style: QUIET }
        : { mark: '✓', style: GOOD };
  return [plain(`${look.mark} ${t(`band.active.flash.${end}`, { label })}`, look.style)];
}

function flashTree(input: ActiveInput, t: Translator): readonly Piece[] {
  const { mode, state, width, locale } = input;
  if (mode.kind !== 'flash') return [];
  const { recent } = mode;
  const environment = recent.environment ?? state.environment;
  const scope: Scope = {
    ...(state.project === undefined ? {} : { project: state.project.name }),
    ...(environment === undefined ? {} : { environment }),
  };
  return choose(
    FLASH_FORMS.map((form) =>
      assemble(
        form,
        scope,
        recent.test ? testResult(recent, form, t, locale) : operationResult(recent, t, locale),
        0,
      ),
    ),
    width,
  );
}

/**
 * The row of mode 2 for `width` cells: the test that runs, the operation that does, or the result
 * of one that ended. The widest form that fits; when none does, the narrowest, which the Text cuts
 * at its right edge.
 */
export function activeTree(input: ActiveInput): Tree {
  const t = bandTexts(input.locale);
  const { kind } = input.mode;
  const pieces =
    kind === 'test'
      ? testTree(input, t)
      : kind === 'operation'
        ? operationTree(input)
        : flashTree(input, t);
  return rowOf(pieces);
}
