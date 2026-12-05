// The payload of a long operation (the `saved` data `process_wait` resumes from) lives in the row of the operation:
// process[key].operations[i].payload. The `operations` section of the cache is a view over those rows.
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolError } from '../../src/errors.js';
import { createLogger } from '../../src/log.js';
import { listOperations, recordOperation } from '../../src/ops/operation.js';
import { Secret } from '../../src/secret.js';
import { createStateCache, type StateCache } from '../../src/workspace/cache.js';
import { LIMITS } from '../../src/workspace/processState.js';
import { processKey } from '../../src/workspace/processKey.js';
import { createProcessStore } from '../../src/workspace/reducer.js';
import { CallSecretScope } from '../../src/workspace/secrets.js';
import { CANARY } from '../helpers/canary.js';

const START = Date.parse('2026-03-01T12:00:00.000Z');
const HANDLE = 'test_run:r-1';

let root: string;
let scope: CallSecretScope;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lc-payload-')));
  scope = new CallSecretScope(createLogger({ level: 'error', sink: () => undefined }));
  scope.add(CANARY);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const cache = (): StateCache =>
  createStateCache(root, {
    logger: createLogger({ level: 'error', sink: () => undefined }),
    secrets: scope,
    clock: { now: () => START },
    tool: 'run_start',
  });
const fileText = (): string => readFileSync(join(root, 'loadcraft/.cache/state.json'), 'utf8');
interface RowFile {
  handle: string;
  status: string;
  payload?: unknown;
}
const rows = (): RowFile[] =>
  Object.values(
    (JSON.parse(fileText()) as { process: Record<string, { operations: RowFile[] }> }).process,
  ).flatMap((p) => p.operations);
const entry = (id: string, saved: unknown) => ({ kind: 'test_run', id, startedAt: START, saved });

describe('the payload of an operation', () => {
  it('is saved in the row, and the section reads it back as the entry the tools know', async () => {
    const c = cache();
    await c.set('operations', HANDLE, entry('r-1', { follow: true, n: 3 }));
    expect(rows()).toMatchObject([
      { handle: HANDLE, status: 'running', payload: { follow: true, n: 3 } },
    ]);
    expect(c.get('operations', HANDLE)).toEqual({
      savedAt: START,
      value: { kind: 'test_run', id: 'r-1', startedAt: START, saved: { follow: true, n: 3 } },
    });
    expect(c.entries('operations').map(([handle]) => handle)).toEqual([HANDLE]);
    expect(listOperations(c)).toEqual([
      { handle: HANDLE, kind: 'test_run', id: 'r-1', startedAt: START },
    ]);
    expect(fileText()).not.toContain('opPayloads');
  });

  it('is replaced by the next save and keeps the status the reducer gave the row', async () => {
    const c = cache();
    await c.set('operations', HANDLE, entry('r-1', { stage: 1 }));
    await createProcessStore(root, { secrets: scope, clock: { now: () => START } }).applyUpdate(
      processKey(root, undefined),
      { operations: [{ handle: HANDLE, status: 'waiting_user' }] },
      { tool: 'run_start' },
    );
    await c.set('operations', HANDLE, entry('r-1', { stage: 2 }));
    expect(rows()).toMatchObject([
      { handle: HANDLE, status: 'waiting_user', payload: { stage: 2 } },
    ]);
  });

  it('a kind that saves nothing has a row and no payload; its entry still exists', async () => {
    const c = cache();
    await recordOperation(c, { kind: 'test_run', id: 'r-1', startedAt: START, saved: undefined });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).not.toHaveProperty('payload');
    expect(c.get('operations', HANDLE)?.value).toEqual({
      kind: 'test_run',
      id: 'r-1',
      startedAt: START,
    });
  });

  it('goes with the row: delete removes both', async () => {
    const c = cache();
    await c.set('operations', HANDLE, entry('r-1', { a: 1 }));
    await c.delete('operations', HANDLE);
    expect(rows()).toEqual([]);
    expect(c.get('operations', HANDLE)).toBeUndefined();
  });

  it('is dropped when the row ends, in the write of the end; the row stays with its status', async () => {
    const c = cache();
    await c.set('operations', HANDLE, entry('r-1', { a: 1 }));
    c.endOperation({
      handle: HANDLE,
      status: 'done',
      updated_at: new Date(START + 1000).toISOString(),
    });
    // until the end is written the file still holds the payload, and this call no longer sees the entry
    expect(rows()[0]).toHaveProperty('payload');
    expect(c.get('operations', HANDLE)).toBeUndefined();
    const ended = c.endedOperations();
    expect(ended).toBeDefined();
    await createProcessStore(root, {
      secrets: scope,
      clock: { now: () => START + 1000 },
    }).applyUpdate(processKey(root, undefined), ended ?? {}, { tool: 'process_wait' });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({ handle: HANDLE, status: 'done' });
    expect(rows()[0]).not.toHaveProperty('payload');
    expect(cache().get('operations', HANDLE)).toBeUndefined();
  });

  it('refuses a secret: a Secret object, and a value a registered secret appears in', async () => {
    const c = cache();
    const object = await c
      .set('operations', HANDLE, entry('r-1', { token: new Secret('abc') }))
      .catch((e: unknown) => e);
    expect(object).toBeInstanceOf(ToolError);
    expect((object as ToolError).code).toBe('secret_not_storable');
    const text = await c
      .set('operations', HANDLE, entry('r-1', { note: `has ${CANARY}` }))
      .catch((e: unknown) => e);
    expect(text).toBeInstanceOf(ToolError);
    expect((text as ToolError).code).toBe('internal_secret_in_state');
    expect(() => fileText()).toThrow();
  });

  it('is limited in size: over LIMITS.op_payload_kb the save fails and the file stays as it was', async () => {
    const c = cache();
    await c.set('operations', HANDLE, entry('r-1', { small: true }));
    const before = fileText();
    const big = 'x'.repeat(LIMITS.op_payload_kb * 1024 + 1);
    const error = await c.set('operations', HANDLE, entry('r-1', { big })).catch((e: unknown) => e);
    expect((error as ToolError).code).toBe('state_update_invalid');
    expect(fileText()).toBe(before);
  });

  it('takes the entry of an operation under its own handle only', async () => {
    const c = cache();
    for (const [key, value] of [
      ['not-a-handle', entry('x', {})],
      ['mystery:x', { kind: 'mystery', id: 'x', startedAt: START }],
      ['test_run:other', entry('mismatch', {})],
      ['test_run:no-start', { kind: 'test_run', id: 'no-start' }],
    ] as const) {
      const error = await c.set('operations', key, value).catch((e: unknown) => e);
      expect((error as ToolError).code, key).toBe('internal_error');
    }
    expect(() => fileText()).toThrow();
  });

  it('has no room for a 51st running operation: the save fails instead of losing the payload quietly', async () => {
    const c = cache();
    for (let i = 0; i < LIMITS.operations; i += 1) {
      await c.set('operations', `test_run:r-${String(i)}`, entry(`r-${String(i)}`, { i }));
    }
    const error = await c
      .set('operations', 'test_run:extra', entry('extra', {}))
      .catch((e: unknown) => e);
    expect((error as ToolError).code).toBe('internal_error');
    expect(rows()).toHaveLength(LIMITS.operations);
  });
});
