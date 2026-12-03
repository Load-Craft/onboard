// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The shell as data is covered by mod/test/panel/*.spec.ts; here the module is checked as Claude Code
// runs it: the command that opens the pane (the only way in), the pane drawn on every surface, the
// groups and sections that move the place, the place kept in the store and read back, and the things
// the panel never does: open itself, read the server for a section that has no reader, write a name.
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
const CANARY = 'CANARY-SECRET-7f3a';

const STATUS = {
  asOf: '2026-12-02T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  environments: [{ name: 'perf', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 3, scenarios: 2, compositions: 1 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'run_start', hint: 'no_runs' },
};

const PANE = {
  plugin: 'loadcraft',
  component: 'Pane',
  requestId: 'loadcraft-panel',
  props: {
    title: 'LoadCraft',
    isFocused: true,
    bodyColumns: 116,
    placement: 'inline',
    scroll: { offset: 0, bodyRows: 22 },
  },
} as const;

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

/** The world beneath the mod: the store, the pane calls and the server. Everything the mod does is recorded. */
function world(
  on: Kit,
  options: {
    readonly stored?: unknown;
    /** The answer of the server to a call of `tool`; the status by default. */
    readonly answer?: (
      tool: string,
      args: Record<string, unknown>,
    ) => { text: string; isError: boolean };
    readonly draft?: string;
    readonly filled?: boolean;
    /** Answers `process_watch`: the answer of call number `n` (from 1), or `hang` (no answer comes). */
    readonly watch?: (n: number) => object | Promise<object> | 'hang';
  } = {},
) {
  const seen = {
    registered: [] as string[],
    opened: [] as Record<string, unknown>[],
    closed: [] as unknown[],
    stored: [] as unknown[],
    reads: 0,
    calls: [] as string[],
    args: [] as Record<string, unknown>[],
    filled: [] as string[],
    submitted: [] as unknown[],
    /** Every write of the session state (`$.state`): atoms the panel could keep something in. */
    states: [] as { key: string; value: unknown }[],
  };
  on('state.set', ($, e, next) => {
    seen.states.push({ key: String(e.key), value: e.value });
    return next(e);
  });
  on('command.register', ($, e) => {
    seen.registered.push(e.name);
    return { value: undefined };
  });
  on('ui.open', ($, e) => {
    seen.opened.push({ ...e });
    return { value: { isPlaced: true } };
  });
  on('ui.close', ($, e) => {
    seen.closed.push({ ...e });
    return { value: undefined };
  });
  on('store.get', () => ({ value: options.stored }));
  on('store.set', ($, e) => {
    seen.stored.push(e.value);
    return { value: undefined };
  });
  on('session.start', () => ({ cwd: '/work' }));
  let watches = 0;
  on('mcp.call', ($, e) => {
    if (e.tool === 'process_watch') {
      if (options.watch === undefined) return NO_WATCH;
      watches += 1;
      const answer = options.watch(watches);
      if (answer === 'hang') return new Promise<never>(() => undefined);
      if (answer instanceof Promise) {
        return answer.then((body) => ({
          value: {
            content: [{ type: 'text', text: JSON.stringify(body) }],
            isError: false,
          },
        }));
      }
      return {
        value: {
          content: [{ type: 'text', text: JSON.stringify(answer) }],
          isError: false,
        },
      };
    }
    seen.calls.push(e.tool);
    seen.args.push({ ...e.args });
    const answer = options.answer?.(e.tool, { ...e.args }) ?? {
      text: JSON.stringify(STATUS),
      isError: false,
    };
    return {
      value: {
        content: [{ type: 'text', text: answer.text }],
        isError: answer.isError,
      },
    };
  });
  on('prompt.read', () => ({ value: { text: options.draft ?? '' } }));
  on('prompt.fill', ($, e) => {
    seen.filled.push(String(e.text));
    return { isFilled: options.filled ?? true };
  });
  on('prompt.submit', ($, e, next) => {
    seen.submitted.push(e.text);
    return next(e);
  });
  return seen;
}

async function started($: Dollar, surface = 'terminal') {
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
}

test(
  'the command is registered at the start, beside the stop command',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on);
    mock.clock(on, { now: 1_000 });
    await started($);

    expect(seen.registered).toEqual(['loadcraft-stop', 'loadcraft-panel']);
  },
);

test(
  'the command opens the pane asking for the keys, Esc to close it and a size',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on);
    mock.clock(on, { now: 1_000 });
    await started($);

    await $.command.run({ command: 'loadcraft-panel' });

    expect(seen.opened).toEqual([
      {
        id: 'loadcraft-panel',
        title: 'LoadCraft',
        focus: true,
        closeOnEscape: true,
        rows: 22,
      },
    ]);
  },
);

test(
  'an argument names the group the panel opens in, and the place is kept',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on);
    mock.clock(on, { now: 1_000 });
    await started($);

    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });

    expect(seen.opened).toHaveLength(1);
    expect(seen.stored).toEqual([{ v: 2, group: 'b', section: 1 }]);
  },
);

test(
  'nothing opens the pane by itself: not the start, a tool call, the clock or a draw',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on);
    const clock = mock.clock(on, { now: 1_000 });
    on('tool.call', () => ({ ref: 1, result: 'done', text: 'done' }));
    await started($);
    await $.tool.call({ tool: 'mcp__plugin_loadcraft_lc__run_start' });
    await clock.advance(60_000);
    const band = await $.ui.mount({
      plugin: 'loadcraft',
      surface: 'terminal',
      component: 'AbovePrompt',
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 10,
        bodyColumns: 200,
        scroll: { offset: 0, bodyRows: 9 },
        view: {},
      },
    });
    await clock.advance(60_000);
    await band.unmount();
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
    await clock.advance(60_000);
    await pane.unmount();

    expect(seen.opened).toEqual([]);
  },
);

test('the pane starts at Project and says its sections are loading', POLISH, async ($, on) => {
  world(on);
  mock.clock(on, { now: 1_000 });
  await started($);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  // The four sections of Project are blocks of one page; the loading lines say so.
  for (const section of [
    'Ustawienia projektu',
    'Dokumentacja API',
    'Środowiska',
    'Ustawienia HTTP',
  ]) {
    expect(await ui.find({ type: 'Text', text: `Wczytuję: ${section}…` }), section).toBeDefined();
  }
  // One row of group tabs: the active one drawn as a button, the others plain; no tab for a section.
  for (const key of ['group:p', 'group:b', 'group:u', 'group:w']) {
    expect(await ui.find({ key }), key).toBeDefined();
  }
  expect(await ui.find({ key: 'section:1' })).toBeUndefined();
  expect(await ui.find({ key: 'act:refresh' })).toBeDefined();
  expect(await ui.find({ key: 'act:close' })).toBeDefined();
  await ui.unmount();
});

test('a group moves the place, and the place goes to the store', POLISH, async ($, on) => {
  const seen = world(on);
  mock.clock(on, { now: 1_000 });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  await ui.press({ key: 'group:b' });
  // Build has its three blocks: Flows, Scenarios and Test data.
  expect(await ui.find({ key: 'block:flows' })).toBeDefined();
  expect(await ui.find({ key: 'block:scenarios' })).toBeDefined();
  expect(await ui.find({ key: 'block:datasets' })).toBeDefined();
  // every block of Build has its reader: none is a promise any more
  expect(await ui.find({ type: 'Text', text: 'wkrótce' })).toBeUndefined();

  await ui.press({ key: 'group:w' });
  // Results has its block: the runs
  expect(await ui.find({ key: 'block:runs' })).toBeDefined();
  expect(seen.stored.at(-1)).toEqual({ v: 2, group: 'w', section: 1 });
  for (const value of seen.stored) {
    expect(
      Object.keys(value as object)
        .sort()
        .every((key) => ['v', 'group', 'section', 'items'].includes(key)),
    ).toBe(true);
  }
  await ui.unmount();
});

test('opening again returns to the place the store holds', POLISH, async ($, on) => {
  world(on, { stored: { v: 2, group: 'u', section: 1 } });
  mock.clock(on, { now: 1_000 });
  await started($);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  // Run has the traffic profiles and the saved tests: both have their reader, none is a promise
  expect(await ui.find({ key: 'block:profiles' })).toBeDefined();
  expect(await ui.find({ key: 'block:tests' })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: 'wkrótce' })).toBeUndefined();
  await ui.unmount();
});

test('a place of another version starts at Project', POLISH, async ($, on) => {
  world(on, { stored: { v: 1, group: 'u', section: 1 } });
  mock.clock(on, { now: 1_000 });
  await started($);

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  expect(await ui.find({ type: 'Text', text: 'Wczytuję: Dokumentacja API…' })).toBeDefined();
  await ui.unmount();
});

test(
  'the project and the environment of the session stand in the first row',
  CONFIGURED,
  async ($, on) => {
    world(on);
    const clock = mock.clock(on, { now: 1_000 });
    on('tool.call', () => ({ ref: 1, result: 'done', text: 'done' }));
    await started($);
    await $.tool.call({ tool: 'mcp__plugin_loadcraft_lc__flows_list' });
    await clock.settle();

    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    expect(await ui.find({ type: 'Text', text: /shop · perf/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: 'LoadCraft' })).toBeDefined();
    await ui.unmount();
  },
);

test('the close key closes the pane', CONFIGURED, async ($, on) => {
  const seen = world(on);
  mock.clock(on, { now: 1_000 });
  await started($);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await ui.press({ key: 'group:w' });
  // Every group has a reader now: Results can be refreshed.
  expect(await ui.find({ key: 'act:refresh' })).toBeDefined();

  await ui.press({ key: 'act:close' });
  expect(seen.closed).toHaveLength(1);
  expect(seen.closed[0]).toMatchObject({ id: 'loadcraft-panel' });
  await ui.unmount();
});

test(
  'every surface draws the pane, and another mod pane is left alone',
  CONFIGURED,
  async ($, on) => {
    world(on);
    mock.clock(on, { now: 1_000 });
    await started($);

    for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
      const ui = await $.ui.mount({ ...PANE, surface });
      expect(await ui.find({ key: 'group:p' }), surface).toBeDefined();
      await ui.unmount();
    }
    const other = await $.ui.mount({
      ...PANE,
      requestId: 'other',
      surface: 'terminal',
    });
    expect(await other.find({ key: 'group:p' })).toBeUndefined();
    await other.unmount();
  },
);

test(
  'the panel keeps no secret: not in the store and not in what it draws',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on);
    mock.clock(on, { now: 1_000 });
    await started($);
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    await ui.press({ key: 'group:u' });

    expect(JSON.stringify(seen.stored)).not.toContain(CANARY);
    expect(await ui.find({ type: 'Text', text: new RegExp(CANARY) })).toBeUndefined();
    await ui.unmount();
  },
);

// ---- Project: the versions of the docs and the environments -----------------------------------------

const DOCS_ANSWER = {
  kind: 'openapi',
  mode: 'versions',
  version: '2.4',
  count: 2,
  shown: 2,
  current_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  docs: null,
  versions: [
    {
      id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
      title: 'Shop API',
      version: '2.4',
      at: '2026-11-30T10:00:00Z',
      endpoints_count: 48,
      is_current: true,
      status: 'ready',
      reasons: [],
      pinned_flows: 10,
    },
    {
      id: '9a2e41c0-77d3-4a35-8f0b-13c6e5d7a842',
      title: 'Shop API',
      version: '2.3',
      at: '2026-11-18T10:00:00Z',
      endpoints_count: 45,
      is_current: false,
      status: 'stale',
      reasons: ['superseded'],
      pinned_flows: 2,
    },
  ],
};

const STATUS_WITH_CHECKS = {
  ...STATUS,
  environments: [
    {
      name: 'staging',
      isDefault: true,
      protected: false,
      active: true,
      caps: {},
      check: { state: 'ok', at: '2026-12-02T10:00:00Z' },
      // What the status never carries must never be drawn, even if a server sent it.
      url: `https://user:${CANARY}@staging.example`,
    },
    {
      name: 'prod-eu',
      isDefault: false,
      protected: true,
      active: false,
      caps: {},
      check: { state: 'failed', at: '2026-12-01T12:00:00Z', code: 'blocked' },
    },
  ],
};

const PROJECT_GET_ANSWER = {
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  profile: {
    app_architecture: 'spa',
    api_protocol: 'rest',
    auth_method: 'bearer_jwt',
    // What a profile must never show: an endpoint with a key in it.
    auth_token_endpoint: `https://auth.example.com/token?key=${CANARY}`,
    additional_notes: 'Checkout is the busiest flow.',
  },
  uncertain: [],
  provenance: [
    {
      field: 'auth_method',
      sources: ['openapi'],
      confidence: 0.95,
      status: 'accepted',
    },
  ],
};

const ME_ANSWER = {
  mode: 'me',
  project_id: 'p',
  count: 1,
  shown: 1,
  members: [],
  me: {
    user_id: 'u-1',
    role: 'editor',
    permissions: { admin: false, edit: true, execute: true },
  },
};

const TEAM_ANSWER = {
  mode: 'list',
  project_id: 'p',
  count: 2,
  shown: 2,
  me: null,
  members: [
    {
      id: 'm-1',
      user_id: '3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70',
      role: 'owner',
      added_by: null,
      joined_at: '2026-11-20T09:00:00Z',
    },
    {
      id: 'm-2',
      user_id: '8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18',
      role: 'editor',
      added_by: null,
      joined_at: '2026-11-21T09:00:00Z',
    },
  ],
};

const PROFILES_ANSWER = {
  project_id: 'p',
  count: 1,
  shown: 1,
  profile: null,
  items: [
    {
      id: 'c-1',
      name: 'smoke',
      type: 'smoke',
      users: 5,
      durationS: 90,
      rampS: null,
      isDefault: true,
    },
  ],
};

const HTTP_ANSWER = {
  project_id: 'p',
  base_url: 'https://***.example.com:8443',
  headers: ['x-api-key', 'x-tenant'],
  header_count: 2,
  // A server that put a value where only a name belongs: the panel must not draw it.
  default_headers: { 'x-api-key': CANARY },
  protocol: {
    connection_timeout_ms: 10000,
    request_timeout_ms: 60000,
    max_connections_per_host: 20,
    user_agent: `agent ${CANARY}`,
    warm_up_url: null,
    proxy: { type: 'http', port: 3128 },
    no_proxy_count: 0,
    silent_patterns_count: 0,
    options_on: ['share_connections'],
  },
  pause_distribution: 'uniform',
  pause_std_dev_percent: 20,
  think_time_ms: 500,
  poll_max_iterations: 30,
  probes_enabled: true,
  capture_request_bodies: false,
  capture_sample_percent: 100,
  throttle_steps: 0,
  global_assertions: 0,
  slo_tier: 'default',
  scenarios_count: 4,
  configurations_count: 2,
  feeders_count: 1,
  updated_at: '2026-11-29T10:00:00Z',
};

const ENVS_ANSWER = {
  mode: 'list',
  project_id: 'p',
  count: 2,
  shown: 2,
  environments: [
    {
      id: 'e-1',
      name: 'staging',
      base_url: 'https://***.example.com',
      frontend_url: null,
      proxy: false,
      is_default: true,
      is_active: true,
      protected: false,
      caps: { max_vu: 500, max_rps: 100 },
      current: true,
      parent_environment_id: null,
      auth: { type: 'bearer', keys: [], state: 'set', token: CANARY },
      headers: [{ name: 'x-api-key' }, { name: 'x-tenant', inherited: true }],
      header_count: 2,
      variables: [],
      variable_count: 0,
      default_headers: { 'x-api-key': CANARY },
    },
    {
      id: 'e-2',
      name: 'prod-eu',
      // Not masked: the panel hides an address like this whole.
      base_url: `https://admin:${CANARY}@api.shop.example.com/v1`,
      frontend_url: null,
      proxy: true,
      is_default: false,
      is_active: false,
      protected: true,
      caps: null,
      current: false,
      parent_environment_id: null,
      auth: { type: 'basic', keys: [], state: 'missing' },
      headers: [],
      header_count: 0,
      variables: [],
      variable_count: 0,
    },
  ],
};

const FLOW_ID = 'a7d2e914-3c5b-4e8f-b061-9f4c2d7e8a35';
const FLOW_ID_2 = 'd3a6f0b8-9e41-4725-8c1d-5b7e2a9f4c06';

const FLOWS_ANSWER = {
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  total: 2,
  fetched: 2,
  count: 2,
  shown: 2,
  query: null,
  flows: [
    {
      id: FLOW_ID,
      name: 'zakupy',
      flow_type: 'api',
      version: 1,
      steps: 7,
      needs_input: 0,
      needs_input_definite: 0,
      is_active: true,
      spec_status: 'outdated',
      updated_at: '2026-11-22T10:05:00Z',
      status: 'stale',
      reasons: ['old_docs'],
      docs_id: '9a2e41c0-77d3-4a35-8f0b-13c6e5d7a842',
      source: 'har',
    },
    {
      id: FLOW_ID_2,
      name: 'przeglądanie',
      flow_type: 'api',
      version: 1,
      steps: 3,
      needs_input: 0,
      needs_input_definite: 0,
      is_active: true,
      spec_status: 'current',
      updated_at: '2026-11-22T10:05:00Z',
      status: 'ready',
      reasons: [],
      docs_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
      source: 'endpoints',
    },
  ],
};

const outlineOf = (id: string, count: number) => ({
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61' },
  outline: {
    flowId: id,
    name: 'zakupy',
    version: 1,
    stepCount: count,
    steps: Array.from({ length: count }, (_, index) => ({
      num: String(index + 1),
      kind: 'request',
      blockType: 'request',
      name: `Step ${String(index + 1)}`,
      method: 'GET',
      path: `/orders/${String(index + 1)}`,
      uses: ['token'],
      feederVars: ['password'],
    })),
  },
  questions: [],
});

const SCENARIO_ID = '28a9c1f6-d4e7-4b05-83a2-7f6e0d1c9b38';
const SCENARIO_ID_2 = 'f4d0b73a-8c19-4e62-b1a5-2d9f6e7c3a84';
const COMPOSITION_ID = '73c1e5a9-4b28-4d0f-a6c3-1e8b9d2f7a05';
const DATASET_ID = '6c0e9b24-3f7a-4d81-a5c6-e2b8d4f01a97';

const scenarioRow = (over: Record<string, unknown>) => ({
  id: SCENARIO_ID,
  name: 'x',
  source_flow_id: FLOW_ID,
  source_flow_version: 1,
  version: 1,
  self_check: null,
  generator_state: null,
  slots: 0,
  updated_at: '2026-11-22T10:05:00Z',
  status: 'unchecked',
  reasons: ['self_check_none'],
  ...over,
});

const SCENARIOS_ANSWER = {
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  count: 2,
  shown: 2,
  scenarios: [
    scenarioRow({
      id: SCENARIO_ID,
      name: 'zakupy',
      slots: 2,
      self_check: { status: 'passed', version: 1 },
      status: 'ready',
      reasons: [],
    }),
    scenarioRow({
      id: SCENARIO_ID_2,
      name: 'konto',
      slots: 1,
      self_check: { status: 'passed', version: 1 },
      status: 'incomplete',
      reasons: ['slot_missing'],
    }),
  ],
};

const COMPOSITIONS_ANSWER = {
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  status: null,
  count: 1,
  shown: 1,
  compositions: [
    {
      id: COMPOSITION_ID,
      name: 'mieszany dzień',
      status: 'draft',
      members: 3,
      enabled_members: 3,
      has_drift: false,
      valid: true,
      updated_at: '2026-11-22T10:05:00Z',
      item_status: 'ready',
      reasons: [],
    },
  ],
};

/** `process_get_status` with `progress`: the state file's view, with the last self-check of the first scenario. */
const PROGRESS_ANSWER = {
  v: 1,
  revision: 3,
  progress: [],
  ended: [],
  asOf: '2026-12-02T11:59:00.000Z',
  selfCheck: {
    key: 'sc-0123456789ab',
    savedAt: '2026-12-02T11:55:00.000Z',
    environment: 'staging',
    scenarios: [
      {
        id: SCENARIO_ID,
        name: 'zakupy',
        status: 'passed',
        phase: 'finished',
        version: 1,
        run: 1,
        steps: [
          {
            name: 'login',
            method: 'POST',
            path: '/auth/login',
            result: 'ok',
            http: [200],
          },
          {
            name: 'cart',
            method: 'POST',
            path: '/cart/items',
            result: 'ok',
            http: [201],
          },
        ],
        moreSteps: 0,
        runs: [],
        repairs: [],
        repairLimit: 2,
      },
    ],
  },
};

/** The slots of a scenario: all bound for the first one, the second slot without data for the others. */
const slotsOf = (target: string) => ({
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  target: { kind: 'scenario', id: target },
  count: 2,
  bound: target === SCENARIO_ID ? 2 : 1,
  bindings: 'read',
  slots: [
    {
      slot: 'konta',
      label: null,
      role: 'identity',
      identity_kind: 'login',
      // the columns and the cells of a data set never reach the panel
      columns: ['login', 'haslo'],
      columns_total: 2,
      never_fabricated_columns: [],
      generated: false,
      generated_rows: null,
      binding: {
        state: 'bound',
        dataset_id: DATASET_ID,
        dataset_name: 'Konta testowe',
      },
      options: [{ id: DATASET_ID, name: 'Konta testowe', rows: 200 }],
      options_total: 1,
    },
    {
      slot: 'terminy',
      label: null,
      role: 'data',
      identity_kind: null,
      columns: ['doctorId'],
      columns_total: 1,
      never_fabricated_columns: [],
      generated: false,
      generated_rows: null,
      binding:
        target === SCENARIO_ID
          ? {
              state: 'bound',
              dataset_id: DATASET_ID,
              dataset_name: 'Konta testowe',
            }
          : { state: 'unbound', dataset_id: null, dataset_name: null },
      options: target === SCENARIO_ID ? [{ id: DATASET_ID, name: 'Konta testowe', rows: 200 }] : [],
      options_total: target === SCENARIO_ID ? 1 : 0,
    },
  ],
});

const DS_USERS = '9d1f7a30-5c42-4b86-a0e3-1f8c6b2d7e54';
const DS_PHRASES = '2e8b4c71-0a95-4d3f-b6c8-7f1a9e5d3c02';
const DS_ORDERS = 'b47a1d90-3e62-4c85-9f0b-2d6e8a5c1f73';
/** A value of a cell in a normal column, and one in a secret column: the first may be drawn, never kept; the second never shown. */
const CELL_CANARY = 'CELL-E2E-SENTINEL-4d2a';
const HIDDEN_CANARY = 'HIDDEN-E2E-SENTINEL-8b3f';

const datasetSummary = (over: Record<string, unknown>) => ({
  id: DS_USERS,
  name: 'x',
  file_name: 'x.csv',
  type: 'csv',
  strategy: 'circular',
  consumption: 'shared',
  rows: 200,
  columns: [{ name: 'email', semantics: 'identity' }],
  columns_total: 1,
  has_recipe: false,
  provenance: 'uploaded',
  scenario_id: null,
  manually_edited: false,
  updated_at: '2026-11-22T10:05:00Z',
  ...over,
});

const DATASETS_ANSWER = {
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  count: 3,
  shown: 3,
  datasets: [
    datasetSummary({
      id: DS_USERS,
      name: 'Użytkownicy aplikacji',
      columns: [
        { name: 'email', semantics: 'identity' },
        { name: 'pin', semantics: 'secret' },
        { name: 'miasto', semantics: null },
      ],
      columns_total: 3,
      consumption: 'exclusive',
    }),
    datasetSummary({
      id: DS_PHRASES,
      name: 'Frazy wyszukiwania',
      rows: 30,
      columns: [{ name: 'fraza', semantics: 'synthetic' }],
    }),
    datasetSummary({ id: DS_ORDERS, name: 'Zamówienia', rows: 0 }),
  ],
};

/** `data_get_dataset` for one of the data sets: the columns, who uses it and a page of rows, secret column hidden. */
function datasetAnswer(args: Record<string, unknown>) {
  const id = String(args['dataset_id']);
  const offset = Number(args['offset'] ?? 0);
  const size = Number(args['rows'] ?? 10);
  const users = id === DS_USERS;
  const total = users ? 200 : 30;
  const cells = Array.from(
    { length: Math.max(0, Math.min(total, offset + size) - offset) },
    (_, i) => {
      const n = offset + i + 1;
      return users
        ? [`user${String(n)}@example.test`, n === 1 ? `Łódź ${CELL_CANARY}` : `Miasto ${String(n)}`]
        : [`fraza ${String(n)}`];
    },
  );
  return {
    project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
    dataset: {
      id,
      name: users ? 'Użytkownicy aplikacji' : 'Frazy wyszukiwania',
      file_name: 'x.csv',
      type: 'csv',
      strategy: 'circular',
      consumption: 'shared',
      row_count: total,
      columns: users
        ? [
            { name: 'email', semantics: 'identity' },
            { name: 'pin', semantics: 'secret' },
            { name: 'miasto', semantics: null },
          ]
        : [{ name: 'fraza', semantics: 'synthetic' }],
      columns_total: users ? 3 : 1,
      recipe: [],
      has_recipe: false,
      provenance: 'uploaded',
      scenario_id: null,
      manually_edited: false,
      description: null,
      created_at: null,
      updated_at: null,
    },
    included: args['include'],
    preview: {
      offset,
      total_rows: total,
      has_more: offset + size < total,
      columns: users ? ['email', 'miasto'] : ['fraza'],
      hidden_columns: users ? ['pin'] : [],
      cells,
    },
    consumers:
      Array.isArray(args['include']) && args['include'].includes('consumers')
        ? [
            {
              kind: 'scenario',
              id: SCENARIO_ID,
              name: 'zakupy',
              usage: 'all',
              rows_note: '',
              slots: [],
            },
          ]
        : null,
    history: null,
    snippet: null,
    redis: null,
  };
}

/** The endpoints of the current docs version and the notes of the project, as the two tools answer the panel. */
const ENDPOINTS_ANSWER = {
  mode: 'list',
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  docs_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  count: 4,
  total: 4,
  shown: 4,
  by_method: { GET: 2, POST: 1, DELETE: 1 },
  endpoints: [
    { id: 'e1', method: 'GET', path: '/cart', tags: ['cart'] },
    { id: 'e2', method: 'POST', path: '/cart/items', tags: ['cart'] },
    { id: 'e3', method: 'GET', path: '/health', tags: [] },
    { id: 'e4', method: 'DELETE', path: '/auth/session', tags: ['auth'] },
  ],
  detail: null,
  bindings: null,
  bindings_state: 'none',
};

const NOTES_ANSWER = {
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  count: 2,
  shown: 2,
  notes: [
    {
      id: 'n1',
      text: 'Accept the cookie banner before the first form.',
      scope: 'url_path',
      at: '/checkout',
      learned_from_run: null,
      created_at: '2026-11-20T10:00:00Z',
    },
    {
      id: 'n2',
      text: 'The login asks for the e-mail first.',
      scope: 'plan_step',
      at: 'Log in',
      learned_from_run: null,
      created_at: null,
    },
  ],
};

const projectAnswers = (tool: string, args: Record<string, unknown> = {}) => {
  const body = (() => {
    switch (tool) {
      case 'project_get_docs':
        return DOCS_ANSWER;
      case 'project_get_endpoints':
        return ENDPOINTS_ANSWER;
      case 'project_list_notes':
        return NOTES_ANSWER;
      case 'project_get':
        return PROJECT_GET_ANSWER;
      case 'project_list_team':
        return args['me'] === true ? ME_ANSWER : TEAM_ANSWER;
      case 'run_get_profiles':
        return PROFILES_ANSWER;
      case 'project_get_http_settings':
        return HTTP_ANSWER;
      case 'project_get_envs':
        return ENVS_ANSWER;
      case 'flows_list':
        return FLOWS_ANSWER;
      case 'flows_get':
        return outlineOf(String(args['flow_id']), 9);
      case 'scenario_list':
        return SCENARIOS_ANSWER;
      case 'scenario_list_compositions':
        return COMPOSITIONS_ANSWER;
      case 'data_get_slots':
        return slotsOf(String(args['scenario_id'] ?? args['composition_id']));
      case 'data_list_datasets':
        return DATASETS_ANSWER;
      case 'data_get_dataset':
        return datasetAnswer(args);
      case 'process_get_status':
        return args['progress'] === true ? PROGRESS_ANSWER : STATUS_WITH_CHECKS;
      default:
        return STATUS_WITH_CHECKS;
    }
  })();
  return { text: JSON.stringify(body), isError: false };
};

// ---- Run: the traffic profiles ----------------------------------------------------------------------

const PROFILE_RAMP = '5a1b2c3d-0001-4a00-8000-000000000001';
const PROFILE_SMOKE = '5a1b2c3d-0002-4a00-8000-000000000002';
const PROFILE_OWN = '5a1b2c3d-0003-4a00-8000-000000000003';

const profileRow = (
  id: string,
  name: string,
  type: string,
  users: number,
  durationS: number,
  rampS: number | null,
  isDefault: boolean,
) => ({
  id,
  name,
  description: null,
  type,
  users,
  durationS,
  rampS,
  isDefault,
  createdAt: '2026-11-20T10:00:00Z',
});

const PROFILE_ROWS = [
  profileRow(PROFILE_RAMP, 'Dzienny ruch', 'ramp', 50, 720, 120, false),
  profileRow(PROFILE_SMOKE, 'Dym', 'at_once', 5, 60, null, true),
  profileRow(PROFILE_OWN, 'Własny kształt', 'custom', 100, 900, 120, false),
];

/** `run_get_profiles` for the Run group: the list, or the one profile asked for with its steps. */
function profilesAnswer(args: Record<string, unknown>) {
  const asked = args['profile'];
  if (typeof asked !== 'string') {
    return {
      project_id: 'p',
      count: PROFILE_ROWS.length,
      shown: PROFILE_ROWS.length,
      items: PROFILE_ROWS,
      profile: null,
    };
  }
  const row = PROFILE_ROWS.find((item) => item.id === asked);
  const steps = Array.from({ length: 12 }, (_, i) => ({
    type: 'constantUsersPerSec',
    users: 10 + i,
    duration: 60,
  }));
  return {
    project_id: 'p',
    count: 1,
    shown: 0,
    items: [],
    profile: { ...row, steps, stepCount: steps.length },
  };
}

// ---- Run: the saved tests ---------------------------------------------------------------------------

const SAVED_NIGHTLY = '7b1c2d3e-0001-4b00-8000-000000000001';
const SAVED_WEEKLY = '7b1c2d3e-0002-4b00-8000-000000000002';

const savedRow = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  targetKind: 'scenario',
  targetId: SCENARIO_ID,
  environmentId: null,
  workload: { type: 'ramp', vusers: 400, ramp: 60, hold: 300 },
  environment: { name: 'perf', protected: false, isDefault: true },
  schedule: {
    enabled: false,
    cron: null,
    paused: false,
    autoPaused: false,
    nextRunAt: null,
    lastRunAt: null,
    consecutiveFailures: 0,
    lastError: null,
  },
  ...over,
});

const SAVED_ROWS = [
  savedRow(SAVED_NIGHTLY, 'Nocny koszyk', {
    environment: { name: 'staging', protected: true, isDefault: false },
    schedule: {
      enabled: true,
      cron: '0 2 * * *',
      paused: false,
      autoPaused: false,
      nextRunAt: '2026-12-03T02:00:00Z',
      lastRunAt: '2026-12-02T02:00:00Z',
      consecutiveFailures: 0,
      lastError: null,
    },
  }),
  savedRow(SAVED_WEEKLY, 'Tygodniowy soak', {
    workload: { type: 'soak', vusers: 200, ramp: 120, hold: 3600 },
    schedule: {
      enabled: true,
      cron: '30 6 * * 1',
      paused: true,
      autoPaused: false,
      nextRunAt: null,
      lastRunAt: null,
      consecutiveFailures: 0,
      lastError: null,
    },
  }),
];

/** `run_get_saved` for the Run group: the list, or the one saved test asked for with its slots. */
function savedAnswer(args: Record<string, unknown>) {
  const asked = args['saved_run'];
  if (typeof asked !== 'string') {
    return {
      project_id: 'p',
      count: SAVED_ROWS.length,
      shown: SAVED_ROWS.length,
      items: SAVED_ROWS,
      saved: null,
    };
  }
  const row = SAVED_ROWS.find((item) => item.id === asked);
  return {
    project_id: 'p',
    count: 1,
    shown: 0,
    items: [],
    saved: {
      ...row,
      targetBaseUrl: null,
      sourceRun: null,
      slots: [
        { slot: 'uzytkownicy', state: 'pinned', datasetId: DS_USERS },
        { slot: 'koszyki', state: 'stale', datasetId: null },
      ],
      slotCount: 2,
      createdAt: '2026-11-20T10:00:00Z',
      updatedAt: '2026-11-26T02:05:00Z',
    },
  };
}

/** `run_list` for the Tests block: the newest run came from the nightly saved test. */
const savedRunList = () => {
  const list = runListAnswer(false);
  return {
    ...list,
    items: list.items.map((item, index) =>
      index === 0 ? { ...item, savedRun: 'Nocny koszyk', source: 'scheduled' } : item,
    ),
  };
};

const runAnswers = (tool: string, args: Record<string, unknown> = {}) => {
  if (tool === 'run_get_profiles') {
    return { text: JSON.stringify(profilesAnswer(args)), isError: false };
  }
  if (tool === 'run_get_saved') return { text: JSON.stringify(savedAnswer(args)), isError: false };
  if (tool === 'run_list') return { text: JSON.stringify(savedRunList()), isError: false };
  return projectAnswers(tool, args);
};

test(
  'Run shows the traffic profiles with the default marked, and the plan of the current one in words and as a shape',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // One read, as data and the panel's own: the list. The first profile is not a custom one: no second read.
    expect(seen.calls.filter((tool) => tool === 'run_get_profiles')).toHaveLength(1);
    expect(seen.args[seen.calls.indexOf('run_get_profiles')]).toMatchObject({
      format: 'data',
      from_panel: true,
    });

    expect(await ui.find({ key: 'block:profiles' })).toBeDefined();
    expect(await find('Profile ruchu')).toBeDefined();
    expect(await find('3 profile · domyślny: Dym'), 'the summary').toBeDefined();
    expect(await find(/Dym\s+smoke\s+5\s+—\s+—\s+✓/u), 'the default is marked').toBeDefined();
    expect(await find(/Dzienny ruch\s+ramp\s+50\s+2 min\s+2 min/u)).toBeDefined();
    // the current profile is expanded: the shape, and its plan in words
    expect(await find(/^[▁▂▃▄▅▆▇█]+ szczyt 50$/u), 'the shape').toBeDefined();
    expect(await find('0→50 użytk. w 2 min')).toBeDefined();
    // Testy has its reader too: nothing is a promise
    expect(await find('wkrótce')).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'a custom profile reads its steps when it becomes the current one, shows them in words, and Enter shows all of them',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });
    const before = seen.calls.length;

    await ui.press({ key: `row:profiles:${PROFILE_OWN}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['run_get_profiles']);
    expect(seen.args.at(-1)).toMatchObject({
      profile: PROFILE_OWN,
      format: 'data',
      from_panel: true,
    });
    expect(await find('10 użytk./s przez 1 min')).toBeDefined();
    expect(await find('14 użytk./s przez 1 min')).toBeDefined();
    expect(await find('15 użytk./s przez 1 min')).toBeUndefined();
    expect(await find(/… jeszcze 7 kroków · Enter pokaż wszystkie/u)).toBeDefined();

    await ui.press({ key: `row:profiles:${PROFILE_OWN}` });
    expect(await find('21 użytk./s przez 1 min')).toBeDefined();
    expect(await find(/kroków · Enter pokaż wszystkie/u)).toBeUndefined();
    await ui.press({ key: `row:profiles:${PROFILE_OWN}` });
    expect(await find('21 użytk./s przez 1 min')).toBeUndefined();

    // Back to a profile that has no steps to read: nothing is read.
    const read = seen.calls.length;
    await ui.press({ key: `row:profiles:${PROFILE_RAMP}` });
    await clock.settle();
    expect(seen.calls.length).toBe(read);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'the actions of a traffic profile put fixed phrases in the prompt and send nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    await ui.press({ key: 'act:profileRun' });
    await ui.press({ key: 'act:profileDefault' });
    // the editor keys put no phrase: they open the editor, which fills one only on its Save
    await ui.press({ key: 'act:profileNew' });
    expect(await ui.find({ key: 'editor:save' })).toBeDefined();
    await ui.press({ key: 'editor:cancel' });
    // the default profile has nothing to be made
    await ui.press({ key: `row:profiles:${PROFILE_SMOKE}` });
    await clock.settle();
    expect(await ui.find({ key: 'act:profileDefault' })).toBeUndefined();
    await ui.press({ key: 'act:profileRun' });
    expect(seen.filled).toEqual([
      'uruchom test z profilem „Dzienny ruch”',
      'ustaw profil „Dzienny ruch” jako domyślny',
      'uruchom test z profilem „Dym”',
    ]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'the profile editor opens inside the block, checks what is typed, previews it, and its Save puts one phrase in the prompt and sends nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });
    const type = async (key: string, text: string) => {
      await $.ui.input({ plugin: 'loadcraft', key, text, kind: 'change' });
      await clock.settle();
    };
    const before = seen.calls.length;

    expect(await ui.find({ key: 'editor:save' })).toBeUndefined();
    await ui.press({ key: 'act:profileEdit' });
    expect(await ui.find({ key: 'editor:save' })).toBeDefined();
    expect(await ui.find({ key: 'editor:cancel' })).toBeDefined();
    expect(await ui.find({ key: 'editor:type' })).toBeDefined();
    // the row actions give way while the editor is open
    expect(await ui.find({ key: 'act:profileRun' })).toBeUndefined();

    // nothing changed: Save says so and fills nothing
    await ui.press({ key: 'editor:save' });
    expect(await find('Nic się nie zmieniło, więc nie ma czego zapisać.')).toBeDefined();
    expect(seen.filled).toEqual([]);

    // a wrong number: the error in words next to the field, and no phrase
    await type('editor:users', '0');
    expect(await find(/co najmniej 1/u)).toBeDefined();
    await ui.press({ key: 'editor:save' });
    expect(seen.filled).toEqual([]);

    // a good one: the preview follows it, and Save fills the one fixed sentence
    await type('editor:users', '100');
    expect(await find('0→100 użytk. w 2 min')).toBeDefined();
    await ui.press({ key: 'editor:save' });
    expect(seen.filled).toEqual([
      'zapisz profil ruchu „Dzienny ruch”: typ ramp, 100 użytkowników, narastanie 2 min, czas 12 min',
    ]);
    expect(await ui.find({ key: 'editor:save' })).toBeUndefined();

    // nothing was called, saved or sent
    expect(seen.calls.slice(before)).toEqual([]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'a new profile starts from the template of a type, Cancel drops it, a profile of steps is not opened',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    await ui.press({ key: 'act:profileNew' });
    await $.ui.select({
      plugin: 'loadcraft',
      key: 'editor:type',
      value: 'constant',
    });
    await clock.settle();
    await $.ui.input({
      plugin: 'loadcraft',
      key: 'editor:name',
      text: 'Wieczór',
      kind: 'change',
    });
    await clock.settle();
    expect(await ui.find({ key: 'editor:ramp' })).toBeUndefined();
    await ui.press({ key: 'editor:save' });
    expect(seen.filled).toEqual([
      'utwórz profil ruchu „Wieczór”: typ constant, 10 użytkowników, czas 10 min',
    ]);

    // Cancel drops what was typed
    await ui.press({ key: 'act:profileNew' });
    await $.ui.input({
      plugin: 'loadcraft',
      key: 'editor:name',
      text: 'Porzucony',
      kind: 'change',
    });
    await clock.settle();
    await ui.press({ key: 'editor:cancel' });
    expect(await ui.find({ key: 'editor:save' })).toBeUndefined();
    await ui.press({ key: 'act:profileNew' });
    expect(await ui.find({ key: 'editor:name' })).toMatchObject({
      props: { value: '' },
    });
    await ui.press({ key: 'editor:cancel' });

    // a profile of steps: shown only
    await ui.press({ key: `row:profiles:${PROFILE_OWN}` });
    await clock.settle();
    await ui.press({ key: 'act:profileEdit' });
    expect(await ui.find({ key: 'editor:save' })).toBeUndefined();
    expect(await find(/Profil z krokami jest tylko do podglądu/u)).toBeDefined();
    expect(seen.filled).toHaveLength(1);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'Run shows the saved tests with the schedule in words, the protected environment marked, the last run and the slots of the current one',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // Two reads, as data and the panel's own: the list, and the slots of the first saved test.
    const saved = seen.calls.flatMap((tool, at) =>
      tool === 'run_get_saved' ? [seen.args[at]] : [],
    );
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({ format: 'data', from_panel: true });
    expect(saved[0]).not.toHaveProperty('saved_run');
    expect(saved[1]).toMatchObject({
      saved_run: SAVED_NIGHTLY,
      format: 'data',
      from_panel: true,
    });

    expect(await ui.find({ key: 'block:tests' })).toBeDefined();
    // every line the person is to see, by what it says; the ones that are not drawn are named in the failure
    const lines: [string, RegExp | string][] = [
      ['title', 'Testy'],
      ['summary', '2 testy · 2 z harmonogramem'],
      ['paused', '⏸ 1 wstrzymany'],
      [
        'nightly row',
        /Nocny koszyk\s+zakupy\s+400 użytk\. \/ 1 min\s+⚠ staging\s+codziennie 02:00/u,
      ],
      [
        'weekly row',
        /Tygodniowy soak\s+zakupy\s+200 użytk\. \/ 1 h 2 min\s+perf\s+⏸ w poniedziałki 06:30/u,
      ],
      ['schedule', /^codziennie 02:00 \(cron 0 2 \* \* \*\)$/u],
      ['next start', /^2026-12-03 02:00 UTC \(za 14 godz\.\)$/u],
      ['slot with data set', /^uzytkownicy → Użytkownicy aplikacji$/u],
      ['stale slot', /koszyki → brak dopasowania/u],
      ['last run', new RegExp(RUN_NEWEST, 'u')],
    ];
    const missing: string[] = [];
    for (const [label, pattern] of lines) {
      if ((await find(pattern)) === undefined) missing.push(label);
    }
    expect(missing).toEqual([]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'another saved test reads its slots when it becomes the current one, and nothing else is read for it',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const before = seen.calls.length;

    await ui.press({ key: `row:tests:${SAVED_WEEKLY}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['run_get_saved']);
    expect(seen.args.at(-1)).toMatchObject({
      saved_run: SAVED_WEEKLY,
      format: 'data',
      from_panel: true,
    });
    // a paused schedule has no next start
    expect(
      await ui.find({
        type: 'Text',
        text: /^⏸ w poniedziałki 06:30 \(cron 30 6 \* \* 1\)$/u,
      }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Następny start/u })).toBeUndefined();
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'the actions of a saved test put fixed phrases in the prompt, pause or resume by its state, and send nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: runAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'uruchamianie' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    // the actions belong to the section the person is in: a press on a saved test goes there
    await ui.press({ key: `row:tests:${SAVED_NIGHTLY}` });
    await clock.settle();
    await ui.press({ key: 'act:savedRun' });
    await ui.press({ key: 'act:savedSchedule' });
    await ui.press({ key: `row:tests:${SAVED_WEEKLY}` });
    await clock.settle();
    await ui.press({ key: 'act:savedSchedule' });
    expect(seen.filled).toEqual([
      'uruchom zapisany test „Nocny koszyk”',
      'wstrzymaj harmonogram testu „Nocny koszyk”',
      'wznów harmonogram testu „Tygodniowy soak”',
    ]);
    expect(seen.submitted).toEqual([]);
    // nothing but reads was called: no write, no run, no cancel
    for (const tool of seen.calls)
      expect(tool).not.toMatch(/^(run_start|run_save|run_schedule|run_pause|process_cancel)/u);
    await ui.unmount();
  },
);

/** The reads of the Project group in the order they are made: the settings, the docs, the environments, HTTP. */
const PROJECT_READS = [
  'project_get',
  'project_list_team',
  'project_list_team',
  'run_get_profiles',
  'project_list_notes',
  'project_get_docs',
  'project_get_endpoints',
  'process_get_status',
  'project_get_envs',
  'project_get_http_settings',
];

/**
 * The reads of the Build group when it is entered for the first time: the flows and the steps of the current one,
 * the scenarios, the compositions, the self-check view and the data slots of the current scenario.
 */
const BUILD_READS = [
  'flows_list',
  'flows_get',
  'scenario_list',
  'scenario_list_compositions',
  'process_get_status',
  'data_get_slots',
  'data_list_datasets',
  'data_get_dataset',
];

test(
  'opening the panel reads the docs and the environments, as data and marked as the panel own, and shows them',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    const before = seen.calls.length;

    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();

    const reads = seen.calls.slice(before);
    expect(reads).toEqual(PROJECT_READS);
    for (const args of seen.args.slice(before)) {
      expect(args).toMatchObject({ format: 'data', from_panel: true });
    }
    const argsOf = (tool: string) => seen.args.slice(before)[PROJECT_READS.indexOf(tool)];
    expect(argsOf('project_get_docs')).toMatchObject({ versions: true });
    // The endpoints of the current version, by its id, all of them (the most one read gives).
    expect(argsOf('project_get_endpoints')).toMatchObject({
      docs_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
      limit: 200,
    });
    // Your role, then the whole team: the two reads of project_list_team.
    expect(seen.args.slice(before)[1]).toMatchObject({ me: true });
    expect(seen.args.slice(before)[2]).not.toHaveProperty('me');
    // Nothing but reads: no write, no run, no cancel, nothing sent.
    expect(seen.submitted).toEqual([]);

    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(await ui.find({ type: 'Text', text: /2\.4/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /⚠ zastąpiona/ })).toBeDefined();
    // The counts by method of the current version show; the endpoints themselves wait for Enter.
    expect(await ui.find({ type: 'Text', text: /GET 2 · POST 1 · DELETE 1/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /\/auth\/session/ })).toBeUndefined();
    // The header counts what needs attention: a version with flows still on it and a failed environment.
    expect(await ui.find({ type: 'Text', text: '⚠ 2' })).toBeDefined();
    // Both sections are on the page: no press is needed to see the environments.
    expect(await ui.find({ type: 'Text', text: 'Środowiska' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /staging/ })).toBeDefined();
    const red = await ui.find({ type: 'Text', text: /⚠ chronione/ });
    expect(red).toBeDefined();
    expect(await ui.find({ type: 'Text', text: new RegExp(CANARY) })).toBeUndefined();
    expect(JSON.stringify(seen.stored)).not.toContain(CANARY);
    await ui.unmount();
  },
);

test(
  'the settings, the HTTP settings and the details of the environments are shown: masked address, authentication state, header names, your role',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // Ustawienia projektu: key to value, the role with ⚠ (an editor cannot administer), no list.
    expect(await find('Ustawienia projektu')).toBeDefined();
    expect(await find('spa · rest')).toBeDefined();
    expect(await find('bearer_jwt · pewność 95%')).toBeDefined();
    expect(await find('Checkout is the busiest flow.')).toBeDefined();
    expect(await find(/smoke · smoke · 5 VU · 1 min 30 s/)).toBeDefined();
    expect(await find('⚠ editor · edycja, uruchamianie')).toBeDefined();
    expect(await find('⚠ ograniczone uprawnienia')).toBeDefined();
    // The team is under Enter: the row says how many, the members are not drawn yet.
    expect(await find('Zespół: 2 · Notatki: 2 · Enter pokaż')).toBeDefined();
    expect(await find('Notatki')).toBeDefined();
    expect(await find(/3f2a9c1e-7b45/)).toBeUndefined();

    // Ustawienia HTTP.
    expect(await find('https://***.example.com:8443')).toBeDefined();
    expect(await find('połączenie 10000 ms · żądanie 60000 ms')).toBeDefined();
    expect(await find('http · port 3128')).toBeDefined();
    expect(await find('x-api-key, x-tenant')).toBeDefined();

    // Środowiska: the default one marked, the masked address and the state of the authentication.
    // (half of a wide panel has no column for it: the details of the default environment say so)
    expect(await find(/Domyślne/)).toBeDefined();
    expect(await find('https://***.example.com')).toBeDefined();
    expect(await find('bearer · ustawione')).toBeDefined();

    // Nothing of the values: not in what is drawn, not in an atom, not in the store.
    expect(await find(new RegExp(CANARY))).toBeUndefined();
    expect(await find(/api\.shop|admin:/)).toBeUndefined();
    expect(JSON.stringify(seen.stored)).not.toContain(CANARY);
    const kept = JSON.stringify(seen.states);
    for (const word of [CANARY, '***', 'x-api-key', 'bearer_jwt', 'editor', 'smoke', 'Checkout']) {
      expect(kept, word).not.toContain(word);
    }
    await ui.unmount();
  },
);

test(
  'Enter on the row of the settings shows the team and the notes: id, role and date of each member, day and first line of each note; Enter again folds it',
  POLISH,
  async ($, on) => {
    world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    await ui.press({ key: 'row:settings:all' });
    expect(
      await ui.find({
        type: 'Text',
        text: /3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70 · 2026-11-20/,
      }),
    ).toBeDefined();
    expect(
      await ui.find({
        type: 'Text',
        text: /8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18 · 2026-11-21/,
      }),
    ).toBeDefined();
    expect(
      await ui.find({
        type: 'Text',
        text: /Accept the cookie banner before the first form\./,
      }),
    ).toBeDefined();

    await ui.press({ key: 'row:settings:all' });
    expect(await ui.find({ type: 'Text', text: /3f2a9c1e-7b45/ })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /Accept the cookie banner/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'a wide panel lays the group out in two columns, a narrow one in one',
  POLISH,
  async ($, on) => {
    world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();

    const wide = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(await wide.find({ key: 'columns' })).toBeDefined();
    expect(await wide.find({ key: 'column:0' })).toBeDefined();
    expect(await wide.find({ key: 'column:1' })).toBeDefined();
    await wide.unmount();

    const props = { ...PANE.props, bodyColumns: 65 };
    const narrow = await $.ui.mount({ ...PANE, props, surface: 'terminal' });
    expect(await narrow.find({ key: 'columns' })).toBeUndefined();
    expect(await narrow.find({ key: 'block:settings' })).toBeDefined();
    expect(await narrow.find({ key: 'block:envs' })).toBeDefined();
    await narrow.unmount();
  },
);

test(
  'entering a section reads only what is old: not within a minute, again after it; o reads always',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const opened = seen.calls.length;

    // Build was never read: the flows and the steps of the current one (the docs it needs are fresh).
    await ui.press({ key: 'group:b' });
    await clock.settle();
    expect(seen.calls.slice(opened)).toEqual(BUILD_READS);
    await ui.press({ key: 'group:p' });
    await ui.press({ key: 'group:b' });
    await clock.settle();
    // Nothing is old, but the cells of the data set were dropped when the group changed: its first page is read again.
    expect(seen.calls.slice(opened)).toEqual([...BUILD_READS, 'data_get_dataset']);

    // A minute later everything is old: Project reads all of its sections (the docs among them), and Build,
    // entered after it, reads the flows, the scenarios and what they show; the docs it needs are fresh by then.
    await clock.advance(61_000);
    const later = seen.calls.length;
    await ui.press({ key: 'group:p' });
    await clock.settle();
    expect(seen.calls.slice(later)).toEqual(PROJECT_READS);
    const built = seen.calls.length;
    await ui.press({ key: 'group:b' });
    await ui.press({ key: 'group:p' });
    await clock.settle();
    expect(seen.calls.slice(built)).toEqual(BUILD_READS);

    // o reads the section the focus is in, all of its reads: the settings are five (the notes among them).
    const read = seen.calls.length;
    await ui.press({ key: 'act:refresh' });
    await clock.settle();
    expect(seen.calls.slice(read)).toEqual([
      'project_get',
      'project_list_team',
      'project_list_team',
      'run_get_profiles',
      'project_list_notes',
    ]);
    await ui.unmount();
  },
);

test('a read that fails says why and keeps the rows read before', POLISH, async ($, on) => {
  let failing = false;
  const seen = world(on, {
    answer: (tool) =>
      failing ? { text: '[unreachable] no', isError: true } : projectAnswers(tool),
  });
  const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
  await started($);
  await $.command.run({ command: 'loadcraft-panel' });
  await clock.settle();
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await ui.find({ type: 'Text', text: /2\.3/ })).toBeDefined();

  failing = true;
  // The focus is in the first block (the settings); the docs are read again from their own block.
  await ui.press({ key: 'row:docs:9a2e41c0-77d3-4a35-8f0b-13c6e5d7a842' });
  await ui.press({ key: 'act:refresh' });
  await clock.settle();

  expect(await ui.find({ type: 'Text', text: /Nie udało się odświeżyć/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /2\.3/ })).toBeDefined();
  expect(seen.submitted).toEqual([]);
  await ui.unmount();
});

test(
  's puts the fixed phrase to check the environment in the prompt, i the one to import docs; nothing is sent',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const reads = seen.calls.length;

    // The actions are those of the focused section: a press on a row of the docs moves the focus there.
    await ui.press({ key: 'row:docs:5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61' });
    await ui.press({ key: 'act:importDocs' });
    // A press on a row of the environments makes it that section's current item and moves the focus there.
    await ui.press({ key: 'row:envs:staging' });
    await ui.press({ key: 'act:checkEnv' });

    expect(seen.filled).toEqual([
      'zaimportuj nową wersję dokumentacji',
      'sprawdź środowisko „staging”',
    ]);
    expect(seen.submitted).toEqual([]);
    // The phrase is the person's to send: no call came of the press.
    expect(seen.calls.length).toBe(reads);
    await ui.unmount();
  },
);

test('a prompt that holds a draft is left alone, and the footer says so', POLISH, async ($, on) => {
  const seen = world(on, { answer: projectAnswers, draft: 'my own text' });
  const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
  await started($);
  await $.command.run({ command: 'loadcraft-panel' });
  await clock.settle();
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  await ui.press({ key: 'row:docs:5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61' });
  await ui.press({ key: 'act:importDocs' });

  expect(seen.filled).toEqual([]);
  expect(await ui.find({ type: 'Text', text: /Prompt ma szkic/ })).toBeDefined();
  await ui.unmount();
});

test(
  'a press on a row makes it the current item of its section, a press on the current one opens and folds its details; each section keeps its own',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const older = '9a2e41c0-77d3-4a35-8f0b-13c6e5d7a842';

    // The panel opens with the focus in the first block: its row is marked ▸. The other sections' current
    // rows are marked ›, and their details are always shown.
    const seen_ = {
      team: await ui.find({ type: 'Text', text: /▸Zespół/ }),
      docs: await ui.find({ type: 'Text', text: /›2\.4/ }),
      pinned: await ui.find({
        type: 'Text',
        text: /10 przypiętych do tej wersji/,
      }),
      staging: await ui.find({ type: 'Text', text: /›staging/ }),
    };
    expect(Object.entries(seen_).filter(([, found]) => found === undefined)).toEqual([]);

    await ui.press({ key: `row:docs:${older}` });
    expect(await ui.find({ type: 'Text', text: /▸2\.3/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /2 przypiętych do tej wersji/ })).toBeDefined();
    await ui.press({ key: 'row:envs:prod-eu' });
    expect(await ui.find({ type: 'Text', text: /▸prod-eu/ })).toBeDefined();
    // Leaving a section does not forget its item: it is marked, without the focus.
    expect(await ui.find({ type: 'Text', text: /›2\.3/ })).toBeDefined();
    expect(seen.stored.at(-1)).toEqual({
      v: 2,
      group: 'p',
      section: 3,
      items: { docs: older, envs: 'prod-eu' },
    });
    expect(JSON.stringify(seen.stored)).not.toContain('Shop');

    // Enter on the current item toggles all lines and the short view, and writes nothing.
    const stored = seen.stored.length;
    await ui.press({ key: 'row:envs:prod-eu' });
    await ui.press({ key: 'row:envs:prod-eu' });
    expect(seen.stored.length).toBe(stored);
    await ui.unmount();
  },
);

test(
  'f gives the focused section the whole panel, and f again takes it back',
  POLISH,
  async ($, on) => {
    world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await $.command.run({ command: 'loadcraft-panel' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    await ui.press({ key: 'row:docs:5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61' });
    await ui.press({ key: 'act:full' });
    expect(await ui.find({ type: 'Text', text: 'Środowiska' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: 'Ustawienia projektu' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: 'Dokumentacja API' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Esc wróć do wszystkich sekcji/ })).toBeDefined();
    expect(await ui.find({ key: 'act:full' })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'Build shows the flows with their state and docs version, the steps of the current one, and Enter shows all of them',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // The two reads, as data and the panel's own: the list, then the steps of the first flow by its id.
    const at = seen.calls.indexOf('flows_list');
    expect(seen.args[at]).toMatchObject({
      limit: 50,
      format: 'data',
      from_panel: true,
    });
    expect(seen.args[seen.calls.indexOf('flows_get')]).toMatchObject({
      flow_id: FLOW_ID,
      format: 'data',
      from_panel: true,
    });

    expect(await find('Flowy'), String('Flowy')).toBeDefined();
    expect(await find('2 flowy'), String('2 flowy')).toBeDefined();
    expect(await find('⚠ 1 nieaktualny'), String('⚠ 1 nieaktualny')).toBeDefined();
    expect(await find(/⚠ nieaktualny/), String(/⚠ nieaktualny/)).toBeDefined();
    expect(await find(/✓ gotowy/), String(/✓ gotowy/)).toBeDefined();
    // The current flow is expanded: where it came from, the docs it is on, the first steps and the cut.
    expect(await find('har · api'), String('har · api')).toBeDefined();
    expect(await find('GET /orders/1'), String('GET /orders/1')).toBeDefined();
    expect(await find('GET /orders/3'), 'GET /orders/3').toBeDefined();
    expect(await find('GET /orders/4')).toBeUndefined();
    expect(
      await find(/… jeszcze 6 kroków · Enter pokaż wszystkie/),
      String(/… jeszcze 6 kroków · Enter pokaż wszystkie/),
    ).toBeDefined();

    await ui.press({ key: `row:flows:${FLOW_ID}` });
    expect(await find('GET /orders/9'), String('GET /orders/9')).toBeDefined();
    // the flows no longer cut their steps (the scenarios block has a cut of its own)
    expect(await find(/jeszcze \d+ kro\S+ · Enter pokaż wszystkie/u)).toBeUndefined();
    await ui.press({ key: `row:flows:${FLOW_ID}` });
    expect(await find('GET /orders/9')).toBeUndefined();

    // Nothing of the outline but the method and the path: no variable, no secret, nothing sent.
    expect(await find(/token|password/)).toBeUndefined();
    expect(JSON.stringify(seen.states)).not.toContain('orders');
    expect(JSON.stringify(seen.stored)).not.toContain('orders');
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'choosing another flow reads its steps; the action puts a fixed phrase in the prompt and sends nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const before = seen.calls.length;

    await ui.press({ key: `row:flows:${FLOW_ID_2}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['flows_get']);
    expect(seen.args.at(-1)).toMatchObject({
      flow_id: FLOW_ID_2,
      from_panel: true,
    });

    // an outdated flow is to be rebuilt, any other shown
    await ui.press({ key: 'act:flowAction' });
    await ui.press({ key: `row:flows:${FLOW_ID}` });
    await clock.settle();
    await ui.press({ key: 'act:flowAction' });
    expect(seen.filled).toEqual(['pokaż flow „przeglądanie”', 'przebuduj flow „zakupy”']);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

/** The answer of `process_watch` that says the state file changed: every section is stale. */
const CHANGED = (n: number) => ({
  v: 1,
  cursor: `c${String(n)}`,
  changed: true,
  timedOut: false,
  full: false,
  superseded: false,
  reasons: ['state'],
  read: [],
});

/** A watch whose waits end when the test says so: the first answers at once (no change), the others wait. */
function steered() {
  const waits: ((answer: object) => void)[] = [];
  return {
    answer: (n: number): object | Promise<object> =>
      n === 1
        ? { ...CHANGED(1), changed: false, reasons: [] }
        : new Promise<object>((done) => {
            waits.push(done);
          }),
    /** The change the server reports: ends the wait that hangs. */
    change: (n: number) => {
      const done = waits.shift();
      if (done === undefined) throw new Error('no wait hangs');
      done(CHANGED(n));
    },
  };
}

test(
  'a change the watch sees is read again while the panel is open, a second later and once, and not when it is closed',
  POLISH,
  async ($, on) => {
    const watch = steered();
    const seen = world(on, { answer: projectAnswers, watch: watch.answer });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    const count = (tool: string): number => seen.calls.filter((name) => name === tool).length;
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    await clock.settle();
    expect([count('flows_list'), count('flows_get'), count('project_get_docs')]).toEqual([1, 1, 1]);
    // the watch has made its second call, which waits
    await clock.advance(1_000);

    // open: the flows, their steps and the docs they need are read again, after the wait and once
    watch.change(2);
    await clock.advance(500);
    expect(count('flows_list')).toBe(1);
    await clock.advance(5_000);
    await clock.settle();
    expect([count('flows_list'), count('flows_get'), count('project_get_docs')]).toEqual([2, 2, 2]);
    // what is read is the panel's own, as data
    expect(seen.args[seen.calls.lastIndexOf('flows_list')]).toMatchObject({
      from_panel: true,
    });
    // Project's sections are not in view: never read here, and not read for this change
    expect(count('project_get_envs')).toBe(0);

    // closed: the same change only marks
    await ui.press({ key: 'act:close' });
    watch.change(3);
    await clock.advance(10_000);
    await clock.settle();
    expect([count('flows_list'), count('flows_get'), count('project_get_docs')]).toEqual([2, 2, 2]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'Build shows the scenarios with their state, data and last self-check, the composition, and the slots of the current one',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // The reads, as data and the panel's own: the list, the compositions, the view of the state file, the slots.
    const args = (tool: string) => seen.args[seen.calls.indexOf(tool)];
    expect(args('scenario_list')).toMatchObject({
      limit: 50,
      format: 'data',
      from_panel: true,
    });
    expect(args('scenario_list_compositions')).toMatchObject({
      format: 'data',
      from_panel: true,
    });
    expect(seen.args[seen.calls.lastIndexOf('process_get_status')]).toMatchObject({
      progress: true,
      format: 'data',
      from_panel: true,
    });
    expect(args('data_get_slots')).toMatchObject({
      scenario_id: SCENARIO_ID,
      format: 'data',
      from_panel: true,
    });

    expect(await ui.find({ key: 'block:scenarios' })).toBeDefined();
    expect(
      await find('2 scenariusze · 1 kompozycja'),
      '2 scenariusze · 1 kompozycja',
    ).toBeDefined();
    expect(await find('⚠ 1 do uzupełnienia'), '⚠ 1 do uzupełnienia').toBeDefined();
    expect(await find(/✓ gotowy/), '✓ gotowy').toBeDefined();
    expect(await find(/⚠ do uzupełnienia/), '⚠ do uzupełnienia').toBeDefined();
    expect(await find(/kompozycja/), 'kompozycja').toBeDefined();
    // The current scenario is expanded: its flow, the data (the slots read), the self-check and its steps.
    expect(await find('zakupy · v1'), 'zakupy · v1').toBeDefined();
    expect(await find('✓ wszystkie sloty podpięte (2)')).toBeDefined();
    expect(await find('→ Konta testowe · 200 wierszy')).toBeDefined();
    expect(await find(/✓ zaliczony · 2\/2 kroków · 5 min temu/)).toBeDefined();

    // Nothing of a data set but its name and its rows: no column, no value, nothing sent.
    expect(await find(/haslo|doctorId/)).toBeUndefined();
    expect(JSON.stringify(seen.states)).not.toContain('Konta testowe');
    expect(JSON.stringify(seen.stored)).not.toContain('Konta testowe');
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'choosing another scenario reads its slots; the action puts a fixed phrase in the prompt by its state and sends nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const before = seen.calls.length;

    await ui.press({ key: `row:scenarios:${SCENARIO_ID_2}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['data_get_slots']);
    expect(seen.args.at(-1)).toMatchObject({
      scenario_id: SCENARIO_ID_2,
      from_panel: true,
    });
    expect(await ui.find({ type: 'Text', text: '⚠ brakuje danych w 1 z 2 slotów' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: '⚠ brak zestawu' })).toBeDefined();

    // a scenario without data in a slot gets the data to be attached, a ready one its self-check
    await ui.press({ key: 'act:scenarioAction' });
    await ui.press({ key: `row:scenarios:${SCENARIO_ID}` });
    await clock.settle();
    await ui.press({ key: 'act:scenarioAction' });
    expect(seen.filled).toEqual([
      'podepnij dane do scenariusza „konto”',
      'uruchom self-check scenariusza „zakupy”',
    ]);
    expect(seen.submitted).toEqual([]);

    // a composition is read by its own id and has no action
    const read = seen.calls.length;
    await ui.press({ key: `row:scenarios:c:${COMPOSITION_ID}` });
    await clock.settle();
    expect(seen.calls.slice(read)).toEqual(['data_get_slots']);
    expect(seen.args.at(-1)).toMatchObject({
      composition_id: COMPOSITION_ID,
      from_panel: true,
    });
    expect(await ui.find({ key: 'act:scenarioAction' })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'Build shows the data sets with their counts and the first rows of the current one, the secret column as a mark, and keeps no cell outside the module',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // The reads, as data and the panel's own: the list, then the first page of the current data set.
    const args = (tool: string) => seen.args[seen.calls.indexOf(tool)];
    expect(args('data_list_datasets')).toMatchObject({
      format: 'data',
      from_panel: true,
    });
    expect(args('data_get_dataset')).toMatchObject({
      dataset_id: DS_USERS,
      include: ['rows', 'consumers'],
      rows: 20,
      offset: 0,
      format: 'data',
      from_panel: true,
    });

    expect(await ui.find({ key: 'block:datasets' })).toBeDefined();
    expect(await find('3 zestawy danych'), '3 zestawy danych').toBeDefined();
    expect(await find('⚠ 1 pusty'), '⚠ 1 pusty').toBeDefined();
    expect(await find(/○ pusty/), '○ pusty').toBeDefined();
    // The current data set is expanded: columns with the secret one marked, where it is used, the rows.
    expect(await find('email, pin (ukryta), miasto')).toBeDefined();
    expect(await find('zakupy')).toBeDefined();
    expect(await find(/user1@example\.test\s+•••\s+Łódź/u), 'the first row').toBeDefined();
    expect(await find(/user5@example\.test/u)).toBeDefined();
    expect(await find(/user6@example\.test/u)).toBeUndefined();
    expect(await find('… jeszcze 195 wierszy · Enter pokaż więcej')).toBeDefined();
    expect(await find(HIDDEN_CANARY)).toBeUndefined();

    // A cell is drawn and kept nowhere else: not in an atom, not in the store, not in the prompt, nothing sent.
    for (const kept of [seen.states, seen.stored, seen.filled, seen.submitted]) {
      const text = JSON.stringify(kept);
      for (const cell of [
        'user1@example.test',
        'user5@example.test',
        CELL_CANARY,
        'Miasto 2',
        HIDDEN_CANARY,
      ]) {
        expect(text, cell).not.toContain(cell);
      }
    }
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'Enter shows the page of rows, the next Enter reads the next page into the same block, and the one after the last page folds back',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });
    const reads = () => seen.calls.filter((tool) => tool === 'data_get_dataset').length;

    // The first press makes the data set the current one (it was), the second opens it: a page, no new read.
    await ui.press({ key: `row:datasets:${DS_USERS}` });
    await clock.settle();
    const before = reads();
    await ui.press({ key: `row:datasets:${DS_USERS}` });
    await clock.settle();
    expect(reads()).toBe(before);
    expect(await find(/user20@example\.test/u), 'a page of 20 rows').toBeDefined();
    expect(await find(/user21@example\.test/u)).toBeUndefined();
    expect(await find('… jeszcze 180 wierszy · Enter pokaż więcej')).toBeDefined();

    // Enter again reads the next page: rows only, from where the rows kept end.
    await ui.press({ key: `row:datasets:${DS_USERS}` });
    await clock.settle();
    expect(reads()).toBe(before + 1);
    expect(seen.args.at(-1)).toMatchObject({
      dataset_id: DS_USERS,
      include: ['rows'],
      rows: 20,
      offset: 20,
      from_panel: true,
    });
    expect(await find(/user40@example\.test/u), 'a second page').toBeDefined();
    expect(await find('… jeszcze 160 wierszy · Enter pokaż więcej')).toBeDefined();
    expect(await find(HIDDEN_CANARY)).toBeUndefined();
    for (const kept of [seen.states, seen.stored]) {
      expect(JSON.stringify(kept)).not.toContain('user40@example.test');
    }
    await ui.unmount();
  },
);

test(
  'the cells are dropped when the data set is no longer the current one, when the panel closes and when the group changes; none is kept for another data set',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });
    const reads = () => seen.calls.filter((tool) => tool === 'data_get_dataset').length;
    expect(await find(/user1@example\.test/u)).toBeDefined();

    // Another data set becomes the current one: its rows are read, those of the first are gone.
    const first = reads();
    await ui.press({ key: `row:datasets:${DS_PHRASES}` });
    await clock.settle();
    expect(reads()).toBe(first + 1);
    expect(seen.args.at(-1)).toMatchObject({
      dataset_id: DS_PHRASES,
      offset: 0,
    });
    expect(await find(/fraza 1\b/u)).toBeDefined();
    expect(await find(/user1@example\.test/u)).toBeUndefined();

    // Back to the first: nothing was kept for it, so it is read again (its details were fresh).
    await ui.press({ key: `row:datasets:${DS_USERS}` });
    await clock.settle();
    expect(reads()).toBe(first + 2);
    expect(await find(/user1@example\.test/u)).toBeDefined();
    expect(await find(/fraza 1\b/u)).toBeUndefined();

    // Another group, and back: the cells were dropped, so they are read again.
    await ui.press({ key: 'group:p' });
    await clock.settle();
    await ui.press({ key: 'group:b' });
    await clock.settle();
    expect(reads()).toBe(first + 3);
    expect(await find(/user1@example\.test/u)).toBeDefined();

    // The panel closed and opened again: the same.
    await ui.press({ key: 'act:close' });
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    expect(reads()).toBe(first + 4);
    expect(await find(/user1@example\.test/u)).toBeDefined();
    await ui.unmount();
  },
);

test(
  'the action of a data set puts a fixed phrase in the prompt by its state and sends nothing',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: projectAnswers });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'budowa' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    await ui.press({ key: `row:datasets:${DS_USERS}` });
    await clock.settle();
    await ui.press({ key: 'act:datasetAction' });
    // an empty data set has no rows to read, and asks for data
    const before = seen.calls.length;
    await ui.press({ key: `row:datasets:${DS_ORDERS}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['data_get_dataset']);
    await ui.press({ key: 'act:datasetAction' });
    expect(seen.filled).toEqual([
      'pokaż zestaw danych „Użytkownicy aplikacji”',
      'wygeneruj dane dla „Zamówienia”',
    ]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

// ---- Results: the runs ----------------------------------------------------------------------------

const RUN_NOW = 'e-3f9a12c4';
const RUN_NEWEST = 'e-a1b2c3d4';
const RUN_BASE = 'e-0f0f0f0f';
const RUN_OP = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const runRow = (handle: string, over: Record<string, unknown> = {}) => ({
  run: handle,
  run_id: `${handle.slice(2)}-0000-4000-8000-000000000000`,
  status: 'completed',
  source: 'manual',
  createdAt: '2026-12-02T11:30:00Z',
  durationS: 300,
  targetKind: 'scenario',
  targetId: SCENARIO_ID,
  environment: 'staging',
  savedRun: null,
  requests: 1000,
  ko: 6,
  sla: 'passed',
  errorMessage: null,
  headline: { p95Ms: 340, meanMs: 120, rps: 100 },
  ...over,
});

/** `run_list` for Results: the newest run, one that runs, and the baseline, with the series of their pair. */
const runListAnswer = (running: boolean) => ({
  project_id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61',
  count: running ? 3 : 2,
  shown: running ? 3 : 2,
  limit: 50,
  target: null,
  items: [
    ...(running
      ? [
          runRow(RUN_NOW, {
            status: 'running',
            running: true,
            createdAt: '2026-12-02T11:58:00Z',
            durationS: null,
            requests: null,
            ko: null,
            sla: null,
            headline: null,
          }),
        ]
      : []),
    runRow(RUN_NEWEST, { environment: 'prod-eu' }),
    runRow(RUN_BASE, {
      createdAt: '2026-12-01T10:00:00Z',
      ko: 20,
      headline: { p95Ms: 400, meanMs: 130, rps: 90 },
    }),
  ],
  resultsIncluded: true,
  resultsAvailable: true,
  series: {
    target: SCENARIO_ID,
    environment: 'staging',
    points: [
      {
        id: '0f0f0f0f-0000-4000-8000-000000000000',
        run: RUN_BASE,
        when: '2026-12-01T10:00:00Z',
        p95_ms: 400,
        error_pct: 2,
        verdict: 'passed',
        baseline: true,
      },
      {
        id: 'a1b2c3d4-0000-4000-8000-000000000000',
        run: RUN_NEWEST,
        when: '2026-12-02T11:30:00Z',
        p95_ms: 340,
        error_pct: 0.6,
        verdict: 'passed',
      },
    ],
    trend: 'better',
    baseline_id: '0f0f0f0f-0000-4000-8000-000000000000',
  },
});

const compareAnswer = {
  run: RUN_NEWEST,
  run_id: 'a1b2c3d4-0000-4000-8000-000000000000',
  other: RUN_BASE,
  other_id: '0f0f0f0f-0000-4000-8000-000000000000',
  baseline: true,
  durationsS: { other: 300, run: 300 },
  lastedDifferently: false,
  comparable: true,
  reasons: [],
  warnings: [],
  workload: 'same',
  sameEnvironment: true,
  environments: null,
  metrics: [
    {
      key: 'p95',
      other: 400,
      run: 340,
      delta: -60,
      deltaPct: -15,
      judgement: 'better',
    },
    {
      key: 'p99',
      other: 600,
      run: 510,
      delta: -90,
      deltaPct: -15,
      judgement: 'better',
    },
    {
      key: 'mean_response_time',
      other: 130,
      run: 120,
      delta: -10,
      deltaPct: -7.7,
      judgement: 'better',
    },
    {
      key: 'ko_count',
      other: 20,
      run: 6,
      delta: -14,
      deltaPct: -70,
      judgement: 'better',
    },
    {
      key: 'total_requests',
      other: 1000,
      run: 1000,
      delta: 0,
      deltaPct: 0,
      judgement: null,
    },
  ],
  better: 4,
  worse: 0,
  errors: {
    onlyRun: [{ message: 'Timeout', count: 6 }],
    onlyOther: [{ message: 'Reset', count: 20 }],
    common: [],
    totals: { onlyRun: 1, onlyOther: 1, common: 0 },
  },
};

const resultsAnswers =
  (running: boolean) =>
  (tool: string, args: Record<string, unknown> = {}) => {
    if (tool === 'run_list')
      return { text: JSON.stringify(runListAnswer(running)), isError: false };
    if (tool === 'results_compare_runs') {
      return args['run_id'] === RUN_BASE
        ? {
            text: '[compare_same_run] The run is its own baseline.',
            isError: true,
          }
        : { text: JSON.stringify(compareAnswer), isError: false };
    }
    if (tool === 'process_get_status' && args['operation'] !== undefined) {
      return {
        text: JSON.stringify({
          operation: RUN_OP,
          kind: 'test_run',
          phase: 'running',
          elapsed_s: 100,
          load_elapsed_s: 90,
          planned_s: 300,
        }),
        isError: false,
      };
    }
    return projectAnswers(tool, args);
  };

test(
  'Results shows the runs with the names of the scenarios, the protected environment marked, the summary of the list and the comparison of the current run with its baseline',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: resultsAnswers(false) });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'wyniki' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    // the list, as data, with the results and marked as the panel's own; the comparison of the newest run
    const at = seen.calls.indexOf('run_list');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(seen.args[at]).toMatchObject({
      format: 'data',
      from_panel: true,
      include: ['results'],
    });
    const compared = seen.calls.indexOf('results_compare_runs');
    expect(seen.args[compared]).toMatchObject({
      run_id: RUN_NEWEST,
      compare_to: 'baseline',
      include: ['errors'],
      format: 'data',
      from_panel: true,
    });
    // the scenarios and the environments are read for the names and the protection
    expect(seen.calls).toContain('scenario_list');
    expect(seen.calls).toContain('process_get_status');

    expect(await ui.find({ key: 'block:runs' })).toBeDefined();
    expect(await find('Runy')).toBeDefined();
    expect(await find('2 runy · ostatni ✓ SLA · ↘ p95 15% vs baza'), 'the summary').toBeDefined();
    expect(
      await find(/e-a1b2c3d4\s+zakupy\s+⚠ prod-eu\s+✓\s+340 ms\s+0,6\s+30 min temu/u),
    ).toBeDefined();
    expect(await find(/e-0f0f0f0f\s+zakupy\s+staging\s+✓\s+400 ms\s+2,0/u)).toBeDefined();
    // the current run is expanded: against the baseline, the times, the trend, the top errors
    expect(await find('e-0f0f0f0f: p95 −15% · błędy −1,4 pp')).toBeDefined();
    expect(await find('p95 340 ms · p99 510 ms · śr. 120 ms')).toBeDefined();
    expect(await find(/^\[[▁▂▃▄▅▆▇█]\][▁▂▃▄▅▆▇█] 340–400 ms$/u)).toBeDefined();
    expect(await find('Timeout ×6')).toBeDefined();
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test(
  'the actions of a run put fixed phrases in the prompt and send nothing; the baseline has no baseline action',
  POLISH,
  async ($, on) => {
    const seen = world(on, { answer: resultsAnswers(false) });
    const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
    await started($);
    await clock.settle();
    await $.command.run({ command: 'loadcraft-panel', args: 'wyniki' });
    await clock.settle();
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

    await ui.press({ key: 'act:runRerun' });
    await ui.press({ key: 'act:runBaseline' });
    await ui.press({ key: 'act:runCompare' });
    // the baseline run: nothing to compare with is a comparison with the run next to it; no baseline to be made
    const before = seen.calls.length;
    await ui.press({ key: `row:runs:${RUN_BASE}` });
    await clock.settle();
    expect(seen.calls.slice(before)).toEqual(['results_compare_runs']);
    expect(await ui.find({ key: 'act:runBaseline' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: 'to jest baza' })).toBeDefined();
    expect(seen.filled).toEqual([
      'uruchom ponownie run e-a1b2c3d4 (ten sam cel, środowisko i obciążenie)',
      'ustaw run e-a1b2c3d4 jako bazę',
      'porównaj run e-a1b2c3d4 z e-0f0f0f0f',
    ]);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

/** A session with a test in progress: the status lists it, its snapshot is what `operation` returns. */
async function runningWorld(
  $: Dollar,
  on: Kit,
  answer: string | ((labels: readonly string[]) => string),
) {
  const questions: string[] = [];
  const seen = world(on, { answer: resultsAnswers(true) });
  on('ui.status', () => ({ value: undefined }));
  on('ui.toast', () => ({ value: undefined }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('tool.call', { tool: 'AskUserQuestion' }, ($t, e) => {
    const [first] = e.questions;
    const labels = first.options.map((option: { label: string }) => option.label);
    questions.push(first.question);
    const said = typeof answer === 'function' ? answer(labels) : answer;
    return { result: { answers: { [first.question]: said } } };
  });
  on('tool.call', { tool: 'mcp__plugin_loadcraft_lc__run_start' }, () => ({
    ref: 1,
    result: `Running ${RUN_OP}`,
    text: `Running ${RUN_OP}`,
  }));
  const clock = mock.clock(on, { now: Date.parse('2026-12-02T12:00:00Z') });
  await started($);
  await clock.settle();
  await $.tool.call({
    tool: 'mcp__plugin_loadcraft_lc__run_start',
    scenario: 'zakupy',
    environment: 'staging',
  });
  await clock.settle();
  await $.command.run({ command: 'loadcraft-panel', args: 'wyniki' });
  await clock.settle();
  // The test is named again just before the press: what the bars and the status say in the meantime is theirs.
  const again = () =>
    $.tool.call({
      tool: 'mcp__plugin_loadcraft_lc__run_start',
      scenario: 'zakupy',
      environment: 'staging',
    });
  return { seen, questions, clock, again };
}

test(
  'a running test is the first row, and its stop goes through the question of /loadcraft-stop: a yes cancels once, a no cancels nothing',
  POLISH,
  async ($, on) => {
    const { seen, questions, clock, again } = await runningWorld(
      $,
      on,
      (labels) => labels[0] ?? '',
    );
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
    const find = (text: RegExp | string) => ui.find({ type: 'Text', text });

    expect(
      await find(/^▸↻ e-3f9a12c4\s+zakupy/u),
      'the running row is first and current',
    ).toBeDefined();
    expect(await find('test trwa')).toBeDefined();
    // a running test has no comparison to read, and no actions of a finished one
    expect(
      seen.args.filter((args) => args['run_id'] === RUN_NOW),
      'no comparison of a running run',
    ).toEqual([]);
    expect(await ui.find({ key: 'act:runRerun' })).toBeUndefined();
    expect(seen.calls).not.toContain('process_cancel');

    await again();
    await ui.press({ key: 'act:runStop' });
    await clock.settle();
    expect(questions).toHaveLength(1);
    // the cancel comes only after the yes, once, with the operation of the test
    expect(seen.calls.filter((tool) => tool === 'process_cancel')).toHaveLength(1);
    expect(seen.args[seen.calls.indexOf('process_cancel')]).toEqual({
      operation: RUN_OP,
      from_panel: true,
    });
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test('a no to the question of the stop cancels nothing', POLISH, async ($, on) => {
  const { seen, questions, clock, again } = await runningWorld($, on, (labels) => labels[1] ?? '');
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await again();
  await ui.press({ key: 'act:runStop' });
  await clock.settle();
  expect(questions).toHaveLength(1);
  expect(seen.calls).not.toContain('process_cancel');
  await ui.unmount();
});
