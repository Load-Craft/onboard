// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest. The row is covered
// by mod/test/bars.spec.ts (`progressLine`) and the series by mod/test/series.spec.ts; here the hooks
// are checked on the test clock (no real time passes): the call of `run_start` holds, the poll finds the
// test and reads its numbers, and the band draws one row of progress for it. No row is drawn under the
// waiting call itself.
import { expect, mock, test } from 'claude-code/testing';

// The manifest's userConfig has a required token without a default; a load without it fails.
// The value is a test sentinel, never a real token.
const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };

/** A server that has no `process_watch`: the mod falls back to its poll, as the tests of the poll expect. */
const NO_WATCH = {
  value: {
    content: [{ type: 'text', text: 'MCP error -32602: Tool process_watch not found' }],
    isError: true,
  },
};
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const RUN_TEST = `${PREFIX}run_start`;
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const CALL = 'toolu_run_01';
const POLL_MS = 5_000;
const HINT = '(ctrl+b to run in background)';

const BAND_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 200,
  scroll: { offset: 0, bodyRows: 9 },
  view: {},
};

const STATUS = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  environments: [{ name: 'perf', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 1, scenarios: 1, compositions: 1 },
  recentRuns: [],
  moreRuns: 0,
  operations: [{ handle: HANDLE, kind: 'test_run', startedAt: '2026-11-22T10:55:00.000Z' }],
  next: { step: 'run_start', hint: 'no_runs' },
};

const RATES = [120, 340, 500, 640, 690];
const snapshot = (poll: number, extra: Record<string, unknown> = {}) => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 5 + poll * 5,
  load_elapsed_s: poll * 5,
  planned_s: 600,
  live: { rps: RATES[Math.min(poll, RATES.length) - 1] ?? 690, p95_ms: 910, error_pct: 0.6 },
  ...extra,
});

const answer = (data: unknown) => ({
  value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false },
});

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

const TEXT_RESULT = `Test still running: ${HANDLE}`;

/**
 * A server that answers the status read with STATUS and each poll with the next snapshot, and a
 * `run_start` that holds for `holdMs` of test time, as the real tool does while it waits.
 */
function setup(
  on: Kit,
  clock: ReturnType<typeof mock.clock>,
  holdMs: number,
  listed: readonly object[] = STATUS.operations,
) {
  const seen = {
    asked: [] as string[],
    polls: 0,
    started: false,
    statusReads: 0,
    others: [] as string[],
    texts: [] as string[],
  };
  on('session.start', () => ({ cwd: '/work' }));
  on('ui.status', ($, e, next) => next(e));
  on('tool.call', async () => {
    await clock.sleep(holdMs);
    return { ref: 1, result: TEXT_RESULT, text: TEXT_RESULT };
  });
  on('mcp.call', ($, e) => {
    if (e.tool === 'process_watch') return NO_WATCH;
    if (e.tool !== 'process_get_status') seen.others.push(e.tool);
    // The bars of the operations in progress (bars.ts) read the plugin's own state file: not a status read.
    if (e.args['progress'] === true) return answer({ progress: [] });
    if (e.args['operation'] === undefined) {
      // The first status read is the one of the start of the session: no test is under way yet.
      if (!seen.started) {
        seen.started = true;
        return answer({ ...STATUS, operations: [] });
      }
      seen.statusReads += 1;
      return answer({ ...STATUS, operations: listed });
    }
    seen.polls += 1;
    seen.asked.push(String(e.args['operation']));
    return answer(snapshot(seen.polls));
  });
  return seen;
}

async function band($: Dollar, surface = 'terminal') {
  return $.ui.mount({
    plugin: 'loadcraft',
    surface,
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });
}

async function under($: Dollar, call = CALL) {
  return $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'ToolProgress',
    props: { tool_use_id: call, kind: 'background_hint', hint: HINT },
  });
}

test(
  'while run_start holds, the band shows one row with the numbers of the test',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    // the call holds just past the checks: every tick of the poll costs real time, so none is spent after them
    const seen = setup(on, clock, POLL_MS * 6);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });

    // Before the test is known there is no row of progress.
    const before = await band($);
    expect(await before.find({ type: 'Text', text: /żąd\/s/ })).toBeUndefined();
    await before.unmount();

    // First tick: the status read finds the test. Second tick: the poll reads its numbers.
    await clock.advance(POLL_MS * 2);
    const ui = await band($);
    const row = await ui.find({ type: 'Text', text: /● Test/ });
    expect(row?.text).toMatch(/shop · perf/);
    expect(row?.text).toMatch(
      /● Test {2}.* 1% {2}0:05 z 10:00 · zostało 9:55 · 120 żąd\/s · p95 910 ms · błędy 0,6%$/u,
    );

    // Every read of the poll moves the row, and the band is drawn again by itself.
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /640 żąd\/s/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /3% {2}0:20 z 10:00/u })).toBeDefined();
    await ui.unmount();

    // Only process_get_status is read, one read at a time, and nothing the user did not ask for is sent.
    expect(seen.others).toEqual([]);
    expect(seen.statusReads).toBe(1);
    await clock.advance(POLL_MS);
    await called;
  },
);

test('the same row in English', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  setup(on, clock, 60_000);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
  await clock.advance(POLL_MS * 2);
  const ui = await band($);
  expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toMatch(
    /0:05 of 10:00 · 9:55 left · 120 req\/s · p95 910 ms · errors 0\.6%$/u,
  );
  await ui.unmount();
  await clock.advance(60_000);
  await called;
});

test(
  'no row is drawn under the waiting call: the bar is in the band only',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    setup(on, clock, 60_000);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(POLL_MS * 2);
    for (const call of [CALL, 'toolu_other']) {
      const ui = await under($, call);
      expect(await ui.keepsBeneath(), call).toBe(true);
      expect(await ui.find({ type: 'Text', text: /żąd\/s|req\/s/ }), call).toBeUndefined();
      await ui.unmount();
    }
    await clock.advance(60_000);
    await called;
  },
);

test('VS Code has no band: no row there', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  setup(on, clock, 60_000);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
  await clock.advance(POLL_MS * 2);
  const ui = await band($, 'vscode');
  expect(await ui.keepsBeneath()).toBe(true);
  await ui.unmount();
  await clock.advance(60_000);
  await called;
});

test('a call of another tool records no test, so there is no row', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  const seen = setup(on, clock, 30_000);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: `${PREFIX}scenario_generate`, tool_use_id: 'toolu_scn' });
  await clock.advance(POLL_MS * 3);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /żąd\/s|req\/s/ })).toBeUndefined();
  await ui.unmount();
  // No test, no poll of an operation.
  expect(seen.polls).toBe(0);
  await clock.advance(30_000);
  await called;
});

test(
  'when the call returns the row stays: the test goes on and the poll goes on with it',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    setup(on, clock, 12_000);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(POLL_MS * 2);
    await clock.advance(POLL_MS);
    const result = await called;
    await clock.settle();
    // What the model reads is what the server sent, untouched.
    expect(result).toEqual({ ref: 1, result: TEXT_RESULT, text: TEXT_RESULT });
    await clock.advance(POLL_MS * 2);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /req\/s/ })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'a test that has ended leaves no row, even while the call still holds',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    on('session.start', () => ({ cwd: '/work' }));
    on('ui.status', ($, e, next) => next(e));
    on('ui.log', () => ({ value: undefined }));
    on('tool.call', async () => {
      await clock.sleep(60_000);
      return { ref: 1, result: TEXT_RESULT, text: TEXT_RESULT };
    });
    let polls = 0;
    let started = false;
    on('mcp.call', ($, e) => {
      if (e.tool === 'process_watch') return NO_WATCH;
      if (e.args['progress'] === true) return answer({ progress: [] });
      if (e.args['operation'] === undefined) {
        // The first status read is the one of the start of the session: no test is under way yet.
        const first = !started;
        started = true;
        return answer(first ? { ...STATUS, operations: [] } : STATUS);
      }
      polls += 1;
      return answer(polls < 2 ? snapshot(polls) : snapshot(polls, { phase: 'completed' }));
    });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(POLL_MS * 2);
    const live = await band($);
    expect(await live.find({ type: 'Text', text: /żąd\/s|req\/s/ })).toBeDefined();
    await live.unmount();
    await clock.advance(POLL_MS);
    const ended = await band($);
    expect(await ended.find({ type: 'Text', text: /żąd\/s|req\/s/ })).toBeUndefined();
    await ended.unmount();
    await clock.advance(60_000);
    await called;
  },
);

test('a server that does not answer leaves the band alone', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  on('session.start', () => ({ cwd: '/work' }));
  on('tool.call', async () => {
    await clock.sleep(30_000);
    return { ref: 1, result: TEXT_RESULT, text: TEXT_RESULT };
  });
  on('mcp.call', () => ({ deny: 'server not connected' }));
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
  await clock.advance(POLL_MS * 4);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /żąd\/s|req\/s/ })).toBeUndefined();
  await ui.unmount();
  await clock.advance(30_000);
  await called;
});

test('nothing secret reaches the drawing or the state', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  setup(on, clock, 60_000);
  const states: string[] = [];
  on('state.set', ($, e, next) => {
    states.push(JSON.stringify(e.value));
    return next(e);
  });
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
  await clock.advance(POLL_MS * 3);
  const ui = await band($);
  expect(JSON.stringify(await ui.find({ type: 'Text', text: /żąd\/s|req\/s/ }))).not.toContain(
    'CANARY-SECRET',
  );
  await ui.unmount();
  expect(states.join('')).not.toContain('CANARY-SECRET');
  await clock.advance(60_000);
  await called;
});

test('an old operation that never ended does not hide the running test', POLISH, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  const stale = {
    handle: 'record_run:old-1',
    kind: 'record_run',
    startedAt: '2026-11-20T10:00:00.000Z',
  };
  const seen = setup(on, clock, 60_000, [stale, ...STATUS.operations]);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
  await clock.advance(POLL_MS * 2);
  const ui = await band($);
  expect((await ui.find({ type: 'Text', text: /żąd\/s/ }))?.text).toContain('120 żąd/s');
  expect(seen.asked[0]).toBe(HANDLE);
  await ui.unmount();
  await clock.advance(60_000);
  await called;
});

/**
 * A `run_start` that waits (for the person's consent, say) before the test exists: the status read finds the
 * test when it starts, so it is read when the call opens and then rarely; `listed` is what the status lists.
 */
function waitingCall(on: Kit, clock: ReturnType<typeof mock.clock>, watch: boolean) {
  const seen = { reads: 0, polls: 0, watches: 0, listed: [] as readonly object[], announce: false };
  on('session.start', () => ({ cwd: '/work' }));
  on('ui.status', ($, e, next) => next(e));
  on('ui.log', () => ({ value: undefined }));
  on('tool.call', async () => {
    await clock.sleep(150_000);
    return { ref: 1, result: TEXT_RESULT, text: TEXT_RESULT };
  });
  on('mcp.call', async ($, e) => {
    if (e.tool === 'process_watch') {
      if (!watch) return NO_WATCH;
      seen.watches += 1;
      const cursor = `e1.${String(seen.watches)}.s0-0`;
      if (seen.watches === 1) {
        return answer({
          v: 1,
          cursor,
          changed: true,
          timedOut: false,
          full: true,
          reasons: ['state'],
        });
      }
      await clock.sleep(20_000);
      if (seen.announce) {
        seen.announce = false;
        return answer({
          v: 1,
          cursor,
          changed: true,
          timedOut: false,
          reasons: ['state'],
          read: ['status'],
        });
      }
      return answer({ v: 1, cursor, changed: false, timedOut: true });
    }
    if (e.args['progress'] === true) return answer({ progress: [] });
    if (e.args['operation'] === undefined) {
      seen.reads += 1;
      return answer({ ...STATUS, operations: seen.listed });
    }
    seen.polls += 1;
    return answer(snapshot(seen.polls));
  });
  return seen;
}

test(
  'a run_start that waits a minute with no test yet reads the status at most once in 30 s without the watch',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = waitingCall(on, clock, false);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(POLL_MS * 2);
    const before = seen.reads;
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(60_000);
    const waited = seen.reads - before;
    expect(waited).toBeGreaterThanOrEqual(1);
    expect(waited).toBeLessThanOrEqual(3);
    // the test starts: a read finds it, and the poll follows it
    seen.listed = STATUS.operations;
    await clock.advance(35_000);
    expect(seen.polls).toBeGreaterThan(0);
    await clock.advance(120_000);
    await called;
  },
);

test(
  'a run_start that waits a minute with no test yet reads the status once while the watch works',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = waitingCall(on, clock, true);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(POLL_MS * 2);
    expect(seen.watches).toBeGreaterThan(1);
    const before = seen.reads;
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(60_000);
    expect(seen.reads - before).toBeLessThanOrEqual(1);
    // the test starts: the watch says so and asks for the status, which is read
    const quiet = seen.reads;
    seen.listed = STATUS.operations;
    seen.announce = true;
    await clock.advance(25_000);
    expect(seen.reads).toBeGreaterThan(quiet);
    await clock.advance(120_000);
    await called;
  },
);

test(
  'a test that ended leaves the band once the state lets go of it, though its last snapshot was mid-run',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const listed: object[] = [...STATUS.operations];
    const seen = setup(on, clock, POLL_MS * 3, listed);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: RUN_TEST, tool_use_id: CALL });
    await clock.advance(POLL_MS * 2);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /● Test/ })).toBeDefined();
    await clock.advance(POLL_MS);
    await called;
    // The test ends between two reads of its snapshot: the status lists it no more, and the report is
    // read, which lets go of the operation before a snapshot of its end was read.
    listed.length = 0;
    const report = $.tool.call({
      tool: `${PREFIX}results_get_report`,
      tool_use_id: 'toolu_report_01',
    });
    await clock.advance(POLL_MS * 4);
    await report;
    await clock.advance(POLL_MS * 2);
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /● Test/ })).toBeUndefined();
    expect(seen.others).toEqual([]);
    await ui.unmount();
  },
);
