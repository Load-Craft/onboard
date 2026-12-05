/**
 * What the mod says in one line when something ends: a test (with the verdict of its SLA when the
 * status says it), an operation that failed, a self-check that passed. Pure: facts in, text out, no `$`,
 * no clock, no exception. The line goes to the transcript (`$.ui.log`, which the model never reads); where a toast
 * is also due (VS Code, or a band that is collapsed) register.ts shows `toast` as well.
 *
 * Every text from the server passes `safe` (the mask the server uses, one line, cut), and an address is
 * kept only when `safeHref` takes it as a link, then shown short: the host and the last part of the path.
 */

import { clock, decimal, type Locale } from '../../mcp/src/render/primitives.js';
import { safeHref } from './data/facts.js';
import type { SelfCheckFacts } from './data/selfCheck.js';
import { LIMIT, safe } from './safe.js';
import type { BarEnd, BarRow } from './state/types.js';
import { barLabel } from './view/bars.js';
import { isTerminal, type OperationSnapshot } from './view/status.js';

/** One thing that happened: `key` tells it from the same thing seen again. */
export interface LoadEvent {
  readonly key: string;
  /** The line of the transcript. */
  readonly line: string;
  /** The same in a few words, for a toast. */
  readonly toast: string;
}

interface Words {
  readonly test: (run: string | undefined) => string;
  readonly finished: string;
  readonly failed: string;
  readonly stopped: (time: string) => string;
  readonly saved: string;
  readonly slaMet: string;
  readonly slaNotMet: string;
  readonly p95: (value: string) => string;
  readonly errors: (value: string) => string;
  readonly operationFailed: (what: string) => string;
  readonly checkPassed: (name: string) => string;
  readonly checkPassedAfterRepair: (name: string) => string;
  readonly steps: (ok: number, total: number, attempt: number) => string;
}

const WORDS: Readonly<Record<Locale, Words>> = {
  en: {
    test: (run) => (run === undefined ? 'test' : `test ${run}`),
    finished: 'finished',
    failed: 'failed',
    stopped: (time) => `stopped after ${time}`,
    saved: 'results so far are saved',
    slaMet: 'SLA met',
    slaNotMet: 'SLA not met',
    p95: (value) => `p95 ${value} ms`,
    errors: (value) => `${value}% errors`,
    operationFailed: (what) => `failed: ${what}`,
    checkPassed: (name) => `self-check ${name}: passed`,
    checkPassedAfterRepair: (name) => `self-check ${name}: passed after repair`,
    steps: (ok, total, attempt) =>
      `${String(ok)}/${String(total)} steps, attempt ${String(attempt)}`,
  },
  pl: {
    test: (run) => (run === undefined ? 'test' : `test ${run}`),
    finished: 'zakończony',
    failed: 'nieudany',
    stopped: (time) => `zatrzymany po ${time}`,
    saved: 'wyniki do tej chwili zapisane',
    slaMet: 'SLA spełnione',
    slaNotMet: 'SLA niespełnione',
    p95: (value) => `p95 ${value} ms`,
    errors: (value) => `${value}% błędów`,
    operationFailed: (what) => `nie udało się: ${what}`,
    checkPassed: (name) => `self-check ${name}: zaliczony`,
    checkPassedAfterRepair: (name) => `self-check ${name}: zaliczony po naprawie`,
    steps: (ok, total, attempt) =>
      `${String(ok)}/${String(total)} kroków, próba ${String(attempt)}`,
  },
};

const PREFIX = 'LoadCraft';
const SEPARATOR = ' · ';

const lineOf = (parts: readonly string[]): string =>
  safe([PREFIX, ...parts].join(SEPARATOR), LIMIT.line);
const toastOf = (parts: readonly string[]): string => safe(parts.join(SEPARATOR), LIMIT.summary);

/** `https://app.example/projects/ID/gatling/executions/ID/live?x` → `app.example/…/live`; no link, no text. */
export function shortLink(href: unknown): string | undefined {
  const link = safeHref(href);
  if (link === undefined) return undefined;
  const [location = ''] = link.slice('https://'.length).split(/[?#]/u);
  const [host = '', ...path] = location.split('/').filter((part) => part !== '');
  const last = path.at(-1);
  return last === undefined ? host : `${host}/…/${last}`;
}

/** The word for the verdict of a run the status named; none for a verdict that says no more than "ended". */
function verdictWord(verdict: string | undefined, words: Words): string | undefined {
  if (verdict === 'sla_passed') return words.slaMet;
  if (verdict === 'sla_failed') return words.slaNotMet;
  return undefined;
}

/**
 * The end of a test, from the snapshot that says it is over (`undefined` for any other snapshot).
 * `verdict` is the state of the verdict of its run, when the status listed the run (`recentRuns`).
 */
export function testEnded(
  snapshot: OperationSnapshot,
  verdict: string | undefined,
  locale: Locale,
): LoadEvent | undefined {
  if (snapshot.kind !== 'test_run' || !isTerminal(snapshot)) return undefined;
  const words = WORDS[locale];
  const test = words.test(snapshot.run);
  const link = shortLink(snapshot.live_url);
  const key = `end:${snapshot.operation}`;
  if (snapshot.phase === 'cancelled') {
    const time = words.stopped(clock(snapshot.load_elapsed_s ?? snapshot.elapsed_s));
    return {
      key,
      line: lineOf([`${test} ${time}`, words.saved, ...(link === undefined ? [] : [link])]),
      toast: toastOf([`${test} ${time}`]),
    };
  }
  if (snapshot.phase === 'failed' || snapshot.phase === 'abandoned') {
    const head = `${test} ${words.failed}`;
    return {
      key,
      line: lineOf([
        ...(snapshot.reason === undefined ? [head] : [`${head}: ${snapshot.reason}`]),
        ...(link === undefined ? [] : [link]),
      ]),
      toast: toastOf([head]),
    };
  }
  const word = verdictWord(verdict, words);
  const live = snapshot.live;
  const numbers = [
    ...(live?.p95_ms == null ? [] : [words.p95(decimal(live.p95_ms, 0, locale))]),
    ...(live?.error_pct == null ? [] : [words.errors(decimal(live.error_pct, 1, locale))]),
  ];
  const head = `${test} ${words.finished}`;
  return {
    key,
    line: lineOf([
      head,
      ...(word === undefined ? [] : [word]),
      ...numbers,
      ...(link === undefined ? [] : [link]),
    ]),
    toast: toastOf([head, ...(word === undefined ? [] : [word])]),
  };
}

/** An operation that failed, from the bar that ran out: what it was and the stage it reached. */
export function operationFailed(
  row: BarRow,
  end: BarEnd | undefined,
  locale: Locale,
): LoadEvent | undefined {
  if (end !== 'failed') return undefined;
  const words = WORDS[locale];
  const what = barLabel(row, locale);
  const stage = row.stage === '' ? [] : [row.stage];
  return {
    key: `failed:${row.handle ?? row.call}`,
    line: lineOf([words.operationFailed(what), ...stage]),
    toast: toastOf([words.operationFailed(what)]),
  };
}

const IN_FLIGHT: readonly string[] = ['pending', 'running', 'repairing'];

/** What was last seen of each scenario of a self-check: its status, by the id of the scenario. */
export type CheckMemory = ReadonlyMap<string, string>;

/**
 * The scenarios of a self-check view that passed since the last view the memory holds: only a scenario seen
 * under way that is now passed is news (a view that was already over when first read is history).
 */
export function checksPassed(
  memory: CheckMemory,
  facts: SelfCheckFacts,
  locale: Locale,
): { readonly events: LoadEvent[]; readonly memory: CheckMemory } {
  const words = WORDS[locale];
  const events: LoadEvent[] = [];
  for (const scenario of facts.scenarios) {
    const before = memory.get(scenario.id);
    const passed = scenario.status === 'passed' || scenario.status === 'passed_after_repair';
    if (!passed || before === undefined || !IN_FLIGHT.includes(before)) continue;
    const results = scenario.runs.at(-1)?.results ?? [];
    const ok = results.filter((item) => item.result === 'ok').length;
    const total = scenario.steps.length;
    const name = safe(scenario.name, LIMIT.name);
    const head =
      scenario.status === 'passed_after_repair'
        ? words.checkPassedAfterRepair(name)
        : words.checkPassed(name);
    events.push({
      key: `check:${facts.key}:${scenario.id}:${String(scenario.run)}`,
      line: lineOf([head, ...(total === 0 ? [] : [words.steps(ok, total, scenario.run)])]),
      toast: toastOf([head]),
    });
  }
  const next = new Map(memory);
  for (const scenario of facts.scenarios) next.set(scenario.id, scenario.status);
  return { events, memory: next };
}
