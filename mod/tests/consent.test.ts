// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The pure decision is covered by mod/test/consent.spec.ts; here the hook is checked as Claude Code
// runs it: what reaches the tool after a yes, what the model reads after a no, and that a mod that
// fails, or has nobody to ask, never stands between the user and the tool.
import { expect, mock, test } from 'claude-code/testing';

// The manifest's userConfig has a required token without a default; a load without it fails.
// The value is a test sentinel, never a real token.
const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const RUN_TEST = `${PREFIX}run_start`;
const PROVISION_ACCOUNTS = `${PREFIX}data_create_accounts`;
const DESCRIBE_FLOWS = `${PREFIX}flows_describe_journeys`;
const CANCEL = `${PREFIX}process_cancel`;
const ACCOUNTS_ARGS = {
  scenario: 'checkout',
  environment: 'qa',
  slot: 'konta',
  count: 2000,
};
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const RUN_ARGS = {
  scenario: 'checkout',
  environment: 'qa',
  profile: { type: 'ramp_concurrency', vusers: 2000, ramp: 600 },
};

const SNAPSHOT = {
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 405,
  load_elapsed_s: 400,
  planned_s: 600,
};

const STATUS = {
  environments: [
    { name: 'perf', isDefault: true, protected: false, active: true, caps: {} },
    {
      name: 'qa',
      isDefault: false,
      protected: true,
      active: false,
      caps: { maxVu: 100 },
    },
  ],
};

const block = (data: unknown) => ({
  value: {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    isError: false,
  },
});

/**
 * The world beneath the mod: the tool itself (counts its calls and keeps what reached it), the
 * server's facts, who is there to ask, and the user's answer (`undefined`: the dialog is closed).
 */
function world(
  on: Parameters<Parameters<typeof test>[1]>[1],
  options: {
    readonly tool: string;
    readonly facts?: unknown;
    readonly answer?:
      string | ((labels: readonly string[]) => string | Promise<string>) | undefined;
    readonly surfaces?: readonly string[];
    readonly factsFail?: boolean;
    readonly clock?: boolean;
  },
) {
  const seen = {
    calls: [] as Record<string, unknown>[],
    questions: [] as { question: string; labels: string[] }[],
    reads: [] as Record<string, unknown>[],
  };
  if (options.clock !== false) mock.clock(on, { now: 1_000_000 });
  on('tool.call', { tool: options.tool }, ($, e) => {
    seen.calls.push({ ...e });
    return { result: 'the tool ran' };
  });
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e) => {
    const [first] = e.questions;
    const labels = first.options.map((option: { label: string }) => option.label);
    seen.questions.push({ question: first.question, labels });
    if (options.answer === undefined) return { deny: 'The user dismissed the question.' };
    const answer =
      typeof options.answer === 'function' ? await options.answer(labels) : options.answer;
    return { result: { answers: { [first.question]: answer } } };
  });
  on('mcp.call', ($, e) => {
    seen.reads.push({ server: e.server, tool: e.tool, args: e.args });
    if (options.factsFail === true) return { deny: 'server not connected' };
    return block(options.facts);
  });
  on('session.surfaces', () => ({ value: options.surfaces ?? ['terminal'] }));
  return seen;
}

const YES = (labels: readonly string[]) => labels[0] ?? '';
const NO = (labels: readonly string[]) => labels[1] ?? '';

test(
  'run_start is not asked about by the mod: its own card asks the person in the window of the client',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { tool: RUN_TEST, facts: STATUS, answer: NO });

    const result = await $.tool.call({ tool: RUN_TEST, ...RUN_ARGS });

    expect(seen.questions).toHaveLength(0);
    expect(seen.reads).toEqual([]);
    expect(seen.calls).toHaveLength(1);
    expect(seen.calls[0]).toMatchObject({ tool: RUN_TEST, ...RUN_ARGS });
    expect(result).toMatchObject({ result: 'the tool ran' });
  },
);

test(
  'a yes lets the very call through to the tool, arguments untouched',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { tool: PROVISION_ACCOUNTS, facts: STATUS, answer: YES });

    const result = await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });

    expect(seen.questions).toHaveLength(1);
    expect(seen.calls).toHaveLength(1);
    expect(seen.calls[0]).toMatchObject({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
    expect(Object.keys(seen.calls[0]).filter((key) => key.startsWith('confirm'))).toEqual([]);
    expect(result).toMatchObject({ result: 'the tool ran' });
  },
);

test('a typed answer that is not the yes label refuses the call', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: PROVISION_ACCOUNTS, facts: STATUS, answer: 'ok, go ahead' });

  const result = await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });

  expect(seen.calls).toHaveLength(0);
  expect(JSON.stringify(result)).toContain('[user_declined]');
});

test(
  'the consent hook runs before the state hook: a no writes no state, a yes writes the consent, then the session',
  CONFIGURED,
  async ($, on) => {
    const writes: string[] = [];
    on('state.set', ($, e, next) => {
      // The live line of a running test keeps its own value (`progress`), and the band's note that a
      // question is open (`ask`) is not a consent or a session either; neither is under test here.
      if (e.key !== 'progress' && e.key !== 'ask') writes.push(String(e.key));
      return next(e);
    });
    let pick = NO;
    world(on, {
      tool: PROVISION_ACCOUNTS,
      facts: STATUS,
      answer: (labels) => pick(labels),
      clock: false,
    });
    const clock = mock.clock(on, { now: 1_000_000 });

    // A refused call never reaches the hook that records the session, not even in the background.
    await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
    await clock.settle();
    expect(writes).toEqual([]);

    pick = YES;
    await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
    await clock.settle();
    expect(writes).toEqual(['consent', 'session']);
  },
);

test('a closed dialog refuses the call while someone could answer', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: PROVISION_ACCOUNTS, facts: STATUS, answer: undefined });

  const result = await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });

  expect(seen.questions).toHaveLength(1);
  expect(seen.calls).toHaveLength(0);
  expect(JSON.stringify(result)).toContain('[user_declined]');
});

test(
  'with nobody to ask (claude -p) the call goes on to the server guard',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      tool: PROVISION_ACCOUNTS,
      facts: STATUS,
      answer: undefined,
      surfaces: [],
    });

    const result = await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });

    expect(seen.calls).toHaveLength(1);
    expect(seen.calls[0]).toMatchObject({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
    expect(result).toMatchObject({ result: 'the tool ran' });
  },
);

test('a hook that fails before next lets the call through (.catch)', CONFIGURED, async ($, on) => {
  // No clock: the hook's `$.clock.now()` rejects with "no implementation", after the facts and
  // before any question.
  const seen = world(on, {
    tool: PROVISION_ACCOUNTS,
    facts: STATUS,
    answer: NO,
    clock: false,
  });

  const result = await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });

  expect(seen.questions).toHaveLength(0);
  expect(seen.calls).toHaveLength(1);
  expect(result).toMatchObject({ result: 'the tool ran' });
});

test('a consent older than ten minutes is asked again', CONFIGURED, async ($, on) => {
  const seen = world(on, {
    tool: PROVISION_ACCOUNTS,
    facts: STATUS,
    answer: YES,
    clock: false,
  });
  const clock = mock.clock(on, { now: 1_000_000 });

  await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
  await clock.advance(10 * 60 * 1000);
  await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS, confirm_protected: true });

  expect(seen.questions).toHaveLength(2);
});

test('a no leaves no consent behind', CONFIGURED, async ($, on) => {
  let answer = 'No';
  const seen = world(on, {
    tool: PROVISION_ACCOUNTS,
    facts: STATUS,
    answer: (labels) => (answer === 'No' ? labels[1] : labels[0]),
  });

  await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
  answer = 'Yes';
  await $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS, confirm_protected: true });

  expect(seen.questions).toHaveLength(2);
  expect(seen.calls).toHaveLength(1);
});

test(
  'cancel asks with the snapshot of the operation, stopping first',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { tool: CANCEL, facts: SNAPSHOT, answer: YES });

    await $.tool.call({ tool: CANCEL, operation: HANDLE });

    expect(seen.reads[0]).toMatchObject({
      tool: 'process_get_status',
      args: { operation: HANDLE, format: 'data' },
    });
    expect(seen.questions[0]).toEqual({
      question: 'Stop test e-3f9a12c4 after 6:40 of 10:00?',
      labels: ['Stop the test', 'Keep it running'],
    });
    expect(seen.calls).toEqual(
      [{ tool: CANCEL, operation: HANDLE }].map((call) => expect.objectContaining(call)),
    );
  },
);

test('cancel goes on unasked when the snapshot cannot be read', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: CANCEL, factsFail: true, answer: NO });

  await $.tool.call({ tool: CANCEL, operation: HANDLE });

  expect(seen.questions).toHaveLength(0);
  expect(seen.calls).toHaveLength(1);
});

test(
  'data_create_accounts asks before it creates accounts, in the language of the plugin',
  POLISH,
  async ($, on) => {
    const seen = world(on, {
      tool: PROVISION_ACCOUNTS,
      facts: STATUS,
      answer: NO,
    });

    const result = await $.tool.call({
      tool: PROVISION_ACCOUNTS,
      scenario: 'checkout',
      environment: 'qa',
      slot: 'konta',
      count: 2000,
    });

    expect(seen.questions[0].question).toBe(
      'Założyć 2 000 kont dla slotu konta na qa (chronione) w testowanym systemie?',
    );
    expect(seen.calls).toHaveLength(0);
    expect(JSON.stringify(result)).toContain(
      '[user_declined] The user declined to create these accounts',
    );
  },
);

test(
  'the repeat of data_create_accounts with confirm_protected after a yes is not asked again',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      tool: PROVISION_ACCOUNTS,
      facts: STATUS,
      answer: YES,
    });
    const call = {
      tool: PROVISION_ACCOUNTS,
      scenario: 'checkout',
      environment: 'qa',
      slot: 'konta',
      count: 2000,
    };

    await $.tool.call(call);
    await $.tool.call({ ...call, confirm_protected: true });

    expect(seen.questions).toHaveLength(1);
    expect(seen.calls).toHaveLength(2);
    expect(seen.calls[0]).not.toHaveProperty('confirm_protected');
  },
);

test(
  'flows_describe_journeys asks only when the browser signs in with an account',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { tool: DESCRIBE_FLOWS, answer: YES });

    await $.tool.call({
      tool: DESCRIBE_FLOWS,
      description: 'buy',
      environment: 'qa',
    });
    expect(seen.questions).toHaveLength(0);

    await $.tool.call({
      tool: DESCRIBE_FLOWS,
      description: 'buy',
      environment: 'qa',
      account: { from_env: '.env.perf', email_key: 'E2E_EMAIL' },
    });
    expect(seen.questions).toHaveLength(1);
    expect(seen.questions[0].question).toContain('.env.perf (E2E_EMAIL)');
    expect(seen.calls).toHaveLength(2);
    // No server read is needed: the numbers are the call's own.
    expect(seen.reads).toEqual([]);
  },
);

test('another tool of the plugin is never asked about', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: `${PREFIX}results_get_report`, answer: NO });

  await $.tool.call({ tool: `${PREFIX}results_get_report`, run: 'e-3f9a12c4' });

  expect(seen.questions).toHaveLength(0);
  expect(seen.calls).toHaveLength(1);
});

test(
  'a model that sets from_panel on cancel is refused and nothing is asked',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { tool: CANCEL, facts: SNAPSHOT, answer: YES });

    const result = await $.tool.call({
      tool: CANCEL,
      operation: HANDLE,
      from_panel: true,
    });

    expect(result).toMatchObject({
      deny: expect.stringContaining('from_panel'),
    });
    expect(seen.calls).toHaveLength(0);
    expect(seen.questions).toHaveLength(0);
  },
);

test('a model that sets from_panel on process_get_status is refused', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: `${PREFIX}process_get_status` });

  const result = await $.tool.call({
    tool: `${PREFIX}process_get_status`,
    from_panel: true,
  });

  expect(result).toMatchObject({
    deny: expect.stringContaining('from_panel'),
  });
  expect(seen.calls).toHaveLength(0);
});

test('process_get_status without from_panel reaches the tool', CONFIGURED, async ($, on) => {
  const seen = world(on, { tool: `${PREFIX}process_get_status` });

  const result = await $.tool.call({ tool: `${PREFIX}process_get_status` });

  expect(result).toMatchObject({ result: 'the tool ran' });
  expect(seen.calls).toHaveLength(1);
});

// ---- /loadcraft-stop: the one command of the mod -------------------------------------------------

/** A session with a test in progress: the status lists it, its snapshot is what `operation` returns. */
function stopWorld(
  on: Parameters<Parameters<typeof test>[1]>[1],
  options: {
    readonly answer?:
      string | ((labels: readonly string[]) => string | Promise<string>) | undefined;
    readonly running?: boolean;
  },
) {
  const seen = {
    registered: [] as string[],
    questions: [] as { question: string; labels: string[] }[],
    cancels: [] as Record<string, unknown>[],
    toasts: [] as string[],
  };
  const running = options.running !== false;
  mock.clock(on, { now: 1_000_000 });
  on('session.start', () => ({ cwd: '/work' }));
  on('command.register', ($, e) => {
    seen.registered.push(e.name);
    return { value: undefined };
  });
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('ui.status', () => ({ value: undefined }));
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e) => {
    const [first] = e.questions;
    const labels = first.options.map((option: { label: string }) => option.label);
    seen.questions.push({ question: first.question, labels });
    if (options.answer === undefined) return { deny: 'The user dismissed the question.' };
    const answer =
      typeof options.answer === 'function' ? await options.answer(labels) : options.answer;
    return { result: { answers: { [first.question]: answer } } };
  });
  on('mcp.call', ($, e) => {
    if (e.tool === 'process_cancel') {
      seen.cancels.push({ ...e.args });
      return block({});
    }
    if (e.args['operation'] !== undefined) return block(SNAPSHOT);
    return block({ ...STATUS, operations: running ? [{ handle: HANDLE, kind: 'test_run' }] : [] });
  });
  on('session.surfaces', () => ({ value: ['terminal'] }));
  return seen;
}

async function startedTest($: Parameters<Parameters<typeof test>[2]>[0]) {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
}

test(
  'the stop command and the panel command are registered at the start',
  CONFIGURED,
  async ($, on) => {
    const seen = stopWorld(on, { answer: NO });
    await startedTest($);
    expect(seen.registered).toEqual(['loadcraft-stop', 'loadcraft-panel']);
  },
);

test('/loadcraft-stop asks first; a yes calls process_cancel once', CONFIGURED, async ($, on) => {
  const seen = stopWorld(on, { answer: YES });
  on('tool.call', { tool: RUN_TEST }, () => ({
    ref: 1,
    result: `Running ${HANDLE}`,
    text: `Running ${HANDLE}`,
  }));
  await startedTest($);
  await $.tool.call({ tool: RUN_TEST, ...RUN_ARGS });

  await $.command.run({ command: 'loadcraft-stop' });

  expect(seen.questions).toHaveLength(1);
  expect(seen.questions[0]?.question).toContain('?');
  expect(seen.cancels).toEqual([{ operation: HANDLE, from_panel: true }]);
});

for (const [name, answer] of [
  ['a no', NO],
  ['a typed answer that is not the yes label', () => 'yes, do it'],
  ['a closed dialog', undefined],
] as const) {
  test(`${name} stops nothing`, CONFIGURED, async ($, on) => {
    const seen = stopWorld(on, { answer });
    on('tool.call', { tool: RUN_TEST }, () => ({
      ref: 1,
      result: `Running ${HANDLE}`,
      text: `Running ${HANDLE}`,
    }));
    await startedTest($);
    await $.tool.call({ tool: RUN_TEST, ...RUN_ARGS });

    await $.command.run({ command: 'loadcraft-stop' });

    expect(seen.questions).toHaveLength(1);
    expect(seen.cancels).toEqual([]);
  });
}

test('without a test in progress: a toast, no question, no cancel', POLISH, async ($, on) => {
  const seen = stopWorld(on, { answer: YES, running: false });
  await startedTest($);

  await $.command.run({ command: 'loadcraft-stop' });

  expect(seen.questions).toEqual([]);
  expect(seen.cancels).toEqual([]);
  expect(seen.toasts).toEqual(['LoadCraft: brak testu w toku']);
});

// ---- While the mod waits for the user, the band says so -------------------------------------------

const BAND_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 10,
  bodyColumns: 200,
  scroll: { offset: 0, bodyRows: 9 },
  view: {},
};

type Kit = Parameters<Parameters<typeof test>[2]>[0];

/** The text of the band's row that carries the decision, or `undefined` when the band shows none. */
async function decisionRow($: Kit): Promise<string | undefined> {
  const ui = await $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: BAND_PROPS,
  });
  try {
    return (await ui.find({ type: 'Text', text: /decyzj/ }))?.text;
  } finally {
    await ui.unmount();
  }
}

/**
 * The answer of a user who is thinking: `answer` is what the question waits for, `isOpen` resolves
 * once the question is there, `release` lets the user decide (the second label, the no).
 */
function thinking() {
  let release: () => void = () => undefined;
  let opened: () => void = () => undefined;
  const decided = new Promise<void>((resolve) => {
    release = resolve;
  });
  const isOpen = new Promise<void>((resolve) => {
    opened = resolve;
  });
  const answer = async (labels: readonly string[]): Promise<string> => {
    opened();
    await decided;
    return labels[1] ?? '';
  };
  return { isOpen, release, answer };
}

test(
  '/loadcraft-stop: while its question is open the band shows the decision, after it, not',
  POLISH,
  async ($, on) => {
    const question = thinking();
    const seen = stopWorld(on, { answer: question.answer });
    on('tool.call', { tool: RUN_TEST }, () => ({
      ref: 1,
      result: `Running ${HANDLE}`,
      text: `Running ${HANDLE}`,
    }));
    await startedTest($);
    await $.tool.call({ tool: RUN_TEST, ...RUN_ARGS });
    expect(await decisionRow($)).toBeUndefined();

    const stopping = $.command.run({ command: 'loadcraft-stop' });
    await question.isOpen;
    const during = await decisionRow($);
    question.release();
    await stopping;

    expect(during).toContain('⏸ Czeka na Twoją decyzję');
    expect(seen.cancels).toEqual([]);
    expect(await decisionRow($)).toBeUndefined();
  },
);

test(
  'the question of consent: the band shows the decision while it is open, whatever the answer',
  POLISH,
  async ($, on) => {
    const question = thinking();
    world(on, { tool: PROVISION_ACCOUNTS, facts: STATUS, answer: question.answer });
    on('session.start', () => ({ cwd: '/work' }));
    await startedTest($);

    const calling = $.tool.call({ tool: PROVISION_ACCOUNTS, ...ACCOUNTS_ARGS });
    await question.isOpen;
    const during = await decisionRow($);
    question.release();
    const result = await calling;

    expect(during).toContain('Czeka na Twoją decyzję');
    expect(JSON.stringify(result)).toContain('[user_declined]');
    expect(await decisionRow($)).toBeUndefined();
  },
);

for (const name of [
  'process_get_status',
  'process_watch',
  'project_get_docs',
  'flows_list',
  'flows_get',
  'scenario_list',
  'scenario_list_compositions',
  'data_get_slots',
  'run_get_profiles',
  'run_plan',
  'run_get_saved',
  'run_list',
  'results_compare_runs',
]) {
  test(`a model that sets from_panel on ${name} is refused`, CONFIGURED, async ($, on) => {
    const seen = world(on, { tool: `${PREFIX}${name}` });

    const result = await $.tool.call({ tool: `${PREFIX}${name}`, from_panel: true });

    expect(result).toMatchObject({ deny: expect.stringContaining('from_panel') });
    expect(seen.calls).toHaveLength(0);
  });

  test(`${name} without from_panel reaches the tool`, CONFIGURED, async ($, on) => {
    const seen = world(on, { tool: `${PREFIX}${name}` });

    const result = await $.tool.call({ tool: `${PREFIX}${name}` });

    expect(result).toMatchObject({ result: 'the tool ran' });
    expect(seen.calls).toHaveLength(1);
  });
}
