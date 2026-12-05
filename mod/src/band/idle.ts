/**
 * Mode 3 of the band: the project is ready and nothing goes on, so the row tells where the last
 * test ended (the verdict, the p95, the trend against the baseline, the age) and, when the data
 * say there is one, the nudge: the one phrase the user can type (`nudge.ts`). Pure: no `$`, no
 * clock (the time comes in), no exception.
 *
 * Every fact comes from the last status the mod read (`ModState.runs`, `ModState.setup`); what the
 * status did not carry is not drawn. The row gives way from the right by the order the design sets
 * (`FORMS` below) and never loses the verdict, the phrase of the nudge, or the mark of a protected
 * environment, until the width leaves nothing else.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { bandTexts, type Locale } from '../i18n.js';
import type { LastRunFacts, ModState, RunVerdict } from '../state/types.js';
import { ACCENT, type Tree } from '../view/band.js';
import { short } from '../view/tree.js';
import { pickNudge, type Nudge } from './nudge.js';

const NAME_LIMIT = 32;
const ENVIRONMENT_SHORT = 10;
const PROJECT_SHORT = 12;
const PROTECTED_MARK = '⚠';
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** A comparison this close to the baseline (in percent, rounded) is the same as it. */
const SAME_PCT = 1;

/** How much of the row is written: one entry of the list of forms the row gives way through. */
interface Form {
  readonly title: boolean;
  /** The word `Last:` and the name of the target the run drove. */
  readonly label: boolean;
  readonly nudge: 'long' | 'short';
  readonly trend: 'long' | 'vs' | 'bare' | 'none';
  readonly age: 'long' | 'short' | 'none';
  /** The word `SLA` after the mark of a verdict about the SLA. */
  readonly slaWord: boolean;
  readonly p95: boolean;
  readonly environment: number;
  readonly project: number;
  /** `mark`: only the sign of a protected environment is left of the project and the environment. */
  readonly scope: 'full' | 'mark';
}

const WIDEST: Form = {
  title: true,
  label: true,
  nudge: 'long',
  trend: 'long',
  age: 'long',
  slaWord: true,
  p95: true,
  environment: NAME_LIMIT,
  project: NAME_LIMIT,
  scope: 'full',
};

/**
 * From the widest form to the narrowest, each one a cut of the one before: the title; the label and
 * the target; the words of the nudge; the words of the trend, then the trend to its figure; the
 * age to its short form; the name of the environment, then of the project; the word `SLA`; the
 * project and the environment but for the mark of a protected one; the trend; the age; the p95.
 */
const FORMS: readonly Form[] = (() => {
  const second = { ...WIDEST, title: false };
  const third = { ...second, label: false };
  const fourth = { ...third, nudge: 'short' } as const;
  const fifth = { ...fourth, trend: 'vs' } as const;
  const sixth = { ...fifth, trend: 'bare', age: 'short' } as const;
  const seventh = { ...sixth, environment: ENVIRONMENT_SHORT } as const;
  const eighth = { ...seventh, project: PROJECT_SHORT } as const;
  const ninth = { ...eighth, slaWord: false };
  const tenth = { ...ninth, scope: 'mark' } as const;
  const eleventh = { ...tenth, trend: 'none' } as const;
  const twelfth = { ...eleventh, age: 'none' } as const;
  const last = { ...twelfth, p95: false };
  return [
    WIDEST,
    second,
    third,
    fourth,
    fifth,
    sixth,
    seventh,
    eighth,
    ninth,
    tenth,
    eleventh,
    twelfth,
    last,
  ];
})();

type Style = Readonly<Record<string, string | number | boolean>>;
interface Piece {
  readonly text: string;
  readonly style: Style;
}

const TITLE: Style = { color: ACCENT, weight: 'bold' };
const LABEL: Style = { color: 'inactive' };
const GUARDED: Style = { color: 'error', weight: 'bold' };
const GOOD: Style = { color: 'success' };
const BAD: Style = { color: 'error' };
const WARNING: Style = { color: 'warning' };
const QUIET: Style = { dimColor: true };
const HINT: Style = { dimColor: true };
const PHRASE: Style = { dimColor: true, weight: 'bold' };

const size = (text: string): number => [...text].length;

/** The mark, the style and whether the word is the SLA, of each verdict. */
const VERDICT: Readonly<Record<RunVerdict, { mark: string; style: Style; sla: boolean }>> = {
  sla_passed: { mark: '✓', style: GOOD, sla: true },
  sla_failed: { mark: '✗', style: BAD, sla: true },
  sla_not_judged: { mark: '○', style: QUIET, sla: false },
  invariants_violated: { mark: '✗', style: BAD, sla: false },
  completed_with_errors: { mark: '✗', style: BAD, sla: false },
  run_failed: { mark: '✗', style: BAD, sla: false },
  cancelled: { mark: '○', style: QUIET, sla: false },
  in_progress: { mark: '◌', style: QUIET, sla: false },
};

/** A whole number with a space between thousands: `1 380`. */
const grouped = (value: number): string =>
  String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/gu, ' ');

function age(last: LastRunFacts, now: number, form: Form, t: Translator): string | undefined {
  if (form.age === 'none') return undefined;
  const elapsed = now - last.when;
  const kind = form.age === 'short' ? 'ageShort' : 'age';
  if (elapsed < MINUTE_MS) return t(`band.idle.${kind}.now`);
  if (elapsed < HOUR_MS) {
    return t(`band.idle.${kind}.minutes`, { count: Math.floor(elapsed / MINUTE_MS) });
  }
  if (elapsed < 48 * HOUR_MS) {
    return t(`band.idle.${kind}.hours`, { count: Math.floor(elapsed / HOUR_MS) });
  }
  const days = Math.floor(elapsed / DAY_MS);
  return form.age === 'short'
    ? t('band.idle.ageShort.days', { count: days })
    : t.plural('band.idle.age.days', days);
}

function trend(last: LastRunFacts, form: Form, t: Translator): Piece | undefined {
  if (form.trend === 'none') return undefined;
  if (last.baseline === 'this') return { text: t('band.idle.trend.self'), style: QUIET };
  const delta = last.p95DeltaPct;
  if (last.baseline !== 'set' || delta === undefined) return undefined;
  const pct = Math.round(Math.abs(delta));
  if (pct < SAME_PCT) {
    return {
      text: form.trend === 'bare' ? '≈' : `≈ ${t('band.idle.trend.same')}`,
      style: QUIET,
    };
  }
  const better = delta < 0;
  const arrow = better ? '↘' : '↗';
  const words =
    form.trend === 'bare'
      ? `${String(pct)}%`
      : t(
          form.trend === 'vs'
            ? 'band.idle.trend.vs'
            : `band.idle.trend.${better ? 'better' : 'worse'}`,
          {
            pct,
          },
        );
  return { text: `${arrow} ${words}`, style: better ? GOOD : WARNING };
}

/** The result of the last run as pieces joined with ` · `; empty when the status told nothing of it. */
function lastResult(state: ModState, now: number, form: Form, t: Translator): Piece[] {
  const last = state.runs?.last;
  if (last === undefined) {
    return state.hint === 'no_runs' ? [{ text: t('band.idle.firstTest'), style: QUIET }] : [];
  }
  const verdict: Piece[] = [];
  if (last.verdict !== undefined) {
    const shown = VERDICT[last.verdict];
    const word = shown.sla && !form.slaWord ? '' : ` ${t(`band.idle.verdict.${last.verdict}`)}`;
    verdict.push({ text: `${shown.mark}${word}`, style: shown.style });
  }
  const measure: Piece[] = [];
  if (form.p95 && last.p95Ms !== undefined) {
    measure.push({ text: t('band.idle.p95', { ms: grouped(last.p95Ms) }), style: {} });
  }
  const moved = trend(last, form, t);
  if (moved !== undefined) measure.push({ text: ' ', style: {} }, moved);
  const target: Piece[] =
    form.label && last.target !== undefined
      ? [{ text: short(last.target, NAME_LIMIT), style: {} }]
      : [];
  const when = age(last, now, form, t);
  const ago: Piece[] = when === undefined ? [] : [{ text: when, style: QUIET }];
  const pieces: Piece[] = form.label ? [{ text: `${t('band.idle.last')} `, style: LABEL }] : [];
  // A mark with no word left of it (`✓`) stands next to the figures, not apart from them.
  const bare = last.verdict !== undefined && VERDICT[last.verdict].sla && !form.slaWord;
  [verdict, measure, target, ago]
    .filter((part) => part.length > 0)
    .forEach((part, index) => {
      if (index > 0)
        pieces.push({
          text: index === 1 && bare && verdict.length > 0 ? ' ' : ' · ',
          style: QUIET,
        });
      pieces.push(...part);
    });
  return pieces;
}

/** A group of the row: pieces written together, apart from the next group. */
interface Group {
  readonly kind: 'title' | 'scope' | 'result' | 'nudge';
  readonly pieces: readonly Piece[];
}

const GAP = 2;
const widthOf = (parts: readonly Group[]): number =>
  parts.reduce(
    (sum, group, index) =>
      sum +
      group.pieces.reduce((inner, piece) => inner + size(piece.text), 0) +
      (index === 0 ? 0 : GAP),
    0,
  );

function nudgePieces(nudge: Nudge, form: Form, t: Translator): Piece[] {
  const params = nudge.params;
  const phrase = t('band.setup.quote', { text: t(nudge.phrase, params) });
  const lead =
    form.nudge === 'long' && nudge.lead !== undefined
      ? `${nudge.count === undefined ? t(nudge.lead, params) : t.plural(nudge.lead, nudge.count, params)}: `
      : '';
  return [
    { text: `→ ${lead}`, style: HINT },
    { text: phrase, style: PHRASE },
  ];
}

function groups(state: ModState, now: number, form: Form, t: Translator): Group[] {
  const built: Group[] = [];
  if (form.title) built.push({ kind: 'title', pieces: [{ text: 'LoadCraft', style: TITLE }] });

  const guarded = state.environment?.protected === true;
  const scope: Piece[] = [];
  if (form.scope === 'full') {
    scope.push({ text: short(state.project?.name ?? '', form.project), style: LABEL });
    if (state.environment !== undefined) {
      const name = short(state.environment.name, form.environment);
      scope.push({ text: ' · ', style: LABEL });
      scope.push(
        guarded
          ? { text: `${PROTECTED_MARK} ${name}`, style: GUARDED }
          : { text: name, style: LABEL },
      );
    }
  } else if (guarded) {
    scope.push({ text: PROTECTED_MARK, style: GUARDED });
  }
  if (scope.length > 0) built.push({ kind: 'scope', pieces: scope });

  const shown = lastResult(state, now, form, t);
  if (shown.length > 0) built.push({ kind: 'result', pieces: shown });

  const nudge = pickNudge(state, now);
  if (nudge !== undefined) built.push({ kind: 'nudge', pieces: nudgePieces(nudge, form, t) });
  return built;
}

/**
 * The row for `width` cells, or `undefined` while the mod has no status that names the project
 * (the band of a project that is not set up is another one). The widest form that fits; when none
 * does, the narrowest, which the Text cuts at its right edge.
 */
export function idleTree(
  state: ModState,
  locale: Locale,
  width: number,
  now: number,
): Tree | undefined {
  if (state.isStale || state.hint === undefined || state.project === undefined) return undefined;
  const t = bandTexts(locale);
  const drawn = FORMS.map((form) => groups(state, now, form, t));
  const chosen = drawn.find((parts) => widthOf(parts) <= width) ?? drawn[drawn.length - 1];
  if (chosen === undefined) return undefined;
  const nodes: (Tree | string)[] = [];
  chosen.forEach((group, index) => {
    if (index > 0) nodes.push(' '.repeat(GAP));
    group.pieces.forEach((piece) =>
      nodes.push({ type: 'Text', props: piece.style, children: [piece.text] }),
    );
  });
  return {
    type: 'Box',
    props: { flexDirection: 'row' },
    children: [{ type: 'Text', props: { wrap: 'truncate-end' }, children: nodes }],
  };
}
