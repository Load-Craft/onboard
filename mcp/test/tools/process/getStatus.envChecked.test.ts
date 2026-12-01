// `process_get_status` data for the cards of the mod: the result of the last environment check
// (`checks.envChecked`), read from the state file the check wrote: no request more. Absent when the
// workspace never checked and when the check was invalidated by a change of the environments (the
// `checks` object itself is there for a bound project, so that a client can tell "never" from a
// server that does not say). A workspace that is not bound has no `checks`. The text does not change.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { newProcess } from '../../../src/workspace/migrate.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const CHECKED_AT = '2026-11-22T10:55:00.000Z';
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});

interface Check {
  readonly ok: boolean | null;
  readonly at: string;
  readonly by: string;
  readonly note?: string;
}

function stateWith(check: Check | undefined): string {
  const process = newProcess(SHOP_IDS.project, '2026-11-22T10:00:00.000Z');
  const project = process.steps.project;
  return JSON.stringify({
    schema: 3,
    process: {
      [SHOP_IDS.project]: {
        ...process,
        steps: {
          ...process.steps,
          project: {
            ...project,
            checks: check === undefined ? {} : { env_checked: check },
          },
        },
      },
    },
  });
}

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerFlowRoutes(fake);
  registerStatusRoutes(fake);
  seedShop(fake.store, { stage: 'flows' });
}

async function rig(files: Record<string, string>, bound = true): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    world,
    clock: createTestClock(NOW),
    files: { ...(bound ? { 'loadcraft/project.json': BOUND } : {}), ...files },
  });
}

async function read(r: ToolRig): Promise<{ text: string; data: Record<string, unknown> }> {
  const result = await r.call('process_get_status', {});
  expect(result.isError, result.text).toBe(false);
  return { text: result.text, data: (result.outcome as { data: Record<string, unknown> }).data };
}

const saved = (check: Check | undefined) => ({
  'loadcraft/.cache/state.json': stateWith(check),
});

describe('process_get_status envChecked', () => {
  it('carries the answer of the last check with its time', async () => {
    const { data } = await read(
      await rig(saved({ ok: false, at: CHECKED_AT, by: 'project_check_env' })),
    );
    expect(data['checks']).toEqual({ envChecked: { ok: false, at: CHECKED_AT } });
  });

  it('carries ok true and an undecided check (null) as they are', async () => {
    const good = await read(
      await rig(saved({ ok: true, at: CHECKED_AT, by: 'project_check_env' })),
    );
    expect(good.data['checks']).toEqual({ envChecked: { ok: true, at: CHECKED_AT } });
    const undecided = await read(
      await rig(saved({ ok: null, at: CHECKED_AT, by: 'project_check_env' })),
    );
    expect(undecided.data['checks']).toEqual({ envChecked: { ok: null, at: CHECKED_AT } });
  });

  it('says nothing when the workspace never checked', async () => {
    const { data } = await read(await rig(saved(undefined)));
    expect(data['checks']).toEqual({});
    const bare = await read(await rig({}));
    expect(bare.data['checks']).toEqual({});
  });

  it('says nothing for a check that a change of the environments invalidated', async () => {
    const { data } = await read(
      await rig(saved({ ok: null, at: CHECKED_AT, by: 'invalidated:env_changed' })),
    );
    expect(data['checks']).toEqual({});
  });

  it('says nothing without a bound project', async () => {
    const { data } = await read(
      await rig(saved({ ok: false, at: CHECKED_AT, by: 'project_check_env' }), false),
    );
    expect(data).not.toHaveProperty('checks');
  });

  it('carries the note after the mask, cut to one short line', async () => {
    const note = `GET /orders did not answer, token ${CANARY} rejected`;
    const r = await rig(saved({ ok: false, at: CHECKED_AT, by: 'project_check_env', note }));
    const { data, text } = await read(r);
    const checks = data['checks'] as { envChecked: { note?: string } };
    expect(checks.envChecked.note).toContain('did not answer');
    expect(JSON.stringify(data)).not.toContain(CANARY);
    expect(text).not.toContain(CANARY);
  });

  it('leaves the text of the status as it was', async () => {
    const withCheck = await read(
      await rig(saved({ ok: false, at: CHECKED_AT, by: 'project_check_env' })),
    );
    const without = await read(await rig(saved(undefined)));
    expect(withCheck.text).toBe(without.text);
  });
});
