// Vitest file (*.spec.ts: see series.spec.ts).
//
// The band has things to press: the toggle of its second row, and, in that row, the four groups of the
// panel (`p b u w`) and one link of the mode. A press does one thing each: the toggle opens or closes the
// row, a link opens the panel at its target (`openPanel`, the one road to `$.ui.open` besides the command).
// The band never sends text and never calls a tool. Read from the code, as a reviewer would read it:
// a press that does more fails here. What each element opens is checked on the pure table (`links.ts`).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { DetailsInput } from '../src/band/details.js';
import { type Mode, type ModeInput } from '../src/band/mode.js';
import { canLink, contextTarget, GROUP_LINKS, linksPlan, targetLabel } from '../src/band/links.js';
import { SECTIONS } from '../src/panel/place.js';
import {
  INITIAL_BARS,
  INITIAL_PROGRESS,
  INITIAL_STATE,
  type BarRow,
  type ModState,
  type RecentEnd,
  type SetupFacts,
} from '../src/state/types.js';
import type { OperationSnapshot } from '../src/view/status.js';

const SRC = join(import.meta.dirname, '..', 'src');

function sourcesOf(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourcesOf(join(dir, entry.name))
      : entry.name.endsWith('.ts')
        ? [join(dir, entry.name)]
        : [],
  );
}

/** The source without comments: a comment may talk of what the code must not do. */
function bare(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|[^:'"`])\/\/.*$/gmu, '$1');
}

const ALL = sourcesOf(SRC).map((path) => ({
  name: relative(SRC, path),
  text: bare(readFileSync(path, 'utf8')),
}));
// The panel (src/panel/) has buttons of its own, covered by panelPress.spec.ts; the band is the rest.
const FILES = ALL.filter((file) => !file.name.startsWith('panel/'));
const REGISTER = FILES.find((file) => file.name === 'register.ts')?.text ?? '';

/** The text of the argument list that opens at `from` (the index of the `(`), balanced. */
function balanced(text: string, from: number): string {
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === '(') depth += 1;
    if (char === ')') {
      depth -= 1;
      if (depth === 0) return text.slice(from, index + 1);
    }
  }
  return text.slice(from);
}

const NOW = 10_000_000;
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const state = (over: Partial<ModState> = {}): ModState => ({
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  environment: { name: 'staging', protected: false },
  step: 6,
  isStale: false,
  hint: 'all_done',
  ...over,
});

const bar = (over: Partial<BarRow> = {}): BarRow => ({
  call: 'c1',
  handle: 'scenario_generation:s1',
  kind: 'scenario_generation',
  tool: 'scenario_generate',
  stage: 'generating',
  startedAt: NOW - 100_000,
  updatedAt: NOW - 1_000,
  open: true,
  ...over,
});

const snapshot = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 135,
  run: 'e-7c41a2d9',
  ...over,
});

interface Given {
  readonly mode: Mode;
  readonly state?: ModState;
  readonly bars?: ModeInput['bars'];
  readonly snapshot?: OperationSnapshot;
}

function inputOf(given: Given): DetailsInput {
  return {
    mode: given.mode,
    input: {
      state: given.state ?? state(),
      bars: given.bars ?? INITIAL_BARS,
      ...(given.snapshot === undefined ? {} : { snapshot: given.snapshot }),
    },
    progress: INITIAL_PROGRESS,
    locale: 'en',
    now: NOW,
  };
}

const facts = (over: Partial<SetupFacts> = {}): SetupFacts => ({
  missing: [],
  flows: 1,
  scenarios: 3,
  recording: false,
  uncertain: 0,
  oldDocs: 0,
  needsInput: 0,
  ...over,
});

const rows = (...list: BarRow[]): ModeInput['bars'] => ({ ...INITIAL_BARS, rows: list });

describe('what each element of the band opens', () => {
  it('has the four groups, by the letters of the panel, p b u w', () => {
    expect(GROUP_LINKS.map((link) => link.hotkey)).toEqual(['p', 'b', 'u', 'w']);
    expect(GROUP_LINKS.map((link) => link.target)).toEqual([
      { group: 'p' },
      { group: 'b' },
      { group: 'u' },
      { group: 'w' },
    ]);
  });

  it('opens a test at Results, Runs, on its run', () => {
    const mode: Mode = { kind: 'test', band: 'active', more: 0 };
    expect(contextTarget(inputOf({ mode, snapshot: snapshot() }))).toEqual({
      group: 'w',
      section: 'runs',
      item: 'e-7c41a2d9',
    });
  });

  it('opens a test that has no run yet at Results, Runs', () => {
    const mode: Mode = { kind: 'test', band: 'active', more: 0 };
    expect(contextTarget(inputOf({ mode }))).toEqual({ group: 'w', section: 'runs' });
  });

  it('opens the result of a test at its run, and has nothing for the end of another operation', () => {
    const flash = (test: boolean): Mode => {
      const recent: RecentEnd = { at: NOW, handle: HANDLE, test, run: 'e-aa11bb22' };
      return { kind: 'flash', band: 'active', more: 0, test, at: NOW, recent };
    };
    expect(contextTarget(inputOf({ mode: flash(true) }))).toEqual({
      group: 'w',
      section: 'runs',
      item: 'e-aa11bb22',
    });
    expect(contextTarget(inputOf({ mode: flash(false) }))).toBeUndefined();
  });

  it('opens an operation at the section of its tool', () => {
    const mode: Mode = { kind: 'operation', band: 'active', more: 0 };
    const at = (tool: string) =>
      contextTarget(inputOf({ mode, bars: rows(bar({ tool, handle: `x:${tool}` })) }));
    expect(at('scenario_generate')).toEqual({ group: 'b', section: 'scenarios' });
    expect(at('flows_suggest_journeys')).toEqual({ group: 'b', section: 'flows' });
    expect(at('run_save_profile')).toEqual({ group: 'u', section: 'profiles' });
    expect(at('run_save')).toEqual({ group: 'u', section: 'tests' });
    expect(at('project_get_docs')).toEqual({ group: 'p' });
  });

  it('opens the alarm at Project, Environments', () => {
    const mode: Mode = { kind: 'alert', band: 'common', more: 0, failures: 3 };
    expect(contextTarget(inputOf({ mode }))).toEqual({ group: 'p', section: 'envs' });
  });

  it('opens a decision at the group of what waits', () => {
    const mode: Mode = { kind: 'decision', band: 'active', more: 0 };
    const waiting = (over: Partial<BarRow>) =>
      inputOf({ mode, bars: rows(bar({ status: 'waiting_user', ...over })) });
    expect(contextTarget(waiting({}))).toEqual({ group: 'b', section: 'scenarios' });
    expect(contextTarget(waiting({ tool: 'run_start', kind: 'test_run', handle: HANDLE }))).toEqual(
      { group: 'w', section: 'runs' },
    );
    // A question of the plugin itself, or what the mod cannot place, opens nothing.
    expect(contextTarget(inputOf({ mode }))).toBeUndefined();
  });

  it('opens the step of the setup at its group', () => {
    const mode: Mode = { kind: 'setup', band: 'setup', more: 0 };
    const of = (over: Partial<SetupFacts>, hint: string) =>
      contextTarget(inputOf({ mode, state: state({ hint, setup: facts(over) }) }));
    expect(of({ flows: 0, scenarios: 0 }, 'no_flows')).toEqual({ group: 'b', section: 'flows' });
    expect(of({ scenarios: 0 }, 'no_scenarios')).toEqual({ group: 'b', section: 'scenarios' });
    expect(of({}, 'needs_data')).toEqual({ group: 'b', section: 'scenarios' });
    expect(of({ missing: ['environments'] }, 'setup_incomplete')).toEqual({
      group: 'p',
      section: 'envs',
    });
    expect(of({ missing: ['evidence'] }, 'setup_incomplete')).toEqual({
      group: 'p',
      section: 'docs',
    });
  });

  it('opens the nudge of the idle band at its section', () => {
    const mode: Mode = { kind: 'idle', band: 'idle', more: 0 };
    const idle = (over: Partial<ModState>) => contextTarget(inputOf({ mode, state: state(over) }));
    expect(idle({ hint: 'no_runs' })).toEqual({ group: 'w', section: 'runs' });
    expect(idle({ setup: facts({ oldDocs: 1, scenarios: 2 }) })).toEqual({
      group: 'b',
      section: 'flows',
    });
    expect(idle({ setup: facts({ scenarios: 1 }) })).toEqual({ group: 'b', section: 'scenarios' });
    // No nudge: no link beyond the groups.
    expect(idle({})).toBeUndefined();
  });

  it('has nothing for a hidden band', () => {
    const mode: Mode = { kind: 'hidden', band: 'common', more: 0 };
    expect(contextTarget(inputOf({ mode }))).toBeUndefined();
  });

  it('names only sections the panel has', () => {
    const mode: Mode = { kind: 'operation', band: 'active', more: 0 };
    for (const tool of [
      'scenario_check_self',
      'flows_import_har',
      'run_save',
      'data_set_bindings',
    ]) {
      const target = contextTarget(
        inputOf({ mode, bars: rows(bar({ tool, handle: `x:${tool}` })) }),
      );
      expect(target).toBeDefined();
      if (target?.section !== undefined) expect(SECTIONS[target.group]).toContain(target.section);
    }
  });
});

describe('the row of links: words, width, room', () => {
  it('needs three rows: the first, the second and its own', () => {
    expect(canLink(2)).toBe(false);
    expect(canLink(3)).toBe(true);
    expect(canLink(undefined)).toBe(false);
  });

  it('names a target by group and section, in the language of the plugin', () => {
    expect(targetLabel({ group: 'w', section: 'runs' }, 'en')).toBe('Results › Runs');
    expect(targetLabel({ group: 'w', section: 'runs' }, 'pl')).toBe('Wyniki › Runy');
    expect(targetLabel({ group: 'p' }, 'pl')).toBe('Projekt');
  });

  it('draws the groups in full, then the context link, while they fit', () => {
    const plan = linksPlan(120, 'en', { group: 'w', section: 'runs' });
    expect(plan.groups.map((group) => `${group.hotkey}:${group.label}`)).toEqual([
      'p:Project',
      'b:Build',
      'u:Run',
      'w:Results',
    ]);
    expect(plan.context).toBe('↗ Results › Runs');
  });

  it('shortens the groups to three letters before it drops the context link', () => {
    const wide = linksPlan(120, 'pl', { group: 'w', section: 'runs' });
    const narrower = linksPlan(60, 'pl', { group: 'w', section: 'runs' });
    expect(wide.groups[2]?.label).toBe('Uruchamianie');
    expect(narrower.groups[2]?.label).toBe('Uru');
    expect(narrower.context).toBeDefined();
  });

  it('drops the context link when even the short groups leave it no room, and keeps the groups', () => {
    const plan = linksPlan(34, 'pl', { group: 'w', section: 'runs' });
    expect(plan.context).toBeUndefined();
    expect(plan.groups).toHaveLength(4);
  });
});

describe('the press of the band', () => {
  it('is in one place, register.ts: the phrase, the toggle and the link, three onPress', () => {
    const holders = FILES.filter((file) => /\bonPress\b/u.test(file.text)).map((file) => file.name);
    expect(holders).toEqual(['register.ts']);
    expect(REGISTER.match(/\bonPress\b/gu) ?? []).toHaveLength(3);
  });

  it('is three Buttons in the module of the band: the phrase and the toggle, each with a key of its own, and the link', () => {
    const buttons = FILES.flatMap((file) =>
      (file.text.match(/\.Button\s*\(/gu) ?? []).map(() => file.name),
    );
    expect(buttons).toEqual(['register.ts', 'register.ts', 'register.ts']);
    expect(REGISTER).toMatch(/key:\s*'details'/u);
    expect(REGISTER).toMatch(/key:\s*'phrase'/u);
  });

  it('the phrase: a press puts it in the prompt through sayPhrase, and does nothing else', () => {
    const at = REGISTER.search(/key:\s*'phrase'/u);
    expect(at).toBeGreaterThan(-1);
    const from = REGISTER.slice(at).search(/\bonPress\s*:/u);
    const handler = REGISTER.slice(at + from).split('\n')[0] ?? '';
    expect(handler.trim()).toBe('onPress: () => sayPhrase($, locale, fill),');
  });

  it('sayPhrase only fills through fillPhrase, else gives the phrase in a toast; it never sends', () => {
    const at = REGISTER.indexOf('async function sayPhrase(');
    expect(at).toBeGreaterThan(-1);
    const body = REGISTER.slice(at, REGISTER.indexOf('\n}\n', at));
    expect(body).toMatch(/await fillPhrase\(\$, phrase\)/u);
    expect(body).toMatch(/\$\.ui\.toast\(fillNotice\(/u);
    expect(body).not.toMatch(/submit|mcp|prompt\.|store\.|update\(/u);
  });

  it('puts only the toggle in the first row and the links in the row beneath the second', () => {
    expect(REGISTER).toMatch(/withToggle\(/u);
    expect(REGISTER).toMatch(/linksRow\(/u);
  });

  it('toggles: toggleDetails, written through the one writer of the atom', () => {
    // The Button's key (a label follows it), not the atom's of the same name.
    const at = REGISTER.search(/key:\s*'details',\s*label:/u);
    expect(at).toBeGreaterThan(-1);
    const from = REGISTER.slice(at).search(/\bonPress\s*:/u);
    expect(from).toBeGreaterThan(-1);
    const handler = REGISTER.slice(at + from).replace(/^onPress\s*:\s*/u, '');
    const start = handler.indexOf('=>');
    expect(handler.startsWith('()')).toBe(true);
    const body = handler.slice(start + 2).trimStart();
    const whole = body.slice(0, body.indexOf('(') + balanced(body, body.indexOf('(')).length);
    expect(whole).toMatch(/^noteDetails\(\s*\$\s*,\s*\(\)\s*=>\s*toggleDetails\([^()]*\)\s*\)$/u);
  });

  it('links: opens the panel at the target and starts its reads, and does nothing else', () => {
    const at = REGISTER.search(/\blinkButton\s*=/u);
    expect(at).toBeGreaterThan(-1);
    const from = REGISTER.slice(at).search(/\bonPress\s*:/u);
    const handler = REGISTER.slice(at + from).replace(/^onPress\s*:\s*/u, '');
    const open = handler.indexOf('{');
    const braces = (() => {
      let depth = 0;
      for (let index = open; index < handler.length; index += 1) {
        if (handler.charAt(index) === '{') depth += 1;
        if (handler.charAt(index) === '}') {
          depth -= 1;
          if (depth === 0) return handler.slice(open, index + 1);
        }
      }
      return '';
    })();
    expect(handler.slice(0, open)).toMatch(/^async\s*\(\)\s*=>\s*$/u);
    expect(braces.replace(/\s+/gu, ' ')).toBe(
      '{ await openPanel($, panel, target); $.clock.after(0, () => enterSection($, gate, panel)); }',
    );
  });

  it('sends nothing, calls no tool and opens nothing, in the modules of the rows', () => {
    for (const name of ['band/details.ts', 'band/links.ts']) {
      const text = FILES.find((file) => file.name === name)?.text ?? '';
      expect(text.length, name).toBeGreaterThan(0);
      for (const pattern of [
        /\$\s*\??\./u,
        /\bprompt\b/u,
        /\bmcp\s*\??\.\s*call\b/u,
        /\bui\s*\.\s*open\b/u,
        /\bcommand\b/u,
        /from 'claude-code'/u,
      ]) {
        expect(text, `${name} ${String(pattern)}`).not.toMatch(pattern);
      }
    }
  });

  it('opens the panel only from an onPress or the command: no other module has ui.open, and openPanel has two callers', () => {
    for (const file of FILES.filter((item) => item.name !== 'register.ts')) {
      expect(file.text, file.name).not.toMatch(/\bui\s*\.\s*open\b|\bopenPanel\b/u);
    }
    expect(REGISTER.match(/\bui\s*\.\s*open\s*\(/gu) ?? []).toHaveLength(1);
    expect(REGISTER).not.toMatch(/\.Link\s*\(/u);
    const calls = [...REGISTER.matchAll(/\bopenPanel\s*\(/gu)]
      .map((match) => match.index)
      .filter((index) => !REGISTER.slice(index - 15, index).includes('function '));
    expect(calls).toHaveLength(2);
    const command = REGISTER.indexOf("on('command.run', { command: 'loadcraft-panel' }");
    const commandEnd = REGISTER.indexOf("\n  on('ui.render'", command);
    const link = REGISTER.search(/\blinkButton\s*=/u);
    const linkEnd =
      link + balanced(REGISTER.slice(link), REGISTER.slice(link).indexOf('ui.Button(') + 9).length;
    const inside = (index: number): string =>
      index > command && index < commandEnd
        ? 'command'
        : index > link && index < linkEnd
          ? 'press'
          : 'elsewhere';
    expect(calls.map(inside).sort()).toEqual(['command', 'press']);
  });

  it('keeps the render of the band and the poll clear of the panel: openPanel is not reached from them', () => {
    const band = REGISTER.slice(REGISTER.indexOf("on('ui.render', { component: 'AbovePrompt' }"));
    const ends = band.indexOf("on('ui.render', { component: 'ToolUse' }");
    const render = band.slice(0, ends);
    // In the render of the band `openPanel` appears once, in the body of the link's onPress.
    expect(render.match(/\bopenPanel\b/gu) ?? []).toHaveLength(1);
    expect(render.match(/\bui\s*\.\s*open\b/gu) ?? []).toHaveLength(0);
  });
});
