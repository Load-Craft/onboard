// Test aid, not part of dist: preloaded into every process of a test run (`node --import`, set through
// NODE_OPTIONS by scripts/test.mjs). The state writers flush each file to the device before the rename
// (src/workspace/stateFile.ts, src/workspace/secretFile.ts); on macOS that flush is queued for the whole
// machine and blocks the event loop of the worker, and with the fake backend in the same process a slow
// flush ends a test in a timeout. A test run needs no durability, so `fsyncSync` (the only flush the
// sources call) does nothing here. Production code is unchanged: test/workspace.fsync.test.ts proves the
// writers still call it before the rename. The real function stays reachable under REAL_FSYNC.

import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const REAL_FSYNC = Symbol.for('loadcraft.test.realFsyncSync');

if (globalThis[REAL_FSYNC] === undefined) {
  globalThis[REAL_FSYNC] = fs.fsyncSync;
  fs.fsyncSync = function noFsyncSync() {};
  syncBuiltinESMExports();
}
