// `process_watch` (module process): a long wait for the mod that returns at once when the state file changes. The
// file is changed here from another process (a child that rewrites it the way a second session does: temporary file,
// rename), the clock is the test's, and the answers are the data block the mod reads.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { processWatch } from '../../../src/tools/process/watch.js';
import { WRITER_BUILD } from '../../../src/workspace/build.js';
import { createProcessStore } from '../../../src/workspace/reducer.js';
import { createTestClock, settleClock } from '../../helpers/clock.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { noopSecretScope } from '../../helpers/scope.js';

const START = Date.parse('2026-12-02T10:00:00Z');
const PROJECT = '11111111-1111-4111-8111-111111111111';
const RUN = 'test_run:0b5c77aa-1d2e-4f30-8a41-5b6c7d8e9f00';
const TOUCH = { checks: { project: { created: { ok: true } } } } as const;
const EPOCH = /^[0-9a-f]{16}$/u;

interface WatchAnswer {
  readonly v: number;
  readonly cursor: string;
  readonly changed: boolean;
  readonly timedOut: boolean;
  readonly full?: boolean;
  readonly superseded?: boolean;
  readonly reasons?: string[];
  readonly read?: string[];
  readonly progress?: { v: number; revision: number; epoch?: string; progress: unknown[] };
}

async function rig(): Promise<ToolRig> {
  const r = await toolRig({
    tools: [processWatch, processGetStatus],
    clock: createTestClock(START),
    processServices: true,
  });
  // the first write of the file, as a tool of the model leaves it
  await createProcessStore(r.workspace, {
    secrets: noopSecretScope(),
    clock: { now: () => START },
  }).applyUpdate(PROJECT, TOUCH, { tool: 'test_tool' });
  return r;
}

const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');

interface FileView {
  revision: number;
  process: Record<
    string,
    { operations: { status: string; handle: string }[]; log: unknown[]; reads: unknown[] }
  >;
}
const readFile = (r: ToolRig): FileView =>
  JSON.parse(readFileSync(stateFile(r), 'utf8')) as FileView;

/** What another process does to the file: one more revision and, when asked, rows of operations. */
const WRITER = `
const fs = require('node:fs');
const [path, text] = process.argv.slice(1);
const patch = JSON.parse(text);
const state = JSON.parse(fs.readFileSync(path, 'utf8'));
state.revision += 1;
state.writer = { build: patch.build, pid: process.pid, seq: 1 }; // another session of the same build
if (patch.operations) state.process[patch.key].operations.push(...patch.operations);
if (patch.epoch) state.epoch = patch.epoch;
if (patch.finish) {
  for (const row of state.process[patch.key].operations) if (row.handle === patch.finish) row.status = 'done';
}
const temp = path + '.' + process.pid + '.tmp';
fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\\n');
fs.renameSync(temp, path);
`;

function otherProcess(r: ToolRig, patch: Record<string, unknown> = {}): void {
  execFileSync(
    process.execPath,
    ['-e', WRITER, stateFile(r), JSON.stringify({ key: PROJECT, build: WRITER_BUILD, ...patch })],
    { stdio: 'pipe' },
  );
}

const endedRun = (status: 'done' | 'failed' = 'done'): Record<string, unknown> => ({
  handle: RUN,
  kind: 'test_run',
  module: 'run',
  tool: 'run_start',
  status,
  started_at: new Date(START).toISOString(),
  updated_at: new Date(START).toISOString(),
});

const asAnswer = (result: RigCallResult): WatchAnswer => {
  try {
    return JSON.parse(result.text) as WatchAnswer;
  } catch (error) {
    throw new Error(`not JSON: ${result.text}`, { cause: error });
  }
};

function call(r: ToolRig, args: Record<string, unknown> = {}): Promise<RigCallResult> {
  return r.call('process_watch', { format: 'data', from_panel: true, ...args });
}

/** An answer that needs no time: the clock does not move. */
async function answer(r: ToolRig, args: Record<string, unknown> = {}): Promise<WatchAnswer> {
  const result = await call(r, args);
  expect(result.isError, result.text).toBeFalsy();
  return asAnswer(result);
}

/** Starts a wait and returns once it hangs on the clock. */
async function hang(
  r: ToolRig,
  args: Record<string, unknown>,
): Promise<{ readonly wait: Promise<RigCallResult> }> {
  const pending = call(r, args);
  const until = Date.now() + 5000;
  while (r.clock.nextWakeAt() === undefined && Date.now() < until) {
    await new Promise<void>((done) => setTimeout(done, 5));
  }
  expect(r.clock.nextWakeAt(), 'the wait hangs on the clock').toBeDefined();
  return { wait: pending };
}

const settle = async (r: ToolRig, pending: Promise<RigCallResult>): Promise<WatchAnswer> =>
  asAnswer(await settleClock(r, pending, { stepMs: 50 }));

describe('process_watch: the catalog and the input', () => {
  it('carries its catalog entry, is written, and is a read', () => {
    expectCatalogEntry(processWatch);
    expect(processWatch.implemented).toBe(true);
    expect(processWatch.annotations.readOnlyHint).toBe(true);
  });

  it.each([
    ['a wait of 0 s', { timeout_s: 0 }],
    ['a wait over 25 s', { timeout_s: 26 }],
    ['a wait that is not whole', { timeout_s: 1.5 }],
    ['an empty cursor', { since: '' }],
    ['a cursor over 100 characters', { since: 'a'.repeat(101) }],
    ['an operation over 200 characters', { operation: `test_run:${'a'.repeat(200)}` }],
    ['a project', { project: 'shop' }],
  ])('%s is refused before anything is read', async (_why, args) => {
    const r = await rig();
    const result = await call(r, args);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain('"cursor"');
  });

  it('a call without from_panel is refused as watch_mod_only and waits for nothing', async () => {
    const r = await rig();
    const result = await r.call('process_watch', { format: 'data' });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^\[watch_mod_only\] /u);
    expect(r.clock.nextWakeAt()).toBeUndefined();
    const explicit = await r.call('process_watch', { format: 'data', from_panel: false });
    expect(explicit.text).toMatch(/^\[watch_mod_only\] /u);
  });
});

describe('process_watch: the first answer and the cursor', () => {
  it('without since answers at once with the state, a cursor and full', async () => {
    const r = await rig();
    const first = await answer(r);
    expect(first).toMatchObject({ v: 1, changed: true, timedOut: false, full: true });
    expect(first.cursor).toMatch(/^[0-9a-f]{16}\.\d+\.[0-9a-f]{8}-0$/u);
    expect(first.reasons).toContain('state');
    expect(first.read).toEqual(['status']);
    expect(first.progress).toMatchObject({ v: 1, progress: [] });
    expect(first.progress?.epoch).toMatch(EPOCH);
    expect(
      first.cursor.startsWith(
        `${first.progress?.epoch ?? ''}.${String(first.progress?.revision)}.`,
      ),
    ).toBe(true);
    expect(r.clock.now()).toBe(START);
  });

  it.each([
    ['a text that is no cursor', 'garbage'],
    ['a cursor with a letter in the revision', 'aaaaaaaaaaaaaaaa.x.aaaaaaaa-0'],
    ['a cursor of another epoch', 'bbbbbbbbbbbbbbbb.1.aaaaaaaa-0'],
    ['a cursor of another server run', 'SERVER.0'],
    ['a cursor with events this server never had (seq ahead)', 'CURRENT.7'],
  ])('%s: at once, full', async (_why, since) => {
    const r = await rig();
    const first = await answer(r);
    const [epoch, revision, seq] = first.cursor.split('.');
    const start = (seq ?? '').split('-')[0] ?? '';
    const text = since.startsWith('CURRENT')
      ? `${epoch ?? ''}.${revision ?? ''}.${start}-${since.split('.')[1] ?? ''}`
      : since.startsWith('SERVER')
        ? `${epoch ?? ''}.${revision ?? ''}.ffffffff-0`
        : since;
    const next = await answer(r, { since: text });
    expect(next).toMatchObject({ changed: true, full: true });
    expect(r.clock.now()).toBe(START);
  });

  it('a file never written has no epoch: the cursor says so and the first write is a full read', async () => {
    const r = await toolRig({
      tools: [processWatch],
      clock: createTestClock(START),
      processServices: true,
    });
    const first = await answer(r);
    expect(first.cursor).toMatch(/^-\.0\.[0-9a-f]{8}-0$/u);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 20 });
    await createProcessStore(r.workspace, {
      secrets: noopSecretScope(),
      clock: { now: () => START },
    }).applyUpdate(PROJECT, TOUCH, { tool: 'test_tool' });
    const next = await settle(r, pending);
    expect(next).toMatchObject({ changed: true, full: true });
    expect(next.cursor).toMatch(/^[0-9a-f]{16}\.1\.[0-9a-f]{8}-0$/u);
  });
});

describe('process_watch: waiting', () => {
  it('a write from another process ends the wait in under 500 ms and the answer says what came in', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 20 });
    const before = r.clock.now();
    otherProcess(r, { operations: [endedRun()] });
    const next = await settle(r, pending);
    const waited = r.clock.now() - before;
    expect(waited).toBeGreaterThanOrEqual(200);
    expect(waited).toBeLessThan(500);
    expect(next).toMatchObject({ changed: true, timedOut: false });
    expect(next.full).toBeUndefined();
    expect(next.reasons).toEqual(expect.arrayContaining(['state', 'ended', 'runs']));
    expect(next.read).toEqual(['status']);
    expect(next.cursor).not.toBe(first.cursor);
    expect(next.progress?.revision).toBe((first.progress?.revision ?? 0) + 1);
  });

  it('joins what comes in during the 200 ms after the first change into one answer', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 20 });
    otherProcess(r);
    await r.clock.advance(250); // the look sees the change and the join starts
    otherProcess(r, { operations: [endedRun('failed')] }); // inside the join
    const next = await settle(r, pending);
    expect(next.reasons).toEqual(expect.arrayContaining(['state', 'ended', 'runs']));
    expect(next.progress?.revision).toBe((first.progress?.revision ?? 0) + 2);
  });

  it('an idle wait ends with timedOut after timeout_s, asks the backend nothing and keeps the cursor', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 5 });
    const before = r.clock.now();
    const next = await settle(r, pending);
    expect(next).toMatchObject({ changed: false, timedOut: true, cursor: first.cursor });
    expect(next.reasons).toBeUndefined();
    expect(next.progress).toBeUndefined();
    expect(r.clock.now() - before).toBeGreaterThanOrEqual(5000);
    expect(r.clock.now() - before).toBeLessThan(5250);
    expect(r.fake.calls).toEqual([]);
  });

  it('a write that changes nothing the answer holds does not end the wait for the wrong cause', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 3 });
    otherProcess(r, { epoch: 'cccccccccccccccc' });
    const next = await settle(r, pending);
    expect(next).toMatchObject({ changed: true, full: true });
  });

  it('the tracked operation changing status ends the wait with the reason operation', async () => {
    const r = await rig();
    otherProcess(r, { operations: [{ ...endedRun(), status: 'running' }] });
    const first = await answer(r, { operation: RUN });
    const { wait: pending } = await hang(r, { since: first.cursor, operation: RUN, timeout_s: 20 });
    expect(readFile(r).process[PROJECT]?.operations[0]?.status).toBe('running');
    otherProcess(r, { finish: RUN });
    const next = await settle(r, pending);
    expect(next.reasons).toEqual(expect.arrayContaining(['operation', 'ended', 'runs']));
  });

  it('an older since gets the difference at once, from what the server last saw', async () => {
    const r = await rig();
    const first = await answer(r);
    otherProcess(r, { operations: [endedRun()] });
    const before = r.clock.now();
    const next = await answer(r, { since: first.cursor });
    expect(r.clock.now()).toBe(before);
    expect(next).toMatchObject({ changed: true, timedOut: false });
    expect(next.full).toBeUndefined();
    expect(next.reasons).toEqual(expect.arrayContaining(['state', 'ended', 'runs']));
    expect(next.read).toEqual(['status']);
  });

  it('an older since the server never saw is a change of the state with a read of the status', async () => {
    const r = await rig();
    const first = await answer(r);
    const [epoch, revision] = first.cursor.split('.');
    otherProcess(r);
    otherProcess(r);
    const seen = await answer(r); // the server sees the newest revision only
    expect(seen.cursor).not.toBe(first.cursor);
    const older = `${epoch ?? ''}.${String(Number(revision) + 1)}.${first.cursor.split('.')[2] ?? ''}`;
    const next = await answer(r, { since: older });
    expect(next).toMatchObject({ changed: true });
    expect(next.reasons).toEqual(['state']);
    expect(next.read).toEqual(['status']);
  });

  it('an abort of the call ends the wait and leaves no waiter behind', async () => {
    const r = await rig();
    const first = await answer(r);
    const controller = new AbortController();
    const pending = r.call(
      'process_watch',
      { format: 'data', from_panel: true, since: first.cursor, timeout_s: 20 },
      { signal: controller.signal },
    );
    const until = Date.now() + 5000;
    while (r.clock.nextWakeAt() === undefined && Date.now() < until) {
      await new Promise<void>((done) => setTimeout(done, 5));
    }
    controller.abort();
    await expect(pending).rejects.toBeDefined();
    // two new waits both hang: the aborted one did not count
    const { wait: w1 } = await hang(r, { since: first.cursor, timeout_s: 5 });
    const { wait: w2 } = await hang(r, { since: first.cursor, timeout_s: 5 });
    const answers = await settleClock(r, Promise.all([w1, w2]), { stepMs: 50 });
    expect(answers.map((result) => asAnswer(result).timedOut)).toEqual([true, true]);
  });
});

describe('process_watch: the connection', () => {
  it('the third wait supersedes the oldest, which returns at once; the other two go on', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: w1 } = await hang(r, { since: first.cursor, timeout_s: 20 });
    const { wait: w2 } = await hang(r, { since: first.cursor, timeout_s: 20 });
    const second = await Promise.race([
      w2,
      new Promise<string>((done) => setTimeout(() => done('hangs'), 40)),
    ]);
    expect(second).toBe('hangs'); // two waits are allowed
    const { wait: w3 } = await hang(r, { since: first.cursor, timeout_s: 20 });
    const oldest = asAnswer(await w1); // at once: the clock has not moved
    expect(r.clock.now()).toBe(START);
    expect(oldest).toMatchObject({
      changed: false,
      timedOut: false,
      superseded: true,
      cursor: first.cursor,
    });
    const rest = await settleClock(r, Promise.all([w2, w3]), { stepMs: 50 });
    expect(rest.map((result) => asAnswer(result).timedOut)).toEqual([true, true]);
    expect(rest.map((result) => asAnswer(result).superseded)).toEqual([undefined, undefined]);
  });

  it('a process_get_status answers while a wait hangs', async () => {
    const r = await rig();
    const first = await answer(r);
    const { wait: pending } = await hang(r, { since: first.cursor, timeout_s: 20 });
    const status = await r.call('process_get_status', { format: 'data', progress: true });
    expect(status.isError).toBeFalsy();
    expect(JSON.parse(status.text)).toMatchObject({ v: 1, progress: [] });
    expect(r.clock.now()).toBe(START);
    const next = await settle(r, pending);
    expect(next.timedOut).toBe(true);
  });
});

describe('process_watch: the text view and the journal', () => {
  it('the text view is one line per answer, and a read of the mod leaves no entry in the journal', async () => {
    const r = await rig();
    const text = await r.call('process_watch', { from_panel: true });
    expect(text.isError).toBeFalsy();
    expect(text.text.split('\n').length).toBeLessThanOrEqual(3);
    expect(text.text).not.toContain('{');
    const file = readFile(r);
    expect(file.process[PROJECT]?.log).toEqual([]);
    expect(file.process[PROJECT]?.reads).toEqual([]);
    const before = file.revision;
    await answer(r);
    await answer(r);
    const again = readFile(r);
    expect(again.revision).toBe(before);
  });
});
