import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { processCancel } from '../../../src/tools/process/cancel.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig } from '../../helpers/rig.js';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SHOP_IDS.project, name: 'shop' },
  }),
};

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  seedShop(fake.store, { stage: 'flows' });
}

describe('process_cancel', () => {
  it('is written in the transitional consent mode: today’s surface, the catalog’s name, module and log', async () => {
    expect(processCancel.transitional).toBe(true);
    expect(processCancel.module).toBe('process');
    expect(processCancel.catalog.name).toBe('process_cancel');
    expect(processCancel.annotations).toEqual({ destructiveHint: true });
    // the catalog asks for a person: the mark comes from it, as for a module tool
    expect(processCancel.meta).toEqual({ 'anthropic/requiresUserInteraction': true });
    const r = await toolRig({
      tools: [processCancel],
      world,
      clock: createTestClock(Date.parse('2026-11-22T11:00:00Z')),
      files: BOUND,
    });
    const result = await r.call('process_cancel', {
      operation: `record_run:${SHOP_IDS.recordRun}`,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^\[operation_unknown\]/u);
    const state = JSON.parse(
      readFileSync(`${r.workspace}/loadcraft/.cache/state.json`, 'utf8'),
    ) as {
      process: Record<
        string,
        { log: { tool: string; module: string; args: string; result: string; status: string }[] }
      >;
    };
    const [entry] = state.process[SHOP_IDS.project]?.log ?? [];
    expect(entry).toMatchObject({
      tool: 'process_cancel',
      module: 'process',
      status: 'error',
    });
    // the args slot prints `none`: the catalog template reads `handle`, the tool takes `operation` (as before the move)
    expect(entry?.args).toBe('none');
  });
});
