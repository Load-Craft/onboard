// Vitest file (see status.spec.ts for the name). A reset of the state file from end to end: the server's file at a
// revision, the mod holding a status read of it; a file of an older schema takes its place and the next write moves it aside
// (`state.json.bak`) and starts a new one (a new epoch, the revision from the start). The REAL tools answer
// (`process_get_status`, `process_watch`) and the mod's own reducer and parser read them: the mod takes the new file's
// status although its revision is lower (it does not freeze on the old one), and a wait with the old cursor is a
// whole picture. The reducer's rules on hand-made blocks are in reduce.view.spec.ts.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { reduce } from '../src/state/reduce.js';
import { parseDataBlock } from '../src/state/signal.js';
import { INITIAL_STATE, type ModState } from '../src/state/types.js';
import { parseWatch } from '../src/watch.js';
import { processGetStatus } from '../../mcp/src/tools/process/getStatus.js';
import { processWatch } from '../../mcp/src/tools/process/watch.js';
import { createProcessStore } from '../../mcp/src/workspace/reducer.js';
import { registerAllRoutes } from '../../mcp/test/fake-backend/routes/index.js';
import { seedShop } from '../../mcp/test/fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../mcp/test/golden/index.js';
import { createTestClock } from '../../mcp/test/helpers/clock.js';
import { toolRig, type ToolRig } from '../../mcp/test/helpers/rig.js';
import { noopSecretScope } from '../../mcp/test/helpers/scope.js';

const STAMP = Date.parse('2026-12-02T12:00:00.000Z');
const PROJECT = SHOP_IDS.project;
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;

function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus, processWatch],
    world: (fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: 'flows' });
    },
    clock: createTestClock(STAMP),
    processServices: true,
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'shop' },
      }),
    },
  });
}

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const onFile = (r: ToolRig): { revision: number; epoch: string } =>
  JSON.parse(readFileSync(stateFile(r), 'utf8')) as { revision: number; epoch: string };

/** A write of the process, as a tool of the model leaves one. */
async function write(r: ToolRig): Promise<void> {
  await createProcessStore(r.workspace, {
    secrets: noopSecretScope(),
    clock: { now: () => STAMP },
  }).applyUpdate(PROJECT, TOUCH, { tool: 'test_tool' });
}

/** The status read of the mod: the real tool's data block, through the mod's reducer. */
async function readStatus(r: ToolRig, held: ModState): Promise<ModState> {
  const result = await r.call('process_get_status', { format: 'data', from_panel: true });
  expect(result.isError, result.text).toBeFalsy();
  const data = parseDataBlock({ content: [{ type: 'text', text: result.text }] });
  return reduce(held, { kind: 'status', data }, STAMP);
}

async function watchCursor(r: ToolRig, since?: string): Promise<ReturnType<typeof parseWatch>> {
  const result = await r.call('process_watch', {
    format: 'data',
    from_panel: true,
    ...(since === undefined ? {} : { since }),
  });
  return parseWatch({ content: [{ type: 'text', text: result.text }], isError: result.isError });
}

describe('a reset of the state file, from the server to the mod', () => {
  it('the mod takes the new file although its revision is lower, and a wait with the old cursor is a whole picture', async () => {
    const r = await rig();
    for (let n = 0; n < 4; n += 1) await write(r);
    const before = onFile(r);
    expect(before.revision).toBeGreaterThan(2);
    const held = await readStatus(r, INITIAL_STATE);
    expect(held.revision).toBe(before.revision);
    expect(held.epoch).toBe(before.epoch);
    const first = await watchCursor(r);
    if (typeof first === 'string') throw new Error(`the mod read ${first}`);

    // a file of an older schema takes its place (an older plugin wrote it): the next write moves it aside and
    // starts a new one
    writeFileSync(stateFile(r), JSON.stringify({ schema: 3, revision: before.revision + 50 }));
    await write(r);
    expect(existsSync(`${stateFile(r)}.bak`)).toBe(true);
    const after = onFile(r);
    expect(after.epoch).not.toBe(before.epoch);
    expect(after.revision).toBeLessThan(before.revision);

    // the mod does not freeze on the old revision: it takes the new file, its revision and its epoch as they are
    const next = await readStatus(r, held);
    expect(next.revision).toBe(after.revision);
    expect(next.epoch).toBe(after.epoch);

    // a wait with the cursor of the old file is a whole picture
    const again = await watchCursor(r, first.cursor);
    if (typeof again === 'string') throw new Error(`the mod read ${again}`);
    expect(again.full).toBe(true);
  });
});
