// `npm test` preloads scripts/no-fsync.mjs, which makes `fs.fsyncSync` do nothing. These tests show
// that the production writers still flush each file before it becomes visible: every call of the fs
// functions below is recorded (and passed to the real function, the one the preload set aside included),
// whatever the preload did, so they verify the code and not the preload.

import fs, { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeSecretFile } from '../src/workspace/secretFile.js';
import { writeFileAtomic } from '../src/workspace/stateFile.js';

type Event = [string, ...unknown[]];

const REAL_FSYNC = Symbol.for('loadcraft.test.realFsyncSync');
const saved = {
  openSync: fs.openSync,
  writeSync: fs.writeSync,
  fsyncSync: fs.fsyncSync,
  closeSync: fs.closeSync,
  renameSync: fs.renameSync,
};
let events: Event[] = [];
let root = '';

function record(): void {
  const realFsync =
    ((globalThis as Record<symbol, unknown>)[REAL_FSYNC] as typeof fs.fsyncSync | undefined) ??
    saved.fsyncSync;
  const target = fs as unknown as Record<string, unknown>;
  target.openSync = (...args: Parameters<typeof fs.openSync>) => {
    const fd = saved.openSync(...args);
    events.push(['open', String(args[0]), fd]);
    return fd;
  };
  target.writeSync = (...args: Parameters<typeof fs.writeSync>) => {
    events.push(['write', args[0]]);
    return (saved.writeSync as (...a: unknown[]) => number)(...args);
  };
  target.fsyncSync = (fd: number) => {
    events.push(['fsync', fd]);
    realFsync(fd);
  };
  target.closeSync = (fd: number) => {
    events.push(['close', fd]);
    saved.closeSync(fd);
  };
  target.renameSync = (from: fs.PathLike, to: fs.PathLike) => {
    events.push(['rename', String(from), String(to)]);
    saved.renameSync(from, to);
  };
  syncBuiltinESMExports();
}

beforeEach(() => {
  events = [];
  root = mkdtempSync(join(tmpdir(), 'lc-fsync-'));
  record();
});

afterEach(() => {
  Object.assign(fs, saved);
  syncBuiltinESMExports();
  rmSync(root, { recursive: true, force: true });
});

/** What happened to the file opened by `open`, from that open on (a number is reused once closed). */
function after(open: Event | undefined): string[] {
  const fd = open?.[2];
  return events
    .slice(events.indexOf(open as Event) + 1)
    .filter((event) => event[1] === fd || event[0] === 'rename')
    .map((event) => event[0]);
}

describe('the writers flush a file to the device before it is visible', () => {
  it('writeFileAtomic: write, fsync, close the temporary file, then rename it over the target', () => {
    const path = join(root, 'state.json');
    writeFileAtomic(path, '{"order":"order-example"}');

    const open = events.find((event) => event[0] === 'open');
    expect(open).toBeDefined();
    expect(after(open)).toEqual(['write', 'fsync', 'close', 'rename']);
    expect(events.find((event) => event[0] === 'rename')).toEqual(['rename', open?.[1], path]);
    expect(readFileSync(path, 'utf8')).toBe('{"order":"order-example"}');
  });

  it('writeSecretFile: the secret file is fsynced before it is closed and its path returned', () => {
    const relative = writeSecretFile(root, 'token-example', 'secret-example');

    const target = join(root, relative);
    // the writer opens the resolved folder (on macOS the temp folder is behind the /var symlink)
    const open = events.find(
      (event) => event[0] === 'open' && String(event[1]).endsWith('/secrets/token-example'),
    );
    expect(open).toBeDefined();
    expect(after(open)).toEqual(['write', 'fsync', 'close']);
    expect(readFileSync(target, 'utf8')).toBe('secret-example');
  });
});
