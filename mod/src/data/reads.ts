/**
 * The arguments of the read-only status calls the next panel makes to fill its lists: the first 20
 * flows, the first 20 runs, the outline of one flow. Pure, with no `$`. The call itself (`$.mcp.call`),
 * the gate and the order of the reads belong to the panel that uses it; only `PANEL_READS` is used yet (by the hook), and
 * nothing here reads the server in the background (see facts.ts).
 */

import type { WantedRead } from './lists.js';

/**
 * Every tool that takes `from_panel`, but `process_cancel`: the reads of the catalog (class `read` or `read+secret`,
 * level 1) that declare it. The `tool.call` hook in register.ts refuses `from_panel` on each of them when the model
 * sets it, whether the panel reads it or not. mod/test/consent.spec.ts holds this list to the catalog and to the hook.
 */
export const FROM_PANEL_TOOLS = [
  'process_get_status',
  'process_watch',
  'project_get_docs',
  'flows_list',
  'flows_get',
  'scenario_list',
  'scenario_list_compositions',
  'data_get_slots',
  'run_get_profiles',
  'run_plan',
  'run_get_saved',
  'run_list',
  'results_compare_runs',
  'project_get',
  'project_list_team',
  'project_get_envs',
  'project_get_http_settings',
  'data_list_datasets',
  'data_get_dataset',
  'project_get_endpoints',
  'project_list_notes',
] as const;

/**
 * The tools the panel calls, all with `from_panel`: the reads of FROM_PANEL_TOOLS it uses, the status and the wait
 * for a change. Never a write, a run or a cancel: those go as a phrase the person sends. A read the panel does not
 * make is not here (`run_plan`), so the panel cannot call it; mod/test/consent.spec.ts holds this list to the reads
 * the mod names.
 */
export const PANEL_READS = [
  'process_get_status',
  'process_watch',
  'project_get_docs',
  'flows_list',
  'flows_get',
  'scenario_list',
  'scenario_list_compositions',
  'data_get_slots',
  'run_get_profiles',
  'run_get_saved',
  'run_list',
  'results_compare_runs',
  'project_get',
  'project_list_team',
  'project_get_envs',
  'project_get_http_settings',
  'data_list_datasets',
  'data_get_dataset',
  'project_get_endpoints',
  'project_list_notes',
] as const;

/** A list read again no sooner than this after the last read of it, whatever the state says. */
export const LIST_READ_GAP_MS = 2_000;

/** What `process_get_status` takes for a read: data only, marked as the mod's own, nothing that writes. */
export type ReadArgs = Readonly<Record<string, unknown>>;

export function readArgs(wanted: WantedRead): ReadArgs {
  switch (wanted.kind) {
    case 'flows':
      return { format: 'data', from_panel: true, detail: 'flows' };
    case 'runs':
      return { format: 'data', from_panel: true, detail: 'runs' };
    case 'outline':
      return { format: 'data', from_panel: true, result: { kind: 'flow', id: wanted.flow } };
  }
}

const PANEL_READ_TOOLS: ReadonlySet<string> = new Set(PANEL_READS);

/** Whether the panel may call `tool`: a tool of `PANEL_READS`, by its bare name. */
export const isPanelRead = (tool: string): boolean => PANEL_READ_TOOLS.has(tool);

export interface PanelReadCall {
  readonly tool: string;
  readonly args: ReadArgs;
}

/**
 * The call the panel makes for a read: the tool and its arguments, with `format: "data"` and
 * `from_panel: true` set last, so that nothing the caller passes takes either back. `undefined` for a
 * tool that is not on the list, which the panel then does not call.
 */
export function panelReadCall(tool: string, args: ReadArgs): PanelReadCall | undefined {
  if (!isPanelRead(tool)) return undefined;
  return { tool, args: { ...args, format: 'data', from_panel: true } };
}
