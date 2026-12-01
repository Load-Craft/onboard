// `results_get_report` (module results): the arguments of the catalog (`run_id`, `compare_to`), their
// defaults from the workspace, the refusal of the old ones, and the masking of the names and texts
// of the target in the data and in the text.

import { describe, expect, it } from 'vitest';

import { resultsGetReport } from '../../../src/tools/results/getReport.js';
import { seedComparison, type SeededComparison } from '../../fake-backend/routes/compare.js';
import { seedBaseline, type BaselineBody } from '../../fake-backend/routes/results.js';
import {
  SHOP_COLLECTIONS,
  type ShopExecution,
  type ShopExecutionResult,
} from '../../fake-backend/worlds/shop.js';
import { SHAPE_CANARY } from '../../helpers/canary.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import type { RigCallResult, ToolRig } from '../../helpers/rig.js';
import {
  BASELINE_ESTABLISHED,
  BASELINE_NOT_ESTABLISHED,
  COMPARE_SYNTHETIC,
  OTHER,
  OTHER_HANDLE,
  RUN,
  RUN_HANDLE,
  STATE_WITH_RUN,
  STATE_WITHOUT_RUN,
} from './fixtures.js';
import { BOUND, errorCode, readsOf, resultsRig, runCalls, STATE_PATH, stateFile } from './rig.js';

const TOOL = 'results_get_report';
const SECRET_LINE = `Authorization: Bearer ${SHAPE_CANARY}`;

interface ReportDataShape {
  readonly failure?: string;
  readonly thresholds?: readonly { readonly label?: string }[];
  readonly endpoints: readonly { readonly name: string }[];
  readonly comparison?: {
    readonly previous: string;
    readonly differences: readonly { readonly kind: string; readonly text?: string }[];
    readonly notes: readonly { readonly kind: string; readonly text?: string }[];
  };
}

interface Options {
  readonly state?: string;
  readonly baseline?: BaselineBody;
  readonly comparison?: SeededComparison;
}

function rig(options: Options = {}): Promise<ToolRig> {
  return resultsRig({
    tools: [resultsGetReport],
    files: {
      'loadcraft/project.json': BOUND,
      ...(options.state === undefined ? {} : { [STATE_PATH]: options.state }),
    },
    seed: (fake) => {
      seedComparison(fake.store, OTHER, RUN, options.comparison ?? COMPARE_SYNTHETIC);
      if (options.baseline !== undefined) seedBaseline(fake.store, RUN, options.baseline);
    },
  });
}

/** The data of a `format: "data"` call: the first line; the links of the result follow it. */
function dataOf<T>(result: RigCallResult): T {
  if (result.isError) throw new Error(`the call failed: ${result.text}`);
  return JSON.parse(result.text.split('\n')[0] ?? '') as T;
}

const compareReads = (r: ToolRig): string[] =>
  runCalls(r)
    .filter((call) => call.path.endsWith('/baseline') || call.path.includes('/compare'))
    .map((call) => call.path.slice(call.path.lastIndexOf('/') + 1));

describe('results_get_report: the arguments of the catalog', () => {
  it('carries its catalog entry: description, class, level, annotations and log templates', async () => {
    expectCatalogEntry(resultsGetReport);
    expect(resultsGetReport.implemented).toBe(true);
    const r = await rig();
    const tool = (await r.session.listTools()).find((candidate) => candidate.name === TOOL);
    expect(tool?.annotations?.readOnlyHint).toBe(true);
  });

  it.each([
    ['execution', RUN_HANDLE],
    ['project', 'shop'],
  ])('refuses the old argument %s before any request', async (name, value) => {
    const r = await rig();
    const result = await r.call(TOOL, { run_id: RUN_HANDLE, [name]: value });
    expect(result.isError).toBe(true);
    expect(runCalls(r)).toEqual([]);
  });

  it('takes the run of the workspace when run_id is left out, and no comparison without a choice', async () => {
    const r = await rig({
      state: stateFile({ ids: { project_id: STATE_WITH_RUN.ids.project_id, run_id: RUN } }),
    });
    const result = await r.call(TOOL, {});
    expect(result.isError, result.text).toBe(false);
    expect(compareReads(r)).toEqual([]);
  });

  it('asks for run_id when the workspace has no run', async () => {
    const r = await rig({ state: stateFile(STATE_WITHOUT_RUN) });
    const result = await r.call(TOOL, {});
    expect(errorCode(result)).toBe('missing_argument');
    expect(runCalls(r)).toEqual([]);
  });

  it('leaves a log entry with the run, the verdict and the counts', async () => {
    const r = await rig();
    const result = await r.call(TOOL, { run_id: RUN_HANDLE });
    expect(result.isError, result.text).toBe(false);
    const [entry] = readsOf(r);
    expect(entry?.[0]).toBe(TOOL);
    expect(entry?.[1]).toBe(RUN_HANDLE);
    expect(entry?.[2]).toMatch(/^[a-z_]+: [0-9 ]+ requests, \d+ errors, p95 [\d.]+ ms$/u);
  });

  it('compares with the choice of the workspace (the baseline) when compare_to is left out', async () => {
    const r = await rig({ state: stateFile(STATE_WITH_RUN), baseline: BASELINE_ESTABLISHED });
    const data = dataOf<ReportDataShape>(await r.call(TOOL, { format: 'data' }));
    expect(data.comparison?.previous).toBe(OTHER_HANDLE);
    expect(compareReads(r)[0]).toBe('baseline');
  });

  it('compare_to "baseline" compares with the pinned baseline of the run', async () => {
    const r = await rig({ baseline: BASELINE_ESTABLISHED });
    const data = dataOf<ReportDataShape>(
      await r.call(TOOL, { run_id: RUN_HANDLE, compare_to: 'baseline', format: 'data' }),
    );
    expect(data.comparison?.previous).toBe(OTHER_HANDLE);
  });

  it('compare_to "baseline" with no baseline pinned is no_baseline', async () => {
    const r = await rig({ baseline: BASELINE_NOT_ESTABLISHED });
    const result = await r.call(TOOL, { run_id: RUN_HANDLE, compare_to: 'baseline' });
    expect(errorCode(result)).toBe('no_baseline');
  });

  it('compare_to by a run handle compares with that run', async () => {
    const r = await rig();
    const data = dataOf<ReportDataShape>(
      await r.call(TOOL, { run_id: RUN, compare_to: OTHER_HANDLE, format: 'data' }),
    );
    expect(data.comparison?.previous).toBe(OTHER_HANDLE);
  });
});

describe('results_get_report: the names and texts of the target are masked', () => {
  it('masks a credential in the failure, a request name, a threshold label and a comparison text, in the data and in the text', async () => {
    const reasons = [`Build differs. ${SECRET_LINE}`];
    const r = await rig({
      comparison: {
        ...COMPARE_SYNTHETIC,
        comparable: false,
        not_comparable_reasons: reasons,
        warnings: [`Note. ${SECRET_LINE}`],
      },
    });
    const executions = r.fake.store.collection<ShopExecution & Record<string, unknown>>(
      SHOP_COLLECTIONS.executions,
    );
    executions.update(RUN, {
      status: 'failed',
      sla_verdict: null,
      run_exit_code: 137,
      error_message: `Injector exited. ${SECRET_LINE}`,
    });
    const results = r.fake.store.collection<ShopExecutionResult & Record<string, unknown>>(
      SHOP_COLLECTIONS.results,
    );
    const stored = results.require(RUN);
    const [endpoint, ...others] = stored.endpoints;
    if (endpoint === undefined) throw new Error('the world has requests');
    results.update(RUN, { endpoints: [{ ...endpoint, name: `GET /x ${SECRET_LINE}` }, ...others] });

    const asData = await r.call(TOOL, { run_id: RUN, compare_to: OTHER, format: 'data' });
    const asText = await r.call(TOOL, { run_id: RUN, compare_to: OTHER });
    for (const text of [asData.text, asText.text]) {
      expect(text).not.toContain(SHAPE_CANARY);
    }
    const data = dataOf<ReportDataShape>(asData);
    expect(data.failure).toContain('Injector exited');
    expect(data.endpoints.some((row) => row.name.includes('GET /x'))).toBe(true);
    const differences = data.comparison?.differences.filter((item) => item.kind === 'backend');
    expect(differences?.[0]?.text).toContain('Build differs');
    r.assertClean();
  });

  it('masks a credential in the label of a threshold the plugin has no name for', async () => {
    const r = await rig();
    const executions = r.fake.store.collection<ShopExecution & Record<string, unknown>>(
      SHOP_COLLECTIONS.executions,
    );
    const verdict = executions.require(RUN).sla_verdict;
    if (verdict === null) throw new Error('the world has a verdict');
    const [first, ...rest] = verdict.assertions;
    if (first === undefined) throw new Error('the world has assertions');
    executions.update(RUN, {
      sla_verdict: {
        ...verdict,
        assertions: [
          {
            ...first,
            metric: { kind: 'request_percentage', requests: 'all', stat: null, percentile: null },
            target_label: `events ${SECRET_LINE}`,
          },
          ...rest,
        ],
      },
    });
    const asData = await r.call(TOOL, { run_id: RUN, format: 'data' });
    const asText = await r.call(TOOL, { run_id: RUN });
    expect(asData.text).not.toContain(SHAPE_CANARY);
    expect(asText.text).not.toContain(SHAPE_CANARY);
    const label = dataOf<ReportDataShape>(asData).thresholds?.find(
      (item) => item.label !== undefined,
    );
    expect(label?.label).toContain('events');
  });
});
