// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The alarm of the band as the hooks raise it: a tool result that carries a code of an outage, and
// reads that fail one after another. The rows themselves are covered by mod/test/bandAlert.spec.ts,
// the facts by mod/test/connection.spec.ts.
import { expect, mock, test } from 'claude-code/testing';

const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };

/** A server that has no `process_watch`: the mod falls back to its poll, as the tests of the poll expect. */
const NO_WATCH = {
  value: {
    content: [{ type: 'text', text: 'MCP error -32602: Tool process_watch not found' }],
    isError: true,
  },
};
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const FLOWS = 'mcp__plugin_loadcraft_lc__flows_list';
const RUN = 'mcp__plugin_loadcraft_lc__run_start';
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const POLL_MS = 5_000;

const STATUS = {
  asOf: '2026-12-01T10:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: 'p-1', name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'staging', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 3, scenarios: 2, compositions: 0 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'run_start', hint: 'no_runs' },
};

const SNAPSHOT = {
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 20,
  load_elapsed_s: 15,
  planned_s: 300,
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
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

/** What the server does: `up` (answers) or not (every read fails with the code `down`), what a tool says. */
interface World {
  up: boolean;
  down: string;
  reply: () => string;
  /** Answers of the poll of an operation: `undefined` (nothing came) while the server is down. */
  operations: string[];
}

function server(on: Kit, world: World) {
  const clock = mock.clock(on, { now: Date.parse('2026-12-01T10:00:00.000Z') });
  on('session.start', () => ({ cwd: '/work' }));
  on('tool.call', { tool: /^mcp__plugin_loadcraft_lc__/ }, () => {
    const text = world.reply();
    return { ref: 1, result: text, text };
  });
  on('mcp.call', ($, e) => {
    if (e.tool === 'process_watch') return NO_WATCH;
    if (e.args['progress'] === true) {
      return { value: { content: [{ type: 'text', text: '{"progress":[]}' }], isError: false } };
    }
    const isPoll = e.args['operation'] !== undefined;
    if (isPoll) world.operations.push(world.up ? 'answered' : 'failed');
    if (!world.up) {
      return world.down === ''
        ? { deny: 'server not connected' }
        : {
            value: { content: [{ type: 'text', text: `[${world.down}] no route` }], isError: true },
          };
    }
    const data = isPoll
      ? SNAPSHOT
      : { ...STATUS, operations: [{ handle: HANDLE, kind: 'test_run' }] };
    return { value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false } };
  });
  return clock;
}

const world = (over: Partial<World> = {}): World => ({
  up: true,
  down: 'network_error',
  reply: () => 'flows: 3',
  operations: [],
  ...over,
});

async function band($: Dollar): Promise<string> {
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });
  try {
    return (await ui.find({ type: 'Text', text: /shop|✗/ }))?.text ?? '';
  } finally {
    await ui.unmount();
  }
}

const start = ($: Dollar) =>
  $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });

test(
  'a tool result with the code of an outage raises the alarm; a good answer ends it',
  POLISH,
  async ($, on) => {
    const down = world({
      up: false,
      down: 'timeout',
      reply: () => '[timeout] the server did not answer',
    });
    const clock = server(on, down);
    await start($);
    await clock.settle();

    await $.tool.call({ tool: FLOWS });
    await clock.settle();
    expect(await band($)).toContain('✗ Brak połączenia z serwerem LoadCraft');

    down.up = true;
    down.reply = () => 'flows: 3';
    await $.tool.call({ tool: FLOWS });
    await clock.settle();
    expect(await band($)).not.toContain('✗');
  },
);

test(
  'the status that answers right after a failed call ends the alarm: the server is there',
  POLISH,
  async ($, on) => {
    const flaky = world({ reply: () => '[gateway_timeout] one call timed out' });
    const clock = server(on, flaky);
    await start($);
    await $.tool.call({ tool: FLOWS });
    await clock.settle();
    expect(await band($)).not.toContain('✗');
  },
);

test('a code the model tells of in the chat is no alarm', CONFIGURED, async ($, on) => {
  const target = world({ reply: () => '[target_unreachable] the target did not answer' });
  const clock = server(on, target);
  await start($);
  await $.tool.call({ tool: FLOWS });
  await clock.settle();
  expect(await band($)).not.toContain('✗');
});

test(
  'two polls that fail in a row raise the alarm, the first does not; the first answer ends it',
  CONFIGURED,
  async ($, on) => {
    const poll = world({ down: '' });
    poll.reply = () => `Still running: ${HANDLE}`;
    const clock = server(on, poll);
    await start($);
    await $.tool.call({ tool: RUN });
    await clock.settle();
    expect(await band($)).not.toContain('✗');

    poll.up = false;
    let first: string | undefined;
    for (let tick = 0; tick < 20 && !(await band($)).includes('✗'); tick += 1) {
      await clock.advance(POLL_MS);
      if (poll.operations.length === 1 && first === undefined) first = await band($);
    }
    expect(first).toBeDefined();
    expect(first).not.toContain('✗');
    expect(poll.operations.length).toBeGreaterThanOrEqual(2);
    expect(await band($)).toContain('✗ No connection to the LoadCraft server');

    poll.up = true;
    await clock.advance(POLL_MS * 12);
    expect(await band($)).not.toContain('✗');
  },
);

test(
  'the alarm names no text of the server: the secret of its error never reaches the band',
  CONFIGURED,
  async ($, on) => {
    const leaking = world({
      up: false,
      down: 'unauthorized',
      reply: () => '[unauthorized] Bearer CANARY-SECRET-7f3a rejected',
    });
    const clock = server(on, leaking);
    await start($);
    await $.tool.call({ tool: FLOWS });
    await clock.settle();
    const row = await band($);
    expect(row).toContain('✗ No access: token rejected (401)');
    expect(row).not.toContain('CANARY');
  },
);
