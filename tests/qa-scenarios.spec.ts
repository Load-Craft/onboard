// The live QA harness (qa/) is a development tool: the product never names it, the stand-alone
// skill packages and a repository archive leave it out, and every scenario keeps the fixed
// frontmatter the tester skill reads (qa/README.md).

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { PACK_ROOT } from './helpers.ts';

const QA = join(PACK_ROOT, 'qa');
const SCENARIOS = join(QA, 'scenarios');
const PANELS = join(PACK_ROOT, 'skills', 'loadcraft-test', 'references', 'panels.md');

const KEYS = [
  'id',
  'title',
  'order',
  'kind',
  'target',
  'needs',
  'preconditions',
  'answers',
  'steps',
  'expected',
  'cleanup',
] as const;
const SCALARS = new Set(['id', 'title', 'order', 'kind', 'target']);
// `indirect`: checks only what an agent can see; the rest is marked `unverifiable:`.
const KINDS = new Set(['regression', 'happy-path', 'indirect']);
const TARGET_PLACEHOLDER = '<filled by the coordinator>';

type Frontmatter = {
  keys: string[];
  scalars: Record<string, string>;
  lists: Record<string, string[]>;
};

/** The frontmatter of a scenario: top-level `key: value` scalars and `key:` lists of `  - item`. */
function frontmatter(text: string, file: string): Frontmatter {
  const block = /^---\n(.*?)\n---\n/su.exec(text);
  if (block === null) throw new Error(`${file}: no frontmatter`);
  const result: Frontmatter = { keys: [], scalars: {}, lists: {} };
  let list: string[] | undefined;
  for (const line of (block[1] ?? '').split('\n')) {
    const item = /^ {2}- (.+)$/u.exec(line);
    if (item !== null) {
      if (list === undefined) throw new Error(`${file}: list item outside a list: ${line}`);
      list.push((item[1] ?? '').replace(/^"(.*)"$/u, '$1'));
      continue;
    }
    const key = /^([a-z]+):(?: (.+))?$/u.exec(line);
    if (key === null) throw new Error(`${file}: unexpected line: ${line}`);
    const name = key[1] ?? '';
    result.keys.push(name);
    if (key[2] === undefined) {
      list = [];
      result.lists[name] = list;
    } else {
      list = undefined;
      result.scalars[name] = key[2];
    }
  }
  return result;
}

function scenarioFiles(): string[] {
  return readdirSync(SCENARIOS)
    .filter((name) => name.endsWith('.md'))
    .sort();
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const read = (path: string): string => readFileSync(path, 'utf8');

describe('qa scenarios', () => {
  const files = scenarioFiles();
  const panelIds = new Set(
    [...read(PANELS).matchAll(/^## ([a-z][a-z-]*)$/gmu)].map((match) => match[1] ?? ''),
  );

  it('there are scenarios', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it.each(files)('%s has the fixed frontmatter', (file) => {
    const meta = frontmatter(read(join(SCENARIOS, file)), file);
    expect(meta.keys, file).toEqual([...KEYS]);
    for (const key of KEYS) {
      if (SCALARS.has(key)) expect(meta.scalars[key]?.trim(), `${file}: ${key}`).toBeTruthy();
      else expect(meta.lists[key]?.length ?? 0, `${file}: ${key}`).toBeGreaterThan(0);
    }
    expect(`${meta.scalars['id']}.md`, file).toBe(file);
    expect(KINDS.has(meta.scalars['kind'] ?? ''), `${file}: kind`).toBe(true);
    expect(meta.scalars['target'], `${file}: target`).toBe(TARGET_PLACEHOLDER);
  });

  it.each(files)('%s answers only panels the playbook defines, or consent', (file) => {
    const meta = frontmatter(read(join(SCENARIOS, file)), file);
    for (const answer of meta.lists['answers'] ?? []) {
      const panel = /^([a-z][a-z-]*):/u.exec(answer)?.[1] ?? '';
      if (panel === 'none' || panel.startsWith('consent-')) continue;
      expect(panelIds.has(panel), `${file}: unknown panel "${panel}"`).toBe(true);
    }
  });

  it('the orders run 1..n without gaps, and each need names an earlier scenario', () => {
    const metas = files.map((file) => frontmatter(read(join(SCENARIOS, file)), file));
    const orderOf = new Map(
      metas.map((meta) => [meta.scalars['id'], Number(meta.scalars['order'])]),
    );
    expect([...orderOf.values()].sort((a, b) => a - b)).toEqual(metas.map((_, index) => index + 1));
    for (const meta of metas) {
      const own = Number(meta.scalars['order']);
      for (const need of meta.lists['needs'] ?? []) {
        const id = /^([a-z][a-z-]*):/u.exec(need)?.[1] ?? '';
        if (id === 'none') continue;
        expect(orderOf.get(id), `${meta.scalars['id']} needs unknown "${id}"`).toBeDefined();
        expect(
          orderOf.get(id) ?? Infinity,
          `${meta.scalars['id']} needs a later "${id}"`,
        ).toBeLessThan(own);
      }
    }
  });

  it.each(files)('%s is unattended: no step or check for a person', (file) => {
    const text = read(join(SCENARIOS, file));
    expect(text, file).not.toMatch(/\bhuman:/u);
    expect(text, file).not.toMatch(/AskUserQuestion/u);
    const meta = frontmatter(text, file);
    const unverifiable = (meta.lists['expected'] ?? []).filter((item) =>
      item.startsWith('unverifiable:'),
    );
    if (meta.scalars['kind'] === 'indirect') expect(unverifiable.length, file).toBeGreaterThan(0);
    const checkable = (meta.lists['expected'] ?? []).length - unverifiable.length;
    expect(checkable, `${file}: no item an agent can check`).toBeGreaterThan(0);
  });

  it.each(files)('%s keeps loads small and the target local', (file) => {
    const text = read(join(SCENARIOS, file));
    for (const match of text.matchAll(/(\d+) users/gu)) {
      expect(Number(match[1]), `${file}: users`).toBeLessThanOrEqual(5);
    }
    for (const match of text.matchAll(/(\d+) s\b/gu)) {
      expect(Number(match[1]), `${file}: seconds`).toBeLessThanOrEqual(60);
    }
    expect(text, file).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)[a-z0-9.-]+\.[a-z]{2,}/iu);
  });

  it('the tester skill links its format file and names the coordinator', () => {
    const skill = read(join(QA, 'skills', 'loadcraft-qa', 'SKILL.md'));
    expect(skill).toMatch(/^---\nname: loadcraft-qa\n/u);
    for (const link of skill.matchAll(/\]\((references\/[^)]+)\)/gu)) {
      expect(existsSync(join(QA, 'skills', 'loadcraft-qa', link[1] ?? '')), link[1]).toBe(true);
    }
    expect(skill).toContain('plugin-development');
    // The tester runs alone: it never hands a step to a person, and it reports guesses.
    expect(skill).not.toMatch(/\bhuman:/u);
    expect(skill).toMatch(/recommended/u);
    expect(skill).toMatch(/blocked/u);
    for (const id of ['order', 'needs']) expect(skill).toContain(`\`${id}\``);
    const manifest = JSON.parse(read(join(QA, '.claude-plugin', 'plugin.json'))) as {
      name: string;
    };
    expect(manifest.name).toBe('loadcraft-qa');
  });
});

describe('qa/ is not in the product', () => {
  it('is named by no manifest, marketplace entry, hook, built server or production mod', () => {
    const product = [
      ...filesUnder(join(PACK_ROOT, '.claude-plugin')),
      ...filesUnder(join(PACK_ROOT, '.codex-plugin')),
      ...filesUnder(join(PACK_ROOT, 'hooks')),
      ...filesUnder(join(PACK_ROOT, 'mcp', 'dist')),
      join(PACK_ROOT, 'mcp', 'servers.json'),
      join(PACK_ROOT, 'mod', 'register.js'),
    ].filter((path) => existsSync(path));
    expect(product.length).toBeGreaterThan(5);
    expect(product.filter((path) => /\bqa\/|loadcraft-qa/u.test(read(path)))).toEqual([]);
  });

  it('adds no skill to the plugin', () => {
    expect(existsSync(join(PACK_ROOT, 'skills', 'loadcraft-qa'))).toBe(false);
  });

  it('is not in the stand-alone skill packages', () => {
    const script = read(join(PACK_ROOT, 'scripts', 'package.sh'));
    expect(script).not.toMatch(/\bqa\b|loadcraft-qa/u);
  });

  it('is left out of an archive of the repository and its reports out of git', () => {
    expect(read(join(PACK_ROOT, '.gitattributes'))).toMatch(/^qa\/\S*\s+export-ignore\b/mu);
    const attribute = execFileSync(
      'git',
      ['-C', PACK_ROOT, 'check-attr', 'export-ignore', 'qa/skills/loadcraft-qa/SKILL.md'],
      { encoding: 'utf8' },
    );
    expect(attribute).toContain('export-ignore: set');
    const ignored = read(join(PACK_ROOT, '.gitignore'));
    expect(ignored).toMatch(/^qa\/reports\/$/mu);
    expect(ignored).toMatch(/^qa\/iterations\/$/mu);
  });
});
