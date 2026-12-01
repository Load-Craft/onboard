// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The life of a self-check as one card above the prompt: it runs, the AI repairs a step round after
// round (the same card changes, a second one never joins), it passes (a success that goes after two
// minutes) or does not (a failure that stays with the reason, the question to Claude and the way to the
// Run tab). The view is what the server wrote into the state file, read with the bars every two
// seconds; nothing else is read for it.
import { expect, mock, test } from 'claude-code/testing';

const CANARY = 'CANARY-SECRET-7f3a';
const CONFIGURED = { options: { api_token: CANARY } };
const PREFIX = 'mcp__plugin_loadcraft_lc__';
const CHECK = `${PREFIX}scenario_check_self`;
const START = '2026-11-24T10:00:00.000Z';
const RUN = '5d0c2a7e-9b13-4f68-a1d4-8e3b7c6f0a29';
const POLL = 2_000;

const BAR = {
  key: 'self_check:sc-0123456789ab',
  call: 'scenario_check_self:1:1',
  tool: 'scenario_check_self',
  handle: 'self_check:sc-0123456789ab',
  kind: 'self_check',
  stage: 'self-check · checkout',
  startedAt: START,
  updatedAt: START,
  open: true,
};

const BAND = {
  plugin: 'loadcraft',
  surface: 'terminal',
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

const NARROW = { ...BAND, props: { ...BAND.props, bodyColumns: 40 } } as const;

type Kit = Parameters<Parameters<typeof test>[2]>[1];

interface Round {
  readonly status: string;
  readonly run: number;
  readonly repairs?: readonly {
    round: number;
    outcome: string;
    text: string;
  }[];
  readonly message?: string;
  readonly stepName?: string;
  readonly savedAt?: string;
}

/** The view of one scenario the way the server writes it. */
function view(round: Round, savedAt: string) {
  const failedNow = ['repairing', 'failed'].includes(round.status);
  return {
    key: 'sc-0123456789ab',
    savedAt: round.savedAt ?? savedAt,
    environment: 'qa',
    scenarios: [
      {
        id: 's-1',
        name: 'checkout',
        status: round.status,
        version: 1,
        run: round.run,
        steps: [
          {
            name: 'login',
            method: 'POST',
            path: '/login',
            result: 'ok',
            http: [200],
          },
          {
            name: round.stepName ?? 'pay',
            method: 'POST',
            path: '/pay',
            result: failedNow ? 'failed' : 'ok',
            ...(failedNow ? { http: [403] } : {}),
          },
        ],
        moreSteps: 0,
        ...(failedNow
          ? {
              failure: {
                step: round.stepName ?? 'pay',
                http: 403,
                message: round.message ?? 'HTTP 403',
              },
            }
          : {}),
        runs: [
          {
            run: round.run,
            version: 1,
            executionId: RUN,
            verdict: failedNow ? 'failed' : 'ok',
            results: [],
          },
        ],
        repairs: round.repairs ?? [],
        repairLimit: 2,
      },
    ],
  };
}

const answer = (data: unknown) => ({
  value: {
    content: [{ type: 'text', text: JSON.stringify(data) }],
    isError: false,
  },
});

const REPAIRED = (round: number) => ({
  round,
  outcome: 'repaired',
  text: 'Changed the request.',
});

function world(on: Kit) {
  const seen = {
    elapsed: 0,
    prompts: [] as string[],
    toasts: [] as string[],
    opens: [] as string[],
    writes: [] as string[],
    reads: 0,
    current: undefined as Round | undefined,
    released: false,
    unplaced: false,
    release: (() => undefined) as () => void,
  };
  on('session.start', () => ({ cwd: '/work' }));
  on('session.surfaces', () => ({ value: ['terminal'] }));
  on('command.register', () => ({ value: undefined }));
  on('ui.open', ($, e) => {
    seen.opens.push(e.id);
    return { value: seen.unplaced ? { isPlaced: false, reason: 'narrow' } : { isPlaced: true } };
  });
  on('ui.toast', ($, e, next) => {
    seen.toasts.push(e.text);
    return next(e);
  });
  on('ui.status', () => ({ value: undefined }));
  on('store.get', () => ({ value: undefined }));
  on('store.set', ($, e) => {
    seen.writes.push(JSON.stringify(e.value));
    return { value: undefined };
  });
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text);
    return { text: e.text };
  });
  // The check call stays open until the test lets it go: the bars are read while a call waits.
  on('tool.call', async () => {
    await new Promise<void>((resolve) => {
      seen.release = () => {
        seen.released = true;
        resolve();
      };
    });
    return { ref: 1, result: 'done', text: 'done' };
  });
  on('mcp.call', ($, e) => {
    if (e.args['progress'] === true) {
      seen.reads += 1;
      const round = seen.current;
      const at = new Date(Date.parse(START) + seen.elapsed).toISOString();
      return answer({
        progress: seen.released ? [] : [BAR],
        ended: [],
        asOf: at,
        ...(round === undefined ? {} : { selfCheck: view(round, at) }),
      });
    }
    return { deny: 'not part of this test' };
  });
  return seen;
}

/** Starts the mod with a check call that stays open, so that the bars are read every two seconds. */
async function start(on: Kit) {
  const clock = mock.clock(on, { now: Date.parse(START) });
  const seen = world(on);
  /** Time goes on by `ms`, the reads that fall in it are answered, and the mod has settled. */
  const pass = async (ms: number) => {
    seen.elapsed += ms;
    await clock.advance(ms);
    await clock.settle();
  };
  return { clock, seen, pass };
}

test(
  'run, repair round 1, run again, repair round 2, passed: one card changes in place and goes after two minutes',
  CONFIGURED,
  async ($, on) => {
    const { seen, pass } = await start(on);
    await $.session.start({
      surface: 'terminal',
      isInteractive: true,
      cwd: '/work',
    });
    const called = $.tool.call({
      tool: CHECK,
      tool_use_id: 'toolu_check_life',
    });
    const ui = await $.ui.mount(BAND);
    const step = async (round: Round) => {
      seen.current = round;
      await pass(POLL);
    };

    await step({ status: 'running', run: 1 });
    expect(await ui.find({ type: 'Text', text: /Self-check: checkout/ })).toBeDefined();
    expect(
      await ui.find({
        type: 'Text',
        text: /Run in progress: compiling, then the requests/,
      }),
    ).toBeDefined();
    expect(await ui.find({ key: 'component-hide' })).toBeDefined();
    expect(await ui.find({ key: 'component-show' })).toBeDefined();
    expect(await ui.find({ key: 'component-step' })).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();

    await step({ status: 'repairing', run: 1 });
    expect(await ui.find({ type: 'Text', text: /AI repair, round 1 of 2/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Step 2 failed \(403\) — pay/ })).toBeDefined();
    expect(await ui.find({ key: 'component-step' })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();

    await step({ status: 'running', run: 2, repairs: [REPAIRED(1)] });
    expect(
      await ui.find({
        type: 'Text',
        text: /Run in progress|Attempt 2 from step 1/,
      }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /AI repair, round/ })).toBeUndefined();

    await step({ status: 'repairing', run: 2, repairs: [REPAIRED(1)] });
    expect(await ui.find({ type: 'Text', text: /AI repair, round 2 of 2/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();

    await step({
      status: 'passed_after_repair',
      run: 3,
      repairs: [REPAIRED(1), REPAIRED(2)],
    });
    expect(await ui.find({ type: 'Text', text: /Passed after the AI repair/ })).toBeDefined();
    expect(await ui.find({ key: 'component-close' })).toBeDefined();
    expect(await ui.find({ key: 'component-step' })).toBeUndefined();
    expect(await ui.find({ key: 'component-next' })).toBeUndefined();
    // A pass is not a notice to a collapsed bar; nothing was written to Claude.
    expect(seen.prompts).toEqual([]);

    // The call is over and nothing reads the server any more: the pass goes by its own time.
    seen.release();
    await called;
    const reads = seen.reads;
    await pass(130_000);
    expect(await ui.find({ type: 'Text', text: /Self-check: checkout/ })).toBeUndefined();
    // Only the bars were read for all of it.
    expect(reads).toBeGreaterThanOrEqual(5);
    await ui.unmount();
  },
);

test(
  'a check that does not pass stays with the reason; the question is one fixed prompt; the details open the Run tab',
  CONFIGURED,
  async ($, on) => {
    const { clock, seen, pass } = await start(on);
    await $.session.start({
      surface: 'terminal',
      isInteractive: true,
      cwd: '/work',
    });
    const called = $.tool.call({
      tool: CHECK,
      tool_use_id: 'toolu_check_fail',
    });
    const ui = await $.ui.mount(BAND);
    const step = async (round: Round) => {
      seen.current = round;
      await pass(POLL);
    };
    await step({ status: 'repairing', run: 1 });
    await step({
      status: 'failed',
      run: 3,
      repairs: [REPAIRED(1), REPAIRED(2)],
      stepName: `pay token=${CANARY}`,
      message: `HTTP 403 Forbidden password=${CANARY}`,
    });

    expect(
      await ui.find({
        type: 'Text',
        text: /Self-check did not pass — checkout/,
      }),
    ).toBeDefined();
    expect(
      await ui.find({
        type: 'Text',
        text: /Did not pass after the AI repair \(rounds: 2\)/,
      }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Step 2 failed \(403\)/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /HTTP 403 Forbidden/ })).toBeDefined();
    // The repair is over: its card is the failure, not a second card.
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();
    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain(CANARY);
    expect(seen.writes.join('')).not.toContain(CANARY);

    // Time passes with the call over: the failure stays (it is not a notice that runs out).
    seen.release();
    await called;
    await pass(130_000);
    expect(await ui.find({ type: 'Text', text: /Self-check did not pass/ })).toBeDefined();

    await ui.press({ key: 'component-show' });
    await clock.settle();
    expect(seen.opens).toContain('loadcraft');
    expect(await ui.find({ type: 'Text', text: /Self-check did not pass/ })).toBeDefined();

    await ui.press({ key: 'component-next' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    const prompt = seen.prompts[0] ?? '';
    expect(prompt).toContain('"e-5d0c2a7e"');
    expect(prompt).toContain('results_get_traces');
    expect(prompt).toContain('not consent');
    expect(prompt).not.toContain('Forbidden');
    expect(prompt).not.toContain('pay');
    expect(await ui.find({ type: 'Text', text: /Self-check did not pass/ })).toBeUndefined();

    await ui.unmount();
  },
);

test(
  'a failed check also goes to a toast when the band is collapsed, once; a run and a pass do not',
  CONFIGURED,
  async ($, on) => {
    const { seen, pass } = await start(on);
    await $.session.start({
      surface: 'terminal',
      isInteractive: true,
      cwd: '/work',
    });
    const called = $.tool.call({
      tool: CHECK,
      tool_use_id: 'toolu_check_toast',
    });
    const ui = await $.ui.mount({
      ...BAND,
      props: { ...BAND.props, isCollapsed: true },
    });
    for (const round of [
      { status: 'running', run: 1 },
      { status: 'repairing', run: 1 },
    ]) {
      seen.current = round;
      await pass(POLL);
    }
    expect(seen.toasts).toEqual([]);
    seen.current = { status: 'failed', run: 2, repairs: [REPAIRED(1)] };
    for (let i = 0; i < 3; i += 1) await pass(POLL);
    expect(seen.toasts.filter((text) => /Self-check did not pass/.test(text))).toHaveLength(1);
    await ui.unmount();
    seen.release();
    await called;
  },
);

test(
  'in a narrow bar the card is one row that names the step; "more" opens it',
  CONFIGURED,
  async ($, on) => {
    const { clock, seen, pass } = await start(on);
    await $.session.start({
      surface: 'terminal',
      isInteractive: true,
      cwd: '/work',
    });
    const called = $.tool.call({
      tool: CHECK,
      tool_use_id: 'toolu_check_narrow',
    });
    const ui = await $.ui.mount(NARROW);
    seen.current = { status: 'repairing', run: 1 };
    await pass(POLL);
    expect(await ui.find({ type: 'Text', text: /Self-check.*step 2/ })).toBeDefined();
    expect(await ui.find({ key: 'component-step' })).toBeUndefined();
    await ui.press({ key: 'component-@more' });
    await clock.settle();
    expect(await ui.find({ key: 'component-step' })).toBeDefined();
    await ui.unmount();
    seen.release();
    await called;
  },
);

test(
  'where the panel cannot be drawn the details are not lost: a toast says how, the card stays',
  CONFIGURED,
  async ($, on) => {
    const { clock, seen, pass } = await start(on);
    seen.unplaced = true;
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    const called = $.tool.call({ tool: CHECK, tool_use_id: 'toolu_check_unplaced' });
    const ui = await $.ui.mount(BAND);
    seen.current = { status: 'failed', run: 2, message: 'HTTP 500' };
    await pass(POLL);
    seen.release();
    await called;

    await ui.press({ key: 'component-show' });
    await clock.settle();

    expect(seen.toasts.some((text) => text.includes('/loadcraft-panel'))).toBe(true);
    expect(await ui.find({ type: 'Text', text: /Self-check did not pass/ })).toBeDefined();
    await ui.unmount();
  },
);

test('an old view the server would no longer give is no card', CONFIGURED, async ($, on) => {
  const { seen, pass } = await start(on);
  await $.session.start({
    surface: 'terminal',
    isInteractive: true,
    cwd: '/work',
  });
  const called = $.tool.call({ tool: CHECK, tool_use_id: 'toolu_check_old' });
  const ui = await $.ui.mount(BAND);
  seen.current = {
    status: 'running',
    run: 1,
    savedAt: new Date(Date.parse(START) - 20 * 60_000).toISOString(),
  };
  await pass(POLL);
  expect(await ui.find({ type: 'Text', text: /Self-check: checkout/ })).toBeUndefined();
  await ui.unmount();
  seen.release();
  await called;
});
