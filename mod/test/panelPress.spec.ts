// Vitest file (*.spec.ts: see series.spec.ts).
//
// What the panel may do on a press, read from the code as a reviewer would read it. A press is data
// (`PanelAction`) handed to the hooks module, which answers it in one function, `pressPanel`: it moves
// within the panel, reads, puts a phrase in the prompt box, closes the panel. It never sends a prompt,
// never calls a tool that writes, runs or cancels, and opens nothing. The one `$.ui.open` is in
// `openPanel`, which only the command `/loadcraft-panel` calls.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { GROUP_NEEDS, SECTION_READ_ITEMS } from '../src/panel/reads.js';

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

const FILES = sourcesOf(SRC).map((path) => ({
  name: relative(SRC, path),
  text: bare(readFileSync(path, 'utf8')),
}));
const PANEL = FILES.filter((file) => file.name.startsWith('panel/'));
const REGISTER = FILES.find((file) => file.name === 'register.ts')?.text ?? '';

/** The text of the top-level function `name` of register.ts, braces balanced. */
function functionBody(name: string): string {
  const at = REGISTER.search(new RegExp(`^(?:async )?function ${name}\\(`, 'mu'));
  expect(at, name).toBeGreaterThan(-1);
  const open = REGISTER.indexOf('{', REGISTER.indexOf(')', at) + 1);
  let depth = 0;
  for (let index = open; index < REGISTER.length; index += 1) {
    const char = REGISTER.charAt(index);
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return REGISTER.slice(at, index + 1);
    }
  }
  return REGISTER.slice(at);
}

describe('the elements of the panel', () => {
  it('are made in one file, whose one onPress hands the action to the caller', () => {
    const holders = PANEL.filter((file) => /\bonPress\b/u.test(file.text)).map((file) => file.name);
    expect(holders).toEqual(['panel/elements.ts']);
    const elements = PANEL.find((file) => file.name === 'panel/elements.ts')?.text ?? '';
    expect(elements.match(/\bonPress\b/gu)).toHaveLength(1);
    expect(elements).toMatch(/onPress:\s*\(\)\s*=>\s*handlers\.press\(node\.action\)/u);
    const buttons = PANEL.filter((file) => /\.Button\s*\(/u.test(file.text)).map(
      (file) => file.name,
    );
    expect(buttons).toEqual(['panel/elements.ts']);
  });

  it('touch nothing of `$`, the prompt, the store or a tool', () => {
    for (const file of PANEL) {
      for (const pattern of [
        /\$\s*\??\./u,
        /\bprompt\b\s*\./u,
        /\bstore\b\s*\./u,
        /\bmcp\b\s*\./u,
      ]) {
        expect(file.text, `${file.name}: ${String(pattern)}`).not.toMatch(pattern);
      }
    }
  });
});

describe('pressPanel', () => {
  const press = functionBody('pressPanel');

  it('calls no tool and opens nothing', () => {
    expect(press).not.toMatch(/\bmcp\b|\bopenPanel\b|\bui\s*\.\s*open\b|\bprompt\b/u);
    expect(press).not.toMatch(/process_cancel|run_start|panelRead/u);
  });

  it('answers every action of the tree, and only those', () => {
    const actions = [...press.matchAll(/case '([a-z]+)':/gu)].map((match) => match[1]);
    expect(actions.sort()).toEqual(
      ['act', 'close', 'editor', 'full', 'group', 'hint', 'open', 'refresh'].sort(),
    );
  });

  it('puts the phrase of an action in the prompt only through fillPhrase, never sending it', () => {
    const act = press.slice(press.indexOf("case 'act'"), press.indexOf("case 'open'"));
    expect(act).toMatch(/actionPhrase\(/u);
    expect(act).toMatch(/fillPanelPhrase\(/u);
    expect(act).not.toMatch(/submit|mcp|prompt/u);
  });
});

describe('the traffic profile editor', () => {
  it("only keeps what is typed in the module's memory and puts one phrase in the prompt through fillPhrase", () => {
    for (const name of ['editProfile', 'openProfileEditor', 'pressEditor']) {
      const body = functionBody(name);
      expect(body, name).not.toMatch(
        /\bmcp\b|submit|prompt\.|store\.|update\(|\btool\b|\$\.process/u,
      );
    }
    expect(functionBody('pressEditor')).toMatch(
      /fillPanelPhrase\(\$, view, locale, made\.phrase\)/u,
    );
    expect(functionBody('pressEditor')).toMatch(/editorPhrase\(t, editor\)/u);
    expect(REGISTER.match(/fillPanelPhrase\(\$, view, locale, made\.phrase\)/gu)).toHaveLength(1);
  });

  it('is dropped by Esc before anything else, by the close and by a change of group', () => {
    expect(REGISTER).toMatch(
      /e\.origin\.kind === 'person' && panel\.editor !== undefined\) \{\s*panel\.editor = undefined;/u,
    );
    expect(functionBody('pressPanel')).toMatch(
      /case 'group':\s*view\.full = undefined;\s*view\.editor = undefined;/u,
    );
    expect(functionBody('pressPanel')).toMatch(
      /view\.editor = undefined;\s*view\.opened = false;/u,
    );
  });

  it('takes only a field the editor has, a type it offers and a text cut to a limit', () => {
    const body = functionBody('editProfile');
    expect(body).toMatch(/EDITOR_FIELDS\.find/u);
    expect(body).toMatch(/EDITOR_TYPES as readonly string\[\]/u);
    expect(body).toMatch(/value\.slice\(0, EDITOR_TEXT_LIMIT\)/u);
  });
});

describe('the one opening', () => {
  it('is a `$.ui.open` in openPanel, called only by the command /loadcraft-panel and the press of a link of the band (bandPress.spec.ts)', () => {
    expect(REGISTER.match(/\bui\s*\.\s*open\s*\(/gu)).toHaveLength(1);
    expect(functionBody('openPanel')).toMatch(/\bui\s*\.\s*open\s*\(/u);
    const calls = [...REGISTER.matchAll(/\bopenPanel\s*\(/gu)];
    // the definition, the command and the press of a link of the band
    expect(calls).toHaveLength(3);
    const hook =
      /on\('command\.run',\s*\{\s*command:\s*'loadcraft-panel'\s*\},[\s\S]*?\n {2}\}\);/u.exec(
        REGISTER,
      )?.[0];
    expect(hook).toBeDefined();
    expect(hook).toMatch(/\bopenPanel\s*\(/u);
  });

  it('asks that Esc closes the panel, and takes the keyboard it was asked for', () => {
    const open = functionBody('openPanel');
    expect(open).toMatch(/closeOnEscape:\s*true/u);
    expect(open).toMatch(/focus:\s*true/u);
    expect(open).not.toMatch(/holdToasts/u);
  });
});

describe('the prompt', () => {
  it('is only read and filled, in fillPhrase, and never sent to', () => {
    const calls = [...REGISTER.matchAll(/\$\s*\.\s*prompt\s*\.\s*(\w+)/gu)].map(
      (match) => match[1],
    );
    expect(calls.sort()).toEqual(['fill', 'read']);
    const fill = functionBody('fillPhrase');
    expect(fill).toMatch(/\$\.prompt\.read\(/u);
    expect(fill).toMatch(/\$\.prompt\.fill\(/u);
    expect(REGISTER).not.toMatch(/prompt\s*\.\s*submit/u);
  });
});

describe('the store', () => {
  it('holds the place and nothing else: panel.place, written by goTo and read by ensurePlace', () => {
    const uses = [...REGISTER.matchAll(/\$\s*\.\s*store\s*\.\s*(\w+)\(/gu)].map(
      (match) => match[1],
    );
    expect(uses.sort()).toEqual(['get', 'set']);
    expect(functionBody('goTo')).toMatch(/store\.set\(PLACE_KEY, storedPlace\(place\)\)/u);
    expect(functionBody('ensurePlace')).toMatch(/store\.get\(PLACE_KEY\)/u);
  });
});

describe('the reads', () => {
  it('go through panelRead, which takes only a tool of PANEL_READS and marks the call as the panel own', () => {
    const body = functionBody('panelRead');
    expect(body).toMatch(/panelReadCall\(tool, args\)/u);
    expect(body).toMatch(/if \(call === undefined\) throw/u);
    expect(body).toMatch(/\$\.mcp\.call\(SERVER, call\.tool, call\.args\)/u);
  });

  it('are made nowhere else in the panel code', () => {
    const calls = [...REGISTER.matchAll(/panelRead\(/gu)];
    // the definition, the call of readDue (the reads loadSection found due), the one of
    // readCurrentSteps (the steps of the flow the person is on) and the one of readCurrentSlots
    // (the data slots of the scenario the person is on), the two of the data set the person is on (its
    // first page, and the pages after it), the one of the custom traffic profile the person is on and the one
    // of the comparison of the run the person is on, the one of the data slots of the saved test the person is on
    // and the one of the endpoints of the docs version the project works on
    expect(calls).toHaveLength(10);
    expect(functionBody('readDue')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentSteps')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentSlots')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentDataset')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readMoreCells')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentProfile')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentRun')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentSaved')).toMatch(/panelRead\(\$,/u);
    expect(functionBody('readCurrentEndpoints')).toMatch(/panelRead\(\$,/u);
  });
});

describe('the memory of the project settings', () => {
  it('is kept in the view of the panel only: one write on a read, one on a failed read, one stale mark on a press', () => {
    const load = functionBody('readDue');
    // the one of readDue, and the one of the endpoints of the current docs version (readCurrentEndpoints)
    expect(REGISTER.match(/\bkeepRead\(/gu)).toHaveLength(2);
    expect(REGISTER.match(/\bfailRead\(/gu)).toHaveLength(2);
    expect(load).toMatch(/view\.project = keepRead\(view\.project, item\.keep, data, stamp\)/u);
    expect(load).toMatch(/view\.project = failRead\(view\.project, item\.keep, 'read'\)/u);
    const endpoints = functionBody('readCurrentEndpoints');
    expect(endpoints).toMatch(
      /view\.project = keepRead\(view\.project, 'endpoints', data, stamp\)/u,
    );
    expect(endpoints).toMatch(/view\.project = failRead\(view\.project, 'endpoints', 'read'\)/u);
    expect(functionBody('pressPanel')).toMatch(/view\.project = markMemoryStale\(view\.project/u);
    // and the one stale mark of a change the watch saw (panelChanged)
    expect(functionBody('panelChanged')).toMatch(/view\.project = markMemoryStale\(view\.project/u);
    expect(REGISTER.match(/\bview\.project\s*=[^=]/gu)).toHaveLength(6);
  });

  it('shows "refreshing" only while a read runs: set when a read of the section begins, cleared when the last one ends', () => {
    expect(functionBody('readDue')).toMatch(/view\.reading\.add\(section\)/u);
    expect(functionBody('loadSection')).toMatch(
      /finally\s*\{[^}]*view\.reading\.delete\(section\)/u,
    );
    expect(REGISTER).toMatch(/panel\.reading\.has\(name\)\s*\?\s*\{\s*refreshing: true/u);
  });

  it('takes a notice of a fill away after a few seconds, unless a newer one came', () => {
    const fill = functionBody('showNotice');
    expect(fill).toMatch(/\$\.clock\.after\(NOTICE_MS/u);
    expect(fill).toMatch(/view\.noticeId !== mine/u);
  });

  it('never goes to an atom, the store, the prompt or the model', () => {
    for (const name of ['loadSection', 'pressPanel', 'goTo', 'fillPhrase']) {
      const body = functionBody(name);
      expect(body, name).not.toMatch(/(?:update|notePanelData)\([^)]*(?:project|memory)/u);
      expect(body, name).not.toMatch(/store\.set\([^)]*(?:project|memory)/u);
    }
    for (const file of PANEL) {
      expect(file.text, file.name).not.toMatch(/\batom\(|\bupdate\(|\bsetState\b/u);
    }
  });
});

describe('the steps of a flow', () => {
  it('are read only through the gate, one flow at a time, by the id the data holds', () => {
    const body = functionBody('readCurrentSteps');
    expect(body).toMatch(/gate\.begin\(at, false\)/u);
    expect(body).toMatch(/if \(ticket === undefined\) return/u);
    expect(body).toMatch(/flowIdOf\(known, key\)/u);
    expect(body).toMatch(/flowStepsRead\(id\)/u);
    expect(body).toMatch(/gate\.end\(ticket\)/u);
  });

  it('are kept in the view of the panel only: a read, a failed read and the stale marks', () => {
    expect(REGISTER.match(/\bview\.steps\s*=[^=]/gu)).toHaveLength(4);
    expect(functionBody('readCurrentSteps')).toMatch(/view\.steps =\s*entry === undefined/u);
    expect(functionBody('panelChanged')).toMatch(/view\.steps = markStepsStale\(view\.steps\)/u);
    expect(functionBody('pressPanel')).toMatch(/view\.steps = markStepsStale\(view\.steps\)/u);
    for (const file of PANEL) {
      expect(file.text, file.name).not.toMatch(/\batom\(|\bsetState\b|\.store\b/u);
    }
  });

  it('are read when a flow becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentSteps\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentSteps\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentSteps\(\$, gate, view, force\)/u);
  });

  it('Build reads the docs too, for the version each flow is on', () => {
    expect(functionBody('enterSection')).toMatch(/GROUP_NEEDS\[view\.place\.group\]/u);
    expect(functionBody('sectionsInView')).toMatch(/GROUP_NEEDS\[group\]/u);
  });
});

describe('the re-read of an open panel', () => {
  it('begins in the watch: what applyWatch marks stale it also tells the panel, with the time it saw it', () => {
    const body = functionBody('applyWatch');
    expect(body).toMatch(/await markStale\(\$, stale\)/u);
    expect(body).toMatch(
      /panelChanged\(\$, gate, following\.panel\.view, following\.panel\.rereads, stale, at\)/u,
    );
  });

  it('marks what the panel keeps, and reads only through rereadStale, which asks the panel whether it is open', () => {
    const body = functionBody('panelChanged');
    expect(body).toMatch(/isOpen: \(\) => view\.opened/u);
    expect(body).toMatch(/rereadStale\(state, env, sections, seenAt\)/u);
    expect(body).toMatch(/read: \(section\) => loadSection\(\$, gate, view, section, false\)/u);
    expect(body).not.toMatch(/panelRead|\.mcp\./u);
    expect(REGISTER.match(/\brereadStale\(/gu)).toHaveLength(1);
  });

  it('knows the panel is open from the command that opens it and the pane that is drawn, and closed from its close', () => {
    expect(functionBody('openPanel')).toMatch(/view\.opened = true/u);
    expect(REGISTER).toMatch(/panel\.opened = true;/u);
    expect(REGISTER).toMatch(
      /panel\.opened = false;\s*panel\.cells = undefined;\s*return next\(e\)/u,
    );
    expect(functionBody('pressPanel')).toMatch(
      /view\.opened = false;\s*view\.cells = undefined;\s*await \$\.ui\.close/u,
    );
    expect(REGISTER.match(/\.opened = true/gu)).toHaveLength(2);
  });

  it('records when the reads of a section began and ended, for the change a read made itself', () => {
    const body = functionBody('loadSection');
    expect(body).toMatch(/view\.spans\[section\] = \{\s*running: true/u);
    expect(body).toMatch(/view\.spans\[section\] = \{\s*running: false/u);
  });
});

describe('the data slots of a scenario', () => {
  it('are read only through the gate, one scenario at a time, by the target the data holds', () => {
    const body = functionBody('readCurrentSlots');
    expect(body).toMatch(/gate\.begin\(at, false\)/u);
    expect(body).toMatch(/if \(ticket === undefined\) return/u);
    expect(body).toMatch(/scenarioTargetOf\(known, view\.project, key\)/u);
    expect(body).toMatch(/slotsRead\(target\)/u);
    expect(body).toMatch(/gate\.end\(ticket\)/u);
  });

  it('are kept in the view of the panel only: a read, a failed read and the stale marks', () => {
    expect(REGISTER.match(/\bview\.slots\s*=[^=]/gu)).toHaveLength(4);
    expect(functionBody('readCurrentSlots')).toMatch(/view\.slots =\s*entry === undefined/u);
    expect(functionBody('panelChanged')).toMatch(/view\.slots = markSlotsStale\(view\.slots\)/u);
    expect(functionBody('pressPanel')).toMatch(/view\.slots = markSlotsStale\(view\.slots\)/u);
    for (const file of PANEL) {
      expect(file.text, file.name).not.toMatch(/\batom\(|\bsetState\b|\.store\b/u);
    }
  });

  it('are read when a scenario becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentSlots\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentSlots\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentSlots\(\$, gate, view, force\)/u);
  });

  it('the compositions and the self-check view go through the memory of the section, as reads of it', () => {
    expect(SECTION_READ_ITEMS.scenarios?.map((item) => [item.tool, item.keep ?? 'data'])).toEqual([
      ['scenario_list', 'data'],
      ['scenario_list_compositions', 'compositions'],
      ['process_get_status', 'checks'],
    ]);
  });

  it('the key of the action is drawn once whichever list of Build is in focus', () => {
    expect(functionBody('pressPanel')).toMatch(/action\.act === 'scenarioAction'/u);
  });
});

describe('the cells of a data set', () => {
  it('are read only through the gate, for the current data set, a page at a time', () => {
    for (const name of ['readCurrentDataset', 'readMoreCells']) {
      const body = functionBody(name);
      expect(body, name).toMatch(/gate\.begin\(at, false\)/u);
      expect(body, name).toMatch(/if \(ticket === undefined\) return/u);
      expect(body, name).toMatch(/datasetIdOf\(known, key\)/u);
      expect(body, name).toMatch(/datasetRead\(id/u);
      expect(body, name).toMatch(/gate\.end\(ticket\)/u);
    }
    expect(functionBody('readMoreCells')).toMatch(/nextPage\(view\.cells, key\)/u);
  });

  it('are kept in the view of the panel only: in no atom, no store, no log', () => {
    for (const file of PANEL) {
      expect(file.text, file.name).not.toMatch(/\batom\(|\bsetState\b|\.store\b/u);
    }
    // every assignment of the cells is to the view, and none of them writes an atom
    for (const name of ['readCurrentDataset', 'readMoreCells']) {
      const body = functionBody(name);
      expect(body, name).not.toMatch(/notePanelData|\bupdate\(|\$\.store|\$\.state/u);
      expect(body, name).toMatch(/view\.cells = /u);
    }
  });

  it('are dropped when the data set stops being the current one or the group changes, when the panel closes and when it is closed by Esc', () => {
    expect(functionBody('goTo')).toMatch(
      /place\.group !== view\.place\.group \|\|\s*itemOf\(place, 'datasets'\) !== itemOf\(view\.place, 'datasets'\)\s*\)\s*\{\s*view\.cells = undefined/u,
    );
    expect(functionBody('pressPanel')).toMatch(/case 'close':[\s\S]*view\.cells = undefined/u);
    expect(REGISTER).toMatch(/panel\.opened = false;\s*panel\.cells = undefined/u);
    expect(functionBody('readCurrentDataset')).toMatch(/view\.cells = undefined/u);
  });

  it('are read when a data set becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentDataset\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentDataset\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentDataset\(\$, gate, view, force\)/u);
  });

  it('Enter on the current data set goes to the rows, not to the generic open', () => {
    expect(functionBody('pressPanel')).toMatch(
      /action\.section === 'datasets'\)\s*\{[^}]*pressDatasetRows/u,
    );
    expect(functionBody('pressDatasetRows')).toMatch(/readMoreCells/u);
  });

  it('go stale with the section: the watch and the refresh mark the details and the cells', () => {
    expect(functionBody('panelChanged')).toMatch(/markCellsStale\(view\.cells\)/u);
    expect(functionBody('pressPanel')).toMatch(/markCellsStale\(view\.cells\)/u);
  });

  it('the list goes through the section reads, as data', () => {
    expect(SECTION_READ_ITEMS.datasets?.map((item) => [item.tool, item.keep ?? 'data'])).toEqual([
      ['data_list_datasets', 'data'],
    ]);
  });
});

describe('the steps of a traffic profile', () => {
  it('are read only through the gate, for the current custom profile, by the id the data holds', () => {
    const body = functionBody('readCurrentProfile');
    expect(body).toMatch(/gate\.begin\(at, false\)/u);
    expect(body).toMatch(/if \(ticket === undefined\) return/u);
    expect(body).toMatch(/profileTargetOf\(known, key\)/u);
    expect(body).toMatch(/!target\.custom\) return/u);
    expect(body).toMatch(/profileStepsRead\(target\.id\)/u);
    expect(body).toMatch(/gate\.end\(ticket\)/u);
  });

  it('are kept in the view of the panel only: a read, a failed read and the stale marks', () => {
    expect(REGISTER.match(/\bview\.profileSteps\s*=[^=]/gu)).toHaveLength(4);
    expect(functionBody('readCurrentProfile')).toMatch(
      /view\.profileSteps =\s*entry === undefined/u,
    );
    expect(functionBody('panelChanged')).toMatch(/markProfileStepsStale\(view\.profileSteps\)/u);
    expect(functionBody('pressPanel')).toMatch(/markProfileStepsStale\(view\.profileSteps\)/u);
    expect(functionBody('readCurrentProfile')).not.toMatch(/notePanelData|\$\.store|\$\.state/u);
  });

  it('are read when a profile becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentProfile\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentProfile\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentProfile\(\$, gate, view, force\)/u);
  });

  it('the list goes through the section reads, as data, and the run and the default actions put a phrase and send nothing', () => {
    expect(SECTION_READ_ITEMS.profiles?.map((item) => [item.tool, item.keep ?? 'data'])).toEqual([
      ['run_get_profiles', 'data'],
    ]);
    expect(functionBody('pressPanel')).toMatch(
      /action\.act === 'profileRun' \|\| action\.act === 'profileDefault'/u,
    );
  });
});

describe('the saved tests of the Run group', () => {
  it('the list goes through the section reads, as data, and the other sections the block needs are read with the group', () => {
    expect(SECTION_READ_ITEMS.tests?.map((item) => [item.tool, item.keep ?? 'data'])).toEqual([
      ['run_get_saved', 'data'],
    ]);
    expect(GROUP_NEEDS.u).toEqual(['scenarios', 'runs', 'datasets']);
  });

  it('read the slots of the saved test the person is on through the gate, by the id the data holds', () => {
    const body = functionBody('readCurrentSaved');
    expect(body).toMatch(/gate\.begin\(at, false\)/u);
    expect(body).toMatch(/if \(ticket === undefined\) return/u);
    expect(body).toMatch(/savedTargetOf\(known, key\)/u);
    expect(body).toMatch(/savedDetailRead\(target\.id\)/u);
    expect(body).toMatch(/gate\.end\(ticket\)/u);
    expect(body).not.toMatch(/notePanelData|\$\.store|\$\.state/u);
  });

  it('keep the slots in the view of the panel only, and mark them stale on a refresh and on a change', () => {
    expect(REGISTER.match(/\bview\.savedDetail\s*=[^=]/gu)).toHaveLength(4);
    expect(functionBody('readCurrentSaved')).toMatch(/view\.savedDetail =\s*entry === undefined/u);
    expect(functionBody('panelChanged')).toMatch(/markSavedDetailStale\(view\.savedDetail\)/u);
    expect(functionBody('pressPanel')).toMatch(/markSavedDetailStale\(view\.savedDetail\)/u);
  });

  it('are read when a saved test becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentSaved\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentSaved\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentSaved\(\$, gate, view, force\)/u);
  });

  it('read the details of the data sets and of the runs only when their own group is open, not for the Tests block', () => {
    const body = functionBody('loadSection');
    expect(body).toMatch(/section === 'datasets' && own\) await readCurrentDataset/u);
    expect(body).toMatch(/section === 'runs' && own\) await readCurrentRun/u);
  });

  it('the two actions put a phrase and send nothing', () => {
    const press = functionBody('pressPanel');
    expect(press).toMatch(/action\.act === 'savedRun' \|\| action\.act === 'savedSchedule'/u);
    expect(press).toMatch(/savedActionPhrase\(panelTexts\(locale\), action\.act, known, item\)/u);
  });
});

describe('the runs of the Results group', () => {
  it('the list goes through the section reads, as data, with the results', () => {
    expect(SECTION_READ_ITEMS.runs?.map((item) => [item.tool, item.keep ?? 'data'])).toEqual([
      ['run_list', 'data'],
    ]);
    expect(SECTION_READ_ITEMS.runs?.[0]?.args).toMatchObject({
      include: ['results'],
    });
  });

  it('read the comparison of the run the person is on through the gate, never of a running one', () => {
    const body = functionBody('readCurrentRun');
    expect(body).toMatch(/gate\.begin\(at, false\)/u);
    expect(body).toMatch(/if \(ticket === undefined\) return/u);
    expect(body).toMatch(/runTargetOf\(known, key\)/u);
    expect(body).toMatch(/target\.running\) return/u);
    expect(body).toMatch(/runCompareRead\(target\.handle\)/u);
    expect(body).toMatch(/gate\.end\(ticket\)/u);
    expect(body).not.toMatch(/notePanelData|\$\.store|\$\.state/u);
  });

  it('keep the comparison in the view of the panel only, and mark it stale on a refresh and on a change', () => {
    expect(REGISTER.match(/\bview\.runCompare\s*=[^=]/gu)).toHaveLength(5);
    expect(functionBody('panelChanged')).toMatch(/markRunCompareStale\(view\.runCompare\)/u);
    expect(functionBody('pressPanel')).toMatch(/markRunCompareStale\(view\.runCompare\)/u);
  });

  it('are read when a run becomes the current one, whichever way it was chosen', () => {
    expect(functionBody('pressPanel')).toMatch(/readCurrentRun\(\$, gate, view, false\)/u);
    expect(REGISTER.match(/readCurrentRun\(\$, gate, panel, false\)/gu)).toHaveLength(2);
    expect(functionBody('loadSection')).toMatch(/readCurrentRun\(\$, gate, view, force\)/u);
  });

  it('take the live numbers from the state the status bar holds and read nothing for them', () => {
    const body = functionBody('runningTest');
    expect(body).toMatch(/read\(\$, progress\)/u);
    expect(body).not.toMatch(/\$\.mcp\.call|panelRead\(/u);
  });

  it('put a phrase for a rerun, a baseline and a comparison, and stop only through the question of /loadcraft-stop', () => {
    const press = functionBody('pressPanel');
    expect(press).toMatch(
      /action\.act === 'runRerun' \|\|\s*action\.act === 'runBaseline' \|\|\s*action\.act === 'runCompare'/u,
    );
    // the stop is the one command's own path: the question first, the cancel only after a yes
    expect(press).toMatch(/action\.act === 'runStop'[\s\S]*await stopTest\(\$, gate, locale\)/u);
    expect(press).not.toMatch(/process_cancel|CANCEL_TOOL|\$\.mcp\.call/u);
    expect(REGISTER.match(/\bCANCEL_TOOL\b/gu)).toHaveLength(2);
    expect(functionBody('askToStop')).toMatch(
      /\$\.ui\.ask\([\s\S]*settle\(question, \{ answer \}\) !== 'allow'/u,
    );
  });
});
