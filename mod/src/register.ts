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

import { FROM_PANEL_DENIAL, fromPanelGuardFailed } from './fromPanel.js';
import { createPoller, openCallReadDue, POLL_MS, type OpenCallRead, type Poller } from './poll.js';
import { createGate, type Gate, type Ticket } from './state/reader.js';
import {
  STATUS_DEBOUNCE_MS,
  createWatchLoop,
  staleSections,
  statusCovered,
  wantsStatus,
  type WatchAnswer,
  type WatchLoop,
} from './watch.js';
import { runStartCall, withProgress, type ProgressEvent } from './series.js';
import {
  checksPassed,
  operationFailed,
  testEnded,
  type CheckMemory,
  type LoadEvent,
} from './events.js';
import {
  INITIAL_CONNECTION,
  afterRead,
  afterTool,
  connectionFacts,
  outcomeOfRead,
  type Connection,
  type ReadOutcome,
} from './state/connection.js';
import { reduce } from './state/reduce.js';
import { isFromThisMod, parseDataBlock, shortToolName, toolSignal } from './state/signal.js';
import { alertTree } from './band/alert.js';
import {
  canExpand,
  detailsTree,
  INITIAL_DETAILS,
  isExpanded,
  modeKey,
  toggleDetails,
  toggleLabel,
  type Details,
} from './band/details.js';
import { activeTree } from './band/active.js';
import { decisionTree } from './band/decision.js';
import { idleTree } from './band/idle.js';
import { bandMode, type ModeInput } from './band/mode.js';
import { canLink, contextTarget, linksPlan } from './band/links.js';
import { vscodeLine } from './band/vscode.js';
import { setupTree } from './band/setup.js';
import {
  hasBars,
  parseBars,
  parseEnded,
  recentOfSnapshot,
  withBars,
  withEnd,
  type BarEnds,
} from './bars.js';
import {
  INITIAL_BARS,
  INITIAL_PROGRESS,
  INITIAL_STATE,
  type ModBars,
  type ModProgress,
  type ModState,
  type RecentEnd,
} from './state/types.js';
import { isTerminal, parseSnapshot, type Notice, type OperationSnapshot } from './view/status.js';
import { supports } from './capabilities.js';
import { panelTexts, toLocale, type Locale } from './i18n.js';
import { FRAME_ROWS, bandRow, bandTree, linksRow, withPhrases, withToggle } from './view/band.js';
import { parseSelfCheck, type SelfCheckFacts } from './data/selfCheck.js';
import { readFailure } from './data/lists.js';
import { panelReadCall, type ReadArgs } from './data/reads.js';
import { fillNotice, fillPlan, type FillOutcome } from './panel/fill.js';
import { panelElements, type PaneElements } from './panel/elements.js';
import {
  EDITOR_TYPES,
  editEditor,
  editorPhrase,
  editorView,
  newEditor,
  setField,
  type EditorState,
  type FieldName,
} from './panel/profileEditor.js';
import { EMPTY_PANEL_DATA, loadedStale, type PanelData } from './panel/data.js';
import {
  ITEM_ID,
  PLACE_KEY,
  START,
  itemOf,
  moveToGroup,
  parsePlace,
  placeOf,
  samePlace,
  parseTarget,
  sectionOf,
  storedPlace,
  withItem,
  SECTIONS,
  blockColumns,
  type Group,
  type Place,
  type PanelTarget,
  type Section,
} from './panel/place.js';
import { parseRowKey, rowKey, shellTree, type Block, type EditorDraw } from './panel/shell.js';
import { landingOf } from './panel/ring.js';
import {
  EMPTY_MEMORY,
  failRead,
  keepRead,
  markStale as markMemoryStale,
  memoryNeedsRead,
  type MemoryKey,
  type ProjectMemory,
} from './panel/memory.js';
import { httpBlock, settingsBlock } from './panel/settings.js';
import {
  GROUP_NEEDS,
  SECTION_READ_ITEMS,
  datasetRead,
  endpointsRead,
  flowStepsRead,
  profileStepsRead,
  runCompareRead,
  savedDetailRead,
  slotsRead,
  type PanelRead,
} from './panel/reads.js';
import {
  EMPTY_DATASETS,
  datasetActionPhrase,
  datasetIdOf,
  datasetNeedsRead,
  datasetsBlock,
  failCells,
  failDataset,
  firstDatasetKey,
  keepCells,
  keepDataset,
  markCellsStale,
  markDatasetsStale,
  nextPage,
  parseDataset,
  type CellsMemory,
  type DatasetsMemory,
} from './panel/datasets.js';
import {
  EMPTY_SLOTS,
  failSlots,
  firstScenarioKey,
  keepSlots,
  markSlotsStale,
  parseSlots,
  scenarioActionPhrase,
  scenarioTargetOf,
  scenariosBlock,
  slotsNeedRead,
  type SlotsMemory,
} from './panel/scenarios.js';
import {
  EMPTY_STEPS,
  failSteps,
  firstFlowKey,
  flowActionPhrase,
  flowIdOf,
  flowsBlock,
  keepSteps,
  markStepsStale,
  parseSteps,
  stepsNeedRead,
  type StepsMemory,
} from './panel/flows.js';
import {
  EMPTY_PROFILE_STEPS,
  failProfileSteps,
  firstProfileKey,
  keepProfileSteps,
  markProfileStepsStale,
  parseProfileSteps,
  profileActionPhrase,
  profileFactOf,
  profileStepsNeedRead,
  profileTargetOf,
  profilesBlock,
  type ProfileStepsMemory,
} from './panel/profiles.js';
import {
  EMPTY_SAVED_DETAIL,
  failSavedDetail,
  firstSavedKey,
  keepSavedDetail,
  markSavedDetailStale,
  parseSavedDetail,
  savedActionPhrase,
  savedBlock,
  savedDetailNeedsRead,
  savedTargetOf,
  type SavedDetailMemory,
  type SavedExtras,
} from './panel/saved.js';
import {
  EMPTY_RUN_COMPARE,
  failRunCompare,
  firstRunKey,
  keepRunCompare,
  liveOf,
  markRunCompareStale,
  nameMapOf,
  noRunCompare,
  parseRunCompare,
  protectedOf,
  runActionPhrase,
  runCompareNeedsRead,
  runTargetOf,
  runsBlock,
  type LiveRun,
  type RunCompareMemory,
} from './panel/runs.js';
import { newRereadState, rereadStale, type RereadEnv, type RereadState } from './panel/reread.js';
import type { PanelAction } from './panel/tree.js';
import {
  actionPhrase,
  attentionCount,
  currentDocsId,
  docsBlock,
  envsBlock,
  firstKey,
  needsRead,
  type BodyContext,
} from './panel/project.js';
import { projectFacts } from './data/facts.js';
import {
  outputText,
  resultKindOfTool,
  resultSelector,
  type ResultSelector,
} from './view/resultId.js';
import { plainOf, progressLine } from './view/bars.js';
import { drawResult, toolRow } from './view/results.js';
import { toElements, isDict, type Elements } from './view/tree.js';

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
/** The connection to the server (state/connection.ts): the alarm codes and the failed reads in a row. */
const connection = atom({ plugin: 'loadcraft', key: 'connection' }, INITIAL_CONNECTION);
/** How many questions of the mod itself (consent, stop) wait for the user's answer. */
const ask = atom({ plugin: 'loadcraft', key: 'ask' }, { pending: 0 });
/** Whether the second row of the band is open, and in which mode (band/details.ts). */
const details = atom({ plugin: 'loadcraft', key: 'details' }, INITIAL_DETAILS);
/**
 * What the panel keeps of one section, a member per section id (panel/data.ts); in memory only. Used
 * for nothing but the state library's functions, with the `id` of the section added where it is read or
 * written (`readSection`, `notePanelData`).
 */
const panelData = { plugin: 'loadcraft', key: 'panelData' } as const;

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

/** The one element the band builds that is not a Box or a Text: the toggle of its second row. */
interface ButtonElement {
  Button(props: Record<string, unknown>): unknown;
}

/** Columns the toggle takes at the end of the first row: a space and one character. */
const TOGGLE_WIDTH = 2;

/** The `ui.render` input of the band above the prompt (`RenderInputOf<'AbovePrompt', …>`). */
interface AbovePromptInput {
  readonly surface: string;
  readonly props: {
    readonly bodyColumns: number;
    readonly hasSurvey: boolean;
    readonly isCollapsed: boolean;
    /** Rows the band may take; the second row needs two. */
    readonly maxRows?: number;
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
    resolve(
      e: ToolUseRender | ToolResultRender | AbovePromptInput | PaneRender,
    ): Elements & ButtonElement & PaneElements;
    invalidate(event: 'ui.render'): Promise<unknown>;
    open(pane: {
      readonly id: string;
      readonly title: string;
      readonly focus?: true;
      readonly closeOnEscape?: true;
      readonly rows?: number;
    }): Promise<unknown>;
    close(pane: { readonly id: string }): Promise<void>;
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
  /** Kept between sessions: the place in the panel and nothing else. */
  readonly store: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<unknown>;
  };
  /** The panel puts a phrase in the prompt box; it never sends one. */
  readonly prompt: {
    read(): Promise<{ readonly text: string }>;
    fill(input: { readonly text: string }): Promise<{ readonly isFilled: boolean }>;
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

/** The `ui.render` input of a pane; the mod answers only for its own (`requestId` is the id). */
interface PaneRender {
  readonly component: 'Pane';
  readonly requestId: string;
  readonly surface: string;
  readonly props: {
    readonly bodyColumns: number;
    readonly isFocused?: boolean;
    /** The window over the body: `bodyRows` is the room the pane gave, not the rows showing. */
    readonly scroll: { readonly offset: number; readonly bodyRows: number };
  };
}

/** The `ui.close` input of a pane: who closes it (`person`: Esc or the close mark, `plugin`: the panel itself). */
interface CloseInput {
  readonly id: string;
  readonly origin: { readonly kind: string };
}

/** The `ui.focus` input of the pane: the ring is about to land on `element` (absent: a stop of the engine). */
interface FocusInput {
  readonly requestId: string;
  readonly element?: string;
}

/** The `command.run` input of `/loadcraft-panel`: what was typed after the name. */
interface PanelCommandInput {
  readonly args?: string;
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
/** `called`: in a `.catch` handler, whether the failed hook had already called `next` (the engine sets it there). */
type Next<E> = ((e: E) => Promise<unknown>) & {
  readonly origin?: unknown;
  readonly called?: boolean;
};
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
  (
    event: 'command.run',
    matcher: { readonly command: 'loadcraft-panel' },
    hook: Hook<PanelCommandInput>,
  ): unknown;
  (event: 'command.run', matcher: { readonly command: string }, hook: Hook<object>): unknown;
  (event: 'ui.render', matcher: { readonly component: 'Pane' }, hook: Hook<PaneRender>): unknown;
  (event: 'ui.close', matcher: { readonly id: string }, hook: Hook<CloseInput>): unknown;
  (event: 'ui.focus', matcher: { readonly requestId: string }, hook: Hook<FocusInput>): unknown;
}

/** What the status line of VS Code needs to remember between two state writes. */
interface StatusMemory {
  /** The line last given to `$.ui.status`, so that an unchanged state does not set it again. */
  shown: string | undefined;
}

/**
 * VS Code has no band: there the mode of the band goes to the status line, set when the line
 * changed. Every write that can change the mode ends here (`settleStatus`), and so does the tick
 * that keeps the clock of a test moving. Declared at the top of the file because Claude Code's
 * analysis lets `$` go only to such a function.
 */
async function showStatus($: Mods, locale: Locale, memory: StatusMemory): Promise<void> {
  try {
    const followed = await read($, progress);
    const input = modeInputOf(
      await read($, session),
      await read($, bars),
      followed,
      await read($, connection),
      await read($, ask),
      false,
    );
    const line = vscodeLine({
      input,
      progress: followed,
      locale,
      now: await $.clock.now(),
    });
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
  // A snapshot of an operation the state let go of is never read again: it goes with it.
  await noteProgress($, { kind: 'follow', handle: next.operation?.handle });
  await settleDetails($);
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
    await settleDetails($);
  } catch {
    // The row keeps what it showed.
  }
}

/**
 * Changes what the mod knows of the connection, when it changes anything; the band is drawn again
 * after the write. Never throws: the alarm is a nicety, and a failure here must not reach a call
 * or a read. Declared at the top level because it takes `$`.
 */
async function noteConnection(
  $: Mods,
  change: (known: Connection, now: number) => Connection,
): Promise<void> {
  try {
    const now = await $.clock.now();
    const known = await read($, connection);
    if (change(known, now) === known) return;
    await update($, connection, (current) => change(current, now));
    await settleDetails($);
  } catch {
    // The band keeps what it showed.
  }
}

/**
 * Keeps the band informed that a question of the mod itself waits for the user: the count goes up
 * before `$.ui.ask` and down after it, whatever the answer was (`step` is 1 or -1). The question
 * stays in the function that asks it; this only counts. A failure of the count is never the user's
 * problem. Declared at the top level because it takes `$`.
 */
async function noteAsk($: Clocked, step: 1 | -1): Promise<void> {
  try {
    await update($, ask, (current) => ({
      pending: Math.max(0, current.pending + step),
    }));
    await settleDetails($);
  } catch {
    // The band does not show the wait.
  }
}

/** What a write of the mod needs of `$` to know the mode of the band: the clock. */
interface Clocked {
  readonly clock: { now(): Promise<number> };
}

/** What the mode of the band is worked out from (`suppressed`: the band is not drawn here). */
function modeInputOf(
  current: ModState,
  shown: ModBars,
  followed: ModProgress,
  link: Connection,
  asked: { readonly pending: number },
  suppressed: boolean,
): ModeInput {
  const { snapshot } = followed;
  return {
    state: current,
    bars: shown,
    ...(snapshot === undefined ? {} : { snapshot }),
    connection: connectionFacts(link),
    askOpen: asked.pending > 0,
    ended: shown.recent ?? [],
    suppressed,
  };
}

/**
 * Changes whether the second row of the band is open, when it changes anything; the band is drawn
 * again after the write. The one writer of the atom: the press of the toggle and the close on a
 * change of mode both come through here. Never throws. Declared at the top level because it takes `$`.
 */
async function noteDetails($: unknown, change: (known: Details) => Details): Promise<void> {
  try {
    const known = await read($, details);
    const next = change(known);
    if (next.open === known.open && next.key === known.key) return;
    await update($, details, () => next);
  } catch {
    // The row keeps what it showed.
  }
}

/**
 * Closes the second row when the mode it was opened in is gone. A drawing may not write state, so
 * every write that can change the mode (the session, the bars, the progress, the connection, the
 * question of the mod) ends here. A closed row, the usual case, costs one read. Never throws.
 */
async function settleDetails($: Clocked): Promise<void> {
  try {
    const opened = await read($, details);
    if (!opened.open) return;
    const input = modeInputOf(
      await read($, session),
      await read($, bars),
      await read($, progress),
      await read($, connection),
      await read($, ask),
      false,
    );
    const mode = bandMode(input, await $.clock.now());
    if (opened.key !== modeKey(mode)) await noteDetails($, () => INITIAL_DETAILS);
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
  let data: unknown;
  try {
    data = parseDataBlock(
      await $.mcp.call(SERVER, 'process_get_status', {
        format: 'data',
        progress: true,
        from_panel: true,
      }),
    );
  } catch {
    data = undefined;
  }
  await takeBars($, telling, locale, data);
}

/**
 * What a block of bars says (the answer of `process_get_status` with `progress`, or the `progress` of
 * an answer of `process_watch`): the bars, the ends and the newest self-check view. `undefined`, or a
 * block of another shape, is a read that failed: the bars stay as they were. Never throws.
 */
async function takeBars($: Mods, telling: Telling, locale: Locale, data: unknown): Promise<void> {
  const rows = parseBars(data);
  // The same block carries the newest self-check view.
  const check: SelfCheckFacts | 'failed' | undefined =
    rows === undefined ? 'failed' : parseSelfCheck(data);
  await storeBars($, rows, rows === undefined ? {} : parseEnded(data));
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
 * only the finished bars run out), and the end of a test a snapshot told, when there is one. The one
 * place that writes `bars`. Never throws.
 */
async function storeBars(
  $: Mods,
  rows: ReturnType<typeof parseBars>,
  ends: BarEnds = {},
  end?: RecentEnd,
): Promise<void> {
  try {
    const now = await $.clock.now();
    const known = await read($, bars);
    // The rows the read found, then the end of a test its snapshot told (the result the band shows).
    const next = (current: ModBars): ModBars => {
      const read = withBars(current, rows, now, ends);
      return end === undefined ? read : withEnd(read, end, now);
    };
    if (next(known) !== known) {
      await update($, bars, next);
      await settleDetails($);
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
  gate.statusBegan(at);
  $.clock.after(0, async () => {
    let counted = false;
    try {
      const answer = await $.mcp.call(SERVER, 'process_get_status', {
        format: 'data',
        from_panel: true,
      });
      const outcome: ReadOutcome = outcomeOfRead(answer);
      const data = parseDataBlock(answer);
      // The answer counts for the connection even when it is too late for the state.
      counted = true;
      await noteConnection($, (known, now) => afterRead(known, outcome, now));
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
      // The state stays as it was. A read that threw is a read that failed.
      if (!counted) await noteConnection($, (known, now) => afterRead(known, { ok: false }, now));
    } finally {
      gate.statusEnded(await $.clock.now());
      if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    }
  });
}

/** What the poll and the watch share when they take the snapshot of an operation. */
interface Following {
  readonly gate: Gate;
  readonly poller: Poller;
  readonly telling: Telling;
  readonly locale: Locale;
  /**
   * The panel the watch tells what became stale (the panel marks what it keeps and, when it is open, reads the
   * sections in view again). Absent: only the atoms are marked.
   */
  readonly panel?: { readonly view: PanelView; readonly rereads: RereadState };
}

/** What taking a snapshot leaves to show: the status line and the notices. */
interface Said {
  readonly line?: string | null;
  readonly notices: Notice[];
}

/**
 * Takes what a read of one operation found (`data`: its snapshot, or `undefined` for a read that
 * failed) into the poller, the state and the progress of the test, and says what is left to draw.
 * With a `ticket` (the poll's read through the gate) only a read that still counts is written, with
 * the calls that came after it began put on top; with none (the snapshot came in an answer of
 * `process_watch`, which is read at the moment it is taken) it is written at once. Never throws more
 * than the state library does; the caller wraps it.
 */
async function takeOperation(
  $: Mods,
  { gate, poller, telling, locale }: Following,
  handle: string,
  data: unknown,
  ticket?: Ticket,
): Promise<Said> {
  const outcome = poller.settle(handle, data, gate.calls());
  const notices: Notice[] = [];
  // A self-check no call follows: its snapshot carries the view read now (best effort).
  noteCheck($, telling, locale, parseSelfCheck(data));
  if (outcome.notice !== undefined) notices.push(outcome.notice);
  const at = await $.clock.now();
  // Only the operation the read was about, and only while this read still counts: a
  // newer operation or read is not touched by an older answer.
  if (ticket === undefined || gate.isCurrent(ticket)) {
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
      return (ticket?.signals ?? []).reduce(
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
  return {
    ...(outcome.line === undefined ? {} : { line: outcome.line }),
    notices,
  };
}

/**
 * Draws the status line (the terminal's; VS Code shows the mode of the band instead) and tells what
 * asks for the user or says the mod lost track of an operation: a notification, and the toast
 * when no channel shows it.
 */
async function present(
  $: Mods,
  telling: Telling,
  line: string | null | undefined,
  notices: readonly Notice[],
): Promise<void> {
  if (line !== undefined && telling.surface !== 'vscode') {
    $.ui.status(line === null ? undefined : line);
  }
  for (const told of notices) {
    // Only what asks for the user, or says the mod lost track of an operation.
    if (told.kind === 'done' || told.kind === 'failed') continue;
    const sent = await $.ui.notify(told.text).catch(() => undefined);
    // No channel that shows the text (none, or a bell): the toast says it.
    if (!sent?.isSent || sent.channel === 'terminal_bell') {
      $.ui.toast(told.text);
    }
  }
}

/** Marks the sections of the panel that hold data as built on something that changed. */
async function markStale($: Mods, sections: readonly Section[]): Promise<void> {
  for (const section of sections) {
    try {
      const known = await read($, { ...panelData, id: section });
      if (known === undefined || known.stamp === '' || known.stale === true) continue;
      await notePanelData($, section, loadedStale);
    } catch {
      // The section is read again at the next visit anyway (it is over a minute old by then, or stale).
    }
  }
}

/**
 * What an answer of `process_watch` does in the mod: the bars of the file, the numbers of a running
 * test, the snapshot of the tracked operation, one read of the status (through the gate, and only
 * when no read began since the file changed), and the sections of the panel that became stale. Each
 * part is on its own: one that fails leaves the others to go on. The answer is
 * the only source of these while the watch is what moves the mod; the poll takes them back when it is not.
 */
async function applyWatch($: Mods, following: Following, answer: WatchAnswer): Promise<void> {
  const { gate, telling, locale } = following;
  const at = await $.clock.now();
  if (answer.progress !== undefined) await takeBars($, telling, locale, answer.progress);
  if (answer.live !== undefined) {
    await noteProgress($, {
      kind: 'live',
      handle: answer.live.handle,
      rps: answer.live.rps,
      ...(answer.live.users === undefined ? {} : { users: answer.live.users }),
    });
    await $.ui.invalidate('ui.render');
  }
  if (answer.operation !== undefined) {
    try {
      const handle = (await read($, session)).operation?.handle;
      const snapshot = parseSnapshot(answer.operation);
      if (handle !== undefined && snapshot?.operation === handle) {
        // The poller follows the operation the state names; the watch gives it the reads.
        following.poller.tick(handle, true);
        const said = await takeOperation($, following, handle, answer.operation);
        await present($, telling, said.line, said.notices);
      }
    } catch {
      // The next snapshot comes in a few seconds.
    }
  }
  if (wantsStatus(answer)) {
    // Not at once: the read a tool hook starts after the result of the tool that wrote the file covers it.
    $.clock.after(STATUS_DEBOUNCE_MS, async () => {
      if (statusCovered(at, gate.statusReads())) return;
      readStatus($, gate, await $.clock.now());
    });
  }
  const stale = staleSections(answer);
  await markStale($, stale);
  if (stale.length > 0 && following.panel !== undefined) {
    try {
      panelChanged($, gate, following.panel.view, following.panel.rereads, stale, at);
    } catch {
      // The data stays marked; the panel reads it at the next visit.
    }
  }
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
    // The band shows the result for a while: noted at once, then again with the verdict.
    await noteEnd($, recentOfSnapshot(snapshot, await $.clock.now()));
    let verdict: string | undefined;
    if (snapshot.phase === 'completed' && snapshot.run !== undefined) {
      try {
        const data = parseDataBlock(
          await $.mcp.call(SERVER, 'process_get_status', {
            format: 'data',
            from_panel: true,
          }),
        );
        verdict = projectFacts(data)?.runs.find((run) => run.handle === snapshot.run)?.verdict;
      } catch {
        verdict = undefined;
      }
      if (verdict !== undefined) {
        await noteEnd($, recentOfSnapshot(snapshot, await $.clock.now(), verdict));
      }
    }
    tell($, telling, testEnded(snapshot, verdict, locale));
  } catch {
    // Nothing is told this time.
  }
}

/**
 * Notes the end of a test for the result the band shows (bars.ts), when it changes anything; the
 * band is drawn again after the write. Never throws. Declared at the top level because it takes `$`.
 */
async function noteEnd($: Mods, end: RecentEnd | undefined): Promise<void> {
  if (end !== undefined) await storeBars($, undefined, {}, end);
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
  await noteAsk($, 1);
  try {
    answer = await $.ui.ask(question.text, {
      options: question.options,
      header: QUESTION_HEADER,
    });
  } catch {
    return;
  } finally {
    await noteAsk($, -1);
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

// ---- The panel (`/loadcraft-panel`): where it is, what it keeps, what a press does ---------------
// Declared at the top level, because they take `$`. The panel reads, shows and puts a phrase in the
// prompt box; it never sends one, never writes to the server and never runs a test. Nothing opens it
// but the command (and, later, a press of the band).

/** The id of the pane: what `ui.open` names and `ui.render` and `ui.focus` are answered for. */
const PANEL_ID = 'loadcraft-panel';
/** The rows of body the panel asks for when it sits above the prompt. */
const PANEL_ROWS = 22;

/** What the panel remembers while the session runs; the place also goes to the store. */
interface PanelView {
  place: Place;
  /** The place was read from the store (or found absent) once. */
  loaded: boolean;
  /** The section each group was left at. */
  last: Partial<Record<Group, number>>;
  /** The sections whose current item shows all its lines (Enter), and the one that holds the whole panel (f). */
  open: Partial<Record<Section, true>>;
  full: Section | undefined;
  /** What the last fill said; the footer shows it for a few seconds, or until the place changes. */
  notice: string | undefined;
  /** Which notice that is: the timer of an older one does not take a newer one away. */
  noticeId: number;
  /** The sections a read is running for: the only ones whose title says "refreshing". */
  reading: Set<Section>;
  /** The panel is open (`/loadcraft-panel` opened it, and it has not been closed since). */
  opened: boolean;
  /** When the reads of each section last began and ended: what a change seen by the watch is weighed against. */
  spans: Partial<Record<Section, { running: boolean; began?: number; ended?: number }>>;
  /** What the panel keeps of the steps of the flows the person was on (panel/flows.ts): this object only. */
  steps: StepsMemory;
  /** What the panel keeps of the injection steps of the custom traffic profiles the person was on (panel/profiles.ts): this object only. */
  profileSteps: ProfileStepsMemory;
  /**
   * The traffic profile editor that is open, as typed (raw texts): this object only, never an atom, the store, a
   * log or the model's reach. Dropped when it is cancelled or saved, the group changes or the panel closes.
   */
  editor: EditorState | undefined;
  /** What the panel keeps of the data slots of the saved tests the person was on (panel/saved.ts): this object only. */
  savedDetail: SavedDetailMemory;
  /** What the panel keeps of the comparisons of the runs the person was on (panel/runs.ts): this object only. */
  runCompare: RunCompareMemory;
  /** What the panel keeps of the data slots of the scenarios the person was on (panel/scenarios.ts): this object only. */
  slots: SlotsMemory;
  /** What the panel keeps of the columns and consumers of the data sets the person was on (panel/datasets.ts): this object only. */
  details: DatasetsMemory;
  /**
   * The cells of the data set the person is on, as many rows as were read: this object only, never an atom, the
   * store, a log or the model's reach. Dropped when the data set stops being the current one, the panel closes
   * or the group changes.
   */
  cells: CellsMemory;
  /** The element keys of the rows drawn, in order, and the element key of the current row of each section. */
  /** The element the ring stood on last, as `ui.focus` told it. */
  ring: string | undefined;
  rows: readonly string[];
  currents: Partial<Record<Section, string>>;
  /**
   * What the panel keeps of the project's settings, team, load profiles, HTTP settings and environment
   * details (panel/memory.ts): in this object only, never an atom, never the store.
   */
  project: ProjectMemory;
}

function newPanelView(): PanelView {
  return {
    place: START,
    loaded: false,
    last: {},
    open: {},
    full: undefined,
    notice: undefined,
    noticeId: 0,
    reading: new Set(),
    opened: false,
    spans: {},
    steps: EMPTY_STEPS,
    profileSteps: EMPTY_PROFILE_STEPS,
    editor: undefined,
    savedDetail: EMPTY_SAVED_DETAIL,
    runCompare: EMPTY_RUN_COMPARE,
    slots: EMPTY_SLOTS,
    details: EMPTY_DATASETS,
    cells: undefined,
    ring: undefined,
    rows: [],
    currents: {},
    project: EMPTY_MEMORY,
  };
}

/** How one section is read and drawn: its reads, in the order they are made, and its block. */
interface SectionRead {
  readonly reads: readonly PanelRead[];
  /** The block of the section for what is known of it. */
  readonly block: (known: PanelData, memory: PanelMemory, ctx: BodyContext) => Block;
}

/** What a block may draw besides the data of its own section. */
interface PanelMemory {
  readonly project: ProjectMemory;
  /** The data of the docs section: the versions the flows are pinned to. */
  readonly docs: PanelData;
  /** The data of the flows section: the names of the flows the scenarios were built from. */
  readonly flows: PanelData;
  readonly steps: StepsMemory;
  readonly profileSteps: ProfileStepsMemory;
  /** The editor of a traffic profile, as drawn (the profiles block holds it under its rows). */
  readonly editor: EditorDraw | undefined;
  readonly savedDetail: SavedDetailMemory;
  /** The names of scenarios, the runs and the data sets: what a saved test needs from the other sections. */
  readonly savedExtras: SavedExtras;
  readonly runCompare: RunCompareMemory;
  /** The names of the scenarios, the protected environments and the running test: what a run row needs from elsewhere. */
  readonly runsExtras: {
    readonly names: ReadonlyMap<string, string>;
    readonly protectedEnvs: ReadonlySet<string>;
    readonly live?: LiveRun;
  };
  readonly slots: SlotsMemory;
  readonly details: DatasetsMemory;
  readonly cells: CellsMemory;
}

const SECTION_BLOCKS: Readonly<Partial<Record<Section, SectionRead['block']>>> = {
  settings: (_known, memory, ctx) => settingsBlock(memory.project, ctx),
  docs: (known, memory, ctx) => docsBlock(known, ctx, memory.project),
  envs: (known, memory, ctx) => envsBlock(known, ctx, memory.project),
  http: (_known, memory, ctx) => httpBlock(memory.project, ctx),
  flows: (known, memory, ctx) => flowsBlock(known, ctx, memory.docs, memory.steps),
  scenarios: (known, memory, ctx) =>
    scenariosBlock(known, ctx, memory.flows, memory.project, memory.slots),
  datasets: (known, memory, ctx) => datasetsBlock(known, ctx, memory.details, memory.cells),
  profiles: (known, memory, ctx) => profilesBlock(known, ctx, memory.profileSteps, memory.editor),
  tests: (known, memory, ctx) => savedBlock(known, ctx, memory.savedDetail, memory.savedExtras),
  runs: (known, memory, ctx) => runsBlock(known, ctx, memory.runCompare, memory.runsExtras),
};

const SECTION_READS: Readonly<Partial<Record<Section, SectionRead>>> = Object.fromEntries(
  Object.entries(SECTION_READ_ITEMS).flatMap(([section, reads]) => {
    const block = SECTION_BLOCKS[section as Section];
    return block === undefined ? [] : [[section, { reads, block }] as const];
  }),
);

/** The sections that are blocks of facts: one row, `all`, which Enter opens. */
const FACT_SECTIONS: readonly Section[] = ['settings', 'http'];

/** The keys of the module's memory a section is made of. */
const memoryKeysOf = (section: Section): MemoryKey[] => [
  ...(SECTION_READS[section]?.reads ?? []).flatMap((item) =>
    item.keep === undefined ? [] : [item.keep],
  ),
  // the endpoints of the current docs version are read beside the versions, for the id the versions name
  ...(section === 'docs' ? (['endpoints'] as const) : []),
];

async function notePanelData(
  $: Mods,
  section: Section,
  change: (known: PanelData) => PanelData,
): Promise<void> {
  try {
    await update($, { ...panelData, id: section }, (known) => change(known ?? EMPTY_PANEL_DATA));
    await $.ui.invalidate('ui.render');
  } catch {
    // The section is drawn as it was.
  }
}

/** Every read the panel makes: a tool of PANEL_READS, as data, marked as the panel's own. */
async function panelRead($: Mods, tool: string, args: ReadArgs): Promise<unknown> {
  const call = panelReadCall(tool, args);
  if (call === undefined) throw new Error('not a read of the panel');
  return $.mcp.call(SERVER, call.tool, call.args);
}

/** The panel is drawn again; a failure to ask for it leaves the drawing as it was. */
async function redraw($: Mods): Promise<void> {
  try {
    await $.ui.invalidate('ui.render');
  } catch {
    // Drawn with the next change.
  }
}

/**
 * Reads a section through the gate (one read at a time): each of its reads, or only those that are due (never
 * read, failed, stale, over a minute old; a read of the module's memory also when the data of the section is
 * read again) unless `force`. A section with no reader has nothing to read. False when the gate was busy and
 * a read did not happen.
 */
async function loadSection(
  $: Mods,
  gate: Gate,
  view: PanelView,
  section: Section,
  force: boolean,
): Promise<boolean> {
  const spec = SECTION_READS[section];
  if (spec === undefined) return true;
  const due = new Map<PanelRead, boolean>();
  let dataDue = false;
  for (const item of spec.reads) {
    if (item.parse === undefined) continue;
    const known = (await read($, { ...panelData, id: section })) ?? EMPTY_PANEL_DATA;
    const wanted = force || needsRead(known, await $.clock.now());
    due.set(item, wanted);
    dataDue = dataDue || wanted;
  }
  for (const item of spec.reads) {
    if (item.keep === undefined) continue;
    due.set(
      item,
      force || dataDue || memoryNeedsRead(view.project, [item.keep], await $.clock.now()),
    );
  }
  const began = await $.clock.now();
  view.spans[section] = {
    running: true,
    began,
    ...(view.spans[section]?.ended === undefined ? {} : { ended: view.spans[section].ended }),
  };
  try {
    const done = await readDue($, gate, view, section, spec.reads, due);
    if (done && section === 'docs') await readCurrentEndpoints($, gate, view, force);
    if (done && section === 'flows') await readCurrentSteps($, gate, view, force);
    if (done && section === 'scenarios') await readCurrentSlots($, gate, view, force);
    // A section read only because another one needs it (the data sets and the runs of the Tests block) has no
    // item of its own to read the details of.
    const own = SECTIONS[view.place.group].includes(section);
    if (done && section === 'datasets' && own) await readCurrentDataset($, gate, view, force);
    if (done && section === 'profiles') await readCurrentProfile($, gate, view, force);
    if (done && section === 'tests') await readCurrentSaved($, gate, view, force);
    if (done && section === 'runs' && own) await readCurrentRun($, gate, view, force);
    return done;
  } finally {
    // The title says "refreshing" only while a read of the section runs: it ends with the last read.
    if (view.reading.delete(section)) await redraw($);
    view.spans[section] = { running: false, began, ended: await $.clock.now() };
  }
}

/** The key of the flow the person is on: the one the place keeps when the data holds it, else the first. */
async function currentFlow($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'flows' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'flows');
  const holds =
    kept !== undefined && known.items.some((item) => isDict(item) && item['key'] === kept);
  return holds ? kept : firstFlowKey(known);
}

/**
 * Reads the steps of the flow the person is on (`flows_get`), through the gate, when they were never read,
 * failed, are stale or old (or `force`). The answer is kept in the module's memory under the flow's key.
 */
async function readCurrentSteps(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const key = await currentFlow($, view);
  if (key === undefined) return;
  const known = (await read($, { ...panelData, id: 'flows' })) ?? EMPTY_PANEL_DATA;
  const id = flowIdOf(known, key);
  if (id === undefined) return;
  const at = await $.clock.now();
  if (!force && !stepsNeedRead(view.steps, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = flowStepsRead(id);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const entry = parseSteps(data, stamp);
    view.steps =
      entry === undefined
        ? failSteps(view.steps, key, 'no_data')
        : keepSteps(view.steps, key, entry);
  } catch {
    view.steps = failSteps(view.steps, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/**
 * Reads the endpoints of the docs version the project works on (`project_get_endpoints` for its id), through the
 * gate, when they were never read, failed, are stale, old, or were read for another version (or `force`). The
 * answer is kept in the module's memory; the version's row shows the counts by method and the list under Enter.
 */
async function readCurrentEndpoints(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const known = (await read($, { ...panelData, id: 'docs' })) ?? EMPTY_PANEL_DATA;
  const id = currentDocsId(known);
  if (id === undefined) return;
  const at = await $.clock.now();
  const other = view.project.endpoints !== undefined && view.project.endpoints.docsId !== id;
  if (!force && !other && !memoryNeedsRead(view.project, ['endpoints'], at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = endpointsRead(id);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    view.project = keepRead(view.project, 'endpoints', data, stamp);
  } catch {
    view.project = failRead(view.project, 'endpoints', 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/** The key of the profile the person is on: the one the place keeps when the data holds it, else the first. */
async function currentProfile($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'profiles' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'profiles');
  const holds =
    kept !== undefined && known.items.some((item) => isDict(item) && item['key'] === kept);
  return holds ? kept : firstProfileKey(known);
}

/**
 * Reads the injection steps of the custom profile the person is on (`run_get_profiles` with that profile),
 * through the gate, when they were never read, failed, are stale or old (or `force`). Any other profile has no
 * steps to read: its plan is made of the numbers the list already gave. The answer is kept in the module's
 * memory under the profile's key.
 */
async function readCurrentProfile(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const key = await currentProfile($, view);
  if (key === undefined) return;
  const known = (await read($, { ...panelData, id: 'profiles' })) ?? EMPTY_PANEL_DATA;
  const target = profileTargetOf(known, key);
  if (target === undefined || !target.custom) return;
  const at = await $.clock.now();
  if (!force && !profileStepsNeedRead(view.profileSteps, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = profileStepsRead(target.id);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const entry = parseProfileSteps(data, stamp);
    view.profileSteps =
      entry === undefined
        ? failProfileSteps(view.profileSteps, key, 'no_data')
        : keepProfileSteps(view.profileSteps, key, entry);
  } catch {
    view.profileSteps = failProfileSteps(view.profileSteps, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/** The key of the saved test the person is on: the one the place keeps when the data holds it, else the first. */
async function currentSaved($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'tests' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'tests');
  const holds =
    kept !== undefined && known.items.some((item) => isDict(item) && item['key'] === kept);
  return holds ? kept : firstSavedKey(known);
}

/**
 * Reads the data slots of the saved test the person is on (`run_get_saved` with that saved run), through the
 * gate, when they were never read, failed, are stale or old (or `force`). The answer is kept in the module's
 * memory under the saved run's key.
 */
async function readCurrentSaved(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const key = await currentSaved($, view);
  if (key === undefined) return;
  const known = (await read($, { ...panelData, id: 'tests' })) ?? EMPTY_PANEL_DATA;
  const target = savedTargetOf(known, key);
  if (target === undefined) return;
  const at = await $.clock.now();
  if (!force && !savedDetailNeedsRead(view.savedDetail, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = savedDetailRead(target.id);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const entry = parseSavedDetail(data, stamp);
    view.savedDetail =
      entry === undefined
        ? failSavedDetail(view.savedDetail, key, 'no_data')
        : keepSavedDetail(view.savedDetail, key, entry);
  } catch {
    view.savedDetail = failSavedDetail(view.savedDetail, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/**
 * The key of the run the person is on in Results: the one the place keeps when the data holds it, else the first
 * (a running test, else the newest).
 */
async function currentRun($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'runs' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'runs');
  const holds =
    kept !== undefined && known.items.some((item) => isDict(item) && item['key'] === kept);
  return holds ? kept : firstRunKey(known);
}

/** The codes of the comparison that are an answer ("nothing to compare with"), not a failure of the read. */
const COMPARE_NONE: Readonly<Record<string, 'none' | 'self'>> = {
  'code:no_baseline': 'none',
  'code:compare_no_result': 'none',
  'code:compare_same_run': 'self',
};

/**
 * Reads the comparison of the finished run the person is on with its baseline (`results_compare_runs`), through
 * the gate, when it was never read, failed, is stale or old (or `force`). A running test has none to read. An
 * answer that says there is no baseline, or that the run is the baseline, is kept as an answer. The result is
 * kept in the module's memory under the run's key.
 */
async function readCurrentRun($: Mods, gate: Gate, view: PanelView, force: boolean): Promise<void> {
  const key = await currentRun($, view);
  if (key === undefined) return;
  const known = (await read($, { ...panelData, id: 'runs' })) ?? EMPTY_PANEL_DATA;
  const target = runTargetOf(known, key);
  if (target === undefined || target.running) return;
  const at = await $.clock.now();
  if (!force && !runCompareNeedsRead(view.runCompare, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = runCompareRead(target.handle);
    const answer = await panelRead($, wanted.tool, wanted.args);
    const entry = parseRunCompare(parseDataBlock(answer), stamp);
    if (entry !== undefined) {
      view.runCompare = keepRunCompare(view.runCompare, key, entry);
    } else {
      const none = COMPARE_NONE[readFailure(answer)];
      view.runCompare =
        none === undefined
          ? failRunCompare(view.runCompare, key, readFailure(answer))
          : keepRunCompare(view.runCompare, key, noRunCompare(stamp, none));
    }
  } catch {
    view.runCompare = failRunCompare(view.runCompare, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/** The test that is running, from the snapshot the status bar holds (no read of its own). */
async function runningTest($: Mods): Promise<LiveRun | undefined> {
  try {
    const { snapshot } = await read($, progress);
    return snapshot !== undefined && snapshot.kind === 'test_run' && !isTerminal(snapshot)
      ? liveOf(snapshot)
      : undefined;
  } catch {
    return undefined;
  }
}

/** The key of the row the person is on in Scenarios: the one the place keeps when the data holds it, else the first. */
async function currentScenario($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'scenarios' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'scenarios');
  const holds = kept !== undefined && scenarioTargetOf(known, view.project, kept) !== undefined;
  return holds ? kept : firstScenarioKey(known, view.project);
}

/**
 * Reads the data slots of the scenario (or composition) the person is on (`data_get_slots`), through the gate,
 * when they were never read, failed, are stale or old (or `force`). The answer is kept in the module's memory
 * under the row's key.
 */
async function readCurrentSlots(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const key = await currentScenario($, view);
  if (key === undefined) return;
  const known = (await read($, { ...panelData, id: 'scenarios' })) ?? EMPTY_PANEL_DATA;
  const target = scenarioTargetOf(known, view.project, key);
  if (target === undefined) return;
  const at = await $.clock.now();
  if (!force && !slotsNeedRead(view.slots, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = slotsRead(target);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const entry = parseSlots(data, stamp);
    view.slots =
      entry === undefined
        ? failSlots(view.slots, key, 'no_data')
        : keepSlots(view.slots, key, entry);
  } catch {
    view.slots = failSlots(view.slots, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/** The key of the data set the person is on: the one the place keeps when the data holds it, else the first. */
async function currentDataset($: Mods, view: PanelView): Promise<string | undefined> {
  const known = (await read($, { ...panelData, id: 'datasets' })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, 'datasets');
  const holds = kept !== undefined && datasetIdOf(known, kept) !== undefined;
  return holds ? kept : firstDatasetKey(known);
}

/**
 * Reads the columns, the consumers and the first page of cells of the data set the person is on
 * (`data_get_dataset`), through the gate, when they were never read, failed, are stale or old, or the cells
 * are not those of this data set (or `force`). The answer is kept in the module's memory under the key of the
 * row; the cells of any other data set are dropped.
 */
async function readCurrentDataset(
  $: Mods,
  gate: Gate,
  view: PanelView,
  force: boolean,
): Promise<void> {
  const key = await currentDataset($, view);
  const known = (await read($, { ...panelData, id: 'datasets' })) ?? EMPTY_PANEL_DATA;
  const id = datasetIdOf(known, key);
  if (key === undefined || id === undefined) {
    view.cells = undefined;
    return;
  }
  const at = await $.clock.now();
  if (!force && !datasetNeedsRead(view.details, view.cells, key, at)) return;
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = datasetRead(id);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const answer = parseDataset(data, stamp);
    if (answer === undefined || answer.page === undefined) {
      view.details = failDataset(
        answer === undefined ? view.details : keepDataset(view.details, key, answer.entry),
        key,
        'no_data',
      );
      view.cells = view.cells?.key === key ? failCells(view.cells, key, 'no_data') : undefined;
    } else {
      view.details = keepDataset(view.details, key, answer.entry);
      view.cells = keepCells(
        view.cells?.key === key ? view.cells : undefined,
        key,
        answer.page,
        stamp,
      );
    }
  } catch {
    view.details = failDataset(view.details, key, 'read');
    view.cells = view.cells?.key === key ? failCells(view.cells, key, 'read') : undefined;
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/** Reads the next page of cells of the current data set (rows only) and adds it to the rows kept. */
async function readMoreCells($: Mods, gate: Gate, view: PanelView): Promise<void> {
  const key = await currentDataset($, view);
  const known = (await read($, { ...panelData, id: 'datasets' })) ?? EMPTY_PANEL_DATA;
  const id = datasetIdOf(known, key);
  const page = key === undefined ? undefined : nextPage(view.cells, key);
  if (key === undefined || id === undefined || page === undefined) return;
  const at = await $.clock.now();
  const ticket = gate.begin(at, false);
  if (ticket === undefined) return;
  const stamp = new Date(at).toISOString();
  try {
    const wanted = datasetRead(id, page);
    const data = parseDataBlock(await panelRead($, wanted.tool, wanted.args));
    const answer = parseDataset(data, stamp);
    if (answer?.page === undefined) {
      view.cells = failCells(view.cells, key, 'no_data');
    } else {
      view.cells = keepCells(view.cells, key, answer.page, stamp);
      view.details = keepDataset(view.details, key, answer.entry);
    }
  } catch {
    view.cells = failCells(view.cells, key, 'read');
  } finally {
    if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    await redraw($);
  }
}

/**
 * Enter on the current data set: the rows it reads show whole; the next press reads the next page while a page is
 * left (to the limit the panel keeps); the one after the last folds the rows back.
 */
async function pressDatasetRows($: Mods, gate: Gate, view: PanelView): Promise<void> {
  if (view.open.datasets !== true) {
    view.open.datasets = true;
    await redraw($);
    return;
  }
  const key = await currentDataset($, view);
  if (key !== undefined && nextPage(view.cells, key) !== undefined) {
    await readMoreCells($, gate, view);
    return;
  }
  delete view.open.datasets;
  await redraw($);
}

/** The reads of a section that are due, one after another through the gate; false when the gate was busy. */
async function readDue(
  $: Mods,
  gate: Gate,
  view: PanelView,
  section: Section,
  reads: readonly PanelRead[],
  due: ReadonlyMap<PanelRead, boolean>,
): Promise<boolean> {
  for (const item of reads) {
    if (due.get(item) !== true) continue;
    const at = await $.clock.now();
    const ticket = gate.begin(at, false);
    if (ticket === undefined) return false;
    if (!view.reading.has(section)) {
      view.reading.add(section);
      await redraw($);
    }
    const stamp = new Date(at).toISOString();
    try {
      const data = parseDataBlock(await panelRead($, item.tool, item.args));
      if (item.parse !== undefined) {
        const loaded = item.parse(data, stamp);
        await notePanelData(
          $,
          section,
          (known) => loaded ?? { ...known, failed: true, why: 'no_data', stale: true },
        );
      } else if (item.keep !== undefined) {
        view.project = keepRead(view.project, item.keep, data, stamp);
        await redraw($);
      }
    } catch {
      if (item.parse !== undefined) {
        await notePanelData($, section, (known) => ({
          ...known,
          failed: true,
          why: 'read',
          stale: true,
        }));
      } else if (item.keep !== undefined) {
        view.project = failRead(view.project, item.keep, 'read');
        await redraw($);
      }
    } finally {
      if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
    }
  }
  return true;
}

/** How long the footer shows what a fill said. */
const NOTICE_MS = 5_000;

/** The gate was busy: the read is tried again this often, this many times. */
const ENTER_RETRY_MS = 1_500;
const ENTER_ATTEMPTS = 4;

/**
 * Entering a place reads what it shows: the section, and the other sections of its group (the mark on
 * the group counts them), each only when it was never read, failed, is stale or is over a minute old.
 */
async function enterSection($: Mods, gate: Gate, view: PanelView, attempt = 1): Promise<void> {
  let busy = false;
  try {
    const current = sectionOf(view.place);
    const order = [
      current,
      ...SECTIONS[view.place.group].filter((section) => section !== current),
      ...(GROUP_NEEDS[view.place.group] ?? []).filter(
        (section) => !SECTIONS[view.place.group].includes(section),
      ),
    ];
    for (const section of order) {
      if (SECTION_READS[section] === undefined) continue;
      if (!(await loadSection($, gate, view, section, false))) busy = true;
    }
    if (busy && attempt < ENTER_ATTEMPTS) {
      $.clock.after(ENTER_RETRY_MS, () => enterSection($, gate, view, attempt + 1));
    }
  } catch {
    // The panel is drawn as it was.
  }
}

async function ensurePlace($: Mods, view: PanelView): Promise<void> {
  if (view.loaded) return;
  view.loaded = true;
  try {
    view.place = parsePlace(await $.store.get(PLACE_KEY));
    view.last[view.place.group] = view.place.section;
  } catch {
    view.place = START;
  }
}

/** Goes to `place`: the memory, the store (the place and nothing else) and the drawing. */
async function goTo($: Mods, view: PanelView, place: Place): Promise<void> {
  // The cells belong to the data set that is current: another one, or another group, and they are dropped.
  if (
    place.group !== view.place.group ||
    itemOf(place, 'datasets') !== itemOf(view.place, 'datasets')
  ) {
    view.cells = undefined;
  }
  view.place = place;
  view.last[place.group] = place.section;
  view.notice = undefined;
  try {
    await $.store.set(PLACE_KEY, storedPlace(place));
  } catch {
    // The place is not kept for the next session; this one has it.
  }
  await $.ui.invalidate('ui.render');
}

/**
 * Opens the panel at `target` (a group, and in it a section and an item), else where it was left. The one
 * road to `$.ui.open`: only the command `/loadcraft-panel` and the press of a link of the band reach it.
 */
async function openPanel($: Mods, view: PanelView, target: PanelTarget | undefined): Promise<void> {
  try {
    await ensurePlace($, view);
    if (target !== undefined) {
      const there = placeOf(view.place, target, view.last[target.group]);
      if (!samePlace(there, view.place)) await goTo($, view, there);
    }
    await $.ui.open({
      id: PANEL_ID,
      title: 'LoadCraft',
      focus: true,
      closeOnEscape: true,
      rows: PANEL_ROWS,
    });
    view.opened = true;
    await $.ui.invalidate('ui.render');
  } catch {
    // Another plugin holds the id, or nothing can draw: the command does nothing.
  }
}

/**
 * Puts `phrase` in the prompt box when it is empty, and says what came of it. The one read and the one
 * fill of the prompt in the mod: the panel and the band both come here, and neither ever sends.
 */
async function fillPhrase($: Mods, phrase: string): Promise<FillOutcome> {
  try {
    if (fillPlan(await $.prompt.read()).fill) {
      return (await $.prompt.fill({ text: phrase })).isFilled
        ? { kind: 'filled' }
        : { kind: 'refused', phrase };
    }
    return { kind: 'draft', phrase };
  } catch {
    return { kind: 'refused', phrase };
  }
}

/** The phrase in the prompt from the panel: what came of it is said in the footer. */
async function fillPanelPhrase(
  $: Mods,
  view: PanelView,
  locale: Locale,
  phrase: string,
): Promise<void> {
  await showNotice($, view, fillNotice(panelTexts(locale), await fillPhrase($, phrase)));
}

/**
 * The press of the phrase in the band: the phrase goes in an empty prompt; a draft is never written
 * over, and then (or when the prompt does not take it) a toast gives the phrase to retype.
 */
async function sayPhrase($: Mods, locale: Locale, phrase: string): Promise<void> {
  const outcome = await fillPhrase($, phrase);
  if (outcome.kind === 'filled') return;
  try {
    $.ui.toast(fillNotice(panelTexts(locale), outcome));
  } catch {
    // Nothing can be said; the phrase stays in the band.
  }
}

/** Says `line` in the footer for a few seconds (or until the place changes), and draws the panel. */
async function showNotice($: Mods, view: PanelView, line: string): Promise<void> {
  view.notice = line;
  view.noticeId += 1;
  const mine = view.noticeId;
  // The line is the hint line for a few seconds; then the keys come back.
  $.clock.after(NOTICE_MS, async () => {
    if (view.noticeId !== mine || view.notice === undefined) return;
    view.notice = undefined;
    await redraw($);
  });
  await $.ui.invalidate('ui.render');
}

const EDITOR_FIELDS: readonly FieldName[] = ['name', 'type', 'users', 'ramp', 'duration'];
/** The longest text a field of the editor keeps: more is cut, as the typing of a person never is that long. */
const EDITOR_TEXT_LIMIT = 200;

/** A field of the open editor typed in or picked. The text stays in the module's memory; nothing is sent. */
async function editProfile($: Mods, view: PanelView, field: string, value: string): Promise<void> {
  const editor = view.editor;
  const name = EDITOR_FIELDS.find((item) => item === field);
  if (editor === undefined || name === undefined) return;
  if (name === 'type' && !(EDITOR_TYPES as readonly string[]).includes(value)) return;
  view.editor = setField(editor, name, value.slice(0, EDITOR_TEXT_LIMIT));
  await redraw($);
}

/** `e` and `n` of the traffic profiles: opens the editor (or says why not); the editor never calls a tool. */
async function openProfileEditor(
  $: Mods,
  view: PanelView,
  locale: Locale,
  act: 'profileEdit' | 'profileNew',
  known: PanelData,
  item: string | undefined,
): Promise<void> {
  if (act === 'profileNew') {
    view.editor = newEditor();
    await redraw($);
    return;
  }
  const fact = profileFactOf(known, item);
  if (fact === undefined) return;
  const state = editEditor(fact);
  if (state === 'custom') {
    await showNotice($, view, panelTexts(locale)('panel.profiles.editor.customNotice'));
    return;
  }
  view.editor = state;
  await redraw($);
}

/** The Save and the Cancel of the editor: the save puts one fixed phrase in the prompt, the cancel drops the typing. */
async function pressEditor(
  $: Mods,
  view: PanelView,
  locale: Locale,
  op: 'save' | 'discard',
): Promise<void> {
  const editor = view.editor;
  if (editor === undefined) return;
  if (op === 'discard') {
    view.editor = undefined;
    await redraw($);
    return;
  }
  const t = panelTexts(locale);
  const made = editorPhrase(t, editor);
  if ('phrase' in made) {
    view.editor = undefined;
    await fillPanelPhrase($, view, locale, made.phrase);
    return;
  }
  await showNotice(
    $,
    view,
    t(
      made.why === 'unchanged'
        ? 'panel.profiles.editor.nothingChanged'
        : 'panel.profiles.editor.fixFields',
    ),
  );
}

/** The id of the current item of `section`: the one the place keeps, else the first row of its data. */
async function currentItem(
  $: Mods,
  view: PanelView,
  section: Section,
): Promise<string | undefined> {
  // A block of facts has its one row.
  if (FACT_SECTIONS.includes(section)) return 'all';
  const known = (await read($, { ...panelData, id: section })) ?? EMPTY_PANEL_DATA;
  const kept = itemOf(view.place, section);
  const rows = known.items.length;
  return kept !== undefined && rows > 0 ? kept : firstKey(known);
}

async function pressPanel(
  $: Mods,
  gate: Gate,
  view: PanelView,
  locale: Locale,
  action: PanelAction,
): Promise<void> {
  try {
    switch (action.do) {
      case 'group':
        view.full = undefined;
        view.editor = undefined;
        await goTo($, view, moveToGroup(view.place, action.group, view.last[action.group]));
        await enterSection($, gate, view);
        return;
      case 'refresh': {
        const section = sectionOf(view.place);
        if (SECTION_READS[section]?.reads.some((item) => item.parse !== undefined) === true) {
          await notePanelData($, section, loadedStale);
        }
        view.project = markMemoryStale(view.project, memoryKeysOf(section));
        if (section === 'flows') view.steps = markStepsStale(view.steps);
        if (section === 'profiles') view.profileSteps = markProfileStepsStale(view.profileSteps);
        if (section === 'tests') view.savedDetail = markSavedDetailStale(view.savedDetail);
        if (section === 'runs') view.runCompare = markRunCompareStale(view.runCompare);
        if (section === 'scenarios') view.slots = markSlotsStale(view.slots);
        if (section === 'datasets') {
          view.details = markDatasetsStale(view.details);
          view.cells = markCellsStale(view.cells);
        }
        await loadSection($, gate, view, section, true);
        return;
      }
      case 'close':
        view.editor = undefined;
        view.opened = false;
        view.cells = undefined;
        await $.ui.close({ id: PANEL_ID });
        return;
      case 'full':
        view.full = view.full === undefined ? sectionOf(view.place) : undefined;
        await $.ui.invalidate('ui.render');
        return;
      case 'hint':
        await fillPanelPhrase($, view, locale, action.phrase);
        return;
      case 'editor':
        await pressEditor($, view, locale, action.op);
        return;
      case 'act': {
        const section = sectionOf(view.place);
        const known = (await read($, { ...panelData, id: section })) ?? EMPTY_PANEL_DATA;
        const item = await currentItem($, view, section);
        if (action.act === 'profileEdit' || action.act === 'profileNew') {
          await openProfileEditor($, view, locale, action.act, known, item);
          return;
        }
        const said =
          action.act === 'flowAction'
            ? flowActionPhrase(panelTexts(locale), known, item)
            : action.act === 'scenarioAction'
              ? scenarioActionPhrase(panelTexts(locale), known, view.project, item, view.slots)
              : action.act === 'datasetAction'
                ? datasetActionPhrase(panelTexts(locale), known, item)
                : action.act === 'profileRun' || action.act === 'profileDefault'
                  ? profileActionPhrase(panelTexts(locale), action.act, known, item)
                  : action.act === 'savedRun' || action.act === 'savedSchedule'
                    ? savedActionPhrase(panelTexts(locale), action.act, known, item)
                    : action.act === 'runRerun' ||
                        action.act === 'runBaseline' ||
                        action.act === 'runCompare'
                      ? runActionPhrase(panelTexts(locale), action.act, known, item)
                      : actionPhrase(panelTexts(locale), action.act, known, item);
        if (action.act === 'runStop') {
          // The one action that does something: the question of /loadcraft-stop, never a cancel without it.
          await stopTest($, gate, locale);
          return;
        }
        if (said !== undefined) await fillPanelPhrase($, view, locale, said);
        return;
      }
      case 'open': {
        if (!ITEM_ID.test(action.item)) return;
        const focused = sectionOf(view.place) === action.section;
        const current = await currentItem($, view, action.section);
        if (focused && current === action.item && action.section === 'datasets') {
          // Rows of a table: the page, the next page, then back.
          await pressDatasetRows($, gate, view);
        } else if (focused && current === action.item) {
          // A press on the current item: all its lines, or back to the short view.
          if (view.open[action.section] === true) delete view.open[action.section];
          else view.open[action.section] = true;
          await $.ui.invalidate('ui.render');
        } else {
          await goTo($, view, withItem(view.place, action.section, action.item));
          if (action.section === 'flows') await readCurrentSteps($, gate, view, false);
          if (action.section === 'scenarios') await readCurrentSlots($, gate, view, false);
          if (action.section === 'datasets') await readCurrentDataset($, gate, view, false);
          if (action.section === 'profiles') await readCurrentProfile($, gate, view, false);
          if (action.section === 'tests') await readCurrentSaved($, gate, view, false);
          if (action.section === 'runs') await readCurrentRun($, gate, view, false);
        }
        return;
      }
    }
  } catch {
    // The panel stays as it was.
  }
}

/** The sections of the group the panel is at, and what that group needs read beside them. */
function sectionsInView(view: PanelView): readonly Section[] {
  const group = view.place.group;
  return [...SECTIONS[group], ...(GROUP_NEEDS[group] ?? [])].filter(
    (section) => SECTION_READS[section] !== undefined,
  );
}

/**
 * The watch saw a change that makes `sections` stale. What the panel keeps in its own memory is marked (like
 * the atoms the watch marks); when the panel is open, the sections in view are read again after a short wait,
 * through the gate (panel/reread.ts). A closed panel only has its data marked.
 */
function panelChanged(
  $: Mods,
  gate: Gate,
  view: PanelView,
  state: RereadState,
  sections: readonly Section[],
  seenAt: number,
): void {
  for (const section of sections) {
    view.project = markMemoryStale(view.project, memoryKeysOf(section));
  }
  if (sections.includes('flows')) view.steps = markStepsStale(view.steps);
  if (sections.includes('profiles')) {
    view.profileSteps = markProfileStepsStale(view.profileSteps);
  }
  if (sections.includes('tests')) view.savedDetail = markSavedDetailStale(view.savedDetail);
  if (sections.includes('runs')) view.runCompare = markRunCompareStale(view.runCompare);
  if (sections.includes('scenarios')) view.slots = markSlotsStale(view.slots);
  if (sections.includes('datasets')) {
    view.details = markDatasetsStale(view.details);
    view.cells = markCellsStale(view.cells);
  }
  const env: RereadEnv = {
    isOpen: () => view.opened,
    inView: () => sectionsInView(view),
    now: () => $.clock.now(),
    after: (ms, run) => $.clock.after(ms, run),
    span: (section) => view.spans[section] ?? { running: false },
    read: (section) => loadSection($, gate, view, section, false),
  };
  rereadStale(state, env, sections, seenAt);
}

/** What needs attention in the project: its versions with flows left on them and its unchecked environments. */
async function panelAttention($: Mods): Promise<number> {
  const docs = (await read($, { ...panelData, id: 'docs' })) ?? EMPTY_PANEL_DATA;
  const envs = (await read($, { ...panelData, id: 'envs' })) ?? EMPTY_PANEL_DATA;
  return attentionCount(docs, envs);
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
  /** The last status read made for a `run_start` call that holds before its operation is in the state. */
  let openCallRead: OpenCallRead | undefined;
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
  // The panel: where it is and what it keeps. Made here because the watch tells it what became stale.
  const panel = newPanelView();
  const rereads: RereadState = newRereadState();
  const following: Following = {
    gate,
    poller,
    telling,
    locale,
    panel: { view: panel, rereads },
  };
  /**
   * The loop that waits for changes with `process_watch` (watch.ts), made at `session.start`. While it
   * is `watching` the poll of the operation and the read of the bars (the fallback) do not run.
   */
  let watch: WatchLoop | undefined;
  const watching = (): boolean => watch?.watching() === true;

  on('session.start', async ($, e, next) => {
    if (started) return next(e);
    started = true;
    telling.surface = e.surface;
    // VS Code has no band: the step goes to the status line, after every state that was written.
    if (e.surface === 'vscode') {
      gate.onStateChange(() => void showStatus($, locale, status));
      // The connection, the question of the mod, the clock of a test and the end of a flash change
      // the mode without a write of the session: the line is worked out again every second.
      $.clock.every(1000, () => showStatus($, locale, status));
    }
    // One read of the status as the session starts, so the band knows where the project stands
    // before the first tool call. A pure read (`from_panel`), through the gate like every other;
    // the server answers for a workspace with no project too (its hint says so).
    readStatus($, gate, await $.clock.now());
    // ---- the watch ----
    // One loop per load. It starts when the state says a project is bound (after the read above, or
    // any later write), waits on the server for a change and does what the answer says (`applyWatch`).
    // Everything below that polls is the fallback for the time it is not watching.
    watch = createWatchLoop({
      now: () => $.clock.now(),
      after: (ms, run) => $.clock.after(ms, run),
      call: (args) =>
        $.mcp.call(SERVER, 'process_watch', {
          format: args.format,
          from_panel: args.from_panel,
          timeout_s: args.timeout_s,
          ...(args.since === undefined ? {} : { since: args.since }),
          ...(args.operation === undefined ? {} : { operation: args.operation }),
        }),
      target: async () => {
        const state = await read($, session);
        return {
          // The status of a workspace with no project carries none: the state drops it.
          bound: state.project !== undefined,
          ...(state.operation === undefined ? {} : { operation: state.operation.handle }),
        };
      },
      answered: (raw) => noteConnection($, (known, at) => afterRead(known, outcomeOfRead(raw), at)),
      apply: (answer) => applyWatch($, following, answer),
    });
    const loop = watch;
    gate.onStateChange(() => loop.kick());
    loop.kick();
    // ---- status line poll ----
    // Starts with the session and stays; a tick with no operation in the state does nothing. It
    // runs in the background: it holds no hook and never touches the result of a tool.
    $.clock.every(POLL_MS, async () => {
      try {
        const state = await read($, session);
        const now = await $.clock.now();
        // While the watch follows this operation the poller only keeps its books: the snapshots come
        // with the answers. One the wait that hangs was not made for is read here until the next wait names it.
        const followed = watching() && watch?.tracking() === state.operation?.handle;
        const plan = poller.tick(state.operation?.handle, gate.busy(now) || followed);
        const { call: open } = await read($, progress);
        // A `run_start` call that holds knows no operation yet (its handle comes with its result),
        // but the server lists the test from its start: the status read, through the gate, finds it.
        // Read when the call opens, then rarely and only without the watch (`openCallReadDue`): the call
        // may hold for minutes on the question of consent, and each read is a dozen requests.
        if (
          state.operation === undefined &&
          open !== undefined &&
          !gate.busy(now) &&
          openCallReadDue(open, openCallRead, now, watching())
        ) {
          openCallRead = { call: open, at: now };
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
            let reached: ReadOutcome = { ok: false };
            try {
              const answered = await $.mcp.call(SERVER, 'process_get_status', {
                format: 'data',
                from_panel: true,
                operation: handle,
              });
              data = parseDataBlock(answered);
              reached = outcomeOfRead(answered);
            } catch {
              data = undefined;
            }
            // The poll is the read that runs every few seconds while a test goes on: two that fail
            // in a row are the outage the band tells of (the status read counts the same way).
            await noteConnection($, (known, at) => afterRead(known, reached, at));
            const said = await takeOperation(
              $,
              { gate, poller, telling, locale },
              handle,
              data,
              ticket,
            );
            notices.push(...said.notices);
            if (said.line !== undefined) line = said.line;
          } finally {
            if (gate.end(ticket)) readStatus($, gate, await $.clock.now());
          }
        }
        await present($, telling, line, notices);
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
        // The bars come with the answers of the watch; this read is the fallback.
        if (barsRead.tick % 2 === 0 && !watching()) {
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
    // ---- /loadcraft-panel: opens the panel; the only way to it in this version ----
    try {
      await $.command.register({
        name: 'loadcraft-panel',
        description: panelTexts(locale)('panel.command'),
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
  // server's own guard (its dialog for accounts on a protected environment) holds. `run_start` is not guarded here: its own question asks the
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
            await $.mcp.call(SERVER, 'process_get_status', {
              ...plan.read,
              from_panel: true,
            }),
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
      await noteAsk($, 1);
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
      } finally {
        await noteAsk($, -1);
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
  // call of the model that carries it is refused (here for every read of FROM_PANEL_TOOLS, the catalog's reads that take
  // it, in the consent hook for `process_cancel`). A failure of this guard before the call refuses it (fail-closed).
  on(
    'tool.call',
    {
      // a literal list: `claude plugin validate` reads the matcher from the source (held to FROM_PANEL_TOOLS by a test)
      tool: [
        'mcp__plugin_loadcraft_lc__process_get_status',
        'mcp__plugin_loadcraft_lc__process_watch',
        'mcp__plugin_loadcraft_lc__project_get_docs',
        'mcp__plugin_loadcraft_lc__flows_list',
        'mcp__plugin_loadcraft_lc__flows_get',
        'mcp__plugin_loadcraft_lc__scenario_list',
        'mcp__plugin_loadcraft_lc__scenario_list_compositions',
        'mcp__plugin_loadcraft_lc__data_get_slots',
        'mcp__plugin_loadcraft_lc__run_get_profiles',
        'mcp__plugin_loadcraft_lc__run_plan',
        'mcp__plugin_loadcraft_lc__run_get_saved',
        'mcp__plugin_loadcraft_lc__run_list',
        'mcp__plugin_loadcraft_lc__results_compare_runs',
        'mcp__plugin_loadcraft_lc__project_get',
        'mcp__plugin_loadcraft_lc__project_list_team',
        'mcp__plugin_loadcraft_lc__project_get_envs',
        'mcp__plugin_loadcraft_lc__project_get_http_settings',
        'mcp__plugin_loadcraft_lc__data_list_datasets',
        'mcp__plugin_loadcraft_lc__data_get_dataset',
        'mcp__plugin_loadcraft_lc__project_get_endpoints',
        'mcp__plugin_loadcraft_lc__project_list_notes',
      ],
    },
    async ($, e, next) => {
      if (e['from_panel'] !== undefined) return { deny: FROM_PANEL_DENIAL };
      return next(e);
    },
  ).catch(($, e, next) => fromPanelGuardFailed($, e, next));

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
          if (hasBars(await read($, bars)) && !watching()) {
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
      // A call that came back with a code of an outage raises the alarm; any other answer ends it.
      const failed = signal.kind === 'tool' ? signal.errorCode : undefined;
      await noteConnection($, (known, at) => afterTool(known, failed, at));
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
    // What the band returns: the first row, with the toggle at its end when the second row has something to say.
    let first: unknown;
    let lines: unknown[] = [];
    // The line above our rows, where the band is drawn and has the room for it.
    let frame: { readonly width: number } | undefined;
    // A collapsed band shows nothing: what the mod tells then is also a toast (`tell`).
    telling.collapsed = e.props.isCollapsed === true;
    try {
      const drawn = supports(e.surface, 'AbovePrompt') && !e.props.hasSurvey;
      const current = await read($, session);
      const shown = await read($, bars);
      const followed = await read($, progress);
      const { snapshot } = followed;
      const link = await read($, connection);
      const asked = await read($, ask);
      const now = await $.clock.now();
      const modeInput = modeInputOf(current, shown, followed, link, asked, !drawn);
      const mode = bandMode(modeInput, now);
      // The second row is open only in the mode it was opened in (`settleDetails` closes it).
      const key = modeKey(mode);
      const expanded = isExpanded(await read($, details), key);
      // It has something to say and a row to say it in; else there is no toggle either.
      const second =
        drawn && canExpand(e.props.maxRows)
          ? detailsTree({
              mode,
              input: modeInput,
              progress: followed,
              locale,
              now,
            })
          : undefined;
      const columns = e.props.bodyColumns - (second === undefined ? 0 : TOGGLE_WIDTH);
      // The mode decides what the band is allowed to show: the row of setting up while the project
      // is not ready, the row of the last result and the nudge while it is and nothing goes on (the
      // steps of the session where the status has not said yet), the steps of the session in the
      // other modes unless the band is hidden; while something goes on (or ended a moment ago) the one
      // row of mode 2 (`band/active.ts`) with the `+n` the mode counted.
      const active =
        mode.kind === 'test' || mode.kind === 'operation' || mode.kind === 'flash'
          ? mode
          : undefined;
      tree =
        mode.kind === 'hidden'
          ? undefined
          : mode.kind === 'alert'
            ? alertTree(mode, current, locale, columns)
            : mode.kind === 'decision'
              ? decisionTree(mode, current, locale, columns)
              : active !== undefined
                ? activeTree({
                    mode: active,
                    state: current,
                    bars: shown,
                    ...(snapshot === undefined ? {} : { snapshot }),
                    progress: followed,
                    locale,
                    width: columns,
                    now,
                  })
                : ((mode.kind === 'setup'
                    ? setupTree(current, locale, columns)
                    : mode.kind === 'idle'
                      ? idleTree(current, locale, columns, now)
                      : undefined) ?? bandTree(current, locale, columns));
      // The phrase the row tells the user to say is a press: it puts the phrase in the prompt.
      if (tree !== undefined) {
        const ui = $.ui.resolve(e);
        tree = withPhrases(tree, (fill, label) =>
          ui.Button({
            key: 'phrase',
            label,
            plain: true,
            dimColor: true,
            onPress: () => sayPhrase($, locale, fill),
          }),
        );
      }
      // The alarm is the whole band, and so is the row of what goes on: no row of progress beneath.
      if (drawn && mode.kind !== 'alert' && active === undefined) {
        const row = progressLine(shown, snapshot, {
          locale,
          now,
          width: e.props.bodyColumns,
          ...(mode.band === 'active' ? { more: mode.more } : {}),
        });
        lines = row === undefined ? [] : [plainOf(row)];
      }
      if (second !== undefined && tree !== undefined) {
        // The one press of the band: it opens or closes the second row, and does nothing else.
        const toggle = $.ui.resolve(e).Button({
          key: 'details',
          label: toggleLabel(expanded),
          plain: true,
          autoFocus: true,
          onPress: () => noteDetails($, () => toggleDetails(expanded, key)),
        });
        first = withToggle(tree, toggle);
        // Beneath the second row, the groups of the panel and the place the mode is about. A press opens the
        // panel there and starts the reads of what it shows: nothing is sent, no tool is called.
        const ui = $.ui.resolve(e);
        const linkButton = (key: string, label: string, target: PanelTarget, hotkey?: Group) =>
          ui.Button({
            key,
            label,
            plain: true,
            ...(hotkey === undefined ? {} : { hotkey }),
            onPress: async () => {
              await openPanel($, panel, target);
              $.clock.after(0, () => enterSection($, gate, panel));
            },
          });
        const target = contextTarget({
          mode,
          input: modeInput,
          progress: followed,
          locale,
          now,
        });
        const plan = linksPlan(e.props.bodyColumns, locale, target);
        const links =
          expanded && canLink(e.props.maxRows)
            ? linksRow([
                ...plan.groups.map((group) =>
                  linkButton(
                    `group-${group.hotkey}`,
                    group.label,
                    { group: group.hotkey },
                    group.hotkey,
                  ),
                ),
                ...(plan.context === undefined || target === undefined
                  ? []
                  : [linkButton('link', plan.context, target)]),
              ])
            : undefined;
        lines = [...(expanded ? [second, ...(links === undefined ? [] : [links])] : []), ...lines];
      }
      first ??= tree;
      const rows = (first === undefined ? 0 : 1) + lines.length;
      frame =
        drawn && rows > 0 && (e.props.maxRows ?? 0) >= rows + FRAME_ROWS
          ? { width: e.props.bodyColumns }
          : undefined;
    } catch {
      first = undefined;
      lines = [];
      frame = undefined;
    }
    const beneath = await next(e);
    return first === undefined && lines.length === 0
      ? beneath
      : bandRow(first, beneath, lines, frame);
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
  // ---- The panel -----------------------------------------------------------------------------------
  // `/loadcraft-panel [group]` opens the pane and nothing else does (`openPanel`). Esc closes it; the
  // place (group, section, item id) is kept, so that opening it again returns to the same place.

  on('command.run', { command: 'loadcraft-panel' }, async ($, e) => {
    const group = parseTarget(e.args ?? '');
    await openPanel($, panel, group === undefined ? undefined : { group });
    // The reads of the place the panel opened at do not hold the command.
    $.clock.after(0, () => enterSection($, gate, panel));
    return {};
  });

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    try {
      if (e.requestId !== PANEL_ID || !supports(e.surface, 'Pane')) return next(e);
      // A pane that is asked to draw is open.
      panel.opened = true;
      await ensurePlace($, panel);
      const place = panel.place;
      const group = place.group;
      const current = await read($, session);
      const nowMs = await $.clock.now();
      const texts = panelTexts(locale);
      const readable = SECTIONS[group].some((name) => SECTION_READS[name] !== undefined);
      // A wide panel gives each block half of the width, so its columns are laid out for that.
      const columns = blockColumns(e.props.bodyColumns, group, panel.full !== undefined);
      const blocks: Block[] = [];
      if (!readable) {
        blocks.push({
          section: SECTIONS[group][0] ?? 'docs',
          title: texts(`panel.group.${group}`),
          summary: '',
          state: 'soon',
        });
      }
      const docsData = (await read($, { ...panelData, id: 'docs' })) ?? EMPTY_PANEL_DATA;
      const flowsData = (await read($, { ...panelData, id: 'flows' })) ?? EMPTY_PANEL_DATA;
      // What the rows of Results need from elsewhere: names of scenarios, protected environments, the test that runs.
      const live = await runningTest($);
      const runsExtras = {
        names: nameMapOf(
          (await read($, { ...panelData, id: 'scenarios' })) ?? EMPTY_PANEL_DATA,
          panel.project.compositions,
        ),
        protectedEnvs: protectedOf(
          (await read($, { ...panelData, id: 'envs' })) ?? EMPTY_PANEL_DATA,
          current.environment,
        ),
        ...(live === undefined ? {} : { live }),
      };
      const savedExtras: SavedExtras = {
        names: runsExtras.names,
        runs: (await read($, { ...panelData, id: 'runs' })) ?? EMPTY_PANEL_DATA,
        datasets: (await read($, { ...panelData, id: 'datasets' })) ?? EMPTY_PANEL_DATA,
      };
      // The operations in progress that name what they work on: a scenario row says which one works on it.
      const operations = (await read($, bars)).rows.flatMap((row) =>
        row.kind !== undefined &&
        row.label !== undefined &&
        (row.status === undefined || row.status === 'running' || row.status === 'waiting_user')
          ? [{ kind: row.kind, label: row.label }]
          : [],
      );
      for (const name of readable ? SECTIONS[group] : []) {
        const reader = SECTION_READS[name];
        const known = (await read($, { ...panelData, id: name })) ?? EMPTY_PANEL_DATA;
        blocks.push(
          reader === undefined
            ? {
                section: name,
                title: texts(`panel.section.${name}`),
                summary: '',
                state: 'soon',
              }
            : reader.block(
                known,
                {
                  project: panel.project,
                  docs: docsData,
                  flows: flowsData,
                  steps: panel.steps,
                  profileSteps: panel.profileSteps,
                  editor:
                    panel.editor === undefined
                      ? undefined
                      : editorView(texts, panel.editor, columns),
                  savedDetail: panel.savedDetail,
                  savedExtras,
                  runCompare: panel.runCompare,
                  runsExtras,
                  slots: panel.slots,
                  details: panel.details,
                  cells: panel.cells,
                },
                {
                  locale,
                  columns,
                  nowMs,
                  ...(operations.length > 0 ? { operations } : {}),
                  ...(panel.reading.has(name) ? { refreshing: true } : {}),
                },
              ),
        );
      }
      const shown =
        panel.full === undefined ? blocks : blocks.filter((b) => b.section === panel.full);
      panel.rows = shown.flatMap((b) => (b.rows ?? []).map((r) => rowKey(b.section, r.key)));
      panel.currents = {};
      for (const b of shown) {
        const kept = itemOf(place, b.section);
        const row = (b.rows ?? []).find((r) => r.key === kept) ?? b.rows?.[0];
        if (row !== undefined) panel.currents[b.section] = rowKey(b.section, row.key);
      }
      // The header names what the mod knows: the status, else the name the profile read carried.
      const headerProject = current.project?.name ?? panel.project.profile?.project ?? undefined;
      const tree = shellTree({
        locale,
        columns: e.props.bodyColumns,
        rows: e.props.scroll.bodyRows,
        place,
        ...(headerProject === undefined
          ? {}
          : {
              scope: {
                project: headerProject,
                ...(current.environment === undefined ? {} : { environment: current.environment }),
              },
            }),
        attention: await panelAttention($),
        blocks,
        open: panel.open,
        ...(panel.full === undefined ? {} : { full: panel.full }),
        ...(panel.notice === undefined ? {} : { notice: panel.notice }),
      });
      return panelElements($.ui.resolve(e), tree, {
        press: (action) => void pressPanel($, gate, panel, locale, action),
        edit: (field, value) => void editProfile($, panel, field, value),
      });
    } catch {
      return next(e);
    }
  });

  // The ring is the surface's own: arrows and Tab move it over the rows. What the panel adds is that a
  // row becomes the current item of its section, and that entering another section lands on that
  // section's current item (so Tab, which the surface cannot tell from an arrow, goes section to section).
  on('ui.focus', { requestId: 'loadcraft-panel' }, async ($, e, next) => {
    const from = panel.ring;
    panel.ring = e.element;
    const target = e.element === undefined ? undefined : parseRowKey(e.element);
    if (e.element === undefined || target === undefined) return next(e);
    try {
      const landing = landingOf(from, e.element, panel.currents);
      const there = landing === undefined ? undefined : parseRowKey(landing);
      if (landing !== undefined && there !== undefined) {
        panel.ring = landing;
        await goTo($, panel, withItem(panel.place, there.section, there.item));
        if (there.section === 'flows') await readCurrentSteps($, gate, panel, false);
        if (there.section === 'scenarios') await readCurrentSlots($, gate, panel, false);
        if (there.section === 'datasets') await readCurrentDataset($, gate, panel, false);
        if (there.section === 'profiles') await readCurrentProfile($, gate, panel, false);
        if (there.section === 'tests') await readCurrentSaved($, gate, panel, false);
        if (there.section === 'runs') await readCurrentRun($, gate, panel, false);
        const moved: FocusInput = { ...e, element: landing };
        return next(moved);
      }
      const index = SECTIONS[panel.place.group].indexOf(target.section);
      const same =
        index + 1 === panel.place.section && itemOf(panel.place, target.section) === target.item;
      if (index >= 0 && !same) {
        await goTo($, panel, withItem(panel.place, target.section, target.item));
        if (target.section === 'flows') await readCurrentSteps($, gate, panel, false);
        if (target.section === 'scenarios') await readCurrentSlots($, gate, panel, false);
        if (target.section === 'datasets') await readCurrentDataset($, gate, panel, false);
        if (target.section === 'profiles') await readCurrentProfile($, gate, panel, false);
        if (target.section === 'tests') await readCurrentSaved($, gate, panel, false);
        if (target.section === 'runs') await readCurrentRun($, gate, panel, false);
      }
    } catch {
      // The ring goes where the engine put it.
    }
    return next(e);
  });

  // Esc (or the close mark) of the person: a section held whole, or details shown whole, fold back
  // first; the panel closes when nothing is.
  on('ui.close', { id: 'loadcraft-panel' }, async ($, e, next) => {
    // Esc first drops an open editor, with what was typed in it; nothing was sent.
    if (e.origin.kind === 'person' && panel.editor !== undefined) {
      panel.editor = undefined;
      await redraw($);
      return {};
    }
    const folded =
      e.origin.kind === 'person' &&
      (panel.full !== undefined || Object.keys(panel.open).length > 0);
    if (!folded) {
      // The pane closes: nothing is read for it until it is opened again, and no cell is kept.
      panel.editor = undefined;
      panel.opened = false;
      panel.cells = undefined;
      return next(e);
    }
    if (panel.full !== undefined) panel.full = undefined;
    else panel.open = {};
    try {
      await $.ui.invalidate('ui.render');
    } catch {
      // Drawn with the next change.
    }
    return {};
  });
}
