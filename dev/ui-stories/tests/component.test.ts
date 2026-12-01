// Runs under `claude plugin test dev/ui-stories` (npm run test:stories from mcp/), not under vitest.
// The card component as Claude Code runs it: the pane picks the element and a data set, "Pokaż nad
// promptem" draws the card in the band with a deck of its own, the buttons are real buttons of the
// band (reached by the focus ring, pressed by Enter, which the kit raises as a press of the keyed
// button) and carry their actions as data: a press runs it, shows "in progress" while it runs,
// answers with a changed card or a toast and leaves a line in the journal. The queue is walked with
// ‹ ›, the same key updates a card, the pane lists every card, and a row of the conversation is the
// same card.
import { expect, mock, test } from 'claude-code/testing';

const NOW = 1_700_000_000_000;

const PANE = {
  plugin: 'ui-stories',
  component: 'Pane',
  requestId: 'loadcraft-stories',
  props: {
    title: 'UI stories',
    isFocused: true,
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

type Kit = Parameters<Parameters<typeof test>[2]>[1];

/** The engine beneath the gallery: a clock that moves when the test moves it, and every toast and copy. */
function world(on: Kit) {
  const clock = mock.clock(on, { now: NOW });
  const seen = { calls: 0, toasts: [] as string[], copied: [] as string[] };
  on('command.register', () => ({ value: undefined }));
  on('ui.open', () => ({ value: { isPlaced: true } }));
  on('session.start', () => ({ cwd: '/work' }));
  on('mcp.call', () => {
    seen.calls += 1;
    return { value: { content: [], isError: false } };
  });
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text);
    return { value: undefined };
  });
  on('ui.copy', (_, e) => {
    seen.copied.push(e.text);
    return { value: { isCopied: true } };
  });
  return { seen, clock };
}

/** The order of the data sets of the gallery (`mod/stories/component/fixtures.ts`). */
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
] as const;

/**
 * The pane on the data set `id`: a press of the element switcher goes back to the first data set,
 * then the next button steps to `id` (the order of `SETS`), as a person does.
 */
async function pick(
  ui: { press(args: { key: string }): Promise<unknown> },
  id: (typeof SETS)[number],
) {
  await ui.press({ key: 'story-next' });
  const steps = SETS.findIndex((set) => set === id);
  for (let step = 0; step < steps; step += 1) await ui.press({ key: 'dataset-next' });
}

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  test(`the card draws its icon, title, rule, meta line and buttons above the prompt (${surface})`, async ($, on) => {
    const { seen } = world(on);
    const pane = await $.ui.mount({ ...PANE, surface });
    const band = await $.ui.mount({ ...BAND, surface });
    await pick(pane, 'test-failed');
    await pane.press({ key: 'show' });

    // VS Code draws the compact form (one line and "więcej"): the person opens it.
    if (surface === 'vscode') {
      expect(await band.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
      expect(await band.find({ type: 'Text', text: /^─+$/ })).toBeUndefined();
      expect((await band.findAll({ type: 'Button' })).map((button) => button.key)).toEqual([
        'component-@more',
      ]);
      await band.press({ key: 'component-@more' });
    }
    expect(await band.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
    expect(await band.find({ type: 'Text', text: /^─+$/ })).toBeDefined();
    // The context stands left and the handle right in the row under the title, the time in the title row.
    expect(await band.find({ type: 'Text', text: /^Checkout as a guest · qa$/ })).toBeDefined();
    expect(await band.find({ type: 'Text', text: /^e-3f9a12c4$/ })).toBeDefined();
    expect(await band.find({ type: 'Text', text: /^2 min temu$/ })).toBeDefined();
    const keys = (await band.findAll({ type: 'Button' })).map((button) => button.key);
    // One row of buttons: the main one, what fits, "Więcej…", the closing one. Opened (VS Code
    // opened the card above), the rest stands in a row under them.
    expect(keys).toEqual(
      surface === 'vscode'
        ? [
            'component-open-run',
            'component-ask',
            'component-@overflow',
            'component-close',
            'component-rerun',
            'component-copy',
          ]
        : [
            'component-@more',
            'component-open-run',
            'component-ask',
            'component-@overflow',
            'component-close',
          ],
    );
    expect(seen.calls).toBe(0);
    await pane.unmount();
    await band.unmount();
  });
}

test('the ring starts on the first button of the spec; the buttons are real buttons of the band', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' });
  await pick(pane, 'test-failed');
  await pane.press({ key: 'show' });

  // Of the buttons of one site the first drawn `autoFocus` takes the ring when the band takes the keyboard.
  expect((await band.find({ key: 'component-open-run' }))?.props).toMatchObject({
    autoFocus: true,
  });
  for (const key of ['component-@more', 'component-ask', 'component-rerun', 'component-close']) {
    expect((await band.find({ key }))?.props, key).not.toHaveProperty('autoFocus');
  }
  // No hotkey is set: the ring is the way to them.
  for (const button of await band.findAll({ type: 'Button' })) {
    expect(button.props).not.toHaveProperty('hotkey');
  }
  await pane.unmount();
  await band.unmount();
});

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  test(`a primary and a danger button are drawn (${surface})`, async ($, on) => {
    world(on);
    const pane = await $.ui.mount({ ...PANE, surface });
    const band = await $.ui.mount({ ...BAND, surface });
    // The data set "operation-failed" has a primary button and a danger one.
    await pick(pane, 'operation-failed');
    await pane.press({ key: 'show' });
    if (surface === 'vscode') await band.press({ key: 'component-@more' });

    expect((await band.find({ key: 'component-open-project' }))?.props).toMatchObject({
      variant: 'primary',
    });
    expect(await band.find({ key: 'component-discard' })).toBeDefined();
    // The label of a danger button is a child `Text` in the colour of an error.
    expect(await band.find({ type: 'Text', text: /odrzuć wynik/ })).toBeDefined();
    await pane.unmount();
    await band.unmount();
  });
}

test('every kind of action says what it did in a toast and in the journal of the pane', async ($, on) => {
  const { seen } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'every-action');

  // At 77 columns one row of buttons holds some of them; "Więcej…" shows the rest in a row of their own.
  await pane.press({ key: 'component-@overflow' });
  await pane.press({ key: 'component-ask' });
  await pane.press({ key: 'component-open-results' });
  await pane.press({ key: 'component-compare' });
  await pane.press({ key: 'component-copy' });
  await pane.press({ key: 'component-custom' });

  expect(seen.toasts[0]).toMatch(/^zapytałaby Claude’a: /u);
  expect(seen.toasts[1]).toBe('otworzyłaby zakładkę Wyniki');
  expect(seen.toasts[2]).toBe('uruchomiłaby /loadcraft-compare e-3f9a12c4');
  expect(seen.toasts[3]).toBe('Skopiowano: e-3f9a12c4');
  expect(seen.copied).toEqual(['e-3f9a12c4']);
  expect(seen.toasts[4]).toMatch(/^Zarejestrowana funkcja ruszyła ze swoimi parametrami\. /u);
  expect(seen.toasts[4]).toContain('"loud":true');
  // The journal keeps the last three lines under the preview.
  expect(await pane.find({ type: 'Text', text: /› every:action\/copy: copy → ok/ })).toBeDefined();
  expect(
    await pane.find({ type: 'Text', text: /› every:action\/custom: custom → ok/ }),
  ).toBeDefined();
  expect(seen.calls).toBe(0);
  await pane.unmount();
});

test('"details" opens the card, "hide" hides it for ten minutes, "close" closes it for good', async ($, on) => {
  const { seen, clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'every-action');

  expect(await pane.find({ type: 'Text', text: /Otwiera te szczegóły/ })).toBeUndefined();
  // "Więcej…" opens the card: the details in full, and the buttons that did not fit.
  await pane.press({ key: 'component-@overflow' });
  expect(await pane.find({ type: 'Text', text: /Otwiera te szczegóły/ })).toBeDefined();
  // The button of the data set closes the details again; "Więcej…" is back behind the row.
  await pane.press({ key: 'component-details' });
  expect(await pane.find({ type: 'Text', text: /Otwiera te szczegóły/ })).toBeUndefined();
  expect(await pane.find({ key: 'component-details' })).toBeUndefined();
  await pane.press({ key: 'component-@overflow' });
  expect(await pane.find({ type: 'Text', text: /Otwiera te szczegóły/ })).toBeDefined();

  await pane.press({ key: 'component-hide' });
  expect(seen.toasts).toEqual(['Ukryte na 10 minut']);
  expect(await pane.find({ type: 'Text', text: /nie ma już widocznych kart/ })).toBeDefined();
  // After the ten minutes the card is back at the next draw.
  await clock.advance(10 * 60_000);
  await pane.press({ key: 'locale-next' });
  await pane.press({ key: 'locale-next' });
  expect(await pane.find({ key: 'component-close' })).toBeDefined();
  await pane.press({ key: 'component-close' });
  expect(await pane.find({ type: 'Text', text: /nie ma już widocznych kart/ })).toBeDefined();
  await pane.unmount();
});

test('a button that runs answers with a toast when it settles, and is free again', async ($, on) => {
  const { seen, clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'in-progress');

  // The kit redraws a site once its act has settled and runs acts one after another, so the drawing of
  // "in progress" (a dim "sprawdź cel …") is checked in mod/test/cardComponent.spec.ts and the busy
  // state, with the refusal of a second press, in mod/test/componentActions.spec.ts.
  const running = pane.press({ key: 'component-check' });
  for (let turn = 0; turn < 5; turn += 1) await clock.settle();
  expect(seen.toasts).toEqual([]);
  await clock.advance(1_500);
  await running;

  expect(seen.toasts).toEqual(['Cel odpowiedział w 38 ms.']);
  expect(await pane.find({ type: 'Text', text: /check:target\/check: custom → ok/ })).toBeDefined();
  expect((await pane.find({ key: 'component-check' }))?.props).toMatchObject({
    label: 'sprawdź cel',
  });
  await pane.unmount();
});

test('a call that fails says why in a toast and the button is free again', async ($, on) => {
  const { seen, clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'in-progress');

  const failing = pane.press({ key: 'component-fail' });
  await clock.advance(600);
  await failing;

  expect(seen.toasts).toEqual(['Nie udało się: cel odrzucił połączenie']);
  expect((await pane.find({ key: 'component-fail' }))?.props).toMatchObject({
    label: 'wywołanie z błędem',
  });
  expect(
    await pane.find({ type: 'Text', text: /fail: custom → failed \(cel odrzucił połączenie\)/ }),
  ).toBeDefined();
  await pane.unmount();
});

test('a disabled button stays on the card, dim, and says why when pressed', async ($, on) => {
  const { seen } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'disabled-reason');

  expect((await pane.find({ key: 'component-rerun' }))?.props).toMatchObject({ dimColor: true });
  await pane.press({ key: 'component-rerun' });
  expect(seen.toasts).toEqual([
    'Cel jest teraz nieosiągalny. Otwórz Przebieg, żeby zobaczyć ostatnią próbę.',
  ]);
  expect(
    await pane.find({ type: 'Text', text: /rerun: ask → refused \(disabled\)/ }),
  ).toBeDefined();
  await pane.unmount();
});

test('the same key updates the card: three presses, one card, never a second', async ($, on) => {
  const { clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'update-by-key');

  expect(
    await pane.find({ type: 'Text', text: /Przygotowanie przebiegu: krok 1 z 3/ }),
  ).toBeDefined();
  for (const step of [2, 3]) {
    const pressed = pane.press({ key: 'component-advance' });
    await clock.advance(400);
    await pressed;
    if (step < 3) {
      expect(
        await pane.find({ type: 'Text', text: new RegExp(`krok ${String(step)} z 3`, 'u') }),
      ).toBeDefined();
    }
    // One card: the queue arrows never appear.
    expect(await pane.find({ key: 'component-@next' })).toBeUndefined();
  }
  expect(await pane.find({ type: 'Text', text: /Przebieg przygotowany/ })).toBeDefined();
  expect(await pane.find({ key: 'component-advance' })).toBeUndefined();
  await pane.unmount();
});

test('a queue of three is walked with ‹ ›, wraps, and counts how many wait', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'queue-of-3');

  expect(await pane.find({ type: 'Text', text: /^1\/3$/ })).toBeDefined();
  expect(await pane.find({ type: 'Text', text: /w kolejce/ })).toBeUndefined();
  expect(await pane.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
  await pane.press({ key: 'component-@next' });
  expect(
    await pane.find({ type: 'Text', text: /^⚠ 2 pola profilu do potwierdzenia/ }),
  ).toBeDefined();
  await pane.press({ key: 'component-@next' });
  expect(
    await pane.find({ type: 'Text', text: /^✓ Test zakończony: SLA spełnione/ }),
  ).toBeDefined();
  await pane.press({ key: 'component-@next' });
  expect(await pane.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
  await pane.press({ key: 'component-@prev' });
  expect(await pane.find({ type: 'Text', text: /^✓ Test zakończony/ })).toBeDefined();
  await pane.unmount();
});

test('the list view draws every card of the queue, compact, each under its own keys', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'queue-of-3');
  await pane.press({ key: 'view-next' });

  const keys = (await pane.findAll({ type: 'Button' }))
    .map((button) => button.key)
    .filter((key) => key.startsWith('component-'));
  expect(keys).toEqual([
    'component-end:q-1:@more',
    'component-profile:q-2:@more',
    'component-end:q-3:@more',
  ]);
  expect(await pane.find({ type: 'Text', text: /^✗ Test nie powiódł się 1\/3/ })).toBeDefined();
  // "Więcej" opens one of them to the full card.
  await pane.press({ key: 'component-profile:q-2:@more' });
  expect(await pane.find({ key: 'component-profile:q-2:open-project' })).toBeDefined();
  expect(await pane.find({ key: 'component-end:q-1:open-run' })).toBeUndefined();
  await pane.unmount();
});

test('the details are short in the card and full after "więcej"', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'details');

  expect(await pane.find({ type: 'Text', text: /3 endpointy z ostrzeżeniami/ })).toBeDefined();
  expect(await pane.find({ type: 'Text', text: /nie ma schematu odpowiedzi/ })).toBeUndefined();
  await pane.press({ key: 'component-@more' });
  expect(await pane.find({ type: 'Text', text: /nie ma schematu odpowiedzi/ })).toBeDefined();
  expect((await pane.find({ key: 'component-@more' }))?.props).toMatchObject({ label: 'mniej' });
  await pane.press({ key: 'component-@more' });
  expect(await pane.find({ type: 'Text', text: /nie ma schematu odpowiedzi/ })).toBeUndefined();
  await pane.unmount();
});

test('pinned goes first, a failure before the news, and a card with a time goes when it has passed', async ($, on) => {
  const { clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'pinned-expiring');

  expect(await pane.find({ type: 'Text', text: /^ℹ Przypięta: środowisko to qa/ })).toBeDefined();
  // A failure waits behind the pinned card, so the counter carries its icon.
  expect(await pane.find({ type: 'Text', text: /^1\/3 ✗$/ })).toBeDefined();
  await pane.press({ key: 'component-@next' });
  expect(await pane.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
  await pane.press({ key: 'component-@next' });
  expect(await pane.find({ type: 'Text', text: /^⚠ Zniknie za 45 sekund/ })).toBeDefined();

  await clock.advance(46_000);
  // Any press draws the pane again: the card with a time is gone, the pinned one is in front.
  await pane.press({ key: 'width-next' });
  expect(await pane.find({ type: 'Text', text: /^1\/2 ✗$/ })).toBeDefined();
  expect(await pane.find({ type: 'Text', text: /Zniknie za 45 sekund/ })).toBeUndefined();
  await pane.unmount();
});

test('a choice closes the card and the next comes forward; details and copy leave it; an error keeps it', async ($, on) => {
  const { seen, clock } = world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'choice-closes');

  await pane.press({ key: 'component-details' });
  await pane.press({ key: 'component-copy' });
  expect(await pane.find({ type: 'Text', text: /^⚠ Wybierz, co zrobić/ })).toBeDefined();

  const failing = pane.press({ key: 'component-fail' });
  await clock.advance(300);
  await failing;
  expect(seen.toasts.at(-1)).toBe('Nie udało się: cel odrzucił połączenie');
  expect(await pane.find({ type: 'Text', text: /^⚠ Wybierz, co zrobić/ })).toBeDefined();

  const refresh = pane.press({ key: 'component-refresh' });
  await clock.advance(600);
  await refresh;
  expect(await pane.find({ type: 'Text', text: /^⚠ Wybierz, co zrobić/ })).toBeDefined();

  await pane.press({ key: 'component-open-run' });
  expect(await pane.find({ type: 'Text', text: /^⚠ Wybierz, co zrobić/ })).toBeUndefined();
  expect(await pane.find({ type: 'Text', text: /^ℹ Oto następna karta/ })).toBeDefined();
  await pane.unmount();
});

test('a row of the conversation stays, and after a choice says what was chosen and does nothing more', async ($, on) => {
  const { seen } = world(on);
  const row = await $.ui.mount({ ...NOTICE, requestId: 'row-9', surface: 'terminal' });
  await row.press({ key: 'component-open-run' });
  expect(seen.toasts).toHaveLength(1);
  expect(await row.find({ type: 'Text', text: /^wybrano: otwórz Przebieg$/ })).toBeDefined();
  expect((await row.find({ key: 'component-ask' }))?.props).toMatchObject({ dimColor: true });
  await row.press({ key: 'component-ask' });
  expect(seen.toasts).toHaveLength(1);
  await row.unmount();
});

const NOTICE = {
  plugin: 'ui-stories',
  component: 'InfoNotice',
  props: { text: 'loadcraft-stories:chat:card-component:test-failed:pl:77', command: null },
} as const;

test('"Pokaż w czacie" appends a notice row the model never reads, with no tool call', async ($, on) => {
  const { seen } = world(on);
  const appended: { type: string; text: string }[] = [];
  on('session.append', (_, e, next) => {
    appended.push({
      type: e.message.type,
      text: e.message.content.map((block) => ('text' in block ? block.text : '')).join(''),
    });
    return next(e);
  });
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'test-failed');
  await pane.press({ key: 'chat' });
  await pane.press({ key: 'chat' });

  expect(appended).toEqual([
    { type: 'system', text: NOTICE.props.text },
    { type: 'system', text: NOTICE.props.text },
  ]);
  expect(seen.calls).toBe(0);
  await pane.unmount();
});

for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
  test(`a notice row of the gallery is the same card in full, its buttons act (${surface})`, async ($, on) => {
    const { seen } = world(on);
    const row = await $.ui.mount({ ...NOTICE, requestId: 'row-1', surface });

    expect(await row.find({ type: 'Text', text: /^✗ Test nie powiódł się/ })).toBeDefined();
    expect(await row.find({ type: 'Text', text: /^─+$/ })).toBeDefined();
    // A record has no details to open and no state to change: the details are open, "zamknij" is gone.
    expect(await row.find({ type: 'Text', text: /retry 3 of 3 failed/ })).toBeDefined();
    const buttons = await row.findAll({ type: 'Button' });
    expect(buttons.map((button) => button.key)).toEqual([
      'component-open-run',
      'component-ask',
      'component-rerun',
      'component-copy',
    ]);
    await row.press({ key: 'component-copy' });
    expect(seen.toasts[0]).toBe('Skopiowano: e-3f9a12c4');
    await row.press({ key: 'component-ask' });
    expect(seen.toasts).toHaveLength(2);
    expect(seen.toasts[1]).toMatch(/^zapytałaby Claude’a: /u);
    await row.unmount();
  });
}

test('a notice row that is not the gallery’s is left to the engine', async ($, on) => {
  world(on);
  on('ui.render', ($$, e) => {
    return $$.ui.resolve(e).Text({ children: ['engine'] });
  });
  const row = await $.ui.mount({
    ...NOTICE,
    requestId: 'row-2',
    props: { text: 'Compacted conversation', command: null },
    surface: 'terminal',
  });

  expect(await row.find({ type: 'Text', text: /^engine$/ })).toBeDefined();
  expect(await row.find({ type: 'Button' })).toBeUndefined();
  await row.unmount();
});

test('"Pokaż w czacie" says in a toast what the conversation answered: the stored row or a refusal', async ($, on) => {
  const { seen } = world(on);
  let answer: 'ok' | 'deny' = 'ok';
  on('session.append', (_, e, next) => {
    if (answer === 'deny') return { deny: 'no plugin may shape this run' };
    return next(e);
  });
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'test-failed');

  await pane.press({ key: 'chat' });
  answer = 'deny';
  await pane.press({ key: 'chat' });

  expect(seen.toasts[0]).toMatch(/^dopisano wiersz do czatu: /);
  expect(seen.toasts[1]).toBe('czat odmówił wiersza: no plugin may shape this run');
  await pane.unmount();
});

test('the deck is plain data in the state of the session: the preview shows what was done after a new draw', async ($, on) => {
  world(on);
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' });
  await pick(pane, 'details');
  await pane.press({ key: 'component-@more' });
  await pane.unmount();

  // A new pane (as after a reload of the mod) reads the deck back through the sieve: still open.
  const again = await $.ui.mount({ ...PANE, surface: 'terminal' });
  expect(await again.find({ type: 'Text', text: /nie ma schematu odpowiedzi/ })).toBeDefined();
  await again.unmount();
});
