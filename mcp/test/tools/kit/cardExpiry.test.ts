// Regression tests of the consent cards kept by the kit (src/consent/confirmCard.ts, the cache section
// `drafts`): a card stays valid for its time to live whatever other tools run meanwhile, and several cards
// of one tool with different arguments are open at once, each found again by the hash of its own
// arguments and facts. Run through the registry with real tools, not a mock of the cache.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { trafficImportSnapshot } from '../../../src/tools/traffic/importSnapshot.js';
import { trafficListSnapshots } from '../../../src/tools/traffic/listSnapshots.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedSklep } from '../../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../../golden/index.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const PROJECT = SKLEP_IDS.project;
const CSV = [
  'bucket_start,count,route',
  '2026-06-01T00:00:00Z,10,GET /',
  '2026-06-01T00:01:00Z,12,GET /',
  '',
].join('\n');
const META = {
  bucket_seconds: 60,
  timezone: 'UTC',
  unit: 'requests',
  window: { start: '2026-06-01T00:00:00Z', end: '2026-06-01T00:02:00Z' },
  source: { kind: 'access-log' },
  entry_route: null,
};

function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [trafficImportSnapshot, trafficListSnapshots],
    world: (fake: Fake) => {
      registerAllRoutes(fake);
      seedSklep(fake.store, { stage: 'project' });
    },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'sklep' },
      }),
      'traffic/june.csv': CSV,
      'traffic/july.csv': CSV,
    },
    elicit: answering(person()),
  });
}

const importOf = (file: string) => ({ file, meta: META });
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft/.cache/state.json');
const cardsKept = (r: ToolRig): number => {
  if (!existsSync(stateFile(r))) return 0;
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, { value?: { cards?: unknown[] } }>;
  };
  const entry = Object.entries(state.drafts ?? {}).find(([key]) =>
    key.startsWith('card:traffic_import_snapshot:'),
  );
  return entry?.[1].value?.cards?.length ?? 0;
};

describe('consent cards: expiry and several cards', () => {
  it('a card is still the card after another tool ran in between', async () => {
    const r = await rig();
    const args = importOf('traffic/june.csv');
    const card = await r.call('traffic_import_snapshot', args);
    expect(card.text).toContain('Consent needed');
    await r.call('traffic_list_snapshots', {});
    const again = await r.call('traffic_import_snapshot', args);
    expect(again.text).not.toContain('this is a new one');
    expect(again.isError, again.text).toBe(false);
    expect(again.text).toContain('Saved as snapshot');
  });

  it('two cards of one tool with different arguments are both open, each yes finds its own', async () => {
    const r = await rig();
    const june = importOf('traffic/june.csv');
    const july = importOf('traffic/july.csv');
    await r.call('traffic_import_snapshot', june);
    await r.call('traffic_import_snapshot', july);
    expect(cardsKept(r)).toBe(2);
    const first = await r.call('traffic_import_snapshot', june);
    expect(first.text).not.toContain('this is a new one');
    const second = await r.call('traffic_import_snapshot', july);
    expect(second.text).not.toContain('this is a new one');
  });
});

describe('consent cards: calls at the same time', () => {
  it('two cards of one tool issued at the same time are both kept', async () => {
    const r = await rig();
    const june = importOf('traffic/june.csv');
    const july = importOf('traffic/july.csv');
    await Promise.all([
      r.call('traffic_import_snapshot', june),
      r.call('traffic_import_snapshot', july),
    ]);
    expect(cardsKept(r)).toBe(2);
  });

  it('a card issued while another tool runs is kept', async () => {
    const r = await rig();
    const args = importOf('traffic/june.csv');
    await Promise.all([
      r.call('traffic_import_snapshot', args),
      r.call('traffic_list_snapshots', {}),
      r.call('traffic_list_snapshots', {}),
    ]);
    expect(cardsKept(r)).toBe(1);
    const again = await r.call('traffic_import_snapshot', args);
    expect(again.text).not.toContain('this is a new one');
  });
});
