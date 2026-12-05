/**
 * The nudges of the idle band: one table of what is worth saying to a user whose project is ready
 * and nothing goes on, each row a condition on the facts the last status gave and the words the
 * user can type. Pure: no `$`, no clock (the time comes in), no exception.
 *
 * The first row whose data are all there wins, so one state gives one nudge, always the same. A
 * condition with a fact missing does not hold: the band never guesses. A nudge is a phrase for the
 * user to type; the band sends nothing and starts nothing.
 */

import type { ModState } from '../state/types.js';

/** A run slower than its baseline by this many percent counts as worse. */
export const BASELINE_WORSE_P95_PCT = 10;
/** A run with this many percentage points more errors than its baseline counts as worse. */
export const BASELINE_WORSE_ERROR_PP = 1;
/** Days without a test after which the band proposes another. */
export const STALE_DAYS = 7;

const DAY_MS = 24 * 3_600_000;
/** What a name may be to be put into a phrase the user types: no quote, no space, not long. */
const TYPEABLE = /^[\w.-]{1,24}$/u;

export type NudgeId =
  | 'firstTest'
  | 'worseThanBaseline'
  | 'oldDocs'
  | 'noBaseline'
  | 'stale'
  | 'otherEnvironment'
  | 'oneScenario';

export type NudgeParams = Readonly<Record<string, string | number>>;

/** A nudge, as keys of the band's dictionary (`band.nudge.*`) and the values to fill them with. */
export interface Nudge {
  readonly id: NudgeId;
  /** Key of the words that tell why (absent: the phrase stands alone). */
  readonly lead?: string;
  /** Key of the words the user types. */
  readonly phrase: string;
  readonly params?: NudgeParams;
  /** Set for a lead that counts (days), so the plural form of the language is chosen. */
  readonly count?: number;
}

/** What a row says when its condition holds. */
type Match = Omit<Nudge, 'id' | 'phrase'>;

interface Row {
  readonly id: NudgeId;
  readonly match: (state: ModState, now: number) => Match | undefined;
}

const key = (id: NudgeId, part: string): string => `band.nudge.${id}.${part}`;

const signed = (value: number, digits: number): string => {
  const text = value.toFixed(digits);
  return value > 0 ? `+${text}` : text;
};

/** The table: the rows in the order of their priority. */
export const NUDGES: readonly Row[] = [
  {
    // Ready, and no run has ever been made.
    id: 'firstTest',
    match: (state) => (state.hint === 'no_runs' && state.runs?.last === undefined ? {} : undefined),
  },
  {
    // The newest run is worse than its baseline: slower from +10 %, or from +1 pp of errors.
    id: 'worseThanBaseline',
    match: (state) => {
      const last = state.runs?.last;
      if (last === undefined) return undefined;
      const pct = last.p95DeltaPct;
      if (pct !== undefined && pct >= BASELINE_WORSE_P95_PCT) {
        return { lead: 'leadP95', params: { pct: signed(pct, 0) } };
      }
      if (last.errorDeltaPp !== undefined && last.errorDeltaPp >= BASELINE_WORSE_ERROR_PP) {
        return { lead: 'leadErrors', params: { pp: signed(last.errorDeltaPp, 1) } };
      }
      return undefined;
    },
  },
  {
    // The documentation changed after the flows were built.
    id: 'oldDocs',
    match: (state) => ((state.setup?.oldDocs ?? 0) > 0 ? { lead: 'lead' } : undefined),
  },
  {
    // The newest run passed and no baseline stands to compare the next with.
    id: 'noBaseline',
    match: (state) => {
      const last = state.runs?.last;
      return last?.baseline === 'none' && last.verdict === 'sla_passed'
        ? { lead: 'lead' }
        : undefined;
    },
  },
  {
    // No test for a week.
    id: 'stale',
    match: (state, now) => {
      const when = state.runs?.last?.when;
      if (when === undefined || !Number.isFinite(when)) return undefined;
      const days = Math.floor((now - when) / DAY_MS);
      return days >= STALE_DAYS ? { lead: 'lead', count: days } : undefined;
    },
  },
  {
    // Every one of the newest runs was on one environment, and another that is not protected exists.
    id: 'otherEnvironment',
    match: (state) => {
      const tested = state.runs?.testedOn;
      if (tested === undefined || !TYPEABLE.test(tested)) return undefined;
      const other = state.runs?.environments.find(
        (item) => !item.protected && item.name !== tested && TYPEABLE.test(item.name),
      );
      return other === undefined
        ? undefined
        : { lead: 'lead', params: { env: other.name, tested } };
    },
  },
  {
    // A single thing to run.
    id: 'oneScenario',
    match: (state) => (state.setup?.scenarios === 1 ? { lead: 'lead' } : undefined),
  },
];

/** The nudge for `state` at `now` (epoch milliseconds), or `undefined` when no row has its data. */
export function pickNudge(state: ModState, now: number): Nudge | undefined {
  if (state.isStale) return undefined;
  for (const row of NUDGES) {
    const found = row.match(state, now);
    if (found !== undefined) {
      return {
        id: row.id,
        phrase: key(row.id, 'phrase'),
        ...found,
        ...(found.lead === undefined ? {} : { lead: key(row.id, found.lead) }),
      };
    }
  }
  return undefined;
}
