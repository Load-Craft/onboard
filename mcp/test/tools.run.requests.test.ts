// Planning and starting a run, split into `run_plan` and `run_start`, ask LoadCraft for the same
// things as the two tools they replaced. `fixtures/run-test-requests.json` holds the requests the
// fake backend saw from the old run tool and the old profiles tool for every way through them (ids as
// `:id`, polls of a run collapsed into `times`): the profiles of a composition, of a scenario, with
// the data check and on a protected environment; a start of a composition with thresholds, of a
// scenario, with the default profile, left running, refused for consent, confirmed, refused for
// short data, joining a run of the same load and refused for another. The new tools must send
// the same requests in the same order with the same bodies, reads included. Since FIX-72 the client
// the tools share asks `/meta` once, before the first request of a path: a plan now asks it too
// (the old profiles tool never checked the backend) and a second start no longer asks it again.
// Since DOKTOR-02 a plan with the data check of a scenario sends the scenario's data check once per
// profile; the old profiles tool checked compositions only.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ALL_TOOLS } from '../src/tools/index.js';
import { runPlan } from '../src/tools/run/plan.js';
import { runStart } from '../src/tools/run/startRun.js';
import { RUN_PATHS, recordRunPaths, type RecordedRequest } from './helpers/runRequests.js';

const RECORDED = JSON.parse(
  readFileSync(new URL('./fixtures/run-test-requests.json', import.meta.url), 'utf8'),
) as Readonly<Record<string, readonly RecordedRequest[]>>;

const writes = (requests: readonly RecordedRequest[]): RecordedRequest[] =>
  requests.filter((request) => request.method !== 'GET' && !request.path.endsWith('/preflight'));

describe('run_plan and run_start against the recording of the tools they replaced', () => {
  // The tools are walked through every path once, by the first test that needs it (the fakes of the walk
  // live inside a test), and each test reads what they sent: three walks of the same paths took longer
  // than a test may on a slow runner (CI, Node 22).
  let walk: ReturnType<typeof recordRunPaths> | undefined;
  const recording = (): ReturnType<typeof recordRunPaths> =>
    (walk ??= recordRunPaths([runStart, runPlan], { plan: 'run_plan', start: 'run_start' }));

  it('replace both old tools', () => {
    const names: string[] = ALL_TOOLS.map((tool) => tool.name);
    expect(names).toContain('run_plan');
    expect(names).toContain('run_start');
    expect(names).not.toContain(['run', 'test'].join('_'));
    expect(names).not.toContain(['list', 'profiles'].join('_'));
  });

  it('the recording covers every path', () => {
    expect(Object.keys(RECORDED).sort()).toEqual(Object.keys(RUN_PATHS).sort());
  });

  it('every path sends the recorded requests in the recorded order', async () => {
    const now = await recording();
    for (const [name, recorded] of Object.entries(RECORDED)) {
      if (name.startsWith('start-')) {
        // A start is the person's: a card first (its own reads and data checks), then the repeat, which reads
        // again before it starts. What is sent that starts or saves anything is the recorded sequence, and every
        // data check the old tool made is among the new ones.
        expect(writes(now[name] ?? []), name).toEqual(writes(recorded));
        const preflights = (list: readonly RecordedRequest[]): Set<string> =>
          new Set(
            list
              .filter((request) => request.path.endsWith('/preflight'))
              .map((request) => JSON.stringify(request.body)),
          );
        // the card checks the data too (before the question), so the new tool may check more, never less
        for (const body of preflights(recorded))
          expect(preflights(now[name] ?? []), name).toContain(body);
      } else {
        expect(now[name], name).toEqual(recorded);
      }
    }
  }, 300_000);

  it('run_plan sends no request that saves anything or starts a run', async () => {
    const now = await recording();
    for (const name of Object.keys(RUN_PATHS).filter((path) => path.startsWith('plan-'))) {
      expect(writes(now[name] ?? []), name).toEqual([]);
    }
  }, 300_000);

  it('a start asks for consent and sends nothing that starts load', async () => {
    const now = await recording();
    const asked = now['start-protected-asks-consent'] ?? [];
    expect(writes(asked)).toEqual([]);
    expect(asked.some((request) => request.path.endsWith('/execute'))).toBe(false);
  }, 300_000);
});
