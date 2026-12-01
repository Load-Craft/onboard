/**
 * The cards the mod makes, on the card component (types.ts), from facts it reads anyway: the last
 * reading of an operation (the poll), the data of the report of a test that finished (one read, see
 * `needsVerdict`), how a bar ended, the self-check view of a read of the bars and the status data
 * block (`oldDocs`, `uncertainFields`). Pure: no `$`, no clock (the time comes in), no exception.
 *
 * Every text goes through the sieve (`safe`): one line, the shapes of secrets masked, cut. A card
 * holds only what is safe to draw: a name of a flow, of a profile field or of a step, a kind of
 * operation, numbers, and a reason the server already worded and masked. Never an argument of a call,
 * never a value of a field. A question for Claude is a fixed English text made here from constants,
 * with a handle in it only when it is one (`isHandle`, `isRunHandle`); `cardQuestion` is the guard the
 * mod puts every question through before it reaches the conversation.
 */

import type { Locale } from '../i18n.js';
import { isRunHandle } from '../pane/lists.js';
import {
  FLOW_METHODS,
  MAX_MARKED_JOURNEYS,
  pathFacts,
  runLink,
  type FlowMethod,
  type JourneyFact,
  type PathFacts,
  type RunRow,
} from '../pane/tabs.js';
import { MAX_SAMPLES } from '../series.js';
import { isStepQuestion } from '../pane/choice.js';
import {
  checkState,
  failedStep,
  type ScenarioCheckFact,
  type SelfCheckFacts,
} from '../pane/selfCheck.js';
import { isHandle } from '../state/signal.js';
import type { BarEnd } from '../state/types.js';
import { finite, isDict, list, str } from '../view/tree.js';
import {
  isTerminal,
  kindLabel,
  MAX_REASON,
  progressParts,
  type OperationSnapshot,
} from '../view/status.js';
import { formatNum } from './format.js';
import { LIMIT, NOT_CONSENT, safe } from './safe.js';
import { cardTexts } from './texts.js';
import {
  CHOICE_MARK,
  CHOICE_MARK_ALL,
  kept,
  type BlockSpec,
  type ButtonSpec,
  type CardRole,
  type CardSpec,
  type Cell,
  type ChoiceItem,
  type Mark,
  type Num,
  type SafeText,
} from './types.js';

/** The kinds of card the mod makes, by the start of their key. */
export type CardKind =
  | 'run-live'
  | 'run-end'
  | 'end'
  | 'check'
  | 'docs'
  | 'profile'
  | 'env'
  | 'data'
  | 'next'
  | 'compare';

const MINUTE = 60_000;
/** How long a card stays when nobody closes it. */
const FOR = {
  success: 30 * MINUTE,
  stopped: 10 * MINUTE,
  failed: 60 * MINUTE,
} as const;

/** Names a card lists at most; the rest is counted. */
const MAX_NAMES = 9;
/** Thresholds the table of an unmet SLA shows; the rest is counted. */
const MAX_THRESHOLDS = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

export interface MakeContext {
  readonly locale: Locale;
  /** Epoch milliseconds: when the card is made. */
  readonly now: number;
}

// ---- the questions for Claude ------------------------------------------------------------------------
// Fixed English (a skill reads them). Each says it is a question of the user and not a consent.

function whyMessage(handle: string): string {
  return (
    `The user asks in the LoadCraft card why the operation ${JSON.stringify(handle)} failed. ` +
    'Read it with process_get_status (operation) and explain the cause in plain words; ' +
    `do not start it again without asking. ${NOT_CONSENT}`
  );
}

function reportMessage(run: string): string {
  return (
    `The user asks in the LoadCraft card for the report of the test run "${run}". Call ` +
    `results_get_report with run_id "${run}" and show it. It only reads. ${NOT_CONSENT}`
  );
}

export function baselineMessage(run: string): string {
  return (
    `The user asks in the LoadCraft card to compare the test run "${run}" with its baseline. ` +
    `Call results_get_report with run_id "${run}" and compare_to "baseline", and show the ` +
    'comparison. If no baseline is pinned, say so; pinning one (results_set_baseline) needs the ' +
    `user's consent in its own card. ${NOT_CONSENT}`
  );
}

function slaMessage(run: string): string {
  return (
    `The user asks in the LoadCraft card why the test run "${run}" did not meet its thresholds. ` +
    `Read its report with results_get_report (run_id "${run}") and explain in plain words which ` +
    'thresholds failed and the likely cause. Do not start results_analyze_run or another test ' +
    `without asking. ${NOT_CONSENT}`
  );
}

const PREVIEW_MESSAGE =
  'The user asks in the LoadCraft card for a preview of moving the flows that are on an older ' +
  'version of the API documentation onto the current one. Call flows_migrate_docs with ' +
  'preview: true (it saves nothing) and show what would change. Do not apply the migration; ' +
  `that needs the user's consent in its own card. ${NOT_CONSENT}`;

const PROFILE_MESSAGE =
  'The user asks in the LoadCraft card to go through the profile fields the project analysis was ' +
  'unsure of. Read them with project_get and ask the user about each one; change a field only ' +
  `with project_set_profile after the user confirms its value. ${NOT_CONSENT}`;

const ENV_MESSAGE =
  "The user asks in the LoadCraft card to test the connection of the project's environments. Say " +
  "that project_check_env sends a few probe requests to the target from LoadCraft's servers, and " +
  `call it only after the user agrees in the chat. ${NOT_CONSENT}`;

const ENV_WHY_MESSAGE =
  'The user asks in the LoadCraft card why the environment check of the project failed. Read the ' +
  'environments with project_get_envs and explain in plain words what did not answer and what ' +
  `the user can change; do not change an environment without asking. ${NOT_CONSENT}`;

const DATA_MESSAGE =
  'The user asks in the LoadCraft card to prepare the test data the scenarios wait for. Call ' +
  'data_check_readiness and show which slots need data and the ways to fill them; create or ' +
  `generate a dataset only after the user chooses, with its own consent. ${NOT_CONSENT}`;

const FIXED_QUESTIONS: readonly string[] = [
  PREVIEW_MESSAGE,
  PROFILE_MESSAGE,
  ENV_MESSAGE,
  ENV_WHY_MESSAGE,
  DATA_MESSAGE,
];

/**
 * `text` when it is one of the fixed questions of the cards (with the handle it names, when that is
 * one), `undefined` for any other text: a card read back from the state can carry no other words to
 * Claude, whoever wrote it.
 */
export function cardQuestion(text: string): string | undefined {
  if (FIXED_QUESTIONS.includes(text)) return text;
  const named = /"([^"]*)"/u.exec(text)?.[1];
  if (named === undefined) return undefined;
  const step = Number(/\bstep (\d{1,3}) \(counted from 1\b/u.exec(text)?.[1]);
  const made = [
    ...(isHandle(named) ? [whyMessage(named)] : []),
    ...(isRunHandle(named)
      ? [
          reportMessage(named),
          baselineMessage(named),
          slaMessage(named),
          checkMessage(named),
          ...(isStepQuestion(named, step) ? [stepQuestion(named, step)] : []),
        ]
      : []),
  ];
  return made.includes(text) ? text : undefined;
}

// ---- small helpers -------------------------------------------------------------------------------

/** `e-3f9a12c4` for `test_run:<uuid>`, as the server names executions; `undefined` otherwise. */
export function runOf(operation: string): string | undefined {
  const [kind, id] = operation.split(':', 2);
  if (kind !== 'test_run' || id === undefined || !UUID.test(id)) return undefined;
  const run = `e-${id.slice(0, 8).toLowerCase()}`;
  return isRunHandle(run) ? run : undefined;
}

/** The uuid of a test that completed: its report holds the verdict, read once. `undefined` for any other snapshot. */
export function needsVerdict(snapshot: OperationSnapshot): string | undefined {
  if (snapshot.kind !== 'test_run' || snapshot.phase !== 'completed') return undefined;
  const id = snapshot.operation.slice('test_run:'.length);
  return snapshot.operation.startsWith('test_run:') && UUID.test(id) ? id : undefined;
}

const ask = (text: string): { readonly kind: 'ask'; readonly text: SafeText } => ({
  kind: 'ask',
  text: safe(text, LIMIT.ask),
});

const button = (
  id: string,
  label: string,
  action: ButtonSpec['action'],
  over: Partial<ButtonSpec> = {},
): ButtonSpec => ({ id, label: safe(label, LIMIT.label), action, ...over });

const primary = { tone: 'primary', rank: 'primary' } as const;

const figure = (value: number | undefined, format: Num['format'], approx = false): Num => ({
  value: value ?? null,
  format,
  ...(approx ? { approx: true as const } : {}),
});

/** A short stable fingerprint (FNV-1a), so that the same list of names is the same key. */
function fingerprint(parts: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const char of parts.join('\u0000')) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function strings(value: unknown): string[] {
  return list(value).filter(
    (item): item is string => typeof item === 'string' && safe(item) !== '',
  );
}

const namesBlock = (names: readonly string[], more: number): BlockSpec => ({
  kind: 'names',
  items: names.slice(0, MAX_NAMES).map((name) => safe(name, LIMIT.name)),
  more: more + Math.max(0, names.length - MAX_NAMES),
});

/** The reason of a failure: one line on the card, the whole after "more"; none: say to ask. */
function reasonBlock(reason: string | undefined, locale: Locale): BlockSpec {
  const t = cardTexts(locale);
  if (reason === undefined || safe(reason) === '') {
    return { kind: 'line', text: safe(t('card.end.noReason'), LIMIT.line) };
  }
  return {
    kind: 'details',
    summary: safe(reason, LIMIT.summary),
    full: safe(reason, LIMIT.full),
  };
}

// ---- K1: a test that runs ------------------------------------------------------------------------

/** What the line of a request of the user is cut to. */
const MAX_WANTED = 120;

/** The key of the card of a test that runs: `run-live:<handle>`. */
export const liveKey = (operation: string): string => `run-live:${operation}`;

/**
 * K1 (`run-live:<handle>`): a test that builds or runs, from one reading of the poll and the series of
 * its requests per second. Pinned in front of the deck and without an expiry of its own: the deck
 * drops it when the mod no longer follows the test, and K2 takes its place when the test ends.
 * Target and environment are only those of the reading (the server saved them when the test started):
 * never the active environment of the session, because the test may have started on another one.
 * The address of the live view is kept out of the card; the card says only that it is there. `undefined`
 * for anything but a test that has not ended.
 */
export function liveCard(
  snapshot: OperationSnapshot,
  series: readonly number[],
  context: MakeContext,
): CardSpec | undefined {
  if (snapshot.kind !== 'test_run' || isTerminal(snapshot)) return undefined;
  const { locale, now } = context;
  const t = cardTexts(locale);
  const building = snapshot.phase === 'building' || snapshot.phase === 'pending';
  const { load_elapsed_s: done, planned_s: planned } = snapshot;
  const timed = done !== undefined && planned !== undefined && planned > 0;
  const run =
    snapshot.run !== undefined && isRunHandle(snapshot.run)
      ? snapshot.run
      : runOf(snapshot.operation);
  const names = [
    snapshot.target === undefined ? '' : snapshot.target.name,
    ...(snapshot.environment === undefined ? [] : [snapshot.environment.name]),
  ].filter((name, index) => index === 0 || name !== '');
  const wanted =
    snapshot.needs_user === undefined ? undefined : safe(snapshot.needs_user, MAX_WANTED);
  const right = timed
    ? `${formatNum(figure(done, 'clock'), locale)} / ${formatNum(figure(planned, 'clock'), locale)}`
    : (progressParts(snapshot, locale)[0] ?? '');
  const shown = series.slice(-MAX_SAMPLES);
  const top = shown.length === 0 ? undefined : Math.max(...shown);
  const link = snapshot.live_url !== undefined && runLink(`↗ ${snapshot.live_url}`) !== undefined;
  const chart = shown.length >= 2;
  // The one row of a narrow bar: `Test trwa 67% · 690/s`.
  const glance = [
    timed && !building
      ? `${String(Math.round(Math.min(1, Math.max(0, done / planned)) * 100))}%`
      : '',
    snapshot.live?.rps === undefined || snapshot.live.rps === null
      ? ''
      : `${formatNum(figure(snapshot.live.rps, 'rate'), locale)}/s`,
  ]
    .filter((part) => part !== '')
    .join(' · ');
  return {
    key: liveKey(snapshot.operation),
    role: wanted === undefined || wanted === '' ? 'info' : 'warning',
    priority: 0,
    pinned: true,
    title: safe(t(building ? 'card.live.building' : 'card.live.title'), LIMIT.title),
    ...(glance === '' ? {} : { glance: safe(glance, LIMIT.part) }),
    meta: {
      ...(names.length > 0 && names.some((name) => name !== '')
        ? { context: names.map((name) => safe(name, LIMIT.name)) }
        : {}),
      ...(snapshot.environment?.protected === true ? { protectedEnv: true } : {}),
      ...(run === undefined ? {} : { id: { text: safe(run, LIMIT.part), cut: 'never' as const } }),
      ...(timed
        ? {
            count: safe(
              t('card.live.left', {
                time: formatNum(figure(Math.max(0, planned - done), 'clock'), locale),
              }),
              LIMIT.part,
            ),
          }
        : { at: now - snapshot.elapsed_s * 1000, atLabel: 'start' as const }),
    },
    body: [
      {
        kind: 'progress',
        right: safe(right, LIMIT.part),
        ...(timed && !building ? { fraction: Math.min(1, Math.max(0, done / planned)) } : {}),
      },
      ...(snapshot.live === undefined
        ? [
            {
              kind: 'line' as const,
              text: safe(t('card.live.noNumbers'), LIMIT.line),
            },
          ]
        : lastReading(snapshot, locale)),
      ...(wanted === undefined || wanted === ''
        ? []
        : [
            {
              kind: 'details' as const,
              summary: safe(t('card.live.needsUser', { what: wanted }), LIMIT.summary),
              full: safe(t('card.live.needsUser', { what: wanted }), LIMIT.full),
            },
          ]),
      ...(chart || link
        ? [
            {
              kind: 'spark' as const,
              series: shown,
              ...(chart
                ? {
                    label: safe(t('card.live.rps'), LIMIT.chip),
                    note: safe(
                      t('card.live.top', {
                        value: formatNum(figure(top, 'rate'), locale),
                      }),
                      LIMIT.part,
                    ),
                  }
                : {}),
              ...(link ? { link: safe(t('card.live.open'), LIMIT.part) } : {}),
            },
          ]
        : []),
    ],
    buttons: [
      button(
        'stop',
        t('card.action.stop'),
        kept({
          kind: 'custom',
          name: 'run.stop',
          params: { operation: snapshot.operation },
        }),
        { tone: 'danger' },
      ),
      button('hide', t('card.action.hide'), { kind: 'dismiss' }, { rank: 'closing' }),
    ],
  };
}

// ---- K2: the end of a test -----------------------------------------------------------------------

/** What is known of the verdict of a test that completed: being read, read (the data), or the read failed. */
export type VerdictRead =
  | { readonly state: 'checking' }
  | { readonly state: 'read'; readonly data: unknown }
  | { readonly state: 'failed' };

type VerdictState =
  | 'sla_passed'
  | 'sla_failed'
  | 'invariants_violated'
  | 'completed_with_errors'
  | 'sla_not_judged'
  | 'run_failed';

const VERDICTS: Readonly<Record<VerdictState, { role: CardRole; priority: number }>> = {
  sla_failed: { role: 'failure', priority: 1 },
  invariants_violated: { role: 'failure', priority: 1 },
  run_failed: { role: 'failure', priority: 1 },
  completed_with_errors: { role: 'warning', priority: 2 },
  sla_not_judged: { role: 'warning', priority: 2 },
  sla_passed: { role: 'success', priority: 4 },
};

const isVerdict = (value: string | undefined): value is VerdictState =>
  value !== undefined && Object.hasOwn(VERDICTS, value);

interface Threshold {
  readonly name: string;
  readonly unit: string;
  readonly value: number | null;
  readonly limit?: number;
  readonly limitTo?: number;
  readonly pass: boolean;
}

function thresholdsOf(data: Readonly<Record<string, unknown>>, locale: Locale): Threshold[] {
  const t = cardTexts(locale);
  return list(data['thresholds']).flatMap((item) => {
    if (!isDict(item) || typeof item['pass'] !== 'boolean') return [];
    const kind = str(item['kind']);
    const percentile = finite(item['percentile']);
    const stat = str(item['stat']);
    const label = str(item['label']);
    const name =
      kind === 'percentile' && percentile !== undefined
        ? `p${String(percentile)}`
        : kind === 'stat' && stat !== undefined && ['mean', 'min', 'max', 'std_dev'].includes(stat)
          ? t(`card.result.metric.${stat}`)
          : kind === 'failed_percent'
            ? t('card.result.metric.failed')
            : (label ?? t('card.result.metric.other'));
    const limit = finite(item['limit']);
    const limitTo = finite(item['limitTo']);
    return [
      {
        name,
        unit: str(item['unit']) ?? '',
        value: finite(item['value']) ?? null,
        ...(limit === undefined ? {} : { limit }),
        ...(limitTo === undefined ? {} : { limitTo }),
        pass: item['pass'],
      },
    ];
  });
}

const FORMAT_OF: Readonly<Record<string, Num['format']>> = {
  ms: 'ms',
  percent: 'pct',
  count: 'int',
  requests_per_second: 'rate',
};

/** A row of the table: the name, the value, how it stands to the bound, the sign. */
function thresholdRow(threshold: Threshold, locale: Locale): Cell[] {
  const format = FORMAT_OF[threshold.unit] ?? 'rate';
  const shown = (value: number): string => formatNum({ value, format }, locale);
  const { value, limit, limitTo } = threshold;
  const bound =
    limit === undefined
      ? ''
      : limitTo !== undefined
        ? `${shown(limit)}–${shown(limitTo)}`
        : value === null
          ? shown(limit)
          : `${value > limit ? '>' : value < limit ? '<' : '='} ${shown(limit)}`;
  const sign: Mark = threshold.pass ? 'ok' : 'bad';
  return [safe(threshold.name, LIMIT.cell), { value, format }, safe(bound, LIMIT.cell), { sign }];
}

/** The figures of the last reading of the poll: requests/s, p95, errors. */
function lastReading(snapshot: OperationSnapshot, locale: Locale): BlockSpec[] {
  const { live } = snapshot;
  if (live === undefined) return [];
  const t = cardTexts(locale);
  const chip = (key: string, value: Num) => ({
    label: safe(t(key), LIMIT.chip),
    value,
  });
  return [
    {
      kind: 'stats',
      chips: [
        chip('card.result.label.rate', figure(live.rps ?? undefined, 'rate')),
        chip('card.result.label.p95', figure(live.p95_ms ?? undefined, 'ms', true)),
        chip('card.result.label.errors', figure(live.error_pct ?? undefined, 'pct')),
      ],
    },
  ];
}

function status(
  badge: string,
  tone: CardRole,
  over: { readonly note?: string; readonly aside?: string } = {},
): BlockSpec {
  return {
    kind: 'status',
    badge: safe(badge, LIMIT.badge),
    tone,
    ...(over.note === undefined ? {} : { note: safe(over.note, LIMIT.line) }),
    ...(over.aside === undefined ? {} : { aside: safe(over.aside, LIMIT.part) }),
  };
}

/** The body of a verdict that was read: the badge, then the unmet thresholds or the numbers of the report. */
function verdictBody(
  state: VerdictState,
  data: Readonly<Record<string, unknown>>,
  locale: Locale,
): BlockSpec[] {
  const t = cardTexts(locale);
  const thresholds = thresholdsOf(data, locale);
  const met = thresholds.filter((item) => item.pass).length;
  const aside =
    thresholds.length === 0
      ? undefined
      : `${t('card.result.thresholds', { met, all: thresholds.length })} ${met === thresholds.length ? '✓' : '✗'}`;
  const head = status(t(`card.result.badge.${state}`), VERDICTS[state].role, {
    ...(aside === undefined ? {} : { aside }),
  });
  if (state === 'sla_failed' && thresholds.some((item) => !item.pass)) {
    const ordered = [...thresholds.filter((i) => !i.pass), ...thresholds.filter((i) => i.pass)];
    const rest = ordered.length - MAX_THRESHOLDS;
    return [
      head,
      {
        kind: 'table',
        columns: [
          { align: 'left', max: 10 },
          { align: 'right', max: 12 },
          { align: 'left', max: 14 },
          { align: 'left', max: 1 },
        ],
        rows: ordered.slice(0, MAX_THRESHOLDS).map((item) => thresholdRow(item, locale)),
        ...(rest > 0 ? { more: safe(t('card.result.more', { count: rest }), LIMIT.part) } : {}),
      },
    ];
  }
  const requests = isDict(data['requests']) ? data['requests'] : {};
  const latency = isDict(data['latency']) ? data['latency'] : {};
  const run = isDict(data['run']) ? data['run'] : {};
  const pairs = (
    [
      ['card.result.label.rate', finite(requests['perSecond']), 'rate', false],
      ['card.result.label.p95', finite(latency['p95']), 'ms', latency['estimate'] === true],
      ['card.result.label.total', finite(requests['total']), 'int', false],
      ['card.result.label.errors', finite(requests['errorPct']), 'pct', false],
      ['card.result.label.time', finite(run['durationS']), 'clock', false],
    ] as const
  ).flatMap(([key, value, format, approx]) =>
    value === undefined
      ? []
      : [
          {
            label: safe(t(key), LIMIT.rowLabel),
            value: figure(value, format, approx),
          },
        ],
  );
  return pairs.length === 0 ? [head] : [head, { kind: 'grid', pairs }];
}

/**
 * K2, the card of a test that ended (`run-end:<handle>`): `completed` with its verdict (being read,
 * read, or unknown when the read failed), `failed`/`abandoned` with the reason, `cancelled` with the
 * time it ran. `undefined` for anything else.
 */
export function resultCard(
  snapshot: OperationSnapshot,
  verdict: VerdictRead | undefined,
  context: MakeContext,
): CardSpec | undefined {
  if (snapshot.kind !== 'test_run' || snapshot.phase === undefined) return undefined;
  const { locale, now } = context;
  const t = cardTexts(locale);
  const run = runOf(snapshot.operation);
  const base = {
    key: `run-end:${snapshot.operation}`,
    meta: {
      ...(run === undefined ? {} : { id: { text: safe(run, LIMIT.part), cut: 'never' as const } }),
      at: now,
    },
  };
  const close = button('close', t('card.action.close'), { kind: 'dismiss' }, { rank: 'closing' });
  const report = (over: Partial<ButtonSpec> = {}): ButtonSpec[] =>
    run === undefined
      ? []
      : [button('report', t('card.action.report'), ask(reportMessage(run)), over)];
  const baseline = (over: Partial<ButtonSpec> = {}): ButtonSpec[] =>
    run === undefined
      ? []
      : [
          button('baseline', t('card.action.baseline'), ask(baselineMessage(run)), {
            short: safe(t('card.action.baselineShort'), LIMIT.short),
            ...over,
          }),
        ];
  // K10 opens from here with this run marked; the card stays, the list to pick from comes in front of it.
  const other = (): ButtonSpec[] =>
    run === undefined
      ? []
      : [
          button(
            'other',
            t('card.action.compareOther'),
            kept({ kind: 'custom', name: OPEN_COMPARE, params: { run } }),
            { short: safe(t('card.action.compareOtherShort'), LIMIT.short) },
          ),
        ];
  const why = isHandle(snapshot.operation)
    ? [button('ask', t('card.action.ask'), ask(whyMessage(snapshot.operation)), primary)]
    : [];

  switch (snapshot.phase) {
    case 'failed':
    case 'abandoned':
      return {
        ...base,
        role: 'failure',
        priority: 1,
        title: safe(t('card.result.failed'), LIMIT.title),
        body: [reasonBlock(snapshot.reason, locale)],
        buttons: [...why, close],
        expiresAt: now + FOR.failed,
      };
    case 'cancelled': {
      const ran = snapshot.load_elapsed_s ?? snapshot.elapsed_s;
      return {
        ...base,
        role: 'neutral',
        priority: 3,
        title: safe(t('card.result.stopped'), LIMIT.title),
        body: [
          status('', 'neutral', {
            note: t('card.result.stoppedAfter', {
              time: formatNum(figure(ran, 'clock'), locale),
            }),
            ...(snapshot.live === undefined ? {} : { aside: t('card.result.lastReading') }),
          }),
          ...lastReading(snapshot, locale),
        ],
        buttons: [...report(primary), close],
        expiresAt: now + FOR.stopped,
      };
    }
    case 'completed':
      break;
    default:
      return undefined;
  }

  const title = safe(t('card.result.title'), LIMIT.title);
  if (verdict === undefined || verdict.state === 'checking') {
    return {
      ...base,
      role: 'neutral',
      priority: 3,
      title,
      body: [
        status('', 'neutral', {
          note: t('card.result.checking'),
          ...(snapshot.live === undefined ? {} : { aside: t('card.result.lastReading') }),
        }),
        ...lastReading(snapshot, locale),
      ],
      buttons: [
        ...report(primary),
        ...baseline({
          disabled: {
            reason: safe(t('card.result.waitVerdict'), LIMIT.reason),
          },
        }),
        ...other(),
        close,
      ],
      expiresAt: now + FOR.success,
    };
  }
  const data = verdict.state === 'read' && isDict(verdict.data) ? verdict.data : undefined;
  const state =
    data !== undefined && isDict(data['verdict']) ? str(data['verdict']['state']) : undefined;
  if (data === undefined || !isVerdict(state)) {
    return {
      ...base,
      role: 'warning',
      priority: 2,
      title,
      body: [
        status(t('card.result.badge.unknown'), 'warning', {
          note: t('card.result.unread'),
          ...(snapshot.live === undefined ? {} : { aside: t('card.result.lastReading') }),
        }),
        ...lastReading(snapshot, locale),
      ],
      buttons: [...report(primary), ...baseline(), ...other(), close],
      expiresAt: now + FOR.failed,
    };
  }
  const { role, priority } = VERDICTS[state];
  const unmet =
    state === 'sla_failed' || state === 'invariants_violated' || state === 'completed_with_errors';
  const question =
    run === undefined
      ? []
      : unmet
        ? [button('ask', t('card.action.ask'), ask(slaMessage(run)), primary)]
        : state === 'run_failed'
          ? why
          : [];
  return {
    ...base,
    role,
    priority,
    title,
    body: verdictBody(state, data, locale),
    buttons: [
      ...question,
      ...report(question.length === 0 ? primary : {}),
      ...(state === 'run_failed' ? [] : [...baseline(), ...other()]),
      close,
    ],
    expiresAt: now + (role === 'success' ? FOR.success : FOR.failed),
  };
}

// ---- K3: an operation other than a test that failed ----------------------------------------------------

const kindOfHandle = (handle: string): string => handle.slice(0, Math.max(0, handle.indexOf(':')));

/** K3 (`end:<handle>`): what failed, the handle, the reason (masked) and a question to Claude. */
export function failedCard(
  handle: string,
  kind: string,
  reason: string | undefined,
  context: MakeContext,
): CardSpec {
  const t = cardTexts(context.locale);
  return {
    key: `end:${handle}`,
    role: 'failure',
    priority: 1,
    title: safe(t('card.end.failed', { what: kindLabel(kind, context.locale) }), LIMIT.title),
    meta: {
      id: { text: safe(handle, LIMIT.part), cut: 'middle' },
      at: context.now,
    },
    body: [
      reasonBlock(
        reason === undefined ? undefined : reason.slice(0, MAX_REASON * 2),
        context.locale,
      ),
    ],
    buttons: [
      ...(isHandle(handle)
        ? [button('ask', t('card.action.ask'), ask(whyMessage(handle)), primary)]
        : []),
      button('close', t('card.action.close'), { kind: 'dismiss' }, { rank: 'closing' }),
    ],
    expiresAt: context.now + FOR.failed,
  };
}

/** K3 for an operation whose bar ended badly (the server's `ended` list); a test is left to K2. */
export function cardOfEnd(
  handle: string,
  kind: string | undefined,
  end: BarEnd,
  context: MakeContext,
): CardSpec | undefined {
  const what = kind ?? kindOfHandle(handle);
  if (end !== 'failed' || what === 'test_run') return undefined;
  return failedCard(handle, what, undefined, context);
}

/** The card of the end of an operation read by the poll: K2 for a test, K3 for any other that failed. */
export function cardOfSnapshot(
  snapshot: OperationSnapshot,
  verdict: VerdictRead | undefined,
  context: MakeContext,
): CardSpec | undefined {
  if (snapshot.kind === 'test_run') return resultCard(snapshot, verdict, context);
  if (snapshot.phase !== 'failed' && snapshot.phase !== 'abandoned') return undefined;
  return failedCard(snapshot.operation, snapshot.kind, snapshot.reason, context);
}

// ---- K4: the self-check --------------------------------------------------------------------------

/** The states of a scenario that end with a card that stays: the check did not pass (or cannot). */
const CHECK_FAILURES: readonly string[] = [
  'failed',
  'interrupted',
  'target_unreachable',
  'goal_step_missing',
];

/** How long a view of the server stays a matter: a run (the server drops the view of an older one), a pass, a failure. */
const CHECK_FRESH = {
  flight: 15 * MINUTE,
  passed: 2 * MINUTE,
  failed: FOR.failed,
} as const;

const FLIGHT: readonly string[] = ['pending', 'running', 'repairing'];

/** What a scenario of the view is for the card: the state it is in, how long it holds, how urgent it is. */
interface CheckKind {
  readonly role: CardRole;
  readonly priority: number;
  readonly fresh: number;
  /** The end of a run is a matter of its own: hiding the run does not hide how it ended. */
  readonly end: boolean;
}

function checkKind(status: string): CheckKind | undefined {
  if (status === 'repairing') {
    return {
      role: 'warning',
      priority: 2,
      fresh: CHECK_FRESH.flight,
      end: false,
    };
  }
  if (FLIGHT.includes(status)) {
    return { role: 'info', priority: 3, fresh: CHECK_FRESH.flight, end: false };
  }
  if (status === 'passed' || status === 'passed_after_repair') {
    return {
      role: 'success',
      priority: 4,
      fresh: CHECK_FRESH.passed,
      end: true,
    };
  }
  if (status === 'waiting_for_data') {
    return {
      role: 'warning',
      priority: 2,
      fresh: CHECK_FRESH.failed,
      end: true,
    };
  }
  if (CHECK_FAILURES.includes(status)) {
    return {
      role: 'failure',
      priority: 1,
      fresh: CHECK_FRESH.failed,
      end: true,
    };
  }
  return undefined;
}

/** The key of the card of a scenario: one for the run and its rounds of repair, one for how it ended. */
const checkKey = (facts: SelfCheckFacts, scenario: ScenarioCheckFact, end: boolean): string =>
  `check:${facts.key}:${scenario.id}${end ? ':end' : ''}`;

/** The question about what to do next with a self-check that did not pass: a read, never a consent. */
function checkMessage(run: string): string {
  return (
    `The user asks in the LoadCraft card what to do about the self-check run "${run}" that did ` +
    `not pass. Read it with results_get_traces (run_id "${run}") and explain the cause in plain ` +
    'words, then propose the next step. Do not start a self-check, a repair or a test because ' +
    `of this question. ${NOT_CONSENT}`
  );
}

/**
 * The question about one step of a self-check: the run handle and the number of the step in the order of
 * the plan, never a name or a text of the tested system. The wording of the Run tab's question, said by
 * the card and ending with the sentence every question of a card ends with.
 */
export function stepQuestion(run: string, step: number): string {
  const [handle, number] = isStepQuestion(run, step) ? [run, String(step)] : ['', ''];
  return (
    'The user asks in the LoadCraft card about one step of a self-check: step ' +
    `${number} (counted from 1 in the order of the plan) of the run "${handle}". Read what that ` +
    `step sent and got back with results_get_traces (run_id "${handle}") and explain in plain ` +
    'words what happened at it and why. Do not start a self-check, a repair or a test because of ' +
    `this question. ${NOT_CONSENT}`
  );
}

/** The run handle the questions of a scenario name: the last run the view knows by its handle. */
const checkRun = (scenario: ScenarioCheckFact): string | undefined => {
  const handle = scenario.runs.at(-1)?.handle;
  return handle !== undefined && isRunHandle(handle) ? handle : undefined;
};

/** The sentence under the title, when the step line does not already say it. */
function checkSentence(scenario: ScenarioCheckFact, locale: Locale): string | undefined {
  const state = checkState(scenario);
  if (state.key === 'pane.check.state.repairing' || state.key === 'pane.check.state.failedStep') {
    return undefined;
  }
  const t = cardTexts(locale);
  const params = Object.fromEntries(
    Object.entries(state.params).map(([name, value]) => [
      name,
      typeof value === 'string' ? safe(value, LIMIT.part) : value,
    ]),
  );
  return t(state.key.replace('pane.check.state.', 'card.check.state.'), params);
}

/** The line of the step that failed: its number, the code, its name through the sieve. */
function checkStepLine(scenario: ScenarioCheckFact, locale: Locale): BlockSpec[] {
  const { step, http } = failedStep(scenario);
  if (step === undefined) return [];
  const name = scenario.steps[step - 1]?.name ?? scenario.failure?.step ?? '';
  const t = cardTexts(locale);
  return [
    {
      kind: 'line',
      text: safe(
        t('card.check.step', {
          step,
          http: http === undefined ? '' : ` (${String(http)})`,
          name: safe(name, LIMIT.name),
        }),
        LIMIT.line,
      ),
    },
  ];
}

/**
 * K4 (`check:<view>:<scenario>`, the end of it `…:end`): the first scenario of the view that needs a
 * look, over its whole life. It runs (info), the AI repairs a step round after round (warning, the same
 * card), then it passes (success, leaves after two minutes) or it does not (failure, stays with the
 * reason until closed or an hour). Failures come first, then a repair, then a run, then a pass. A view
 * that the server would no longer give (a run older than 15 minutes) is no card, and the card of such a
 * run is gone from the deck by its own time even when nothing reads the server again. Every value of the
 * card is a function of the view alone, so the same view is the same card: the deck updates it in
 * place and nothing is written when nothing changed. Questions are fixed texts with a run handle.
 */
export function checkCards(facts: SelfCheckFacts | undefined, context: MakeContext): CardSpec[] {
  if (facts === undefined) return [];
  const { locale, now } = context;
  const parsed = Date.parse(facts.savedAt);
  const saved = Number.isNaN(parsed) ? now : parsed;
  const wanted = facts.scenarios
    .flatMap((scenario) => {
      const kind = checkKind(scenario.status);
      return kind === undefined || now - saved >= kind.fresh ? [] : [{ scenario, kind }];
    })
    .sort((a, b) => a.kind.priority - b.kind.priority)[0];
  if (wanted === undefined) return [];
  const { scenario, kind } = wanted;
  const t = cardTexts(locale);
  const repairing = scenario.status === 'repairing';
  const failure = kind.role === 'failure';
  const name = safe(scenario.name, LIMIT.name);
  const sentence = checkSentence(scenario, locale);
  const reason = scenario.failure?.message;
  const { step } = failedStep(scenario);
  const run = checkRun(scenario);
  const done = facts.scenarios.filter((item) => !FLIGHT.includes(item.status)).length;
  // What the check is doing, on one line of its own: it wraps on a narrow card, a row of the context cannot.
  const progress = [
    ...(facts.scenarios.length > 1 && !kind.end
      ? [t('card.check.count', { done, total: facts.scenarios.length })]
      : []),
    ...(scenario.run > 0 ? [t('card.check.attempt', { run: scenario.run })] : []),
    ...(repairing
      ? [
          t('card.check.repair', {
            round: scenario.repairs.length + 1,
            limit: scenario.repairLimit,
          }),
        ]
      : []),
  ].join(' · ');
  const glance = step === undefined ? undefined : t('card.check.glance', { step });
  const asking = (repairing || failure) && step !== undefined && run !== undefined;
  const waiting = scenario.status === 'waiting_for_data';
  const lead = repairing ? 'step' : waiting ? 'data' : failure ? 'next' : 'show';
  const buttons: ButtonSpec[] = [
    ...(waiting
      ? [
          button(
            'data',
            t('card.action.prepare'),
            ask(DATA_MESSAGE),
            lead === 'data' ? primary : {},
          ),
        ]
      : []),
    ...(asking && isStepQuestion(run, step)
      ? [
          button(
            'step',
            t('card.check.action.step', { step }),
            ask(stepQuestion(run, step)),
            lead === 'step' ? primary : {},
          ),
        ]
      : []),
    ...(failure && run !== undefined && scenario.status !== 'waiting_for_data'
      ? [
          button(
            'next',
            t('card.check.action.next'),
            ask(checkMessage(run)),
            lead === 'next' ? primary : {},
          ),
        ]
      : []),
    ...(scenario.status === 'passed' || scenario.status === 'passed_after_repair'
      ? []
      : [
          button(
            'show',
            t('card.check.action.details'),
            kept({ kind: 'pane', tab: 'run' }),
            lead === 'show' ? primary : {},
          ),
        ]),
    kind.end
      ? button('close', t('card.action.close'), { kind: 'dismiss' }, { rank: 'closing' })
      : button('hide', t('card.action.hide'), { kind: 'dismiss' }, { rank: 'closing' }),
  ];
  return [
    {
      key: checkKey(facts, scenario, kind.end),
      role: kind.role,
      priority: kind.priority,
      title: safe(t(failure ? 'card.check.failed' : 'card.check.title', { name }), LIMIT.title),
      ...(glance === undefined ? {} : { glance: safe(glance, LIMIT.part) }),
      meta: {
        ...(facts.environment === undefined
          ? {}
          : { context: [safe(facts.environment, LIMIT.part)] }),
        ...(kind.end ? { at: saved, atLabel: 'end' as const } : {}),
      },
      body: [
        ...(progress === '' ? [] : [{ kind: 'line' as const, text: safe(progress, LIMIT.line) }]),
        ...(sentence === undefined ? [] : [status('', kind.role, { note: sentence })]),
        ...checkStepLine(scenario, locale),
        ...(reason === undefined || safe(reason) === '' ? [] : [reasonBlock(reason, locale)]),
      ],
      buttons,
      expiresAt: saved + kind.fresh,
    },
  ];
}

// ---- K5, K6, K7, K8: the facts of the project -----------------------------------------------------
// A card of the project is a FACT of the server: it comes with a read of the status and goes when the
// fact is gone. "Later" hides it for two hours (the fact brings it back); there is no closing for good.
// Of the four only one card shows at a time (`visible` of the deck): the environment, the test data,
// the profile fields, the old documentation, in the order of the fix. They are all in the deck; the
// view says how many others wait (`RenderContext.waiting`, counted from the deck as it is when drawn).

/** Priority of the cards of the project: after the cards of a test and of a self-check. */
const PROJECT_PRIORITY = 5;
/** Minutes "Later" hides a card of the project for. */
const LATER = 120;

const later = (t: ReturnType<typeof cardTexts>): ButtonSpec =>
  button('later', t('card.action.later'), { kind: 'snooze', minutes: LATER }, { rank: 'closing' });

/** K6: flows on an older documentation version (`oldDocs` of the status), or none. */
export function docsCard(data: unknown, locale: Locale): CardSpec | undefined {
  if (!isDict(data) || !isDict(data['oldDocs'])) return undefined;
  const flows = strings(data['oldDocs']['flows']);
  const more = data['oldDocs']['more'];
  const rest = typeof more === 'number' && Number.isInteger(more) && more > 0 ? more : 0;
  const count = flows.length + rest;
  if (count === 0) return undefined;
  const t = cardTexts(locale);
  return {
    key: `docs:${fingerprint([...[...flows].sort(), String(rest)])}`,
    role: 'warning',
    priority: PROJECT_PRIORITY,
    title: safe(t('card.docs.title'), LIMIT.title),
    meta: { count: safe(t.plural('card.docs.count', count), LIMIT.part) },
    body: flows.length === 0 ? [] : [namesBlock(flows, rest)],
    buttons: [button('preview', t('card.action.preview'), ask(PREVIEW_MESSAGE), primary), later(t)],
  };
}

/** K5: profile fields the analysis was unsure of (`uncertainFields`), names only, or none. */
export function profileCard(data: unknown, locale: Locale): CardSpec | undefined {
  if (!isDict(data)) return undefined;
  const fields = strings(data['uncertainFields']);
  if (fields.length === 0) return undefined;
  const t = cardTexts(locale);
  return {
    key: `profile:${fingerprint([...fields].sort())}`,
    role: 'warning',
    priority: PROJECT_PRIORITY,
    title: safe(t('card.profile.title'), LIMIT.title),
    meta: {
      count: safe(t.plural('card.profile.count', fields.length), LIMIT.part),
    },
    body: [{ kind: 'line', text: safe(t('card.profile.why'), LIMIT.line) }, namesBlock(fields, 0)],
    buttons: [button('fields', t('card.action.fields'), ask(PROFILE_MESSAGE), primary), later(t)],
  };
}

/** The environment the card names: the active one, else the default, else the first. */
function environmentName(environments: readonly unknown[]): string | undefined {
  const named = environments.filter(isDict).flatMap((item) => {
    const name = str(item['name']);
    return name === undefined || safe(name) === ''
      ? []
      : [{ name, active: item['active'] === true, isDefault: item['isDefault'] === true }];
  });
  return (named.find((item) => item.active) ?? named.find((item) => item.isDefault) ?? named[0])
    ?.name;
}

/**
 * A short print of the list of the environments (names, default, protected, limits; not which one is active):
 * when the list changes the check is taken back, and the card that asked for it must be able to come back.
 */
function environmentsPrint(environments: readonly unknown[]): string {
  return fingerprint(
    environments
      .filter(isDict)
      .map((item) => {
        const caps = isDict(item['caps']) ? item['caps'] : {};
        return [
          str(item['name']) ?? '',
          item['isDefault'] === true ? 'd' : '-',
          item['protected'] === true ? 'p' : '-',
          String(finite(caps['maxVu']) ?? ''),
          String(finite(caps['maxRps']) ?? ''),
        ].join('|');
      })
      .sort(),
  );
}

/**
 * K7: the environment of the project was never checked (`checks.envChecked` absent: none ran, or a change
 * of the environments took it back), or the check found that it does not answer (`ok: false`). A check
 * that answered (`true`) or could not settle (`null`) is no card. Needs a bound project with at least one
 * environment, and a server that tells (`checks` is there, empty when no check ran).
 */
export function envCard(data: unknown, locale: Locale): CardSpec | undefined {
  if (!isDict(data) || !isDict(data['project']) || !Array.isArray(data['environments'])) {
    return undefined;
  }
  const name = environmentName(data['environments']);
  if (name === undefined) return undefined;
  // A server that does not tell (an older one) has no `checks`: then nothing is known, so no card.
  if (!isDict(data['checks'])) return undefined;
  const checks = data['checks']['envChecked'];
  const checked = isDict(checks) ? checks : undefined;
  const ok = checked?.['ok'];
  const at = finite(Date.parse(str(checked?.['at']) ?? ''));
  const failed = checked !== undefined && ok === false && at !== undefined;
  if (checked !== undefined && !failed && (ok === true || ok === null)) return undefined;
  const t = cardTexts(locale);
  const note = failed ? str(checked['note']) : undefined;
  return {
    key: failed
      ? `env:failed:${String(at)}`
      : `env:never:${environmentsPrint(data['environments'])}`,
    role: failed ? 'failure' : 'warning',
    priority: PROJECT_PRIORITY,
    title: safe(t(failed ? 'card.env.failed' : 'card.env.unchecked'), LIMIT.title),
    meta: {
      context: [safe(name, LIMIT.part)],
      ...(failed ? { at, atLabel: 'checked' as const } : {}),
    },
    body: [
      { kind: 'line', text: safe(t('card.env.why'), LIMIT.line) },
      ...(note === undefined || safe(note) === '' ? [] : [reasonBlock(note, locale)]),
    ],
    buttons: failed
      ? [
          button('why', t('card.action.ask'), ask(ENV_WHY_MESSAGE), primary),
          button('check', t('card.action.recheck'), ask(ENV_MESSAGE)),
          later(t),
        ]
      : [button('check', t('card.action.check'), ask(ENV_MESSAGE), primary), later(t)],
  };
}

/** Slots the card reads from the status at most; the card lists nine and counts the rest. */
const MAX_SLOTS = 100;

/**
 * K8: the next step of the status is the check of the test data and it says the scenarios wait for data
 * (`next.step` `data_check_readiness`, `next.hint` `needs_data`): the slots that wait, by label, else by
 * key. Gone when the next step moves on.
 */
export function dataCard(data: unknown, locale: Locale): CardSpec | undefined {
  if (!isDict(data) || !isDict(data['next'])) return undefined;
  const next = data['next'];
  if (next['step'] !== 'data_check_readiness' || next['hint'] !== 'needs_data') return undefined;
  const names = list(next['slots'])
    .flatMap((item) => {
      if (!isDict(item)) return [];
      const label = str(item['label']);
      const name = label !== undefined && safe(label) !== '' ? label : str(item['slot']);
      return name === undefined || safe(name) === '' ? [] : [name];
    })
    .slice(0, MAX_SLOTS);
  const t = cardTexts(locale);
  return {
    key: `data:${fingerprint([...names].sort())}`,
    role: 'warning',
    priority: PROJECT_PRIORITY,
    title: safe(t('card.data.title'), LIMIT.title),
    ...(names.length === 0
      ? {}
      : { meta: { count: safe(t.plural('card.data.count', names.length), LIMIT.part) } }),
    body: names.length === 0 ? [] : [namesBlock(names, 0)],
    buttons: [button('prepare', t('card.action.prepare'), ask(DATA_MESSAGE), primary), later(t)],
  };
}

// ---- K9: the next step of the flow ----------------------------------------------------------------------
// Not a fact to fix but the step the project is at (step 3: flows). First the way to build them, then the
// journeys the agent proposed. A choice sends one fixed message to the agent (pane/choice.ts) and closes the
// card; "Later" hides it for two hours. Not of the cards of the project (`PROJECT_ORDER`): it stands in the
// queue by its priority, and the journeys of a new proposal come to the front once (register.ts).

/** Priority of the card of the next step: after the cards of the project. */
const NEXT_PRIORITY = 6;
/** Journeys the card keeps; the rest is in the full list of the pane. */
const MAX_CARD_JOURNEYS = 100;
/** Rows of the list of journeys at a time on a wide card. */
const JOURNEY_WINDOW = 5;
/** The name of the list of journeys on the card. */
export const JOURNEY_CHOICE = 'journeys';
/** The functions the buttons of K9 call (the mod registers them). */
export const SEND_METHOD = 'flows.method';
export const SEND_JOURNEYS = 'flows.journeys';

/** Why a way to build flows cannot be used in the project now, as a key of the card texts; `undefined` when it can. */
export function methodOff(method: FlowMethod, path: PathFacts): 'docs' | 'frontend' | undefined {
  if ((method === 'docs' || method === 'manual') && !path.docs) return 'docs';
  if (method === 'describe' && !path.frontend) return 'frontend';
  return undefined;
}

/** Is `value` one of the four ways to build flows? */
export const isFlowMethod = (value: unknown): value is FlowMethod =>
  FLOW_METHODS.some((method) => method === value);

/** The id of the project of a status, when it has one the key of a card can carry. */
function projectIdOf(data: unknown): string | undefined {
  if (!isDict(data) || !isDict(data['project'])) return undefined;
  const id = str(data['project']['id']);
  return id !== undefined && /^[A-Za-z0-9._-]{1,64}$/u.test(id) ? id : undefined;
}

/**
 * K9, the way to build the flows (`next:method:<project>`): the status says the next step is the first
 * proposal of journeys (`next.hint` `no_flows`), the project has no proposal still to build, and the
 * user has not picked a way (`sent`: the panel kept one). One row for each of the four ways with its
 * short description; a way the project cannot use yet is off, with the reason under the list.
 */
export function methodCard(data: unknown, locale: Locale, sent = false): CardSpec | undefined {
  if (sent || !isDict(data) || !isDict(data['next']) || data['next']['hint'] !== 'no_flows') {
    return undefined;
  }
  const path = pathFacts(data);
  const project = projectIdOf(data);
  if (path === undefined || project === undefined || path.journeys.some((item) => !item.built)) {
    return undefined;
  }
  const t = cardTexts(locale);
  const items: ChoiceItem[] = FLOW_METHODS.map((method) => {
    const off = methodOff(method, path);
    const label = t(`card.next.method.${method}`);
    return {
      button: button(
        `m-${method}`,
        label,
        { kind: 'custom', name: SEND_METHOD, params: { method } },
        off === undefined
          ? {}
          : { disabled: { reason: safe(`${label}: ${t(`card.next.off.${off}`)}`, LIMIT.reason) } },
      ),
      cells: [safe(t(`card.next.method.${method}.note`), LIMIT.cell)],
      narrowCells: [],
    };
  });
  const reason = items.find((item) => item.button.disabled !== undefined)?.button.disabled?.reason;
  return {
    key: `next:method:${project}`,
    role: 'info',
    priority: NEXT_PRIORITY,
    title: safe(t('card.next.methodTitle'), LIMIT.title),
    body: [
      { kind: 'line', text: safe(t('card.next.methodQuestion'), LIMIT.line) },
      { kind: 'choice', items },
      ...(reason === undefined ? [] : [{ kind: 'line' as const, text: reason }]),
    ],
    buttons: [later(t)],
  };
}

/** The journeys the card offers: proposed and not yet built, whose name the sieve leaves as it is (it goes to the agent word for word). */
function offeredJourneys(path: PathFacts): JourneyFact[] {
  return path.journeys
    .filter((item) => !item.built && safe(item.name, LIMIT.default) === item.name)
    .slice(0, MAX_CARD_JOURNEYS);
}

/**
 * K9, the journeys to build (`next:journeys:<fingerprint of the proposed names>`): the status lists
 * proposals that are not built. A list to mark (the component's `choice` with marks and pages), with
 * the type and the number of steps of each; "Build N" sends the marked ones, "Mark shown" marks the page,
 * "Full list" opens the Path tab for the filter and the preview of the steps.
 */
export function journeysCard(data: unknown, locale: Locale): CardSpec | undefined {
  const path = pathFacts(data);
  if (path === undefined) return undefined;
  const offered = offeredJourneys(path);
  if (offered.length === 0) return undefined;
  const t = cardTexts(locale);
  const items: ChoiceItem[] = offered.map((item, at) => {
    const type = safe(t(`card.next.type.${typeKey(item.pattern)}`), LIMIT.cell);
    const steps =
      item.steps.length === 0
        ? undefined
        : safe(t.plural('card.next.steps', item.steps.length), LIMIT.cell);
    return {
      key: item.name,
      button: button(`j-${String(at + 1)}`, item.name, {
        kind: 'custom',
        name: CHOICE_MARK,
        params: { choice: JOURNEY_CHOICE },
      }),
      cells: steps === undefined ? [type] : [type, steps],
      narrowCells: [],
    };
  });
  return {
    key: `next:journeys:${fingerprint(path.journeys.map((item) => item.name).sort())}`,
    role: 'info',
    priority: NEXT_PRIORITY,
    title: safe(t('card.next.journeysTitle'), LIMIT.title),
    body: [
      {
        kind: 'choice',
        id: JOURNEY_CHOICE,
        max: MAX_MARKED_JOURNEYS,
        window: JOURNEY_WINDOW,
        counter: safe(t('card.next.counter'), LIMIT.line),
        items,
      },
    ],
    buttons: [
      button(
        'build',
        t('card.action.build', { count: '{count}' }),
        { kind: 'custom', name: SEND_JOURNEYS, params: {} },
        {
          ...primary,
          requires: { choice: JOURNEY_CHOICE, need: safe(t('card.choice.needOne'), LIMIT.reason) },
        },
      ),
      button('shown', t('card.action.markShown'), {
        kind: 'custom',
        name: CHOICE_MARK_ALL,
        params: { choice: JOURNEY_CHOICE },
      }),
      button('full', t('card.action.fullList'), kept({ kind: 'pane', tab: 'path' })),
      later(t),
    ],
  };
}

/** The type of a journey as the card names it: a pattern the card has a word for, else a user journey. */
const typeKey = (pattern: string): string =>
  ['semantic', 'crud', 'auth_rejection', 'async_polling', 'tag_group', 'journey_slice'].includes(
    pattern,
  )
    ? pattern
    : 'semantic';

/** The cards of the next step from a status read: the way to build the flows, or the journeys to build. */
export function nextCards(data: unknown, locale: Locale, methodSent = false): CardSpec[] {
  return [methodCard(data, locale, methodSent), journeysCard(data, locale)].flatMap((card) =>
    card === undefined ? [] : [card],
  );
}

/**
 * The names of the journeys a "Build" sends: what is marked and the status still lists as proposed and not
 * built, in the order the status lists them, never more than one build takes. The names come from the
 * status, not from the card: a card that is out of date sends nothing it should not.
 */
export function journeysToBuild(path: PathFacts | undefined, marked: readonly string[]): string[] {
  const wanted = new Set(marked);
  return (path?.journeys ?? [])
    .filter((item) => !item.built && wanted.has(item.name))
    .map((item) => item.name)
    .slice(0, MAX_MARKED_JOURNEYS);
}

/**
 * The cards of the project from a status read, in the order of the fix (environment, data, profile,
 * documentation). The deck shows the first only (`visible`) and the view says how many others wait.
 */
export function projectCards(data: unknown, locale: Locale): CardSpec[] {
  return [
    envCard(data, locale),
    dataCard(data, locale),
    profileCard(data, locale),
    docsCard(data, locale),
  ].flatMap((card) => (card === undefined ? [] : [card]));
}

// ---- K10: the runs to compare ---------------------------------------------------------------------------
// On demand (the command `/loadcraft-compare`, or "Compare with another run" on K2): a list of the runs of the
// project to mark, two to compare with each other or one against the baseline. A choice sends one fixed
// message (the fixed question of K2 for the baseline, the message of the comparison for two runs) and closes
// the card; the call of the report is the agent's, never the mod's.

/** The keys of the card of the runs to compare: `compare:<project>`; one at a time. */
export const COMPARE_PREFIX = 'compare:';
/** The name of the list of runs on the card. */
export const COMPARE_CHOICE = 'runs';
/** The functions the buttons of K10 call (the mod registers them). */
export const OPEN_COMPARE = 'compare.open';
export const SEND_COMPARE = 'compare.send';
export const SEND_BASELINE = 'compare.baseline';
export const RELOAD_RUNS = 'compare.reload';

/** Rows of the list of runs at a time on a wide card. */
const COMPARE_WINDOW = 4;
/** A card nobody touched for this long goes away. */
const COMPARE_IDLE = 15 * MINUTE;
/** Runs a comparison takes. */
const COMPARE_RUNS = 2;
/** The longest the name of a target is drawn on a row (the rest of the room is the verdict and the time). */
const COMPARE_TARGET = 24;

/** The id of a project as a key of a card can carry it. */
export const PROJECT_ID = /^[A-Za-z0-9._-]{1,64}$/u;

export const compareKey = (project: string): string => `${COMPARE_PREFIX}${project}`;

/** What is known of the list of runs the card is about: being read, the read failed, or the runs (newest first). */
export type CompareRead =
  | { readonly state: 'loading' }
  | { readonly state: 'failed' }
  | {
      readonly state: 'loaded';
      readonly runs: readonly RunRow[];
      readonly more: number;
    };

/**
 * When a run started, as the row says it: `today 14:02`, `yesterday`, else `28.11` (the local day of the
 * person). A time that does not read gives nothing.
 */
export function whenLabel(when: string | undefined, now: number, locale: Locale): string {
  if (when === undefined) return '';
  const then = new Date(when);
  if (Number.isNaN(then.getTime())) return '';
  const t = cardTexts(locale);
  const today = new Date(now);
  const midnight = (day: Date): number =>
    new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const days = Math.round((midnight(today) - midnight(then)) / 86_400_000);
  const two = (value: number): string => String(value).padStart(2, '0');
  if (days === 0) {
    return t('card.compare.today', {
      time: `${two(then.getHours())}:${two(then.getMinutes())}`,
    });
  }
  if (days === 1) return t('card.compare.yesterday');
  return `${two(then.getDate())}.${two(then.getMonth() + 1)}`;
}

/**
 * K10 (`compare:<project>`): the list of the runs of the project to mark. While the list is read it says so;
 * a read that failed says that and offers "Try again"; with no run it says there is nothing to compare; with
 * one run it says so and still offers the baseline. A row is the handle of the run and, beside it, the target,
 * the verdict and the time; the list is paged, so every run the status lists can be reached, not only the
 * last few.
 */
export function compareCard(project: string, read: CompareRead, context: MakeContext): CardSpec {
  const { locale, now } = context;
  const t = cardTexts(locale);
  const close = button('close', t('card.action.close'), { kind: 'dismiss' }, { rank: 'closing' });
  const base = {
    key: compareKey(project),
    title: safe(t('card.compare.title'), LIMIT.title),
    expiresAt: now + COMPARE_IDLE,
  };
  const line = (key: string): BlockSpec => ({
    kind: 'line',
    text: safe(t(key), LIMIT.line),
  });
  if (read.state === 'loading') {
    return {
      ...base,
      role: 'info',
      priority: 0,
      body: [line('card.compare.loading')],
      buttons: [close],
    };
  }
  if (read.state === 'failed') {
    return {
      ...base,
      role: 'warning',
      priority: 3,
      body: [line('card.compare.failed')],
      buttons: [
        button(
          'retry',
          t('card.action.retry'),
          kept({ kind: 'custom', name: RELOAD_RUNS, params: {} }),
          primary,
        ),
        close,
      ],
    };
  }
  if (read.runs.length === 0) {
    return {
      ...base,
      role: 'info',
      priority: 3,
      body: [line('card.compare.none')],
      buttons: [close],
    };
  }
  const items: ChoiceItem[] = read.runs.map((run, at) => {
    const verdictKey = run.verdict === undefined ? undefined : `card.result.badge.${run.verdict}`;
    const verdict = verdictKey !== undefined && t.has(verdictKey) ? t(verdictKey) : '';
    const when = whenLabel(run.when, now, locale);
    const target = run.target === '' ? '' : safe(run.target, COMPARE_TARGET);
    return {
      key: run.handle,
      button: button(`r-${String(at + 1)}`, run.handle, {
        kind: 'custom',
        name: CHOICE_MARK,
        params: { choice: COMPARE_CHOICE },
      }),
      cells: [safe([target, verdict, when].filter((part) => part !== '').join(' · '), LIMIT.cell)],
      narrowCells: when === '' ? [] : [safe(when, LIMIT.cell)],
    };
  });
  const need = (key: string): SafeText => safe(t(key), LIMIT.reason);
  return {
    ...base,
    role: 'info',
    priority: 3,
    body: [
      ...(read.runs.length === 1 ? [line('card.compare.one')] : []),
      {
        kind: 'choice',
        id: COMPARE_CHOICE,
        max: COMPARE_RUNS,
        window: COMPARE_WINDOW,
        counter: safe(t('card.compare.counter'), LIMIT.line),
        limitNote: need('card.compare.two'),
        items,
      },
      ...(read.more > 0
        ? [
            {
              kind: 'line' as const,
              text: safe(t('card.compare.more', { count: read.more }), LIMIT.line),
            },
          ]
        : []),
    ],
    buttons: [
      ...(read.runs.length < COMPARE_RUNS
        ? []
        : [
            button(
              'compare',
              t('card.action.compare'),
              { kind: 'custom', name: SEND_COMPARE, params: {} },
              {
                ...primary,
                requires: {
                  choice: COMPARE_CHOICE,
                  need: need('card.compare.needTwo'),
                  exactly: COMPARE_RUNS,
                  needMore: need('card.compare.needOneMore'),
                },
              },
            ),
          ]),
      button(
        'baseline',
        t('card.action.compareBaseline'),
        { kind: 'custom', name: SEND_BASELINE, params: {} },
        {
          ...(read.runs.length < COMPARE_RUNS ? primary : {}),
          requires: {
            choice: COMPARE_CHOICE,
            need: need('card.compare.needOne'),
            exactly: 1,
            needFewer: need('card.compare.tooMany'),
          },
        },
      ),
      close,
    ],
  };
}
