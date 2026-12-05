// Vitest file (*.spec.ts: see series.spec.ts).
//
// The guard of the panel's words: a key the panel code can ask for is in the Polish and the English
// dictionary, so that no "[key]" is ever drawn. Literal keys are found in the code; a key built from a
// state or a reason (a template family) is checked against the list of what the server can send.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { panelEn, panelPl } from '../../../mcp/src/render/i18n/panel.js';
import { panelWordsEn, panelWordsPl } from '../../src/panelWords.js';

const ROOT = join(import.meta.dirname, '..', '..', '..');
const PANEL_DIR = join(ROOT, 'mod', 'src', 'panel');
const files = readdirSync(PANEL_DIR)
  .filter((name) => name.endsWith('.ts'))
  .map((name) => join(PANEL_DIR, name));
const source = files.map((file) => readFileSync(file, 'utf8')).join('\n');

const en: Record<string, unknown> = { ...panelEn, ...panelWordsEn };
const pl: Record<string, unknown> = { ...panelPl, ...panelWordsPl };

/** The check statuses of the server, read from its generated API types. */
function serverStatuses(): string[] {
  const types = readFileSync(join(ROOT, 'mcp', 'src', 'http', 'generated', 'api.d.ts'), 'utf8');
  const found =
    /pending, running, repairing in flight; rest terminal\.\s*\* @enum \{string\}\s*\*\/\s*status: ([^;]+);/u.exec(
      types,
    );
  if (found?.[1] === undefined) throw new Error('the self-check status union was not found');
  return [...found[1].matchAll(/"([a-z_]+)"/gu)].map((match) => match[1] ?? '');
}

/** The kinds of fixed phrases, read from the table that names the word each one needs. */
function phraseKinds(): string[] {
  const table = /const PHRASES = \{([^}]*)\}/u.exec(
    readFileSync(join(PANEL_DIR, 'phrases.ts'), 'utf8'),
  );
  if (table?.[1] === undefined) throw new Error('the phrase table was not found');
  return [...table[1].matchAll(/^\s*([A-Za-z]+):/gmu)].map((match) => match[1] ?? '');
}

const FLOW_STATUSES = ['ready', 'stale', 'incomplete', 'failing', 'unchecked'];

/** Keys of the module's store, not of a dictionary. */
const NOT_WORDS = new Set(['panel.place']);

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** What each template family of keys is filled with: the key prefix and the values it takes. */
const FAMILIES: Record<string, readonly string[]> = {
  'panel.scen.state.': [...serverStatuses(), 'other'],
  'panel.flows.state.': FLOW_STATUSES,
  'panel.flows.reason.': ['needs_input', 'old_docs'],
  'panel.scen.reason.': [
    'slot_missing',
    'self_check_failed',
    'self_check_none',
    'self_check_old',
    'drifted',
    'flow_stale',
    'needs_input',
    'invalid',
  ],
  'panel.phrase.': phraseKinds(),
  'panel.cron.dayShort.': DAYS,
  'panel.cron.on.': DAYS,
  'panel.saved.target.': ['scenario', 'composition'],
  'panel.scen.op.': ['scenario_generation', 'self_check', 'drift_check'],
  'panel.group.': ['p', 'b', 'u', 'w'],
  'panel.reason.': ['no_data', 'read', 'unknown'],
  'panel.runs.judgement.': ['better', 'worse', 'same'],
  'panel.envs.reason.': ['never_probed', 'probe_failed'],
  'panel.profiles.unit.': ['users', 'concurrent', 'rate'],
  'panel.runs.sla.': ['passed', 'failed', 'none'],
  'panel.runs.metric.': [
    'ko_count',
    'max_response_time',
    'mean_response_time',
    'p50',
    'p75',
    'p90',
    'p95',
    'p99',
    'requests_per_second',
    'total_requests',
  ],
};

describe('the words of the panel', () => {
  it('has every literal key the panel code names, in Polish and in English', () => {
    const keys = new Set(
      [...source.matchAll(/'(panel\.[A-Za-z0-9_.]*[A-Za-z0-9_])'/gu)].map(
        (match) => match[1] ?? '',
      ),
    );
    expect(keys.size).toBeGreaterThan(100);
    const missing = [...keys].filter(
      (key) => !NOT_WORDS.has(key) && (!(key in pl) || !(key in en)),
    );
    expect(missing).toEqual([]);
  });

  it('has the words of every key a template builds, for every value the server can send', () => {
    const prefixes = new Set(
      [...source.matchAll(/`(panel\.[A-Za-z0-9_.]*)\$\{/gu)].map((match) => match[1] ?? ''),
    );
    const unknown = [...prefixes].filter((prefix) => FAMILIES[prefix] === undefined);
    expect(unknown).toEqual([]);
    for (const [prefix, values] of Object.entries(FAMILIES)) {
      const missing = values.filter(
        (value) => !(`${prefix}${value}` in pl) || !(`${prefix}${value}` in en),
      );
      expect(missing).toEqual([]);
    }
  });

  it('knows every status the server can send for a self-check', () => {
    expect(serverStatuses()).toEqual(
      expect.arrayContaining([
        'pending',
        'running',
        'repairing',
        'passed',
        'failed',
        'interrupted',
      ]),
    );
  });
});
