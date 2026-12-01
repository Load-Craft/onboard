// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// The cards above the prompt as Claude Code runs them, on the card component (mod/src/card): made
// from what the mod reads anyway (the status, the poll of the operation, one read of the report of a
// test that completed), one in front at a time, their buttons do harmless things only, a card that was
// closed or acted on does not come back, and where the band is not drawn (VS Code, a collapsed band)
// the title goes to a toast and the panel lists it.
import { expect, mock, test } from 'claude-code/testing';

// The manifest's userConfig has a required token without a default; a load without it fails.
// The value is a test sentinel, never a real token.
const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const PREFIX = 'mcp__plugin_loadcraft_lc__';
const RUN_TEST = `${PREFIX}run_start`;
const PROJECT = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';
const POLL_MS = 5_000;

const BASE = {
  asOf: '2026-11-22T11:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: PROJECT, name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [{ name: 'qa', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 2, scenarios: 0, compositions: 0 },
  recentRuns: [],
  moreRuns: 0,
  operations: [],
  next: { step: 'scenario_suggest_split', hint: 'no_compositions' },
};
const OLD_DOCS = { oldDocs: { flows: ['Cart', 'Checkout'], more: 1 } };
const FIELDS = { uncertainFields: ['auth.scheme', 'tenant'] };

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

const PANE = {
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
} as const;

type Kit = Parameters<Parameters<typeof test>[2]>[1];
type Dollar = Parameters<Parameters<typeof test>[2]>[0];

interface WorldOptions {
  /** What the server adds to the status now; a function, so that a test changes it between reads. */
  readonly facts?: () => Record<string, unknown>;
  /** The snapshot the poll reads for the operation, when a test is followed. */
  readonly snapshot?: () => Record<string, unknown>;
  /** What the store holds, by key. */
  readonly stored?: Readonly<Record<string, unknown>>;
  /** `ui.open` says the panel cannot be drawn (a narrow terminal). */
  readonly unplaced?: boolean;
  /** What the read of a report answers (`result: report`); absent: an error result. */
  readonly report?: () => Record<string, unknown> | undefined;
}

function world(on: Kit, options: WorldOptions = {}) {
  const seen = {
    prompts: [] as string[],
    toasts: [] as string[],
    opens: [] as { id: string; focus?: unknown }[],
    stored: [] as { key: string; value: unknown }[],
    reports: [] as unknown[],
  };
  on('command.register', () => ({ value: undefined }));
  on('ui.open', ($, e) => {
    seen.opens.push({ id: e.id, ...(e.focus === undefined ? {} : { focus: e.focus }) });
    return {
      value: options.unplaced === true ? { isPlaced: false, reason: 'narrow' } : { isPlaced: true },
    };
  });
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('ui.status', () => ({ value: undefined }));
  on('store.get', ($, e) => ({ value: options.stored?.[e.key] }));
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
    if (e.args['result'] !== undefined) {
      seen.reports.push(e.args);
      const answer = options.report?.();
      return answer === undefined
        ? {
            value: {
              content: [{ type: 'text', text: '[run_in_progress] not yet' }],
              isError: true,
            },
          }
        : { value: { content: [{ type: 'text', text: JSON.stringify(answer) }], isError: false } };
    }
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

/** The mod has read the status: a LoadCraft tool was called and the read after it finished. */
async function ready($: Dollar, clock: ReturnType<typeof mock.clock>, surface = 'terminal') {
  await $.session.start({ surface, isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();
}

const band = ($: Dollar, props: Partial<typeof BAND.props> = {}, surface = 'terminal') =>
  $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface });

test(
  'flows on an older documentation make one card with its buttons',
  CONFIGURED,
  async ($, on) => {
    world(on, { facts: () => OLD_DOCS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);

    const ui = await band($);

    expect(
      await ui.find({ type: 'Text', text: /Flows on an older API documentation/ }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /3 flows/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Cart/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /and 1 more/ })).toBeDefined();
    expect(await ui.find({ key: 'component-preview' })).toBeDefined();
    expect(await ui.find({ key: 'component-later' })).toBeDefined();
    // The step row is still there beneath it.
    expect(await ui.find({ type: 'Text', text: /LoadCraft · shop/ })).toBeDefined();
    await ui.unmount();
  },
);

test(
  'the preview of the migration goes to the chat as a question, saves nothing, and the card is gone for good',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => OLD_DOCS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);
    const ui = await band($);

    await ui.press({ key: 'component-preview' });
    await clock.settle();

    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('flows_migrate_docs');
    expect(seen.prompts[0]).toContain('preview: true');
    expect(seen.prompts[0]).toContain('not consent');
    expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
    // The same facts read again do not bring it back, and the key is kept for the next session.
    await $.tool.call({ tool: `${PREFIX}project_get` });
    await clock.settle();
    expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
    expect(JSON.stringify(seen.stored)).toMatch(/cardsClosed.*docs:/);
    await ui.unmount();
  },
);

test('a card the user closed in an earlier session does not show', CONFIGURED, async ($, on) => {
  // The key the store holds is the one of this very list of flows (pinned in mod/test/cardSpecs.spec.ts).
  world(on, { facts: () => OLD_DOCS, stored: { cardsClosed: ['docs:a2d86ae6'] } });
  const clock = mock.clock(on, { now: 1_000 });
  await ready($, clock);

  const ui = await band($);

  expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
  expect(await ui.find({ type: 'Text', text: /LoadCraft · shop/ })).toBeDefined();
  await ui.unmount();
});

test('the card goes when the fact is gone', CONFIGURED, async ($, on) => {
  let facts: Record<string, unknown> = OLD_DOCS;
  world(on, { facts: () => facts });
  const clock = mock.clock(on, { now: 1_000 });
  await ready($, clock);
  const ui = await band($);
  expect(await ui.find({ key: 'component-preview' })).toBeDefined();

  facts = {};
  await $.tool.call({ tool: `${PREFIX}project_get` });
  await clock.settle();

  expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
  await ui.unmount();
});

test(
  'one card of the project at a time: the first in the order of the fix, the rest counted, the next comes when it is put off',
  POLISH,
  async ($, on) => {
    const seen = world(on, { facts: () => ({ ...OLD_DOCS, ...FIELDS }) });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);
    const ui = await band($);

    // The fields come before the old documentation; the other one waits and is counted.
    expect(await ui.find({ type: 'Text', text: /Pola profilu do potwierdzenia/ })).toBeDefined();
    expect(
      await ui.find({ type: 'Text', text: /Flowy na starszej dokumentacji API/ }),
    ).toBeUndefined();
    expect(await ui.find({ type: 'Text', text: /jeszcze 1 do poprawy w projekcie/ })).toBeDefined();
    // It is no queue of two to walk: there is nothing to walk to.
    expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeUndefined();

    // "Później" hides it for two hours (nothing is closed for good) and lets the next one show.
    await ui.press({ key: 'component-later' });
    await clock.settle();
    expect(await ui.find({ type: 'Text', text: /Pola profilu do potwierdzenia/ })).toBeUndefined();
    expect(
      await ui.find({ type: 'Text', text: /Flowy na starszej dokumentacji API/ }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /3 flowy/ })).toBeDefined();
    expect(seen.stored).toEqual([]);

    // The two hours are the deck's own (mod/test/projectCards.spec.ts): the kit's clock cannot jump them.
    await ui.unmount();
  },
);

test(
  'the profile card asks Claude to go through the fields (a question, not a consent) and closes',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => FIELDS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);
    const ui = await band($);
    expect(
      await ui.find({ type: 'Text', text: /The analysis doubted these fields:/ }),
    ).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /auth\.scheme/ })).toBeDefined();

    await ui.press({ key: 'component-fields' });
    await clock.settle();

    expect(seen.opens).toEqual([]);
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('project_get');
    expect(seen.prompts[0]).toContain('project_set_profile');
    expect(seen.prompts[0]).toContain('not consent');
    // The prompt names no field and no value.
    expect(seen.prompts[0]).not.toContain('auth.scheme');
    expect(await ui.find({ key: 'component-fields' })).toBeUndefined();
    expect(JSON.stringify(seen.stored)).toMatch(/cardsClosed.*profile:/);
    await ui.unmount();
  },
);

test(
  'closing merges with what another session kept, and loses nothing',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => OLD_DOCS, stored: { cardsClosed: ['older'] } });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);
    const ui = await band($);

    await ui.press({ key: 'component-preview' });
    await clock.settle();

    const written = seen.stored.filter((item) => item.key === 'cardsClosed').at(-1)?.value;
    expect(written).toEqual(['older', 'docs:a2d86ae6']);
    await ui.unmount();
  },
);

/** A test followed by the poll until `phase` says it ended. */
async function finished(
  $: Dollar,
  clock: ReturnType<typeof mock.clock>,
  end: () => void,
): Promise<void> {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await $.tool.call({ tool: RUN_TEST });
  await clock.settle();
  await clock.advance(POLL_MS);
  end();
  await clock.advance(POLL_MS * 2);
  await clock.advance(1_000);
}

const VERDICT = (state: string, thresholds: unknown[] = []) => ({
  verdict: { state, reasons: [] },
  thresholds,
  run: { durationS: 600 },
  requests: { total: 770_400, perSecond: 1284 },
  latency: { p50: 120, p95: 412, p99: 800 },
  errors: [],
  endpoints: [],
});

test(
  'a failed test is a card with the reason (masked), until it is closed',
  CONFIGURED,
  async ($, on) => {
    let phase = 'running';
    const seen = world(on, {
      snapshot: () => ({
        operation: HANDLE,
        kind: 'test_run',
        phase,
        elapsed_s: 60,
        ...(phase === 'failed'
          ? { reason: 'Gradle build failed: boom Authorization: Bearer CANARY-SECRET-7f3a' }
          : {}),
      }),
    });
    const clock = mock.clock(on, { now: 1_000 });
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
    await $.tool.call({ tool: RUN_TEST });
    await clock.settle();
    await clock.advance(POLL_MS);
    const ui = await band($);
    expect(await ui.find({ key: 'component-ask' })).toBeUndefined();

    phase = 'failed';
    await clock.advance(POLL_MS * 2);

    expect(await ui.find({ type: 'Text', text: /Test failed/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /Gradle build failed: boom/ })).toBeDefined();
    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain('CANARY');
    expect(await ui.find({ key: 'component-close' })).toBeDefined();
    // A failure reads no report, and does not open the panel: the card is where it is told.
    expect(seen.reports).toEqual([]);
    expect(seen.opens).toEqual([]);

    await ui.press({ key: 'component-ask' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain(JSON.stringify(HANDLE));
    expect(seen.prompts[0]).toContain('process_get_status');
    expect(await ui.find({ key: 'component-ask' })).toBeUndefined();
    await ui.unmount();
  },
);

test(
  'a test that completed reads its report once and shows the SLA verdict; the buttons ask Claude',
  CONFIGURED,
  async ($, on) => {
    let phase = 'running';
    const seen = world(on, {
      snapshot: () => ({
        operation: HANDLE,
        kind: 'test_run',
        phase,
        elapsed_s: 640,
        load_elapsed_s: 600,
        planned_s: 600,
        live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
      }),
      report: () =>
        VERDICT('sla_passed', [
          { kind: 'percentile', percentile: 95, unit: 'ms', value: 412, limit: 500, pass: true },
        ]),
    });
    const clock = mock.clock(on, { now: 1_000 });
    await finished($, clock, () => {
      phase = 'completed';
    });
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /SLA met/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /thresholds 1 of 1 ✓/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /e-3f9a12c4/ })).toBeDefined();
    // One read of the report for one test, by its run, as data and from the panel.
    expect(seen.reports).toEqual([
      {
        format: 'data',
        from_panel: true,
        result: { kind: 'report', id: '3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42' },
      },
    ]);
    await clock.advance(POLL_MS * 4);
    expect(seen.reports).toHaveLength(1);
    // Neither the start, nor the end of the test opened the panel.
    expect(seen.opens).toEqual([]);

    // Report: a fixed question to Claude; the card closes, nothing opens.
    const before = seen.opens.length;
    await ui.press({ key: 'component-report' });
    await clock.settle();
    expect(seen.prompts).toHaveLength(1);
    expect(seen.prompts[0]).toContain('results_get_report with run_id "e-3f9a12c4"');
    expect(seen.prompts[0]).toContain('not consent');
    expect(seen.opens.slice(before)).toEqual([]);
    expect(await ui.find({ key: 'component-report' })).toBeUndefined();
    await ui.unmount();
  },
);

test('SLA not met: the unmet thresholds and "Ask Claude" first', CONFIGURED, async ($, on) => {
  let phase = 'running';
  const seen = world(on, {
    snapshot: () => ({ operation: HANDLE, kind: 'test_run', phase, elapsed_s: 640 }),
    report: () =>
      VERDICT('sla_failed', [
        { kind: 'percentile', percentile: 95, unit: 'ms', value: 912, limit: 500, pass: false },
      ]),
  });
  const clock = mock.clock(on, { now: 1_000 });
  await finished($, clock, () => {
    phase = 'completed';
  });
  const ui = await band($);

  expect(await ui.find({ type: 'Text', text: /SLA not met/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /912 ms/ })).toBeDefined();
  await ui.press({ key: 'component-ask' });
  await clock.settle();
  expect(seen.prompts[0]).toContain('did not meet its thresholds');
  await ui.unmount();
});

test(
  'a report that cannot be read leaves the verdict unknown, and the card keeps its buttons',
  CONFIGURED,
  async ($, on) => {
    let phase = 'running';
    const seen = world(on, {
      snapshot: () => ({
        operation: HANDLE,
        kind: 'test_run',
        phase,
        elapsed_s: 640,
        live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
      }),
      report: () => undefined,
    });
    const clock = mock.clock(on, { now: 1_000 });
    await finished($, clock, () => {
      phase = 'completed';
    });
    const ui = await band($);

    expect(await ui.find({ type: 'Text', text: /Verdict unknown/ })).toBeDefined();
    expect(await ui.find({ type: 'Text', text: /the report could not be read/ })).toBeDefined();
    expect(await ui.find({ key: 'component-report' })).toBeDefined();
    expect(await ui.find({ key: 'component-baseline' })).toBeDefined();
    expect(seen.reports).toHaveLength(1);
    await ui.unmount();
  },
);

test('a card of news goes by itself after a while', CONFIGURED, async ($, on) => {
  let phase = 'running';
  world(on, {
    snapshot: () => ({ operation: HANDLE, kind: 'test_run', phase, elapsed_s: 640 }),
    report: () => VERDICT('sla_passed'),
  });
  const clock = mock.clock(on, { now: 1_000 });
  await finished($, clock, () => {
    phase = 'completed';
  });
  const ui = await band($);
  expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeDefined();

  await clock.advance(31 * 60_000);

  expect(await ui.find({ type: 'Text', text: /Test finished/ })).toBeUndefined();
  await ui.unmount();
});

test(
  'on VS Code there is no band: a fact of the project makes no toast, the panel lists it',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => OLD_DOCS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock, 'vscode');
    await $.tool.call({ tool: `${PREFIX}project_get` });
    await clock.settle();

    expect(seen.toasts).toEqual([]);

    const ui = await $.ui.mount({ ...PANE, surface: 'vscode' });
    expect(await ui.find({ type: 'Text', text: /Notices/ })).toBeDefined();
    expect(
      await ui.find({ type: 'Text', text: /• Flows on an older API documentation — 3 flows/ }),
    ).toBeDefined();

    // The card is closed from the panel; the key is kept for the next session.
    await ui.press({ key: 'notice-close-0' });
    await clock.settle();
    expect(
      await ui.find({ type: 'Text', text: /• Flows on an older API documentation/ }),
    ).toBeUndefined();
    expect(JSON.stringify(seen.stored)).toMatch(/cardsClosed.*docs:/);
    await ui.unmount();
  },
);

test(
  'a band under 50 columns draws the card compact, as VS Code does; "more" opens it',
  CONFIGURED,
  async ($, on) => {
    world(on, { facts: () => OLD_DOCS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock, 'desktop');

    // Desktop at full width: the whole card; the same deck at 40 columns: one row and "more".
    const wide = await band($, {}, 'desktop');
    expect(await wide.find({ key: 'component-preview' })).toBeDefined();
    await wide.unmount();
    const narrow = await band($, { bodyColumns: 40 }, 'desktop');
    expect(await narrow.find({ key: 'component-preview' })).toBeUndefined();
    expect(await narrow.find({ key: 'component-@more' })).toBeDefined();
    await narrow.press({ key: 'component-@more' });
    await clock.settle();
    expect(await narrow.find({ key: 'component-preview' })).toBeDefined();
    await narrow.unmount();
  },
);

test(
  'a collapsed band hides the card of the project: no toast, the panel lists it',
  CONFIGURED,
  async ($, on) => {
    const seen = world(on, { facts: () => OLD_DOCS });
    const clock = mock.clock(on, { now: 1_000 });
    await ready($, clock);

    const ui = await band($, { isCollapsed: true });
    expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
    const again = await band($, { isCollapsed: true });
    await again.unmount();

    expect(seen.toasts).toEqual([]);
    await ui.unmount();
    // A terminal panel is the archive: the deck is on the band, which is expanded to see it.
    const archive = await $.ui.mount({ ...PANE, surface: 'terminal' });
    expect(
      await archive.find({ type: 'Text', text: /• Flows on an older API documentation/ }),
    ).toBeUndefined();
    await archive.unmount();
    const pane = await $.ui.mount({ ...PANE, surface: 'vscode' });
    expect(
      await pane.find({ type: 'Text', text: /• Flows on an older API documentation/ }),
    ).toBeDefined();
    await pane.unmount();
  },
);

test('a survey that holds the band keeps it: no card', CONFIGURED, async ($, on) => {
  world(on, { facts: () => OLD_DOCS });
  const clock = mock.clock(on, { now: 1_000 });
  await ready($, clock);

  const ui = await band($, { hasSurvey: true });

  expect(await ui.find({ key: 'component-preview' })).toBeUndefined();
  await ui.unmount();
});

test('no secret reaches the card, and no button is a decision', CONFIGURED, async ($, on) => {
  const seen = world(on, {
    facts: () => ({
      oldDocs: { flows: ['Cart token=CANARY-SECRET-7f3a', 'Checkout'], more: 1 },
      uncertainFields: ['password: CANARY-SECRET-7f3a'],
      next: {
        step: 'data_check_readiness',
        hint: 'needs_data',
        slots: [{ slot: 's', label: 'token=CANARY-SECRET-7f3a' }],
      },
      token: 'CANARY-SECRET-7f3a',
      secret: 'CANARY-SECRET-7f3a',
    }),
  });
  const clock = mock.clock(on, { now: 1_000 });
  await ready($, clock);
  const ui = await band($);
  // The four cards of the project come one after the other, each as it is asked about.
  for (const key of ['component-prepare', 'component-fields', 'component-preview']) {
    expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain('CANARY');
    await ui.press({ key });
    await clock.settle();
  }

  expect(seen.prompts).toHaveLength(3);
  expect(JSON.stringify(seen.prompts)).not.toContain('CANARY');
  expect(JSON.stringify(seen.toasts)).not.toContain('CANARY');
  expect(JSON.stringify(await ui.find({ type: 'Box' }))).not.toContain('CANARY');
  // Nothing under a button calls a tool that writes: only a prompt that asks for a preview.
  expect(seen.prompts.every((text) => text.includes('not consent'))).toBe(true);
  await ui.unmount();
});
