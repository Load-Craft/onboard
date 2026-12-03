// The series of the runs of one pair (a target on an environment) for the panel's trend: the newest finished runs,
// at most 20, oldest first, each with its p95, the share of failed requests and the SLA verdict, and the way the
// recent runs stand against the baseline. Counted from the lists the read already holds; the baseline run is the
// one read this module is told of.

import type { RunSeries, RunSeriesPoint } from '../../render/run/list.js';

/** The most points the series keeps. */
export const SERIES_LIMIT = 20;
/** How many of the newest points the trend is told from, and how far they may be from the reference. */
const RECENT = 5;
const THRESHOLD = 0.05;

/** A finished run of the list, with the headline result stored for it. */
export interface SeriesRun {
  readonly id: string;
  readonly handle: string;
  readonly at: string | null;
  readonly p95Ms: number | null;
  /** Requests that failed and requests in all, as the backend gave them. */
  readonly ko: number | null;
  readonly requests: number | null;
  readonly verdict: 'passed' | 'failed' | 'refused' | 'not_judged' | null;
}

const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Whether the newest runs are `better` or `worse` than the reference, by more than 5 % of their p95; `flat`
 * inside that. The reference is the baseline run's p95 when the baseline is in the series, else the mean of the
 * runs before the newest five. `unknown` when there is no reference, or no p95 to compare.
 */
export function trendOf(points: readonly RunSeriesPoint[]): RunSeries['trend'] {
  const known = points.filter((point) => point.p95_ms !== null);
  const recent = known.slice(-RECENT).map((point) => point.p95_ms as number);
  if (recent.length === 0) return 'unknown';
  const baseline = known.find((point) => point.baseline === true)?.p95_ms ?? null;
  const before = known.slice(0, -RECENT).map((point) => point.p95_ms as number);
  const reference = baseline ?? (before.length === 0 ? null : mean(before));
  if (reference === null || reference <= 0) return 'unknown';
  const ratio = mean(recent) / reference;
  if (ratio > 1 + THRESHOLD) return 'worse';
  if (ratio < 1 - THRESHOLD) return 'better';
  return 'flat';
}

/** The points of the runs (given newest first), oldest first, the baseline run marked. */
export function pointsOf(runs: readonly SeriesRun[], baselineId: string | null): RunSeriesPoint[] {
  return runs
    .slice(0, SERIES_LIMIT)
    .reverse()
    .map((run) => ({
      id: run.id,
      run: run.handle,
      when: run.at,
      p95_ms: run.p95Ms,
      error_pct:
        run.ko === null || run.requests === null || run.requests === 0
          ? null
          : (run.ko / run.requests) * 100,
      verdict: run.verdict,
      ...(run.id === baselineId ? { baseline: true as const } : {}),
    }));
}
