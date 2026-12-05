// An AsyncLocalStorage made inside a function is made again on every call: a rig per test, a sink per
// session. On Node 22 (async_hooks) every store ever made, until it is disabled, stays on the list each
// asynchronous step walks, and only a disabled one can be collected. A store per test made the suite
// slower file by file (CI on Node 22: 31 min against 5 on Node 24, then tests ran out of time). So a
// store is made once, at the top of its module, or its file disables it when its owner is done.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');
const DIRS = ['mcp/src', 'mcp/test', 'mod/src'].map((dir) => join(ROOT, dir));

function sourcesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === 'dist') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourcesUnder(path);
    return /\.tsx?$/u.test(name) ? [path] : [];
  });
}

/** Lines that make a store anywhere but at the top of the module, in files that never disable one. */
function storesMadeAgainAndAgain(text: string): number[] {
  if (/\.disable\(\)/u.test(text)) return [];
  return text
    .split('\n')
    .flatMap((line, index) =>
      /new AsyncLocalStorage\b/u.test(line) && /^\s/u.test(line) ? [index + 1] : [],
    );
}

describe('an AsyncLocalStorage is made once or disabled', () => {
  it('no store is made inside a function of a file that never disables it', () => {
    const self = resolve(import.meta.filename);
    const offenders = DIRS.flatMap(sourcesUnder)
      .filter((path) => path !== self)
      .flatMap((path) =>
        storesMadeAgainAndAgain(readFileSync(path, 'utf8')).map(
          (line) => `${relative(ROOT, path)}:${String(line)}`,
        ),
      );
    expect(offenders).toEqual([]);
  });

  it('the rule finds a store made inside a function, and lets one at the top or a disabled one be', () => {
    const inside = 'function rig() {\n  const seen = new AsyncLocalStorage<number>();\n}';
    expect(storesMadeAgainAndAgain(inside)).toEqual([2]);
    expect(storesMadeAgainAndAgain('const seen = new AsyncLocalStorage<number>();')).toEqual([]);
    expect(storesMadeAgainAndAgain(`${inside}\nseen.disable();`)).toEqual([]);
  });
});
