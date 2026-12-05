// `revision` of the state file: a counter of the writes of the whole file, shared by every session that writes it.
// Every write raises it by one, from the value the file holds under the lock; a write that changes nothing leaves it.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../src/log.js';
import { createStateCache } from '../src/workspace/cache.js';
import { createProcessStore, type ProcessStore } from '../src/workspace/reducer.js';
import { noopSecretScope } from './helpers/scope.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const OTHER = '77777777-7777-4777-8777-777777777777';
const TOOL = { tool: 'test_tool' };
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lc-revision-')));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const open = (): ProcessStore =>
  createProcessStore(root, { secrets: noopSecretScope(), clock: { now: () => 1_000_000 } });
const revisionInFile = (): number | undefined =>
  (
    JSON.parse(readFileSync(join(root, 'loadcraft/.cache/state.json'), 'utf8')) as {
      revision?: number;
    }
  ).revision;

describe('revision of the state file', () => {
  it('starts at 0 for a missing file, is 1 after the first write and rises by one on each write', async () => {
    const store = open();
    expect(store.readState().revision).toBe(0);
    await store.applyUpdate(PROJECT, TOUCH, TOOL);
    expect(revisionInFile()).toBe(1);
    await store.applyUpdate(PROJECT, { add: { flow_ids: [OTHER] } }, TOOL);
    expect(revisionInFile()).toBe(2);
    await store.applyUpdate(OTHER, TOUCH, TOOL);
    expect(revisionInFile()).toBe(3);
    expect(store.readState().revision).toBe(3);
  });

  it('a write that changes nothing does not move it', async () => {
    const store = open();
    await store.applyUpdate(PROJECT, TOUCH, TOOL);
    const result = await store.writeState((state) => state);
    expect(result.written).toBe(false);
    await store.applyUpdate(PROJECT, {}, TOOL);
    expect(revisionInFile()).toBe(1);
  });

  it('a change cannot set it: the store counts', async () => {
    const store = open();
    await store.applyUpdate(PROJECT, TOUCH, TOOL);
    await store.writeState((state) => ({ ...state, revision: 99, bound_project_id: PROJECT }));
    expect(revisionInFile()).toBe(2);
    await store.writeState((state) => ({ ...state, revision: 0, bound_project_id: OTHER }));
    expect(revisionInFile()).toBe(3);
  });

  it('every kind of write counts, the progress bar of a call (callProgress) too', async () => {
    const cache = createStateCache(root, {
      logger: createLogger({ level: 'error', sink: () => undefined }),
      secrets: noopSecretScope(),
      clock: { now: () => 1_000_000 },
    });
    await cache.set('drafts', 'k', 'v');
    expect(revisionInFile()).toBe(1);
    await cache.setProgress('call-1', { tool: 'run_wait', stage: 'running', startedAt: 1_000_000 });
    expect(revisionInFile()).toBe(2);
    await cache.deleteProgress('call-1');
    expect(revisionInFile()).toBe(3);
    await cache.delete('drafts', 'k');
    expect(revisionInFile()).toBe(4);
  });

  it('two writers on one file (two stores, as two sessions): never repeated, never lower, one per write', async () => {
    const first = open();
    const second = open();
    const seen: number[] = [];
    const note = (revision: number): void => {
      seen.push(revision);
    };
    const rounds = 15;
    const run = async (store: ProcessStore, key: string): Promise<void> => {
      for (let i = 0; i < rounds; i += 1) {
        const result = await store.writeState((state, now) => ({
          ...state,
          drafts: { ...state.drafts, [`${key}-${String(i)}`]: { savedAt: now, value: i } },
        }));
        note(result.state.revision);
        // what the file holds is never below what this writer was told
        expect(revisionInFile() ?? 0).toBeGreaterThanOrEqual(result.state.revision);
      }
    };
    await Promise.all([run(first, 'a'), run(second, 'b')]);
    expect(revisionInFile()).toBe(2 * rounds);
    // all values distinct: no two writes got the same revision
    expect(new Set(seen).size).toBe(2 * rounds);
    expect(Math.max(...seen)).toBe(2 * rounds);
    expect(open().readState().revision).toBe(2 * rounds);
  });

  it('a second writer continues from the revision the first left', async () => {
    await open().applyUpdate(PROJECT, TOUCH, TOOL);
    await open().applyUpdate(OTHER, TOUCH, TOOL);
    await open().applyUpdate(PROJECT, { add: { flow_ids: [OTHER] } }, TOOL);
    expect(revisionInFile()).toBe(3);
  });
});
