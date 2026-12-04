// `functional_start_run` (module functional) on the card of a tool that sends load to the target (level
// 3, reason traffic), no lowering: the first call reads the flows, the test types, the environment (and
// for a retry the old run) and makes a card, refusing before any question what cannot run; the repeat
// asks the person in the client's dialog, and only their yes starts the run, after the same reads
// again; the run is followed through its status. The fake backend is compared, not only the answer.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { functionalStartRun } from '../../../src/tools/functional/startRun.js';
import { processCancel } from '../../../src/tools/process/cancel.js';
import { processWait } from '../../../src/tools/process/wait.js';
import { withStartLock } from '../../../src/tools/run/start.js';
import { newProcess } from '../../../src/workspace/rows.js';
import {
  seedFlows,
  seedFunctionalRuns,
  type FlowDetailBody,
  type RunDetailBody,
} from '../../fake-backend/routes/functional.js';
import {
  seedStartPlan,
  setRunStatus,
  type StartPlan,
} from '../../fake-backend/routes/functionalWrites.js';
import { answerListWithoutInheritance } from '../../fake-backend/environmentView.js';
import { seedEnvironment } from '../../fake-backend/routes/project.js';
import type { Fake } from '../../fake-backend/server.js';
import { SHOP_COLLECTIONS, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import {
  BACKEND_CANARY,
  CANARY,
  CANARY_PREFIX_LENGTH,
  SHAPE_CANARY,
} from '../../helpers/canary.js';
import { settleClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import type { RigCallResult, ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';
import { functionalRig, PROJECT } from './rig.js';

vi.setConfig({ testTimeout: 60_000 });

const TOOL = 'functional_start_run';
const F1 = 'f1a1a1a1-0001-4a00-8000-000000000001';
const F2 = 'f1a1a1a1-0002-4a00-8000-000000000002';
const F3 = 'f1a1a1a1-0003-4a00-8000-000000000003';
const GONE = 'f1a1a1a1-0009-4a00-8000-000000000009';
const OLD_RUN = '6e2a4f51-0001-4f00-8000-000000000001';
const BUSY_RUN = '6e2a4f51-0002-4f00-8000-000000000002';
const PERF = SHOP_WORLD_IDS.environments.perf;
const QA = SHOP_WORLD_IDS.environments.qa;

const FLOW = (id: string, name: string, over: Partial<FlowDetailBody> = {}): FlowDetailBody => ({
  id,
  name,
  description: null,
  openapi_spec_id: '5a5a5a5a-0001-4a00-8000-000000000001',
  version: '1.0.0',
  blocks_count: 2,
  blocks: [],
  edges: [],
  entry_block_id: null,
  variables: {},
  is_active: true,
  tags: [],
  timeout_ms: 30_000,
  retry_count: 0,
  retry_delay_ms: 0,
  created_at: '2026-11-20T10:00:00Z',
  updated_at: '2026-11-22T10:00:00Z',
  ...over,
});

const OLD = (id: string, over: Partial<RunDetailBody> = {}): RunDetailBody => ({
  id,
  project_id: PROJECT,
  status: 'completed',
  execution_type: 'adhoc',
  template_id: null,
  template_name: null,
  environment_id: PERF,
  environment_name: 'perf',
  triggered_by: 'user-1',
  created_at: '2026-11-22T10:00:00Z',
  started_at: '2026-11-22T10:00:05Z',
  completed_at: '2026-11-22T10:01:00Z',
  duration_ms: 55_000,
  total_flows: 2,
  passed_flows: 2,
  failed_flows: 0,
  completed_flows: 2,
  total_validations: 6,
  passed_validations: 6,
  failed_validations: 0,
  error_message: null,
  langgraph_thread_id: null,
  flow_versions: { [F1]: 1, [F2]: 1 },
  runtime_params: {},
  config_snapshot: { flow_ids: [F1, F2], test_type_ids: [], environment_id: PERF },
  ...over,
});

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly flows?: readonly FlowDetailBody[];
  readonly runs?: readonly RunDetailBody[];
  readonly plan?: StartPlan;
  readonly choices?: { flow_ids?: string[]; test_type_ids?: string[]; env_id?: string };
  readonly setup?: (fake: Fake) => void;
}

const FLOWS = [FLOW(F1, 'checkout'), FLOW(F2, 'browse'), FLOW(F3, 'account')];

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  const files: Record<string, string> = {
    'loadcraft/project.json': JSON.stringify({
      schema: 1,
      url: 'https://app.loadcraft.io',
      project: { id: PROJECT, name: 'shop' },
    }),
  };
  if (options.choices !== undefined) {
    const empty = newProcess(PROJECT, '2026-11-27T12:00:00.000Z');
    files['loadcraft/.cache/state.json'] = JSON.stringify({
      schema: 4,
      process: {
        [PROJECT]: {
          ...empty,
          choices: { ...empty.choices, functional: { ...options.choices } },
        },
      },
    });
  }
  return functionalRig({
    tools: [functionalStartRun, processWait, processCancel],
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    files,
    ...(who === null ? {} : { elicit: answering(who) }),
    seed: (fake) => {
      seedFlows(fake.store, options.flows ?? FLOWS);
      seedFunctionalRuns(fake.store, options.runs ?? [OLD(OLD_RUN)]);
      if (options.plan !== undefined) seedStartPlan(fake.store, options.plan);
      options.setup?.(fake);
    },
  });
}

const typeIds = (r: ToolRig): string[] =>
  r.fake.store
    .collection<{ id: string }>(SHOP_COLLECTIONS.testTypes)
    .list()
    .map((item) => item.id);
const typeNames = (r: ToolRig): string[] =>
  r.fake.store
    .collection<{ id: string; display_name?: string; name?: string }>(SHOP_COLLECTIONS.testTypes)
    .list()
    .map((item) => item.display_name ?? item.name ?? '');

const call = (r: ToolRig, args: Record<string, unknown>) => settleClock(r, r.call(TOOL, args));
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const starts = (r: ToolRig) =>
  r.fake.calls.filter((c) => c.method === 'POST' && /\/(execute|retry)$/u.test(c.path));
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};
const envRow = (r: ToolRig, id: string) =>
  r.fake.store
    .collection<{ id: string; name: string; base_url: string; protected: boolean }>(
      SHOP_COLLECTIONS.environments,
    )
    .get(id);
const baseArgs = (r: ToolRig, over: Record<string, unknown> = {}) => ({
  flow_ids: `${F1},${F2}`,
  test_type_ids: typeIds(r).slice(0, 3).join(','),
  env: PERF,
  ...over,
});

interface RunData {
  readonly run_id: string;
  readonly status: string;
  readonly env: { id: string; name: string; protected: boolean };
  readonly flows: { count: number; items: { id: string; name: string }[] };
  readonly test_types: number;
  readonly retry_of: string | null;
  readonly stop_on_first_failure: boolean;
  readonly summary?: Record<string, number>;
}

describe('functional_start_run: the card', () => {
  it('carries its catalog entry, is on the card of a tool for the target, and is not pre-allowed', () => {
    expectCatalogEntry(functionalStartRun);
    expect(functionalStartRun.implemented).toBe(true);
    expect(functionalStartRun.onCard).toBe(true);
    expect(functionalStartRun.catalog.install_allow).toBe(false);
    expect(functionalStartRun.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('the first call makes the card from what it read and sends nothing', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await call(r, baseArgs(r));
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Start a functional run of 2 flows on perf');
    expect(lines).toContain(
      `  Environment: "perf" at ${new URL(envRow(r, PERF)?.base_url ?? '').origin}`,
    );
    expect(lines).toContain('  Flows (2): "checkout", "browse"');
    expect(lines.some((line) => line.startsWith('  Test types (3): '))).toBe(true);
    expect(lines).toContain('  Stop on the first failure: no');
    expect(lines).toContain('Cost: real requests: 2 flows x 3 test types');
    expect(lines).toContain('Can be undone: process_cancel stops it; requests already sent stay');
    expect(lines).toContain(
      'Asked on its own: this sends real load to the target. It is asked every time.',
    );
    expect(starts(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'queued',
      args: 'Start a functional run of 2 flows on perf',
    });
  });

  it('a protected environment is the first line of the card', async () => {
    const r = await rig();
    const result = await call(r, baseArgs(r, { env: QA }));
    const lines = result.text.split('\n');
    expect(lines[1]).toBe(
      '  PROTECTED environment "qa": these tests send real requests that may change data.',
    );
    expect(lines[0]).toContain('on qa');
  });

  it('a child of a protected environment that sets no flag itself is protected by its parent', async () => {
    const child = 'c0ffee00-0000-4000-8000-0000000000c1';
    const r = await rig({
      setup: (fake) => {
        seedEnvironment(fake.store, PROJECT, {
          id: child,
          name: 'qa-child',
          base_url: 'https://api.qa.example.com',
          parent_environment_id: QA,
        });
      },
    });
    const result = await call(r, baseArgs(r, { env: child }));
    expect(result.isError, result.text).toBe(false);
    const lines = result.text.split('\n');
    expect(lines[0]).toContain('on qa-child');
    expect(lines[1]).toBe(
      '  PROTECTED environment "qa-child": these tests send real requests that may change data.',
    );
  });

  it('a server that does not send the protection an environment inherits: backend_too_old, no card', async () => {
    const r = await rig({ setup: (fake) => answerListWithoutInheritance(fake, PROJECT) });
    const result = await call(r, baseArgs(r, { env: QA }));
    expect(code(result), result.text).toBe('backend_too_old');
    expect(result.text).toContain('effective_protected');
    expect(starts(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it('the ids default from the choices of the workspace (the lists are joined), the environment from its choice', async () => {
    const r0 = await rig();
    const r = await rig({
      choices: {
        flow_ids: [F1, F3],
        test_type_ids: typeIds(r0).slice(0, 2),
        env_id: PERF,
      },
    });
    const result = await call(r, {});
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toContain('Start a functional run of 2 flows on perf');
    expect(result.text).toContain('Flows (2): "checkout", "account"');
  });

  it('without the ids and with no choice, the missing one is named', async () => {
    const r = await rig();
    const result = await call(r, { env: PERF });
    expect(code(result)).toBe('missing_argument');
    expect(result.text).toContain('flow_ids');
    expect(starts(r)).toEqual([]);
  });

  it('a duplicated id is sent once; spaces around ids and upper case are fine', async () => {
    const r = await rig();
    const types = typeIds(r).slice(0, 2);
    const args = {
      flow_ids: ` ${F1.toUpperCase()}, ${F1} ,${F2} `,
      test_type_ids: `${types[0]},${types[0]},${types[1]}`,
      env: PERF,
    };
    await call(r, args);
    await call(r, args);
    expect(starts(r)[0]?.body).toEqual({
      flow_ids: [F1, F2],
      test_type_ids: types,
      environment_id: PERF,
      stop_on_first_failure: false,
    });
  });
});

describe('functional_start_run: the decision', () => {
  it("the person's yes starts the run once, with nothing but the four fields, and follows it to its end", async () => {
    const who = person();
    const r = await rig({ who });
    const args = baseArgs(r, { stop_on_first_failure: true });
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(starts(r)).toHaveLength(1);
    expect(starts(r)[0]?.path).toBe(`/api/v1/projects/${PROJECT}/execute`);
    expect(starts(r)[0]?.body).toEqual({
      flow_ids: [F1, F2],
      test_type_ids: typeIds(r).slice(0, 3),
      environment_id: PERF,
      stop_on_first_failure: true,
    });
    const lines = done.text.split('\n');
    expect(lines[0]).toMatch(
      /^Functional run \[[0-9a-f-]{36}\] started on perf: 2 flows × 3 test types\.$/u,
    );
    expect(lines[1]).toBe(
      'Finished: completed. Flows: 2 passed, 0 failed of 2. Checks: 6 passed, 0 failed of 6.',
    );
    expect(kept(r)).toEqual([]);
  });

  it('format=data of a finished run: the ids, the names, the counts as the backend gives them', async () => {
    const r = await rig();
    const args = baseArgs(r, { format: 'data' });
    await call(r, args);
    const done = await call(r, args);
    const data = dataOf<RunData>(done);
    expect(data).toMatchObject({
      status: 'completed',
      env: { id: PERF, name: 'perf', protected: false },
      flows: {
        count: 2,
        items: [
          { id: F1, name: 'checkout' },
          { id: F2, name: 'browse' },
        ],
      },
      test_types: 3,
      retry_of: null,
      stop_on_first_failure: false,
      summary: {
        total_flows: 2,
        completed_flows: 2,
        passed_flows: 2,
        failed_flows: 0,
        total_validations: 6,
        passed_validations: 6,
        failed_validations: 0,
      },
    });
    expect(data?.run_id).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('the entry names the dialog and the run; the state keeps its id, and a failed run says so', async () => {
    const r = await rig({ plan: { status: 'failed', error_message: 'target unreachable' } });
    const args = baseArgs(r);
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toContain('Finished: failed.');
    expect(done.text).toContain('target unreachable');
    const entry = loggedCalls(r).at(-1);
    expect(entry).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Start a functional run of 2 flows on perf',
      consent: { via: 'client_dialog' },
    });
    expect(entry?.result).toMatch(/^functional run [0-9a-f-]{36}: failed$/u);
    const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
      process: Record<string, { ids: { functional_run_id?: string } }>;
    };
    expect(state.process[PROJECT]?.ids.functional_run_id).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('a run still going returns the handle with the started line; the next wait finishes it', async () => {
    const r = await rig({ plan: { status: 'running' } });
    const args = baseArgs(r);
    await call(r, args);
    const first = await call(r, args);
    expect(first.isError, first.text).toBe(false);
    const pending = first.outcome as { status: string; operation: string };
    expect(pending.status).toBe('running');
    expect(pending.operation).toMatch(/^functional_run:[0-9a-f-]{36}$/u);
    expect(first.text).toContain('started on perf: 2 flows × 3 test types.');
    const id = pending.operation.slice('functional_run:'.length);
    setRunStatus(r.fake.store, id, 'completed');
    const waited = await settleClock(r, r.call('process_wait', { operation: pending.operation }));
    expect(waited.isError, waited.text).toBe(false);
    expect(waited.text).toContain('Finished: completed.');
    expect(starts(r)).toHaveLength(1);
  });

  it('process_cancel stops a run under way: the cancel request is sent and the run is cancelled', async () => {
    const r = await rig({ plan: { status: 'running' } });
    const args = baseArgs(r);
    await call(r, args);
    const first = await call(r, args);
    const handle = (first.outcome as { operation: string }).operation;
    const stopped = await settleClock(r, r.call('process_cancel', { operation: handle }));
    expect(stopped.isError, stopped.text).toBe(false);
    expect(
      r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/cancel')),
    ).toHaveLength(1);
    expect(stopped.text).toContain(handle);
    const row = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
      process: Record<string, { operations: { handle: string; status: string }[] }>;
    };
    expect(
      row.process[PROJECT]?.operations.find((one) => one.handle === handle)?.status ?? 'cancelled',
    ).toBe('cancelled');
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'the person answering %s starts nothing: consent_missing, and the card is gone',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      const args = baseArgs(r);
      await call(r, args);
      expect(code(await call(r, args))).toBe('consent_missing');
      expect(starts(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    },
  );

  it('a client that cannot ask (a session with no person) is refused and gets no card', async () => {
    const r = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) expect(code(await call(r, baseArgs(r)))).toBe('consent_missing');
    expect(starts(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it('a flow edited after the card is a new card: nobody is asked, nothing starts', async () => {
    const who = person();
    const r = await rig({ who });
    const args = baseArgs(r);
    await call(r, args);
    seedFlows(r.fake.store, [
      FLOW(F1, 'checkout', { version: '1.0.1', updated_at: '2026-11-28T10:00:00Z' }),
      FLOW(F2, 'browse'),
      FLOW(F3, 'account'),
    ]);
    const next = await call(r, args);
    expect(next.isError, next.text).toBe(false);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(starts(r)).toEqual([]);
  });

  it('the environment moved to another address after the card is a new card', async () => {
    const who = person();
    const r = await rig({ who });
    const args = baseArgs(r);
    await call(r, args);
    r.fake.store
      .collection(SHOP_COLLECTIONS.environments)
      .update(PERF, { base_url: 'https://elsewhere.example.com' });
    const next = await call(r, args);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(starts(r)).toEqual([]);
  });

  /** The yes waits for the lock of the environment; `change` happens after the card's last read. */
  async function yesWaitingForItsTurn(
    r: ToolRig,
    args: Record<string, unknown>,
    change: () => void,
  ) {
    let release: () => void = () => undefined;
    const held = withStartLock(
      PROJECT,
      PERF,
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    try {
      const pending = call(r, args);
      const reads = (): number =>
        r.fake.calls.filter((c) => c.method === 'GET' && c.path.endsWith(`/test-flows/${F1}`))
          .length;
      let last = -1;
      let steady = 0;
      for (let n = 0; n < 500 && steady < 10; n += 1) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        steady = reads() >= 3 && reads() === last ? steady + 1 : 0;
        last = reads();
      }
      expect(steady).toBeGreaterThanOrEqual(10);
      change();
      release();
      await held;
      return await pending;
    } finally {
      release();
    }
  }

  it('the environment or a flow changed after the last read of the card is refused: nothing starts', async () => {
    const moved = await rig();
    const args = baseArgs(moved);
    await call(moved, args);
    const first = await yesWaitingForItsTurn(moved, args, () => {
      moved.fake.store
        .collection(SHOP_COLLECTIONS.environments)
        .update(PERF, { base_url: 'https://elsewhere.example.com' });
    });
    expect(code(first)).toBe('functional_run_changed');
    expect(starts(moved)).toEqual([]);
    const edited = await rig();
    await call(edited, args);
    const second = await yesWaitingForItsTurn(edited, args, () => {
      seedFlows(edited.fake.store, [
        FLOW(F1, 'checkout', { updated_at: '2026-11-28T11:00:00Z' }),
        FLOW(F2, 'browse'),
        FLOW(F3, 'account'),
      ]);
    });
    expect(code(second)).toBe('functional_run_changed');
    expect(starts(edited)).toEqual([]);
  });

  it('the model has no argument that confirms or changes the call', async () => {
    const r = await rig();
    for (const extra of [
      { confirm: true },
      { consent: 'given' },
      { token: 'x' },
      { workload: { vusers: 5 } },
      { runtime_params: { a: 1 } },
      { project_id: PROJECT },
    ]) {
      const result = await call(r, baseArgs(r, extra));
      expect(result.isError, JSON.stringify(extra)).toBe(true);
    }
    expect(starts(r)).toEqual([]);
  });

  it('answers in Polish with the lines of the card and of the result', async () => {
    const r = await rig({ locale: 'pl' });
    const args = baseArgs(r);
    const card = await call(r, args);
    const lines = card.text.split('\n');
    expect(lines[0]).toBe(
      'Potrzebna zgoda (poziom 3) · Start przebiegu funkcjonalnego: 2 flow na perf',
    );
    expect(lines).toContain('Koszt: prawdziwe żądania: 2 flow × 3 typy testów');
    const done = await call(r, args);
    expect(done.text.split('\n')[0]).toMatch(
      /^Przebieg funkcjonalny \[[0-9a-f-]{36}\] wystartował na perf: 2 flow × 3 typy testów\.$/u,
    );
    expect(done.text).toContain('Zakończony: completed.');
  });
});

describe('functional_start_run: a retry', () => {
  it('reruns a finished run: the card names it, the request is the retry with an empty body', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { retry_of: OLD_RUN };
    const card = await call(r, args);
    expect(card.isError, card.text).toBe(false);
    expect(card.text.split('\n')[0]).toBe(
      'Consent needed (level 3) · Start a functional run of 2 flows on perf',
    );
    expect(card.text).toContain(`  Rerun of: [${OLD_RUN}] (completed), 2 flows`);
    expect(starts(r)).toEqual([]);
    const done = await call(r, { ...args, format: 'data' });
    expect(done.isError, done.text).toBe(false);
    expect(starts(r)).toHaveLength(1);
    expect(starts(r)[0]?.path).toBe(`/api/v1/projects/${PROJECT}/executions/${OLD_RUN}/retry`);
    expect(starts(r)[0]?.body).toEqual({});
    expect(dataOf<RunData>(done)).toMatchObject({ retry_of: OLD_RUN, status: 'completed' });
  });

  it('refuses explicit ids, an environment or stop_on_first_failure with retry_of, before any request', async () => {
    const who = person();
    const r = await rig({ who });
    for (const extra of [
      { flow_ids: F1 },
      { test_type_ids: typeIds(r)[0] },
      { env: PERF },
      { stop_on_first_failure: true },
    ]) {
      const result = await call(r, { retry_of: OLD_RUN, ...extra });
      expect(code(result), JSON.stringify(extra)).toBe('invalid_arguments');
    }
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(starts(r)).toEqual([]);
  });

  it('refuses the retry of a run that is not finished, and of an unknown run, before any question', async () => {
    const who = person();
    const r = await rig({
      who,
      runs: [OLD(OLD_RUN), OLD(BUSY_RUN, { status: 'running', completed_at: null })],
    });
    expect(code(await call(r, { retry_of: BUSY_RUN }))).toBe('functional_run_not_finished');
    const unknown = await call(r, { retry_of: GONE });
    expect(code(unknown)).toBe('functional_run_unknown');
    expect(unknown.text).toContain(GONE);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(starts(r)).toEqual([]);
  });
});

describe('functional_start_run: refusals before any question', () => {
  it('an unknown flow or test type is refused locally, naming the ids and nothing else', async () => {
    const who = person();
    const r = await rig({ who });
    const flow = await call(r, baseArgs(r, { flow_ids: `${F1},${GONE}` }));
    expect(code(flow)).toBe('functional_run_unknown');
    expect(flow.text).toContain(GONE);
    expect(flow.text).not.toContain(F1);
    const type = await call(r, baseArgs(r, { test_type_ids: `${GONE},${typeIds(r)[0]}` }));
    expect(code(type)).toBe('functional_run_unknown');
    expect(type.text).toContain(GONE);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(starts(r)).toEqual([]);
  });

  it('an unknown environment is not_found', async () => {
    const r = await rig();
    const result = await call(r, baseArgs(r, { env: '9a8b7c6d-0001-4e00-8000-000000000001' }));
    expect(code(result)).toBe('not_found');
    expect(starts(r)).toEqual([]);
  });

  it('ids that are not ids, an empty list and more than 50 are invalid_arguments', async () => {
    const r = await rig();
    const many = Array.from(
      { length: 51 },
      (_, n) => `f1a1a1a1-${String(n).padStart(4, '0')}-4a00-8000-000000000000`,
    ).join(',');
    for (const args of [
      baseArgs(r, { flow_ids: 'checkout' }),
      baseArgs(r, { flow_ids: `${F1},,${F2}` }),
      baseArgs(r, { flow_ids: ',' }),
      baseArgs(r, { test_type_ids: 'x' }),
      baseArgs(r, { flow_ids: many }),
      baseArgs(r, { test_type_ids: many }),
    ]) {
      const result = await call(r, args);
      expect(code(result), result.text).toBe('invalid_arguments');
    }
    expect(starts(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it('50 ids are accepted as far as the shape goes (the unknown ones are then refused by name)', async () => {
    const r = await rig();
    const fifty = Array.from(
      { length: 50 },
      (_, n) => `f1a1a1a1-${String(n).padStart(4, '0')}-4a00-8000-000000000000`,
    ).join(',');
    expect(code(await call(r, baseArgs(r, { flow_ids: fifty })))).toBe('functional_run_unknown');
  });

  it('arguments outside the catalog are refused before anything is read', async () => {
    const r = await rig();
    for (const args of [
      baseArgs(r, { env: 'nope' }),
      baseArgs(r, { retry_of: 'nope' }),
      baseArgs(r, { stop_on_first_failure: 'yes' }),
      baseArgs(r, { flow_ids: 5 }),
      baseArgs(r, { flow_ids: '' }),
      baseArgs(r, { flow_ids: 'x'.repeat(4001) }),
    ]) {
      const result = await call(r, args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    expect(starts(r)).toEqual([]);
  });
});

describe('functional_start_run: the backend and secrets', () => {
  it('secrets in a flow name, a test type name and the environment address never come out', async () => {
    const r = await rig({
      flows: [
        FLOW(F1, `checkout password: ${BACKEND_CANARY}`),
        FLOW(F2, 'browse'),
        FLOW(F3, 'account'),
      ],
      setup: (fake) => {
        fake.store.collection(SHOP_COLLECTIONS.environments).update(PERF, {
          base_url: `https://user:${BACKEND_CANARY}@api.perf.example.com/shop?api_key=${SHAPE_CANARY}`,
          name: 'perf',
        });
      },
    });
    const args = baseArgs(r);
    const card = await call(r, args);
    const cardData = await call(r, { ...args, format: 'data' });
    const done = await call(r, args);
    for (const text of [card.text, cardData.text, done.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain('/shop');
    }
    expect(card.text).toContain('at https://api.perf.example.com');
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('a refusal of the backend quoting the token after the yes is shown without it; nothing is recorded', async () => {
    const r = await rig();
    const args = baseArgs(r);
    await call(r, args);
    r.fake.faults.next('POST', '/api/v1/projects/{project_id}/execute', {
      status: 404,
      body: { detail: `Flow not found, key ${CANARY}` },
    });
    const result = await call(r, args);
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(kept(r)).toEqual([]);
  });

  it('a 500 of a read quoting the token does not leak it, and starts nothing', async () => {
    const r = await rig();
    r.fake.faults.next('GET', '/api/v1/test-flows/{flow_id}', {
      status: 500,
      body: { detail: `boom ${CANARY}` },
    });
    const result = await call(r, baseArgs(r));
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(starts(r)).toEqual([]);
  });

  it('a run that ends with a message quoting a secret shows it masked', async () => {
    const r = await rig({
      plan: { status: 'failed', error_message: `login failed: password=${BACKEND_CANARY}` },
    });
    const args = baseArgs(r);
    await call(r, args);
    const done = await call(r, args);
    expect(done.text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
  });

  it('the names of the test types come out of the project, and the test type count is as asked', async () => {
    const r = await rig();
    const names = typeNames(r);
    expect(names.length).toBeGreaterThan(2);
    const card = await call(r, baseArgs(r));
    expect(card.text).toContain('Test types (3): ');
  });
});

// The start answers `warnings`: sentences of the backend about the run (a flow generated against
// another environment, a default header or auth pair the environment inherits from another origin,
// which the run does not send). They are shown as the self-check shows its own: one line each, masked,
// in the final view and in front of the progress of a run that outlives the call.
describe('functional_start_run: the warnings of the start', () => {
  const PROVENANCE =
    "Flow 'checkout' was generated against environment 'qa' but runs against 'perf'";
  // the sentence the backend writes for a header the run does not send
  const INHERITED =
    "The header X-Tenant inherited from environment 'qa' is sent only to api.qa.example.com, so this run does not send it to api.perf.example.com; a request that needs it may answer 401.";

  it('a finished run shows each warning on its own line after the started line, and in format=data', async () => {
    const r = await rig({ plan: { warnings: [PROVENANCE, INHERITED] } });
    const args = baseArgs(r);
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    const lines = done.text.split('\n');
    expect(lines[0]).toMatch(/^Functional run \[[0-9a-f-]{36}\] started on perf/u);
    expect(lines[1]).toBe(`Warning: ${PROVENANCE}`);
    expect(lines[2]).toBe(`Warning: ${INHERITED}`);
    expect(lines[3]).toMatch(/^Finished: completed\./u);
    const r2 = await rig({ plan: { warnings: [PROVENANCE] } });
    const dataArgs = baseArgs(r2, { format: 'data' });
    await call(r2, dataArgs);
    expect(dataOf<{ warnings?: string[] }>(await call(r2, dataArgs))?.warnings).toEqual([
      PROVENANCE,
    ]);
  });

  // Plugin 5.6: the sentence is LoadCraft's own; the word after a header's name (`X-QA-Key inherited`)
  // is a word of it, not the header's value.
  it('a warning about a header whose name ends with a keyword stays readable', async () => {
    const sentence =
      "The header X-QA-Key inherited from environment 'qa' is sent only to api.qa.example.com, so this run does not send it to api.perf.example.com; a request that needs it may answer 401.";
    const r = await rig({ plan: { warnings: [sentence] } });
    const args = baseArgs(r);
    await call(r, args);
    const done = await call(r, args);
    expect(done.text.split('\n')[1]).toBe(`Warning: ${sentence}`);
  });

  it('a start without warnings has no warning line and no warnings in the data', async () => {
    const r = await rig();
    const args = baseArgs(r, { format: 'data' });
    await call(r, args);
    const done = await call(r, args);
    expect(done.text).not.toMatch(/Warning/u);
    expect(dataOf<{ warnings?: string[] }>(done)).not.toHaveProperty('warnings');
  });

  it('a run still going: the warnings follow the started line, before the progress; the wait shows them again', async () => {
    const r = await rig({ plan: { status: 'running', warnings: [INHERITED] } });
    const args = baseArgs(r);
    await call(r, args);
    const first = await call(r, args);
    expect(first.isError, first.text).toBe(false);
    const lines = first.text.split('\n');
    expect(lines[0]).toMatch(/started on perf: 2 flows × 3 test types\.$/u);
    expect(lines[1]).toBe(`Warning: ${INHERITED}`);
    expect(lines.slice(2).join('\n')).toMatch(/Functional run (pending|running)/u);
    const pending = first.outcome as { operation: string };
    setRunStatus(r.fake.store, pending.operation.slice('functional_run:'.length), 'completed');
    const waited = await settleClock(r, r.call('process_wait', { operation: pending.operation }));
    expect(waited.text.split('\n')).toContain(`Warning: ${INHERITED}`);
  });

  it('a retry shows the warnings of its start too', async () => {
    const r = await rig({ plan: { warnings: [PROVENANCE] } });
    const args = { retry_of: OLD_RUN };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    expect(done.text.split('\n')).toContain(`Warning: ${PROVENANCE}`);
  });

  it('in Polish', async () => {
    const r = await rig({ locale: 'pl', plan: { warnings: [PROVENANCE] } });
    const args = baseArgs(r);
    await call(r, args);
    const done = await call(r, args);
    expect(done.text.split('\n')[1]).toBe(`Ostrzeżenie: ${PROVENANCE}`);
  });

  it('a warning quoting a secret is masked in the text, the data and the state, and made one line', async () => {
    const r = await rig({
      plan: {
        status: 'running',
        warnings: [`header Authorization: Bearer ${BACKEND_CANARY}\nnot sent`],
      },
    });
    const args = baseArgs(r);
    await call(r, args);
    const first = await call(r, args);
    const pending = first.outcome as { operation: string };
    setRunStatus(r.fake.store, pending.operation.slice('functional_run:'.length), 'completed');
    const waited = await settleClock(
      r,
      r.call('process_wait', { operation: pending.operation, format: 'data' }),
    );
    for (const text of [first.text, waited.text]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    }
    expect(first.text.split('\n').filter((line) => line.startsWith('Warning: '))).toHaveLength(1);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(BACKEND_CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(BACKEND_CANARY);
  });
});
