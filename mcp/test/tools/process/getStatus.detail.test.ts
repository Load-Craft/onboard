// `process_get_status` detail lists: the saved journey suggestions (`detail: journeys`) and the text
// filter `query` of the list details (flows, scenarios, runs, journeys). Rows are numbered, a cut list
// ends with the line that tells the user to say what to look for, and the filter reads what the call
// read anyway: it adds no request and sees only the names the view may show.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerDataRoutes } from '../../fake-backend/routes/data.js';
import { registerExecutionRoutes } from '../../fake-backend/routes/executions.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import type { Fake } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, seedShop, type ShopStage } from '../../fake-backend/worlds/shop.js';
import { BACKEND_CANARY } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});

const basket = (name: string, pattern = 'happy_path', steps: string[] = []) => ({
  name,
  description: 'd',
  endpoint_ids: [],
  pattern_type: pattern,
  tags: [],
  ...(steps.length === 0 ? {} : { step_labels: steps }),
});

const savedState = (baskets: unknown[]): string =>
  JSON.stringify({
    schema: 4,
    suggestions: {
      [SHOP_IDS.project]: {
        savedAt: new Date(NOW).toISOString(),
        value: { specHash: 'abc', baskets },
      },
    },
  });

async function rig(
  stage: ShopStage,
  options: {
    readonly baskets?: unknown[];
    readonly locale?: 'en' | 'pl';
    readonly edit?: (fake: Fake) => void;
  } = {},
): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerDataRoutes(fake);
      registerExecutionRoutes(fake);
      registerStatusRoutes(fake);
      seedShop(fake.store, { stage });
      options.edit?.(fake);
    },
    clock: createTestClock(NOW),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': BOUND,
      ...(options.baskets === undefined
        ? {}
        : { 'loadcraft/.cache/state.json': savedState(options.baskets) }),
    },
  });
}

const rows = (text: string): string[] =>
  text.split('\n').filter((line) => /^\s*\d+\. /u.test(line));

describe('process_get_status detail=journeys', () => {
  it('lists the saved journey suggestions as numbered rows with their kind', async () => {
    const r = await rig('flows', {
      baskets: [basket('Checkout', 'crud'), basket('Wrong token', 'auth_rejection')],
    });
    const result = await r.call('process_get_status', { detail: 'journeys' });
    expect(result.isError, result.text).toBe(false);
    const list = rows(result.text);
    expect(list).toHaveLength(2);
    expect(list[0]).toMatch(/^\s*1\. Checkout\b/u);
    expect(list[1]).toMatch(/^\s*2\. Wrong token\b/u);
    expect(result.text).toContain('journey suggestions');
  });

  it('marks a journey whose flow exists already', async () => {
    const probe = await rig('flows');
    const listed = await probe.call('process_get_status', { detail: 'flows', format: 'data' });
    const existing = (JSON.parse(listed.text) as { section: { items: { name: string }[] } }).section
      .items[0]?.name;
    expect(existing).toBeDefined();
    const r = await rig('flows', { baskets: [basket(existing ?? ''), basket('New one')] });
    const result = await r.call('process_get_status', { detail: 'journeys' });
    const [first, second] = rows(result.text);
    expect(first).toContain('built');
    expect(second).not.toContain('built');
  });

  it('cuts at 20 rows and says how many more there are', async () => {
    const many = Array.from({ length: 25 }, (_, i) => basket(`Journey ${String(i + 1)}`));
    const r = await rig('flows', { baskets: many });
    const result = await r.call('process_get_status', { detail: 'journeys' });
    expect(rows(result.text)).toHaveLength(20);
    expect(result.text).toContain('… 5 more — say what to look for');
  });

  it('says there are none when nothing was proposed, and asks nothing of the backend for it', async () => {
    const r = await rig('flows');
    const before = r.fake.calls.length;
    const result = await r.call('process_get_status', { detail: 'journeys' });
    expect(result.text).toContain('No journey suggestions are saved');
    expect(result.text).toContain('flows_suggest_journeys');
    expect(rows(result.text)).toEqual([]);
    // the same reads as the plain status: no request for the journeys themselves
    const plain = await rig('flows');
    await plain.call('process_get_status', {});
    expect(r.fake.calls.length - before).toBe(plain.fake.calls.length);
  });

  it('speaks Polish', async () => {
    const many = Array.from({ length: 22 }, (_, i) => basket(`Ścieżka ${String(i + 1)}`));
    const r = await rig('flows', { baskets: many, locale: 'pl' });
    const result = await r.call('process_get_status', { detail: 'journeys' });
    expect(result.text).toContain('… jeszcze 2 — powiedz, czego szukać');
    const none = await (
      await rig('flows', { locale: 'pl' })
    ).call('process_get_status', {
      detail: 'journeys',
    });
    expect(none.text).toContain('Brak zapisanych propozycji ścieżek');
  });

  it('format data carries the rows and the count of the rest', async () => {
    const many = Array.from({ length: 25 }, (_, i) => basket(`Journey ${String(i + 1)}`));
    const r = await rig('flows', { baskets: many });
    const result = await r.call('process_get_status', { detail: 'journeys', format: 'data' });
    const data = JSON.parse(result.text) as {
      section: { kind: string; items: { name: string; pattern: string }[]; more: number };
    };
    expect(data.section.kind).toBe('journeys');
    expect(data.section.items).toHaveLength(20);
    expect(data.section.more).toBe(5);
  });

  it('a credential in a saved name is masked and never matched by its value', async () => {
    const r = await rig('flows', {
      baskets: [basket(`login password: ${BACKEND_CANARY}`), basket('Plain')],
    });
    const listed = await r.call('process_get_status', { detail: 'journeys' });
    expect(listed.text).not.toContain(BACKEND_CANARY);
    const found = await r.call('process_get_status', { detail: 'journeys', query: BACKEND_CANARY });
    expect(found.text).not.toContain(BACKEND_CANARY);
    expect(rows(found.text)).toEqual([]);
    r.forgetResults();
    r.forgetLogs();
  });
});

describe('process_get_status query', () => {
  it('keeps the journeys that hold the text in the name, the kind or a step, and numbers them again', async () => {
    const r = await rig('flows', {
      baskets: [
        basket('Browse', 'crud'),
        basket('Zażółć koszulę', 'crud'),
        basket('Pay', 'crud', ['Add to cart', 'Pay']),
      ],
    });
    const byName = await r.call('process_get_status', { detail: 'journeys', query: 'KOSZUL' });
    expect(rows(byName.text)).toHaveLength(1);
    expect(rows(byName.text)[0]).toMatch(/^\s*1\. Zażółć koszulę/u);
    const byStep = await r.call('process_get_status', { detail: 'journeys', query: 'add to cart' });
    expect(rows(byStep.text)).toHaveLength(1);
    expect(rows(byStep.text)[0]).toMatch(/^\s*1\. Pay\b/u);
  });

  it('filters the flows by name, ignoring case and accents', async () => {
    const r = await rig('flows');
    const all = await r.call('process_get_status', { detail: 'flows' });
    expect(rows(all.text).length).toBeGreaterThan(1);
    const some = await r.call('process_get_status', { detail: 'flows', query: 'PRZEGLADANIE' });
    expect(rows(some.text)).toHaveLength(1);
    expect(rows(some.text)[0]).toMatch(/^\s*1\. przeglądanie/u);
  });

  it('filters the scenarios and the compositions by name', async () => {
    const r = await rig('scenario');
    const plain = await r.call('process_get_status', { detail: 'scenarios', format: 'data' });
    const first = (JSON.parse(plain.text) as { section: { items: { name: string }[] } }).section
      .items[0]?.name;
    expect(first).toBeDefined();
    const some = await r.call('process_get_status', {
      detail: 'scenarios',
      query: (first ?? '').toUpperCase(),
    });
    expect(rows(some.text).length).toBeGreaterThanOrEqual(1);
    expect(some.text).toContain(first);
  });

  it('filters the recent runs by target, handle or status, and shows up to 20', async () => {
    const r = await rig('executed');
    const plain = await r.call('process_get_status', { detail: 'runs', format: 'data' });
    const runs = (JSON.parse(plain.text) as { recentRuns: { target: string; handle: string }[] })
      .recentRuns;
    expect(runs.length).toBeGreaterThan(0);
    const target = runs[0]?.target ?? '';
    const some = await r.call('process_get_status', {
      detail: 'runs',
      query: target.toUpperCase(),
    });
    const kept = (
      JSON.parse(
        (await r.call('process_get_status', { detail: 'runs', query: target, format: 'data' }))
          .text,
      ) as { recentRuns: { target: string }[]; moreRuns: number }
    ).recentRuns;
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.every((run) => run.target.toLowerCase().includes(target.toLowerCase()))).toBe(true);
    expect(some.text).toContain(runs[0]?.handle);
  });

  it('says that nothing matches, per list, without repeating the text', async () => {
    const r = await rig('executed', { baskets: [basket('Checkout')] });
    for (const [detail, word] of [
      ['flows', 'flow'],
      ['scenarios', 'scenario'],
      ['runs', 'run'],
      ['journeys', 'journey'],
    ] as const) {
      const result = await r.call('process_get_status', { detail, query: 'zzz-nothing' });
      expect(result.isError, result.text).toBe(false);
      expect(result.text, detail).toContain(`No ${word} matches the query.`);
      expect(rows(result.text), detail).toEqual([]);
    }
  });

  it('says it in Polish', async () => {
    const r = await rig('flows', { locale: 'pl' });
    const result = await r.call('process_get_status', { detail: 'flows', query: 'zzz-nothing' });
    expect(result.text).toContain('Żaden flow nie pasuje do zapytania.');
  });

  it('the cut line counts the matches, not the whole list', async () => {
    const many = Array.from({ length: 30 }, (_, i) => basket(`Pay ${String(i + 1)}`));
    const r = await rig('flows', { baskets: [...many, basket('Other')] });
    const result = await r.call('process_get_status', { detail: 'journeys', query: 'pay' });
    expect(rows(result.text)).toHaveLength(20);
    expect(result.text).toContain('… 10 more — say what to look for');
  });

  it('asks the backend for nothing more than the same call without it', async () => {
    const a = await rig('executed');
    await a.call('process_get_status', { detail: 'flows' });
    const b = await rig('executed');
    await b.call('process_get_status', { detail: 'flows', query: 'search' });
    expect(b.fake.calls.map((call) => `${call.method} ${call.path}`)).toEqual(
      a.fake.calls.map((call) => `${call.method} ${call.path}`),
    );
  });

  it('does nothing to the summary and the data section: the whole answer stays', async () => {
    const r = await rig('scenario');
    const plain = await r.call('process_get_status', {});
    const withQuery = await r.call('process_get_status', { query: 'zzz-nothing' });
    expect(withQuery.text).toBe(plain.text);
  });

  it('a credential in a flow name is shown masked and not found by its value', async () => {
    const r = await rig('flows', {
      edit: (fake) => {
        const flows = fake.store.collection<{ id: string; name: string }>(SHOP_COLLECTIONS.flows);
        const [first] = flows.list(() => true);
        if (first === undefined) throw new Error('world has no flows');
        flows.update(first.id, { name: `login password: ${BACKEND_CANARY}` });
      },
    });
    const result = await r.call('process_get_status', { detail: 'flows', query: BACKEND_CANARY });
    expect(result.text).not.toContain(BACKEND_CANARY);
    expect(rows(result.text)).toEqual([]);
    r.forgetResults();
    r.forgetLogs();
  });

  it('refuses an empty or blank query, one over 200 characters, and an unknown detail', async () => {
    const r = await rig('flows');
    for (const args of [
      { detail: 'flows', query: '' },
      { detail: 'flows', query: '   ' },
      { detail: 'flows', query: 'x'.repeat(201) },
      { detail: 'jobs' },
    ]) {
      const result = await r.call('process_get_status', args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
  });
});
