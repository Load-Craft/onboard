// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// K9 "Next step" as Claude Code runs it: the way to build the flows and the journeys to build are
// picked on the card above the prompt. A pick sends exactly one fixed message to the agent (never a
// consent) and closes the card; the panel does not open by itself; the marks live on the card and the
// names that go to the agent are the ones of the status.
import { expect, mock, test } from 'claude-code/testing';

const CANARY = 'CANARY-SECRET-7f3a';
const CONFIGURED = { options: { api_token: CANARY } };
const POLISH = { options: { api_token: CANARY, locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const START = 1_700_000_000_000;

const NAMES = [
  'Checkout as a guest',
  'Browse catalog',
  'Login and view orders',
  'Cart CRUD',
  'Login rejected',
  'Search',
  'Profile',
  'Orders',
  'Returns',
];
const JOURNEYS = NAMES.map((name) => ({ name, pattern: 'semantic', steps: ['Open', 'Do', 'Pay'] }));

const BASE = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: PROJECT, name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 0, scenarios: 0, compositions: 0 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
};
const NO_FLOWS = {
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
  path: { docs: true, recording: false, frontend: true, journeys: [] },
};
const PROPOSED = (journeys: readonly unknown[] = JOURNEYS) => ({
  next: { step: 'flows_generate_from_suggestions', hint: 'no_flows' },
  path: { docs: true, recording: false, frontend: true, journeys },
});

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
  readonly facts: () => Record<string, unknown>;
  /** What the server answers to a read of one operation (the poll), when the test follows one. */
  readonly operation?: () => Record<string, unknown>;
}

function world(on: Kit, options: WorldOptions) {
  const seen = {
    prompts: [] as string[],
    toasts: [] as string[],
    opens: [] as string[],
  };
  on('command.register', () => ({ value: undefined }));
  on('ui.open', ($, e) => {
    seen.opens.push(e.id);
    return { value: { isPlaced: true } };
  });
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('ui.status', () => ({ value: undefined }));
  on('store.get', () => ({ value: undefined }));
  on('store.set', () => ({ value: undefined }));
  on('session.start', () => ({ cwd: '/work' }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text);
    return { text: e.text };
  });
  on('tool.call', { tool: `${PREFIX}flows_suggest_journeys` }, () => ({
    ref: 1,
    result: 'Proposed journeys',
    text: 'Proposed journeys',
  }));
  on('tool.call', { tool: `${PREFIX}project_get` }, () => ({ ref: 1, result: 'ok', text: 'ok' }));
  on('mcp.call', ($, e) => {
    const body =
      e.args['operation'] !== undefined && options.operation !== undefined
        ? options.operation()
        : { ...BASE, ...options.facts() };
    return { value: { content: [{ type: 'text', text: JSON.stringify(body) }], isError: false } };
  });
  return seen;
}

async function ready($: Dollar, clock: ReturnType<typeof mock.clock>, surface = 'terminal') {
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

async function reread($: Dollar, clock: ReturnType<typeof mock.clock>) {
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

const band = ($: Dollar, columns = 120, surface = 'terminal') =>
  $.ui.mount({ ...bandProps(columns), surface });

test(
  'no flows yet: the four ways on a card, one press sends one fixed message and closes it',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => NO_FLOWS });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Next step: build the flows/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /How to build the flows\?/ })).toBeDefined();
    for (const way of ['docs', 'describe', 'har', 'manual']) {
      expect(await ui.find({ key: `component-m-${way}` }), way).toBeDefined();
    }
    expect(await ui.find({ type: 'Text', text: /you record a session/ })).toBeDefined();

    await ui.press({ key: 'component-m-har' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('chose the flow method "har"');
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.prompts[0]).not.toContain(CANARY);
    expect(seen.prompts[0]).not.toContain('qa');
    expect(await ui.find({ key: 'component-m-har' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /Next step/ })).toBeUndefined();
    expect(seen.opens).toEqual([]);

    // Read again, the same facts: the way was asked, so the card does not come back.
    await reread($, clock);
    expect(await ui.find({ key: 'component-m-har' })).toBeUndefined();
    expect(seen.prompts).toHaveLength(1);
    await ui.unmount();
  },
);

test(
  'a way the project cannot use yet: the press says why, sends nothing, the card stays',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({
        ...NO_FLOWS,
        path: { docs: false, recording: false, frontend: false, journeys: [] },
      }),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /no API documentation yet/ })).toBeDefined();

    await ui.press({ key: 'component-m-docs' });
    await ui.press({ key: 'component-m-describe' });
    await clock.settle();

    expect(seen.prompts).toEqual([]);
    expect(seen.toasts.some((text) => /no API documentation yet/.test(text))).toBe(true);
    expect(seen.toasts.some((text) => /no frontend address/.test(text))).toBe(true);
    expect(await ui.find({ key: 'component-m-docs' })).toBeDefined();

    // The way that needs nothing the project lacks goes through.
    await ui.press({ key: 'component-m-har' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    await ui.unmount();
  },
);

test('the way is not asked when it was picked in the Path tab', CONFIGURED, async ($, on) => {
  const seen = world(on, { facts: () => NO_FLOWS });
  const clock = mock.clock(on, { now: START });
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  const pane = await $.ui.mount({
    plugin: 'loadcraft',
    component: 'Pane',
    requestId: 'loadcraft',
    surface: 'vscode',
    props: {
      title: 'LoadCraft',
      isFocused: false,
      bodyColumns: 80,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
    },
  });
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
  await pane.press({ key: 'tab-path' });
  await pane.press({ key: 'method-docs' });
  await clock.settle();
  expect(seen.prompts).toHaveLength(1);
  await pane.unmount();

  await reread($, clock);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /Next step: build the flows/ })).toBeUndefined();
  await ui.unmount();
});

test(
  'proposed journeys: tick two, "Build 2" sends one message with their names, in the order of the project, and closes the card',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => PROPOSED() });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Next step: pick the journeys/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Marked 0 of 9 · at most 50/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /1–5 of 9/ })).toBeDefined();
    expect(await ui.find({ key: 'component-j-5' })).toBeDefined();
    expect(await ui.find({ key: 'component-j-6' })).toBeUndefined();

    // Nothing ticked: Build says so and sends nothing.
    await ui.press({ key: 'component-build' });
    await clock.settle();
    expect(seen.prompts).toEqual([]);
    expect(seen.toasts).toContain('Mark at least one.');

    await ui.press({ key: 'component-j-3' });
    await ui.press({ key: 'component-j-1' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Marked 2 of 9/ })).toBeDefined();
    expect(await ui.find({ type: 'Button', text: /☑ Login and view orders/ })).toBeDefined();
    expect(await ui.find({ type: 'Button', text: /☐ Browse catalog/ })).toBeDefined();
    expect(await ui.find({ type: 'Button', text: /Build 2/ })).toBeDefined();
    // Ticking sends nothing.
    expect(seen.prompts).toEqual([]);

    await ui.press({ key: 'component-build' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(
      `exactly as flows_suggest_journeys returned them: ${JSON.stringify([
        'Checkout as a guest',
        'Login and view orders',
      ])}`,
    );
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.opens).toEqual([]);
    expect(await ui.find({ type: 'Text', text: /Next step/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'pages and the limit: the page turns, "Mark shown" takes the page that is drawn',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => PROPOSED() });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    await ui.press({ key: 'component-@page:journeys:1' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /6–9 of 9/ })).toBeDefined();
    expect(await ui.find({ key: 'component-j-6' })).toBeDefined();
    expect(await ui.find({ key: 'component-j-1' })).toBeUndefined();

    await ui.press({ key: 'component-shown' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Marked 4 of 9/ })).toBeDefined();
    await ui.press({ key: 'component-build' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(JSON.stringify(['Search', 'Profile', 'Orders', 'Returns']));
    await ui.unmount();
  },
);

test(
  'a journey the status no longer lists is never sent, even if its mark is on the card',
  CONFIGURED,
  async ($, on) => {
    let journeys: readonly unknown[] = JOURNEYS;
    const seen = world(on, { facts: () => PROPOSED(journeys) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    await ui.press({ key: 'component-j-1' });
    await ui.press({ key: 'component-j-2' });
    await clock.settle();

    // The first journey got built meanwhile.
    journeys = JOURNEYS.map((item, at) => (at === 0 ? { ...item, built: true } : item));
    await reread($, clock);
    await ui.press({ key: 'component-build' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(JSON.stringify(['Browse catalog']));
    expect(seen.prompts[0]).not.toContain('Checkout as a guest');
    await ui.unmount();
  },
);

test(
  'new proposals come to the front once, over a card that waits, and the panel does not open',
  POLISH,
  async ($, on) => {
    let facts: Record<string, unknown> = {
      checks: {},
      next: { step: 'run_start', hint: 'no_runs' },
    };
    const seen = world(on, { facts: () => facts });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    expect(
      await ui.find({ type: 'Text', text: /Środowisko nie zostało sprawdzone/ }),
    ).toBeDefined();

    facts = { checks: {}, ...PROPOSED() };
    await $.tool.call({ tool: `${PREFIX}flows_suggest_journeys` });
    await clock.settle();

    expect(await ui.find({ type: 'Text', text: /Następny krok: wybierz podróże/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Zaznaczone 0 z 9 · najwyżej 50/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /1–5 z 9/ })).toBeDefined();
    // The card that waits is the other of two in the queue (the journeys stand second in its order).
    expect(await ui.find({ type: 'Text', text: /2\/2/ })).toBeDefined();
    expect(seen.opens).toEqual([]);
    expect(seen.toasts.some((text) => text.includes('/loadcraft-panel'))).toBe(false);

    // Read again with the same proposals: the card stays where the person put it.
    await ui.press({ key: 'component-@next' });
    await reread($, clock);
    expect(
      await ui.find({ type: 'Text', text: /Środowisko nie zostało sprawdzone/ }),
    ).toBeDefined();
    await ui.unmount();
  },
);

test(
  'a test that runs keeps the front: the card of the journeys waits behind it',
  CONFIGURED,
  async ($, on) => {
    const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
    let facts: Record<string, unknown> = NO_FLOWS;
    const seen = world(on, {
      facts: () => facts,
      operation: () => ({
        operation: HANDLE,
        kind: 'test_run',
        phase: 'running',
        elapsed_s: 100,
        planned_s: 600,
        load_elapsed_s: 90,
        live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
      }),
    });
    on('tool.call', { tool: `${PREFIX}run_start` }, () => ({
      ref: 1,
      result: `Test started: ${HANDLE}`,
      text: `Test started: ${HANDLE}`,
    }));
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    facts = {
      ...NO_FLOWS,
      operations: [{ handle: HANDLE, kind: 'test_run', startedAt: BASE.asOf }],
    };
    await $.tool.call({ tool: `${PREFIX}run_start` });
    await clock.settle();
    await clock.advance(5_000 * 3);
    await clock.settle();
    facts = {
      ...PROPOSED(),
      operations: [{ handle: HANDLE, kind: 'test_run', startedAt: BASE.asOf }],
    };
    await $.tool.call({ tool: `${PREFIX}flows_suggest_journeys` });
    await clock.settle();
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Next step: pick the journeys/ })).toBeUndefined();
    expect(seen.opens).toEqual([]);
    await ui.unmount();
  },
);

test('a narrow bar: one row, "more" opens it, three rows a page', CONFIGURED, async ($, on) => {
  const seen = world(on, { facts: () => PROPOSED() });
  const clock = mock.clock(on, { now: START });
  await ready($, clock);
  const ui = await band($, 40);

  expect(await ui.find({ type: 'Text', text: /Next step: pick the journeys/ })).toBeDefined();
  expect(await ui.find({ key: 'component-j-1' })).toBeUndefined();

  await ui.press({ key: 'component-@more' });
  await clock.settle();
  expect(await ui.find({ type: 'Text', text: /1–3 of 9/ })).toBeDefined();
  expect(await ui.find({ key: 'component-j-3' })).toBeDefined();
  expect(await ui.find({ key: 'component-j-4' })).toBeUndefined();
  await ui.press({ key: 'component-j-2' });
  await ui.press({ key: 'component-build' });
  await clock.settle();

  expect(seen.prompts).toHaveLength(1);
  expect(seen.prompts[0]).toContain(JSON.stringify(['Browse catalog']));
  await ui.unmount();
});

test(
  'VS Code has no bar: no toast, the panel is not opened, the list of the panel names the card',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => PROPOSED() });
    const clock = mock.clock(on, { now: START });
    await ready($, clock, 'vscode');
    expect(seen.opens).toEqual([]);
    expect(seen.toasts.some((text) => text.includes('Next step'))).toBe(false);
    const pane = await $.ui.mount({
      plugin: 'loadcraft',
      component: 'Pane',
      requestId: 'loadcraft',
      surface: 'vscode',
      props: {
        title: 'LoadCraft',
        isFocused: false,
        bodyColumns: 80,
        placement: 'dock',
        scroll: { offset: 0, bodyRows: 20 },
      },
    });
    expect(await pane.find({ type: 'Text', text: /Next step: pick the journeys/ })).toBeDefined();
    expect(await pane.find({ type: 'Text', text: /Marked 0 of 9/ })).toBeDefined();
    await pane.unmount();
  },
);

test(
  'a name that looks like a secret is never offered, and the canary is on no card and in no message',
  CONFIGURED,
  async ($, on) => {
    const secret =
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop';
    const seen = world(on, {
      facts: () =>
        PROPOSED([
          { name: secret, pattern: 'semantic', steps: [] },
          { name: `token=${CANARY}`, pattern: 'semantic', steps: [] },
          { name: 'Plain journey', pattern: 'semantic', steps: [] },
        ]),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Button', text: /Plain journey/ })).toBeDefined();
    expect(await ui.find({ type: 'Button', text: /eyJhbGci/ })).toBeUndefined();
    expect(await ui.find({ type: 'Button', text: new RegExp(CANARY) })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: new RegExp(CANARY) })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /Marked 0 of 1/ })).toBeDefined();
    await ui.press({ key: 'component-j-1' });
    await ui.press({ key: 'component-build' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(JSON.stringify(['Plain journey']));
    expect(seen.prompts[0]).not.toContain('eyJhbGci');
    expect(seen.prompts[0]).not.toContain(CANARY);
    await ui.unmount();
  },
);
