// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The drawing itself is covered by mod/test/band.spec.ts; here the hooks are checked: the band is
// drawn above the prompt on the terminal and the desktop, never on VS Code (where the step goes to
// the status line), and what lies beneath the band is kept.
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

const TOOL = 'mcp__plugin_loadcraft_lc__run_start';
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const STATUS = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  environments: [{ name: 'qa', isDefault: true, protected: true, active: true, caps: {} }],
  counts: { flows: 1, scenarios: 1, compositions: 1 },
  recentRuns: [],
  moreRuns: 0,
  operations: [{ handle: HANDLE, kind: 'test_run', startedAt: '2026-11-22T10:55:00.000Z' }],
  next: { step: 'run_start', hint: 'no_runs' },
};

const BAND_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 200,
  scroll: { offset: 0, bodyRows: 9 },
  view: {},
};

type Kit = Parameters<Parameters<typeof test>[2]>[1];

/** Starts a session on `surface` and fills its state: a LoadCraft tool call, then the status read. */
async function fillState(
  $: Parameters<Parameters<typeof test>[2]>[0],
  on: Kit,
  surface = 'terminal',
) {
  const clock = mock.clock(on, { now: 1_000 });
  on('session.start', () => ({ cwd: '/work' }));
  on('tool.call', () => ({ ref: 1, result: 'done', text: 'done' }));
  on('mcp.call', () => ({
    value: { content: [{ type: 'text', text: JSON.stringify(STATUS) }], isError: false },
  }));
  // The mod learns where it draws from `session.start`.
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: TOOL });
  await clock.settle();
  return clock;
}

test('the terminal draws the row of what goes on above the prompt', CONFIGURED, async ($, on) => {
  await fillState($, on);

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  // The test is known from the status but not read yet: the wait, in the one row with the scope.
  const row = await ui.find({ type: 'Text', text: /^shop · ⚠ qa {2}◌ Test/ });
  expect(row).toBeDefined();
  // The name is on the line above the row, not in it.
  expect(await ui.find({ type: 'Text', text: /^── LoadCraft ─+$/ })).toBeDefined();
  await ui.unmount();
});

test('the desktop draws it too, in the language of the plugin option', POLISH, async ($, on) => {
  await fillState($, on);

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'desktop',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(await ui.find({ type: 'Text', text: /shop · ⚠ qa {2}◌ Test/ })).toBeDefined();
  await ui.unmount();
});

test('what lies beneath the band is drawn inside our Box', CONFIGURED, async ($, on) => {
  await fillState($, on);
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(await ui.keepsBeneath()).toBe(true);
  await ui.unmount();
});

test('a narrow band keeps the sign of the environment and the test', CONFIGURED, async ($, on) => {
  await fillState($, on);
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { ...BAND_PROPS, bodyColumns: 30 },
  });

  const row = await ui.find({ type: 'Text', text: /◌ Test/ });
  expect(row?.text).toContain('⚠ qa');
  expect(row?.text).not.toContain('LoadCraft');
  await ui.unmount();
});

test('an empty state draws nothing and passes the band on', CONFIGURED, async ($, on) => {
  mock.clock(on, { now: 1_000 });
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(await ui.find({ type: 'Text', text: /LoadCraft/ })).toBeUndefined();
  expect(await ui.keepsBeneath()).toBe(true);
  await ui.unmount();
});

test('a survey holds the band: the mod yields', CONFIGURED, async ($, on) => {
  await fillState($, on);
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { ...BAND_PROPS, hasSurvey: true },
  });

  expect(await ui.find({ type: 'Text', text: /LoadCraft/ })).toBeUndefined();
  await ui.unmount();
});

test(
  'VS Code has no band: the default drawing and the mode of the band in the status line',
  CONFIGURED,
  async ($, on) => {
    const statuses: (string | undefined)[] = [];
    on('ui.status', ($$, e, next) => {
      statuses.push(e.text);
      return next(e);
    });
    await fillState($, on, 'vscode');

    const ui = await $.ui.mount({
      plugin: 'loadcraft',
      surface: 'vscode',
      component: 'AbovePrompt',
      props: BAND_PROPS,
    });
    expect(await ui.keepsBeneath()).toBe(true);
    expect(await ui.find({ type: 'Text', text: /LoadCraft/ })).toBeUndefined();
    await ui.unmount();

    const last = statuses[statuses.length - 1];
    // The line is the mode of the band (a test that has begun), the protected one in capitals.
    expect(last).toBe('LoadCraft · shop · ⚠ QA · ◌ Test · 0:00');
  },
);

test('the status line is set only when it changed', CONFIGURED, async ($, on) => {
  const statuses: (string | undefined)[] = [];
  on('ui.status', ($$, e, next) => {
    statuses.push(e.text);
    return next(e);
  });
  const clock = await fillState($, on, 'vscode');
  const before = statuses.length;

  // The same call again learns nothing new: the status read answers the same.
  await $.tool.call({ tool: TOOL });
  await clock.settle();

  expect(before).toBeGreaterThan(0);
  expect(statuses.length).toBe(before);
});

test('the terminal gets no status line (it has the band)', CONFIGURED, async ($, on) => {
  const statuses: (string | undefined)[] = [];
  on('ui.status', ($$, e, next) => {
    statuses.push(e.text);
    return next(e);
  });
  await fillState($, on);

  expect(statuses).toEqual([]);
});

test('the secret never reaches the drawing', CONFIGURED, async ($, on) => {
  await fillState($, on);
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(JSON.stringify(await ui.drawn())).not.toContain('CANARY-SECRET');
  await ui.unmount();
});

// ---- mode 2: one row for the test that runs ---------------------------------------------------------

const POLL_MS = 5_000;

const snapshotOf = (poll: number, users?: number) => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 5 + poll * 30,
  load_elapsed_s: poll * 30,
  planned_s: 300,
  live: {
    rps: 100 + poll,
    p95_ms: 400,
    error_pct: 0.3,
    ...(users === undefined ? {} : { users }),
  },
  run: 'e-7c41a2d9',
});

const reply = (data: unknown) => ({
  value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false },
});

/** A server that lists the test in the status and answers each poll of it with the next snapshot. */
function live(on: Kit, clock: ReturnType<typeof mock.clock>, users?: number) {
  const seen = { polls: 0, others: [] as string[] };
  on('session.start', () => ({ cwd: '/work' }));
  on('ui.status', ($, e, next) => next(e));
  on('mcp.call', (_$, e) => {
    if (e.tool === 'process_watch') return NO_WATCH;
    if (e.tool !== 'process_get_status') seen.others.push(e.tool);
    if (e.args['progress'] === true) return reply({ progress: [] });
    if (e.args['operation'] === undefined) return reply(STATUS);
    seen.polls += 1;
    return reply(snapshotOf(seen.polls, users));
  });
  return { clock, seen };
}

async function above($: Parameters<Parameters<typeof test>[2]>[0], columns = 200) {
  return $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { ...BAND_PROPS, bodyColumns: columns },
  });
}

test(
  'a running test is one row, and a tick of the poll moves its percent',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const { seen } = live(on, clock, 120);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(POLL_MS * 2);

    const ui = await above($);
    // The project, the environment and the test are one Text: one row, not a row of steps and one of progress.
    const first = await ui.find({ type: 'Text', text: /shop · ⚠ qa {2}● Test/ });
    expect(first?.text).toMatch(
      / 20% {2}1:00 z 5:00 · zostało 4:00 · 120 VU · 102 żąd\/s · p95 400 ms/u,
    );
    expect(await ui.find({ type: 'Text', text: /^ \d+% / })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /06 Uruchomienie/ })).toBeUndefined();

    // Every read of the poll moves the row, and the band is drawn again by itself.
    await clock.advance(POLL_MS * 2);
    await clock.settle();
    expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toMatch(/ 40% {2}2:00 z 5:00/u);
    await ui.unmount();
    // Only reads of the status, and nothing the user did not ask for is sent.
    expect(seen.others).toEqual([]);
  },
);

/**
 * A server that has `process_watch`: the first wait comes back at once with the whole picture and the
 * snapshot of the test, the next waits hang for `holdMs` of test time and then bring a live frame (or time out).
 */
function watched(on: Kit, clock: ReturnType<typeof mock.clock>, frames: readonly number[]) {
  const seen = { watches: 0, polls: 0, barReads: 0, statusReads: 0, since: [] as unknown[] };
  on('session.start', () => ({ cwd: '/work' }));
  on('ui.status', ($, e, next) => next(e));
  on('mcp.call', async (_$, e) => {
    if (e.tool === 'process_watch') {
      seen.watches += 1;
      seen.since.push(e.args['since']);
      const cursor = `e1.${seen.watches}.s0-0`;
      if (seen.watches === 1) {
        return reply({
          v: 1,
          cursor,
          changed: true,
          timedOut: false,
          full: true,
          reasons: ['state'],
          operation: { ...snapshotOf(1, 120), v: 1 },
          progress: { v: 1, progress: [], ended: [] },
        });
      }
      await clock.sleep(2_000);
      const rps = frames[seen.watches - 2];
      return rps === undefined
        ? reply({ v: 1, cursor, changed: false, timedOut: true })
        : reply({
            v: 1,
            cursor,
            changed: true,
            timedOut: false,
            reasons: ['live'],
            live: { handle: HANDLE, rps, users: 120, at: '2026-12-02T10:00:00.000Z' },
          });
    }
    if (e.args['progress'] === true) {
      seen.barReads += 1;
      return reply({ progress: [] });
    }
    if (e.args['operation'] === undefined) {
      seen.statusReads += 1;
      return reply(STATUS);
    }
    seen.polls += 1;
    return reply(snapshotOf(seen.polls + 10, 120));
  });
  return seen;
}

test(
  'a live frame redraws the row of the test at once, with no tick of the poll',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = watched(on, clock, [777, 888]);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    // The whole picture came with the first answer: the snapshot of the test is on the row.
    await clock.advance(1_500);
    const ui = await above($);
    expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toContain('101 żąd/s');
    // A frame comes two seconds later: well before the first tick of the poll (5 s).
    await clock.advance(2_000);
    await clock.settle();
    expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toContain('777 żąd/s');
    await clock.advance(2_000);
    await clock.settle();
    expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toContain('888 żąd/s');
    await ui.unmount();
    // The waits went on with the cursor of the last answer, and the poll and the read of the bars did not run.
    expect(seen.since.slice(0, 3)).toEqual([undefined, 'e1.1.s0-0', 'e1.2.s0-0']);
    expect(seen.polls).toBe(0);
    expect(seen.barReads).toBe(0);
  },
);

test('a server that fails the watch twice is polled as before', POLISH, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  const seen = { polls: 0, watches: 0 };
  on('session.start', () => ({ cwd: '/work' }));
  on('ui.status', ($, e, next) => next(e));
  on('mcp.call', (_$, e) => {
    if (e.tool === 'process_watch') {
      seen.watches += 1;
      return { deny: 'server not connected' };
    }
    if (e.args['progress'] === true) return reply({ progress: [] });
    if (e.args['operation'] === undefined) return reply(STATUS);
    seen.polls += 1;
    return reply(snapshotOf(seen.polls, 120));
  });
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.advance(POLL_MS * 2);
  const ui = await above($);
  expect((await ui.find({ type: 'Text', text: /● Test/ }))?.text).toContain('102 żąd/s');
  await ui.unmount();
  // Two tries in the first seconds, then a minute of the poll with no further try.
  expect(seen.watches).toBe(2);
  expect(seen.polls).toBeGreaterThanOrEqual(2);
});

test('without live.users the row has no users, with it it has the count', POLISH, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  live(on, clock, undefined);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.advance(POLL_MS * 2);
  const ui = await above($);
  const row = await ui.find({ type: 'Text', text: /● Test/ });
  expect(row?.text).toContain('102 żąd/s');
  expect(row?.text).not.toContain('VU');
  await ui.unmount();
});

test(
  'a narrow band keeps the percent, the p95 and the errors of the test',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    live(on, clock, 120);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(POLL_MS * 2);
    const ui = await above($, 50);
    const row = await ui.find({ type: 'Text', text: /● Test/ });
    expect(row?.text).toMatch(/● Test 20% {2}1:00 · p95 400 ms.* · 0,3%$/u);
    expect(row?.text).not.toContain('VU');
    expect([...(row?.text ?? '')].length).toBeLessThanOrEqual(50);
    await ui.unmount();
  },
);

test(
  'the result of a test that ended stays for 15 seconds, the whole of them',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    let polls = 0;
    on('session.start', () => ({ cwd: '/work' }));
    on('ui.status', ($, e, next) => next(e));
    on('ui.log', () => ({ value: undefined }));
    on('mcp.call', (_$, e) => {
      if (e.tool === 'process_watch') return NO_WATCH;
      if (e.args['progress'] === true) return reply({ progress: [] });
      if (e.args['operation'] === undefined) return reply(STATUS);
      polls += 1;
      return reply(polls < 3 ? snapshotOf(polls) : { ...snapshotOf(polls), phase: 'completed' });
    });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(POLL_MS * 2);
    const ui = await above($);
    expect(await ui.find({ type: 'Text', text: /● Test/ })).toBeDefined();

    // The poll finds the end: the row is now the result, and it is still there after the six seconds a bar stays.
    await clock.advance(POLL_MS);
    await clock.settle();
    expect(
      (await ui.find({ type: 'Text', text: /✓ Test e-7c41a2d9 zakończony/ }))?.text,
    ).toBeDefined();
    await clock.advance(10_000);
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /✓ Test e-7c41a2d9 zakończony/ })).toBeDefined();

    // And it goes after FLASH_MS (15 s).
    await clock.advance(6_000);
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Test e-7c41a2d9 zakończony/ })).toBeUndefined();
    await ui.unmount();
  },
);

// ---- The second row (BAND-DETAILS) ---------------------------------------------------------------

/** A project that is being set up: the steps are the second row. */
const SETTING_UP = {
  ...STATUS,
  counts: { flows: 0, scenarios: 0, compositions: 0 },
  operations: [],
  setup: { complete: true, missing: [] },
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
};
/** The same project once it is at work and nothing goes on, with nothing to look at: no second row. */
const READY = { ...STATUS, operations: [], next: { step: 'run_start', hint: 'no_runs' } };

function serving(on: Kit, current: () => unknown, failing: () => boolean = () => false) {
  const seen = { calls: [] as string[], opens: [] as string[] };
  const clock = mock.clock(on, { now: 1_000 });
  on('session.start', () => ({ cwd: '/work' }));
  on('tool.call', () => ({ ref: 1, result: 'done', text: 'done' }));
  on('ui.open', (_$, e) => {
    seen.opens.push(e.id);
    return { value: { isPlaced: false, reason: 'test' } };
  });
  on('mcp.call', (_$, e) => {
    if (e.tool === 'process_watch') return NO_WATCH;
    seen.calls.push(e.tool);
    if (failing()) {
      return {
        value: { content: [{ type: 'text', text: 'MCP error -32001: timeout' }], isError: true },
      };
    }
    return {
      value: { content: [{ type: 'text', text: JSON.stringify(current()) }], isError: false },
    };
  });
  return { seen, clock };
}

const mounted = ($: Parameters<Parameters<typeof test>[2]>[0], props = BAND_PROPS) =>
  $.ui.mount({ plugin: 'loadcraft', surface: 'terminal', component: 'AbovePrompt', props });

test(
  'ctrl+x tab reaches ▾ and Enter opens the second row: two rows, closed again by ▴',
  CONFIGURED,
  async ($, on) => {
    const { clock } = serving(on, () => SETTING_UP);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.settle();
    const ui = await mounted($);

    // One row, and the toggle at its end.
    expect(await ui.find({ type: 'Text', text: /● Flows/ })).toBeDefined();
    expect((await ui.find({ key: 'details' }))?.text).toContain('▾');
    expect(
      await ui.find({ type: 'Text', text: /^ {2}✓ API source {2}✓ Environment/ }),
    ).toBeUndefined();

    // Enter on the ring presses the Button: the second row is there.
    await ui.press({ key: 'details' });
    await clock.settle();
    expect(
      await ui.find({ type: 'Text', text: /^ {2}✓ API source {2}✓ Environment/ }),
    ).toBeDefined();
    expect((await ui.find({ key: 'details' }))?.text).toContain('▴');

    await ui.press({ key: 'details' });
    await clock.settle();
    expect(
      await ui.find({ type: 'Text', text: /^ {2}✓ API source {2}✓ Environment/ }),
    ).toBeUndefined();
    expect((await ui.find({ key: 'details' }))?.text).toContain('▾');
    await ui.unmount();
  },
);

test('the press sends no text, calls no tool and opens nothing', CONFIGURED, async ($, on) => {
  const { seen, clock } = serving(on, () => SETTING_UP);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  const ui = await mounted($);
  const before = [...seen.calls];

  await ui.press({ key: 'details' });
  await clock.settle();

  expect(seen.calls).toEqual(before);
  expect(seen.opens).toEqual([]);
  await ui.unmount();
});

test('with one row to draw in there is no toggle and no second row', CONFIGURED, async ($, on) => {
  const { clock } = serving(on, () => SETTING_UP);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  const ui = await mounted($, { ...BAND_PROPS, maxRows: 1 });

  expect(await ui.find({ type: 'Text', text: /● Flows/ })).toBeDefined();
  expect(await ui.find({ key: 'details' })).toBeUndefined();
  await ui.unmount();
});

test(
  'the band opens with the line of LoadCraft and has no empty row',
  CONFIGURED,
  async ($, on) => {
    const { clock } = serving(on, () => SETTING_UP);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.settle();
    const ui = await mounted($);

    const line = await ui.find({ type: 'Text', text: /^── LoadCraft ─+$/ });
    expect(line).toBeDefined();
    expect([...(line?.text ?? '')].length).toBe(BAND_PROPS.bodyColumns);
    expect(await ui.find({ type: 'Text', text: /^ $/ })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /^LoadCraft/ })).toBeUndefined();
    await ui.unmount();
  },
);

test('a band with no room for the line draws none', CONFIGURED, async ($, on) => {
  const { clock } = serving(on, () => SETTING_UP);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  // One row of ours and the line do not fit in one; in two they do.
  const ui = await mounted($, { ...BAND_PROPS, maxRows: 1 });
  expect(await ui.find({ type: 'Text', text: /● Flows/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /LoadCraft/ })).toBeUndefined();
  await ui.unmount();

  const roomy = await mounted($, { ...BAND_PROPS, maxRows: 2 });
  expect(await roomy.find({ type: 'Text', text: /^── LoadCraft ─+$/ })).toBeDefined();
  await roomy.unmount();
});

test('the second row closes when the mode changes and stays closed', CONFIGURED, async ($, on) => {
  let status: unknown = SETTING_UP;
  const { clock } = serving(on, () => status);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  const ui = await mounted($);
  await ui.press({ key: 'details' });
  await clock.settle();
  expect(await ui.find({ type: 'Text', text: /^ {2}✓ API source/ })).toBeDefined();

  // The project is at work: another mode, with nothing to say in a second row.
  status = READY;
  await $.tool.call({ tool: TOOL });
  await clock.settle();
  expect(await ui.find({ type: 'Text', text: /Ready for the first test|shop/ })).toBeDefined();
  expect(await ui.find({ key: 'details' })).toBeUndefined();

  // Back to setting up: the row is closed, not opened again by the press of before.
  status = SETTING_UP;
  await $.tool.call({ tool: TOOL });
  await clock.settle();
  expect(await ui.find({ type: 'Text', text: /● Flows/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /^ {2}✓ API source/ })).toBeUndefined();
  expect((await ui.find({ key: 'details' }))?.text).toContain('▾');
  await ui.unmount();
});

// ---- The links of the second row (BAND-PANEL-LINKS) ----------------------------------------------

/** The band's rows, opened: the second row and the links beneath it. */
async function opened(
  $: Parameters<Parameters<typeof test>[2]>[0],
  clock: ReturnType<typeof mock.clock>,
  props = BAND_PROPS,
) {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  const ui = await mounted($, props);
  await ui.press({ key: 'details' });
  await clock.settle();
  return ui;
}

test(
  'the open second row has the four groups and the link of the step',
  CONFIGURED,
  async ($, on) => {
    const { clock, seen } = serving(on, () => SETTING_UP);
    const ui = await opened($, clock);

    expect((await ui.find({ key: 'group-p' }))?.text).toContain('Project');
    expect((await ui.find({ key: 'group-b' }))?.text).toContain('Build');
    expect((await ui.find({ key: 'group-u' }))?.text).toContain('Run');
    expect((await ui.find({ key: 'group-w' }))?.text).toContain('Results');
    // The letters are the hotkeys of the panel's groups; the link of the mode has none.
    const hotkeys = await Promise.all(
      ['p', 'b', 'u', 'w'].map(
        async (letter) =>
          (await ui.find({ key: `group-${letter}` }))?.props as { hotkey?: string } | undefined,
      ),
    );
    expect(hotkeys.map((props) => props?.hotkey)).toEqual(['p', 'b', 'u', 'w']);
    expect(((await ui.find({ key: 'link' }))?.props as { hotkey?: string }).hotkey).toBeUndefined();
    // Setting up, the step the project is at is Flows.
    expect((await ui.find({ key: 'link' }))?.text).toContain('↗ Build › Flows');
    // Drawn, and nothing opened.
    expect(seen.opens).toEqual([]);
    await ui.unmount();
  },
);

test('a press of a group opens the panel and nothing else', CONFIGURED, async ($, on) => {
  const { clock, seen } = serving(on, () => SETTING_UP);
  const ui = await opened($, clock);
  const before = [...seen.calls];

  await ui.press({ key: 'group-w' });
  await clock.settle();

  expect(seen.opens).toEqual(['loadcraft-panel']);
  // The panel reads what it shows on entering; the press itself calls no tool that writes or runs.
  const added = seen.calls.slice(before.length);
  expect(added.length).toBeGreaterThan(0);
  for (const tool of added) expect(tool, tool).toMatch(/^[a-z]+_(list|get)(_[a-z_]+)?$/u);
  await ui.unmount();
});

test('a press of the link opens the panel too', CONFIGURED, async ($, on) => {
  const { clock, seen } = serving(on, () => SETTING_UP);
  const ui = await opened($, clock);

  await ui.press({ key: 'link' });
  await clock.settle();

  expect(seen.opens).toEqual(['loadcraft-panel']);
  await ui.unmount();
});

test('the links need a third row and an open second row', CONFIGURED, async ($, on) => {
  const { clock } = serving(on, () => SETTING_UP);
  const ui = await opened($, clock, { ...BAND_PROPS, maxRows: 2 });
  expect(await ui.find({ type: 'Text', text: /^ {2}✓ API source/ })).toBeDefined();
  expect(await ui.find({ key: 'group-p' })).toBeUndefined();

  await ui.press({ key: 'details' });
  await clock.settle();
  expect(await ui.find({ key: 'group-p' })).toBeUndefined();
  await ui.unmount();
});

test('in Polish the groups are named as the panel names them', POLISH, async ($, on) => {
  const { clock } = serving(on, () => SETTING_UP);
  const ui = await opened($, clock);
  expect((await ui.find({ key: 'group-u' }))?.text).toContain('Uruchamianie');
  expect((await ui.find({ key: 'link' }))?.text).toContain('↗ Budowa › Flowy');
  await ui.unmount();
});

test('a narrow band keeps the letters and shortens the words', CONFIGURED, async ($, on) => {
  const { clock } = serving(on, () => SETTING_UP);
  const ui = await opened($, clock, { ...BAND_PROPS, bodyColumns: 50 });
  expect((await ui.find({ key: 'group-w' }))?.text).toContain('Res');
  expect(await ui.find({ key: 'group-p' })).toBeDefined();
  await ui.unmount();
});

test(
  'the panel does not open by itself: a mode change, a poll tick, the end of a test and the alarm open nothing',
  CONFIGURED,
  async ($, on) => {
    let status: unknown = SETTING_UP;
    let failing = false;
    const { clock, seen } = serving(
      on,
      () => status,
      () => failing,
    );
    const ui = await opened($, clock);
    expect(await ui.find({ key: 'group-p' })).toBeDefined();

    // The project is at work and a test goes on, then the poll ticks.
    status = STATUS;
    await $.tool.call({ tool: TOOL });
    await clock.settle();
    await clock.advance(POLL_MS * 3);
    await clock.settle();

    // The server stops answering: the alarm.
    failing = true;
    await $.tool.call({ tool: TOOL });
    await clock.advance(POLL_MS * 6);
    await clock.settle();

    expect(seen.opens).toEqual([]);
    await ui.unmount();
  },
);

test('the alarm, opened, offers the groups and the environments', CONFIGURED, async ($, on) => {
  let failing = false;
  const { clock, seen } = serving(
    on,
    () => STATUS,
    () => failing,
  );
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: TOOL });
  await clock.settle();
  failing = true;
  await clock.advance(POLL_MS * 6);
  await clock.settle();
  const ui = await mounted($);
  expect((await ui.find({ key: 'details' }))?.text).toContain('▾');
  await ui.press({ key: 'details' });
  await clock.settle();
  expect((await ui.find({ key: 'link' }))?.text).toContain('↗ Project › Environments');
  expect(await ui.find({ key: 'group-w' })).toBeDefined();
  expect(seen.opens).toEqual([]);
  await ui.unmount();
});

test(
  'a wait that never comes back is let go after timeout_s + 10 s, and the poll follows the test from then on',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = { watches: 0, polls: 0 };
    // `mod/src/watch.ts`: DEAD_AFTER_MS = (WATCH_TIMEOUT_S + 10) * 1000, WATCH_TIMEOUT_S = 25
    const DEAD_AFTER_MS = 35_000;
    on('session.start', () => ({ cwd: '/work' }));
    on('ui.status', ($, e, next) => next(e));
    on('mcp.call', (_$, e) => {
      if (e.tool === 'process_watch') {
        seen.watches += 1;
        if (seen.watches === 1) {
          return reply({
            v: 1,
            cursor: 'e1.1.s0-0',
            changed: true,
            timedOut: false,
            full: true,
            reasons: ['state'],
            operation: { ...snapshotOf(1, 120), v: 1 },
            progress: { v: 1, progress: [], ended: [] },
          });
        }
        // the server never answers this wait, not even when its own timeout has passed
        return new Promise<never>(() => undefined);
      }
      if (e.args['progress'] === true) return reply({ progress: [] });
      if (e.args['operation'] === undefined) return reply(STATUS);
      seen.polls += 1;
      return reply(snapshotOf(seen.polls + 10, 120));
    });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.advance(1_500);
    expect(seen.watches).toBe(2);
    // the wait hangs, but the watch still counts: the poll does not read the test meanwhile
    await clock.advance(DEAD_AFTER_MS - 5_000);
    expect(seen.polls).toBe(0);
    // let go: the poll reads the test on its next ticks, and no new wait is started for a minute
    await clock.advance(5_000 + 10_000);
    await clock.settle();
    expect(seen.polls).toBeGreaterThanOrEqual(1);
    expect(seen.watches).toBe(2);
  },
);
