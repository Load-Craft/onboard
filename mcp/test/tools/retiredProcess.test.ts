// process_answer and process_set_decision are retired (the owner's decision): no tool of the server has
// either name, a call to one is an unknown tool, and no code accepts the approval of one card for another
// call. An old state file that still holds `pending[]` cards is kept aside, and nothing reads or runs them.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CATALOG } from '../../src/catalog.generated.js';
import { ALL_TOOLS } from '../../src/tools/index.js';
import { processGetStatus } from '../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../golden/index.js';
import { registerAllRoutes } from '../fake-backend/routes/index.js';
import { seedShop } from '../fake-backend/worlds/shop.js';
import { createTestClock } from '../helpers/clock.js';
import { answering, person } from '../helpers/consentPerson.js';
import { toolRig } from '../helpers/rig.js';
import { trafficImportSnapshot } from '../../src/tools/traffic/importSnapshot.js';

const RETIRED = ['process_answer', 'process_set_decision'];
const PROJECT = SHOP_IDS.project;

describe('process_answer and process_set_decision are retired', () => {
  it('no tool of the server and no entry of the catalog has either name', () => {
    const names = ALL_TOOLS.map((tool) => tool.name);
    const catalogued = Object.keys(CATALOG);
    for (const name of RETIRED) {
      expect(names, name).not.toContain(name);
      expect(catalogued, name).not.toContain(name);
    }
  });

  it('a call to either is an unknown tool, and nothing runs', async () => {
    const who = person();
    const r = await toolRig({ tools: ALL_TOOLS, elicit: answering(who) });
    for (const name of RETIRED) {
      await expect(r.call(name, { id: 'p-00000001', answer: 'yes' })).rejects.toThrow(
        /not found/iu,
      );
    }
    expect(who.asked).toEqual([]);
  });
});

describe('no approval covers another call', () => {
  const CSV = ['bucket_start,count,route', '2026-06-01T00:00:00Z,10,GET /', ''].join('\n');
  const META = {
    bucket_seconds: 60,
    timezone: 'UTC',
    unit: 'requests',
    window: { start: '2026-06-01T00:00:00Z', end: '2026-06-01T00:01:00Z' },
    source: { kind: 'access-log' },
    entry_route: null,
  };

  it('a yes to one card never lets a second call with other arguments run', async () => {
    const who = person();
    const r = await toolRig({
      tools: [trafficImportSnapshot],
      world: (fake) => {
        registerAllRoutes(fake);
        seedShop(fake.store, { stage: 'project' });
      },
      clock: createTestClock(Date.parse('2026-11-29T12:00:00Z')),
      files: {
        'loadcraft/project.json': JSON.stringify({
          schema: 1,
          url: 'https://app.loadcraft.io',
          project: { id: PROJECT, name: 'shop' },
        }),
        'traffic/a.csv': CSV,
        'traffic/b.csv': `${CSV}2026-06-01T00:00:00Z,4,POST /other\n`,
      },
      elicit: answering(who),
    });
    const a = { file: 'traffic/a.csv', meta: META };
    const b = { file: 'traffic/b.csv', meta: META };
    await r.call('traffic_import_snapshot', a);
    const done = await r.call('traffic_import_snapshot', a);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    const saves = () =>
      r.fake.calls.filter(
        (c) => c.method === 'POST' && /\/snapshots$/u.test(c.path) && !c.path.endsWith('/preview'),
      ).length;
    expect(saves()).toBe(1);
    // the other content is a card, nobody is asked, nothing is saved; the same content again is already stored
    const other = await r.call('traffic_import_snapshot', b);
    expect(other.text).toContain('Consent needed');
    const again = await r.call('traffic_import_snapshot', a);
    expect(again.text).toContain('Already stored as snapshot');
    expect(who.asked).toHaveLength(1);
    expect(saves()).toBe(1);
  });
});

describe('an old state file with pending cards', () => {
  it('is kept aside as a backup, the cards do not reach the new state, and no call reads or runs them', async () => {
    const r = await toolRig({
      tools: [processGetStatus],
      world: (fake) => {
        registerAllRoutes(fake);
        seedShop(fake.store, { stage: 'project' });
      },
      clock: createTestClock(Date.parse('2026-11-29T12:00:00Z')),
      files: {
        'loadcraft/project.json': JSON.stringify({
          schema: 1,
          url: 'https://app.loadcraft.io',
          project: { id: PROJECT, name: 'shop' },
        }),
      },
    });
    const first = await r.call('process_get_status', {});
    expect(first.isError, first.text).toBe(false);
    const file = join(r.workspace, 'loadcraft', '.cache', 'state.json');
    const state = JSON.parse(readFileSync(file, 'utf8')) as {
      process: Record<string, Record<string, unknown>>;
    };
    const process = state.process[PROJECT];
    if (process === undefined) throw new Error('the process of the project was not written');
    process['pending'] = [
      {
        id: 'p-0000000a',
        kind: 'consent',
        level: 2,
        module: 'project',
        origin: 'model',
        title: 'Create the project',
        fields: [],
        calls: [
          {
            n: 1,
            tool: 'project_create',
            title: 'Create the project',
            fields: [],
            args: { name: 'shop' },
            deferred: [],
            args_hash: 'h1',
            effect: 'write',
            reversible: 'yes',
            status: 'queued',
          },
        ],
        reversible: 'yes',
        warnings: [],
        covers: { tools: ['flows_save'], calls_left: 3, ttl_min: 10 },
        decision: { value: 'yes', at: '2026-11-29T11:00:00.000Z', via: 'mod' },
        status: 'granted',
        created_at: '2026-11-29T11:00:00.000Z',
      },
    ];
    const old = `${JSON.stringify({ ...state, schema: 3 }, null, 2)}\n`;
    writeFileSync(file, old);
    const second = await r.call('process_get_status', {});
    expect(second.isError, second.text).toBe(false);
    // nothing ran: no request to the backend for the stored call; the old file is the backup, the card is not in the new state
    expect(r.fake.calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(readFileSync(`${file}.bak`, 'utf8')).toBe(old);
    const after = JSON.parse(readFileSync(file, 'utf8')) as typeof state & { schema: number };
    expect(after.schema).toBe(4);
    expect(readFileSync(file, 'utf8')).not.toContain('p-0000000a');
  });
});
