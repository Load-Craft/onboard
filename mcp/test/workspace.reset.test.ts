// A state file of an older schema is not migrated: it is kept aside as `state.json.bak` (one backup) and the plugin
// starts from an empty schema 4 state. `project.json` (the binding) is not touched, so the project stays connected.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ToolError } from '../src/errors.js';
import { createLogger } from '../src/log.js';
import { createStateCache } from '../src/workspace/cache.js';
import { writeBinding } from '../src/workspace/binding.js';
import { createProcessStore } from '../src/workspace/reducer.js';
import { noopSecretScope } from './helpers/scope.js';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-03-01T12:00:00.000Z';
const TOOL = { tool: 'test_tool' };
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'lc-reset-')));
  mkdirSync(join(root, 'loadcraft', '.cache'), { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const statePath = join('loadcraft', '.cache', 'state.json');
const abs = (rel: string): string => join(root, rel);
const store = () =>
  createProcessStore(root, { secrets: noopSecretScope(), clock: { now: () => Date.parse(NOW) } });
const cache = () =>
  createStateCache(root, {
    logger: createLogger({ level: 'error', sink: () => undefined }),
    secrets: noopSecretScope(),
    clock: { now: () => Date.parse(NOW) },
  });
const text = (rel: string): string => readFileSync(abs(rel), 'utf8');
const files = (): string[] => readdirSync(abs(join('loadcraft', '.cache'))).sort();

/** A schema 3 file as the previous version wrote it: a process with a card, a payload section, a gate. */
function schema3(marker: string): string {
  const row = {
    handle: 'test_run:r-1',
    kind: 'test_run',
    module: 'run',
    tool: 'run_start',
    status: 'running',
    started_at: NOW,
    updated_at: NOW,
  };
  return `${JSON.stringify({
    schema: 3,
    process: {
      [PROJECT]: {
        rev: 12,
        updated_at: NOW,
        step: 'flows',
        ids: { project_id: PROJECT, flow_ids: [], scenario_ids: {}, dataset_ids: [] },
        steps: {},
        pending: [],
        operations: [row],
        marker,
      },
    },
    opPayloads: {
      'test_run:r-1': {
        savedAt: NOW,
        value: { kind: 'test_run', id: 'r-1', startedAt: 1, saved: {} },
      },
    },
  })}\n`;
}

describe('a state file of an older schema', () => {
  it('is read as an empty state and left alone until something is written', () => {
    const old = schema3('first');
    writeFileSync(abs(statePath), old);
    const state = store().readState();
    expect(state).toMatchObject({ schema: 4, revision: 0, process: {} });
    expect(cache().get('operations', 'test_run:r-1')).toBeUndefined();
    expect(cache().entries('drafts')).toEqual([]);
    expect(text(statePath)).toBe(old);
    expect(existsSync(abs(`${statePath}.bak`))).toBe(false);
  });

  it('the first write keeps it as state.json.bak and writes a fresh schema 4 file', async () => {
    const old = schema3('first');
    writeFileSync(abs(statePath), old);
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(text(`${statePath}.bak`)).toBe(old);
    const fresh = JSON.parse(text(statePath)) as Record<string, unknown>;
    expect(fresh).toMatchObject({ schema: 4, revision: 1 });
    // nothing of the old file came across: not its process, not its payload section, not its marker
    expect(Object.keys(fresh['process'] as object)).toEqual([PROJECT]);
    expect(text(statePath)).not.toContain('marker');
    expect(text(statePath)).not.toContain('opPayloads');
    expect(fresh['opPayloads']).toBeUndefined();
    const written = (fresh['process'] as Record<string, { rev: number; operations: unknown[] }>)[
      PROJECT
    ];
    expect(written?.rev).toBe(1);
    expect(written?.operations).toEqual([]);
  });

  it('a write of the cache does the same, and a second write does not touch the backup again', async () => {
    const old = schema3('first');
    writeFileSync(abs(statePath), old);
    await cache().set('drafts', 'k', 'v');
    expect(text(`${statePath}.bak`)).toBe(old);
    expect(cache().get('drafts', 'k')?.value).toBe('v');
    await cache().set('drafts', 'k2', 'v2');
    expect(text(`${statePath}.bak`)).toBe(old);
    expect(JSON.parse(text(statePath))).toMatchObject({ schema: 4, revision: 2 });
  });

  it('keeps one backup: a later old file replaces the earlier backup', async () => {
    writeFileSync(abs(statePath), schema3('first'));
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    const second = schema3('second');
    writeFileSync(abs(statePath), second);
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(text(`${statePath}.bak`)).toBe(second);
    expect(files().filter((name) => name.includes('.bak'))).toEqual(['state.json.bak']);
    expect(JSON.parse(text(statePath))).toMatchObject({ schema: 4, revision: 1 });
  });

  it.each([1, 2])('schema %i is treated the same way, never migrated', async (schema) => {
    const old = JSON.stringify({ schema, suggestions: { k: { savedAt: 1, value: 'x' } } });
    writeFileSync(abs(statePath), old);
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(text(`${statePath}.bak`)).toBe(old);
    expect(text(statePath)).not.toContain('"suggestions": {\n    "k"');
    expect(JSON.parse(text(statePath))).toMatchObject({ schema: 4, suggestions: {} });
  });

  it('does not touch project.json: the project stays connected', async () => {
    writeBinding(root, {
      url: 'https://loadcraft.example.com',
      project: { id: PROJECT, name: 'Shop' },
    });
    const binding = text(join('loadcraft', 'project.json'));
    writeFileSync(abs(statePath), schema3('first'));
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    expect(text(join('loadcraft', 'project.json'))).toBe(binding);
  });

  it('a file of a newer schema is not moved: the write is refused and nothing changes', async () => {
    const newer = JSON.stringify({ schema: 5, process: {} });
    writeFileSync(abs(statePath), newer);
    await expect(store().applyUpdate(PROJECT, TOUCH, TOOL)).rejects.toMatchObject({
      code: 'state_schema_unsupported',
    });
    expect(() => cache().get('drafts', 'k')).toThrow(ToolError);
    expect(text(statePath)).toBe(newer);
    expect(existsSync(abs(`${statePath}.bak`))).toBe(false);
  });

  it('a file that is not JSON stays the unreadable-file case (moved aside by the cache, not a schema)', () => {
    writeFileSync(abs(statePath), '{broken');
    expect(cache().get('drafts', 'k')).toBeUndefined();
    expect(text(`${statePath}.bak`)).toBe('{broken');
  });
});

describe('a file written in schema 4', () => {
  it('has no pending and no opPayloads anywhere, even after a payload was saved', async () => {
    const c = cache();
    await c.set('operations', 'test_run:r-1', {
      kind: 'test_run',
      id: 'r-1',
      startedAt: Date.parse(NOW),
      saved: { follow: true },
    });
    await store().applyUpdate(PROJECT, TOUCH, TOOL);
    const written = text(statePath);
    const parsed = JSON.parse(written) as {
      opPayloads?: unknown;
      process: Record<string, { pending?: unknown; operations: { payload?: unknown }[] }>;
    };
    expect(parsed.opPayloads).toBeUndefined();
    for (const p of Object.values(parsed.process)) expect(p.pending).toBeUndefined();
    expect(written).not.toContain('opPayloads');
    expect(written).not.toContain('"pending"');
    const rows = Object.values(parsed.process).flatMap((p) => p.operations);
    expect(rows.map((r) => r.payload)).toEqual([{ follow: true }]);
  });
});
