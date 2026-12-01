/**
 * Entry point of the LoadCraft mod, built into mod/register.js by `npm run build:mod` (from mcp/).
 *
 * The only file that may touch `$`. Claude Code reads the built file with a static analysis that
 * `claude plugin validate` repeats, so: every event name in `on(...)` is a string literal, `$` is
 * never stored, destructured or passed to a function from another file (except the `read` and
 * `update` helpers of `claude-code`), and the module uses no Node API or timer global.
 *
 * The mod keeps the session state in `$.state` (see state/reduce.ts). It changes nothing the model
 * sees: each hook returns what `next` returned.
 */

import { atom, read, update } from 'claude-code';

import { createPoller, POLL_MS } from './poll.js';
import { createGate, type Gate } from './state/reader.js';
import { runStartCall, withProgress, type ProgressEvent } from './series.js';
import {
  checksPassed,
  operationFailed,
  testEnded,
  type CheckMemory,
  type LoadEvent,
} from './events.js';
import { reduce } from './state/reduce.js';
import { isFromThisMod, parseDataBlock, shortToolName, toolSignal } from './state/signal.js';
import { hasBars, parseBars, parseEnded, withBars, type BarEnds } from './bars.js';
import { INITIAL_BARS, INITIAL_PROGRESS, INITIAL_STATE, type ModState } from './state/types.js';
import { isTerminal, parseSnapshot, type Notice, type OperationSnapshot } from './view/status.js';
import { supports } from './capabilities.js';
import { toLocale, type Locale } from './i18n.js';
import { bandRow, bandTree, statusLine, type Tree } from './view/band.js';
import { parseSelfCheck, type SelfCheckFacts } from './data/selfCheck.js';
import { projectFacts } from './data/facts.js';
import {
  outputText,
  resultKindOfTool,
  resultSelector,
  type ResultSelector,
} from './view/resultId.js';
import { plainOf, progressLine } from './view/bars.js';
import { drawResult, toolRow } from './view/results.js';
import { toElements, type Elements } from './view/tree.js';

import { consentPlan, decide, readFacts, settle, type Outcome } from './consent/decide.js';
import { CANCEL_TOOL, cancelQuestion, stopWords } from './consent/cancel.js';
import { EMPTY_LEDGER, consume, grant } from './consent/ledger.js';
import { QUESTION_HEADER } from './consent/texts.js';

/** The server as `/mcp` lists it; `$.mcp.call` takes this name, not the bare `loadcraft`. */
const SERVER = 'plugin:loadcraft:lc';

const session = atom({ plugin: 'loadcraft', key: 'session' }, INITIAL_STATE);
/** The live line of a running `run_start` call (series.ts): the call, its snapshot, its series. */
const progress = atom({ plugin: 'loadcraft', key: 'progress' }, INITIAL_PROGRESS);
/** The bars of the long operations in progress (bars.ts): what the band draws. */
const bars = atom({ plugin: 'loadcraft', key: 'bars' }, INITIAL_BARS);

/**
 * The parts of the mods API this module uses. The full declarations are the ones Claude Code
 * writes into the mod's `.claude-plugin/types/` when it loads the mod from a local folder.
 */
interface SessionStartInput {
  readonly cwd: string;
  readonly surface: string | null;
  readonly isInteractive: boolean;
}

interface ToolCallInput {
  readonly tool: string;
  /** The id of this call; the progress row of the call carries the same one. */
  readonly tool_use_id?: string;
}

/** The `ui.render` input of the band above the prompt (`RenderInputOf<'AbovePrompt', …>`). */
interface AbovePromptInput {
  readonly surface: string;
  readonly props: {
    readonly bodyColumns: number;
    readonly hasSurvey: boolean;
    readonly isCollapsed: boolean;
  };
}

interface Mods {
  readonly clock: {
    now(): Promise<number>;
    after(ms: number, run: () => Promise<void>): unknown;
    every(ms: number, run: () => Promise<void>): unknown;
  };
  readonly ui: {
    status(text: string | undefined): void;
    toast(text: string): void;
    /** A line of the transcript the user reads; the model never does. */
    log(text: string): void;
    notify(text: string): Promise<{ readonly isSent: boolean; readonly channel?: string }>;
    resolve(e: ToolUseRender | ToolResultRender | AbovePromptInput): Elements;
    invalidate(event: 'ui.render'): Promise<unknown>;
    ask(
      question: string,
      options: { readonly options: readonly string[]; readonly header: string },
    ): Promise<string>;
  };
  readonly mcp: {
    call(server: string, tool: string, args?: Record<string, unknown>): Promise<unknown>;
  };
  readonly command: {
    register(spec: {
      readonly name: string;
      readonly description: string;
      readonly immediate?: true;
    }): Promise<unknown>;
  };
}

// ---- Result drawing (MOD-07): types ---------------------------------------------------------------

/** The `ui.render` event of a tool call's row, with the props the row reads. */
interface ToolUseRender {
  readonly component: 'ToolUse';
  readonly surface: string;
  readonly props: {
    readonly tool: string;
    readonly isRunning: boolean;
    readonly isErrored: boolean;
    readonly isExpanded?: boolean;
  };
}

/** The `ui.render` event of the block under a tool row: the result as the model read it. */
interface ToolResultRender {
  readonly component: 'ToolResult';
  readonly surface: string;
  readonly viewport?: { readonly columns: number };
  readonly props: {
    readonly tool_use_id: string;
    readonly tool: string;
    readonly output: unknown;
    readonly isErrored: boolean;
    readonly isExpanded?: boolean;
    /** The rows of the block the viewport shows; `null` while it is drawn outside the viewport. */
    readonly onScreen?: unknown;
  };
}

/** What the mod knows about the data of one result block, by `tool_use_id`. */
type ResultEntry =
  | { readonly state: 'pending' }
  | { readonly state: 'none' }
  | { readonly state: 'ready'; readonly data: unknown };

/** The data reads of result blocks: what is known, and what waits for the gate. */
interface ResultReads {
  readonly entries: Map<string, ResultEntry>;
  readonly jobs: { readonly key: string; readonly selector: ResultSelector }[];
  /** A retry is already set for the reads that found the gate busy. */
  retrying: boolean;
  /** Retries made since a read last got the gate. */
  attempts: number;
}

/** Result blocks remembered at most; the oldest is forgotten first. */
const MAX_RESULTS = 200;
/**
 * A read that found the gate busy tries again after this long, at most `RESULT_RETRIES` times (the
 * gate offers no way to be told when it frees, apart from the status read it queues); then the
 * blocks that wait keep Claude Code's own drawing.
 */
const RESULT_RETRY_MS = 500;
const RESULT_RETRIES = 20;
/**
 * Result blocks waiting for their read at most. Blocks that come faster than the reads (a resumed
 * session draws many at once where the surface does not say what is on screen) push the oldest out,
 * and a block pushed out keeps Claude Code's own drawing: a burst costs the server a few reads.
 */
const MAX_PENDING_READS = 8;
const DEFAULT_WIDTH = 77;

/** `origin` is who raised the dispatch (`{ plugin, tier }`); the engine for a call of the model. */
type Next<E> = ((e: E) => Promise<unknown>) & { readonly origin?: unknown };
type Hook<E> = ($: Mods, e: E, next: Next<E>) => Promise<unknown>;

interface On {
  (event: 'session.start', hook: Hook<SessionStartInput>): unknown;
  (
    event: 'tool.call',
    matcher: { readonly tool: RegExp },
    hook: Hook<ToolCallInput>,
  ): { catch(handler: Hook<ToolCallInput>): unknown };
  (
    event: 'ui.render',
    matcher: { readonly component: 'AbovePrompt' },
    hook: Hook<AbovePromptInput>,
  ): unknown;
  (
    event: 'ui.render',
    matcher: { readonly component: 'ToolUse' },
    hook: Hook<ToolUseRender>,
  ): unknown;
  (
    event: 'ui.render',
    matcher: { readonly component: 'ToolResult' },
    hook: Hook<ToolResultRender>,
  ): unknown;
  (event: 'command.run', matcher: { readonly command: string }, hook: Hook<object>): unknown;
}

/** What the status line of VS Code needs to remember between two state writes. */
interface StatusMemory {
  /** The line last given to `$.ui.status`, so that an unchanged state does not set it again. */
  shown: string | undefined;
}

/**
 * VS Code has no band: there the step goes to the status line, set when the line changed. The gate
 * (`gate.onStateChange`) hands it every state that was written; the listener is registered in
 * `session.start` on VS Code only. Declared at the top of the file because Claude Code's analysis
 * lets `$` go only to such a function.
 */
function showStatus($: Mods, state: ModState, locale: Locale, memory: StatusMemory): void {
  try {
    const line = statusLine(state, locale);
    if (line === memory.shown) return;
    memory.shown = line;
    $.ui.status(line);
  } catch {
    // The status line stays as it was; the state is written either way.
  }
}

// ---- Consent: the types of the consent hook (the decision itself is in consent/) --------------

/** A call of a guarded tool: its name and its arguments, which the hook never changes. */
interface ConsentCall {
  readonly tool: string;
  readonly [argument: string]: unknown;
}

interface ConsentMods {
  readonly clock: { now(): Promise<number> };
  readonly mcp: {
    call(server: string, tool: string, args?: Record<string, unknown>): Promise<unknown>;
  };
  readonly ui: {
    ask(
      question: string,
      options: { readonly options: readonly string[]; readonly header: string },
    ): Promise<string>;
  };
  readonly session: { surfaces(): Promise<readonly string[]> };
}

type ConsentHook = ($: ConsentMods, e: ConsentCall, next: Next<ConsentCall>) => Promise<unknown>;

/** What `on` returns: `.catch` answers in place of a hook that failed. */
interface Registration<H> {
  catch(handler: H): unknown;
}

interface On {
  (
    event: 'tool.call',
    matcher: { readonly tool: readonly string[] },
    hook: ConsentHook,
  ): Registration<ConsentHook>;
}

const FROM_PANEL_DENIAL = 'from_panel is set only by the LoadCraft panel; call again without it.';

/** What the user agreed to; one use, ten minutes (consent/ledger.ts). */
const consent = atom({ plugin: 'loadcraft', key: 'consent' }, EMPTY_LEDGER);

// ---- End of the consent types -------------------------------------------------------------------

/**
 * Changes the session state the way `change` says, when it changes anything, and lets the listeners
 * of the gate know (`gate.onStateChange`). Every write of the state goes through here.
 */
async function write($: Mods, gate: Gate, change: (state: ModState) => ModState): Promise<void> {
  const known = await read($, session);
  if (change(known) === known) return;
  const next = await update($, session, change);
  gate.changed(next);
}

/**
 * Changes the progress of the live line of a running test (series.ts), when it changes anything;
 * the row that reads it is drawn again after the write. It never throws: the line is a nicety, and
 * a failure here must not reach the call or the poll. Declared at the top level because it takes `$`.
 */
async function noteProgress($: Mods, event: ProgressEvent): Promise<void> {
  try {
    const known = await read($, progress);
    if (withProgress(known, event) === known) return;
    await update($, progress, (current) => withProgress(current, event));
  } catch {
    // The row keeps what it showed.
  }
}

/**
 * Reads the bars of the operations in progress: `process_get_status` with `progress` answers from the
 * state file of the plugin and asks the backend nothing, so it does not wait for the gate. It
 * never throws; a failed read leaves the bars as they were (only the finished ones run out).
 * Declared at the top level because it takes `$`.
 */
async function readBars($: Mods, telling: Telling, locale: Locale): Promise<void> {
  let rows: ReturnType<typeof parseBars>;
  let ends: BarEnds = {};
  // The same answer carries the newest self-check view.
  let check: SelfCheckFacts | 'failed' | undefined;
  try {
    const data = parseDataBlock(
      await $.mcp.call(SERVER, 'process_get_status', {
        format: 'data',
        progress: true,
        from_panel: true,
      }),
    );
    rows = parseBars(data);
    ends = parseEnded(data);
    check = rows === undefined ? 'failed' : parseSelfCheck(data);
  } catch {
    rows = undefined;
    check = 'failed';
  }
  await storeBars($, rows, ends);
  await announceFailures($, telling, locale);
  noteCheck($, telling, locale, check);
}

/**
 * Tells the self-checks of a view that passed since the last view (one line each, never twice). A view
 * the read could not make, or one with nothing to say, changes nothing. Never throws.
 */
function noteCheck(
  $: Mods,
  telling: Telling,
  locale: Locale,
  check: SelfCheckFacts | 'failed' | undefined,
): void {
  if (check === undefined || check === 'failed') return;
  try {
    const { events, memory } = checksPassed(telling.checks, check, locale);
    telling.checks = memory;
    for (const event of events) tell($, telling, event);
  } catch {
    // Nothing is told this time.
  }
}

/**
 * Tells the operations whose bar ran out as failed (a test says its own end, from its snapshot). Never throws.
 */
async function announceFailures($: Mods, telling: Telling, locale: Locale): Promise<void> {
  try {
    const { finished } = await read($, bars);
    for (const { row, end } of finished) {
      if (row.kind === 'test_run' || row.tool === 'run_start') continue;
      tell($, telling, operationFailed(row, end, locale));
    }
  } catch {
    // Nothing is told this time.
  }
}

/**
 * Puts what a read of the bars found into the atom (`undefined`: the read failed, or none was made;
 * only the finished bars run out). The one place that writes `bars`. Never throws.
 */
async function storeBars(
  $: Mods,
  rows: ReturnType<typeof parseBars>,
  ends: BarEnds = {},
): Promise<void> {
  try {
    const now = await $.clock.now();
    const known = await read($, bars);
    if (withBars(known, rows, now, ends) !== known) {
      await update($, bars, (current) => withBars(current, rows, now, ends));
    }
  } catch {
    // The bars stay as they were.
  }
}

/** What a read of the bars needs to remember: one at a time, and the tick. */
interface BarsRead {
  running: boolean;
  tick: number;
}

/** One read of the bars at a time: a read asked for while another runs is not made. */
async function refreshBars(
  $: Mods,
  reading: BarsRead,
  telling: Telling,
  locale: Locale,
): Promise<void> {
  if (reading.running) return;
  reading.running = true;
  try {
    await readBars($, telling, locale);
  } finally {
    reading.running = false;
  }
}

/**
 * A background read of the status through the gate (state/reader.ts): refused while one runs, then
 * queued; the answer is put on top of what the calls since it began said. Declared here, at the top
 * level, because it takes `$`: the poll and the tool hook both start it.
 */
function readStatus($: Mods, gate: Gate, at: number): void {
  const ticket = gate.begin(at, true);
  if (ticket === undefined) return;
  $.clock.after(0, async () => {
    try {
      const data = parseDataBlock(
        await $.mcp.call(SERVER, 'process_get_status', { format: 'data', from_panel: true }),
      );
      // An answer of a read that stopped counting (it ran past the stale limit and another took its
      // place) has not seen the calls since, so it is dropped.
      if (data === undefined || !gate.isCurrent(ticket)) return;
      const done = await $.clock.now();
      // While a `run_start` call waits, its test is the operation to follow.
      const { call } = await read($, progress);
      const facts = {
        kind: 'status',
        data,
        ...(call === undefined ? {} : { prefer: 'test_run' }),
      } as const;
      // The picture first, then the calls that came after it was asked for, on top of it:
      // nothing a call said is taken back, and a busy session still gets fresh facts.
      const merge = (state: ModState): ModState =>
        ticket.signals.reduce(
          (next, { signal, at: calledAt }) => reduce(next, signal, calledAt),
          reduce(state, facts, done),
        );
      await write($, gate, merge);
    } catch {
      // The state stays as it was.
    } finally {
      if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    }
  });
}

/**
 * The data of the next result block that waits for it, read through the gate (state/reader.ts), so
 * a result read never runs beside a status read or the poll: when the gate is busy the read tries
 * again shortly. The server gives the data the view of the result is made from through the channel
 * meant for the mod (`process_get_status` with `result`); the answer is kept by `tool_use_id` and the
 * blocks are drawn again. Declared here, at the top level, because it takes `$`.
 */
function readResults($: Mods, gate: Gate, reads: ResultReads, at: number): void {
  if (reads.jobs.length === 0) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) {
    if (reads.attempts >= RESULT_RETRIES) {
      for (const waiting of reads.jobs.splice(0)) reads.entries.set(waiting.key, { state: 'none' });
      reads.attempts = 0;
      return;
    }
    if (!reads.retrying) {
      reads.retrying = true;
      reads.attempts += 1;
      $.clock.after(RESULT_RETRY_MS, async () => {
        reads.retrying = false;
        readResults($, gate, reads, await $.clock.now());
      });
    }
    return;
  }
  reads.attempts = 0;
  const job = reads.jobs.shift();
  if (job === undefined) {
    gate.end(ticket);
    return;
  }
  $.clock.after(0, async () => {
    try {
      const data = parseDataBlock(
        await $.mcp.call(SERVER, 'process_get_status', {
          format: 'data',
          from_panel: true,
          result: job.selector,
        }),
      );
      reads.entries.set(job.key, data === undefined ? { state: 'none' } : { state: 'ready', data });
      if (data !== undefined) await $.ui.invalidate('ui.render');
    } catch {
      reads.entries.set(job.key, { state: 'none' });
    } finally {
      const queued = gate.end(ticket);
      const now = await $.clock.now();
      // A status read that was refused while this one ran takes its place first.
      if (queued) readStatus($, gate, now);
      readResults($, gate, reads, now);
    }
  });
}

// ---- What the mod tells (events.ts) -------------------------------------------------------------
// Declared at the top level, because they take `$`.

/** What the mod remembers of what it told, and what decides whether a toast is due as well. */
interface Telling {
  /** Keys of the events told, the oldest first: an event is told once. */
  readonly told: Set<string>;
  /** What was last seen of each scenario of the self-check view. */
  checks: CheckMemory;
  /** The surface of the session; VS Code has no band, so a toast is due there. */
  surface: string | null | undefined;
  /** The band is collapsed: it shows nothing, so a toast is due. */
  collapsed: boolean;
}

/** Events remembered as told at most. */
const MAX_TOLD = 100;

/**
 * Tells an event: one line in the transcript (never in what the model reads), and a toast only where
 * nothing else shows it, in VS Code and under a collapsed band. Never throws.
 */
function tell($: Mods, telling: Telling, event: LoadEvent | undefined): void {
  if (event === undefined || telling.told.has(event.key)) return;
  telling.told.add(event.key);
  if (telling.told.size > MAX_TOLD) {
    const [oldest] = telling.told;
    if (oldest !== undefined) telling.told.delete(oldest);
  }
  try {
    $.ui.log(event.line);
  } catch {
    // The transcript is not written; the toast below may still say it.
  }
  if (telling.surface !== 'vscode' && !telling.collapsed) return;
  try {
    $.ui.toast(event.toast);
  } catch {
    // Nothing shows the toast.
  }
}

/**
 * The end of the test `snapshot` says is over. The verdict of its SLA is the one the status lists for the run
 * (a read-only status call, never the report); a status that does not list the run yet gives no verdict.
 */
async function announceEnd(
  $: Mods,
  telling: Telling,
  locale: Locale,
  snapshot: OperationSnapshot,
): Promise<void> {
  try {
    if (snapshot.kind !== 'test_run' || telling.told.has(`end:${snapshot.operation}`)) return;
    let verdict: string | undefined;
    if (snapshot.phase === 'completed' && snapshot.run !== undefined) {
      try {
        const data = parseDataBlock(
          await $.mcp.call(SERVER, 'process_get_status', { format: 'data', from_panel: true }),
        );
        verdict = projectFacts(data)?.runs.find((run) => run.handle === snapshot.run)?.verdict;
      } catch {
        verdict = undefined;
      }
    }
    tell($, telling, testEnded(snapshot, verdict, locale));
  } catch {
    // Nothing is told this time.
  }
}

/** How often the end of a test is looked for when the gate is busy, and how many times. */
const END_RETRY_MS = 2_000;
const END_RETRIES = 5;

/**
 * A `run_start` call returned: the test it waited for may be over, and the poll no longer follows it
 * once the state let it go. One read of the operation, through the gate, tells its end.
 */
async function lookForEnd(
  $: Mods,
  gate: Gate,
  telling: Telling,
  locale: Locale,
  handle: string,
  attempt = 0,
): Promise<void> {
  try {
    const at = await $.clock.now();
    const ticket = gate.begin(at, false);
    if (ticket === undefined) {
      if (attempt < END_RETRIES) {
        $.clock.after(END_RETRY_MS, () =>
          lookForEnd($, gate, telling, locale, handle, attempt + 1),
        );
      }
      return;
    }
    try {
      const seen = parseSnapshot(
        parseDataBlock(
          await $.mcp.call(SERVER, 'process_get_status', {
            format: 'data',
            from_panel: true,
            operation: handle,
          }),
        ),
      );
      if (seen !== undefined && seen.operation === handle && isTerminal(seen)) {
        await announceEnd($, telling, locale, seen);
      }
    } finally {
      if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    }
  } catch {
    // Nothing is told this time.
  }
}

// ---- Stopping a test (/loadcraft-stop) --------------------------------------------------------------

/** The tests a question about stopping is open for: a second command while one is open does nothing. */
const asking = new Set<string>();

/** The test in progress, as the poll last read it; else one read of the operation the state names. */
async function currentTest($: Mods): Promise<OperationSnapshot | undefined> {
  try {
    const { snapshot } = await read($, progress);
    if (snapshot !== undefined && snapshot.kind === 'test_run' && !isTerminal(snapshot)) {
      return snapshot;
    }
    const { operation } = await read($, session);
    if (operation?.kind !== 'test_run') return undefined;
    const seen = parseSnapshot(
      parseDataBlock(
        await $.mcp.call(SERVER, 'process_get_status', {
          format: 'data',
          from_panel: true,
          operation: operation.handle,
        }),
      ),
    );
    return seen !== undefined && seen.kind === 'test_run' && !isTerminal(seen) ? seen : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `/loadcraft-stop`: the consent of the cancel call (consent/decide.ts) with the numbers of the last
 * reading, then the one `process_cancel` call the mod makes. A no, a closed dialog and an error do
 * nothing. The call is the mod's own, which Claude Code does not show to the mod's own `tool.call`
 * hooks, so the question is the only one the user gets. Without a test in progress: a toast, no question.
 */
async function stopTest($: Mods, gate: Gate, locale: Locale): Promise<void> {
  const snapshot = await currentTest($);
  if (snapshot === undefined) {
    try {
      $.ui.toast(stopWords(locale).none);
    } catch {
      // Nothing shows the toast.
    }
    return;
  }
  if (asking.has(snapshot.operation)) return;
  asking.add(snapshot.operation);
  try {
    await askToStop($, gate, locale, snapshot);
  } finally {
    asking.delete(snapshot.operation);
  }
}

async function askToStop(
  $: Mods,
  gate: Gate,
  locale: Locale,
  snapshot: OperationSnapshot,
): Promise<void> {
  const question = cancelQuestion(snapshot, locale);
  if (question === undefined) return;
  let answer: string;
  try {
    answer = await $.ui.ask(question.text, {
      options: question.options,
      header: QUESTION_HEADER,
    });
  } catch {
    return;
  }
  if (settle(question, { answer }) !== 'allow') return;
  try {
    await $.mcp.call(SERVER, CANCEL_TOOL, {
      operation: snapshot.operation,
      from_panel: true,
    });
  } catch {
    // The test goes on; the poll shows what the server says.
  }
  readStatus($, gate, await $.clock.now());
}

export function register(on: On, options?: Readonly<Record<string, unknown>>): void {
  // Per registration, not per module: a load (and a test) starts from nothing.
  // For the step band and the poll. Only `locale` is read from the options: the rest holds the API token.
  const locale = toLocale(options?.['locale']);
  const status: StatusMemory = { shown: undefined };

  /** Every background read of the server goes through this gate: one at a time. */
  const gate = createGate();
  const reads: ResultReads = {
    entries: new Map(),
    jobs: [],
    retrying: false,
    attempts: 0,
  };

  // Status line of the operation in progress and notices of its end: what to read, draw and say is
  // decided by the poller (poll.ts, pure); the timer in the session.start hook below does it.
  const poller = createPoller(locale);
  /** `session.start` fires once per load; a second one in the same load starts nothing again. */
  let started = false;
  /** The LoadCraft calls of the model that have not returned: `tool_use_id` → short tool name. */
  const openCalls = new Map<string, string>();
  const barsRead: BarsRead = { running: false, tick: 0 };
  const telling: Telling = {
    told: new Set(),
    checks: new Map(),
    surface: undefined,
    collapsed: false,
  };

  on('session.start', async ($, e, next) => {
    if (started) return next(e);
    started = true;
    telling.surface = e.surface;
    // VS Code has no band: the step goes to the status line, after every state that was written.
    if (e.surface === 'vscode') gate.onStateChange((state) => showStatus($, state, locale, status));
    // ---- status line poll ----
    // Starts with the session and stays; a tick with no operation in the state does nothing. It
    // runs in the background: it holds no hook and never touches the result of a tool.
    $.clock.every(POLL_MS, async () => {
      try {
        const state = await read($, session);
        const now = await $.clock.now();
        const plan = poller.tick(state.operation?.handle, gate.busy(now));
        const { call: open } = await read($, progress);
        // A `run_start` call that holds knows no operation yet (its handle comes with its result),
        // but the server lists the test from its start: the status read, through the gate, finds it.
        if (state.operation === undefined && open !== undefined && !gate.busy(now)) {
          readStatus($, gate, now);
        }
        // The end of a test and the failure of an operation are told by `events.ts`, not here.
        const notices: Notice[] = plan.notice === undefined ? [] : [plan.notice];
        let line = plan.line;
        const handle = plan.read;
        const ticket = handle === undefined ? undefined : gate.begin(now, false);
        if (handle !== undefined && ticket !== undefined) {
          try {
            let data: unknown;
            try {
              data = parseDataBlock(
                await $.mcp.call(SERVER, 'process_get_status', {
                  format: 'data',
                  from_panel: true,
                  operation: handle,
                }),
              );
            } catch {
              data = undefined;
            }
            const outcome = poller.settle(handle, data, gate.calls());
            // A self-check no call follows: its snapshot carries the view read now (best effort).
            noteCheck($, telling, locale, parseSelfCheck(data));
            if (outcome.notice !== undefined) notices.push(outcome.notice);
            if (outcome.line !== undefined) line = outcome.line;
            const at = await $.clock.now();
            // Only the operation the read was about, and only while this read still counts: a
            // newer operation or read is not touched by an older answer.
            if (gate.isCurrent(ticket)) {
              const seen = outcome.snapshot;
              let applied = false;
              await write($, gate, (known) => {
                if (outcome.lost !== undefined) {
                  applied = true;
                  return reduce(known, { kind: 'lost', handle: outcome.lost }, at);
                }
                // Only the operation the read was about: an older answer does not bring back an
                // operation that is over, nor replace a newer one.
                if (seen === undefined || known.operation?.handle !== handle) {
                  return known;
                }
                applied = true;
                const facts = { kind: 'operation', data: seen } as const;
                // The snapshot first, then the calls that came after the read began, on top of it:
                // the same rule as for the status read (see `readStatus`).
                return ticket.signals.reduce(
                  (next, { signal, at: calledAt }) => reduce(next, signal, calledAt),
                  reduce(known, facts, at),
                );
              });
              // The line of the test takes the snapshot too (a series of its numbers).
              if (applied) {
                await noteProgress(
                  $,
                  outcome.lost !== undefined || seen === undefined
                    ? { kind: 'end' }
                    : { kind: 'snapshot', snapshot: seen },
                );
              }
              if (applied && seen !== undefined && isTerminal(seen)) {
                await announceEnd($, telling, locale, seen);
              }
            }
          } finally {
            if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
          }
        }
        if (line !== undefined) $.ui.status(line === null ? undefined : line);
        for (const told of notices) {
          // Only what asks for the user, or says the mod lost track of an operation.
          if (told.kind === 'done' || told.kind === 'failed') continue;
          const sent = await $.ui.notify(told.text).catch(() => undefined);
          // No channel that shows the text (none, or a bell): the toast says it.
          if (!sent?.isSent || sent.channel === 'terminal_bell') {
            $.ui.toast(told.text);
          }
        }
      } catch {
        // Nothing to show this time; the next tick tries again.
      }
    });
    // ---- end of the status line poll ----
    // ---- bars of the operations in progress ----
    // Once a second while anything is on screen or a call waits: every other tick reads the list
    // (the state file of the plugin, no backend), every tick draws the clock and the moving block
    // again and lets finished bars run out. A tick with nothing to show does nothing.
    $.clock.every(1000, async () => {
      try {
        const known = await read($, bars);
        const testing = (await read($, progress)).snapshot !== undefined;
        const active =
          openCalls.size > 0 ||
          hasBars(known) ||
          testing ||
          (await read($, session)).operation !== undefined;
        if (!active) return;
        barsRead.tick += 1;
        if (barsRead.tick % 2 === 0) {
          await refreshBars($, barsRead, telling, locale);
        } else {
          await storeBars($, undefined, {});
        }
        if (hasBars(await read($, bars)) || (await read($, progress)).snapshot !== undefined) {
          await $.ui.invalidate('ui.render');
        }
      } catch {
        // Nothing to draw this time; the next tick tries again.
      }
    });
    // ---- end of the bars ----
    // ---- /loadcraft-stop: the one command of the mod ----
    try {
      await $.command.register({
        name: 'loadcraft-stop',
        description: stopWords(locale).description,
        // It works while the model waits for the test too.
        immediate: true,
      });
    } catch {
      // A name that is taken does not spoil the rest of the hook.
    }
    return next(e);
  });

  // ---- Consent before a tool with an effect outside the editor ----------------------------------
  // Registered before the state hook, so it runs first: a refused call never reaches the tool, nor
  // the state. The hook reads the facts through the channel meant for the mod, asks the user when
  // the facts call for it, and then either refuses the call (`{ deny }`, which the model reads as
  // the result) or passes it on as it came. It changes no argument and approves nothing for Claude
  // Code, whose own permission check still runs inside `next`. Whenever the facts are missing, or
  // nobody can answer, or the hook itself fails before `next` (`.catch`), the call goes on and the
  // server's own guard (`confirm_protected`) holds. `run_start` is not guarded here: its own question asks the
  // person in the window of the client (a second question would be a double dialog).
  on(
    'tool.call',
    {
      tool: [
        'mcp__plugin_loadcraft_lc__data_create_accounts',
        'mcp__plugin_loadcraft_lc__flows_describe_journeys',
        'mcp__plugin_loadcraft_lc__process_cancel',
      ],
    },
    async ($, e, next) => {
      // `process_cancel` also takes `from_panel` (the Stop button); a call of the model never may
      if (shortToolName(e.tool) === 'process_cancel' && e['from_panel'] !== undefined) {
        return { deny: FROM_PANEL_DENIAL };
      }
      const plan = consentPlan(shortToolName(e.tool), e);
      if (plan === undefined) return next(e);
      let data: unknown;
      if (plan.read !== undefined) {
        try {
          data = parseDataBlock(
            await $.mcp.call(SERVER, 'process_get_status', { ...plan.read, from_panel: true }),
          );
        } catch {
          data = undefined;
        }
      }
      const facts = readFacts(plan, data);
      if (facts === undefined) return next(e);
      const now = await $.clock.now();
      const decision = decide(facts, await read($, consent), now, locale);
      if ('pass' in decision) {
        const used = decision.consume;
        if (used !== undefined) {
          await update($, consent, (l) => consume(l, used.tool, used.key, now));
        }
        return next(e);
      }
      const question = decision.ask;
      let outcome: Outcome;
      try {
        const answer = await $.ui.ask(question.text, {
          options: question.options,
          header: QUESTION_HEADER,
        });
        outcome = { answer };
      } catch {
        // Closed, "Chat about this", or nobody to ask at all. When even who could answer cannot be
        // read, the user may have closed the question: that is a no, never a pass.
        let surfaces: number;
        try {
          surfaces = (await $.session.surfaces()).length;
        } catch {
          surfaces = 1;
        }
        outcome = { dismissed: true, surfaces };
      }
      const verdict = settle(question, outcome);
      if (verdict === 'deny') return { deny: question.denial };
      if (verdict === 'allow' && question.remember) {
        const at = await $.clock.now();
        await update($, consent, (l) => grant(l, question.tool, question.key, at));
      }
      return next(e);
    },
  ).catch(($, e, next) => next(e));
  // ---- End of consent ---------------------------------------------------------------------------

  // `/loadcraft-stop` asks the user and then stops the test in progress; nothing else opens a question
  // about it (`stopTest`). It says nothing to Claude: the model learns of the end from `process_wait`.
  on('command.run', { command: 'loadcraft-stop' }, async ($) => {
    try {
      await stopTest($, gate, locale);
    } catch {
      // The test goes on.
    }
    return {};
  });

  // `from_panel` marks a call as the panel's: the server writes no entry for such a read and signs
  // such a write 'panel'. Only the mod sets it, through `$.mcp.call`, which these hooks never see; a
  // call of the model that carries it is refused (here for `process_get_status`, in the consent hook for `process_cancel`).
  on(
    'tool.call',
    {
      tool: ['mcp__plugin_loadcraft_lc__process_get_status'],
    },
    async ($, e, next) => {
      if (e['from_panel'] !== undefined) return { deny: FROM_PANEL_DENIAL };
      return next(e);
    },
  ).catch(($, e, next) => next(e));

  // A call of a LoadCraft tool says that something may have changed. The hook notes which tool it
  // was and returns at once. The facts come from the server through the channel meant for the mod
  // (the model never reads that answer), read in the background: a slow server never holds the
  // result back, and at most one read runs at a time. A call that arrives meanwhile is
  // kept, and put on top of the answer of that read when it comes (so the answer cannot undo what
  // the call said), and exactly one more read follows. Whatever goes wrong here, the model gets the result
  // it would have had.
  on('tool.call', { tool: /^mcp__plugin_loadcraft_lc__/ }, async ($, e, next) => {
    // `run_start` holds until the test ends or its wait runs out, so its call is noted before it
    // goes on: the series of its test starts with it, and the end of the test is looked for when it returns.
    const own = isFromThisMod(next.origin);
    const running = own ? undefined : runStartCall(e.tool, e.tool_use_id);
    if (running !== undefined) await noteProgress($, { kind: 'open', call: running });
    // A call that waits keeps the bars read once a second, even before the server lists its bar.
    const waiting = !own && typeof e.tool_use_id === 'string' ? e.tool_use_id : undefined;
    const toolName = shortToolName(e.tool);
    if (waiting !== undefined && toolName !== undefined) openCalls.set(waiting, toolName);
    let result: unknown;
    try {
      result = await next(e);
    } finally {
      if (running !== undefined) {
        await noteProgress($, { kind: 'close', call: running });
        // The call returns when the test ends or its wait runs out: tell the end when it is the first.
        try {
          const { snapshot } = await read($, progress);
          if (snapshot !== undefined && snapshot.kind === 'test_run') {
            const handle = snapshot.operation;
            $.clock.after(0, () => lookForEnd($, gate, telling, locale, handle));
          }
        } catch {
          // The poll tells it when it reads the end.
        }
      }
      if (waiting !== undefined) {
        openCalls.delete(waiting);
        // The call is over: a bar on screen is read again, so that a finished one is told at once.
        try {
          if (hasBars(await read($, bars))) {
            $.clock.after(0, () => refreshBars($, barsRead, telling, locale));
          }
        } catch {
          // The timer reads them in a moment.
        }
      }
    }
    // A call raised by this mod's own `$` (a consent hook reading the status) is not the model's.
    if (isFromThisMod(next.origin)) return result;
    try {
      const signal = toolSignal(e.tool, result);
      if (signal === undefined) return result;
      const now = await $.clock.now();
      // A read in flight will answer with a picture older than this call: it replays the call.
      gate.note(signal, now);
      // `reduce` hands back the same object when the call changes nothing: then nothing is written.
      const current = await read($, session);
      await write($, gate, (state) => reduce(state, signal, now));
      // The answer of a status call the model made is not read again while the state is fresh
      // (after /clear or /resume it is not, and the read refills it) and no read is running.
      if (signal.kind === 'tool' && signal.tool === 'process_get_status' && !current.isStale) {
        if (!gate.busy(now)) return result;
      }
      readStatus($, gate, now);
    } catch {
      // The state stays as it was; see above.
    }
    return result;
  }).catch(($, e, next) => next(e));

  // --- The step band above the prompt (logic in view/band.ts) ---
  // The band is one row above the prompt, drawn from the session state. Where nothing is known, on
  // a surface without a band, or while a survey holds the band, the hook passes the event on.
  // What the hooks below drew goes into our Box (see `bandRow`).
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    let tree: ReturnType<typeof bandTree>;
    let lines: Tree[] = [];
    // A collapsed band shows nothing: what the mod tells then is also a toast (`tell`).
    telling.collapsed = e.props.isCollapsed === true;
    try {
      const drawn = supports(e.surface, 'AbovePrompt') && !e.props.hasSurvey;
      tree = drawn ? bandTree(await read($, session), locale, e.props.bodyColumns) : undefined;
      // One row of progress under the step row: the test that runs, else the newest operation.
      if (drawn) {
        const shown = await read($, bars);
        const { snapshot } = await read($, progress);
        const now = await $.clock.now();
        const row = progressLine(shown, snapshot, { locale, now, width: e.props.bodyColumns });
        lines = row === undefined ? [] : [plainOf(row)];
      }
    } catch {
      tree = undefined;
      lines = [];
    }
    const beneath = await next(e);
    return tree === undefined && lines.length === 0 ? beneath : bandRow(tree, beneath, lines);
  });

  // ---- Result drawing (MOD-07) ------------------------------------------------------------------
  // Only what the user sees changes; the result the model reads is not touched (no `tool.call` hook
  // here). A LoadCraft tool call is drawn as `LoadCraft · <tool>` instead of the long name with the
  // plugin prefix; the full view (ctrl+o) keeps Claude Code's own row.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    try {
      const row = toolRow(e.props.tool, {
        surface: e.surface,
        isRunning: e.props.isRunning,
        isErrored: e.props.isErrored,
        isExpanded: e.props.isExpanded === true,
      });
      if (row === undefined) return next(e);
      return toElements($.ui.resolve(e), row);
    } catch {
      return next(e);
    }
  });

  // The block under a tool row: a report, a diagnosis or a flow is drawn from the data the server
  // gives for it, read once in the background after the first drawing, through the gate; the first
  // drawing, a result the server has no data for, an error, the full view and any failure are
  // Claude Code's own block.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    try {
      const named = resultKindOfTool(e.props.tool);
      if (
        named === undefined ||
        e.props.isErrored ||
        e.props.isExpanded === true ||
        !supports(e.surface, 'ToolResult')
      ) {
        return next(e);
      }
      const key = e.props.tool_use_id;
      const entry = reads.entries.get(key);
      // A block drawn outside the viewport is read when it scrolls into view (it is drawn again).
      if (entry === undefined && e.props.onScreen === null) return next(e);
      if (entry === undefined) {
        const selector = resultSelector(named.kind, outputText(e.props.output));
        reads.entries.set(key, {
          state: selector === undefined ? 'none' : 'pending',
        });
        if (reads.entries.size > MAX_RESULTS) {
          for (const old of reads.entries.keys()) {
            reads.entries.delete(old);
            break;
          }
        }
        if (selector !== undefined) {
          if (reads.jobs.length >= MAX_PENDING_READS) {
            const dropped = reads.jobs.shift();
            if (dropped !== undefined) reads.entries.set(dropped.key, { state: 'none' });
          }
          reads.jobs.push({ key, selector });
          readResults($, gate, reads, await $.clock.now());
        }
        return next(e);
      }
      if (entry.state !== 'ready') return next(e);
      const width = Math.min(200, Math.max(40, e.viewport?.columns ?? DEFAULT_WIDTH));
      const tree = drawResult(named.tool, entry.data, {
        locale,
        width,
        surface: e.surface,
      });
      if (tree === undefined) return next(e);
      return toElements($.ui.resolve(e), tree);
    } catch {
      return next(e);
    }
  });
}
