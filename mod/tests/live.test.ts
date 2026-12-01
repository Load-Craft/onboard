// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// K1, the card of a test that runs, as Claude Code runs the mod: it is there from the first reading of
// the poll (no `run_start` call has to wait), it is updated in place, its series grows by itself, "Stop
// test" asks the same question as the panel and only a yes reaches the server, "Hide" hides this card
// only, and when the test ends the card of its end takes its place. The pure parts are in
// mod/test/liveCard.spec.ts.
import { expect, mock, test } from 'claude-code/testing';

// The manifest's userConfig has a required token without a default; a load without it fails.
// The value is a test sentinel, never a real token.
const CANARY = 'CANARY-SECRET-7f3a';
const CONFIGURED = { options: { api_token: CANARY } };
const POLISH = { options: { api_token: CANARY, locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const RUN_TEST = `${PREFIX}run_start`;
const UUID = '3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const HANDLE = `test_run:${UUID}`;
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const LIVE = `https://app.loadcraft.io/projects/${PROJECT}/gatling/executions/${UUID}/live`;
const POLL_MS = 5_000;

const STATUS = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: PROJECT, name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: true, active: true, caps: {} }],
  counts: { flows: 2, scenarios: 1, compositions: 1 },
  recentRuns: [],
  moreRuns: 0,
  operations: [{ handle: HANDLE, kind: 'test_run', startedAt: '2026-11-22T10:55:00.000Z' }],
  next: { step: 'run_start', hint: 'no_runs' },
};

const RATES = [120, 340, 500, 640, 690, 712, 700, 690];

/** The reading of the poll number `poll` (1 is the first); the test ends at poll `endsAt`. */
const reading = (poll: number, over: Record<string, unknown> = {}) => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 5 + poll * 5,
  load_elapsed_s: poll * 5,
  planned_s: 600,
  live: { rps: RATES[(poll - 1) % RATES.length] ?? 690, p95_ms: 910, error_pct: 0.6 },
  target: { kind: 'scenario', name: 'Guest checkout' },
  environment: { name: 'qa', protected: true },
  run: 'e-3f9a12c4',
  live_url: LIVE,
  ...over,
});

const REPORT = {
  verdict: { state: 'sla_passed', reasons: [] },
  thresholds: [],
  run: { durationS: 597.5 },
  requests: { total: 412300, perSecond: 690 },
  latency: { p50: 180, p95: 410, p99: 900 },
  errors: [],
  endpoints: [],
};

const BAND = {
  plugin: 'loadcraft',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const;

const PANE = {
  plugin: 'loadcraft',
  component: 'Pane',
  requestId: 'loadcraft',
  props: {
    title: 'LoadCraft',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
  },
} as const;

const block = (data: unknown) => ({
  value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false },
});

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

interface World {
  /** What the poll reads at its number `poll`; absent: `reading(poll)`. */
  readonly snapshot?: (poll: number) => Record<string, unknown>;
  readonly answer?: string | ((labels: readonly string[]) => string) | undefined;
  /** `run_start` holds for this many ms of test time (absent: it returns at once). */
  readonly hold?: number;
  /** The question is answered after this many ms of test time (absent: at once). */
  readonly slowAnswer?: number;
}

function world(on: Kit, clock: ReturnType<typeof mock.clock>, options: World = {}) {
  const seen = {
    polls: 0,
    others: [] as string[],
    cancels: [] as Record<string, unknown>[],
    questions: [] as { question: string; labels: string[] }[],
    toasts: [] as string[],
    reports: 0,
    states: [] as string[],
    prompts: [] as string[],
  };
  on('command.register', () => ({ value: undefined }));
  on('ui.open', () => ({ value: { isPlaced: true } }));
  on('ui.status', () => ({ value: undefined }));
  on('ui.toast', ($, e, next) => {
    seen.toasts.push(e.text);
    return next(e);
  });
  on('ui.notify', () => ({ value: { isSent: true, channel: 'kitty' } }));
  on('store.get', () => ({ value: undefined }));
  on('store.set', () => ({ value: undefined }));
  on('state.set', ($, e, next) => {
    seen.states.push(JSON.stringify(e.value));
    return next(e);
  });
  on('session.start', () => ({ cwd: '/work' }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text);
    return { text: e.text };
  });
  on('tool.call', { tool: RUN_TEST }, async () => {
    if (options.hold !== undefined) await clock.sleep(options.hold);
    const text = `Test started: ${HANDLE}`;
    return { ref: 1, result: text, text };
  });
  on('tool.call', { tool: `${PREFIX}project_get` }, () => ({ ref: 1, result: 'ok', text: 'ok' }));
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e) => {
    if (options.slowAnswer !== undefined) await clock.sleep(options.slowAnswer);
    const [first] = e.questions;
    const labels = first.options.map((option: { label: string }) => option.label);
    seen.questions.push({ question: first.question, labels });
    if (options.answer === undefined) return { deny: 'The user dismissed the question.' };
    const answer = typeof options.answer === 'function' ? options.answer(labels) : options.answer;
    return { result: { answers: { [first.question]: answer } } };
  });
  on('mcp.call', ($, e) => {
    if (e.args['progress'] === true) return block({ progress: [] });
    if (e.tool === 'process_cancel') {
      seen.cancels.push({ ...e.args });
      return block({});
    }
    if (e.tool !== 'process_get_status') seen.others.push(e.tool);
    if (e.args['result'] !== undefined) {
      seen.reports += 1;
      return block(REPORT);
    }
    if (e.args['operation'] !== undefined) {
      seen.polls += 1;
      return block((options.snapshot ?? reading)(seen.polls));
    }
    return block(STATUS);
  });
  return seen;
}

/** The test started and the poll has read it `polls` times. */
async function started($: Dollar, clock: ReturnType<typeof mock.clock>, polls: number) {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: RUN_TEST });
  await clock.settle();
  await clock.advance(POLL_MS * polls);
  await clock.settle();
}

const band = ($: Dollar, props: Partial<typeof BAND.props> = {}, surface = 'terminal') =>
  $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface });

const YES = (labels: readonly string[]) => labels[0] ?? '';
const NO = (labels: readonly string[]) => labels[1] ?? '';

test(
  'the card is there from the first reading, with no run_start call waiting for the test',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock);
    await started($, clock, 3);

    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Guest checkout · qa/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /e-3f9a12c4/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /left/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /requests\/s/ })).toBeDefined();
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    expect(await ui.find({ key: 'component-hide' })).toBeDefined();
    // The step row of the band is still there beneath it.
    expect(await ui.find({ type: 'Text', text: /LoadCraft · shop/ })).toBeDefined();
    await ui.unmount();

    // Only the status and the readings of the test were asked of the server.
    expect(seen.others).toEqual([]);
    expect(seen.polls).toBe(3);
  },
);

test(
  'the series is gathered with no call waiting, and the card is updated in place by its key',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    world(on, clock);
    await started($, clock, 2);
    const ui = await band($);
    const first = await ui.find({ type: 'Text', text: /zostało/ });
    expect(first?.text).toContain('zostało 9:50');
    const before = await ui.find({ type: 'Text', text: /^[▁▂▃▄▅▆▇█]+$/ });
    expect(before?.text).toHaveLength(2);

    // Three more readings: the same card, the time left changed, the chart grew; no second card.
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    expect((await ui.find({ type: 'Text', text: /zostało/ }))?.text).toContain('zostało 9:35');
    expect((await ui.find({ type: 'Text', text: /^[▁▂▃▄▅▆▇█]+$/ }))?.text).toHaveLength(5);
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'the series goes on after the run_start call that waited for the test has returned',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    world(on, clock, { hold: 12_000 });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: 'toolu_run_01' });
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    // While the call holds, the row under it is Claude Code's own: the test is the card above the prompt.
    const row = await $.ui.mount({
      plugin: 'loadcraft',
      surface: 'terminal',
      component: 'ToolProgress',
      props: { tool_use_id: 'toolu_run_01', kind: 'background_hint', hint: '(ctrl+b)' },
    });
    expect(await row.keepsBeneath()).toBe(true);
    await row.unmount();
    await called;
    await clock.settle();

    const ui = await band($);
    const before = await ui.find({ type: 'Text', text: /^[▁▂▃▄▅▆▇█]+$/ });
    expect(before).toBeDefined();
    // The call is over, the test is not: three more readings add to the same chart.
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    expect((await ui.find({ type: 'Text', text: /^[▁▂▃▄▅▆▇█]+$/ }))?.text.length).toBeGreaterThan(
      before?.text.length ?? 99,
    );
    await ui.unmount();
  },
);

test(
  'Stop test asks the question of the panel; a yes sends one process_cancel',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock, { answer: YES });
    await started($, clock, 2);
    const ui = await band($);

    await ui.press({ key: 'component-stop' });
    await clock.settle();

    expect(seen.questions).toHaveLength(1);
    // The numbers of the last reading are in the question, and nothing else asks it again.
    expect(seen.questions[0]?.question).toContain('0:10');
    expect(seen.cancels).toEqual([{ operation: HANDLE, from_panel: true }]);
    // The card stays: the server says when the test is cancelled.
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    await ui.unmount();
  },
);

const NOT_A_YES: readonly [string, World['answer']][] = [
  ['a no', NO],
  ['a closed dialog', undefined],
  ['an answer that is not the yes label', () => 'Sure, why not'],
];

for (const [name, answer] of NOT_A_YES) {
  test(`Stop test: ${name} sends no cancel and the card stays`, CONFIGURED, async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock, { answer });
    await started($, clock, 2);
    const ui = await band($);
    await ui.press({ key: 'component-stop' });
    await clock.settle();
    expect(seen.questions).toHaveLength(1);
    expect(seen.cancels).toEqual([]);
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    await ui.unmount();
  });
}

test(
  'the panel and the card share one question: a second press while it is open asks nothing',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock, { answer: YES, slowAnswer: 3_000 });
    await started($, clock, 2);
    const ui = await band($);
    const pane = await $.ui.mount({ ...PANE, surface: 'vscode' });

    const first = ui.press({ key: 'component-stop' });
    await clock.advance(500);
    const second = pane.press({ key: 'cancel' });
    await clock.advance(500);
    const third = ui.press({ key: 'component-stop' });
    await clock.advance(3_000);
    await Promise.all([first, second, third]);
    await clock.settle();

    expect(seen.questions).toHaveLength(1);
    expect(seen.cancels).toHaveLength(1);
    await pane.unmount();
    await ui.unmount();
  },
);

test(
  'Hide hides this card only; the end of the test still comes as a card',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    world(on, clock, {
      snapshot: (poll) => (poll >= 4 ? reading(poll, { phase: 'completed' }) : reading(poll)),
    });
    await started($, clock, 2);
    const ui = await band($);

    await ui.press({ key: 'component-hide' });
    await clock.settle();
    expect(await ui.find({ key: 'component-stop' })).toBeUndefined();
    // The next reading does not bring it back.
    await clock.advance(POLL_MS);
    await clock.settle();
    expect(await ui.find({ key: 'component-stop' })).toBeUndefined();

    // The test ends: its end is a card of its own.
    await clock.advance(POLL_MS * 2);
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'when the test ends the card of its end takes the place of K1, in front, once',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock, {
      snapshot: (poll) => (poll >= 4 ? reading(poll, { phase: 'completed' }) : reading(poll)),
    });
    await started($, clock, 3);
    const ui = await band($);
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeUndefined();

    await clock.advance(POLL_MS);
    await clock.settle();

    expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeDefined();
    expect(await ui.find({ key: 'component-report' })).toBeDefined();
    expect(await ui.find({ key: 'component-stop' })).toBeUndefined();
    expect(await ui.find({ key: 'component-hide' })).toBeUndefined();
    // One card in the queue: K2 in its place, no counter, and the verdict is read once.
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    expect(seen.reports).toBe(1);
    await ui.unmount();
  },
);

test('a test that is stopped ends as the stopped card', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  world(on, clock, {
    snapshot: (poll) => (poll >= 3 ? reading(poll, { phase: 'cancelled' }) : reading(poll)),
  });
  await started($, clock, 3);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /Test stopped/ })).toBeDefined();
  expect(await ui.find({ key: 'component-stop' })).toBeUndefined();
  await ui.unmount();
});

test(
  'on a narrow bar the card is one row with the percent and the rate; "more" opens it',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    world(on, clock);
    await started($, clock, 2);
    const ui = await band($, { bodyColumns: 40 });
    const row = await ui.find({ type: 'Text', text: /Test trwa/ });
    expect(row?.text).toMatch(/^ℹ Test trwa 2% · 340\/s/u);
    expect(await ui.find({ key: 'component-@more' })).toBeDefined();
    expect(await ui.find({ key: 'component-stop' })).toBeUndefined();

    await ui.press({ key: 'component-@more' });
    await clock.settle();
    expect(await ui.find({ key: 'component-stop' })).toBeDefined();
    expect(await ui.find({ key: 'component-hide' })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'VS Code has no band: the card is listed in the panel, closed there, and never toasted',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock);
    await $.session.start({ surface: 'vscode', isInteractive: true, cwd: '/work' });
    await $.tool.call({ tool: RUN_TEST });
    await clock.settle();
    await clock.advance(POLL_MS * 2);
    await clock.settle();

    const ui = await $.ui.mount({ ...PANE, surface: 'vscode' });
    expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
    expect(await ui.find({ key: 'notice-close-0' })).toBeDefined();
    await ui.unmount();
    expect(seen.toasts.filter((text) => text.includes('Test running'))).toEqual([]);
  },
);

test(
  'a collapsed band says no toast for the card of a test: the status line carries it',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock);
    await started($, clock, 2);
    const ui = await band($, { isCollapsed: true });
    expect(await ui.find({ key: 'component-stop' })).toBeUndefined();
    await ui.unmount();
    expect(seen.toasts.filter((text) => text.includes('Test running'))).toEqual([]);
  },
);

test(
  'the names of the test never reach the drawing or the state unmasked',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = world(on, clock, {
      snapshot: (poll) =>
        reading(poll, {
          target: { kind: 'scenario', name: `Checkout token=${CANARY}` },
          environment: { name: `qa password=${CANARY}`, protected: false },
          reason: undefined,
        }),
    });
    await started($, clock, 2);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
    expect(JSON.stringify(await ui.find({ type: 'Text', text: /Checkout/ }))).not.toContain(CANARY);
    expect(JSON.stringify(await ui.find({ type: 'Text', text: /qa/ }))).not.toContain(CANARY);
    await ui.unmount();
    expect(seen.states.join('')).not.toContain(CANARY);
  },
);

test('a server that does not name the target still gets the card', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  world(on, clock, {
    snapshot: (poll) => {
      const old: Record<string, unknown> = { ...reading(poll) };
      for (const name of ['target', 'environment', 'run', 'live_url']) delete old[name];
      return old;
    },
  });
  await started($, clock, 2);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
  // The handle is the one the mod makes from the operation, and the target is not invented.
  expect(await ui.find({ type: 'Text', text: /e-3f9a12c4/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /Guest checkout/ })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: /Live results/ })).toBeUndefined();
  await ui.unmount();
});
