/**
 * The three lists the next panel reads from the status channel (`process_get_status` with `format: "data"`,
 * read-only): the flows of the project and the steps of a flow, the test runs. Pure functions of the data
 * and of the stored project data, with no `$`, no clock and no exception.
 *
 * - What is read: the first 20 flows (`detail: flows`), the first 20 runs (`detail: runs`), the outline
 *   of one flow (`result: { kind: flow }`, whose id is the flow's name). Every text is bounded and passes
 *   `inline`; nothing is unmasked here, the server masks secrets before the data leaves it.
 * - A list is read for a state of the project (its `stamp`); a list read for an older state is read again.
 *
 * Kept for the next panel and not called by anything (see facts.ts).
 */

import { inline } from '../../../mcp/src/render/primitives.js';
import { parseDataBlock } from '../state/signal.js';
import { finite, isDict, list, str } from '../view/tree.js';
import {
  type FlowFact,
  type Loaded,
  type OutlineFacts,
  type ProjectFacts,
  type RunRow,
  type StepFact,
} from './facts.js';
import { sameJson, type ProjectData } from './project.js';

/** Steps the panel keeps of a flow (the status gives at most as many). */
const MAX_STEPS = 150;
const MAX_ITEMS = 20;
const NAME_LIMIT = 200;
const TARGET_LIMIT = 80;
const STEP_NAME_LIMIT = 120;
const PATH_LIMIT = 200;
const VARIABLES = 20;
const VARIABLE_LIMIT = 80;

/**
 * A flow name the conversation can carry: one short line of letters, numbers and a few marks of a name.
 * No quote, backtick, brace, angle bracket or control character, so the name stays a name inside the
 * list the message sends. Another name is shown, and is not marked.
 */
const SAFE_NAME = /^[\p{L}\p{N}][\p{L}\p{N}\p{M} _.:/()+,#&'-]{0,79}$/u;
/** The handle of a run, as `results_get_report` takes it. */
const RUN_HANDLE = /^e-[0-9a-f]{8}$/u;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/u;

const count = (value: unknown): number => {
  const n = finite(value);
  return n === undefined ? 0 : Math.max(0, Math.round(n));
};

/** Whether a handle is one of a run (the only shape the message of a comparison carries). */
export const isRunHandle = (value: string): boolean => RUN_HANDLE.test(value);

/** Whether a flow name can go into a message to the agent exactly as it is. */
export const isSafeFlowName = (value: string): boolean => SAFE_NAME.test(value);

// ---- the stamps: which state of the project a reading was made for -------------------------------

/**
 * The state of the project the list of flows depends on: how many flows, which are on older docs, and
 * the time of the status reading, so that a renamed flow or a changed number of steps (which the
 * counts do not show) is read again with the next status.
 */
export function flowsStamp(project: ProjectFacts | undefined): string {
  return JSON.stringify([project?.counts.flows ?? 0, project?.oldDocs ?? [], project?.asOf ?? '']);
}

/** The state of the project the list of runs depends on: the newest runs and their verdicts. */
export function runsStamp(project: ProjectFacts | undefined): string {
  return JSON.stringify((project?.runs ?? []).map((run) => [run.handle, run.verdict ?? '']));
}

// ---- what is read of the data --------------------------------------------------------------------

/** The flows of `process_get_status` with `detail: flows`; `undefined` for any other data. */
export function flowsLoaded(
  data: unknown,
  project: ProjectFacts | undefined,
): Loaded<FlowFact> | undefined {
  if (!isDict(data) || !isDict(data['section']) || data['section']['kind'] !== 'flows') {
    return undefined;
  }
  const section = data['section'];
  const old = new Set(project?.oldDocs ?? []);
  const seen = new Set<string>();
  const items = list(section['items']).flatMap((item): FlowFact[] => {
    if (!isDict(item)) return [];
    const raw = str(item['name']);
    if (raw === undefined || raw === '') return [];
    const name = inline(raw, NAME_LIMIT);
    if (name === '' || seen.has(name)) return [];
    seen.add(name);
    return [
      {
        name,
        steps: count(item['steps']),
        oldDocs: old.has(name),
        // A name that had to be cut or flattened to be drawn is not the name the server knows.
        ...(name === raw ? {} : { odd: true as const }),
      },
    ];
  });
  return {
    stamp: flowsStamp(project),
    items: items.slice(0, MAX_ITEMS),
    more: count(section['more']),
  };
}

/** The runs of `process_get_status` with `detail: runs`; `undefined` for data without runs. */
export function runsLoaded(
  data: unknown,
  project: ProjectFacts | undefined,
): Loaded<RunRow> | undefined {
  if (!isDict(data) || !Array.isArray(data['recentRuns'])) return undefined;
  const seen = new Set<string>();
  const items = list(data['recentRuns']).flatMap((item): RunRow[] => {
    if (!isDict(item)) return [];
    const handle = str(item['handle']);
    if (handle === undefined || !RUN_HANDLE.test(handle) || seen.has(handle)) return [];
    seen.add(handle);
    const verdict = isDict(item['verdict']) ? str(item['verdict']['state']) : str(item['verdict']);
    const when = str(item['when']);
    return [
      {
        handle,
        target: inline(str(item['target']) ?? '', TARGET_LIMIT),
        ...(verdict === undefined || inline(verdict) === ''
          ? {}
          : { verdict: inline(verdict, 40) }),
        ...(when !== undefined && ISO_TIME.test(when) ? { when } : {}),
      },
    ];
  });
  return {
    stamp: runsStamp(project),
    items: items.slice(0, MAX_ITEMS),
    more: count(data['moreRuns']),
  };
}

const names = (value: unknown): string[] =>
  list(value)
    .flatMap((item) =>
      typeof item === 'string' && inline(item) !== '' ? [inline(item, VARIABLE_LIMIT)] : [],
    )
    .slice(0, VARIABLES);

function stepOf(item: unknown): StepFact | undefined {
  if (!isDict(item)) return undefined;
  const num = str(item['num']);
  if (num === undefined || inline(num, 16) === '') return undefined;
  const kind = item['kind'] === 'request' || item['kind'] === 'pause' ? item['kind'] : 'other';
  const method = str(item['method']);
  const path = str(item['path']);
  const description = str(item['description']);
  return {
    num: inline(num, 16),
    kind,
    name: inline(str(item['name']) ?? '', STEP_NAME_LIMIT),
    ...(method === undefined || inline(method) === '' ? {} : { method: inline(method, 16) }),
    ...(path === undefined || inline(path) === '' ? {} : { path: inline(path, PATH_LIMIT) }),
    ...(description === undefined || inline(description) === ''
      ? {}
      : { description: inline(description, PATH_LIMIT) }),
    uses: names(item['uses']),
    produces: names(item['produces']),
    feeder: names(item['feederVars']),
    statuses: list(item['expectedStatuses'])
      .flatMap((code) => {
        const n = finite(code);
        return n === undefined ? [] : [Math.round(n)];
      })
      .slice(0, VARIABLES),
    validators: names(item['validators']),
  };
}

/** The steps of the data of `process_get_status` with `result: { kind: flow }`, for the flow `flow`. */
export function outlineLoaded(data: unknown, flow: string): OutlineFacts | undefined {
  if (!isDict(data) || !isDict(data['outline']) || !Array.isArray(data['outline']['steps'])) {
    return undefined;
  }
  const outline = data['outline'];
  const steps = list(outline['steps'])
    .flatMap((item) => {
      const step = stepOf(item);
      return step === undefined ? [] : [step];
    })
    .slice(0, MAX_STEPS);
  const total = Math.max(count(outline['stepCount']), steps.length);
  return { flow, steps, total, truncated: outline['truncated'] === true || total > steps.length };
}

/** The panel without the field `key`. */
function without(panel: ProjectData, key: keyof ProjectData): ProjectData {
  return Object.fromEntries(Object.entries(panel).filter(([name]) => name !== key));
}

// ---- keeping what was read -----------------------------------------------------------------------

/** The data with the flows just read. */
export function withFlows(panel: ProjectData, loaded: Loaded<FlowFact> | undefined): ProjectData {
  return loaded === undefined || sameJson(panel.flows, loaded)
    ? panel
    : { ...panel, flows: loaded };
}

/** The data with the runs just read. */
export function withRuns(panel: ProjectData, loaded: Loaded<RunRow> | undefined): ProjectData {
  return loaded === undefined || sameJson(panel.runs, loaded) ? panel : { ...panel, runs: loaded };
}

/** The panel with the steps just read. */
export function withOutline(panel: ProjectData, outline: OutlineFacts | undefined): ProjectData {
  if (outline === undefined || sameJson(panel.outline, outline)) return panel;
  return { ...panel, outline };
}

/** A code of an error answer as the server writes it on its first line: `[backend_unavailable] …`. */
const ERROR_CODE = /^\[([a-z][a-z0-9_]{0,63})\]/u;

/**
 * Why a read of a list gave nothing the list can use, from the answer alone (only for a read that
 * failed): `code:<code>` for an error answer (the code of its first line, `code:error` without one;
 * nothing of its text), `bad_answer` for an answer that is not one data block, `missing` for a data
 * block that lacks what the list reads. `busy` and `exception` are the reader's own (register.ts).
 */
export function readFailure(answer: unknown): string {
  if (
    typeof answer === 'object' &&
    answer !== null &&
    (answer as { isError?: unknown }).isError === true
  ) {
    const content = (answer as { content?: unknown }).content;
    const first = Array.isArray(content)
      ? (content[0] as { text?: unknown } | undefined)
      : undefined;
    const code = typeof first?.text === 'string' ? ERROR_CODE.exec(first.text)?.[1] : undefined;
    return `code:${code ?? 'error'}`;
  }
  return parseDataBlock(answer) === undefined ? 'bad_answer' : 'missing';
}

/** The field of the data each list reads: what a `missing` failure names. */
export const READ_FIELD = { flows: 'section', runs: 'recentRuns', outline: 'outline' } as const;

/**
 * The panel after a read that did not work: marked failed, for this state of the project / this flow,
 * with why (`readFailure`) when it is known.
 */
export function withFailed(
  panel: ProjectData,
  what: 'flows' | 'runs' | 'outline',
  flow?: string,
  why?: string,
): ProjectData {
  const reason = why === undefined ? {} : { why };
  if (what === 'flows') {
    return {
      ...panel,
      flows: {
        stamp: flowsStamp(panel.project),
        failed: true,
        ...reason,
        items: panel.flows?.items ?? [],
        more: panel.flows?.more ?? 0,
      },
    };
  }
  if (what === 'runs') {
    return {
      ...panel,
      runs: {
        stamp: runsStamp(panel.project),
        failed: true,
        ...reason,
        items: panel.runs?.items ?? [],
        more: panel.runs?.more ?? 0,
      },
    };
  }
  return {
    ...panel,
    outline: { flow: flow ?? '', failed: true, ...reason, steps: [], total: 0, truncated: false },
  };
}

/** The panel without what was read of `what`: the next draw asks for it again ("Try again"). */
export function withoutLoaded(panel: ProjectData, what: 'flows' | 'runs' | 'outline'): ProjectData {
  return without(panel, what);
}

// ---- what a read asks for ------------------------------------------------------------------------

/** One read of the status channel the panel wants made (data/reads.ts turns it into arguments). */
export type WantedRead =
  | { readonly kind: 'flows' }
  | { readonly kind: 'runs' }
  | { readonly kind: 'outline'; readonly flow: string };
