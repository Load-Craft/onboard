// Runs under `claude plugin test dev/ui-stories` (npm run test:stories from mcp/), not under vitest.
// The gallery as Claude Code runs it: the command opens the pane, the pane lists the elements and the
// data sets and draws the preview through the mod's own view function, the card can be drawn above the
// prompt, and none of it calls a tool or a server.
import { expect, mock, test } from 'claude-code/testing';

const PANE = {
  plugin: 'ui-stories',
  component: 'Pane',
  requestId: 'loadcraft-stories',
  props: {
    title: 'UI stories',
    isFocused: false,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 12 },
    view: {},
  },
} as const;

const BAND = {
  plugin: 'ui-stories',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 9 },
    view: {},
  },
} as const;

/** The order of the data sets of the card element, as the pane steps through them. */
const SETS = [
  'test-passed',
  'test-failed',
  'operation-failed',
  'check-repair',
  'old-docs',
  'uncertain-fields',
  'no-title',
  'one-button',
  'six-buttons',
  'long-title',
  'secret-masked',
  'narrow-40',
  'details',
  'disabled-reason',
  'in-progress',
  'queue-of-3',
  'update-by-key',
  'every-action',
  'pinned-expiring',
  'choice-closes',
  'k1-running',
  'k1-no-duration',
  'k1-building',
  'k1-stale',
  'k1-stopping',
  'k1-lost',
  'k2-unmet',
  'k2-met',
  'k2-verifying',
  'k2-failed',
  'k2-stopped',
  'k2-unrated',
  'k3-operation',
  'k4-running',
  'k4-repair',
  'k4-failed',
  'k4-passed',
  'k5-fields',
  'k5-many',
  'k5-k8-queue',
  'k7-down',
  'k9-methods',
  'k9-journeys',
  'k10-runs',
  'k10-empty',
  'mod-live-running',
  'mod-live-building',
  'mod-live-needs-user',
  'mod-live-old-server',
  'mod-result-checking',
  'mod-result-met',
  'mod-result-unmet',
  'mod-result-unknown',
  'mod-test-failed',
  'mod-operation-failed',
  'mod-check-running',
  'mod-check-repair',
  'mod-check-failed',
  'mod-check-passed',
  'mod-docs',
  'mod-profile',
  'mod-env-never',
  'mod-env-failed',
  'mod-data',
  'mod-attention-stack',
  'mod-attention-during-test',
  'mod-next-method',
  'mod-next-method-off',
  'mod-next-journeys',
  'mod-next-journeys-none',
  'mod-next-journeys-many',
  'mod-next-journeys-narrow',
  'mod-compare-loading',
  'mod-compare-failed',
  'mod-compare-none',
  'mod-compare-one',
  'mod-compare-two',
  'mod-compare-twenty',
  'mod-compare-unknown-verdict',
  'mod-compare-narrow',
  'mod-queue',
] as const;

/** The time the engine beneath the gallery starts at. */
const NOW = 1_700_000_000_000;

type Kit = Parameters<Parameters<typeof test>[2]>[1];

/** The engine beneath the gallery; counts every call that could reach a tool or a server. */
function world(on: Kit) {
  mock.clock(on, { now: NOW });
  const seen = {
    opens: [] as string[],
    registered: [] as string[],
    calls: 0,
    toasts: [] as string[],
  };
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('command.register', ($, e) => {
    seen.registered.push(e.name);
    return { value: undefined };
  });
  on('ui.open', ($, e) => {
    seen.opens.push(e.id);
    return { value: { isPlaced: true } };
  });
  on('session.start', () => ({ cwd: '/work' }));
  on('mcp.call', () => {
    seen.calls += 1;
    return { value: { content: [], isError: false } };
  });
  on('tool.call', () => {
    seen.calls += 1;
    return { result: {} };
  });
  return seen;
}

/** Steps the pane from the data set `from` (the first by default) to `id` with the next button, as a person does. */
async function stepTo(
  ui: { press(args: { key: string }): Promise<unknown> },
  id: (typeof SETS)[number],
  from: (typeof SETS)[number] = 'test-passed',
) {
  const steps = SETS.findIndex((set) => set === id) - SETS.findIndex((set) => set === from);
  for (let step = 0; step < steps; step += 1) await ui.press({ key: 'dataset-next' });
}

test('the command is registered and opens the pane', async ($, on) => {
  const seen = world(on);

  await $.session.start({
    surface: 'terminal',
    isInteractive: true,
    cwd: '/work',
  });
  await $.command.run({ command: 'loadcraft-stories' });

  expect(seen.registered).toEqual(['loadcraft-stories']);
  expect(seen.opens).toEqual(['loadcraft-stories']);
  expect(seen.calls).toBe(0);
});

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  for (const bodyColumns of [40, 77, 120]) {
    test(`the pane holds every control in a body of 12 rows at ${String(bodyColumns)} columns (${surface})`, async ($, on) => {
      world(on);
      const ui = await $.ui.mount({
        ...PANE,
        props: { ...PANE.props, bodyColumns },
        surface,
      });

      expect(await ui.find({ type: 'Text', text: /UI stories/ })).toBeDefined();
      for (const key of [
        'story-next',
        'dataset-prev',
        'dataset-next',
        'width-next',
        'locale-next',
        'view-next',
        'show',
      ]) {
        expect(await ui.find({ key }), key).toBeDefined();
      }
      // The first data set is drawn, in Polish: its card in full, or in one line at 40 columns and in VS Code.
      expect(await ui.find({ type: 'Text', text: /1\/81 Test passed/ })).toBeDefined();
      expect(await ui.find({ type: 'Text', text: /^✓ Test zakończony/ })).toBeDefined();
      const compact = surface === 'vscode' || bodyColumns < 50;
      expect(
        await ui.find({
          key: compact ? 'component-@more' : 'component-open-results',
        }),
      ).toBeDefined();
      expect((await ui.find({ key: 'dataset-next' }))?.props).toMatchObject(
        surface === 'vscode' ? {} : { hotkey: 'n' },
      );
      await ui.unmount();
    });
  }
}

test('the pane says how to take the keyboard until it holds it', async ($, on) => {
  world(on);
  const idle = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await idle.find({ type: 'Text', text: /ctrl\+x tab/ })).toBeDefined();
  await idle.unmount();

  const held = await $.ui.mount({
    ...PANE,
    props: { ...PANE.props, isFocused: true },
    surface: 'terminal',
  });
  expect(await held.find({ type: 'Text', text: /ctrl\+x tab/ })).toBeUndefined();
  expect(await held.find({ type: 'Text', text: /Esc zamyka/ })).toBeDefined();
  await held.unmount();
});

test('the command asks for the keyboard, a body that fits and Escape to close', async ($, on) => {
  const asked: unknown[] = [];
  on('command.register', () => ({ value: undefined }));
  on('ui.open', ($$, e) => {
    asked.push(e);
    return { value: { isPlaced: true } };
  });
  on('session.start', () => ({ cwd: '/work' }));

  await $.session.start({
    surface: 'terminal',
    isInteractive: true,
    cwd: '/work',
  });
  await $.command.run({ command: 'loadcraft-stories' });

  expect(asked).toHaveLength(1);
  expect(asked[0]).toMatchObject({
    focus: true,
    closeOnEscape: true,
    rows: 22,
    columns: 80,
  });
});

test('a data set, the language and the width change the preview', async ($, on) => {
  world(on);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  await stepTo(ui, 'old-docs');
  expect(await ui.find({ type: 'Text', text: /3 flowy są na starszej wersji/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /Cart, Checkout i 1 więcej/ })).toBeDefined();

  await ui.press({ key: 'locale-next' });
  expect(await ui.find({ type: 'Text', text: /3 flows are on an older version/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /Cart, Checkout and 1 more/ })).toBeDefined();

  // At 40 columns the card is one line and "more"; the person opens it, and the card that waits
  // behind the head is then counted under the buttons.
  await stepTo(ui, 'narrow-40', 'old-docs');
  expect(await ui.find({ type: 'Text', text: /40 kolumn/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /1\/2/ })).toBeDefined();
  expect(await ui.find({ key: 'component-open-run' })).toBeUndefined();
  await ui.press({ key: 'component-@more' });
  // Opened, the card carries its counter in the footer: the arrows have no room at 40 columns.
  expect(await ui.find({ type: 'Text', text: /^1\/2$/ })).toBeDefined();
  expect(await ui.find({ key: 'component-open-run' })).toBeDefined();
  await ui.press({ key: 'width-next' });
  await ui.press({ key: 'width-next' });
  expect(await ui.find({ type: 'Text', text: /120 kolumn/ })).toBeDefined();
  expect(await ui.find({ key: 'component-close' })).toBeDefined();
  await ui.unmount();
});

test('a credential in the reason is drawn masked', async ($, on) => {
  world(on);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  await stepTo(ui, 'secret-masked');
  expect(await ui.find({ type: 'Text', text: /Authorization: Bearer \[redacted\]/ })).toBeDefined();
  expect(await ui.find({ type: 'Text', text: /9f8e7d6c5b4a3210/ })).toBeUndefined();
  await ui.unmount();
});

test('a press of a button of the preview says what it would do, writes the journal and does nothing else', async ($, on) => {
  const seen = world(on);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });

  await stepTo(ui, 'test-failed');
  await ui.press({ key: 'component-ask' });

  expect(seen.toasts).toHaveLength(1);
  expect(seen.toasts[0]).toMatch(/^zapytałaby Claude’a: The user asks in the LoadCraft card why/u);
  expect(await ui.find({ type: 'Text', text: /› end:e-3f9a12c4\/ask: ask → ok/ })).toBeDefined();
  expect(seen.opens).toEqual([]);
  expect(seen.calls).toBe(0);
  await ui.unmount();
});

for (const surface of ['terminal', 'desktop'] as const) {
  test(`"Pokaż nad promptem" draws the card above the prompt, "Ukryj kartę" takes it away (${surface})`, async ($, on) => {
    const seen = world(on);
    const pane = await $.ui.mount({ ...PANE, surface });
    const band = await $.ui.mount({ ...BAND, surface });
    const toasts = seen.toasts;
    expect(
      await band.find({ type: 'Text', text: /3 flowy są na starszej wersji/ }),
    ).toBeUndefined();

    await stepTo(pane, 'old-docs');
    await pane.press({ key: 'show' });

    expect(await band.find({ type: 'Text', text: /3 flowy są na starszej wersji/ })).toBeDefined();
    expect(await pane.find({ key: 'hide' })).toBeDefined();

    // "Później" hides the card of the band for an hour: its deck is the band's own, the pane keeps its card.
    await band.press({ key: 'component-later' });
    expect(toasts).toEqual(['Ukryte na 60 minut']);
    expect(
      await band.find({ type: 'Text', text: /3 flowy są na starszej wersji/ }),
    ).toBeUndefined();
    expect(await pane.find({ type: 'Text', text: /3 flowy są na starszej wersji/ })).toBeDefined();

    await pane.press({ key: 'hide' });
    expect(await pane.find({ key: 'hide' })).toBeUndefined();
    expect(seen.calls).toBe(0);
    await pane.unmount();
    await band.unmount();
  });
}

test('the gallery draws nothing above the prompt while a survey holds the band', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pane.press({ key: 'show' });
  const band = await $.ui.mount({
    ...BAND,
    props: { ...BAND.props, hasSurvey: true },
    surface: 'terminal',
  });

  expect(await band.find({ key: 'component-open-results' })).toBeUndefined();
  await band.unmount();
  await pane.unmount();
});

test('every data set of every element draws, and no step of it calls a tool or a server', async ($, on) => {
  const seen = world(on);
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' });
  for (const locale of ['pl', 'en']) {
    if (locale === 'en') await ui.press({ key: 'locale-next' });
    for (const [index, id] of SETS.entries()) {
      const position = new RegExp(`${String(index + 1)}/${String(SETS.length)} `, 'u');
      expect(await ui.find({ type: 'Text', text: position }), `${id} (${locale})`).toBeDefined();
      await ui.press({ key: 'dataset-next' });
    }
  }

  expect(seen.calls).toBe(0);
  await ui.unmount();
});
