// `project_delete` (module project): LoadCraft deletes a project only for its owner signed in to the web app
// (`DELETE /projects/{id}` and `POST /projects/batch-delete` refuse every API token, by design), and the plugin
// always holds an API token. So the tool says so at once, as `needs_browser_session` with the project's settings
// (Danger Zone): no consent card, no question to the person, no read and no request. Before this, it read the
// projects, showed a card, asked the person and only then met the backend's 403 on its third call.

import { describe, expect, it } from 'vitest';

import { projectDelete } from '../../../src/tools/project/delete.js';
import { registerDeletionRoutes } from '../../fake-backend/routes/deletion.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import type { Fake } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, seedShop } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { settleClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';

const TOOL = 'project_delete';
const PROJECT = SHOP_IDS.project;
const OTHER = '3c9e1a57-8d24-4b6f-a0c3-5e7d2f9b1a64';
const SETTINGS = `https://app.loadcraft.io/projects/${PROJECT}/settings`;
const PROJECTS = 'https://app.loadcraft.io/projects';

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerDeletionRoutes(fake);
  seedShop(fake.store, { stage: 'executed' });
}

function rig(options: { locale?: 'en' | 'pl'; who?: Person | null } = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [projectDelete],
    world,
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: BOUND,
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const call = (r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> =>
  settleClock(r, r.call(TOOL, args));
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const projectExists = (r: ToolRig): boolean =>
  r.fake.store.collection(SHOP_COLLECTIONS.projects).get(PROJECT) !== undefined;

describe('project_delete: deleting a project needs the LoadCraft web app', () => {
  it('carries its catalog entry', () => {
    expectCatalogEntry(projectDelete);
    expect(projectDelete.implemented).toBe(true);
  });

  it('the first call answers needs_browser_session with the settings of the project: no card, nobody asked, nothing read or sent', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, { ids: PROJECT });
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain(SETTINGS);
    expect(result.text).toContain('Danger Zone');
    expect(result.text).not.toContain('Consent needed');
    expect(who.asked).toEqual([]);
    expect(r.fake.calls).toEqual([]);
    expect(projectExists(r)).toBe(true);
  });

  it('a repeat of the same call gets the same answer: there is never a card to confirm', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r, { ids: PROJECT });
    const again = await call(r, { ids: PROJECT });
    expect(code(again), again.text).toBe('needs_browser_session');
    expect(who.asked).toEqual([]);
    expect(r.fake.calls).toEqual([]);
    expect(projectExists(r)).toBe(true);
  });

  it('a session that cannot ask anyone gets the same answer', async () => {
    const r = await rig({ who: null });
    const result = await call(r, { ids: PROJECT });
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain(SETTINGS);
    expect(r.fake.calls).toEqual([]);
  });

  it('by name, or with several ids, it points to the list of projects and reads nothing', async () => {
    const r = await rig();
    for (const args of [{ names: 'shop' }, { ids: `${PROJECT},${OTHER}` }]) {
      const result = await call(r, args);
      expect(code(result), result.text).toBe('needs_browser_session');
      expect(result.text).toContain(PROJECTS);
      expect(result.text).not.toContain('/settings');
    }
    expect(r.fake.calls).toEqual([]);
  });

  it('says it in Polish too', async () => {
    const r = await rig({ locale: 'pl' });
    const result = await call(r, { ids: PROJECT });
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain(SETTINGS);
    expect(result.text).toContain('Danger Zone');
    expect(r.fake.calls).toEqual([]);
  });

  it('a call against the rules of the arguments is refused as before, sending nothing', async () => {
    const r = await rig();
    for (const args of [{}, { ids: PROJECT, names: 'shop' }, { ids: 'not-an-id' }]) {
      const result = await call(r, args);
      expect(result.isError).toBe(true);
      expect(code(result)).not.toBe('needs_browser_session');
    }
    expect(r.fake.calls).toEqual([]);
  });
});
