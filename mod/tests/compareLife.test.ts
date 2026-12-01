// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// K10 "the runs to compare" as Claude Code runs the mod: the card opens on `/loadcraft-compare` or from the
// card of a test, reads the list of the runs once, and a choice (two runs, or one against the baseline)
// sends exactly one fixed message to the agent (never a consent) and closes the card. The pure parts are in
// mod/test/compareCard.spec.ts.
import { expect, mock, test } from 'claude-code/testing';

const CANARY = 'CANARY-SECRET-7f3a';
const CONFIGURED = { options: { api_token: CANARY } };
const POLISH = { options: { api_token: CANARY, locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const START = 1_700_000_000_000;
const UUID = '3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const HANDLE = `test_run:${UUID}`;
const POLL_MS = 5_000;

const handle = (n: number): string => `e-${(0xa0000000 - n).toString(16)}`;
/** A run of the list: newest first, `n` counts from 0. */
const run = (n: number, over: Record<string, unknown> = {}) => ({
  handle: handle(n),
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  target: n % 2 === 0 ? 'Checkout as a guest' : 'Browse catalog',
  status: 'completed',
  verdict: n % 3 === 2 ? 'sla_failed' : 'sla_passed',
  when: new Date(START - (n + 1) * 600_000).toISOString(),
  ...over,
});
const RUNS = (count: number, over: (n: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: count }, (_, n) => run(n, over(n)));

const BASE = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: PROJECT, name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 2, scenarios: 1, compositions: 1 },
  operations: [],
  next: { step: 'run_start', hint: 'no_runs' },
};

const bandProps = (columns: number) =>
  ({
    plugin: 'loadcraft',
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      bodyColumns: columns,
      scroll: { offset: 0, bodyRows: 9 },
      view: {},
    },
  }) as const;

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

interface WorldOptions {
  /** The runs the server lists, newest first. */
  readonly runs: () => readonly Record<string, unknown>[];
  /** The read of the list of runs fails with this error (an `isError` answer), while it returns true. */
  readonly failing?: () => boolean;
  readonly placed?: boolean;
  /** The poll sees this test as it was at the number of the reading. */
  readonly snapshot?: (poll: number) => Record<string, unknown>;
}

const block = (data: unknown, isError = false) => ({
  value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError },
});

function world(on: Kit, options: WorldOptions) {
  const seen = {
    prompts: [] as string[],
    toasts: [] as string[],
    opens: [] as string[],
    registered: [] as string[],
    stored: [] as string[],
    /** The arguments of every read of the status. */
    reads: [] as Record<string, unknown>[],
    polls: 0,
    reports: 0,
  };
  on('command.register', ($, e) => {
    seen.registered.push(e.name);
    return { value: undefined };
  });
  on('ui.open', ($, e) => {
    seen.opens.push(e.id);
    return { value: { isPlaced: options.placed !== false } };
  });
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('ui.status', () => ({ value: undefined }));
  on('ui.notify', () => ({ value: { isSent: true, channel: 'kitty' } }));
  on('store.get', () => ({ value: undefined }));
  on('store.set', ($, e) => {
    seen.stored.push(JSON.stringify(e.value));
    return { value: undefined };
  });
  on('session.start', () => ({ cwd: '/work' }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text);
    return { text: e.text };
  });
  on('tool.call', { tool: `${PREFIX}project_get` }, () => ({ ref: 1, result: 'ok', text: 'ok' }));
  on('tool.call', { tool: `${PREFIX}run_start` }, () => ({
    ref: 1,
    result: `Test started: ${HANDLE}`,
    text: `Test started: ${HANDLE}`,
  }));
  on('mcp.call', ($, e) => {
    if (e.tool !== 'process_get_status') return block({});
    if (e.args['operation'] !== undefined) {
      seen.polls += 1;
      return block(options.snapshot?.(seen.polls) ?? {});
    }
    if (e.args['result'] !== undefined) {
      seen.reports += 1;
      return block({ verdict: { state: 'sla_passed', reasons: [] }, thresholds: [] });
    }
    seen.reads.push({ ...e.args });
    const all = options.runs();
    const following =
      options.snapshot === undefined
        ? []
        : [{ handle: HANDLE, kind: 'test_run', startedAt: '2026-11-22T10:55:00.000Z' }];
    if (e.args['detail'] === 'runs') {
      if (options.failing?.() === true) return block({ error: 'boom' }, true);
      return block({
        ...BASE,
        operations: following,
        recentRuns: all.slice(0, 20),
        moreRuns: Math.max(0, all.length - 20),
      });
    }
    // The summary of the project shows the last three only.
    return block({
      ...BASE,
      operations: following,
      recentRuns: all.slice(0, 3),
      moreRuns: Math.max(0, all.length - 3),
    });
  });
  return seen;
}

const detailReads = (seen: ReturnType<typeof world>) =>
  seen.reads.filter((read) => read['detail'] === 'runs');

async function ready($: Dollar, clock: ReturnType<typeof mock.clock>, surface = 'terminal') {
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

const band = ($: Dollar, columns = 120, surface = 'terminal') =>
  $.ui.mount({ ...bandProps(columns), surface });

const compare = async ($: Dollar, clock: ReturnType<typeof mock.clock>) => {
  await $.command.run({ command: 'loadcraft-compare' });
  await clock.settle();
};

test(
  'the command is registered with the panel one and opens the card, which reads the runs once and lists them all',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(7) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    expect(seen.registered).toEqual(['loadcraft-panel', 'loadcraft-compare']);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();

    await compare($, clock);

    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeDefined();
    // Seven runs: the summary shows three, the card shows every one of them, four rows a page.
    expect(await ui.find({ type: 'Text', text: /1–4 of 7/ })).toBeDefined();
    expect(await ui.find({ key: 'component-r-4' })).toBeDefined();
    expect(await ui.find({ key: 'component-r-5' })).toBeUndefined();
    expect(await ui.find({ type: 'Button', text: new RegExp(handle(0)) })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Marked 0 · two runs, or one/ })).toBeDefined();
    // ONE read of the list, and no panel.
    expect(detailReads(seen)).toEqual([{ format: 'data', from_panel: true, detail: 'runs' }]);
    expect(seen.opens).toEqual([]);
    expect(seen.prompts).toEqual([]);

    // Asked again with the list read for this state of the project: no second read.
    await compare($, clock);
    expect(detailReads(seen)).toHaveLength(1);
    await ui.unmount();
  },
);

test(
  'two runs marked, "Compare" sends one fixed message with both handles (older, newer) and closes the card',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(7) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    await compare($, clock);

    // Nothing marked: "Compare" says what is missing and sends nothing.
    await ui.press({ key: 'component-compare' });
    await clock.settle();
    expect(seen.prompts).toEqual([]);
    expect(seen.toasts).toContain('Mark two runs.');

    // Mark the third on the page, then the first: the newer is the first of the list whatever the order of the marks.
    await ui.press({ key: 'component-r-3' });
    await ui.press({ key: 'component-r-1' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Marked 2/ })).toBeDefined();
    // A third mark is refused.
    await ui.press({ key: 'component-r-2' });
    await clock.settle();
    expect(seen.toasts).toContain('Two runs at most.');
    expect(await ui.find({ type: 'Text', text: /Marked 2/ })).toBeDefined();
    // One run against the baseline is not what two marks make.
    await ui.press({ key: 'component-baseline' });
    await clock.settle();
    expect(seen.prompts).toEqual([]);

    await ui.press({ key: 'component-compare' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(`run_id "${handle(0)}"`);
    expect(seen.prompts[0]).toContain(`compare_to "${handle(2)}"`);
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.prompts[0]).not.toContain(CANARY);
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();
    expect(seen.opens).toEqual([]);
    // The card is no matter to keep closed for the next session.
    expect(seen.stored.some((value) => value.includes('compare:'))).toBe(false);
    await ui.unmount();
  },
);

test(
  'one run marked, "With baseline" sends the fixed question of the card of a test and closes the card',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(4) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    await compare($, clock);

    await ui.press({ key: 'component-r-2' });
    await clock.settle();
    await ui.press({ key: 'component-compare' });
    await clock.settle();
    expect(seen.prompts).toEqual([]);
    expect(seen.toasts).toContain('Mark one more run.');

    await ui.press({ key: 'component-baseline' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(`run_id "${handle(1)}"`);
    expect(seen.prompts[0]).toContain('compare_to "baseline"');
    expect(seen.prompts[0]).toContain('not consent');
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'the card of a finished test has "Compare with another run": the list opens in front with that run marked, the test card stays',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      runs: () => RUNS(5),
      snapshot: (poll) => ({
        operation: HANDLE,
        kind: 'test_run',
        phase: poll >= 2 ? 'completed' : 'running',
        elapsed_s: 5 + poll * 5,
        load_elapsed_s: poll * 5,
        planned_s: 600,
        target: { kind: 'scenario', name: 'Guest checkout' },
        environment: { name: 'qa', protected: false },
        run: 'e-3f9a12c4',
      }),
    });
    const clock = mock.clock(on, { now: START });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await $.tool.call({ tool: `${PREFIX}run_start` });
    await clock.settle();
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeDefined();
    expect(detailReads(seen)).toHaveLength(0);

    await ui.press({ key: 'component-other' });
    await clock.settle();

    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeDefined();
    expect(detailReads(seen)).toHaveLength(1);
    // The test card waits behind it (two cards in the queue).
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeDefined();
    expect(seen.opens).toEqual([]);
    expect(seen.prompts).toEqual([]);
    await ui.unmount();
  },
);

test(
  'the run the test card was opened for is marked once the list is read',
  CONFIGURED,
  async ($, on) => {
    // The test that ended is the run `e-3f9a12c4`, which the list also holds (in the second place).
    const seen = world(on, {
      runs: () => RUNS(5, (n) => (n === 1 ? { handle: 'e-3f9a12c4' } : {})),
      snapshot: (poll) => ({
        operation: HANDLE,
        kind: 'test_run',
        phase: poll >= 2 ? 'completed' : 'running',
        elapsed_s: 5 + poll * 5,
        load_elapsed_s: poll * 5,
        planned_s: 600,
        run: 'e-3f9a12c4',
      }),
    });
    const clock = mock.clock(on, { now: START });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await $.tool.call({ tool: `${PREFIX}run_start` });
    await clock.settle();
    await clock.advance(POLL_MS * 3);
    await clock.settle();
    const ui = await band($);

    await ui.press({ key: 'component-other' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Marked 1/ })).toBeDefined();
    expect(await ui.find({ type: 'Button', text: /☑ e-3f9a12c4/ })).toBeDefined();

    // Mark another run and compare: both handles, the newer first of the list.
    await ui.press({ key: 'component-r-4' });
    await clock.settle();
    await ui.press({ key: 'component-compare' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('run_id "e-3f9a12c4"');
    expect(seen.prompts[0]).toContain(`compare_to "${handle(3)}"`);
    await ui.unmount();
  },
);

test(
  'less than two runs says so; one run still goes against the baseline, none offers nothing',
  CONFIGURED,
  async ($, on) => {
    let count = 1;
    const seen = world(on, { runs: () => RUNS(count) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    await compare($, clock);
    expect(await ui.find({ type: 'Text', text: /Only one run so far/ })).toBeDefined();
    expect(await ui.find({ key: 'component-compare' })).toBeUndefined();
    expect(await ui.find({ key: 'component-baseline' })).toBeDefined();
    await ui.press({ key: 'component-close' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();

    // A project that has no run yet.
    count = 0;
    await $.tool.call({ tool: `${PREFIX}project_get` });
    await clock.settle();
    await compare($, clock);
    expect(
      await ui.find({ type: 'Text', text: /No test run yet: nothing to compare\./ }),
    ).toBeDefined();
    expect(await ui.find({ key: 'component-baseline' })).toBeUndefined();
    expect(seen.prompts).toEqual([]);
    await ui.unmount();
  },
);

test(
  'a list that cannot be read is told, with "Try again" that reads once more',
  CONFIGURED,
  async ($, on) => {
    let failing = true;
    const seen = world(on, { runs: () => RUNS(4), failing: () => failing });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    await compare($, clock);
    expect(
      await ui.find({ type: 'Text', text: /Could not read the list of runs\./ }),
    ).toBeDefined();
    expect(detailReads(seen)).toHaveLength(1);
    expect(await ui.find({ key: 'component-compare' })).toBeUndefined();

    failing = false;
    await ui.press({ key: 'component-retry' });
    await clock.settle();

    expect(detailReads(seen)).toHaveLength(2);
    expect(
      await ui.find({ type: 'Text', text: /Could not read the list of runs\./ }),
    ).toBeUndefined();
    expect(await ui.find({ key: 'component-r-1' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /two runs, or one/ })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'closed, the card opens again on the next ask (it is no matter that stays closed)',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(3) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    await compare($, clock);
    await ui.press({ key: 'component-r-1' });
    await ui.press({ key: 'component-close' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();

    await compare($, clock);

    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeDefined();
    // A new card: nothing is marked.
    expect(await ui.find({ type: 'Text', text: /Marked 0/ })).toBeDefined();
    expect(seen.stored.some((value) => value.includes('compare:'))).toBe(false);
    await ui.unmount();
  },
);

test(
  'a name that looks like a credential never reaches the card or the agent',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      runs: () => RUNS(3, (n) => (n === 0 ? { target: `Authorization: Bearer ${CANARY}` } : {})),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    await compare($, clock);

    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain(CANARY);
    await ui.press({ key: 'component-r-1' });
    await ui.press({ key: 'component-r-2' });
    await ui.press({ key: 'component-compare' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).not.toContain(CANARY);
    expect(seen.toasts.join(' ')).not.toContain(CANARY);
    await ui.unmount();
  },
);

test(
  'a narrow bar: one row, "more" opens it, three rows a page; Polish texts',
  POLISH,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(7) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($, 40);
    await compare($, clock);

    expect(await ui.find({ type: 'Text', text: /Wybierz runy do porównania/ })).toBeDefined();
    expect(await ui.find({ key: 'component-r-1' })).toBeUndefined();
    await ui.press({ key: 'component-@more' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /1–3 z 7/ })).toBeDefined();
    expect(await ui.find({ key: 'component-r-3' })).toBeDefined();
    expect(await ui.find({ key: 'component-r-4' })).toBeUndefined();
    expect(
      await ui.find({ type: 'Text', text: /Zaznaczone 0 · dwa runy lub jeden/ }),
    ).toBeDefined();
    expect(detailReads(seen)).toHaveLength(1);
    await ui.unmount();
  },
);

test(
  'VS Code has no bar: the command opens the Results tab of the panel, where the runs are compared there',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { runs: () => RUNS(4) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock, 'vscode');

    await compare($, clock);

    expect(seen.opens).toEqual(['loadcraft']);
    const ui = await band($, 120, 'vscode');
    expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();
    expect(seen.prompts).toEqual([]);
    await ui.unmount();
  },
);

test('a session that has read no project says so and makes no card', CONFIGURED, async ($, on) => {
  const seen = world(on, { runs: () => RUNS(4) });
  const clock = mock.clock(on, { now: START });
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });

  await compare($, clock);

  expect(seen.toasts.some((text) => /No project is read yet/.test(text))).toBe(true);
  expect(detailReads(seen)).toEqual([]);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /Pick the runs to compare/ })).toBeUndefined();
  await ui.unmount();
});
