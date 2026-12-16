// Fails when a test or a test file takes too long in real time. Tests here run on an injected test
// clock (test/helpers/clock.ts): a test that waits seconds of real time almost always waits for a
// timer nobody moves (a retry pause on the test clock, ended by the real HTTP time limit), and
// passes anyway. This guard makes such a wait visible.
//
//   node scripts/slow-tests.mjs [vitest args...]   runs `vitest run` with a JSON report, then checks it
//   node scripts/slow-tests.mjs --from <file.json>  checks a JSON report written earlier
//                                                   (`vitest run --reporter=json --outputFile.json=...`)
//
// The JSON report of a run goes to a temporary directory outside the tree and is removed afterwards.
// Justified exceptions are listed in scripts/slow-tests.allow.json: { file, test?, maxMs, reason },
// `file` relative to mcp/, `test` the full name of a test (describe titles and title, joined by a
// space); without `test` the entry raises the limit of the file itself.

import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most real time one test may take. */
const TEST_LIMIT_MS = 20_000;
/** The most real time one test file may take (from its start to its end, as vitest reports it). */
const FILE_LIMIT_MS = 45_000;

const root = fileURLToPath(new URL('..', import.meta.url));
const allowPath = fileURLToPath(new URL('./slow-tests.allow.json', import.meta.url));

function runVitest(args, outputFile) {
  const bin = fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url));
  return new Promise((done) => {
    const child = spawn(
      process.execPath,
      [
        bin,
        'run',
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${outputFile}`,
        ...args,
      ],
      { cwd: root, stdio: 'inherit' },
    );
    child.once('error', (error) => {
      process.stderr.write(`slow-tests: vitest did not start: ${String(error)}\n`);
      done(1);
    });
    child.once('close', (code) => done(code ?? 1));
  });
}

async function readAllowlist() {
  const entries = JSON.parse(await readFile(allowPath, 'utf8'));
  if (!Array.isArray(entries)) throw new Error(`${relative(root, allowPath)}: expected an array`);
  for (const entry of entries) {
    const ok =
      typeof entry === 'object' &&
      entry !== null &&
      typeof entry.file === 'string' &&
      (entry.test === undefined || typeof entry.test === 'string') &&
      Number.isInteger(entry.maxMs) &&
      entry.maxMs > 0 &&
      typeof entry.reason === 'string' &&
      entry.reason.trim() !== '';
    if (!ok) {
      throw new Error(
        `${relative(root, allowPath)}: every entry needs file, maxMs (> 0), reason and an optional test: ${JSON.stringify(entry)}`,
      );
    }
  }
  return entries;
}

/** The path of a test file relative to mcp/, with forward slashes, as the allowlist names it. */
const fileKey = (name) => relative(root, name).split(sep).join('/');

function check(report, allowlist) {
  const used = new Set();
  const limitOf = (file, test, fallback) => {
    const entry = allowlist.find((candidate) => candidate.file === file && candidate.test === test);
    if (entry === undefined) return { limit: fallback };
    used.add(entry);
    return { limit: Math.max(fallback, entry.maxMs), entry };
  };
  const failures = [];
  for (const result of report.testResults ?? []) {
    const file = fileKey(result.name);
    const fileMs = Math.round(result.endTime - result.startTime);
    const fileLimit = limitOf(file, undefined, FILE_LIMIT_MS);
    if (Number.isFinite(fileMs) && fileMs > fileLimit.limit) {
      failures.push(`${file}: ${String(fileMs)} ms (limit ${String(fileLimit.limit)} ms)`);
    }
    for (const test of result.assertionResults ?? []) {
      const name = [...(test.ancestorTitles ?? []), test.title].join(' ');
      const ms = Math.round(test.duration ?? 0);
      const testLimit = limitOf(file, name, TEST_LIMIT_MS);
      if (ms > testLimit.limit) {
        failures.push(`${file} > ${name}: ${String(ms)} ms (limit ${String(testLimit.limit)} ms)`);
      }
    }
  }
  const unused = allowlist.filter((entry) => !used.has(entry));
  return { failures, unused, files: (report.testResults ?? []).length };
}

const argv = process.argv.slice(2);
let reportPath;
let vitestCode = 0;
let tempDir;
try {
  if (argv[0] === '--from') {
    if (argv[1] === undefined) throw new Error('--from needs the path of a vitest JSON report');
    reportPath = argv[1];
  } else {
    tempDir = await mkdtemp(join(tmpdir(), 'loadcraft-slow-tests-'));
    reportPath = join(tempDir, 'vitest.json');
    vitestCode = await runVitest(argv, reportPath);
  }
  const allowlist = await readAllowlist();
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  const { failures, unused, files } = check(report, allowlist);
  for (const entry of unused) {
    process.stderr.write(
      `slow-tests: allowlist entry not seen in this run: ${entry.file}${entry.test === undefined ? '' : ` > ${entry.test}`}\n`,
    );
  }
  if (failures.length > 0) {
    process.stderr.write(
      `slow-tests: ${String(failures.length)} over the limit (test ${String(TEST_LIMIT_MS)} ms, file ${String(FILE_LIMIT_MS)} ms). ` +
        'A real-time wait in a test on the test clock usually means a timer nobody moves (settleClock in test/helpers/clock.ts); ' +
        'a justified exception goes into scripts/slow-tests.allow.json with its reason.\n',
    );
    for (const failure of failures) process.stderr.write(`  ${failure}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`slow-tests: ${String(files)} files within the limits\n`);
    process.exitCode = vitestCode === 0 ? 0 : 1;
  }
  if (vitestCode !== 0)
    process.stderr.write(`slow-tests: vitest exited with ${String(vitestCode)}\n`);
} catch (error) {
  process.stderr.write(`slow-tests: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  if (tempDir !== undefined) await rm(tempDir, { recursive: true, force: true });
}
