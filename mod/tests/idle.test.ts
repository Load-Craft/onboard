// Runs under `claude plugin test` (npm run test:mod from mcp/), not under vitest.
// A project that is ready and idle: the band draws the last result and the one nudge from the
// status the session read as it started. The drawing itself (every width, every case) is covered
// by mod/test/bandIdle.spec.ts and mod/test/nudge.spec.ts.
import { expect, mock, test } from 'claude-code/testing';

const CONFIGURED = { options: { api_token: 'CANARY-SECRET-7f3a' } };
const POLISH = { options: { api_token: 'CANARY-SECRET-7f3a', locale: 'pl' } };

const NOW = Date.parse('2026-11-22T13:00:00.000Z');

const READY = {
  asOf: '2026-11-22T13:00:00.000Z',
  identity: { userId: 'u-1' },
  compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  setup: { complete: true, missing: [] },
  environments: [
    { name: 'staging', isDefault: true, protected: false, active: true, caps: {} },
    { name: 'prod', isDefault: false, protected: true, active: false, caps: {} },
  ],
  counts: { flows: 3, scenarios: 2, compositions: 0 },
  recentRuns: [
    {
      handle: 'e-7c41a2d9',
      id: 'run-1',
      target: 'checkout-mix',
      status: 'completed',
      verdict: 'sla_passed',
      when: '2026-11-20T13:00:00.000Z',
      p95_ms: 412,
      environment: 'staging',
    },
  ],
  lastRun: { baseline: 'set', p95_delta_pct: -8, error_delta_pp: 0 },
  moreRuns: 0,
  operations: [],
  oldDocs: { flows: ['checkout'], more: 0 },
  next: { step: 'results_get_report', hint: 'no_analysis' },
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

function serve(on: Kit, data: unknown): void {
  on('session.start', () => ({ cwd: '/work' }));
  on('mcp.call', () => ({
    value: { content: [{ type: 'text', text: JSON.stringify(data) }], isError: false },
  }));
}

async function mountBand($: Parameters<Parameters<typeof test>[2]>[0], columns: number) {
  return $.ui.mount({
    plugin: 'loadcraft',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { ...BAND_PROPS, bodyColumns: columns },
  });
}

test('the band tells the last result and the one thing to say', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: NOW });
  serve(on, READY);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await mountBand($, 200);
  const row = await ui.find({ type: 'Text', text: /Last:/ });
  expect(row?.text).toContain('shop · staging');
  expect(row?.text).toContain('✓ SLA · p95 412 ms ↘ 8% better than baseline');
  expect(row?.text).toContain('2 days ago');
  expect(row?.text).toContain('→ new documentation: ');
  expect((await ui.find({ key: 'phrase' }))?.text).toContain('“update the flows”');
  await ui.unmount();
});

test('in Polish, and narrow, the phrase to say stays', POLISH, async ($, on) => {
  const clock = mock.clock(on, { now: NOW });
  serve(on, READY);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await mountBand($, 40);
  const phrase = await ui.find({ key: 'phrase' });
  expect(phrase?.text).toContain('„zaktualizuj flowy”');
  const row = await ui.find({ type: 'Text', text: /✓/ });
  expect([...`${row?.text ?? ''}${phrase?.text ?? ''}`].length).toBeLessThanOrEqual(40);
  await ui.unmount();
});

test('a status with no runs for the band says nothing of a result', CONFIGURED, async ($, on) => {
  const clock = mock.clock(on, { now: NOW });
  const { recentRuns: _runs, lastRun: _last, oldDocs: _docs, ...old } = READY;
  serve(on, old);
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' });
  await clock.settle();

  const ui = await mountBand($, 200);
  const row = await ui.find({ type: 'Text', text: /shop/ });
  expect(row?.text).not.toContain('Last:');
  expect(row?.text).not.toContain('→');
  await ui.unmount();
});
