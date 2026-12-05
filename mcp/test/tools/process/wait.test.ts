// `process_wait` (module process): the arguments are the catalog's and strict, and a handle that is no handle, or
// has no entry in this workspace, is a named refusal with nothing sent. Waiting for each kind of operation (test_run,
// functional_run, record_run and its re-drive, scenario_generation, self_check, refine ...) is tested with the tool that
// starts it and in `test/tools.waitCancel.test.ts`, through this same tool.

import { describe, expect, it } from 'vitest';

import { processWait } from '../../../src/tools/process/wait.js';
import { SHOP_IDS } from '../../golden/index.js';
import { createTestClock } from '../../helpers/clock.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const UNKNOWN_ID = '0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00';

async function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [processWait],
    clock: createTestClock(Date.parse('2026-11-29T12:00:00Z')),
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: SHOP_IDS.project, name: 'shop' },
      }),
    },
  });
}

describe('process_wait: on the module blocks', () => {
  it('carries its catalog entry and is a read', () => {
    expectCatalogEntry(processWait);
    expect(processWait.implemented).toBe(true);
    expect(processWait.annotations.readOnlyHint).toBe(true);
  });

  it.each([
    ['an argument of the old tools', { operation: `test_run:${UNKNOWN_ID}`, execution: 'x' }],
    ['a project', { operation: `test_run:${UNKNOWN_ID}`, project: 'shop' }],
    ['a confirm', { operation: `test_run:${UNKNOWN_ID}`, confirm: 'x' }],
    ['no operation', {}],
    ['an empty operation', { operation: '' }],
    ['an operation over 200 characters', { operation: `test_run:${'a'.repeat(200)}` }],
    ['a wait over 3600 s', { operation: `test_run:${UNKNOWN_ID}`, max_wait_s: 3601 }],
    ['a negative wait', { operation: `test_run:${UNKNOWN_ID}`, max_wait_s: -1 }],
    ['a wait that is not whole', { operation: `test_run:${UNKNOWN_ID}`, max_wait_s: 1.5 }],
  ])('%s is refused before anything is read or sent', async (_why, args) => {
    const r = await rig();
    const result = await r.call('process_wait', args);
    expect(result.isError).toBe(true);
    expect(r.fake.calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it.each([
    ['not a handle', 'nonsense', 'not a valid operation handle'],
    ['an unknown kind', `nothing:${UNKNOWN_ID}`, 'not a valid operation handle'],
    ['a handle with no entry in this workspace', `test_run:${UNKNOWN_ID}`, 'no record'],
  ])('%s is a named refusal', async (_why, operation, text) => {
    const r = await rig();
    const result = await r.call('process_wait', { operation });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(text);
  });

  it('a plan handle that no run of this workspace has is refused, not waited for', async () => {
    const r = await rig();
    const result = await r.call('process_wait', { operation: 'r-0badc0de' });
    expect(result.isError).toBe(true);
  });
});
