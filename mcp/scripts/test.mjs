// `npm test`: vitest run with scripts/no-fsync.mjs preloaded through NODE_OPTIONS, so the workers and
// every process a test starts (dist/server.mjs, the live gate) inherit it. Arguments go to vitest.

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
// a file URL has no spaces (they are %20), so NODE_OPTIONS keeps it one option
const preload = pathToFileURL(resolve(root, 'scripts', 'no-fsync.mjs')).href;
const options = [process.env.NODE_OPTIONS, `--import=${preload}`].filter(Boolean).join(' ');
const vitest = resolve(root, 'node_modules', 'vitest', 'vitest.mjs');

const child = spawn(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  cwd: root,
  env: { ...process.env, NODE_OPTIONS: options },
  stdio: 'inherit',
});
child.once('error', (error) => {
  process.stderr.write(`${String(error)}\n`);
  process.exitCode = 1;
});
child.once('close', (code) => {
  process.exitCode = code ?? 1;
});
