// `project_save_env`: a fixed header of an environment (`headers: [{ name, from_env }]`). The value is
// read from the `.env` file of the workspace and goes to the environment as `default_headers`; it is
// never taken from the call and never shown in a result, a log or the state file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { projectCreate } from '../src/tools/project/create.js';
import { projectSaveEnv } from '../src/tools/project/saveEnv.js';
import {
  registerApiMapRoute,
  registerConformanceRoute,
} from './fake-backend/routes/documentation.js';
import { registerLookupRoutes } from './fake-backend/routes/lookup.js';
import { registerProjectRoutes, storedHeaderValues } from './fake-backend/routes/projects.js';
import { registerSetupRoutes } from './fake-backend/routes/setup.js';
import { registerOpenapiReadRoute } from './fake-backend/routes/suggestions.js';
import type { Fake } from './fake-backend/server.js';
import { seedShop, SHOP_COLLECTIONS } from './fake-backend/worlds/shop.js';
import { settleClock } from './helpers/clock.js';
import { FILE_CANARY } from './helpers/canary.js';
import { toolRig, type RigCallResult, type ToolRig } from './helpers/rig.js';
import { answering, person, type Person } from './helpers/consentPerson.js';

interface StoredEnvironment {
  id: string;
  project_id: string;
  name: string;
  default_headers: Record<string, unknown>;
}

const KEY = 'x-api-key';
const VARIABLE = 'SHOP_API_KEY';
const MASK = '«masked»';
const VALUE = `pk_${FILE_CANARY}`;

const world =
  (stage: 'empty' | 'project') =>
  (fake: Fake): void => {
    registerLookupRoutes(fake);
    registerProjectRoutes(fake);
    registerSetupRoutes(fake);
    registerOpenapiReadRoute(fake);
    registerApiMapRoute(fake);
    registerConformanceRoute(fake);
    seedShop(fake.store, { stage });
  };

const rig = (
  stage: 'empty' | 'project' = 'empty',
  files: Record<string, string> = { '.env': `${VARIABLE}=${VALUE}\nOTHER=not-needed\n` },
  /** The person behind the client (default: one who says yes); `null`: a client that cannot ask. */
  who: Person | null = person(),
  locale: 'en' | 'pl' = 'en',
): Promise<ToolRig> =>
  toolRig({
    tools: [projectCreate, projectSaveEnv],
    world: world(stage),
    env: { LOADCRAFT_LOCALE: locale },
    files,
    ...(who === null ? {} : { elicit: answering(who) }),
  });

const settle = (r: ToolRig, call: Promise<RigCallResult>): Promise<RigCallResult> =>
  settleClock(r, call, { limitMs: 120_000 });

interface Environment {
  readonly name: string;
  readonly api: string;
}

/** The input of `project_save_env` out of a whole setup call: the environments and the env file. */
function saveArgs(args: Record<string, unknown>): Record<string, unknown> {
  return {
    environments: args['environments'],
    ...(args['env_file'] === undefined ? {} : { env_file: args['env_file'] }),
  };
}

/** `project_save_env` alone: what it refuses, it refuses before anything is sent. */
const saveOnly = (r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> =>
  settle(r, r.call('project_save_env', saveArgs(args)));

/** `project_create` with the first environment, then `project_save_env` with all of them. */
async function run(r: ToolRig, args: Record<string, unknown>): Promise<RigCallResult> {
  const [first] = args['environments'] as readonly Environment[];
  if (first === undefined) throw new Error('no environment');
  const created = await settle(
    r,
    r.call('project_create', {
      name: args['name'],
      ...(args['description'] === undefined ? {} : { description: args['description'] }),
      environment: { name: first.name, api: first.api },
    }),
  );
  if (created.isError) return created;
  return saveOnly(r, args);
}

const environment = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  api: 'store.example.com',
  headers: [{ name: KEY, from_env: VARIABLE }],
  ...extra,
});

const call = (extra: Record<string, unknown> = {}, headers: unknown = undefined) => ({
  name: 'shop',
  description: 'Store API',
  environments: [headers === undefined ? environment('main') : { ...environment('main'), headers }],
  ...extra,
});

const stored = (r: ToolRig): StoredEnvironment[] =>
  r.fake.store.collection<StoredEnvironment>(SHOP_COLLECTIONS.environments).list();

const requestsOf = (r: ToolRig) => r.fake.calls.filter((c) => c.method !== 'GET');

describe('project_save_env: fixed headers of an environment', () => {
  it('sends the value read from .env to the environment of a new project', async () => {
    const r = await rig();
    const result = await run(r, call());
    expect(result.isError).toBe(false);
    const env = stored(r).find((item) => item.name === 'main');
    expect(env).toBeDefined();
    expect(storedHeaderValues(r.fake, env?.id ?? '')).toEqual({ [KEY]: VALUE });
    r.assertClean();
  });

  it('shows the header name and the variable, never the value', async () => {
    const r = await rig();
    const result = await run(r, call());
    expect(result.text).toContain(KEY);
    expect(result.text).toContain(VARIABLE);
    expect(JSON.stringify(result.outcome)).not.toContain(FILE_CANARY);
    expect(result.text).not.toContain(FILE_CANARY);
    expect(r.lines.join('\n')).not.toContain(FILE_CANARY);
    r.assertClean();
  });

  it('keeps the value out of the state file', async () => {
    const r = await rig();
    await run(r, call());
    const state = readFileSync(join(r.workspace, 'loadcraft', 'project.json'), 'utf8');
    expect(state).not.toContain(FILE_CANARY);
    expect(state).not.toContain(KEY);
  });

  it('updates the headers of an environment that exists, again on a repeated call', async () => {
    const r = await rig();
    await run(r, call());
    const again = await run(r, call());
    expect(again.isError).toBe(false);
    const env = stored(r).find((item) => item.name === 'main');
    expect(storedHeaderValues(r.fake, env?.id ?? '')).toEqual({ [KEY]: VALUE });
    const puts = requestsOf(r).filter((c) => c.method === 'PUT');
    expect(puts.length).toBeGreaterThanOrEqual(1);
  });

  it('creates an additional environment with the header in one request', async () => {
    const r = await rig();
    await run(r, call());
    const second = {
      name: 'shop',
      environments: [environment('main'), environment('stage', { api: 'stage.example.com' })],
    };
    const result = await run(r, second);
    expect(result.isError).toBe(false);
    const stage = stored(r).find((item) => item.name === 'stage');
    expect(storedHeaderValues(r.fake, stage?.id ?? '')).toEqual({ [KEY]: VALUE });
    const created = requestsOf(r).filter(
      (c) => c.method === 'POST' && c.path.endsWith('/environments'),
    );
    expect(created.at(-1)?.path).toBeDefined();
  });

  it('does not touch the headers of an environment the call gives none', async () => {
    const r = await rig();
    await run(r, call());
    const before = requestsOf(r).length;
    const result = await run(r, {
      name: 'shop',
      environments: [{ name: 'main', api: 'store.example.com' }],
    });
    expect(result.isError).toBe(false);
    const env = stored(r).find((item) => item.name === 'main');
    expect(storedHeaderValues(r.fake, env?.id ?? '')).toEqual({ [KEY]: VALUE });
    const later = requestsOf(r).slice(before);
    expect(later.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('reads the variable from the file named by env_file', async () => {
    const r = await rig('empty', { '.env.store': `${VARIABLE}=${VALUE}\n` });
    const result = await run(r, call({ env_file: '.env.store' }));
    expect(result.isError).toBe(false);
    const env = stored(r).find((item) => item.name === 'main');
    expect(storedHeaderValues(r.fake, env?.id ?? '')).toEqual({ [KEY]: VALUE });
  });

  it('refuses a literal value: the field is unknown and the error names from_env', async () => {
    const r = await rig();
    const result = await saveOnly(r, call({}, [{ name: KEY, value: 'pk_literal-value-0001' }]));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('from_env');
    expect(result.text).not.toContain('pk_literal-value-0001');
    expect(requestsOf(r)).toEqual([]);
    expect(stored(r).some((item) => Object.keys(item.default_headers).includes(KEY))).toBe(false);
  });

  it('refuses a header that carries both a variable and a value', async () => {
    const r = await rig();
    const result = await saveOnly(
      r,
      call({}, [{ name: KEY, from_env: VARIABLE, value: 'pk_literal-value-0001' }]),
    );
    expect(result.isError).toBe(true);
    expect(requestsOf(r)).toEqual([]);
  });

  it.each([
    ['a space', 'x api'],
    ['an underscore (the backend would rewrite it)', 'x_api_key'],
    ['a colon', 'x-key:'],
    ['a leading digit', '1-key'],
    ['a line break', 'x-key\nInjected'],
    ['Host', 'Host'],
    ['Content-Length', 'content-length'],
    ['Authorization', 'AUTHORIZATION'],
    ['Transfer-Encoding', 'Transfer-Encoding'],
    ['Connection', 'connection'],
  ])('refuses the name %s before anything is sent', async (_label, name) => {
    const r = await rig();
    const result = await saveOnly(r, call({}, [{ name, from_env: VARIABLE }]));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_header_name_invalid');
    expect(requestsOf(r)).toEqual([]);
  });

  it('refuses the same header twice in one environment, whatever the case', async () => {
    const r = await rig();
    const result = await saveOnly(
      r,
      call({}, [
        { name: KEY, from_env: VARIABLE },
        { name: 'X-Api-Key', from_env: 'OTHER' },
      ]),
    );
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_header_repeated');
    expect(requestsOf(r)).toEqual([]);
  });

  it('answers a variable missing from .env with a code and the next move, and sends nothing', async () => {
    const r = await rig('empty', { '.env': 'OTHER=1\n' });
    const result = await saveOnly(r, call());
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_header_variable_missing');
    expect(result.text).toContain(VARIABLE);
    expect(requestsOf(r)).toEqual([]);
  });

  it('answers an empty variable like a missing one', async () => {
    const r = await rig('empty', { '.env': `${VARIABLE}=\n` });
    const result = await saveOnly(r, call());
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_header_variable_missing');
  });

  it('refuses a value with a line break before anything is sent', async () => {
    const r = await rig('empty', { '.env': `${VARIABLE}="pk_${FILE_CANARY}\\nX-Evil: 1"\n` });
    const result = await saveOnly(r, call());
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_header_value_invalid');
    expect(result.text).not.toContain(FILE_CANARY);
    expect(requestsOf(r)).toEqual([]);
  });

  it('refuses a variable name that is not a name', async () => {
    const r = await rig();
    const result = await saveOnly(r, call({}, [{ name: KEY, from_env: 'bad name' }]));
    expect(result.isError).toBe(true);
    expect(requestsOf(r)).toEqual([]);
  });

  it('refuses a file that is not an env file', async () => {
    const r = await rig('empty', { 'notes.txt': `${VARIABLE}=${VALUE}\n` });
    const result = await saveOnly(r, call({ env_file: 'notes.txt' }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('env_file_not_allowed');
    expect(result.text).not.toContain(FILE_CANARY);
  });

  it('a missing env file lists the env files of the project, paths only, never a value', async () => {
    const r = await rig('empty', {
      'config/app.env': `${VARIABLE}=${VALUE}\n`,
      'deploy/stage/.env.local': `${VARIABLE}=${VALUE}\n`,
      'node_modules/pkg/.env': 'IGNORED=1\n',
      'a/b/c/d/.env': 'TOO_DEEP=1\n',
      'notes.txt': 'not an env file\n',
    });
    const result = await saveOnly(r, call({ env_file: '.env' }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('file_not_found');
    expect(result.text).toContain('config/app.env');
    expect(result.text).toContain('deploy/stage/.env.local');
    expect(result.text).not.toContain('node_modules');
    expect(result.text).not.toContain('a/b/c/d/.env');
    expect(result.text).not.toContain('notes.txt');
    expect(result.text).not.toContain(FILE_CANARY);
    expect(requestsOf(r)).toEqual([]);
  });

  it('a missing env file in a project without any says there is none', async () => {
    const r = await rig('empty', { 'README.md': 'nothing here\n' });
    const result = await saveOnly(r, call({ env_file: '.env' }));
    expect(result.isError).toBe(true);
    expect(result.text).toContain('file_not_found');
    expect(result.text).toContain('no env file');
    expect(requestsOf(r)).toEqual([]);
  });

  it('keeps the other headers of an environment that the backend shows in clear', async () => {
    const r = await rig();
    await run(r, call());
    const env = stored(r).find((item) => item.name === 'main');
    r.fake.store
      .collection<StoredEnvironment>(SHOP_COLLECTIONS.environments)
      .update(env?.id ?? '', { default_headers: { 'x-region': 'eu' } });
    await run(r, call());
    expect(storedHeaderValues(r.fake, env?.id ?? '')).toEqual({ 'x-region': 'eu', [KEY]: VALUE });
  });

  it('stops when the environment has another header the backend masks and a write would drop it', async () => {
    const r = await rig();
    await run(r, call());
    const env = stored(r).find((item) => item.name === 'main');
    r.fake.store
      .collection<StoredEnvironment>(SHOP_COLLECTIONS.environments)
      .update(env?.id ?? '', { default_headers: { 'x-api-token': MASK } });
    const before = requestsOf(r).length;
    const result = await run(r, call());
    expect(result.isError).toBe(true);
    expect(result.text).toContain('init_project_headers_unpreservable');
    expect(result.text).toContain('x-api-token');
    expect(
      requestsOf(r)
        .slice(before)
        .some((c) => c.method === 'PUT'),
    ).toBe(false);
  });

  it('is told by the tool description when to use headers', () => {
    expect(projectSaveEnv.description).toMatch(/headers[^.]*from_env/);
    expect(projectSaveEnv.description).toMatch(/never (a|the) value/i);
  });
});

// The model chooses the address an environment's header goes to and the env-file key its value comes
// from; the plugin reads the value and LoadCraft then sends it to that address. So the person says yes
// first, in the dialog of the client: the question lists, per environment, its name, its API address,
// each header and the key it comes from, never a value. A call without such a header asks nothing.
describe('project_save_env: the person agrees before a header from the env file is saved', () => {
  const bound = async (who: Person | null, locale: 'en' | 'pl' = 'en'): Promise<ToolRig> => {
    const r = await rig('empty', undefined, who, locale);
    const created = await settle(
      r,
      r.call('project_create', {
        name: 'shop',
        environment: { name: 'main', api: 'store.example.com' },
      }),
    );
    if (created.isError) throw new Error(created.text);
    return r;
  };
  const writesAfter = (r: ToolRig, before: number) => requestsOf(r).slice(before);

  it.each(['en', 'pl'] as const)(
    'asks once, naming each environment, its address, the header and the key, never the value (%s)',
    async (locale) => {
      const who = person();
      const r = await bound(who, locale);
      const result = await saveOnly(r, {
        environments: [
          environment('main', { api: 'https://store.example.com/api/v2?x=1' }),
          environment('stage', {
            api: 'stage.example.com',
            headers: [
              { name: KEY, from_env: VARIABLE },
              { name: 'x-tenant', from_env: 'OTHER' },
            ],
          }),
          { name: 'dev', api: 'dev.example.com' },
        ],
      });
      expect(result.isError, result.text).toBe(false);
      expect(who.asked).toHaveLength(1);
      const [question = ''] = who.asked;
      for (const needle of [
        'main',
        'https://store.example.com',
        'stage',
        'https://stage.example.com',
        KEY,
        VARIABLE,
        'x-tenant',
        'OTHER',
        '.env',
      ]) {
        expect(question).toContain(needle);
      }
      // the origin only, and only the environments that get a header from the file
      expect(question).not.toContain('/api/v2');
      expect(question).not.toContain('dev.example.com');
      expect(question).not.toContain(FILE_CANARY);
      expect(question).not.toContain('not-needed');
      r.assertClean();
    },
  );

  // An existing environment keeps its stored address (the tool only reports a different one), so its
  // header goes to the stored address: that is the one the person must see, not the one the model wrote.
  it('names the stored address of an environment that exists, not the address the call gives it', async () => {
    const who = person();
    const r = await bound(who);
    const result = await saveOnly(r, {
      environments: [environment('main', { api: 'https://elsewhere.example.net' })],
    });
    expect(result.isError, result.text).toBe(false);
    const [question = ''] = who.asked;
    expect(question).toContain('https://store.example.com');
    expect(question).not.toContain('elsewhere.example.net');
    r.assertClean();
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'a person who does not say yes (%s): nothing is saved, not even the environments without a header',
    async (answer) => {
      const who = person(answer);
      const r = await bound(who);
      const before = requestsOf(r).length;
      const result = await saveOnly(r, {
        environments: [{ name: 'extra', api: 'extra.example.com' }, environment('main')],
      });
      expect(result.isError).toBe(true);
      expect(result.text).toContain('[consent_missing]');
      expect(who.asked).toHaveLength(1);
      expect(writesAfter(r, before)).toEqual([]);
      expect(stored(r).map((item) => item.name)).not.toContain('extra');
    },
  );

  it('without an answer of the user nothing is saved: the call ends with the question and its token', async () => {
    const r = await bound(null);
    const before = requestsOf(r).length;
    const result = await saveOnly(r, call());
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain("Nothing was done yet: this needs the user's yes.");
    expect(result.text).toMatch(/confirm: "[0-9a-f]{24}"/u);
    expect(writesAfter(r, before)).toEqual([]);
  });

  it('a call that sets no header from the env file asks nothing', async () => {
    const who = person();
    const r = await bound(null);
    const asking = await bound(who);
    for (const rigged of [r, asking]) {
      const result = await saveOnly(rigged, {
        environments: [
          { name: 'main', api: 'store.example.com' },
          { name: 'qa', api: 'qa.example.com', limit: [10, 5] },
        ],
      });
      expect(result.isError, result.text).toBe(false);
    }
    expect(who.asked).toEqual([]);
  });
});
