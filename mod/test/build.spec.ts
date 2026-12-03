// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
import { execFile } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const run = promisify(execFile);
const REPO = resolve(import.meta.dirname, '..', '..');
const CHECK = join(REPO, 'mod', 'scripts', 'check-mod.mjs');
const BUILT = join(REPO, 'mod', 'register.js');

async function check(committed: string): Promise<{ code: number; stderr: string }> {
  try {
    const { stderr } = await run(process.execPath, [CHECK, '--committed', committed]);
    return { code: 0, stderr };
  } catch (error) {
    const failed = error as { code?: number; stderr?: string };
    return { code: failed.code ?? -1, stderr: failed.stderr ?? '' };
  }
}

describe('check-mod', () => {
  let dir = '';
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lc-mod-check-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('passes for the committed mod/register.js', async () => {
    const copy = join(dir, 'register.js');
    await copyFile(BUILT, copy);
    expect(await check(copy)).toEqual({ code: 0, stderr: '' });
  }, 20_000);

  it('fails after a hand edit of mod/register.js', async () => {
    const copy = join(dir, 'register.js');
    const text = await readFile(BUILT, 'utf8');
    await writeFile(copy, text.replace('"session.start"', '"session.end"'));
    const result = await check(copy);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('npm run build:mod');
  }, 20_000);

  it('fails when the built file is missing', async () => {
    const result = await check(join(dir, 'absent.js'));
    expect(result.code).toBe(1);
  }, 20_000);
});

describe('mod/register.js', () => {
  it('keeps register as a top-level function and the event name as a literal', async () => {
    const text = await readFile(BUILT, 'utf8');
    // `options` carries the plugin's userConfig values (the mod reads only `locale`).
    expect(text).toMatch(/(?:^|[;}\n])function register\(on,\s*options\)/);
    expect(text).toMatch(/export\s*\{\s*register\s*\};?\s*$/);
    expect(text).toContain('on("session.start",');
  });

  it("reports its size and carries no server text beyond the mod's own", async () => {
    const text = await readFile(BUILT, 'utf8');
    // What fills it: the step band, the status line and notices, the consent dialog (about 39 KB
    // with its own texts), the result drawings with the texts they draw with (about 47 KB), the
    // bars of the operations and the progress line. The side panel and the cards above the prompt
    // are no longer reachable from the entry point, so the bundler leaves them out. The server's
    // whole dictionaries, which it must not pull in, are about 150 KB.
    // No size limit for now (owner's decision): the test only reports the size of the bundle.
    process.stdout.write(`mod/register.js: ${Buffer.byteLength(text)} B\n`);
    expect(text).toContain('Dokumentacja API');
    // Keys the mod never uses, from views of other tools: a whole dictionary would carry them.
    for (const foreign of [
      'error.setup_incomplete',
      'initProject.header.reused',
      'data.state.short_rows',
      'link.projectProfile',
    ]) {
      expect(text).not.toContain(foreign);
    }
  });

  it('opens a pane only from the command /loadcraft-panel or the press of a link of the band, and sends nothing to the model', async () => {
    const text = await readFile(BUILT, 'utf8');
    // The card queue, the old tabs and the preferences are gone: nothing draws under a waiting call, keeps a
    // preference or sends a prompt on the user's behalf. The one pane is the panel, and `ui.open` is in
    // `openPanel`, which only the command and the `onPress` of a link of the band reach.
    for (const forbidden of [
      'prompt.submit',
      'loadcraft-compare',
      '"ToolProgress"',
      'holdToasts',
    ]) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    expect(text.match(/\.ui\.open\(/g)).toHaveLength(1);
    const opener = text.indexOf('function openPanel(');
    expect(opener).toBeGreaterThan(-1);
    const call = text.indexOf('.ui.open(');
    expect(call).toBeGreaterThan(opener);
    // Between the head of the function and the call there is no other function.
    expect(text.slice(opener + 10, call)).not.toMatch(/function /);
    // The definition, the command and the press of a link: nothing else calls it.
    expect(text.match(/openPanel\(/g)).toHaveLength(3);
    expect(text).toMatch(/on\("command\.run",\{command:"loadcraft-panel"\},[^]*?openPanel\(/);
    expect(
      text.match(/onPress:async\(\)=>\{await openPanel\(\$,\w+,\w+\);\$\.clock\.after\(0,/g),
    ).toHaveLength(1);
    // The store holds the place of the panel and nothing else: a get and a set.
    expect([...new Set(text.match(/\.store\.\w+/g))].sort()).toEqual(['.store.get', '.store.set']);
    // The band is the step row and one row of progress: no card is passed to it.
    expect(text).not.toMatch(/cardElements|cardTree|"card\./);
  });

  it('has two commands, /loadcraft-stop which asks before it stops anything and /loadcraft-panel', async () => {
    const text = await readFile(BUILT, 'utf8');
    expect(text.match(/command\.register\(/g)).toHaveLength(2);
    expect(text.match(/name:\s*"loadcraft-[a-z-]+"/g)).toEqual([
      'name:"loadcraft-stop"',
      'name:"loadcraft-panel"',
    ]);
    expect(text.match(/on\("command\.run",\s*\{\s*command:\s*"([^"]+)"/g)).toEqual([
      'on("command.run",{command:"loadcraft-stop"',
      'on("command.run",{command:"loadcraft-panel"',
    ]);
    // The one question of the stop command is `$.ui.ask`, and the one cancel call is made after it.
    expect(text.match(/"process_cancel"/g)?.length).toBeGreaterThan(0);
  });

  it('keeps the data layer of the old panel out of the background', async () => {
    const text = await readFile(BUILT, 'utf8');
    // src/data/ is kept for the next panel and nothing imports it: no read of the lists, no state of
    // the panel. Only the link check (`safeHref`) is reachable.
    expect(text).not.toMatch(/detail:\s*"(?:flows|runs)"/);
    for (const forbidden of [
      'withListRead',
      'runListRead',
      'readLists',
      'wantedReads',
      'withProject',
    ]) {
      expect(text, forbidden).not.toContain(forbidden);
    }
    expect(text).not.toMatch(/key:\s*"panel"|key:\s*"deck"|key:\s*"cards"/);
  });

  it('imports only from claude-code and uses no Node API', async () => {
    const text = await readFile(BUILT, 'utf8');
    // The built file is minified (whitespace only), so imports are found by shape, not by line (a string "import" in a dictionary is not one).
    const sources = [
      ...text.matchAll(/(?<=^|[;}\n])import\s*(?:[^;"'(]*?\bfrom\s*)?"([^"]+)"/g),
    ].map((m) => m[1]);
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.every((source) => source === 'claude-code')).toBe(true);
    expect(text).not.toMatch(/(?<=^|[;}\n])import\s*\(/);
    expect(text).not.toMatch(/\brequire\(|\bprocess\.|node:/);
  });
});

describe('hooks/hooks.json', () => {
  it('names the mod under modules beside the untouched SessionStart hook', async () => {
    const json = JSON.parse(await readFile(join(REPO, 'hooks', 'hooks.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(json.modules).toEqual(['../mod/register.js']);
    expect(json.hooks).toEqual({
      SessionStart: [
        {
          hooks: [
            {
              type: 'command',
              command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/session-start.mjs"',
              timeout: 2,
            },
          ],
        },
      ],
    });
    expect(Object.keys(json).sort()).toEqual(['hooks', 'modules']);
  });
});
