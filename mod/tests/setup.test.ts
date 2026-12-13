// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The session reads the status once as it starts, and the band draws the row of setting up from it.
// The drawing itself (every width, every step) is covered by mod/test/bandSetup.spec.ts.
import { expect, mock, test } from 'claude-code/testing';

// The manifest's userConfig has a required token without a default; a load without it fails.
// The value is a test sentinel, never a real token.
const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const UNBOUND = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  environments: [],
  counts: { flows: 0, scenarios: 0, compositions: 0 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'project_create', hint: 'unbound' },
};

const BOUND = {
  ...UNBOUND,
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: true, active: true, caps: {} }],
  next: { step: 'flows_suggest_journeys', hint: 'no_flows' },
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

interface Seen {
  readonly calls: { tool: string; args: Record<string, unknown> }[];
}

/** Answers the status read with `data` and writes down what the mod asked. */
function serve(on: Kit, data: unknown): Seen {
  const seen: Seen = { calls: [] };
  on('session.start', () => ({ cwd: '/work' }));
  on('mcp.call', (_$, e) => {
    seen.calls.push({ tool: e.tool, args: e.args });
    return { value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false } };
  });
  return seen;
}

const reads = (seen: Seen): Seen['calls'] =>
  seen.calls.filter((call) => call.tool === 'process_get_status' && call.args['progress'] !== true);

test(
  'the session reads the status once as it starts, as a pure read',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    const seen = serve(on, BOUND);

    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.settle();

    const status = reads(seen);
    expect(status).toHaveLength(1);
    expect(status[0]?.args).toEqual({ format: 'data', from_panel: true });
  },
);

test('a session that starts twice in one load reads once', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  const seen = serve(on, BOUND);

  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  expect(reads(seen)).toHaveLength(1);
});

test('a start whose read fails draws nothing and breaks nothing', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  on('session.start', () => ({ cwd: '/work' }));
  on('mcp.call', () => ({ deny: 'server not connected' }));

  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(await ui.find({ type: 'Text', text: /LoadCraft/ })).toBeUndefined();
  await ui.unmount();
});

test('the band shows the steps of a project that is being set up', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  serve(on, BOUND);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  const row = await ui.find({ type: 'Text', text: /● Flows/ });
  expect(row?.text).toContain('shop · ⚠ qa');
  expect(row?.text).toContain('✓ API source');
  expect(row?.text).toContain('→ say: ');
  expect((await ui.find({ key: 'phrase' }))?.text).toContain('“build the flows”');
  await ui.unmount();
});

test(
  'with no project the band says what to say, in the language of the plugin',
  POLISH,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    serve(on, UNBOUND);
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.settle();

    const ui = await $.ui.mount({
      plugin: 'loadcraft',
      surface: 'desktop',
      component: 'AbovePrompt',
      props: BAND_PROPS,
    });

    const row = await ui.find({ type: 'Text', text: /\(brak projektu\)/ });
    expect(row?.text).toContain('● Projekt');
    expect(row?.text).toContain('→ powiedz: ');
    expect((await ui.find({ key: 'phrase' }))?.text).toContain('„utwórz projekt”');
    await ui.unmount();
  },
);

test('a narrow band keeps the step and the phrase', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  serve(on, BOUND);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { ...BAND_PROPS, bodyColumns: 40 },
  });

  const row = await ui.find({ type: 'Text', text: /● Flows/ });
  const phrase = await ui.find({ key: 'phrase' });
  expect(phrase?.text).toContain('“build the flows”');
  expect([...`${row?.text ?? ''}${phrase?.text ?? ''}`].length).toBeLessThanOrEqual(40);
  await ui.unmount();
});

test('VS Code has no band, so nothing of the row is drawn there', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  serve(on, BOUND);
  await $.session.start({ surface: 'vscode', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'vscode',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });

  expect(await ui.find({ type: 'Text', text: /● Flows/ })).toBeUndefined();
  await ui.unmount();
});

/** The prompt of the session: what the band read and filled, and what was sent (never anything). */
function promptOf(on: Kit, draft: string) {
  const seen = { filled: [] as string[], submitted: [] as string[] };
  on('prompt.read', () => ({ value: { text: draft, cursor: draft.length } }));
  on('prompt.fill', ($, e) => {
    seen.filled.push(String(e.text));
    return { isFilled: true };
  });
  on('prompt.submit', ($, e, next) => {
    seen.submitted.push(String(e.text));
    return next(e);
  });
  return seen;
}

test(
  'a press of the phrase puts it, bare, in an empty prompt and sends nothing',
  CONFIGURED,
  async ($, on) => {
    const clock = mock.clock(on, { now: 1_000 });
    serve(on, BOUND);
    const seen = promptOf(on, '');
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await clock.settle();

    const ui = await $.ui.mount({
      plugin: 'loadcraft',
      surface: 'terminal',
      component: 'AbovePrompt',
      props: BAND_PROPS,
    });
    await ui.press({ key: 'phrase' });
    await clock.settle();
    expect(seen.filled).toEqual(['build the flows']);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  },
);

test('a press of the phrase never writes over a draft', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: 1_000 });
  serve(on, BOUND);
  const seen = promptOf(on, 'my own words');
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });
  await ui.press({ key: 'phrase' });
  await clock.settle();
  expect(seen.filled).toEqual([]);
  expect(seen.submitted).toEqual([]);
  await ui.unmount();
});
