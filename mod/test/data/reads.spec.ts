// Vitest file (*.spec.ts: see series.spec.ts).
//
// What the panel reads: only the tools of PANEL_READS, always as data and as the panel's own call
// (`from_panel: true`). A caller cannot take either back, and a tool that writes, runs or cancels is
// not on the list.
import { describe, expect, it } from 'vitest';

import { PANEL_READS, isPanelRead, panelReadCall } from '../../src/data/reads.js';

describe('panelReadCall', () => {
  it('makes a call of a listed tool with format data and from_panel true', () => {
    for (const tool of PANEL_READS) {
      expect(panelReadCall(tool, {})).toEqual({
        tool,
        args: { format: 'data', from_panel: true },
      });
    }
  });

  it('keeps the arguments of the caller and lets none of them undo the two it sets', () => {
    expect(panelReadCall('run_list', { limit: 50, include: ['results'] })?.args).toEqual({
      limit: 50,
      include: ['results'],
      format: 'data',
      from_panel: true,
    });
    expect(
      panelReadCall('flows_list', { format: 'text', from_panel: false, limit: 5 })?.args,
    ).toEqual({ limit: 5, format: 'data', from_panel: true });
  });

  it('refuses a tool that is not a read of the list', () => {
    for (const tool of [
      'process_cancel',
      'run_start',
      'run_start_saved',
      'run_save_profile',
      'results_set_baseline',
      'data_set_bindings',
      'project_check_env',
      'mcp__plugin_loadcraft_lc__flows_list',
      '',
      'toString',
      '__proto__',
    ]) {
      expect(panelReadCall(tool, {}), tool).toBeUndefined();
      expect(isPanelRead(tool), tool).toBe(false);
    }
  });

  it('has no write, run or cancel on its list', () => {
    expect(PANEL_READS).not.toContain('process_cancel');
    for (const tool of PANEL_READS) {
      expect(tool, tool).toMatch(/_(get|list|watch|plan|compare)|_get_|^process_get_status$/u);
    }
  });
});
