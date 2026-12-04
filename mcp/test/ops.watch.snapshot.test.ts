// An observation of process_watch is one reading of the state file: the cursor (epoch, revision), the operations, the
// bars and the digest come from the same read, and the file is parsed once per observation.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { ToolContext } from '../src/context.js';
import { createLogger } from '../src/log.js';
import { observe } from '../src/ops/watch.js';
import { createStateCache, type StateCache } from '../src/workspace/cache.js';
import { createProcessStore } from '../src/workspace/reducer.js';
import { createTestClock } from './helpers/clock.js';
import { noopSecretScope } from './helpers/scope.js';

const START = Date.parse('2026-12-02T10:00:00Z');
const PROJECT = '11111111-1111-4111-8111-111111111111';
const RUN = 'test_run:0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function workspace(): Promise<{ root: string; state: StateCache }> {
  const root = mkdtempSync(join(tmpdir(), 'watch-snapshot-'));
  dirs.push(root);
  await createProcessStore(root, {
    secrets: noopSecretScope(),
    clock: { now: () => START },
  }).applyUpdate(
    PROJECT,
    { checks: { project: { created: { ok: true } } } },
    { tool: 'test_tool' },
  );
  const state = createStateCache(root, {
    logger: createLogger({ level: 'error', sink: () => undefined }),
    secrets: noopSecretScope(),
    clock: { now: () => START },
  });
  return { root, state };
}

const stateFile = (root: string): string => join(root, 'loadcraft', '.cache', 'state.json');

/** Another session's write: one more revision and a row of a running test. */
function anotherWrite(root: string): void {
  const file = stateFile(root);
  const data = JSON.parse(readFileSync(file, 'utf8')) as {
    revision: number;
    process: Record<string, { operations: unknown[] }>;
  };
  data.revision += 1;
  data.process[PROJECT]?.operations.push({
    handle: RUN,
    kind: 'test_run',
    module: 'run',
    tool: 'run_start',
    status: 'running',
    started_at: new Date(START).toISOString(),
    updated_at: new Date(START).toISOString(),
  });
  writeFileSync(file, JSON.stringify(data));
}

const ctxOf = (state: Pick<StateCache, 'snapshot'>): ToolContext =>
  ({ state, clock: createTestClock(START) }) as unknown as ToolContext;

describe('an observation of process_watch', () => {
  it('reads the state through one snapshot: no other reader of the state is called', async () => {
    const { state } = await workspace();
    let snapshots = 0;
    // every reader but `snapshot` throws: the observation may use the snapshot alone
    const only = new Proxy(state, {
      get(target, key) {
        if (key === 'snapshot') {
          return () => {
            snapshots += 1;
            return target.snapshot();
          };
        }
        return () => {
          throw new Error(`observe read the state again through ${String(key)}`);
        };
      },
    });
    const seen = observe(ctxOf(only), { start: 'abcdef01', seq: 0 });
    expect(snapshots).toBe(1);
    expect(seen.cursor.revision).toBe(state.revision());
  });

  it('a snapshot stays the file as it was read: a write after it changes none of its values', async () => {
    const { root, state } = await workspace();
    const view = state.snapshot();
    const revision = view.revision();
    const digest = view.contentDigest();
    anotherWrite(root);
    expect(view.revision()).toBe(revision);
    expect(view.runningOperations()).toEqual([]);
    expect(view.contentDigest()).toBe(digest);
    // the cache itself reads the new file
    expect(state.revision()).toBe(revision + 1);
    expect(state.runningOperations().map((row) => row.handle)).toEqual([RUN]);
  });
});
