/**
 * The reads each section of the project groups makes: the tool, its arguments and where the answer goes
 * (the section's own data through `parse`, or the module's memory under `keep`). Pure, with no `$`, so a
 * test can pipe the real output of a tool through the same readers the panel uses.
 */

import type { ReadArgs } from '../data/reads.js';
import type { PanelData } from './data.js';
import type { MemoryKey } from './memory.js';
import type { Group, Section } from './place.js';
import { parseFlows, MAX_FLOWS } from './flows.js';
import { PAGE_ROWS, parseDatasets } from './datasets.js';
import { MAX_SCENARIOS, parseScenarios, type SlotsTarget } from './scenarios.js';
import { parseProfileRows } from './profiles.js';
import { parseSavedRows } from './saved.js';
import { MAX_RUNS, parseRunRows } from './runs.js';
import { parseDocs, parseEnvs } from './project.js';

/** One read of a section: the tool and its arguments, and where its answer is kept. */
export interface PanelRead {
  readonly tool: string;
  readonly args: ReadArgs;
  /** An answer kept as the data of the section (an atom, panel/data.ts): what it holds, or `undefined`. */
  readonly parse?: (data: unknown, stamp: string) => PanelData | undefined;
  /** An answer kept in the module's own memory (`PanelView.project`), under this key. */
  readonly keep?: MemoryKey;
}

export const SECTION_READ_ITEMS: Readonly<Partial<Record<Section, readonly PanelRead[]>>> = {
  settings: [
    { tool: 'project_get', args: {}, keep: 'profile' },
    { tool: 'project_list_team', args: { me: true }, keep: 'me' },
    { tool: 'project_list_team', args: {}, keep: 'team' },
    { tool: 'run_get_profiles', args: {}, keep: 'profiles' },
    { tool: 'project_list_notes', args: {}, keep: 'notes' },
  ],
  docs: [{ tool: 'project_get_docs', args: { versions: true }, parse: parseDocs }],
  envs: [
    { tool: 'process_get_status', args: {}, parse: parseEnvs },
    { tool: 'project_get_envs', args: {}, keep: 'envs' },
  ],
  http: [{ tool: 'project_get_http_settings', args: {}, keep: 'http' }],
  flows: [{ tool: 'flows_list', args: { limit: MAX_FLOWS }, parse: parseFlows }],
  scenarios: [
    { tool: 'scenario_list', args: { limit: MAX_SCENARIOS }, parse: parseScenarios },
    { tool: 'scenario_list_compositions', args: { limit: MAX_SCENARIOS }, keep: 'compositions' },
    // the self-check view the state file holds (a read of the file; it asks the backend nothing)
    { tool: 'process_get_status', args: { progress: true }, keep: 'checks' },
  ],
  datasets: [{ tool: 'data_list_datasets', args: {}, parse: parseDatasets }],
  profiles: [{ tool: 'run_get_profiles', args: {}, parse: parseProfileRows }],
  tests: [{ tool: 'run_get_saved', args: {}, parse: parseSavedRows }],
  runs: [
    { tool: 'run_list', args: { include: ['results'], limit: MAX_RUNS }, parse: parseRunRows },
  ],
};

/** The most endpoints the panel lists for a docs version (the most the tool returns in one read). */
export const MAX_ENDPOINTS = 200;

/** The read of the endpoints of the docs version the person is on (by its id): all of them, with the counts by method. */
export function endpointsRead(docsId: string): {
  readonly tool: string;
  readonly args: ReadArgs;
} {
  return {
    tool: 'project_get_endpoints',
    args: { docs_id: docsId, limit: MAX_ENDPOINTS },
  };
}

/** The read of the steps of one flow (the outline), made for the flow the person is on. */
export function flowStepsRead(flowId: string): { readonly tool: string; readonly args: ReadArgs } {
  return { tool: 'flows_get', args: { flow_id: flowId } };
}

/** The read of the injection steps of the custom traffic profile the person is on (one profile, by its id). */
export function profileStepsRead(profileId: string): {
  readonly tool: string;
  readonly args: ReadArgs;
} {
  return { tool: 'run_get_profiles', args: { profile: profileId } };
}

/** The read of the data slots of the saved test the person is on (one saved run, by its id). */
export function savedDetailRead(savedId: string): {
  readonly tool: string;
  readonly args: ReadArgs;
} {
  return { tool: 'run_get_saved', args: { saved_run: savedId } };
}

/** The read of the comparison of a finished run with its baseline, made for the run the person is on (by its handle). */
export function runCompareRead(handle: string): {
  readonly tool: string;
  readonly args: ReadArgs;
} {
  return {
    tool: 'results_compare_runs',
    args: { run_id: handle, compare_to: 'baseline', include: ['errors'] },
  };
}

/** The read of the data slots of the scenario or composition the person is on. */
export function slotsRead(target: SlotsTarget): {
  readonly tool: string;
  readonly args: ReadArgs;
} {
  return {
    tool: 'data_get_slots',
    args: target.kind === 'scenario' ? { scenario_id: target.id } : { composition_id: target.id },
  };
}

/**
 * The read of the columns, the consumers and a page of cells of the data set the person is on. The first page
 * asks for the consumers too; the pages after it only for rows.
 */
export function datasetRead(
  id: string,
  page: { readonly offset: number; readonly rows: number } = { offset: 0, rows: PAGE_ROWS },
): { readonly tool: string; readonly args: ReadArgs } {
  return {
    tool: 'data_get_dataset',
    args: {
      dataset_id: id,
      include: page.offset === 0 ? ['rows', 'consumers'] : ['rows'],
      rows: page.rows,
      offset: page.offset,
    },
  };
}

/**
 * The sections a group needs read beside its own: Build draws the docs version of each flow, Results the names
 * of the scenarios and the protection of the environments.
 */
export const GROUP_NEEDS: Readonly<Partial<Record<Group, readonly Section[]>>> = {
  b: ['docs'],
  // Results name the scenario of a run and mark a protected environment: both come from lists of other groups.
  w: ['scenarios', 'envs'],
  // Tests name the scenario of a saved run, its last runs and the data sets its slots are bound to.
  u: ['scenarios', 'runs', 'datasets'],
};
