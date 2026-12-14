// An environment LoadCraft cannot reach is refused before anything is written: a local or private
// address unless the call carries `private_address: "instance_allows"` (the user confirmed the
// instance runs with BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1), link-local and host.docker.internal
// always. And the repair of a stored address: `change_address: true`, after the person's yes.
import { describe, expect, it } from 'vitest';

import { projectCreate } from '../src/tools/project/create.js';
import { projectSaveEnv } from '../src/tools/project/saveEnv.js';
import { instanceIsLocal, privateKind } from '../src/tools/project/privateAddress.js';
import { registerLookupRoutes } from './fake-backend/routes/lookup.js';
import { registerProjectRoutes } from './fake-backend/routes/projects.js';
import { registerSetupRoutes } from './fake-backend/routes/setup.js';
import type { Fake } from './fake-backend/server.js';
import { seedShop, SHOP_COLLECTIONS } from './fake-backend/worlds/shop.js';
import { settleClock } from './helpers/clock.js';
import { toolRig, type RigCallResult, type ToolRig } from './helpers/rig.js';
import { answering, person, type Person } from './helpers/consentPerson.js';

interface StoredEnvironment {
  id: string;
  name: string;
  base_url: string;
  frontend_url?: string | null;
}

interface StoredProject {
  id: string;
  name: string;
}

const LOCAL_INSTANCE = 'http://localhost:5173';

const world = (fake: Fake): void => {
  registerLookupRoutes(fake);
  registerProjectRoutes(fake);
  registerSetupRoutes(fake);
  seedShop(fake.store, { stage: 'empty' });
};

const rig = (
  options: { instance?: string; who?: Person | null; locale?: 'en' | 'pl' } = {},
): Promise<ToolRig> => {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [projectCreate, projectSaveEnv],
    world,
    env: {
      LOADCRAFT_LOCALE: options.locale ?? 'en',
      ...(options.instance === undefined ? {} : { LOADCRAFT_URL: options.instance }),
    },
    files: {},
    ...(who === null ? {} : { elicit: answering(who) }),
  });
};

const settle = (r: ToolRig, call: Promise<RigCallResult>): Promise<RigCallResult> =>
  settleClock(r, call, { limitMs: 120_000 });

const create = (r: ToolRig, environment: Record<string, unknown>) =>
  settle(r, r.call('project_create', { name: 'shop', environment }));

const save = (r: ToolRig, environments: readonly Record<string, unknown>[]) =>
  settle(r, r.call('project_save_env', { environments }));

const environments = (r: ToolRig): StoredEnvironment[] =>
  r.fake.store.collection<StoredEnvironment>(SHOP_COLLECTIONS.environments).list();

const projects = (r: ToolRig): StoredProject[] =>
  r.fake.store.collection<StoredProject>(SHOP_COLLECTIONS.projects).list();

const writes = (r: ToolRig) =>
  r.fake.calls.filter((call) => call.method !== 'GET' && call.method !== 'HEAD');

describe('privateKind: what the address alone tells', () => {
  it.each([
    ['http://localhost:9000', 'loopback'],
    ['http://api.localhost', 'loopback'],
    ['http://127.0.0.1:9000', 'loopback'],
    ['http://127.8.0.1', 'loopback'],
    ['http://0.0.0.0:3000', 'loopback'],
    ['http://[::1]:3000', 'loopback'],
    ['http://[::ffff:127.0.0.1]', 'loopback'],
    ['http://10.1.2.3', 'private'],
    ['http://172.16.0.1', 'private'],
    ['http://172.31.255.1', 'private'],
    ['http://192.168.1.10:8080', 'private'],
    ['http://[fd00::1]', 'private'],
    ['http://app.local', 'private'],
    ['http://intranet', 'private'],
    ['http://169.254.169.254', 'link_local'],
    ['http://[fe80::1]', 'link_local'],
    ['http://host.docker.internal:3000', 'container_host'],
  ])('%s is %s', (url, kind) => {
    expect(privateKind(url)).toBe(kind);
  });

  it.each([
    'https://app.example.com',
    'https://api.perf.example.com:8443/v1',
    'http://172.32.0.1',
    'http://8.8.8.8',
    'http://localhost.example.com',
  ])('%s is not told private', (url) => {
    expect(privateKind(url)).toBeUndefined();
  });

  it('knows a local instance from its address', () => {
    expect(instanceIsLocal('http://localhost:5173')).toBe(true);
    expect(instanceIsLocal('http://192.168.0.5')).toBe(true);
    expect(instanceIsLocal('https://app.loadcraft.io')).toBe(false);
  });
});

describe('project_create: no project with an environment LoadCraft cannot reach', () => {
  it.each(['en', 'pl'] as const)(
    'refuses localhost on a local instance before the project exists, naming the opt-in and the setting (%s)',
    async (locale) => {
      const r = await rig({ instance: LOCAL_INSTANCE, locale });
      const result = await create(r, { name: 'local', api: 'http://localhost:9000' });
      expect(result.isError).toBe(true);
      expect(result.text).toContain('[env_address_private]');
      expect(result.text).toContain('http://localhost:9000');
      expect(result.text).toContain('BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1');
      expect(result.text).toContain('private_address: "instance_allows"');
      expect(projects(r).map((item) => item.name)).not.toContain('shop');
      expect(writes(r)).toEqual([]);
    },
  );

  it('refuses a private frontend address too', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const result = await create(r, {
      name: 'local',
      api: 'https://api.example.com',
      frontend: 'http://192.168.1.10:3000',
    });
    expect(result.text).toContain('[env_address_private]');
    expect(writes(r)).toEqual([]);
  });

  it('a remote instance gets its own code: it cannot reach the address at all', async () => {
    const r = await rig();
    const result = await create(r, { name: 'local', api: 'localhost:9000' });
    expect(result.text).toContain('[env_address_private_remote_instance]');
    expect(result.text).toContain('https://app.loadcraft.io');
    expect(writes(r)).toEqual([]);
  });

  it('creates the project with the opt-in the user confirmed', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const result = await create(r, {
      name: 'local',
      api: 'http://localhost:9000',
      private_address: 'instance_allows',
    });
    expect(result.isError, result.text).toBe(false);
    expect(environments(r).map((item) => item.base_url)).toContain('http://localhost:9000');
  });

  it('refuses host.docker.internal even with the opt-in, naming the localhost address to store', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const result = await create(r, {
      name: 'local',
      api: 'http://host.docker.internal:9000/api',
      private_address: 'instance_allows',
    });
    expect(result.text).toContain('[env_address_container_host]');
    expect(result.text).toContain('http://localhost:9000');
    expect(writes(r)).toEqual([]);
  });

  it('refuses a link-local address even with the opt-in', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const result = await create(r, {
      name: 'local',
      api: 'http://169.254.10.10',
      private_address: 'instance_allows',
    });
    expect(result.text).toContain('[env_address_link_local]');
    expect(writes(r)).toEqual([]);
  });

  it('refuses an opt-in that is not the literal', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const result = await create(r, {
      name: 'local',
      api: 'http://localhost:9000',
      private_address: true,
    });
    expect(result.isError).toBe(true);
    expect(writes(r)).toEqual([]);
  });
});

describe('project_save_env: private addresses and the repair of a stored address', () => {
  const bound = async (who: Person | null = person()): Promise<ToolRig> => {
    const r = await rig({ instance: LOCAL_INSTANCE, who });
    const created = await create(r, { name: 'main', api: 'store.example.com' });
    if (created.isError) throw new Error(created.text);
    return r;
  };

  it('refuses a new environment on a private address before anything is written', async () => {
    const r = await bound();
    const before = writes(r).length;
    const result = await save(r, [
      { name: 'main', api: 'store.example.com' },
      { name: 'dev', api: 'http://10.0.0.5:8080' },
    ]);
    expect(result.text).toContain('[env_address_private]');
    expect(writes(r).slice(before)).toEqual([]);
  });

  it('creates it with the opt-in', async () => {
    const r = await bound();
    const result = await save(r, [
      { name: 'dev', api: 'http://10.0.0.5:8080', private_address: 'instance_allows' },
    ]);
    expect(result.isError, result.text).toBe(false);
    expect(environments(r).map((item) => item.name)).toContain('dev');
  });

  it('a different address without change_address is only reported, and names the repair', async () => {
    const r = await bound();
    const result = await save(r, [{ name: 'main', api: 'https://store-v2.example.com' }]);
    expect(result.isError, result.text).toBe(false);
    expect(result.text.replace(/\s+/gu, ' ')).toContain('change_address: true');
    expect(environments(r).find((item) => item.name === 'main')?.base_url).toBe(
      'https://store.example.com',
    );
  });

  it.each(['en', 'pl'] as const)(
    'change_address asks once, with the old and the new address, then replaces both (%s)',
    async (locale) => {
      const who = person();
      const r = await rig({ instance: LOCAL_INSTANCE, who, locale });
      const created = await create(r, {
        name: 'main',
        api: 'store.example.com',
        frontend: 'shop.example.com',
      });
      if (created.isError) throw new Error(created.text);
      const result = await save(r, [
        {
          name: 'main',
          api: 'https://store-v2.example.com',
          frontend: 'https://shop-v2.example.com',
          change_address: true,
        },
      ]);
      expect(result.isError, result.text).toBe(false);
      expect(who.asked).toHaveLength(1);
      const [question = ''] = who.asked;
      for (const needle of [
        'main',
        'https://store.example.com',
        'https://store-v2.example.com',
        'https://shop.example.com',
        'https://shop-v2.example.com',
      ]) {
        expect(question).toContain(needle);
      }
      const main = environments(r).find((item) => item.name === 'main');
      expect(main?.base_url).toBe('https://store-v2.example.com');
      expect(main?.frontend_url).toBe('https://shop-v2.example.com');
      expect(result.text).toContain('https://store-v2.example.com');
    },
  );

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'a person who does not say yes (%s): no address is replaced and nothing else is written',
    async (answer) => {
      const who = person(answer);
      const r = await bound(who);
      const before = writes(r).length;
      const result = await save(r, [
        { name: 'extra', api: 'extra.example.com' },
        { name: 'main', api: 'https://store-v2.example.com', change_address: true },
      ]);
      expect(result.text).toContain('[consent_missing]');
      expect(writes(r).slice(before)).toEqual([]);
      expect(environments(r).find((item) => item.name === 'main')?.base_url).toBe(
        'https://store.example.com',
      );
    },
  );

  it('without an answer of the user nothing is replaced: the call ends with the question', async () => {
    const r = await bound(null);
    const before = writes(r).length;
    const result = await save(r, [
      { name: 'main', api: 'https://store-v2.example.com', change_address: true },
    ]);
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain("Nothing was done yet: this needs the user's yes.");
    expect(result.text).toContain('https://store-v2.example.com');
    expect(writes(r).slice(before)).toEqual([]);
  });

  it('a replacement to a private address needs the opt-in, checked before the question', async () => {
    const who = person();
    const r = await bound(who);
    const before = writes(r).length;
    const refused = await save(r, [
      { name: 'main', api: 'http://localhost:9000', change_address: true },
    ]);
    expect(refused.text).toContain('[env_address_private]');
    expect(who.asked).toEqual([]);
    expect(writes(r).slice(before)).toEqual([]);
    const done = await save(r, [
      {
        name: 'main',
        api: 'http://localhost:9000',
        change_address: true,
        private_address: 'instance_allows',
      },
    ]);
    expect(done.isError, done.text).toBe(false);
    expect(environments(r).find((item) => item.name === 'main')?.base_url).toBe(
      'http://localhost:9000',
    );
  });

  it('change_address with the stored address asks nothing and writes no address', async () => {
    const who = person();
    const r = await bound(who);
    const result = await save(r, [
      { name: 'main', api: 'https://store.example.com/', change_address: true },
    ]);
    expect(result.isError, result.text).toBe(false);
    expect(who.asked).toEqual([]);
  });

  it('a stored environment on a private address is not refused when the call does not replace it', async () => {
    const r = await rig({ instance: LOCAL_INSTANCE });
    const created = await create(r, {
      name: 'local',
      api: 'http://localhost:9000',
      private_address: 'instance_allows',
    });
    if (created.isError) throw new Error(created.text);
    const result = await save(r, [{ name: 'local', api: 'http://localhost:9000', limit: [5, 5] }]);
    expect(result.isError, result.text).toBe(false);
  });
});
