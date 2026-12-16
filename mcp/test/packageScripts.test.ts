// `vitest related` passes when it selects no test file (its default is --passWithNoTests), so a list
// of changed files that matches nothing (a path from the wrong folder, a list passed as one word by
// zsh) ends green. Every script that selects tests by changed files fails on an empty selection.
// `npm test` goes through scripts/test.mjs, which preloads scripts/no-fsync.mjs into every process.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..');

const scripts = (
  JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  }
).scripts;

describe('package scripts', () => {
  it('npm test runs vitest through scripts/test.mjs, which preloads the no-op fsync for every process', () => {
    expect(scripts.test).toBe('node scripts/test.mjs');
    const runner = readFileSync(join(ROOT, 'scripts', 'test.mjs'), 'utf8');
    expect(runner).toContain("'no-fsync.mjs'");
    expect(runner).toContain('NODE_OPTIONS');
  });

  it('check:all runs the four read-only checks side by side, each in its own script', () => {
    const command = scripts['check:all'] ?? '';
    expect(command).toMatch(/^node scripts\/parallel\.mjs /u);
    expect(command).not.toContain('--stream');
    for (const name of ['check:dist', 'check:mod', 'check:api', 'check:ws']) {
      expect(command, name).toContain(`"npm run ${name}"`);
    }
  });

  it('ci runs lint, typecheck, check:all, test:skills and npm test side by side with prefixed output', () => {
    const command = scripts.ci ?? '';
    expect(command).toMatch(/^node scripts\/parallel\.mjs --stream /u);
    expect(command).not.toContain('&&');
    for (const branch of [
      'lint::npm run lint',
      'typecheck::npm run typecheck',
      'check::npm run check:all',
      'skills::npm run test:skills',
      'test::npm test',
    ]) {
      expect(command, branch).toContain(`"${branch}"`);
    }
  });

  it('test:related runs vitest related and fails when it selects nothing', () => {
    expect(scripts['test:related']).toMatch(/^vitest related --run\b.*--passWithNoTests=false/u);
  });

  it('every script with vitest related fails on an empty selection', () => {
    const related = Object.entries(scripts).filter(([, command]) =>
      /vitest related/u.test(command),
    );
    expect(related.length).toBeGreaterThan(0);
    for (const [name, command] of related) {
      expect(command, name).toContain('--passWithNoTests=false');
    }
  });
});
