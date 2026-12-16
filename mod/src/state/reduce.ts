/**
 * The one function that changes the session state. Pure: no `$`, no clock (the time comes in as
 * an argument), no exception. An input of a shape it does not know returns the same state object.
 */

import { LIMIT, safe } from '../safe.js';
import { ENDED_PHASES } from '../view/status.js';
import {
  ATTENTION_REASONS,
  ATTENTION_STATUSES,
  ITEM_KINDS,
  MAX_ENDED,
  OPERATION_STATUSES,
  PHASES,
  RUN_VERDICTS,
  SETUP_GATE_STEPS,
  WARNING_CODES,
  WARNING_SECTIONS,
  type AttentionFact,
  type EnvCheckFacts,
  type ItemKind,
  type ModWarning,
  type OperationStatus,
  type Phase,
  type WorkFacts,
  type LastRunFacts,
  type ModOperation,
  type ModWaiting,
  type ModState,
  type RunFacts,
  type RunVerdict,
  type SetupFacts,
  type Signal,
  type Step,
} from './types.js';

/** The step each tool belongs to; a tool outside the table leaves the step alone. */
const TOOL_STEP: Readonly<Record<string, Step>> = {
  project_import_docs: 1,
  project_create: 2,
  project_save_env: 2,
  project_check_env: 2,
  project_analyze_setup: 2,
  project_apply_setup: 2,
  project_connect_telemetry: 2,
  flows_suggest_journeys: 3,
  flows_generate_from_suggestions: 3,
  flows_generate_from_endpoints: 3,
  flows_generate_from_har: 3,
  flows_get: 3,
  flows_import_har: 3,
  scenario_suggest_split: 4,
  scenario_generate: 4,
  data_suggest_actions: 5,
  data_check_readiness: 5,
  data_set_bindings: 5,
  data_create_dataset: 5,
  data_create_accounts: 5,
  scenario_check_self: 5,
  run_start: 6,
  results_get_report: 7,
  results_analyze_run: 8,
};

/** The step of the report: the only one whose tick the mod keeps against a status. */
const REPORT_STEP: Step = 7;

/** The step `next.hint` of `process_get_status` points at. */
const HINT_STEP: Readonly<Record<string, Step>> = {
  unbound: 2,
  setup_incomplete: 2,
  analysis_done: 2,
  no_flows: 3,
  no_compositions: 4,
  // a composition exists; a member's pin is older than its scenario: re-pinning it is part of composing
  composition_drifted: 4,
  needs_data: 5,
  no_runs: 6,
  no_analysis: 7,
  passed_no_diagnosis: 7,
  all_done: 8,
};

/** Tools that end the operation they are called about, when their result names no new one. */
const ENDS_OPERATION: ReadonlySet<string> = new Set(['results_get_report', 'process_cancel']);

type Dict = Readonly<Record<string, unknown>>;

function isDict(value: unknown): value is Dict {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function before(step: number): number[] {
  return Array.from({ length: Math.max(0, step - 1) }, (_, index) => index + 1);
}

function union(left: readonly number[], right: readonly number[]): number[] {
  return [...new Set([...left, ...right])].sort((a, b) => a - b);
}

/** The steps of the tools a status names as not owed (`next.skipped`), ascending. */
function skippedSteps(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const steps = value.flatMap((tool) => {
    const step = typeof tool === 'string' ? TOOL_STEP[tool] : undefined;
    return step === undefined ? [] : [step];
  });
  return union([], steps);
}

/** A count the status gave: a whole number from 0 up, or nothing. */
function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : undefined;
}

/** The flows a status lists by name (`oldDocs`, `needsInput`) with those it cut off. */
function listed(value: unknown): number {
  if (!isDict(value)) return 0;
  const names = Array.isArray(value['flows']) ? value['flows'].length : 0;
  return names + (count(value['more']) ?? 0);
}

/**
 * What a status says of the setting up: the unmet steps of the gate, the counts of flows and
 * scenarios, the warnings. `undefined` when the counts are not there (nothing is guessed from a
 * status that does not carry them).
 */
function setupFacts(data: Dict): SetupFacts | undefined {
  const counts = data['counts'];
  if (!isDict(counts)) return undefined;
  const flows = count(counts['flows']);
  const scenarios = count(counts['scenarios']);
  const compositions = count(counts['compositions']);
  if (flows === undefined || scenarios === undefined || compositions === undefined) {
    return undefined;
  }
  const gate = isDict(data['setup']) ? data['setup']['missing'] : undefined;
  const checks = data['checks'];
  const checked = isDict(checks)
    ? isDict(checks['envChecked']) && checks['envChecked']['ok'] === true
    : undefined;
  const uncertain = Array.isArray(data['uncertainFields']) ? data['uncertainFields'].length : 0;
  return {
    missing: Array.isArray(gate)
      ? SETUP_GATE_STEPS.filter((step) => gate.some((item) => item === step))
      : [],
    flows,
    scenarios: scenarios + compositions,
    recording: isDict(data['path']) && data['path']['recording'] === true,
    uncertain,
    oldDocs: listed(data['oldDocs']),
    needsInput: listed(data['needsInput']),
    ...(checked === undefined ? {} : { envChecked: checked }),
  };
}

/** The one value of a list of known ones that `value` is, or nothing: an unknown value is absent. */
function known<T extends string>(list: readonly T[], value: unknown): T | undefined {
  return list.find((item) => item === value);
}

/** True for a block of contract 1 or later: `v` is a whole number from 1 up. */
function newContract(data: Dict): boolean {
  const v = data['v'];
  return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

const ID = /^[\w.:-]{1,64}$/;
const CODE = /^[a-z][a-z_]{0,31}$/;

/** A name the server gave, on one clean line and cut; nothing when nothing is left. */
function cleanName(value: unknown, max: number = LIMIT.name): string | undefined {
  const name = typeof value === 'string' ? safe(value, max) : '';
  return name === '' ? undefined : name;
}

/** The thing a warning or an attention item is about: kind, id and name, all three or nothing. */
function itemOf(value: unknown): { kind: ItemKind; id: string; name: string } | undefined {
  if (!isDict(value)) return undefined;
  const kind = known(ITEM_KINDS, value['kind']);
  const id = text(value['id']);
  const name = cleanName(value['name']);
  return kind === undefined || id === undefined || !ID.test(id) || name === undefined
    ? undefined
    : { kind, id, name };
}

const MAX_WARNINGS = 10;
const MAX_ATTENTION = 5;

/** `warnings` of a status of contract 1: the ones with a code the mod knows. `undefined` when it is no list. */
function warningsOf(value: unknown): ModWarning[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: ModWarning[] = [];
  for (const entry of value) {
    if (!isDict(entry)) continue;
    const code = known(WARNING_CODES, entry['code']);
    const total = count(entry['count']);
    if (code === undefined || total === undefined) continue;
    const section = known(WARNING_SECTIONS, entry['section']);
    const severity = known(['blocker', 'warning'] as const, entry['severity']);
    const item = itemOf(entry['item']);
    found.push({
      code,
      count: total,
      ...(section === undefined ? {} : { section }),
      ...(severity === undefined ? {} : { severity }),
      ...(item === undefined ? {} : { item }),
    });
  }
  return found.slice(0, MAX_WARNINGS);
}

/** `work` of a status: every count a whole number, or nothing at all. */
function workOf(value: unknown): WorkFacts | undefined {
  if (!isDict(value)) return undefined;
  const group = (name: string, keys: readonly string[]): Record<string, number> | undefined => {
    const raw = value[name];
    if (!isDict(raw)) return undefined;
    const out: Record<string, number> = {};
    for (const key of keys) {
      const n = count(raw[key]);
      if (n === undefined) return undefined;
      out[key] = n;
    }
    return out;
  };
  const environments = group('environments', ['total', 'failing', 'unchecked']);
  const flows = group('flows', ['total', 'stale', 'incomplete']);
  const scenarios = group('scenarios', [
    'total',
    'ready',
    'unchecked',
    'stale',
    'incomplete',
    'failing',
  ]);
  const runsTotal = count(value['runsTotal']);
  if (
    environments === undefined ||
    flows === undefined ||
    scenarios === undefined ||
    runsTotal === undefined
  ) {
    return undefined;
  }
  return {
    environments: environments as unknown as WorkFacts['environments'],
    flows: flows as unknown as WorkFacts['flows'],
    scenarios: scenarios as unknown as WorkFacts['scenarios'],
    runsTotal,
  };
}

const MAX_WAITING = 5;

/** The listed operations that wait for the user (`status` of contract 1), at most five. */
function waitingOf(operations: readonly Dict[]): ModWaiting[] {
  const found: ModWaiting[] = [];
  for (const item of operations) {
    const handle = text(item['handle']);
    if (handle === undefined || known(OPERATION_STATUSES, item['status']) !== 'waiting_user') {
      continue;
    }
    const label = cleanName(item['label'], LIMIT.label);
    found.push({
      handle,
      kind: text(item['kind']) ?? kindOf(handle),
      ...(label === undefined ? {} : { label }),
    });
    if (found.length >= MAX_WAITING) break;
  }
  return found;
}

/** `attention` of a status: the items of a kind and a status the mod knows, at most five. */
function attentionOf(value: unknown): AttentionFact[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const found: AttentionFact[] = [];
  for (const entry of value) {
    if (!isDict(entry)) continue;
    const item = itemOf(entry);
    const status = known(ATTENTION_STATUSES, entry['status']);
    if (item === undefined || status === undefined) continue;
    const listed: unknown[] = Array.isArray(entry['reasons']) ? entry['reasons'] : [];
    const reasons = listed.flatMap((reason) => {
      const one = known(ATTENTION_REASONS, reason);
      return one === undefined ? [] : [one];
    });
    found.push({ ...item, status, reasons });
  }
  return found.slice(0, MAX_ATTENTION);
}

/** `check` of an environment: the state it knows, and the short code of a probe that failed. */
function checkOf(value: unknown): EnvCheckFacts | undefined {
  if (!isDict(value)) return undefined;
  const state = known(['ok', 'failed', 'never'] as const, value['state']);
  if (state === undefined) return undefined;
  const code = text(value['code']);
  return { state, ...(code !== undefined && CODE.test(code) ? { code } : {}) };
}

function touch(state: ModState, change: Partial<ModState>, now: number): ModState {
  return { ...state, ...change, updatedAt: now, isStale: false };
}

function withoutOperation(state: ModState): ModState {
  const { operation: _operation, ...rest } = state;
  return rest;
}

function withOperation(state: ModState, operation: ModOperation | undefined): ModState {
  return operation === undefined ? withoutOperation(state) : { ...state, operation };
}

/** The handle is over: it is remembered (the newest `MAX_ENDED`) and, if it is the operation, dropped. */
function withEnded(state: ModState, handle: string): ModState {
  const ended = state.ended.includes(handle)
    ? state.ended
    : [...state.ended, handle].slice(-MAX_ENDED);
  const base = state.operation?.handle === handle ? withoutOperation(state) : state;
  return ended === state.ended ? base : { ...base, ended };
}

function kindOf(handle: string): string {
  return handle.slice(0, handle.indexOf(':'));
}

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/**
 * The newest run of `recentRuns`, with the baseline the status tells of it (`lastRun`, which is
 * only ever about that run). Every field the status does not carry, or carries in a shape the band
 * cannot word, is left out: nothing is guessed.
 */
function lastRunFacts(newest: Dict, lastRun: unknown): LastRunFacts | undefined {
  const when = Date.parse(text(newest['when']) ?? '');
  if (!Number.isFinite(when)) return undefined;
  const verdict = RUN_VERDICTS.find((known): known is RunVerdict => known === newest['verdict']);
  const target = text(newest['target']);
  const p95 = finiteNumber(newest['p95_ms']);
  const against = isDict(lastRun) ? lastRun : undefined;
  const told = against?.['baseline'];
  const baseline = told === 'none' || told === 'this' || told === 'set' ? told : undefined;
  const p95Delta = baseline === 'set' ? finiteNumber(against?.['p95_delta_pct']) : undefined;
  const errorDelta = baseline === 'set' ? finiteNumber(against?.['error_delta_pp']) : undefined;
  return {
    ...(verdict === undefined ? {} : { verdict }),
    when,
    ...(target === undefined ? {} : { target }),
    ...(p95 === undefined || p95 < 0 ? {} : { p95Ms: p95 }),
    ...(baseline === undefined ? {} : { baseline }),
    ...(p95Delta === undefined ? {} : { p95DeltaPct: p95Delta }),
    ...(errorDelta === undefined ? {} : { errorDeltaPp: errorDelta }),
  };
}

/**
 * What a status says of the runs: the newest one, the environment all the listed runs were on, and
 * the environments there are. `undefined` when the status lists no runs (an old server).
 */
function runFacts(data: Dict, v1: boolean): RunFacts | undefined {
  const listedRuns = data['recentRuns'];
  if (!Array.isArray(listedRuns)) return undefined;
  const runs = listedRuns.filter(isDict);
  const newest = runs[0];
  const last = newest === undefined ? undefined : lastRunFacts(newest, data['lastRun']);
  const names = runs.map((run) => text(run['environment']));
  const first = names[0];
  const testedOn = first !== undefined && names.every((name) => name === first) ? first : undefined;
  const environments = Array.isArray(data['environments'])
    ? data['environments'].filter(isDict).flatMap((item) => {
        const name = text(item['name']);
        const check = v1 ? checkOf(item['check']) : undefined;
        return name === undefined
          ? []
          : [
              {
                name,
                protected: item['protected'] === true,
                ...(check === undefined ? {} : { check }),
              },
            ];
      })
    : [];
  return {
    ...(last === undefined ? {} : { last }),
    ...(testedOn === undefined ? {} : { testedOn }),
    environments,
  };
}

function reduceTool(
  state: ModState,
  signal: Extract<Signal, { kind: 'tool' }>,
  now: number,
): ModState {
  // A failed call says nothing about where the user is.
  if (signal.errorCode !== undefined) return state;
  const step = TOOL_STEP[signal.tool];
  let next = state;
  if (step !== undefined) {
    // The report read is the end of step 7: the tick is its own, not the later step's.
    const reached = signal.tool === 'results_get_report' ? [...before(step), step] : before(step);
    next = { ...next, step, done: union(next.done, reached) };
    // A new test takes back what followed the last one (the report, the diagnosis); a diagnosis
    // the user asked for is no longer skipped.
    if (signal.tool === 'run_start') {
      next = { ...next, done: next.done.filter((done) => done < step), skipped: [] };
    } else if (signal.tool === 'results_analyze_run') {
      next = { ...next, skipped: [] };
    }
  } else if (signal.tool === 'process_get_status' && state.step === 0) {
    next = { ...next, step: 2, done: union(next.done, before(2)) };
  }
  // A handle in the text of a tool that ends an operation (a report names the run it describes)
  // is not an operation in progress.
  if (ENDS_OPERATION.has(signal.tool)) {
    next = withoutOperation(next);
  } else if (
    signal.handle !== undefined &&
    signal.handle.includes(':') &&
    !state.ended.includes(signal.handle)
  ) {
    const current = next.operation;
    next = withOperation(
      next,
      current?.handle === signal.handle
        ? current
        : {
            handle: signal.handle,
            kind: kindOf(signal.handle),
            tool: signal.tool,
            startedAt: now,
          },
    );
  }
  return next === state ? state : touch(next, {}, now);
}

function reduceStatus(
  state: ModState,
  data: unknown,
  now: number,
  prefer: string | undefined,
): ModState {
  if (!isDict(data) || !isDict(data['identity']) || !isDict(data['next'])) return state;
  const hint = text(data['next']['hint']);
  const nextStep = text(data['next']['step']);
  const step = HINT_STEP[hint ?? ''];
  if (step === undefined || !Array.isArray(data['environments'])) return state;

  const project = isDict(data['project']) ? data['project'] : undefined;
  const projectName = text(project?.['name']);
  const projectId = text(project?.['id']);
  const v1 = newContract(data);
  // A read of an older revision of the same project's state file has not seen what the mod holds.
  const told = v1 ? data['revision'] : undefined;
  const revision =
    typeof told === 'number' && Number.isInteger(told) && told >= 0 ? told : undefined;
  const toldEpoch = v1 ? data['epoch'] : undefined;
  const epoch =
    typeof toldEpoch === 'string' && /^[0-9a-f]{8,32}$/.test(toldEpoch) ? toldEpoch : undefined;
  const sameProject = state.project?.id === projectId;
  // Another epoch is another state file (reset or new): its revision counts from zero again, so it is not older.
  if (
    revision !== undefined &&
    state.revision !== undefined &&
    sameProject &&
    epoch === state.epoch &&
    revision < state.revision
  ) {
    return state;
  }
  const phaseTold = v1 ? known(PHASES, data['phase']) : undefined;
  // Work is reached once: a read that says setup for a project the mod saw at work does not undo it.
  const phase: Phase | undefined =
    phaseTold === 'setup' && state.phase === 'work' && sameProject && projectId !== undefined
      ? 'work'
      : phaseTold;
  const warnings = v1 ? warningsOf(data['warnings']) : undefined;
  const work = v1 ? workOf(data['work']) : undefined;
  const attention = v1 ? attentionOf(data['attention']) : undefined;
  const active = data['environments'].find(
    (item): item is Dict => isDict(item) && item['active'] === true,
  );
  const environmentName = text(active?.['name']);
  const operations = Array.isArray(data['operations']) ? data['operations'] : [];
  // An operation the mod knows is over stays out, whatever the list still says.
  const open = operations.filter(
    (item): item is Dict =>
      isDict(item) &&
      text(item['handle']) !== undefined &&
      !state.ended.includes(text(item['handle']) ?? ''),
  );
  // Several can be listed (an old one that never ended, next to the test that runs): the one
  // already followed stays, else one of the kind a waiting call is about, else the oldest.
  const first =
    open.find((item) => text(item['handle']) === state.operation?.handle) ??
    (prefer === undefined ? undefined : open.find((item) => text(item['kind']) === prefer)) ??
    open[0];
  const handle = text(first?.['handle']);
  const runs = Array.isArray(data['recentRuns']) ? data['recentRuns'] : [];
  const newest = runs.find(
    (item): item is Dict => isDict(item) && text(item['handle']) !== undefined,
  );
  const lastExecution = text(newest?.['handle']);
  const waiting = v1 ? waitingOf(open) : undefined;

  const skipped = skippedSteps(data['next']['skipped']);
  const {
    project: _project,
    environment: _environment,
    lastExecution: _last,
    hint: _hint,
    nextStep: _nextStep,
    setup: _setup,
    runs: _runs,
    phase: _phase,
    revision: _revision,
    epoch: _epoch,
    warnings: _warnings,
    work: _work,
    attention: _attention,
    waiting: _waiting,
    ...rest
  } = state;
  const setup = setupFacts(data);
  const runsRead = runFacts(data, v1);
  let operation: ModOperation | undefined;
  if (handle !== undefined) {
    const started = Date.parse(text(first?.['startedAt']) ?? '');
    const base: ModOperation =
      state.operation?.handle === handle
        ? state.operation
        : {
            handle,
            kind: text(first?.['kind']) ?? kindOf(handle),
            tool: '',
            startedAt: Number.isFinite(started) ? started : now,
          };
    const { status: _status, label: _label, ...plain } = base;
    const status: OperationStatus | undefined = v1
      ? known(OPERATION_STATUSES, first?.['status'])
      : undefined;
    const label = v1 ? cleanName(first?.['label'], LIMIT.label) : undefined;
    operation = {
      ...plain,
      ...(status === undefined ? {} : { status }),
      ...(label === undefined ? {} : { label }),
    };
  }
  return withOperation(
    touch(
      {
        ...rest,
        ...(projectName !== undefined && projectId !== undefined
          ? { project: { name: projectName, id: projectId } }
          : {}),
        ...(environmentName !== undefined
          ? { environment: { name: environmentName, protected: active?.['protected'] === true } }
          : {}),
        ...(lastExecution === undefined ? {} : { lastExecution }),
        ...(hint === undefined ? {} : { hint }),
        ...(nextStep === undefined ? {} : { nextStep }),
        ...(setup === undefined ? {} : { setup }),
        ...(runsRead === undefined ? {} : { runs: runsRead }),
        ...(phase === undefined ? {} : { phase }),
        ...(revision === undefined ? {} : { revision }),
        ...(epoch === undefined ? {} : { epoch }),
        ...(warnings === undefined ? {} : { warnings }),
        ...(work === undefined ? {} : { work }),
        ...(attention === undefined ? {} : { attention }),
        ...(waiting === undefined || waiting.length === 0 ? {} : { waiting }),
      },
      // The server's word is the step the session is at; what the mod already ticked before it
      // stays, and what lies at or above it is not done. Step 7 is the exception: the server cannot
      // tell whether the report was read, so a tick the mod put there stays (a status read must
      // not undo the report).
      {
        step,
        done: union(
          state.done.filter((done) => done < step || (step === REPORT_STEP && done === step)),
          before(step),
        ),
        skipped,
      },
      now,
    ),
    operation,
  );
}

function reduceOperation(state: ModState, data: unknown, now: number): ModState {
  if (!isDict(data)) return state;
  const handle = text(data['operation']);
  const elapsed = data['elapsed_s'];
  if (handle === undefined || !handle.includes(':') || typeof elapsed !== 'number') return state;
  const current = state.operation;
  // An operation that is over is no longer in progress, and never is again.
  if (ENDED_PHASES.has(text(data['phase']) ?? '')) {
    const over = withEnded(state, handle);
    return over === state ? state : touch(over, {}, now);
  }
  if (state.ended.includes(handle)) return state;
  return touch(
    {
      ...state,
      operation: {
        handle,
        kind: text(data['kind']) ?? kindOf(handle),
        tool: current?.handle === handle ? current.tool : '',
        startedAt: Math.round(now - Math.max(0, elapsed) * 1000),
      },
    },
    {},
    now,
  );
}

/** The same facts, whatever the time: a reading that learned nothing new changes nothing. */
function unchanged(before: ModState, after: ModState): boolean {
  const { updatedAt: _before, ...left } = before;
  const { updatedAt: _after, ...right } = after;
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * A state written by an older version of the mod has no `ended` or `skipped` (or a value that is
 * not a list of handles or of steps): it counts as empty. The same state object comes back when
 * it is fine.
 */
function normalize(state: ModState): ModState {
  const { ended, skipped } = state as { ended?: unknown; skipped?: unknown };
  const endedOk = Array.isArray(ended) && ended.every((item) => typeof item === 'string');
  const skippedOk = Array.isArray(skipped) && skipped.every((item) => typeof item === 'number');
  return endedOk && skippedOk
    ? state
    : { ...state, ...(endedOk ? {} : { ended: [] }), ...(skippedOk ? {} : { skipped: [] }) };
}

export function reduce(state: ModState, signal: Signal, now: number): ModState {
  const base = normalize(state);
  const next = apply(base, signal, now);
  return next === base || unchanged(base, next) ? state : next;
}

function apply(state: ModState, signal: Signal, now: number): ModState {
  if (!isDict(signal)) return state;
  switch (signal.kind) {
    case 'tool':
      return typeof signal.tool === 'string' ? reduceTool(state, signal, now) : state;
    case 'status':
      return reduceStatus(state, signal.data, now, signal.prefer);
    case 'operation':
      return reduceOperation(state, signal.data, now);
    case 'lost': {
      if (typeof signal.handle !== 'string' || !signal.handle.includes(':')) return state;
      const over = withEnded(state, signal.handle);
      return over === state ? state : touch(over, {}, now);
    }
    default:
      return state;
  }
}
