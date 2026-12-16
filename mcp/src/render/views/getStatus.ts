// View of `process_get_status`: identity and compatibility, the project with its setup and environments,
// counts, recent runs, operations in progress and the next step. `detail` adds one list.

import type { Translator } from '../../context.js';
import type { EnvironmentState, EnvProbe, SetupState, SlotState } from '../../api/status.js';
import type { OperationSnapshot } from '../../ops/operation.js';
import type { VerdictState } from '../../report/verdict.js';
import { clock, columns, inline, num, VIEW_WIDTH, visibleWidth, wrap } from '../primitives.js';
import { needsInputLines, type NeedsInputView } from './needsInput.js';
import { oldDocsLines } from './oldDocs.js';
import { numberParts, testTime } from './run.js';
import { slotRef } from '../slotRef.js';
import type { AttentionItem, WorkView } from '../../status/workSummary.js';
import type { DocsDiff, DocsSync } from '../../status/docsSync.js';

export interface RunView {
  /** `e-` and the first 8 characters of the id: what `results_get_report` and `results_analyze_run` take. */
  readonly handle: string;
  readonly id: string;
  /** Name of the composition or scenario the run drove. */
  readonly target: string;
  readonly status: string;
  readonly verdict?: VerdictState;
  /** ISO time of the run's start. */
  readonly when: string;
  /** The headline p95 of the run, ms, as `run_list` shows it (the data block only); absent without one. */
  readonly p95_ms?: number;
  /** The environment the run's manifest names, masked (the data block only); absent without one. */
  readonly environment?: string;
}

/** What the text and the data of the status say of an environment, without its id and probe. */
export type EnvironmentFacts = Omit<EnvironmentState, 'id' | 'probe'>;

/** An environment as the status lists it; `checked` is for a client that shows it (the data block only). */
export interface EnvironmentView extends EnvironmentFacts {
  /** How the last connection test of this environment ended (the backend's last probe): no address. */
  readonly check?: EnvProbe;
  /**
   * The answer of the connection check, when that check settled every environment and all answered.
   * @deprecated Use `check` of each environment; removed in `v: 2`.
   */
  readonly checked?: { readonly ok: true; readonly at: string };
}

/**
 * Where the newest finished run stands against the baseline of its scenario and load (the data block
 * only): `none`, `this` (the run is the baseline) or `set` (another run is), and for `set` the change
 * against it when the two can be compared.
 */
export interface LastRunView {
  readonly baseline: 'none' | 'this' | 'set';
  /** Percent, to a tenth; positive: the run is slower. */
  readonly p95_delta_pct?: number;
  /** Percentage points, to a tenth; positive: more of the requests failed. */
  readonly error_delta_pp?: number;
}

export interface OperationView {
  /** What `process_wait` takes: `<kind>:<id>`. */
  readonly handle: string;
  readonly kind: string;
  /** What the row of the operation in the state file says: it runs, or it waits for the user. */
  readonly status: 'running' | 'waiting_user';
  /** The name of the object the operation works on (masked when it was written); absent without one. */
  readonly label?: string;
  readonly startedAt: string;
}

/**
 * Where a project stands, counted at every read (contract `v: 1`; the one place this rule lives):
 * `unbound` has no project; `setup` is a bound project that has not reached work; `work` is one that has.
 * The latch `work_since` of the state file holds work once it was reached, so a later change of the facts
 * (a deleted flow) does not send the project back to setup.
 */
export type Phase = 'unbound' | 'setup' | 'work';

/** The facts of one read the phase is counted from. */
export interface PhaseFacts {
  readonly bound: boolean;
  /** The state file carries `work_since` for the project. */
  readonly workSince: boolean;
  readonly setupComplete: boolean;
  readonly flows: number;
  readonly scenarios: number;
  readonly compositions: number;
  /** Runs the backend lists for the project. */
  readonly runs: number;
}

/**
 * Work is reached when the setup is complete and there is a flow and a scenario or a composition, or when
 * the project has a run (a folder bound to a project with a history).
 */
export function reachedWork(facts: PhaseFacts): boolean {
  const built =
    facts.setupComplete && facts.flows >= 1 && facts.scenarios + facts.compositions >= 1;
  return built || facts.runs >= 1;
}

export function phaseOf(facts: PhaseFacts): Phase {
  if (!facts.bound) return 'unbound';
  return facts.workSince || reachedWork(facts) ? 'work' : 'setup';
}

/**
 * What a warning is about, and the group of the panel it belongs to. `code` is an open list (a client
 * ignores one it does not know); `item` names the one flow or scenario the warning is about, when it is
 * about exactly one.
 */
export type WarningSection = 'project' | 'environments' | 'flows' | 'scenarios';

export interface StatusWarning {
  readonly code:
    | 'docs_differ'
    | 'old_docs'
    | 'needs_input'
    | 'uncertain_fields'
    | 'env_unchecked'
    | 'env_failed'
    | 'env_missing'
    | 'needs_data'
    | 'composition_drifted';
  /** How many of the things the warning is about (flows, fields, scenarios, environments). */
  readonly count: number;
  readonly section: WarningSection;
  /** `blocker`: a test cannot be started well until it is dealt with; `warning`: it can. */
  readonly severity: 'blocker' | 'warning';
  readonly item?: {
    readonly kind: 'flow' | 'scenario' | 'environment' | 'composition';
    readonly id: string;
    readonly name: string;
  };
}

/** What `statusWarnings` reads: counts and the one item, all from the read the status already made. */
export interface WarningFacts {
  readonly phase: Phase;
  readonly environments: number;
  /** The repository's `loadcraft/openapi.json` is not the project's active documentation (`docs`). */
  readonly docsDiffer: boolean;
  /** Environments whose last connection test failed, and those never tested (each by the backend's last probe). */
  readonly envFailed: WarningSubject;
  readonly envNever: WarningSubject;
  readonly oldDocs: WarningSubject;
  readonly needsInput: WarningSubject;
  readonly uncertainFields: number;
  readonly needsData: WarningSubject;
  /** Compositions with an enabled member pinned to an older version of its scenario (the backend's drift). */
  readonly driftedCompositions: WarningSubject;
}

/** The things a warning is about: how many, and the one when there is exactly one (its name masked). */
export interface WarningSubject {
  readonly count: number;
  readonly only?: { readonly id: string; readonly name: string };
}

/**
 * The warnings of a bound project, in a fixed order, one per code. In phase `work` the two that stop a
 * test being started well (no environment left, profile fields to confirm after a new analysis) are
 * blockers; elsewhere everything is a warning.
 */
export function statusWarnings(facts: WarningFacts): StatusWarning[] {
  if (facts.phase === 'unbound') return [];
  const work = facts.phase === 'work';
  const warn = (
    code: StatusWarning['code'],
    section: WarningSection,
    count: number,
    severity: StatusWarning['severity'] = 'warning',
    item?: StatusWarning['item'],
  ): StatusWarning[] =>
    count === 0
      ? []
      : [{ code, count, section, severity, ...(item === undefined ? {} : { item }) }];
  const about = (
    code: StatusWarning['code'],
    section: WarningSection,
    subject: WarningSubject,
    kind: NonNullable<StatusWarning['item']>['kind'],
  ): StatusWarning[] =>
    warn(
      code,
      section,
      subject.count,
      'warning',
      subject.only === undefined ? undefined : { kind, ...subject.only },
    );
  const environment =
    facts.environments === 0
      ? warn('env_missing', 'environments', work ? 1 : 0, 'blocker')
      : [
          ...about('env_failed', 'environments', facts.envFailed, 'environment'),
          ...about('env_unchecked', 'environments', facts.envNever, 'environment'),
        ];
  return [
    ...warn('docs_differ', 'project', facts.docsDiffer ? 1 : 0),
    ...about('old_docs', 'flows', facts.oldDocs, 'flow'),
    ...about('needs_input', 'flows', facts.needsInput, 'flow'),
    ...warn('uncertain_fields', 'project', facts.uncertainFields, work ? 'blocker' : 'warning'),
    ...environment,
    ...about('needs_data', 'scenarios', facts.needsData, 'scenario'),
    ...about('composition_drifted', 'scenarios', facts.driftedCompositions, 'composition'),
  ];
}

/** Why the next step is the next step; the text is `status.next.<hint>`. */
export type NextHint =
  | 'unbound'
  | 'setup_incomplete'
  | 'analysis_done'
  | 'no_flows'
  | 'no_compositions'
  | 'needs_data'
  | 'composition_drifted'
  | 'no_runs'
  | 'no_analysis'
  | 'passed_no_diagnosis'
  | 'all_done';

export interface NextStep {
  /** The tool to call next. */
  readonly step: string;
  readonly hint: NextHint;
  /**
   * What the step is about: the run handle for `no_analysis` and `passed_no_diagnosis`, the handle
   * of the finished analysis for `analysis_done`.
   */
  readonly subject?: string;
  /** The slots `needs_data` waits for, with the keys the data tools take. */
  readonly slots?: readonly { readonly slot: string; readonly label: string }[];
  /** Tools the session does not need at this point (the diagnosis of a test that passed). */
  readonly skipped?: readonly string[];
}

export type StatusSection =
  | {
      readonly kind: 'flows';
      readonly items: { name: string; steps: number }[];
      readonly more: number;
      /** True when a `query` narrowed the list; absent for the whole list. */
      readonly filtered?: true;
    }
  | {
      readonly kind: 'scenarios';
      readonly items: {
        name: string;
        flow: string | null;
        version: number | null;
        selfCheck: string | null;
      }[];
      readonly more: number;
      readonly compositions: string[];
      readonly moreCompositions: number;
      readonly filtered?: true;
    }
  | {
      readonly kind: 'journeys';
      readonly items: {
        name: string;
        pattern: string;
        steps?: readonly string[];
        built?: true;
      }[];
      readonly more: number;
      /** How many journey suggestions are saved before the query. */
      readonly saved: number;
      readonly filtered?: true;
    }
  | {
      readonly kind: 'data';
      readonly items: { scenario: string; slots: SlotState[] }[];
      readonly more: number;
    };

export interface StatusData {
  // The four fields below are set by every read of the server. They are optional in the type because a
  // block written before contract v1 has none of them (no `v` reads as `0`), and a client types both.
  /** Contract number of the block: `1`. */
  readonly v?: 1;
  /** `revision` of the state file at this read; a client drops an answer older than one it has drawn. */
  readonly revision?: number;
  /** `epoch` of the state file: an answer of a different epoch replaces one the client holds, whatever its revision. */
  readonly epoch?: string;
  /** Where the project stands (`Phase`). */
  readonly phase?: Phase;
  /** What needs attention, from the data of this read (`statusWarnings`); empty for an unbound project. */
  readonly warnings?: StatusWarning[];
  /** What the project holds and how it stands; in phase `work` only (`workSummary`). */
  readonly work?: WorkView;
  /** At most five things that need attention first, the heaviest first; in phase `work` only. */
  readonly attention?: AttentionItem[];
  /** Time of the reading (ISO); ages in the view are counted from it. */
  readonly asOf: string;
  readonly identity: {
    readonly userId: string | null;
    /**
     * The API token the plugin calls with; absent on a backend whose tokens carry no scopes, null when the
     * credential is not an API token.
     */
    readonly token?: TokenView | null;
  };
  readonly compat: {
    readonly backendVersion: string;
    readonly apiRevision: number;
    readonly plugin: string;
  };
  readonly project?: { readonly id: string; readonly name: string };
  readonly setup?: SetupState;
  readonly environments: EnvironmentView[];
  readonly counts: {
    readonly flows: number;
    readonly scenarios: number;
    readonly compositions: number;
  };
  /**
   * What flows can be built from, and the journeys already proposed: for a client that offers the
   * choice (the data block only; the text view does not show it).
   */
  readonly path?: {
    readonly docs: boolean;
    readonly recording: boolean;
    readonly frontend: boolean;
    readonly journeys: readonly {
      readonly name: string;
      readonly pattern: string;
      /** What each step does, as `flows_suggest_journeys` showed it (the first 12). */
      readonly steps?: readonly string[];
      /** A flow with this name exists already. */
      readonly built?: true;
    }[];
  };
  /** Newest first; as many as the detail level shows. */
  readonly recentRuns: RunView[];
  /** The first of `recentRuns` against its baseline; absent unless that run has finished and its baseline could be read. */
  readonly lastRun?: LastRunView;
  readonly moreRuns: number;
  /** True when a `query` narrowed the runs of `detail: runs`; absent otherwise. */
  readonly runsFiltered?: true;
  readonly operations: OperationView[];
  readonly section?: StatusSection;
  /**
   * The repository's `loadcraft/openapi.json` against the project's active OpenAPI documentation
   * (`readDocsSync`): `same`, `differs` (with the operations only one side has, masked) or `unknown`
   * (with the reason). Absent without the file, without active documentation, and for `from_panel`.
   */
  readonly docs?: DocsSync;
  /** Flows on an older docs version: the first names and how many more; absent when there is none. */
  readonly oldDocs?: { readonly flows: readonly string[]; readonly more: number };
  /** Flows the generator left open items on, by name, with the definite items. */
  readonly needsInput?: NeedsInputView;
  /** Profile fields the setup analysis was unsure of (its open warning); absent when none. */
  readonly uncertainFields?: readonly string[];
  /**
   * What the workspace remembers of its checks, for a client that shows them (the data block only):
   * present for a bound project (a client that finds it absent has a server that does not tell);
   * `envChecked` is the answer of the last environment check, absent when none ran or when a change
   * of the environments took it back.
   */
  readonly checks?: {
    readonly envChecked?: {
      /** Every environment answered (`true`), one did not (`false`), or none was settled (`null`). */
      readonly ok: boolean | null;
      /** When the check ran (ISO). */
      readonly at: string;
      /** What the check found, masked and cut to one short line. */
      readonly note?: string;
    };
  };
  readonly next: NextStep;
}

/** The API token of the plugin, as the status shows it. */
export interface TokenView {
  /** When it expires (ISO). */
  readonly expiresAt: string;
  /** Whole days left until then, counted from the reading; 0 on its last day. */
  readonly daysLeft: number;
  /** `read`, `run`, `write`, in that order, those it carries. */
  readonly scopes: readonly string[];
}

/** Environments the summary lists before it says how many more there are. */
const SHOWN_ENVIRONMENTS = 8;
const INDENT = '  ';
/** From this many days before its expiry the status says what to do about the token. */
const TOKEN_RENEW_DAYS = 14;

/** The token's scopes and expiry; near the date, what to do before it. Nothing when the backend did not say. */
function tokenLines(token: TokenView | null | undefined, t: Translator): string[] {
  if (token === undefined) return [];
  if (token === null) return wrap(t('status.token.notApiToken'), VIEW_WIDTH, INDENT.length);
  const line = t('status.token', {
    scopes: token.scopes.length === 0 ? '—' : token.scopes.join(', '),
    date: token.expiresAt.slice(0, 10),
    left:
      token.daysLeft <= 0 ? t('status.token.today') : t.plural('status.token.in', token.daysLeft),
  });
  const renew = token.daysLeft <= TOKEN_RENEW_DAYS ? `\n${t('status.token.renew')}` : '';
  return wrap(`${line}${renew}`, VIEW_WIDTH, INDENT.length);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** `30 min ago`, `5 h ago`, `3 days ago`, counted from the reading. */
function ago(when: string, asOf: string, t: Translator): string {
  const elapsed = Date.parse(asOf) - Date.parse(when);
  if (!Number.isFinite(elapsed)) return '—';
  if (elapsed < MINUTE) return t('status.ago.now');
  if (elapsed < HOUR) return t.plural('status.ago.minutes', Math.floor(elapsed / MINUTE));
  if (elapsed < 48 * HOUR) return t.plural('status.ago.hours', Math.floor(elapsed / HOUR));
  return t.plural('status.ago.days', Math.floor(elapsed / (24 * HOUR)));
}

const more = (count: number, t: Translator): string[] =>
  count > 0 ? [INDENT + t('status.listMore', { count: num(count, t.locale) })] : [];

function setupLine(name: string, setup: SetupState | undefined, t: Translator): string {
  const project = t('status.project', { name: inline(name) });
  if (setup === undefined) return project;
  if (setup.complete) return `${project} · ${t('status.setup.complete')}`;
  if (setup.missing.length === 0) return `${project} · ${t('status.setup.incompleteUnknown')}`;
  const missing = setup.missing.map((step) => t(`error.setup_incomplete.part.${step}`)).join(', ');
  return `${project} · ${t('status.setup.incomplete', { missing })}`;
}

function environmentNotes(environment: EnvironmentFacts, t: Translator): string {
  const notes: string[] = [];
  if (environment.isDefault) notes.push(t('status.env.default'));
  if (environment.protected) notes.push(t('status.env.protected'));
  const caps = [
    ...(environment.caps.maxVu === undefined
      ? []
      : [t.plural('status.env.capUsers', environment.caps.maxVu)]),
    ...(environment.caps.maxRps === undefined
      ? []
      : [t.plural('status.env.capRps', environment.caps.maxRps)]),
  ];
  if (caps.length > 0) notes.push(t('status.env.caps', { caps: caps.join(' / ') }));
  else if (environment.protected) notes.push(t('status.env.protectedNoCaps'));
  else if (!environment.isDefault) notes.push(t('status.env.noCaps'));
  if (!environment.active) notes.push(t('status.env.inactive'));
  return notes.join(' · ');
}

function environmentLines(environments: readonly EnvironmentFacts[], t: Translator): string[] {
  const shown = environments.slice(0, SHOWN_ENVIRONMENTS);
  const rows = shown.map((environment) => [
    environment.isDefault ? `${inline(environment.name)} ★` : inline(environment.name),
    environmentNotes(environment, t),
  ]);
  return [...columns(rows), ...more(environments.length - shown.length, t)];
}

/** The verdict on the repository documentation, and what to do when it is not the active one. */
function docsLines(docs: DocsSync | undefined, t: Translator): string[] {
  if (docs === undefined) return [];
  const lines = (text: string): string[] => wrap(text, VIEW_WIDTH, INDENT.length);
  if (docs.state === 'unknown') {
    return lines(t('status.docs.unknown', { file: docs.file, reason: docs.reason }));
  }
  const commit = (value: string | null): string => (value === null ? '—' : value.slice(0, 12));
  const params = {
    file: docs.file,
    repo: t.plural('updateOpenapi.operations', docs.repo.operations),
    repoCommit: commit(docs.repo.commit),
    project: t.plural('updateOpenapi.operations', docs.project.operations),
    projectCommit: commit(docs.project.commit),
    version: inline(docs.project.version),
  };
  if (docs.state === 'same') return lines(t('status.docs.same', params));
  const side = (
    key: 'status.docs.onlyInRepo' | 'status.docs.onlyInProject',
    diff: DocsDiff,
  ): string[] =>
    diff.count === 0
      ? []
      : lines(
          t.plural(key, diff.count, {
            examples: diff.examples.map((example) => inline(example)).join(', '),
            more:
              diff.count > diff.examples.length
                ? t('status.docs.more', { count: diff.count - diff.examples.length })
                : '',
          }),
        );
  return [
    ...lines(t('status.docs.differs', params)),
    ...(docs.onlyInRepo.count === 0 && docs.onlyInProject.count === 0
      ? lines(t('status.docs.sameOperations'))
      : [
          ...side('status.docs.onlyInRepo', docs.onlyInRepo),
          ...side('status.docs.onlyInProject', docs.onlyInProject),
        ]),
    ...lines(t('status.docs.next', { file: docs.file })),
  ];
}

function countsLine(counts: StatusData['counts'], t: Translator): string {
  return [
    t.plural('status.count.flows', counts.flows),
    t.plural('status.count.scenarios', counts.scenarios),
    t.plural('status.count.compositions', counts.compositions),
  ].join(' · ');
}

function runLines(data: StatusData, t: Translator): string[] {
  if (data.recentRuns.length === 0) {
    return [data.runsFiltered === undefined ? t('status.runs.none') : t('status.noMatch.runs')];
  }
  const rows = data.recentRuns.map((run) => [
    INDENT + inline(run.handle),
    inline(run.target),
    run.verdict === undefined ? inline(run.status) : t(`verdict.state.${run.verdict}`),
    ago(run.when, data.asOf, t),
  ]);
  return [t('status.runs.title'), ...columns(rows), ...more(data.moreRuns, t)];
}

function operationLines(data: StatusData, t: Translator): string[] {
  if (data.operations.length === 0) return [];
  const rows = data.operations.map((operation) => [
    INDENT + inline(operation.handle),
    t('status.ops.started', { ago: ago(operation.startedAt, data.asOf, t) }),
  ]);
  return [t('status.ops.title'), ...columns(rows)];
}

function selfCheckText(status: string | null, t: Translator): string {
  if (status === null) return t('status.selfCheck.none');
  const key = `status.selfCheck.${status}`;
  return t.has(key) ? t(key) : t('status.selfCheck.other', { status: inline(status) });
}

/** `label ✓` for a pinned dataset, `label ✕` for one the self-check waits for. */
function slotText(slot: SlotState, t: Translator): string {
  const label = slotRef(slot.label, slot.slot, t);
  if (slot.state === 'bound') return `${label} ✓`;
  if (slot.state === 'missing') return `${label} ✕`;
  return label;
}

/** A name column and a value wrapped under the value column. */
function hanging(rows: readonly (readonly [string, string])[]): string[] {
  const width = Math.max(0, ...rows.map(([name]) => visibleWidth(name)));
  const indent = width + INDENT.length;
  return rows.flatMap(([name, value]) => {
    const [first = '', ...rest] = wrap(value, VIEW_WIDTH - indent - INDENT.length);
    const head = `${INDENT}${name}${' '.repeat(width - visibleWidth(name))}${INDENT}${first}`;
    return [head, ...rest.map((line) => ' '.repeat(indent + INDENT.length) + line)];
  });
}

/** The line of a list the query left empty; none for a list that is empty without one. */
function noMatch(
  list: 'flows' | 'scenarios' | 'journeys',
  filtered: true | undefined,
  t: Translator,
): string[] {
  return filtered === undefined ? [] : [t(`status.noMatch.${list}`)];
}

/** The kind of a proposal: its label when the dictionary has one, the raw kind otherwise. */
function journeyKind(pattern: string, t: Translator): string {
  const key = `suggest.type.${pattern}`;
  return `[${t.has(key) ? t(key) : inline(pattern)}]`;
}

function sectionLines(section: StatusSection, t: Translator): string[] {
  switch (section.kind) {
    case 'flows': {
      if (section.items.length === 0) return noMatch('flows', section.filtered, t);
      const rows = section.items.map((flow, index) => [
        `${INDENT}${String(index + 1)}. ${inline(flow.name)}`,
        t.plural('common.steps', flow.steps),
      ]);
      return [t('status.section.flows'), ...columns(rows), ...more(section.more, t)];
    }
    case 'scenarios': {
      const rows = section.items.map((scenario, index) => [
        `${INDENT}${String(index + 1)}. ${inline(scenario.name)}`,
        t('status.scenario.flow', { flow: scenario.flow === null ? '—' : inline(scenario.flow) }),
        scenario.version === null
          ? ''
          : t('status.scenario.version', { version: scenario.version }),
        selfCheckText(scenario.selfCheck, t),
      ]);
      const compositions =
        section.compositions.length === 0
          ? []
          : wrap(
              t('status.section.compositions', {
                names: section.compositions.map((name) => inline(name)).join(', '),
              }),
              VIEW_WIDTH,
              INDENT.length,
            );
      if (rows.length === 0 && section.compositions.length === 0) {
        return noMatch('scenarios', section.filtered, t);
      }
      return [
        ...(rows.length === 0 ? [] : [t('status.section.scenarios'), ...columns(rows)]),
        ...more(section.more, t),
        ...compositions,
        ...more(section.moreCompositions, t),
      ];
    }
    case 'journeys': {
      if (section.items.length === 0) {
        return section.saved === 0
          ? [t('status.journeys.none')]
          : noMatch('journeys', section.filtered, t);
      }
      const rows = section.items.map((journey, index) => [
        `${INDENT}${String(index + 1)}. ${inline(journey.name)}`,
        journeyKind(journey.pattern, t),
        journey.built === true ? t('status.journeys.built') : '',
      ]);
      return [t('status.section.journeys'), ...columns(rows), ...more(section.more, t)];
    }
    case 'data': {
      if (section.items.length === 0) return [t('status.data.none')];
      return [
        t('status.section.data'),
        ...hanging(
          section.items.map((item) => [
            inline(item.scenario),
            item.slots.map((slot) => slotText(slot, t)).join(' · '),
          ]),
        ),
        ...more(section.more, t),
        INDENT + t('status.data.legend'),
      ];
    }
  }
}

function nextLine(next: NextStep, t: Translator): string[] {
  const subject =
    next.slots === undefined
      ? inline(next.subject ?? '')
      : next.slots.map((item) => slotRef(item.label, item.slot, t)).join(', ');
  const params = { step: next.step, subject };
  return wrap(t(`status.next.${next.hint}`, params), VIEW_WIDTH, INDENT.length);
}

export function renderGetStatus(data: StatusData, t: Translator): string {
  const identity = wrap(
    t('status.identity', {
      user: data.identity.userId === null ? '—' : inline(data.identity.userId),
      version: inline(data.compat.backendVersion),
      revision: data.compat.apiRevision,
    }),
    VIEW_WIDTH,
    INDENT.length,
  );
  const token = tokenLines(data.identity.token, t);
  const project =
    data.project === undefined
      ? []
      : [
          ...wrap(setupLine(data.project.name, data.setup, t), VIEW_WIDTH, INDENT.length),
          ...environmentLines(data.environments, t),
          countsLine(data.counts, t),
          ...docsLines(data.docs, t),
          ...(data.oldDocs === undefined
            ? []
            : oldDocsLines(data.oldDocs.flows, data.oldDocs.more, 'list', t)),
          ...needsInputLines(data.needsInput, t),
          ...runLines(data, t),
          ...(data.uncertainFields === undefined || data.uncertainFields.length === 0
            ? []
            : wrap(
                t('projectProfile.uncertain', {
                  fields: inline(data.uncertainFields.join(', '), 400),
                }),
                VIEW_WIDTH,
                INDENT.length,
              )),
        ];
  const section =
    data.project === undefined || data.section === undefined ? [] : sectionLines(data.section, t);
  return [
    ...identity,
    ...token,
    ...project,
    ...operationLines(data, t),
    ...section,
    ...nextLine(data.next, t),
  ].join('\n');
}

/** One line: the handle, the phase, the time, and the numbers of a test that has them. */
export function renderOperationSnapshot(data: OperationSnapshot, t: Translator): string {
  const phase = data.phase === undefined ? [] : [t(`status.operation.phase.${data.phase}`)];
  const load =
    data.load_elapsed_s === undefined
      ? []
      : [
          t('runStart.progress.test', {
            time: testTime(data.load_elapsed_s, data.planned_s ?? null),
          }),
        ];
  const numbers =
    data.live === undefined
      ? []
      : numberParts(
          {
            rps: data.live.rps,
            p95Ms: data.live.p95_ms,
            errorRate: data.live.error_pct === null ? null : data.live.error_pct / 100,
          },
          true,
          t,
        );
  return [
    t('status.operation.head', { handle: inline(data.operation, 160) }),
    ...phase,
    t('status.operation.since', { time: clock(data.elapsed_s) }),
    ...load,
    ...numbers,
    ...(data.needs_user === undefined
      ? []
      : [t('status.operation.needsUser', { what: inline(data.needs_user, 160) })]),
  ].join(' · ');
}
