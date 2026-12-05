// `github_connect` (module github): since the backend's access rule of 3ef608766 no API token may connect a
// project to GitHub (`POST …/github/connect` answers every token with the session-only 403). The tool says so
// at once, as `needs_browser_session` with the GitHub Sync page of the project: no consent card, no question
// to the person, no file read and no request. Adversarial first: an env file with a token sits in the project,
// and none of it reaches a text, the state or the log; the arguments of the old flow are refused as unknown.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { githubConnect } from '../../../src/tools/github/connect.js';
import { registerGithubRoutes } from '../../fake-backend/routes/github.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { assertNoCanary, FILE_CANARY, canaryPieces } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const TOOL = 'github_connect';
const PROJECT = SHOP_IDS.project;
const TOKEN = `ghp_${FILE_CANARY}Zq81`;
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: PROJECT, name: 'shop' },
});
const GITHUB_SYNC = `https://app.loadcraft.io/projects/${PROJECT}/gatling/github`;

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  /** False: no project is bound to the workspace. */
  readonly bound?: boolean;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [githubConnect],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerGithubRoutes(fake);
      seedShop(fake.store, { stage: 'project' });
    },
    clock: createTestClock(Date.parse('2026-11-29T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      ...(options.bound === false ? {} : { 'loadcraft/project.json': BOUND }),
      '.env.github': `GITHUB_TOKEN=${TOKEN}\n`,
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const stateText = (r: ToolRig): string => {
  const file = join(r.workspace, 'loadcraft', '.cache', 'state.json');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

/** Nothing the model, the log or the state could have shown holds a piece of the token in the env file. */
function expectNoToken(r: ToolRig): void {
  const seen = JSON.stringify([r.results, r.lines, stateText(r), loggedCalls(r)]);
  for (const piece of [TOKEN, ...canaryPieces(TOKEN)]) expect(seen, piece).not.toContain(piece);
  assertNoCanary(r.results, r.lines, stateText(r), loggedCalls(r));
}

describe('github_connect: connecting GitHub needs the LoadCraft web app', () => {
  it('carries its catalog entry: a level-1 tool without a card or arguments that says where to connect', () => {
    expectCatalogEntry(githubConnect);
    expect(githubConnect.implemented).toBe(true);
    expect(githubConnect.onCard).toBe(false);
    expect(githubConnect.catalog.consent.level).toBe(1);
    expect(githubConnect.catalog.consent.card).toBeNull();
    expect(githubConnect.catalog.arguments).toEqual([]);
    expect(githubConnect.catalog.description).toContain('web app');
  });

  it('answers at once with needs_browser_session and the GitHub Sync page: nobody is asked, nothing is read or sent', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, {});
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain('GitHub Sync');
    expect(result.text).toContain(GITHUB_SYNC);
    expect(result.text).not.toContain('Consent needed');
    expect(who.asked).toEqual([]);
    expect(r.fake.calls).toEqual([]);
    expectNoToken(r);
  });

  it('a session that cannot ask anyone gets the same answer', async () => {
    const r = await rig({ who: null });
    const result = await r.call(TOOL, {});
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain(GITHUB_SYNC);
    expect(r.fake.calls).toEqual([]);
  });

  it('says it in Polish too', async () => {
    const r = await rig({ locale: 'pl' });
    const result = await r.call(TOOL, {});
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain('GitHub Sync');
    expect(result.text).toContain(GITHUB_SYNC);
    expect(r.fake.calls).toEqual([]);
  });

  it('without a bound project it points to the list of projects', async () => {
    const r = await rig({ bound: false });
    const result = await r.call(TOOL, {});
    expect(code(result), result.text).toBe('needs_browser_session');
    expect(result.text).toContain('https://app.loadcraft.io/projects');
    expect(result.text).not.toContain('/gatling/github');
    expect(r.fake.calls).toEqual([]);
  });

  it.each([
    [{ repo: 'acme/shop-load', branch: 'main', env_file: '.env.github' }],
    [{ env_file: '.env.github', token_key: 'GITHUB_TOKEN' }],
    [{ token: TOKEN }],
  ])(
    'the arguments of the old flow are refused as unknown, nothing read or sent: %j',
    async (args) => {
      const who = person();
      const r = await rig({ who });
      const result = await r.call(TOOL, args);
      expect(result.isError).toBe(true);
      expect(who.asked).toEqual([]);
      expect(r.fake.calls).toEqual([]);
      expectNoToken(r);
    },
  );
});
