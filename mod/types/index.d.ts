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
        };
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
      };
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
