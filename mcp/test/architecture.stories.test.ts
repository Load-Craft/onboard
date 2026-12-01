// The UI gallery (dev/ui-stories, built from mod/stories) is a development tool: it is not part of
// the product. No file of the product names it, the packaging leaves dev/ out, and nothing in the
// gallery imports the server's backend code.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');
const NAMES = /loadcraft-stories|ui-stories/u;

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const read = (path: string): string => readFileSync(path, 'utf8');

describe('the gallery is not in the product', () => {
  it('is named by no built file of the server, no manifest and not by the production mod', () => {
    const product = [
      ...filesUnder(join(ROOT, 'mcp', 'dist')),
      ...filesUnder(join(ROOT, '.claude-plugin')),
      ...filesUnder(join(ROOT, '.codex-plugin')),
      ...filesUnder(join(ROOT, 'hooks')),
      join(ROOT, '.mcp.json'),
      join(ROOT, 'mod', 'register.js'),
    ].filter((path) => existsSync(path));
    expect(product.length).toBeGreaterThan(5);
    expect(product.filter((path) => NAMES.test(read(path)))).toEqual([]);
  });

  it('is not in the stand-alone skill packages', () => {
    const script = read(join(ROOT, 'scripts', 'package.sh'));
    expect(script).not.toMatch(/\bdev\b/u);
    expect(script).not.toMatch(NAMES);
  });

  it('is left out of an archive of the repository', () => {
    const attributes = read(join(ROOT, '.gitattributes'));
    expect(attributes).toMatch(/^dev\/\S*\s+export-ignore\b/mu);
    const listed = execFileSync(
      'git',
      ['-C', ROOT, 'check-attr', 'export-ignore', 'dev/ui-stories/register.js'],
      { encoding: 'utf8' },
    );
    expect(listed).toContain('export-ignore: set');
  });

  it('is not listed by the marketplace as a plugin', () => {
    const marketplace = JSON.parse(read(join(ROOT, '.claude-plugin', 'marketplace.json'))) as {
      plugins: { name: string; source: string }[];
    };
    expect(marketplace.plugins.map((plugin) => plugin.name)).toEqual(['loadcraft']);
  });
});

describe('the gallery never reaches the backend', () => {
  const SOURCES = [
    ...filesUnder(join(ROOT, 'mod', 'stories')),
    ...filesUnder(join(ROOT, 'dev', 'ui-stories', 'tests')),
  ].filter((path) => /\.tsx?$/u.test(path));

  it('has sources to check', () => {
    expect(SOURCES.length).toBeGreaterThan(2);
  });

  it('imports nothing from the HTTP client, the API readers or the configuration of the server', () => {
    const found = SOURCES.flatMap((path) =>
      [...read(path).matchAll(/from\s+'([^']+)'/gu)]
        .map((match) => match[1] ?? '')
        .filter((from) => /mcp\/src\/(?:http|api|config|ws)\b/u.test(from))
        .map((from) => `${path}: ${from}`),
    );
    expect(found).toEqual([]);
  });
});
