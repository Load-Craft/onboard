// `run_list` read for the panel (`from_panel`, with the headline results): the series of the runs of one pair
// (target and environment), at most 20 of the newest finished ones, oldest first, for the trend; the run the pair
// has as its baseline is marked. A call of the model carries none of it.

import { describe, expect, it } from 'vitest';

import { runList } from '../../../src/tools/run/list.js';
import { seedBaselinePair } from '../../fake-backend/routes/results.js';
import { seedRunResults, type RunResultsBody } from '../../fake-backend/routes/run.js';
import { SHOP_COLLECTIONS, type ShopExecution } from '../../fake-backend/worlds/shop.js';
import type { Fake } from '../../fake-backend/server.js';
import type { ToolRig } from '../../helpers/rig.js';
import { dataOf, gatlingCalls, RUN, runRig } from './rig.js';

interface Point {
  readonly id: string;
  readonly when: string;
  readonly p95_ms: number | null;
  readonly error_pct: number | null;
  readonly verdict: string | null;
  readonly baseline?: true;
}
interface Series {
  readonly target: string | null;
  readonly environment: string | null;
  readonly points: readonly Point[];
  readonly trend: 'better' | 'worse' | 'flat' | 'unknown';
  readonly baseline_id: string | null;
}
interface ListData {
  readonly items: readonly Record<string, unknown>[];
  readonly series?: Series;
}

const idOf = (index: number): string =>
  `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const timeOf = (index: number): string => new Date(Date.UTC(2026, 10, 1, 10, index)).toISOString();

interface Spec {
  /** p95 of the run, in ms. */
  readonly p95: number;
  readonly environment?: string;
  readonly status?: 'completed' | 'running' | 'failed';
  readonly sla?: 'passed' | 'failed' | null;
  readonly ko?: number;
}

/** The world's performance run cloned once for each spec, run 1 the oldest; plus the results of each. */
function seedSeries(fake: Fake, specs: readonly Spec[]): void {
  const executions = fake.store.collection<ShopExecution>(SHOP_COLLECTIONS.executions);
  const template = executions.get(RUN) as ShopExecution;
  for (const execution of executions.list()) executions.delete(execution.id);
  const results: RunResultsBody['results'] = [];
  specs.forEach((spec, index) => {
    const id = idOf(index + 1);
    executions.insert({
      ...template,
      id,
      status: (spec.status ?? 'completed') as unknown as ShopExecution['status'],
      created_at: timeOf(index + 1),
      started_at: timeOf(index + 1),
      completed_at: timeOf(index + 1),
      sla_verdict:
        spec.sla === undefined || spec.sla === null
          ? null
          : {
              ...(template.sla_verdict as NonNullable<ShopExecution['sla_verdict']>),
              status: spec.sla,
            },
      run_manifest: {
        ...template.run_manifest,
        target_environment_name: spec.environment ?? 'perf',
      },
    });
    results.push({
      id: `r${String(index + 1)}`,
      execution_id: id,
      created_at: timeOf(index + 1),
      total_requests: 1000,
      ok_count: 1000 - (spec.ko ?? 0),
      ko_count: spec.ko ?? 0,
      mean_response_time: spec.p95 / 2,
      p95: spec.p95,
      requests_per_second: 100,
    });
  });
  seedRunResults(fake.store, { results, total: results.length });
}

const rig = (specs: readonly Spec[], baseline?: number): Promise<ToolRig> =>
  runRig({
    tools: [runList],
    seed: (fake) => {
      seedSeries(fake, specs);
      if (baseline !== undefined) seedBaselinePair(fake.store, idOf(1), idOf(baseline));
    },
  });

const flat = (count: number, p95: number): Spec[] => Array.from({ length: count }, () => ({ p95 }));

const seriesOf = async (r: ToolRig, args: Record<string, unknown> = {}): Promise<Series> => {
  const data = dataOf<ListData>(
    await r.call('run_list', {
      include: ['results'],
      limit: 50,
      from_panel: true,
      format: 'data',
      ...args,
    }),
  );
  expect(data.series).toBeDefined();
  return data.series as Series;
};

describe('run_list series (from_panel, with results)', () => {
  it('keeps at most the 20 newest finished runs of the pair, oldest first', async () => {
    const r = await rig(flat(25, 500));
    const series = await seriesOf(r);
    expect(series.points).toHaveLength(20);
    expect(series.points.map((point) => point.id)).toEqual(
      Array.from({ length: 20 }, (_, index) => idOf(index + 6)),
    );
    expect(series.points[0]).toMatchObject({
      p95_ms: 500,
      error_pct: 0,
      verdict: null,
      when: timeOf(6),
    });
    expect(series.environment).toBe('perf');
  });

  it('takes the figures as the backend gave them: p95 in ms, the share of failed requests, the SLA verdict', async () => {
    const r = await rig([
      { p95: 730, ko: 25, sla: 'failed' },
      { p95: 800, ko: 0, sla: 'passed' },
    ]);
    const series = await seriesOf(r);
    expect(series.points).toMatchObject([
      { p95_ms: 730, error_pct: 2.5, verdict: 'failed' },
      { p95_ms: 800, error_pct: 0, verdict: 'passed' },
    ]);
  });

  it('leaves out the runs of another environment and the ones that did not finish', async () => {
    const r = await rig([
      { p95: 500 },
      { p95: 900, environment: 'qa' },
      { p95: 510, status: 'running' },
      { p95: 520, status: 'failed' },
      { p95: 530 },
    ]);
    const series = await seriesOf(r);
    expect(series.points.map((point) => point.id)).toEqual([idOf(1), idOf(5)]);
  });

  it.each([
    [
      'worse: the last runs are over the baseline by more than 5 %',
      [500, 500, 500, 500, 500, 560, 560, 560, 560, 560],
      1,
      'worse',
    ],
    [
      'better: the last runs are under the baseline by more than 5 %',
      [500, 450, 450, 450, 450, 450],
      1,
      'better',
    ],
    ['flat: within 5 % of the baseline', [500, 510, 490, 505, 495, 500], 1, 'flat'],
    [
      'without a baseline, against the runs before the last five',
      [400, 400, 400, 500, 500, 500, 500, 500],
      undefined,
      'worse',
    ],
    ['unknown: a single run', [500], undefined, 'unknown'],
    [
      'unknown: no run before the last five and no baseline',
      [500, 500, 500, 500, 500],
      undefined,
      'unknown',
    ],
  ] as const)('trend %s', async (_name, p95s, baseline, trend) => {
    const r = await rig(
      p95s.map((p95) => ({ p95 })),
      baseline,
    );
    expect((await seriesOf(r)).trend).toBe(trend);
  });

  it('marks the run the pair has as its baseline with one read of it', async () => {
    const r = await rig(flat(6, 500), 3);
    const series = await seriesOf(r);
    expect(series.baseline_id).toBe(idOf(3));
    expect(
      series.points.filter((point) => point.baseline === true).map((point) => point.id),
    ).toEqual([idOf(3)]);
    const reads = gatlingCalls(r).filter((call) => call.path.endsWith('/baseline'));
    expect(reads).toHaveLength(1);
  });

  it('a baseline that cannot be read leaves the series, unmarked', async () => {
    const r = await rig(flat(6, 500), 3);
    r.fake.faults.next(
      'GET',
      '/api/v1/projects/{project_id}/gatling/executions/{execution_id}/baseline',
      {
        status: 500,
        body: { detail: 'down' },
      },
    );
    const series = await seriesOf(r);
    expect(series.points).toHaveLength(6);
    expect(series.baseline_id).toBeNull();
    expect(series.points.some((point) => point.baseline === true)).toBe(false);
  });

  it('the call of the model, and a call without the results, carry no series and ask nothing more', async () => {
    const model = await rig(flat(6, 500), 3);
    const asked = dataOf<ListData>(
      await model.call('run_list', { include: ['results'], limit: 50, format: 'data' }),
    );
    expect(asked).not.toHaveProperty('series');
    expect(gatlingCalls(model).some((call) => call.path.endsWith('/baseline'))).toBe(false);

    const panel = await rig(flat(6, 500), 3);
    const without = dataOf<ListData>(
      await panel.call('run_list', { limit: 50, from_panel: true, format: 'data' }),
    );
    expect(without).not.toHaveProperty('series');
    expect(gatlingCalls(panel).some((call) => call.path.endsWith('/baseline'))).toBe(false);
  });

  it('the text view of a call from the panel is the model’s', async () => {
    const panel = await rig(flat(6, 500), 3);
    const model = await rig(flat(6, 500), 3);
    const args = { include: ['results'], limit: 50 };
    expect((await panel.call('run_list', { ...args, from_panel: true })).text).toBe(
      (await model.call('run_list', args)).text,
    );
  });

  it('marks the runs that are still going as running, only for the panel', async () => {
    const specs: Spec[] = [{ p95: 500 }, { p95: 500, status: 'running' }];
    const panel = await rig(specs);
    const marked = dataOf<ListData>(
      await panel.call('run_list', { limit: 50, from_panel: true, format: 'data' }),
    );
    expect(marked.items.find((item) => item['run_id'] === idOf(2))?.['running']).toBe(true);
    expect(marked.items.find((item) => item['run_id'] === idOf(1))).not.toHaveProperty('running');
    const model = await rig(specs);
    const plain = dataOf<ListData>(await model.call('run_list', { limit: 50, format: 'data' }));
    for (const item of plain.items) expect(item).not.toHaveProperty('running');
  });
});
