/**
 * Data sets made by the makers of the mod itself (mod/src/card/specs.ts) from a snapshot of the poll,
 * the data of a report and a status: what the band above the prompt shows, not a drawing of a design.
 * The inputs are fixtures; the cards are the mod's.
 */

import type { Locale } from '../../src/i18n.js';
import type { CardDataSet } from '../catalog.js';
import { seeded, toggleExpanded, toggleMark, withPage } from '../../src/card/deck.js';
import {
  COMPARE_CHOICE,
  checkCards,
  compareCard,
  dataCard,
  docsCard,
  envCard,
  failedCard,
  JOURNEY_CHOICE,
  journeysCard,
  liveCard,
  methodCard,
  profileCard,
  projectCards,
  resultCard,
  type CompareRead,
  type VerdictRead,
} from '../../src/card/specs.js';
import type { CardSpec } from '../../src/card/types.js';
import type { ScenarioCheckFact } from '../../src/pane/selfCheck.js';
import type { RunRow } from '../../src/pane/tabs.js';
import type { OperationSnapshot } from '../../src/view/status.js';

const MINUTE = 60_000;

const SNAPSHOT: OperationSnapshot = {
  operation: 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42',
  kind: 'test_run',
  phase: 'completed',
  elapsed_s: 640,
  load_elapsed_s: 600,
  planned_s: 600,
  live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
};

/** A test that runs, as the poll reads it: the server's snapshot with the fields of the run. */
const RUNNING: OperationSnapshot = {
  ...SNAPSHOT,
  phase: 'running',
  elapsed_s: 405,
  load_elapsed_s: 400,
  target: { kind: 'composition', name: 'Checkout as a guest' },
  environment: { name: 'qa', protected: true },
  run: 'e-3f9a12c4',
  live_url:
    'https://app.example.test/projects/5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61/gatling/executions/3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42/live',
};
const SERIES = [120, 340, 500, 640, 690, 712, 700, 690, 705, 712, 698, 690];

const THRESHOLDS = [
  {
    kind: 'percentile',
    percentile: 95,
    unit: 'ms',
    value: 912,
    limit: 500,
    pass: false,
  },
  {
    kind: 'failed_percent',
    unit: 'percent',
    value: 2.4,
    limit: 1,
    pass: false,
  },
  {
    kind: 'stat',
    stat: 'mean',
    unit: 'ms',
    value: 210,
    limit: 300,
    pass: true,
  },
  {
    kind: 'other',
    label: 'throughput',
    unit: 'requests_per_second',
    value: 1284,
    limit: 1000,
    pass: true,
  },
];

const report = (state: string, thresholds: readonly unknown[]): VerdictRead => ({
  state: 'read',
  data: {
    verdict: { state, reasons: [] },
    thresholds,
    run: { durationS: 600 },
    requests: { total: 770_400, perSecond: 1284 },
    latency: { p50: 120, p95: 412, p99: 800, estimate: true },
  },
});

const only = (cards: readonly (CardSpec | undefined)[]): CardSpec[] =>
  cards.filter((card): card is CardSpec => card !== undefined);

const set =
  (build: (locale: Locale, now: number) => readonly (CardSpec | undefined)[]) =>
  (locale: Locale, now: number) =>
    seeded(only(build(locale, now)));

/** A status of a bound project, as the data block of `process_get_status` gives it. */
const STATUS = {
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  environments: [
    { name: 'staging', isDefault: false, protected: false, active: false },
    { name: 'qa', isDefault: true, protected: false, active: true },
  ],
  checks: {},
} as const;

const SLOTS = [
  { slot: 'customer_email', label: 'customer email' },
  { slot: 'card_number', label: 'card number' },
];

/** A status with no flows yet (K9): the next step is the first proposal of journeys. */
const NO_FLOWS = {
  ...STATUS,
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
  path: { docs: true, recording: false, frontend: true, journeys: [] },
} as const;

const JOURNEY_NAMES = [
  ['Checkout as a guest', 'semantic', 6],
  ['Browse catalog', 'semantic', 4],
  ['Login and view orders', 'semantic', 5],
  ['Cart CRUD', 'crud', 4],
  ['Login rejected', 'auth_rejection', 2],
  ['Search the catalog', 'semantic', 3],
  ['Edit the profile', 'semantic', 4],
  ['Return an order', 'semantic', 5],
  ['Wishlist CRUD', 'crud', 4],
] as const;

/** A status with proposed journeys, none built (K9). */
const PROPOSED = (count: number = JOURNEY_NAMES.length) => ({
  ...STATUS,
  next: { step: 'flows_generate_from_suggestions', hint: 'no_flows' },
  path: {
    docs: true,
    recording: false,
    frontend: true,
    journeys: Array.from({ length: count }, (_, at) => {
      const [name, pattern, steps] = JOURNEY_NAMES[at % JOURNEY_NAMES.length] ?? JOURNEY_NAMES[0];
      return {
        name: at < JOURNEY_NAMES.length ? name : `${name} ${String(at)}`,
        pattern,
        steps: Array.from({ length: steps }, (_, step) => `Step ${String(step + 1)}`),
      };
    }),
  },
});

/** The journeys card with the first `marked` rows marked, as a deck. */
function marked(count: number, ticks: number, locale: Locale, open = false) {
  const card = journeysCard(PROPOSED(count), locale);
  if (card === undefined) return seeded([]);
  let deck = seeded([card]);
  const list = card.body[0];
  if (list?.kind === 'choice') {
    for (const item of list.items.slice(0, ticks)) {
      deck = toggleMark(deck, card, JOURNEY_CHOICE, item.key ?? '').deck;
    }
  }
  return open ? toggleExpanded(deck, card.key) : deck;
}

/** The runs of a project (K10), newest first: a run every three hours, the verdicts taking turns. */
const RUN_TARGETS = ['Checkout as a guest', 'Browse catalog', 'Login and view orders'] as const;
const RUN_VERDICTS = ['sla_passed', 'sla_failed', 'completed_with_errors', 'sla_passed'] as const;
const runsFor = (count: number, now: number, over: (at: number) => Partial<RunRow> = () => ({})) =>
  Array.from({ length: count }, (_, at): RunRow => ({
    handle: `e-${(0x3f9a12c4 - at * 0x1111).toString(16).padStart(8, '0')}`,
    target: RUN_TARGETS[at % RUN_TARGETS.length] ?? 'Checkout as a guest',
    verdict: RUN_VERDICTS[at % RUN_VERDICTS.length] ?? 'sla_passed',
    when: new Date(now - (at * 3 + 1) * 3_600_000).toISOString(),
    ...over(at),
  }));

/** The card of the runs to compare with the first `ticks` rows marked, as a deck (`page` from 0). */
function comparing(
  read: (now: number) => CompareRead,
  ticks: number,
  locale: Locale,
  now: number,
  options: { readonly open?: boolean; readonly page?: number } = {},
) {
  const state = read(now);
  const card = compareCard('5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', state, { locale, now });
  let deck = seeded([card]);
  const list = card.body.find((block) => block.kind === 'choice');
  if (list?.kind === 'choice') {
    for (const item of list.items.slice(0, ticks)) {
      deck = toggleMark(deck, card, COMPARE_CHOICE, item.key ?? '').deck;
    }
  }
  if (options.page !== undefined) deck = withPage(deck, card.key, COMPARE_CHOICE, options.page);
  return options.open === true ? toggleExpanded(deck, card.key) : deck;
}

const loadedRuns =
  (count: number, over?: (at: number) => Partial<RunRow>) =>
  (now: number): CompareRead => ({
    state: 'loaded',
    runs: runsFor(count, now, over),
    more: Math.max(0, count - 20),
  });

const MOD = 'Made by the mod (card/specs.ts) from a fixture input';

const OPERATION = 'scenario_generation:7c1e9a40-1111-4222-8333-444455556666';

/** A self-check view of one scenario of three, written 30 seconds before `now`. */
function checkSet(
  id: string,
  name: string,
  what: string,
  over: { [K in keyof ScenarioCheckFact]?: ScenarioCheckFact[K] | undefined },
): CardDataSet {
  return {
    id: `mod-check-${id}`,
    name,
    description: `${MOD}: ${what}`,
    kind: 'check',
    build: set((locale, now) =>
      checkCards(
        {
          key: 'sc-1',
          savedAt: new Date(now - 30_000).toISOString(),
          environment: 'qa',
          scenarios: [
            {
              id: 's1',
              name: 'Checkout as a guest',
              status: 'running',
              run: 1,
              steps: [
                { name: 'Open the shop', result: 'ok' },
                { name: 'Add an item', result: 'failed', http: 500 },
              ],
              moreSteps: 0,
              failure: {
                message: 'The server answered 500 to the request that adds an item.',
              },
              runs: [{ run: 1, handle: 'e-5d0c2a7e', results: [] }],
              repairs: [],
              repairLimit: 2,
              ...over,
            } as ScenarioCheckFact,
            {
              id: 's2',
              name: 'Browse catalog',
              status: 'passed',
              run: 1,
              steps: [],
              moreSteps: 0,
              runs: [],
              repairs: [],
              repairLimit: 2,
            },
            {
              id: 's3',
              name: 'Login',
              status: 'pending',
              run: 0,
              steps: [],
              moreSteps: 0,
              runs: [],
              repairs: [],
              repairLimit: 2,
            },
          ],
        },
        { locale, now },
      ),
    ),
  };
}

export const MOD_DATASETS: readonly CardDataSet[] = [
  {
    id: 'mod-live-running',
    name: 'Mod · test running',
    description: `${MOD}: one reading of the poll and the series it gathered; pinned in front, stop asks first.`,
    kind: 'run-live',
    build: set((locale, now) => [liveCard(RUNNING, SERIES, { locale, now })]),
  },
  {
    id: 'mod-live-building',
    name: 'Mod · test building',
    description: `${MOD}: no numbers yet, a moving bar and one sentence.`,
    kind: 'run-live',
    build: set((locale, now) => [
      liveCard(
        {
          operation: RUNNING.operation,
          kind: 'test_run',
          phase: 'building',
          elapsed_s: 42,
          planned_s: 600,
          target: RUNNING.target ?? { kind: 'composition', name: '' },
          run: 'e-3f9a12c4',
        },
        [],
        { locale, now },
      ),
    ]),
  },
  {
    id: 'mod-live-needs-user',
    name: 'Mod · test waits for the user',
    description: `${MOD}: a reading that says the test waits for something only the user can do; a warning.`,
    kind: 'run-live',
    build: set((locale, now) => [
      liveCard({ ...RUNNING, needs_user: 'Confirm the extra load in the dashboard' }, SERIES, {
        locale,
        now,
      }),
    ]),
  },
  {
    id: 'mod-live-old-server',
    name: 'Mod · test running, no fields of the run',
    description: `${MOD}: a reading from a server that does not name the target, the environment or the link.`,
    kind: 'run-live',
    build: set((locale, now) => [
      liveCard(
        {
          operation: SNAPSHOT.operation,
          kind: 'test_run',
          phase: 'running',
          elapsed_s: 405,
          load_elapsed_s: 400,
          planned_s: 600,
          live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
        },
        SERIES.slice(0, 3),
        { locale, now },
      ),
    ]),
  },
  {
    id: 'mod-result-checking',
    name: 'Mod · test finished, verdict being read',
    description: `${MOD}: the snapshot of a test that completed, before the one read of its report.`,
    kind: 'run-end',
    build: set((locale, now) => [resultCard(SNAPSHOT, { state: 'checking' }, { locale, now })]),
  },
  {
    id: 'mod-result-met',
    name: 'Mod · SLA met',
    description: `${MOD}: the report says sla_passed; report first, then the baseline.`,
    kind: 'run-end',
    build: set((locale, now) => [
      resultCard(SNAPSHOT, report('sla_passed', THRESHOLDS.slice(2)), {
        locale,
        now: now - 2 * MINUTE,
      }),
    ]),
  },
  {
    id: 'mod-result-unmet',
    name: 'Mod · SLA not met',
    description: `${MOD}: the thresholds not met first, the rest counted; ask Claude first.`,
    kind: 'run-end',
    build: set((locale, now) => [
      resultCard(SNAPSHOT, report('sla_failed', THRESHOLDS), {
        locale,
        now: now - 2 * MINUTE,
      }),
    ]),
  },
  {
    id: 'mod-result-unknown',
    name: 'Mod · verdict unknown',
    description: `${MOD}: the read of the report failed; the card keeps the last numbers and its buttons.`,
    kind: 'run-end',
    build: set((locale, now) => [resultCard(SNAPSHOT, { state: 'failed' }, { locale, now })]),
  },
  {
    id: 'mod-test-failed',
    name: 'Mod · test failed',
    description: `${MOD}: the reason of the server, a secret in it masked by the sieve.`,
    kind: 'run-end',
    build: set((locale, now) => [
      resultCard(
        {
          ...SNAPSHOT,
          phase: 'failed',
          reason: 'The target refused the header Authorization: Bearer 9f8e7d6c5b4a3210.',
        },
        undefined,
        { locale, now },
      ),
    ]),
  },
  {
    id: 'mod-operation-failed',
    name: 'Mod · operation failed',
    description: `${MOD}: an operation other than a test that failed, the handle cut in the middle.`,
    kind: 'end',
    build: set((locale, now) => [
      failedCard(OPERATION, 'scenario_generation', 'The generator could not resolve a variable.', {
        locale,
        now: now - 3 * MINUTE,
      }),
    ]),
  },
  checkSet(
    'running',
    'Mod · self-check running',
    'the run in progress, the count of the scenarios.',
    {
      status: 'running',
      run: 1,
      steps: [],
      failure: undefined,
      repairs: [],
    },
  ),
  checkSet(
    'repair',
    'Mod · self-check under repair',
    'the step that failed, the round of the AI repair, the reason.',
    {
      status: 'repairing',
      run: 2,
      repairs: [
        {
          round: 1,
          outcome: 'repaired',
          text: 'Changed the request of the step.',
        },
      ],
    },
  ),
  checkSet(
    'failed',
    'Mod · self-check did not pass',
    'a failure that stays: the step, the reason, the question to Claude, the way to the Run tab.',
    {
      status: 'failed',
      run: 3,
      repairs: [
        {
          round: 1,
          outcome: 'repaired',
          text: 'Changed the request of the step.',
        },
        { round: 2, outcome: 'repaired', text: 'Added the missing header.' },
      ],
    },
  ),
  checkSet('passed', 'Mod · self-check passed', 'a success that goes after two minutes.', {
    status: 'passed_after_repair',
    run: 3,
    steps: [
      { name: 'Open the shop', result: 'ok' },
      { name: 'Add an item', result: 'ok' },
    ],
    failure: undefined,
    repairs: [
      {
        round: 1,
        outcome: 'repaired',
        text: 'Changed the request of the step.',
      },
    ],
  }),
  {
    id: 'mod-docs',
    name: 'Mod · flows on an older documentation',
    description: `${MOD}: the oldDocs of a status.`,
    kind: 'docs',
    build: set((locale) => [
      docsCard(
        {
          oldDocs: {
            flows: ['Checkout as a guest', 'Browse catalog', 'Login'],
            more: 1,
          },
        },
        locale,
      ),
    ]),
  },
  {
    id: 'mod-profile',
    name: 'Mod · profile fields to confirm',
    description: `${MOD}: the uncertainFields of a status, names only.`,
    kind: 'profile',
    build: set((locale) => [
      profileCard(
        {
          uncertainFields: ['auth.loginPath', 'catalog.pageSize', 'checkout.guestAllowed'],
        },
        locale,
      ),
    ]),
  },
  {
    id: 'mod-env-never',
    name: 'Mod · environment not checked',
    description: `${MOD}: a project with environments and no connection test since they changed.`,
    kind: 'env',
    build: set((locale) => [envCard(STATUS, locale)]),
  },
  {
    id: 'mod-env-failed',
    name: 'Mod · environment does not answer',
    description: `${MOD}: the last connection test found an address that did not answer; a failure.`,
    kind: 'env',
    build: set((locale, now) => [
      envCard(
        {
          ...STATUS,
          checks: {
            envChecked: {
              ok: false,
              at: new Date(now - 5 * MINUTE).toISOString(),
              note: 'The API address did not answer correctly.',
            },
          },
        },
        locale,
      ),
    ]),
  },
  {
    id: 'mod-data',
    name: 'Mod · no test data',
    description: `${MOD}: the next step of a status is the data check and two slots wait.`,
    kind: 'data',
    build: set((locale) => [
      dataCard(
        { next: { step: 'data_check_readiness', hint: 'needs_data', slots: SLOTS } },
        locale,
      ),
    ]),
  },
  {
    id: 'mod-attention-stack',
    name: 'Mod · four facts of the project, one card',
    description: `${MOD}: the environment, the data, the profile fields and the old documentation all wait; the first shows and says three more wait.`,
    build: set((locale) =>
      projectCards(
        {
          ...STATUS,
          next: { step: 'data_check_readiness', hint: 'needs_data', slots: SLOTS },
          uncertainFields: ['auth.loginPath', 'catalog.pageSize'],
          oldDocs: { flows: ['Checkout as a guest', 'Browse catalog'], more: 0 },
        },
        locale,
      ),
    ),
  },
  {
    id: 'mod-attention-during-test',
    name: 'Mod · a test runs, a fact of the project waits',
    description: `${MOD}: the card of the test is in front; the card of the environment waits behind it.`,
    build: set((locale, now) => [
      liveCard(RUNNING, SERIES, { locale, now }),
      envCard(STATUS, locale),
    ]),
  },
  {
    id: 'mod-next-method',
    name: 'Mod · next step: how to build the flows',
    description: `${MOD}: the project has no flows; four ways, each with a short description, one press sends the choice.`,
    kind: 'next',
    build: set((locale) => [methodCard(NO_FLOWS, locale)]),
  },
  {
    id: 'mod-next-method-off',
    name: 'Mod · next step: a way the project cannot use yet',
    description: `${MOD}: no API documentation and no frontend address: three ways are off, the reason stands under the list.`,
    kind: 'next',
    build: set((locale) => [
      methodCard(
        { ...NO_FLOWS, path: { docs: false, recording: false, frontend: false, journeys: [] } },
        locale,
      ),
    ]),
  },
  {
    id: 'mod-next-journeys',
    name: 'Mod · next step: pick the journeys',
    description: `${MOD}: nine proposed journeys, five a page, two marked; Build counts the marks.`,
    kind: 'next',
    build: (locale) => marked(9, 2, locale),
  },
  {
    id: 'mod-next-journeys-none',
    name: 'Mod · next step: no journey marked yet',
    description: `${MOD}: nothing is marked, so Build is off and says why when pressed.`,
    kind: 'next',
    build: (locale) => marked(9, 0, locale),
  },
  {
    id: 'mod-next-journeys-many',
    name: 'Mod · next step: 200 proposed journeys',
    description: `${MOD}: the card keeps the first hundred and pages them; the rest is in the full list of the Path tab.`,
    kind: 'next',
    build: (locale) => marked(200, 3, locale),
  },
  {
    id: 'mod-next-journeys-narrow',
    name: 'Mod · next step: journeys at 40 columns',
    description: `${MOD}: open from its one row, three rows a page, no description beside the names.`,
    kind: 'next',
    build: (locale) => marked(9, 1, locale, true),
  },
  {
    id: 'mod-compare-loading',
    name: 'Mod · runs to compare: reading the list',
    description: `${MOD}: the card of the runs to compare while the list is read (one read when it opens).`,
    kind: 'compare',
    build: (locale, now) => comparing(() => ({ state: 'loading' }), 0, locale, now),
  },
  {
    id: 'mod-compare-failed',
    name: 'Mod · runs to compare: the list could not be read',
    description: `${MOD}: the read failed; the card says so and offers Try again.`,
    kind: 'compare',
    build: (locale, now) => comparing(() => ({ state: 'failed' }), 0, locale, now),
  },
  {
    id: 'mod-compare-none',
    name: 'Mod · runs to compare: no run yet',
    description: `${MOD}: the project has no run; there is nothing to compare.`,
    kind: 'compare',
    build: (locale, now) => comparing(loadedRuns(0), 0, locale, now),
  },
  {
    id: 'mod-compare-one',
    name: 'Mod · runs to compare: one run, marked',
    description: `${MOD}: one run, opened from the card of a test with it marked; only the baseline is offered.`,
    kind: 'compare',
    build: (locale, now) => comparing(loadedRuns(1), 1, locale, now),
  },
  {
    id: 'mod-compare-two',
    name: 'Mod · runs to compare: two marked',
    description: `${MOD}: five runs, two marked; Compare is on, With baseline says only one run goes against it.`,
    kind: 'compare',
    build: (locale, now) => comparing(loadedRuns(5), 2, locale, now),
  },
  {
    id: 'mod-compare-twenty',
    name: 'Mod · runs to compare: twenty runs, third page',
    description: `${MOD}: the list pages every run the status lists (twenty), four rows a page; the third page is open.`,
    kind: 'compare',
    build: (locale, now) => comparing(loadedRuns(23), 1, locale, now, { page: 2 }),
  },
  {
    id: 'mod-compare-unknown-verdict',
    name: 'Mod · runs to compare: a verdict the card has no word for',
    description: `${MOD}: a run with a verdict the card does not know, one with no verdict, one with no target: only what is known is drawn.`,
    kind: 'compare',
    build: (locale, now) =>
      comparing(
        (at): CompareRead => ({
          state: 'loaded',
          runs: runsFor(4, at).map((run, n) =>
            n === 0
              ? { ...run, verdict: 'something_new' }
              : n === 1
                ? {
                    handle: run.handle,
                    target: run.target,
                    ...(run.when === undefined ? {} : { when: run.when }),
                  }
                : n === 2
                  ? { ...run, target: '' }
                  : run,
          ),
          more: 0,
        }),
        0,
        locale,
        now,
      ),
  },
  {
    id: 'mod-compare-narrow',
    name: 'Mod · runs to compare at 40 columns',
    description: `${MOD}: open from its one row, three rows a page, the time beside the handle.`,
    kind: 'compare',
    build: (locale, now) => comparing(loadedRuns(7), 1, locale, now, { open: true }),
  },
  {
    id: 'mod-queue',
    name: 'Mod · a queue of the mod',
    description: `${MOD}: SLA not met in front, one card of the project behind it (the fields; the flows wait their turn), ‹ 1/2 ›.`,
    build: set((locale, now) => [
      resultCard(SNAPSHOT, report('sla_failed', THRESHOLDS), { locale, now }),
      profileCard({ uncertainFields: ['auth.loginPath', 'tenant'] }, locale),
      docsCard({ oldDocs: { flows: ['Cart'], more: 0 } }, locale),
    ]),
  },
];
