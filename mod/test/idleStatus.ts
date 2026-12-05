// Helper of the band specs for the mode of a project that is ready and idle: the data block of
// `process_get_status` with runs, the way the server writes it, and the state the mod keeps of it.
import { reduce } from '../src/state/reduce.js';
import { INITIAL_STATE, type ModState } from '../src/state/types.js';

export const NOW = Date.parse('2026-11-22T11:00:00.000Z');
const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export interface RunOptions {
  readonly handle?: string;
  readonly target?: string;
  readonly verdict?: string;
  /** How long before `NOW` the run started. */
  readonly ago?: number;
  readonly p95?: number;
  readonly environment?: string;
}

export interface IdleOptions {
  readonly hint?: string;
  readonly project?: string;
  readonly environments?: readonly { name: string; protected?: boolean; active?: boolean }[];
  /** Absent: the status has no `recentRuns` at all. */
  readonly runs?: readonly RunOptions[];
  readonly lastRun?: Record<string, unknown>;
  readonly flows?: number;
  readonly scenarios?: number;
  readonly compositions?: number;
  readonly oldDocs?: { readonly flows: readonly string[]; readonly more: number };
}

export function idleStatus(options: IdleOptions = {}): Record<string, unknown> {
  const environments = options.environments ?? [{ name: 'staging', active: true }];
  return {
    asOf: new Date(NOW).toISOString(),
    identity: { userId: 'u-1' },
    compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
    project: { id: 'p-1', name: options.project ?? 'demo-app' },
    setup: { complete: true, missing: [] },
    environments: environments.map((item) => ({
      name: item.name,
      isDefault: false,
      protected: item.protected ?? false,
      active: item.active ?? false,
      caps: {},
    })),
    path: { docs: true, recording: false, frontend: false, journeys: [] },
    counts: {
      flows: options.flows ?? 3,
      scenarios: options.scenarios ?? 2,
      compositions: options.compositions ?? 0,
    },
    ...(options.runs === undefined
      ? {}
      : {
          recentRuns: options.runs.map((run, index) => ({
            handle: run.handle ?? `e-7c41a2d${String(index)}`,
            id: `id-${String(index)}`,
            target: run.target ?? 'checkout-mix',
            status: 'completed',
            ...(run.verdict === undefined ? {} : { verdict: run.verdict }),
            when: new Date(NOW - (run.ago ?? 2 * DAY)).toISOString(),
            ...(run.p95 === undefined ? {} : { p95_ms: run.p95 }),
            ...(run.environment === undefined ? {} : { environment: run.environment }),
          })),
          moreRuns: 0,
        }),
    ...(options.lastRun === undefined ? {} : { lastRun: options.lastRun }),
    operations: [],
    ...(options.oldDocs === undefined ? {} : { oldDocs: options.oldDocs }),
    next: { step: 'x', hint: options.hint ?? 'no_analysis' },
  };
}

export const idleState = (options: IdleOptions = {}): ModState =>
  reduce(INITIAL_STATE, { kind: 'status', data: idleStatus(options) }, NOW);
