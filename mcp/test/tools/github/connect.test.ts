// `github_connect` (module github), level 3 for the reason `secret`: the secret goes IN. The model gives the
// path of an env file and the name of a key, never a token; the plugin reads the value, registers it in the secret
// scope first, shows the person a card (repository, branch, file, key, size and sha256 of the whole file) and, only
// after their yes in the client's dialog, sends it once. Adversarial first: the token is in no text, data, card,
// state, journal, log or error, whole, encoded or in pieces; every refusal sends nothing.

import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { githubConnect } from '../../../src/tools/github/connect.js';
import { githubDisconnect } from '../../../src/tools/github/disconnect.js';
import {
  githubTokens,
  GITHUB_STATUS,
  LINKED,
  registerGithubRoutes,
  seedGithubKeptToken,
  seedGithubStatus,
  seedGithubTokenPlan,
  type GithubStatus,
  type TokenPlan,
} from '../../fake-backend/routes/github.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { assertNoCanary, FILE_CANARY, canaryPieces } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, writesOf, type Person } from '../../helpers/consentPerson.js';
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
const ENV = `# secrets of the shop\nOTHER=plain-other\nGITHUB_TOKEN=${TOKEN}\nEMPTY=\n`;
const ARGS = { repo: 'acme/shop-load', branch: 'main', env_file: '.env.github' };

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly status?: GithubStatus | null;
  readonly env?: string;
  readonly plan?: TokenPlan;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [githubConnect, githubDisconnect],
    world: (fake: Fake) => {
      registerLookupRoutes(fake);
      registerGithubRoutes(fake);
      seedShop(fake.store, { stage: 'project' });
      if (options.status !== undefined && options.status !== null) {
        seedGithubStatus(fake.store, PROJECT, options.status);
      }
      if (options.plan !== undefined) seedGithubTokenPlan(fake.store, options.plan);
    },
    clock: createTestClock(Date.parse('2026-11-29T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': BOUND,
      '.env.github': options.env ?? ENV,
      '.env.noKey': 'OTHER=1\n',
      '.env.empty': 'GITHUB_TOKEN=\n',
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const link = (r: ToolRig) => r.fake.store.collection<{ id: string }>(GITHUB_STATUS).get(PROJECT);
const writes = (r: ToolRig) => writesOf(r, PROJECT);
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const stateText = (r: ToolRig): string => {
  const file = join(r.workspace, 'loadcraft', '.cache', 'state.json');
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
};

/** The card, then the yes. */
async function connected(r: ToolRig, args: Record<string, unknown> = ARGS): Promise<RigCallResult> {
  await r.call(TOOL, args);
  return r.call(TOOL, args);
}

/** Everything the model, the log or the state could have shown: no piece of the token in any of it. */
function expectNoToken(r: ToolRig, extra: readonly unknown[] = []): void {
  const encoded = [
    TOKEN,
    encodeURIComponent(TOKEN),
    Buffer.from(TOKEN).toString('base64'),
    Buffer.from(TOKEN).toString('hex'),
    ...canaryPieces(TOKEN),
  ];
  const seen = JSON.stringify([r.results, r.lines, stateText(r), loggedCalls(r), ...extra]);
  for (const piece of encoded) expect(seen, piece).not.toContain(piece);
  assertNoCanary(r.results, r.lines, stateText(r), loggedCalls(r), ...extra);
}

describe('github_connect: the token never comes out', () => {
  it('is in no text, data, card, state, journal or log of a whole connection, and the backend got it once', async () => {
    const r = await rig();
    const card = await r.call(TOOL, { ...ARGS, format: 'data' });
    const done = await r.call(TOOL, ARGS);
    const data = await rig().then(async (other) => {
      await connected(other, { ...ARGS, format: 'data' });
      return other;
    });
    expect(done.isError, done.text).toBe(false);
    expect(githubTokens(r.fake.store)).toEqual([TOKEN]);
    expectNoToken(r, [card, done]);
    expectNoToken(data);
  });

  it('is masked when a 400 quotes it back, and when a 500 does', async () => {
    for (const status of [400, 500]) {
      const r = await rig({
        plan: { reject: { status, detail: `GitHub said: bad credentials ${TOKEN}` } },
      });
      const result = await connected(r);
      expect(result.isError, result.text).toBe(true);
      expectNoToken(r);
    }
  });

  it('is not in the answer to a refused key either', async () => {
    const r = await rig({ env: `GITHUB_TOKEN_X=${TOKEN}\n` });
    const result = await connected(r);
    expect(code(result)).toBe('env_key_missing');
    expect(result.text).toContain('.env.github');
    expect(result.text).toContain('GITHUB_TOKEN');
    expectNoToken(r);
  });
});

describe('github_connect: the arguments and the file', () => {
  it('carries its catalog entry, is on the card, and is not offered to an install allow list', () => {
    expectCatalogEntry(githubConnect);
    expect(githubConnect.implemented).toBe(true);
    expect(githubConnect.onCard).toBe(true);
    expect(githubConnect.catalog.install_allow).toBe(false);
  });

  it.each([
    [{ token: TOKEN }],
    [{ pat: TOKEN }],
    [{ confirm: 'x' }],
    [{ auth_method: 'pat' }],
    [{ hostname: 'github.com' }],
  ])('an argument outside the catalog is refused: %j', async (extra) => {
    const r = await rig();
    const result = await r.call(TOOL, { ...ARGS, ...extra });
    expect(result.isError).toBe(true);
    expect(writes(r)).toEqual([]);
    expectNoToken(r);
  });

  it.each(['../outside.env', '/etc/passwd', 'nope.env'])(
    'an env_file outside the project or missing (%s) is refused before anything is sent',
    async (env_file) => {
      const r = await rig();
      const result = await r.call(TOOL, { ...ARGS, env_file });
      expect(result.isError, result.text).toBe(true);
      expect(writes(r)).toEqual([]);
      expect(link(r)).toBeUndefined();
    },
  );

  it('a symlink that points outside the project is refused', async () => {
    const r = await rig();
    const outside = join(r.workspace, '..', `outside-${String(Date.now())}.env`);
    writeFileSync(outside, `GITHUB_TOKEN=${TOKEN}\n`);
    mkdirSync(join(r.workspace, 'cfg'), { recursive: true });
    symlinkSync(outside, join(r.workspace, 'cfg', 'link.env'));
    const result = await r.call(TOOL, { ...ARGS, env_file: 'cfg/link.env' });
    expect(result.isError, result.text).toBe(true);
    expect(writes(r)).toEqual([]);
    expectNoToken(r);
  });

  it.each([
    ['a key that is not in the file', '.env.noKey', 'GITHUB_TOKEN'],
    ['a key that is empty', '.env.empty', 'GITHUB_TOKEN'],
    ['a key the file does not name', '.env.github', 'NOT_THERE'],
  ])('%s is refused locally, naming the file and the key', async (_why, env_file, token_key) => {
    const r = await rig();
    const result = await r.call(TOOL, { ...ARGS, env_file, token_key });
    expect(code(result)).toBe('env_key_missing');
    expect(result.text).toContain(env_file);
    expect(result.text).toContain(token_key);
    expect(writes(r)).toEqual([]);
  });

  it('a key that is not a name is refused; so are a repository and a branch that are not one', async () => {
    const r = await rig();
    for (const bad of [
      { token_key: 'bad key!' },
      { repo: 'https://github.com/a/b/c' },
      { repo: 'https://evil.example.com/a/b' },
      { repo: 'http://github.com/a/b' },
      { repo: `https://user:${TOKEN}@github.com/a/b` },
      { repo: 'https://github.com/a/b?token=1' },
      { repo: 'just-a-name' },
      { branch: 'has space' },
      { branch: 'a..b?c' },
    ]) {
      const result = await r.call(TOOL, { ...ARGS, ...bad });
      expect(result.isError, JSON.stringify(bad)).toBe(true);
    }
    expect(writes(r)).toEqual([]);
    expectNoToken(r);
  });

  it('the address of the repository is normalised: owner/name, an https URL and a .git address are the same card', async () => {
    const r = await rig();
    for (const repo of [
      'acme/shop-load',
      'https://github.com/acme/shop-load',
      'https://github.com/acme/shop-load.git/',
    ]) {
      const card = await r.call(TOOL, { ...ARGS, repo, format: 'data' });
      expect(card.text).toContain('acme/shop-load');
      expect(card.text).toContain('"repo":"acme/shop-load"');
    }
  });
});

describe('github_connect: the card and the decision', () => {
  it('the first call is a card with the repository, the branch, the file, the key and the hash of the whole file; nothing is sent, nobody is asked', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, ARGS);
    expect(result.isError, result.text).toBe(false);
    const size = Buffer.byteLength(ENV);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Connect the project to acme/shop-load');
    expect(result.text).toContain('Repository: acme/shop-load');
    expect(result.text).toContain('Branch: main');
    expect(result.text).toContain('Token from: .env.github (key GITHUB_TOKEN)');
    expect(result.text).toMatch(
      new RegExp(`File content: ${String(size)} bytes, sha256 [0-9a-f]{16}…`, 'u'),
    );
    expect(result.text).toContain('replaces the token LoadCraft has for this project');
    expect(result.text).toContain('sent to LoadCraft once and shown nowhere');
    expect(writes(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expectNoToken(r);
  });

  it("the person's yes links it: connect, then the token once, the state and the entry with its undo", async () => {
    const who = person();
    const r = await rig({ who });
    const done = await connected(r);
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toContain('Linked to acme/shop-load (branch main) as octo-user.');
    expect(done.text).toContain('Scopes: repo.');
    expect(done.text).toContain('To undo: github_disconnect.');
    expect(writes(r)).toEqual(['POST /github/connect', 'POST /github/connect/token']);
    const connectBody = r.fake.calls.find((call) => call.path.endsWith('/github/connect'))?.body;
    expect(connectBody).toEqual({
      repo_url: 'https://github.com/acme/shop-load',
      branch: 'main',
      hostname: 'github.com',
      auth_method: 'pat',
    });
    expect(githubTokens(r.fake.store)).toEqual([TOKEN]);
    expect(who.asked).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Connect the project to acme/shop-load',
      result: 'linked to acme/shop-load',
      consent: { via: 'client_dialog' },
      undo: { tool: 'github_disconnect' },
    });
    expect(stateText(r)).toContain('"github"');
    expectNoToken(r);
  });

  it('format=data: repo, branch, login, scopes, integration, file and key; no token, no length, no prefix, no hash of it', async () => {
    const r = await rig();
    const done = await connected(r, { ...ARGS, format: 'data' });
    const data = (done.outcome?.data ?? {}) as Record<string, unknown>;
    expect(data).toMatchObject({
      repo: 'acme/shop-load',
      branch: 'main',
      github_login: 'octo-user',
      scopes: ['repo'],
      env_file: '.env.github',
      token_key: 'GITHUB_TOKEN',
    });
    expect(data['integration_id']).toEqual(expect.any(String));
    const text = JSON.stringify(data);
    expect(text).not.toContain(TOKEN.slice(0, 4));
    expect(text).not.toMatch(/[0-9a-f]{64}/u);
    expect(text).not.toContain(String(TOKEN.length));
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'a %s dialog sends nothing and leaves no link',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      await r.call(TOOL, ARGS);
      const refused = await r.call(TOOL, ARGS);
      expect(code(refused)).toBe('consent_missing');
      expect(writes(r)).toEqual([]);
      expect(link(r)).toBeUndefined();
      expectNoToken(r);
    },
  );

  it('a session that cannot ask anyone is refused at once: no card, nothing read or sent', async () => {
    const r = await rig({ who: null });
    const result = await r.call(TOOL, ARGS);
    expect(code(result)).toBe('consent_missing');
    expect(writes(r)).toEqual([]);
    expectNoToken(r);
  });

  it('a file that changed after the card is a new card; the next repeat sends the file as it is', async () => {
    const who = person();
    const r = await rig({ who });
    await r.call(TOOL, ARGS);
    writeFileSync(join(r.workspace, '.env.github'), `${ENV}EXTRA=1\n`);
    const next = await r.call(TOOL, ARGS);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(writes(r)).toEqual([]);
    const done = await r.call(TOOL, ARGS);
    expect(done.isError, done.text).toBe(false);
    expect(githubTokens(r.fake.store)).toEqual([TOKEN]);
  });

  it('another repository, branch, file or key is a new card', async () => {
    const r = await rig();
    await r.call(TOOL, ARGS);
    for (const other of [{ repo: 'acme/other' }, { branch: 'dev' }, { token_key: 'OTHER' }]) {
      const next = await r.call(TOOL, { ...ARGS, ...other });
      expect(next.text, JSON.stringify(other)).toMatch(/new one|Consent needed/u);
    }
    expect(writes(r)).toEqual([]);
  });

  it('a project already linked to the same repository and branch is answered at once: no card, no request, no token read into a request', async () => {
    const who = person();
    const r = await rig({ who, status: LINKED });
    const result = await r.call(TOOL, { ...ARGS, repo: 'https://github.com/ACME/shop-load.git' });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toMatch(/is linked to acme\/shop-load \(branch main\) already/iu);
    expect(result.text).not.toContain('Consent needed');
    expect(writes(r)).toEqual([]);
    expect(who.asked).toEqual([]);
  });

  it('a project linked to another repository is refused: github_already_linked, nothing sent', async () => {
    const r = await rig({ status: LINKED });
    const result = await r.call(TOOL, { ...ARGS, repo: 'acme/another' });
    expect(code(result)).toBe('github_already_linked');
    expect(result.text).toContain('github_disconnect');
    expect(writes(r)).toEqual([]);
  });
});

describe('github_connect: a token the backend does not accept', () => {
  const rejected = {
    reject: { status: 400, detail: 'GitHub rejected the token because it has no repo scope' },
  };

  it('on a link this call made: github_token_rejected with the reason in words, and the half link is disconnected', async () => {
    const r = await rig({ plan: rejected });
    const result = await connected(r);
    expect(code(result)).toBe('github_token_rejected');
    expect(result.text).toContain('it has no repo scope');
    expect(result.text).toContain('The half link this call made was removed.');
    expect(writes(r)).toEqual([
      'POST /github/connect',
      'POST /github/connect/token',
      'POST /github/disconnect',
    ]);
    expect(link(r)).toBeUndefined();
    expectNoToken(r);
  });

  it('when the disconnect fails too, the error says so and names the tool to run', async () => {
    const r = await rig({ plan: rejected });
    r.fake.faults.next('POST', '/api/v1/projects/{project_id}/github/disconnect', {
      status: 404,
      body: { detail: 'No GitHub integration for this project' },
    });
    const result = await connected(r);
    expect(code(result)).toBe('github_token_rejected');
    expect(result.text).toContain('could not be removed: run github_disconnect');
  });

  it('on an integration that kept a working token the old link is left alone, and the error says so', async () => {
    const r = await rig({ plan: rejected });
    seedGithubKeptToken(r.fake.store);
    const result = await connected(r);
    expect(code(result)).toBe('github_token_rejected');
    expect(result.text).toContain('The earlier link and its token were left as they were.');
    expect(writes(r)).toEqual(['POST /github/connect', 'POST /github/connect/token']);
    expectNoToken(r);
  });

  it('a failure that is no refusal of the token (a 500) still undoes the half link it made, and shows no text of the answer', async () => {
    const r = await rig({ plan: { reject: { status: 500, detail: `boom ${TOKEN}` } } });
    const result = await connected(r);
    expect(result.isError).toBe(true);
    expect(writes(r)).toContain('POST /github/disconnect');
    expect(link(r)).toBeUndefined();
    expectNoToken(r);
  });
});
