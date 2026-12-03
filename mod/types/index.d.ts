// The values the mod keeps in `$.state`. The manifest's `types` field points here, so that
// `claude plugin validate` can check `atom({ plugin, key }, …)` against these declarations.
// The file must be self-contained (no import), so the shape of `session` is written out here;
// mod/test/reduce.spec.ts fails to compile when it drifts from `ModState` in src/state/types.ts,
// and mod/test/consent.spec.ts when `consent` drifts from `Ledger` in src/consent/ledger.ts.
declare module 'claude-code' {
  /** JSON as the state stores it. */
  type PanelJson =
    string | number | boolean | null | readonly PanelJson[] | { readonly [key: string]: PanelJson };

  interface PluginState {
    loadcraft: {
      /** The session state `reduce` produces: step, project, environment, running operation. */
      session: {
        readonly project?: { readonly name: string; readonly id: string };
        readonly environment?: {
          readonly name: string;
          readonly protected: boolean;
        };
        readonly step: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
        readonly done: readonly number[];
        readonly operation?: {
          readonly handle: string;
          readonly kind: string;
          readonly tool: string;
          readonly startedAt: number;
          readonly status?: 'running' | 'waiting_user';
          readonly label?: string;
        };
        /** Operations the last status of contract 1 listed as waiting for the user. */
        readonly waiting?: readonly {
          readonly handle: string;
          readonly kind: string;
          readonly label?: string;
        }[];
        readonly lastExecution?: string;
        readonly ended: readonly string[];
        readonly skipped: readonly number[];
        readonly updatedAt: number;
        readonly isStale: boolean;
      };
      /** The tests the poll follows: the open `run_start` call, the series and the last snapshot (`ModProgress` in src/state/types.ts). */
      progress: {
        readonly call?: string;
        readonly samples: readonly number[];
        readonly p95?: readonly number[];
        readonly snapshot?: {
          readonly operation: string;
          readonly kind: string;
          readonly phase?: string;
          readonly elapsed_s: number;
          readonly load_elapsed_s?: number;
          readonly planned_s?: number;
          readonly live?: {
            readonly rps: number | null;
            readonly p95_ms: number | null;
            readonly error_pct: number | null;
            readonly users?: number;
          };
          readonly needs_user?: string;
          readonly target?: { readonly kind: string; readonly name: string };
          readonly environment?: { readonly name: string; readonly protected: boolean };
          readonly run?: string;
          readonly live_url?: string;
          readonly reason?: string;
        };
      };
      /** The bars of the long operations in progress (`ModBars` in src/state/types.ts). */
      bars: {
        readonly rows: readonly {
          readonly call: string;
          readonly handle?: string;
          readonly kind?: string;
          readonly tool: string;
          readonly stage: string;
          readonly percent?: number;
          readonly n?: number;
          readonly m?: number;
          readonly startedAt: number;
          readonly updatedAt: number;
          readonly open: boolean;
          readonly status?: 'running' | 'waiting_user';
          readonly label?: string;
        }[];
        readonly finished: readonly {
          readonly row: {
            readonly call: string;
            readonly handle?: string;
            readonly kind?: string;
            readonly tool: string;
            readonly stage: string;
            readonly percent?: number;
            readonly n?: number;
            readonly m?: number;
            readonly startedAt: number;
            readonly updatedAt: number;
            readonly open: boolean;
          };
          readonly until: number;
          readonly end?: 'done' | 'failed' | 'cancelled';
        }[];
        readonly recent?: readonly {
          readonly at: number;
          readonly test: boolean;
          readonly end?: 'done' | 'failed' | 'cancelled';
          readonly handle?: string;
          readonly run?: string;
          readonly verdict?:
            | 'sla_passed'
            | 'sla_failed'
            | 'sla_not_judged'
            | 'invariants_violated'
            | 'completed_with_errors'
            | 'run_failed'
            | 'cancelled'
            | 'in_progress';
          readonly p95Ms?: number;
          readonly errorPct?: number;
          readonly durationS?: number;
          readonly kind?: string;
          readonly tool?: string;
          readonly environment?: { readonly name: string; readonly protected: boolean };
        }[];
      };
      /** What the mod knows of the connection: alarm codes, failed reads in a row (`Connection` in src/state/connection.ts). */
      connection: {
        readonly failures: number;
        readonly code?: string;
        readonly readCode?: string;
        readonly since?: number;
      };
      /** How many questions of the mod itself wait for the user's answer. */
      ask: {
        readonly pending: number;
      };
      /** Whether the second row of the band is open, and in which mode (`Details` in src/band/details.ts). */
      details: {
        readonly open: boolean;
        readonly key?: string;
      };
      /**
       * What the panel keeps of one section, a member per section id (`PanelData` in src/panel/data.ts).
       * In memory only: no cell of a dataset, no value a person typed, no secret.
       */
      panelData: StateFamily<{
        readonly stamp: string;
        readonly failed?: true;
        readonly why?: string;
        readonly items: readonly PanelJson[];
        readonly more: number;
        readonly stale?: true;
      }>;
      /** What the user agreed to in the consent dialog (`Ledger` in src/consent/ledger.ts). */
      consent: {
        readonly entries: readonly {
          readonly tool: string;
          readonly key: string;
          readonly at: number;
        }[];
      };
    };
  }
}
