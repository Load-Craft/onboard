import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

// Worker limit: LC_TEST_WORKERS (positive integer; 0 = every core) or half of the cores (min 2) when unset.
// Without a limit vitest takes every core, which oversubscribes the machine when other sessions or
// lint/tsc run in parallel.
function testWorkers(): number {
  const raw = process.env.LC_TEST_WORKERS;
  if (raw === undefined || raw === '') return Math.max(2, Math.floor(availableParallelism() / 2));
  if (!/^(0|[1-9][0-9]*)$/.test(raw)) {
    throw new Error(`LC_TEST_WORKERS must be a non-negative integer (0 = every core), got "${raw}"`);
  }
  return Number(raw) === 0 ? availableParallelism() : Number(raw);
}

export default defineConfig({
  test: {
    environment: 'node',
    maxWorkers: testWorkers(),
    // One module graph per worker instead of one per file: ajv, zod and the SDK are compiled once
    // per worker, and the contract snapshot of the fake is parsed once. Tests keep no global state
    // (no vi.mock, no stubbed globals, env and spies are restored); `--isolate` brings the old mode back.
    isolate: false,
    // A guard against a hang, not a measure of speed: what a test waits for is an event (a frame, the
    // end of a process, a clock step), so a busy machine only makes it slower. 5 s (the default) is a
    // wall-clock limit that a loaded machine reaches with nothing wrong.
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // mod/test holds the mod's pure-function tests; they are *.spec.ts so that `claude plugin test`
    // (which collects every *.test.ts in the plugin) leaves them alone.
    include: ['test/**/*.test.ts', 'src/**/*.test.ts', '../mod/test/**/*.spec.ts'],
  },
});
