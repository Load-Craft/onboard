// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The cards of the facts of the project as Claude Code runs them: the environment (not checked, does
// not answer), the test data, the profile fields, flows on an older documentation. Each is a fact of
// the server read with the status and gone when the fact is; only ONE shows at a time, in the order of
// the fix; "Later" hides it for two hours; a button asks Claude with a fixed text and is never a
// consent; no toast, no panel that opens by itself.
import { expect, mock, test } from 'claude-code/testing';

const CANARY = 'CANARY-SECRET-7f3a';
const CONFIGURED = { options: { api_token: CANARY } };
const POLISH = { options: { api_token: CANARY, locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const RUN_TEST = `${PREFIX}run_start`;
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const POLL_MS = 5_000;
const START = 1_700_000_000_000;
const CHECKED_AT = new Date(START - 5 * 60_000).toISOString();

const BASE = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: PROJECT, name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 2, scenarios: 1, compositions: 1 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'run_start', hint: 'no_runs' },
};
const CHECKED = (envChecked?: unknown) => ({
  checks: envChecked === undefined ? {} : { envChecked },
});
const NEEDS_DATA = {
  next: {
    step: 'data_check_readiness',
    hint: 'needs_data',
    slots: [
      { slot: 'customer_email', label: 'customer email' },
      { slot: 'card_number', label: 'card number' },
    ],
  },
};
const FIELDS = { uncertainFields: ['auth.scheme', 'tenant'] };
const OLD_DOCS = { oldDocs: { flows: ['Cart', 'Checkout'], more: 1 } };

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

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

interface WorldOptions {
  readonly facts?: () => Record<string, unknown>;
  readonly snapshot?: () => Record<string, unknown>;
}

function world(on: Kit, options: WorldOptions = {}) {
  const seen = {
    prompts: [] as string[],
    toasts: [] as string[],
    opens: [] as string[],
    stored: [] as { key: string; value: unknown }[],
    reads: 0,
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
  on('store.set', ($, e) => {
    seen.stored.push({ key: e.key, value: e.value });
    return { value: undefined };
  });
  on('session.start', () => ({ cwd: '/work' }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text);
    return { text: e.text };
  });
  on('tool.call', { tool: RUN_TEST }, () => {
    const text = `Test started: ${HANDLE}`;
    return { ref: 1, result: text, text };
  });
  on('tool.call', { tool: `${PREFIX}project_get` }, () => ({ ref: 1, result: 'ok', text: 'ok' }));
  on('mcp.call', ($, e) => {
    seen.reads += 1;
    const body =
      e.args['operation'] !== undefined && options.snapshot !== undefined
        ? options.snapshot()
        : {
            ...BASE,
            ...(options.snapshot === undefined
              ? {}
              : { operations: [{ handle: HANDLE, kind: 'test_run', startedAt: BASE.asOf }] }),
            ...(options.facts?.() ?? {}),
          };
    return { value: { content: [{ type: 'text', text: JSON.stringify(body) }], isError: false } };
  });
  return seen;
}

async function ready($: Dollar, clock: ReturnType<typeof mock.clock>, surface = 'terminal') {
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

/** The status is read again, as it is after any call of a LoadCraft tool. */
async function reread($: Dollar, clock: ReturnType<typeof mock.clock>) {
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

const band = ($: Dollar, props: Partial<typeof BAND.props> = {}, surface = 'terminal') =>
  $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface });

test(
  'an environment nobody checked is a card with the check as its way out',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => ({ ...CHECKED() }) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(
      await ui.find({ type: 'Text', text: /The environment has not been checked/ }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /qa/ })).toBeDefined();
    expect(
      await ui.find({
        type: 'Text',
        text: /No test can run on an environment that does not answer/,
      }),
    ).toBeDefined();

    await ui.press({ key: 'component-check' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('project_check_env');
    expect(seen.prompts[0]).toContain('only after the user agrees');
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.prompts[0]).not.toContain('qa');
    expect(seen.opens).toEqual([]);
    expect(await ui.find({ key: 'component-check' })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'a server that does not tell the result of the check gives no card for it',
  CONFIGURED,
  async ($, on) => {
    world(on, { facts: () => ({}) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /The environment/ })).toBeUndefined();
    expect(await ui.find({ key: 'component-check' })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'an environment that does not answer: a failure with the time and the note, two questions, the card goes when it answers',
  POLISH,
  async ($, on) => {
    let facts: Record<string, unknown> = CHECKED({
      ok: false,
      at: CHECKED_AT,
      note: 'Adres API nie odpowiedział poprawnie.',
    });
    const seen = world(on, { facts: () => facts });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Środowisko nie odpowiada/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /sprawdzone 5 min temu/ })).toBeDefined();
    expect(
      await ui.find({ type: 'Text', text: /Adres API nie odpowiedział poprawnie/ }),
    ).toBeDefined();

    await ui.press({ key: 'component-why' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('project_get_envs');
    expect(seen.prompts[0]).toContain('not consent');
    expect(await ui.find({ key: 'component-why' })).toBeUndefined();

    // Checked again, it answers: nothing is left to show.
    facts = CHECKED({ ok: true, at: new Date(START).toISOString() });
    await reread($, clock);
    expect(await ui.find({ key: 'component-check' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /Środowisko/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'a check that answered, or could not settle, is no card; nor is a project without an environment',
  CONFIGURED,
  async ($, on) => {
    let facts: Record<string, unknown> = CHECKED({ ok: true, at: CHECKED_AT });
    world(on, { facts: () => facts });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    expect(await ui.find({ type: 'Text', text: /The environment/ })).toBeUndefined();

    facts = CHECKED({ ok: null, at: CHECKED_AT });
    await reread($, clock);
    expect(await ui.find({ type: 'Text', text: /The environment/ })).toBeUndefined();

    facts = { ...CHECKED(), environments: [] };
    await reread($, clock);
    expect(await ui.find({ type: 'Text', text: /The environment/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'no test data: the slots by label, a question that prepares nothing',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({ ...CHECKED({ ok: true, at: CHECKED_AT }), ...NEEDS_DATA }),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /No test data/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /2 slots/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /customer email/ })).toBeDefined();

    await ui.press({ key: 'component-prepare' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('data_check_readiness');
    expect(seen.prompts[0]).toContain('with its own consent');
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.prompts[0]).not.toContain('customer');
    await ui.unmount();
  },
);

test('the card of the data goes when the next step moves on', CONFIGURED, async ($, on) => {
  let facts: Record<string, unknown> = { ...CHECKED({ ok: true, at: CHECKED_AT }), ...NEEDS_DATA };
  world(on, { facts: () => facts });
  const clock = mock.clock(on, { now: START });
  await ready($, clock);
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /No test data/ })).toBeDefined();

  facts = { ...CHECKED({ ok: true, at: CHECKED_AT }) };
  await reread($, clock);

  expect(await ui.find({ type: 'Text', text: /No test data/ })).toBeUndefined();
  await ui.unmount();
});

test(
  'all four wait: one card at a time, in the order of the fix, the rest counted',
  POLISH,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({ ...CHECKED(), ...NEEDS_DATA, ...FIELDS, ...OLD_DOCS }),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    const titles = [
      /Środowisko nie zostało sprawdzone/,
      /Brak danych testowych/,
      /Pola profilu do potwierdzenia/,
      /Flowy na starszej dokumentacji API/,
    ];
    const buttons = [
      'component-check',
      'component-prepare',
      'component-fields',
      'component-preview',
    ];
    for (const [index, title] of titles.entries()) {
      expect(await ui.find({ type: 'Text', text: title }), `title ${String(index)}`).toBeDefined();
      for (const other of titles.filter((_, at) => at !== index)) {
        expect(await ui.find({ type: 'Text', text: other })).toBeUndefined();
      }
      const left = 3 - index;
      if (left > 0) {
        expect(
          await ui.find({
            type: 'Text',
            text: new RegExp(`jeszcze ${String(left)} do poprawy w projekcie`),
          }),
        ).toBeDefined();
      }
      // It is no queue to walk: nothing says 1/4.
      expect(await ui.find({ type: 'Text', text: /1\/4/ })).toBeUndefined();
      await ui.press({ key: buttons[index] ?? '' });
      await clock.settle();
    }
    expect(seen.prompts).toHaveLength(4);
    expect(await ui.find({ type: 'Text', text: /do poprawy w projekcie/ })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  '"Later" hides the card and lets the next one show; nothing is closed for good',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => ({ ...CHECKED(), ...NEEDS_DATA }) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);
    expect(
      await ui.find({ type: 'Text', text: /The environment has not been checked/ }),
    ).toBeDefined();

    await ui.press({ key: 'component-later' });
    await clock.settle();
    expect(
      await ui.find({ type: 'Text', text: /The environment has not been checked/ }),
    ).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /No test data/ })).toBeDefined();
    // Nothing was closed for good and nothing was asked.
    expect(seen.stored).toEqual([]);
    expect(seen.prompts).toEqual([]);

    // The time it comes back at is the deck's own (mod/test/projectCards.spec.ts): the kit's clock cannot
    // jump two hours without every poll in between.
    await ui.unmount();
  },
);

test(
  'a test that runs is in front; the card of the environment waits behind it',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({ ...CHECKED() }),
      snapshot: () => ({
        operation: HANDLE,
        kind: 'test_run',
        phase: 'running',
        elapsed_s: 60,
        planned_s: 600,
        load_elapsed_s: 55,
        live: { rps: 340, p95_ms: 410, error_pct: 0 },
      }),
    });
    const clock = mock.clock(on, { now: START });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await $.tool.call({ tool: `${PREFIX}project_get` });
    await clock.settle();
    await $.tool.call({ tool: RUN_TEST });
    await clock.settle();
    await clock.advance(POLL_MS);
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Test running/ })).toBeDefined();
    expect(
      await ui.find({ type: 'Text', text: /The environment has not been checked/ }),
    ).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeDefined();
    expect(seen.toasts).toEqual([]);
    await ui.unmount();
  },
);

test(
  'no toast and no panel of its own accord, on a collapsed band and on VS Code',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({ ...CHECKED(), ...NEEDS_DATA, ...FIELDS, ...OLD_DOCS }),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const collapsed = await band($, { isCollapsed: true });
    await collapsed.unmount();
    const vscode = await $.ui.mount({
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
      surface: 'vscode',
    });
    // The list of the panel names the one card that is its turn.
    expect(
      await vscode.find({ type: 'Text', text: /The environment has not been checked/ }),
    ).toBeDefined();
    expect(await vscode.find({ type: 'Text', text: /No test data/ })).toBeUndefined();
    await vscode.unmount();

    expect(seen.toasts).toEqual([]);
    expect(seen.opens).toEqual([]);
  },
);

test(
  'a narrow bar draws the card in one row that names it; "more" opens it',
  CONFIGURED,
  async ($, on) => {
    world(on, { facts: () => ({ ...CHECKED({ ok: true, at: CHECKED_AT }), ...NEEDS_DATA }) });
    const clock = mock.clock(on, { now: START });
    await ready($, clock, 'desktop');
    const narrow = await band($, { bodyColumns: 40 }, 'desktop');

    expect(await narrow.find({ type: 'Text', text: /No test data/ })).toBeDefined();
    expect(await narrow.find({ key: 'component-prepare' })).toBeUndefined();
    await narrow.press({ key: 'component-@more' });
    await clock.settle();
    expect(await narrow.find({ key: 'component-prepare' })).toBeDefined();
    await narrow.unmount();
  },
);

test(
  'no secret reaches the card or the question: names of the environment, notes, labels',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, {
      facts: () => ({
        ...CHECKED({ ok: false, at: CHECKED_AT, note: `refused, token=${CANARY}` }),
        next: {
          step: 'data_check_readiness',
          hint: 'needs_data',
          slots: [{ slot: 's', label: `password: ${CANARY}` }],
        },
      }),
    });
    const clock = mock.clock(on, { now: START });
    await ready($, clock);
    const ui = await band($);

    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain(CANARY);
    await ui.press({ key: 'component-why' });
    await clock.settle();
    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain(CANARY);
    await ui.press({ key: 'component-prepare' });
    await clock.settle();
    expect(JSON.stringify(seen.prompts)).not.toContain(CANARY);
    expect(JSON.stringify(seen.stored)).not.toContain(CANARY);
    expect(JSON.stringify(seen.toasts)).not.toContain(CANARY);
    await ui.unmount();
  },
);
