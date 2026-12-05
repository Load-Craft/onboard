// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// What the next panel keeps of the project (src/data/project.ts, called by nothing yet): a reading of
// the operation in progress, the project, the summary of a report and the live preview. Pure functions
// of the stored data; the same data again writes nothing.
import { describe, expect, it } from 'vitest';

import {
  EMPTY_PROJECT,
  withPreview,
  withProject,
  withReport,
  withSnapshot,
  type ProjectData,
} from '../../src/data/project.js';
import { parseSnapshot, type OperationSnapshot } from '../../src/view/status.js';

const HANDLE = 'test_run:b1c2d3e4';
const LIVE =
  'https://app.loadcraft.io/projects/0b1c2d3e-0000-4000-8000-000000000001/gatling/executions/0b1c2d3e-0000-4000-8000-000000000002/live';

const SNAPSHOT: OperationSnapshot = {
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 405,
  load_elapsed_s: 400,
  planned_s: 600,
  live: { rps: 690, p95_ms: 910, error_pct: 0.6 },
};

const STATUS = {
  asOf: '2026-11-22T11:00:00.000Z',
  environments: [{ name: 'perf', isDefault: true, protected: false, active: true, caps: {} }],
  counts: { flows: 3, scenarios: 2, compositions: 1 },
  recentRuns: [{ handle: 'e-3f9a12c4', target: 'checkout', verdict: 'sla_failed' }],
};
const REPORT = { verdict: { state: 'sla_failed' }, requests: { total: 10 }, thresholds: [] };

const ended = (phase: string, reason?: string): OperationSnapshot => ({
  operation: HANDLE,
  kind: 'test_run',
  phase,
  elapsed_s: 600,
  ...(reason === undefined ? {} : { reason }),
});

describe('what the next panel keeps of the project', () => {
  it('a reading of an operation that is over clears the numbers', () => {
    const data = withSnapshot(EMPTY_PROJECT, SNAPSHOT);
    expect(data.snapshot).toEqual(SNAPSHOT);
    expect(withSnapshot(data, SNAPSHOT)).toBe(data);
    const over = parseSnapshot({
      operation: HANDLE,
      kind: 'test_run',
      phase: 'completed',
      elapsed_s: 600,
    });
    expect(withSnapshot(data, over)).toEqual({});
    expect(withSnapshot(data, undefined)).toEqual({});
    expect(withSnapshot(EMPTY_PROJECT, undefined)).toBe(EMPTY_PROJECT);
  });

  it('the reason of a test that failed stays until another test starts', () => {
    const failed = withSnapshot(
      withSnapshot(EMPTY_PROJECT, SNAPSHOT),
      ended('failed', 'out of VUs'),
    );
    expect(failed.failure).toEqual({ operation: HANDLE, reason: 'out of VUs' });
    expect(withSnapshot(failed, undefined)).toBe(failed);
    expect(withSnapshot(failed, SNAPSHOT).failure).toBeUndefined();
  });

  it('writes nothing when the data did not change, and takes nothing from data of another shape', () => {
    const data = withReport(
      withPreview(withProject(EMPTY_PROJECT, STATUS), HANDLE, LIVE),
      REPORT,
      LIVE,
    );
    expect(withProject(data, STATUS)).toBe(data);
    expect(withReport(data, REPORT, LIVE)).toBe(data);
    expect(withPreview(data, HANDLE, LIVE)).toBe(data);
    expect(withProject(data, { nothing: 1 })).toBe(data);
    expect(withPreview(data, HANDLE, 'http://app.loadcraft.io/x')).toBe(data);
  });

  it('stays JSON the state can hold', () => {
    const data = withReport(
      withProject(withSnapshot(EMPTY_PROJECT, SNAPSHOT), STATUS),
      REPORT,
      LIVE,
    );
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    const asData: ProjectData = data;
    expect(asData).toBe(data);
  });
});
