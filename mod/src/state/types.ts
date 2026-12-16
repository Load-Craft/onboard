/**
 * What the mod knows about the session: which step it is in, which project and environment the
 * user works on, and whether a long operation runs. Plain JSON data, kept in `$.state`.
 *
 * The values come from two places only: the name of a LoadCraft tool the model called, and the
 * data block of `process_get_status` (`format: "data"`). No secret and no address is ever part of it.
 */

import type { OperationSnapshot } from '../view/status.js';

/** Steps of a test session: 1 API documentation … 8 diagnosis; 0 while nothing is known yet. */
export type Step = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export interface ModOperation {
  /** `<kind>:<id>`, exactly as the server gave it. */
  readonly handle: string;
  readonly kind: string;
  /** The tool whose result named the operation; empty when only the status knows it. */
  readonly tool: string;
  /** Epoch milliseconds, on the clock the caller of `reduce` passes in. */
  readonly startedAt: number;
  /** What the row of the operation says (status of contract 1): it runs, or it waits for the user. */
  readonly status?: OperationStatus;
  /** The name of the object the operation works on, as the server gave it (kept on one clean line). */
  readonly label?: string;
}

/** An operation that waits for the user, as the last status of contract 1 listed it. */
export interface ModWaiting {
  /** `<kind>:<id>`, as the server gave it. */
  readonly handle: string;
  readonly kind: string;
  /** What the operation works on (one clean line); the words of the decision when no request is told. */
  readonly label?: string;
}

/** What the state file of the plugin says of a long operation (`operations[].status`). */
export const OPERATION_STATUSES = ['running', 'waiting_user'] as const;
export type OperationStatus = (typeof OPERATION_STATUSES)[number];

/** Where the project stands, as the server counts it at every read (`phase` of contract 1). */
export const PHASES = ['unbound', 'setup', 'work'] as const;
export type Phase = (typeof PHASES)[number];

/** The warnings the contract knows (`warnings[].code`); a code outside the list is ignored. */
export const WARNING_CODES = [
  'old_docs',
  'needs_input',
  'uncertain_fields',
  'env_unchecked',
  'env_failed',
  'env_missing',
  'needs_data',
  'composition_drifted',
] as const;
export type WarningCode = (typeof WARNING_CODES)[number];

export const WARNING_SECTIONS = ['project', 'environments', 'flows', 'scenarios'] as const;
export type WarningSection = (typeof WARNING_SECTIONS)[number];

/** The kinds of thing a warning or an attention item can be about. */
export const ITEM_KINDS = ['flow', 'scenario', 'environment', 'composition'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/**
 * A thing that needs a look, from `warnings` of the status. `severity` and `section` are absent when
 * the status gave a value the mod does not know; `item` only when the warning is about exactly one thing.
 */
export interface ModWarning {
  readonly code: WarningCode;
  readonly count: number;
  readonly section?: WarningSection;
  readonly severity?: 'blocker' | 'warning';
  readonly item?: { readonly kind: ItemKind; readonly id: string; readonly name: string };
}

/** How the items of the work phase stand (`attention[].status`); an item that is ready is not listed. */
export const ATTENTION_STATUSES = ['failing', 'incomplete', 'stale', 'unchecked'] as const;
export type AttentionStatus = (typeof ATTENTION_STATUSES)[number];

export const ATTENTION_REASONS = [
  'probe_failed',
  'self_check_failed',
  'needs_input',
  'slot_missing',
  'old_docs',
  'flow_stale',
  'drifted',
  'never_probed',
  'self_check_none',
] as const;
export type AttentionReason = (typeof ATTENTION_REASONS)[number];

export interface AttentionFact {
  readonly kind: ItemKind;
  readonly id: string;
  readonly name: string;
  readonly status: AttentionStatus;
  readonly reasons: readonly AttentionReason[];
}

/** The counts of the work phase (`work` of the status), as the server gave them. */
export interface WorkFacts {
  readonly environments: {
    readonly total: number;
    readonly failing: number;
    readonly unchecked: number;
  };
  readonly flows: { readonly total: number; readonly stale: number; readonly incomplete: number };
  readonly scenarios: {
    readonly total: number;
    readonly ready: number;
    readonly unchecked: number;
    readonly stale: number;
    readonly incomplete: number;
    readonly failing: number;
  };
  readonly runsTotal: number;
}

/** How the last connection test of an environment ended (`environments[].check`); never an address. */
export interface EnvCheckFacts {
  readonly state: 'ok' | 'failed' | 'never';
  readonly code?: string;
}

/**
 * What the live line of a `run_start` call is drawn from while the call is open (the call holds
 * until the test ends or its wait runs out). Kept apart from the session state, in an atom of its
 * own (`loadcraft.progress`): it changes with every read of the poll and lives as long as the call.
 */
export interface ModProgress {
  /** `tool_use_id` of the open `run_start` call; the progress row of that call is the one drawn. */
  readonly call?: string;
  /** Requests per second of the newest reads, oldest first, at most `MAX_SAMPLES` (series.ts). */
  readonly samples: readonly number[];
  /** The p95 (ms) of the same reads, the second series of the live line; absent before the first one. */
  readonly p95?: readonly number[];
  readonly snapshot?: OperationSnapshot;
}

export const INITIAL_PROGRESS: ModProgress = { samples: [] };

/**
 * One bar: a long operation in progress, as the server's `process_get_status` with `progress` lists it
 * (the state file of the plugin; see `parseBars` in bars.ts). Times are epoch milliseconds.
 */
export interface BarRow {
  /** The call that wrote the row; with `handle` it tells one bar from another, whatever the key. */
  readonly call: string;
  readonly handle?: string;
  /** Kind of operation (`scenario_generation`), when the row follows one. */
  readonly kind?: string;
  /** Short name of the tool of the call that waits. */
  readonly tool: string;
  /** The stage in words, as the server wrote it (`scenario 2/2 · Cart: Generating feeder data...`). */
  readonly stage: string;
  /** 0..100 when the server knows how far the operation is; absent: an indeterminate wait. */
  readonly percent?: number;
  readonly n?: number;
  readonly m?: number;
  readonly startedAt: number;
  readonly updatedAt: number;
  /** True while a call still waits for the operation. */
  readonly open: boolean;
  /** What the row of the operation says (status of contract 1); absent when the server does not say. */
  readonly status?: OperationStatus;
  /** What the operation works on, on one clean line; absent without one. */
  readonly label?: string;
}

/** How the operation of a bar ended, when the server says (`ended` of the same answer). */
export type BarEnd = 'done' | 'failed' | 'cancelled';

/**
 * What the bars draw from (atom `loadcraft.bars`): the rows of the last read, and the bars that
 * ended since, which stay on screen as finished for a few seconds, with how their operation ended
 * when the server said.
 */
export interface ModBars {
  readonly rows: readonly BarRow[];
  readonly finished: readonly {
    readonly row: BarRow;
    readonly until: number;
    readonly end?: BarEnd;
  }[];
  /**
   * The ends of the operations kept longer than a bar stays: the band shows the result of one for
   * `FLASH_MS` (mode.ts), and the bar is gone after `FINISHED_MS`. Absent before the first end.
   */
  readonly recent?: readonly RecentEnd[];
}

/**
 * An operation that ended a moment ago and what is known of how: the facts the band draws its
 * result from (`band/active.ts`). A field the server did not give is absent, never guessed.
 */
export interface RecentEnd {
  /** Epoch milliseconds of the end. */
  readonly at: number;
  /** True for a test run: the result is a verdict. */
  readonly test: boolean;
  readonly end?: BarEnd;
  /** `<kind>:<id>`; two records of one handle are one end. */
  readonly handle?: string;
  /** The short handle of the run (`e-3f9a12c4`). */
  readonly run?: string;
  readonly verdict?: RunVerdict;
  readonly p95Ms?: number;
  /** Percent points: 0.6 is 0.6%. */
  readonly errorPct?: number;
  /** Seconds the load ran. */
  readonly durationS?: number;
  /** Kind of operation and the tool of its call, for the name of an operation that is not a test. */
  readonly kind?: string;
  readonly tool?: string;
  /** The environment the run was on, when the snapshot said so. */
  readonly environment?: { readonly name: string; readonly protected: boolean };
}

export const INITIAL_BARS: ModBars = { rows: [], finished: [] };

/** The unmet steps of the setup gate (`setup.missing` of the status), as the server names them. */
export const SETUP_GATE_STEPS = [
  'environments',
  'evidence',
  'analysis',
  'profile',
  'validators',
  'test_types',
] as const;
export type SetupGateStep = (typeof SETUP_GATE_STEPS)[number];

/**
 * What the last status said of the setting up of the project, for the band while it is not ready:
 * counts and flags only, never a name. A field the status did not carry is absent, not guessed.
 */
export interface SetupFacts {
  /** Unmet steps of the setup gate, in the server's order; empty when the gate is met or the project is not bound. */
  readonly missing: readonly SetupGateStep[];
  readonly flows: number;
  /** Scenarios and compositions together: either is something to run. */
  readonly scenarios: number;
  /** The project holds a HAR recording. */
  readonly recording: boolean;
  /** Profile fields the analysis was unsure of. */
  readonly uncertain: number;
  /** Flows on an older documentation version, with those the status did not list. */
  readonly oldDocs: number;
  /** Flows with open items, with those the status did not list. */
  readonly needsInput: number;
  /** The last environment check found them all answering. Absent when the server does not report checks. */
  readonly envChecked?: boolean;
}

/** The verdicts of a run the band knows how to word (`verdict` of `recentRuns`). */
export const RUN_VERDICTS = [
  'sla_passed',
  'sla_failed',
  'sla_not_judged',
  'invariants_violated',
  'completed_with_errors',
  'run_failed',
  'cancelled',
  'in_progress',
] as const;
export type RunVerdict = (typeof RUN_VERDICTS)[number];

/** The newest run of the project, as far as the status told: a field the status did not carry is absent. */
export interface LastRunFacts {
  readonly verdict?: RunVerdict;
  /** Epoch milliseconds of the start of the run. */
  readonly when: number;
  readonly target?: string;
  readonly p95Ms?: number;
  /** Where the run stands against the baseline (`lastRun` of the status); absent when the status does not tell. */
  readonly baseline?: 'none' | 'this' | 'set';
  /** Percent; positive: the run is slower than the baseline. */
  readonly p95DeltaPct?: number;
  /** Percentage points; positive: more of the requests failed than in the baseline. */
  readonly errorDeltaPp?: number;
}

/** What the last status said of the runs and the environments, for the band while nothing goes on. */
export interface RunFacts {
  readonly last?: LastRunFacts;
  /** The one environment every one of the newest runs was on; absent when they differ or one does not say. */
  readonly testedOn?: string;
  readonly environments: readonly {
    readonly name: string;
    readonly protected: boolean;
    /** The check of the environment (contract 1); absent when the status does not say. */
    readonly check?: EnvCheckFacts;
  }[];
}

export interface ModState {
  readonly project?: { readonly name: string; readonly id: string };
  readonly environment?: { readonly name: string; readonly protected: boolean };
  readonly step: Step;
  /** `next.hint` of the last status read, as the server worded it: the one word that says whether the project is ready. */
  readonly hint?: string;
  /** `next.step` of the same read: the tool the server names as the next one. */
  readonly nextStep?: string;
  /** What the same read said of the setting up (see `SetupFacts`); absent until a status carrying it was read. */
  readonly setup?: SetupFacts;
  /** What the same read said of the runs (see `RunFacts`); absent when the status listed no runs. */
  readonly runs?: RunFacts;
  /**
   * Where the project stands, from `phase` of a block of contract 1; absent for an older block or a
   * phase the mod does not know (the hint decides then). Once `work`, it stays `work` for the project.
   */
  readonly phase?: Phase;
  /** `revision` of the state file at the last read taken; a read of an older one is dropped. */
  readonly revision?: number;
  /** `epoch` of the state file at that read: a read of another epoch replaces what is held, whatever its revision. */
  readonly epoch?: string;
  /** `warnings` of the last status of contract 1; absent for an older block. */
  readonly warnings?: readonly ModWarning[];
  /** `work` and `attention` of the last status that carried them (the phase `work` only). */
  readonly work?: WorkFacts;
  readonly attention?: readonly AttentionFact[];
  /** Steps known to be behind the user, ascending. */
  readonly done: readonly number[];
  readonly operation?: ModOperation;
  /** Every operation the last status of contract 1 listed as waiting for the user (at most five). */
  readonly waiting?: readonly ModWaiting[];
  /** Handle of the newest test run, as `process_get_status` lists it. */
  readonly lastExecution?: string;
  /**
   * Handles of operations known to be over (ended, or lost track of), the newest last, at most
   * `MAX_ENDED`. A signal or a status that names one of them never puts it back in progress.
   */
  readonly ended: readonly string[];
  /**
   * Steps the session does not owe, ascending: the diagnosis (8) of a test whose thresholds held.
   * The band shows them apart from the steps still ahead. A new test empties the list.
   */
  readonly skipped: readonly number[];
  /** Epoch milliseconds of the last change. */
  readonly updatedAt: number;
  /**
   * True until the first fact arrives. `/clear`, `/resume` and `/branch` put every `$.state` value
   * back to its default and `session.start` does not fire again, so a state still stale after a
   * tool call is one the status has to refill.
   */
  readonly isStale: boolean;
}

export const INITIAL_STATE: ModState = {
  step: 0,
  done: [],
  ended: [],
  skipped: [],
  updatedAt: 0,
  isStale: true,
};

/** One thing the mod learned, in the form `reduce` takes. */
export type Signal =
  /** A LoadCraft tool returned: its short name, and what its text carries (see `signal.ts`). */
  | {
      readonly kind: 'tool';
      readonly tool: string;
      readonly handle?: string;
      readonly errorCode?: string;
    }
  /** The parsed data block of `process_get_status`. */
  | {
      readonly kind: 'status';
      readonly data: unknown;
      /** The kind of operation to follow when the list holds several (a `run_start` call waits). */
      readonly prefer?: string;
    }
  /** The parsed snapshot of one operation (`process_get_status` with `operation`). */
  | { readonly kind: 'operation'; readonly data: unknown }
  /** The mod gave up reading this operation: its state is unknown, so it is not in progress. */
  | { readonly kind: 'lost'; readonly handle: string };

/** How many ended handles the state keeps. */
export const MAX_ENDED = 20;
