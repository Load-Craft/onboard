// `epoch` of the state file: a random id made when the file is created (a missing file, or the reset of a file of an
// older schema to `state.json.bak`), kept by every later write. A client that sees a different epoch knows the file
// is another one, so a revision counted from zero again is not an older answer.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../src/log.js';
import { State } from '../src/workspace/processState.js';
import { createStateCache } from '../src/workspace/cache.js';
import { createProcessStore } from '../src/workspace/reducer.js';
import { noopSecretScope } from './helpers/scope.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OTHER = '77777777-7777-4777-8777-777777777777';
const TOOL = { tool: 'test_tool' };
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;
const EPOCH = /^[0-9a-f]{16}$/;
const statePath = join('loadcraft', '.cache', 'state.json');

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lc-epoch-')));
  mkdirSync(join(root, 'loadcraft', '.cache'), { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const store = () =>
  createProcessStore(root, { secrets: noopSecretScope(), clock: { now: () => 1_000_000 } });
const cache = () =>
  createStateCache(root, {
    logger: createLogger({ level: 'error', sink: () => undefined }),
    secrets: noopSecretScope(),
    clock: { now: () => 1_000_000 },
  });
const fileOf = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(root, statePath), 'utf8')) as Record<string, unknown>;

describe('epoch of the state file', () => {
  it('is optional in the schema and must be a short hex id', () => {
    expect(State.parse({ schema: 4 }).epoch).toBeUndefined();
    expect(State.parse({ schema: 4, epoch: 'aaaa1111bbbb2222' }).epoch).toBe('aaaa1111bbbb2222');
    expect(State.safeParse({ schema: 4, epoch: 'not hex!' }).success).toBe(false);
    expect(State.safeParse({ schema: 4, epoch: 'a'.repeat(100) }).success).toBe(false);
  });

  it('a fresh file gets an epoch with its first write, and every later write keeps it', async () => {
    const s = store();
    expect(s.readState().epoch).toBeUndefined();
    await s.applyUpdate(PROJECT, TOUCH, TOOL);
    const epoch = fileOf()['epoch'];
    expect(epoch).toMatch(EPOCH);
    await s.applyUpdate(OTHER, TOUCH, TOOL);
    await cache().set('drafts', 'k', 'v');
    expect(fileOf()['epoch']).toBe(epoch);
    expect(cache().epoch()).toBe(epoch);
    expect(s.readState().epoch).toBe(epoch);
  });

  it('is not derived from the workspace: two fresh files get different epochs', async () => {
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    const first = fileOf()['epoch'];
    rmSync(join(root, statePath));
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(fileOf()['epoch']).toMatch(EPOCH);
    expect(fileOf()['epoch']).not.toBe(first);
    expect(fileOf()['revision']).toBe(1);
  });

  it('a schema 4 file written before epochs gets one with the next write', async () => {
    writeFileSync(join(root, statePath), `${JSON.stringify({ schema: 4, revision: 5 })}\n`);
    expect(store().readState().epoch).toBeUndefined();
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(fileOf()['epoch']).toMatch(EPOCH);
    expect(fileOf()['revision']).toBe(6);
  });

  it('the reset of an older file to state.json.bak starts a new epoch, and a second reset another', async () => {
    writeFileSync(
      join(root, statePath),
      `${JSON.stringify({ schema: 3, epoch: 'aaaa1111bbbb2222' })}\n`,
    );
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    const first = fileOf()['epoch'];
    expect(first).toMatch(EPOCH);
    expect(first).not.toBe('aaaa1111bbbb2222');
    writeFileSync(join(root, statePath), `${JSON.stringify({ schema: 2 })}\n`);
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(fileOf()['epoch']).toMatch(EPOCH);
    expect(fileOf()['epoch']).not.toBe(first);
  });

  it('a file moved aside as unreadable starts a new epoch', async () => {
    const s = cache();
    await s.set('drafts', 'k', 'v');
    const before = fileOf()['epoch'];
    writeFileSync(join(root, statePath), 'not json');
    expect(cache().epoch()).toBeUndefined();
    await cache().set('drafts', 'k', 'v');
    expect(fileOf()['epoch']).toMatch(EPOCH);
    expect(fileOf()['epoch']).not.toBe(before);
  });
});
