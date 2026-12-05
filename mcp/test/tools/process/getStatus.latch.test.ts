// The latch `work_since` of the state file: written ONCE, by the text read of `process_get_status` (a call that already
// writes the state: warnings of flows), the first time the facts of the read reach work. A read for a client
// (`format: 'data'`, `from_panel`) never writes it. A later change of the facts (a new scenario without data, a
// deleted flow) does not take it back, and the phase stays `work`.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import { seedShop, SHOP_COLLECTIONS } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const START = Date.parse('2026-11-22T11:00:00Z');
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});

type Stage = 'project' | 'flows' | 'scenario' | 'data' | 'executed';

async function rig(stage: Stage): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerFlowRoutes(fake);
      registerStatusRoutes(fake);
      seedShop(fake.store, { stage });
    },
    clock: createTestClock(START),
    files: { 'loadcraft/project.json': BOUND },
  });
}

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');

function latch(r: ToolRig): string | undefined {
  if (!existsSync(stateFile(r))) return undefined;
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    process: Record<string, { work_since?: string }>;
  };
  return state.process[SHOP_IDS.project]?.work_since;
}

const text = (r: ToolRig): Promise<unknown> => r.call('process_get_status', {});
const data = async (r: ToolRig, args: Record<string, unknown> = {}): Promise<{ phase: string }> => {
  const result = await r.call('process_get_status', { format: 'data', ...args });
  return JSON.parse(result.text) as { phase: string };
};

describe('the latch work_since', () => {
  it('is written by the text read that first reaches work, with the time of that read', async () => {
    const r = await rig('executed');
    expect(latch(r)).toBeUndefined();
    await text(r);
    expect(latch(r)).toBe(new Date(START).toISOString());
  });

  it('is written once: a later read keeps the first time', async () => {
    const r = await rig('executed');
    await text(r);
    const first = latch(r);
    await r.clock.advance(3_600_000);
    await text(r);
    expect(latch(r)).toBe(first);
  });

  it('is not written while the project is in setup', async () => {
    const r = await rig('flows');
    // flows without a scenario: the setup is complete but nothing is built yet
    expect((await data(r)).phase).toBe('setup');
    await text(r);
    expect(latch(r)).toBeUndefined();
  });

  it('is never written by a read for a client: data, progress, from_panel', async () => {
    const r = await rig('executed');
    await data(r);
    await data(r, { from_panel: true });
    await data(r, { progress: true });
    await data(r, { detail: 'flows' });
    expect(latch(r)).toBeUndefined();
    expect(existsSync(stateFile(r))).toBe(false);
  });

  it('a text read from the panel is a pure read too', async () => {
    const r = await rig('executed');
    await r.call('process_get_status', { from_panel: true });
    expect(latch(r)).toBeUndefined();
  });

  it('survives what makes the facts incomplete again: the phase stays work', async () => {
    const r = await rig('executed');
    await text(r);
    const latched = latch(r);
    expect(latched).toBeDefined();
    // everything the rule is counted from goes: runs, scenarios, flows
    for (const name of ['executions', 'scenarios', 'compositions', 'flows'] as const) {
      const items = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS[name]);
      for (const item of items.list()) items.delete(item.id);
    }
    expect((await data(r)).phase).toBe('work');
    await r.clock.advance(60_000);
    await text(r);
    expect(latch(r)).toBe(latched);
  });

  it('a new scenario without data keeps a latched project in work, and the earlier time', async () => {
    const r = await rig('executed');
    await text(r);
    const latched = latch(r);
    const scenarios = r.fake.store.collection<Record<string, unknown> & { id: string }>(
      SHOP_COLLECTIONS.scenarios,
    );
    const [first] = scenarios.list();
    if (first === undefined) throw new Error('the world has no scenario');
    scenarios.insert({ ...first, id: 'fresh', name: 'fresh', self_check: null, feeder_slots: [] });
    expect((await data(r)).phase).toBe('work');
    await text(r);
    expect(latch(r)).toBe(latched);
  });
});
