// The lists the model copies into a chat table: every row carries its number and a list that was cut
// ends with the line that tells the user to say what to look for.

import { describe, expect, it } from 'vitest';

import { renderFlowsList, type FlowRow } from '../src/render/flows/list.js';
import { createTranslator } from '../src/render/i18n/index.js';
import { renderList, type RunListData, type RunRow } from '../src/render/run/list.js';
import { renderScenarioList, type ScenarioItem } from '../src/render/scenario/list.js';

const flow = (name: string): FlowRow => ({
  id: name,
  name,
  flow_type: 'api',
  version: 1,
  steps: 3,
  needs_input: 0,
  needs_input_definite: 0,
  is_active: true,
  spec_status: null,
  updated_at: '2026-11-22T10:00:00Z',
});

const scenario = (name: string): ScenarioItem => ({
  id: `id-${name}`,
  name,
  source_flow_id: null,
  source_flow_version: null,
  version: 1,
  self_check: null,
  generator_state: null,
  slots: 0,
  updated_at: null,
});

const run = (handle: string): RunRow => ({
  run: handle,
  run_id: `uuid-${handle}`,
  status: 'completed',
  source: 'manual',
  createdAt: '2026-11-22T10:00:00Z',
  durationS: 300,
  targetKind: 'scenario',
  targetId: 'checkout',
  environment: 'staging',
  savedRun: null,
  requests: 100,
  ko: 0,
  sla: 'passed',
  errorMessage: null,
});

const runs = (items: RunRow[], count: number): RunListData => ({
  project_id: 'p',
  count,
  shown: items.length,
  limit: 50,
  target: null,
  items,
  resultsIncluded: false,
  resultsAvailable: false,
});

describe.each([
  ['en', '… 3 more — say what to look for'],
  ['pl', '… jeszcze 3 — powiedz, czego szukać'],
] as const)('chat lists (%s)', (locale, tail) => {
  const t = createTranslator(locale);

  it('flows_list: numbered rows, the cut line says how many are left', () => {
    const text = renderFlowsList(
      {
        project_id: 'p',
        total: 5,
        fetched: 5,
        count: 5,
        shown: 2,
        query: null,
        flows: [flow('alpha'), flow('beta')],
      },
      t,
    );
    const lines = text.split('\n');
    expect(lines[1]).toMatch(/^1\. alpha /u);
    expect(lines[2]).toMatch(/^2\. beta /u);
    expect(lines).toContain(tail);
  });

  it('scenario_list: numbered rows, the cut line says how many are left', () => {
    const text = renderScenarioList(
      { project_id: 'p', count: 5, shown: 2, scenarios: [scenario('one'), scenario('two')] },
      t,
    );
    expect(text).toMatch(/^1\. one v1 \[id-one\]$/mu);
    expect(text).toMatch(/^2\. two v1 \[id-two\]$/mu);
    expect(text.split('\n')).toContain(tail);
  });

  it('scenario_list: a filtered list that is cut keeps the cut line and says how much was searched', () => {
    const text = renderScenarioList(
      {
        project_id: 'p',
        count: 4,
        shown: 1,
        scenarios: [scenario('one')],
        filtered: true,
        searched: { read: 200, total: 350 },
      },
      t,
    );
    const lines = text.split('\n');
    expect(lines[1]).toMatch(/^1\. one v1 /u);
    expect(lines).toContain(tail);
    expect(lines.at(-1)).toMatch(/200/u);
    expect(lines.at(-1)).toMatch(/350/u);
  });

  it('scenario_list: a query that matched nothing says so and does not claim the project has no scenarios', () => {
    const text = renderScenarioList(
      { project_id: 'p', count: 0, shown: 0, scenarios: [], filtered: true },
      t,
    );
    expect(text).toBe(t('scenario_list.no_match'));
    expect(text).not.toBe(t('scenario_list.empty'));
  });

  it('run_list: every run starts with its number and its handle, the figures hang under it', () => {
    const text = renderList(runs([run('e-1a2b3c4d'), run('e-5e6f7a8b')], 5), t);
    const lines = text.split('\n');
    expect(lines[1]).toMatch(/^ {2}1\. e-1a2b3c4d /u);
    expect(lines[2]).toMatch(/^ {5}\S/u);
    expect(lines[3]).toMatch(/^ {2}2\. e-5e6f7a8b /u);
    expect(lines).toContain(`  ${tail}`);
  });

  it('run_list: a list that was not cut has no cut line', () => {
    const text = renderList(runs([run('e-1a2b3c4d')], 1), t);
    expect(text).not.toContain('…');
  });
});
