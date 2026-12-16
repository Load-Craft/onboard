/**
 * Which of the modes the band is in, as one pure function of what the mod keeps: the session
 * state, the bars, the snapshot of the test the poll follows, the state of the connection, and
 * the time. Pure: no `$`, no clock (the time comes in), no exception.
 *
 * The modes, from the highest priority down (the first that fits wins):
 * hidden, alert (connection or access), decision (the user is asked), test, operation (another long
 * operation), flash (one ended a moment ago), setup (the project is not ready), idle (it is, and
 * nothing goes on). `band` says which of the three bands draws it: the one for setting up, the
 * one for what runs, the one for spare time; the alert is common to all three.
 *
 * Readiness is the word of the server and nothing else: `phase` of a status of contract 1 (mode 1
 * only in the phases unbound and setup, mode 3 in work), or `next.hint` of an older status. The mod
 * does not work it out from the steps or the counts.
 */

import { FINISHED_MS, RECENT_MS } from '../bars.js';
import type { BarEnd, BarRow, ModBars, ModState, RecentEnd } from '../state/types.js';
import { isTerminal, type OperationSnapshot } from '../view/status.js';

/** How long the result of an operation that ended stays on the band. */
export const FLASH_MS = RECENT_MS;
/** Reads of the status that failed one after another before the band calls it an outage. */
export const FAILURES_TO_ALERT = 2;

/**
 * `next.hint` values after which the project is at work. Only the stand-in for a server that states
 * no phase (contract v:0); it says what the server's own rule says for the facts behind each hint.
 */
export const READY_HINTS: readonly string[] = [
  'composition_drifted',
  'needs_data',
  'no_runs',
  'no_analysis',
  'passed_no_diagnosis',
  'all_done',
];
/** `next.hint` values after which the project still has to be set up. */
export const SETUP_HINTS: readonly string[] = [
  'unbound',
  'setup_incomplete',
  'no_flows',
  'no_compositions',
  // The analysis of the application is done, the profile is yet to be applied: not ready to test.
  'analysis_done',
];

/**
 * Codes of a tool result that mean the server cannot be reached or does not let the user in. The
 * other codes (a target that does not answer, an argument the server refused) are for the model to
 * tell in the chat, not for the band.
 */
export const ALERT_CODES: readonly string[] = [
  'unauthorized',
  'forbidden',
  'network_error',
  'timeout',
  'unavailable',
  'bad_gateway',
  'gateway_timeout',
  'backend_too_old',
];

/** What the mod knows of the connection: the code of the last failed tool result, failed reads in a row. */
export interface ConnectionFacts {
  readonly code?: string;
  readonly failures?: number;
  /** Epoch milliseconds of the first failure of this outage. */
  readonly since?: number;
}

export type { RecentEnd };

/**
 * Everything but `state` and `bars` is optional: what the mod does not keep yet (the connection,
 * the question of the mod, the ends outliving a bar) is the same as nothing to report.
 */
export interface ModeInput {
  readonly state: ModState;
  readonly bars: ModBars;
  /** The snapshot of the test the poll follows. */
  readonly snapshot?: OperationSnapshot;
  readonly connection?: ConnectionFacts;
  /** True while the mod waits for an answer in its own question (consent, stop). */
  readonly askOpen?: boolean;
  readonly ended?: readonly RecentEnd[];
  /** True where the band is not drawn at all (a surface without it, a survey in its place). */
  readonly suppressed?: boolean;
}

export type Band = 'common' | 'setup' | 'active' | 'idle';

interface Base {
  readonly band: Band;
  /** How many more operations go on behind the one the mode shows (the `+n` of the band). */
  readonly more: number;
}

export type Mode =
  | { readonly kind: 'hidden'; readonly band: 'common'; readonly more: 0 }
  | (Base & {
      readonly kind: 'alert';
      readonly band: 'common';
      readonly code?: string;
      readonly failures: number;
      /** Epoch milliseconds of the first failure of the outage, when the mod knows it. */
      readonly since?: number;
    })
  | (Base & { readonly kind: 'decision'; readonly band: 'active'; readonly text?: string })
  | (Base & { readonly kind: 'test'; readonly band: 'active' })
  | (Base & { readonly kind: 'operation'; readonly band: 'active' })
  | (Base & {
      readonly kind: 'flash';
      readonly band: 'active';
      readonly test: boolean;
      readonly at: number;
      readonly end?: BarEnd;
      /** Everything known of the end, for the words of the result. */
      readonly recent: RecentEnd;
    })
  | (Base & { readonly kind: 'setup'; readonly band: 'setup' })
  | (Base & { readonly kind: 'idle'; readonly band: 'idle' });

const isTestRow = (row: BarRow): boolean => row.kind === 'test_run' || row.tool === 'run_start';

const isTestKind = (kind: string | undefined, handle: string | undefined): boolean =>
  kind === 'test_run' || (handle !== undefined && handle.startsWith('test_run:'));

/** True when the mod follows a test that is not over. */
function testGoing(input: ModeInput): boolean {
  const { snapshot, state, bars } = input;
  if (snapshot !== undefined && snapshot.kind === 'test_run') return !isTerminal(snapshot);
  return bars.rows.some(isTestRow) || state.operation?.kind === 'test_run';
}

/** An operation that waits for the user: the key it is counted by, what it works on, whether it is a test. */
export interface Asking {
  readonly key: string;
  readonly label?: string;
  readonly test: boolean;
}

const keyOfRow = (row: BarRow): string => row.handle ?? `call:${row.call}`;

/**
 * The operations that wait for the user, each once, whichever way the mod learned of it: the
 * snapshot of the one it follows (`needs_user`), the operation of the state, the operations the last
 * status listed, the rows of the bars. The tracked one comes first. An operation known to be over
 * is not one.
 */
export function askingOperations(input: ModeInput): readonly Asking[] {
  const { snapshot, state, bars } = input;
  const over = (handle: string | undefined): boolean =>
    handle !== undefined && state.ended.includes(handle);
  const found = new Map<string, Asking>();
  const note = (key: string, label: string | undefined, test: boolean): void => {
    const before = found.get(key);
    const joined = before?.label ?? label;
    found.set(key, {
      key,
      test: before?.test === true || test,
      ...(joined === undefined || joined === '' ? {} : { label: joined }),
    });
  };
  if (snapshot !== undefined && !isTerminal(snapshot) && snapshot.needs_user !== undefined) {
    if (snapshot.needs_user !== '')
      note(snapshot.operation, undefined, snapshot.kind === 'test_run');
  }
  const tracked = state.operation;
  if (tracked?.status === 'waiting_user' && !over(tracked.handle)) {
    note(tracked.handle, tracked.label, isTestKind(tracked.kind, tracked.handle));
  }
  for (const item of state.waiting ?? []) {
    if (!over(item.handle)) note(item.handle, item.label, isTestKind(item.kind, item.handle));
  }
  for (const row of bars.rows) {
    if (row.status === 'waiting_user' && !over(row.handle)) {
      note(keyOfRow(row), row.label, isTestRow(row));
    }
  }
  // The operation of the snapshot is the one the mod tracks: its request is the first words.
  const first = snapshot === undefined ? undefined : found.get(snapshot.operation);
  return first === undefined
    ? [...found.values()]
    : [first, ...[...found.values()].filter((a) => a !== first)];
}

/** The operations in progress other than the test and the ones that ask: open bars, and the operation the state knows. */
function otherOperations(input: ModeInput, asking: readonly Asking[]): number {
  const asks = new Set(asking.map(({ key }) => key));
  const open = input.bars.rows.filter(
    (row) => row.open && !isTestRow(row) && !asks.has(keyOfRow(row)),
  );
  const known = input.state.operation;
  const listed =
    known === undefined ||
    known.kind === 'test_run' ||
    asks.has(known.handle) ||
    open.some((row) => row.handle === known.handle);
  return open.length + (listed ? 0 : 1);
}

/**
 * The user is asked: by an operation that waits for them, or by the mod itself. The text is the
 * request of the operation the mod follows (`needs_user`), otherwise the label of the first
 * operation that waits.
 */
function waiting(
  input: ModeInput,
  asking: readonly Asking[],
): { text?: string; count: number; test: boolean } | undefined {
  const { snapshot, askOpen } = input;
  const request =
    snapshot !== undefined && !isTerminal(snapshot) && snapshot.needs_user !== ''
      ? snapshot.needs_user
      : undefined;
  if (asking.length === 0 && askOpen !== true) return undefined;
  const text = request ?? asking.find(({ label }) => label !== undefined)?.label;
  return {
    ...(text === undefined ? {} : { text }),
    count: Math.max(asking.length, 1),
    test: asking.some(({ test }) => test),
  };
}

/** The newest end within `FLASH_MS`: from the bars that finished, and from the ends kept apart. */
function lastEnd(input: ModeInput, now: number): RecentEnd | undefined {
  const fromBars: RecentEnd[] = input.bars.finished.map(({ row, until, end }) => ({
    at: until - FINISHED_MS,
    test: isTestRow(row),
    ...(end === undefined ? {} : { end }),
    ...(row.handle === undefined ? {} : { handle: row.handle }),
    ...(row.kind === undefined ? {} : { kind: row.kind }),
    tool: row.tool,
  }));
  const candidates = [...fromBars, ...(input.ended ?? [])].filter(({ at }) => now - at < FLASH_MS);
  const best = candidates.reduce<RecentEnd | undefined>(
    (found, item) => (found === undefined || item.at >= found.at ? item : found),
    undefined,
  );
  if (best === undefined) return undefined;
  // Two records of one end (the bar that ran out, the snapshot that said how): the facts of both.
  return candidates
    .filter((item) => best.handle !== undefined && item.handle === best.handle)
    .reduce<RecentEnd>((merged, item) => ({ ...item, ...merged }), best);
}

function failuresOf(connection: ConnectionFacts | undefined): number {
  const value = connection?.failures;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * The mode of the band at `now` (epoch milliseconds, on the clock the bars were stamped with).
 * The first of the modes in the order above whose condition holds.
 */
export function bandMode(input: ModeInput, now: number): Mode {
  const { state, connection } = input;
  if (input.suppressed === true) return { kind: 'hidden', band: 'common', more: 0 };

  // The alarm outranks even a state that was never read: a server that is down at the start is the
  // very case in which no read ever succeeds.
  const failures = failuresOf(connection);
  const code = connection?.code;
  if ((code !== undefined && ALERT_CODES.includes(code)) || failures >= FAILURES_TO_ALERT) {
    return {
      kind: 'alert',
      band: 'common',
      more: 0,
      failures,
      ...(code !== undefined && ALERT_CODES.includes(code) ? { code } : {}),
      ...(typeof connection?.since === 'number' && Number.isFinite(connection.since)
        ? { since: connection.since }
        : {}),
    };
  }
  // A question that waits for the user is shown even before the first read: it needs no project.
  const asking = askingOperations(input);
  const decision = waiting(input, asking);
  if (state.isStale && decision === undefined) return { kind: 'hidden', band: 'common', more: 0 };

  // A test that waits for the user is the decision, not a second item behind it.
  const test = testGoing(input) && decision?.test !== true;
  const others = otherOperations(input, asking);
  // What goes on, each operation that asks and the test counted once; the band shows the first.
  const going = (decision?.count ?? 0) + (test ? 1 : 0) + others;
  const more = Math.max(0, going - 1);

  if (decision !== undefined) {
    return {
      kind: 'decision',
      band: 'active',
      more,
      ...(decision.text === undefined ? {} : { text: decision.text }),
    };
  }
  if (test) return { kind: 'test', band: 'active', more };
  if (others > 0) return { kind: 'operation', band: 'active', more };

  const ended = lastEnd(input, now);
  if (ended !== undefined) {
    return {
      kind: 'flash',
      band: 'active',
      more: 0,
      test: ended.test,
      at: ended.at,
      recent: ended,
      ...(ended.end === undefined ? {} : { end: ended.end }),
    };
  }
  // The phase the server counted decides; the hint is the word of a server that does not say one.
  const ready =
    state.phase !== undefined
      ? state.phase === 'work'
      : state.hint !== undefined && READY_HINTS.includes(state.hint);
  return ready
    ? { kind: 'idle', band: 'idle', more: 0 }
    : { kind: 'setup', band: 'setup', more: 0 };
}
