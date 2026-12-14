// The unattended switch (`LOADCRAFT_UNATTENDED`): for a LoadCraft instance on this machine or a
// private network, the server publishes no tool with the host's human-interaction mark, so a
// headless client (a QA container) can reach a load test. A remote instance keeps the mark whatever
// the switch says. The confirmation question of the server itself is untouched.

import { describe, expect, it } from 'vitest';

import { loadConfig } from '../src/config.js';
import { reachesLocalInstance } from '../src/tools/project/privateKind.js';
import { ALL_TOOLS } from '../src/tools/index.js';
import { toolRig } from './helpers/rig.js';

const MARK = 'anthropic/requiresUserInteraction';
const TOKEN = { LOADCRAFT_API_TOKEN: 'lc_test_token_value' };

async function markedTools(env: Record<string, string>): Promise<string[]> {
  const rig = await toolRig({ tools: ALL_TOOLS, world: () => undefined, env });
  return (await rig.session.listTools()).filter((t) => t.meta?.[MARK] === true).map((t) => t.name);
}

describe('reachesLocalInstance', () => {
  it.each([
    'http://localhost:5173',
    'http://127.0.0.1:8001/api/v1',
    'http://10.0.0.5:8001',
    'http://192.168.1.20',
    'http://host.docker.internal:8001/api/v1',
  ])('%s is local', (url) => {
    expect(reachesLocalInstance(url)).toBe(true);
  });

  it.each(['https://app.loadcraft.io', 'https://loadcraft.example.com/api/v1', 'not a url'])(
    '%s is not local',
    (url) => {
      expect(reachesLocalInstance(url)).toBe(false);
    },
  );
});

describe('loadConfig: LOADCRAFT_UNATTENDED', () => {
  const local = { ...TOKEN, LOADCRAFT_URL: 'http://localhost:5173' };

  it('is off by default', () => {
    expect(loadConfig(local, '/w').unattended).toBe(false);
  });

  it.each(['1', 'true'])('"%s" turns it on for a local instance', (value) => {
    expect(loadConfig({ ...local, LOADCRAFT_UNATTENDED: value }, '/w').unattended).toBe(true);
  });

  it.each(['', 'false', '0', 'yes', ' 1 '])('"%s" leaves it off', (value) => {
    expect(loadConfig({ ...local, LOADCRAFT_UNATTENDED: value }, '/w').unattended).toBe(false);
  });

  it('a container reaching the local API through host.docker.internal counts as local', () => {
    const config = loadConfig(
      {
        ...TOKEN,
        LOADCRAFT_URL: 'http://localhost:5173',
        LOADCRAFT_API_URL: 'http://host.docker.internal:8001/api/v1',
        LOADCRAFT_UNATTENDED: 'true',
      },
      '/w',
    );
    expect(config.unattended).toBe(true);
  });

  it('is ignored for a remote instance, without blocking the tools', () => {
    const config = loadConfig({ ...TOKEN, LOADCRAFT_UNATTENDED: 'true' }, '/w');
    expect(config.unattended).toBe(false);
    expect(config.unattendedIgnored).toBe(true);
    expect(config.problems).toEqual([]);
  });

  it('is ignored when only one of the two addresses is local', () => {
    const config = loadConfig(
      {
        ...TOKEN,
        LOADCRAFT_URL: 'http://localhost:5173',
        LOADCRAFT_API_URL: 'https://api.loadcraft.example.com/api/v1',
        LOADCRAFT_UNATTENDED: 'true',
      },
      '/w',
    );
    expect(config.unattended).toBe(false);
    expect(config.unattendedIgnored).toBe(true);
  });
});

describe('the human-interaction mark in tools/list', () => {
  it('is published by default', async () => {
    const marked = await markedTools({ LOADCRAFT_URL: 'http://localhost:5173' });
    expect(marked).toContain('run_start');
    expect(marked).toContain('scenario_generate');
    expect(marked).toContain('project_check_env');
    expect(marked).toContain('data_create_accounts');
  });

  it('is published by no tool when unattended and the instance is local', async () => {
    const marked = await markedTools({
      LOADCRAFT_URL: 'http://localhost:5173',
      LOADCRAFT_API_URL: 'http://host.docker.internal:8001/api/v1',
      LOADCRAFT_UNATTENDED: 'true',
    });
    expect(marked).toEqual([]);
  });

  it('stays when unattended is asked for a remote instance', async () => {
    const marked = await markedTools({ LOADCRAFT_UNATTENDED: 'true' });
    expect(marked).toContain('run_start');
    expect(marked).toContain('data_create_accounts');
  });
});
