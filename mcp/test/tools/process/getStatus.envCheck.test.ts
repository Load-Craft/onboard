// `process_get_status` data block: `environments[].check` is the view of the backend's `last_probe` of
// each environment (`ok` / `failed` / `never`, the time, the probe's code), read from the environment
// list the status already reads: no request more. The field never carries an address. The warnings
// `env_unchecked` and `env_failed` are counted from it, per environment.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import { SHOP_IDS } from '../../golden/index.js';
import { registerFlowRoutes } from '../../fake-backend/routes/flows.js';
import { registerLookupRoutes } from '../../fake-backend/routes/lookup.js';
import { registerStatusRoutes } from '../../fake-backend/routes/status.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop, SHOP_COLLECTIONS, SHOP_WORLD_IDS } from '../../fake-backend/worlds/shop.js';
import { createTestClock } from '../../helpers/clock.js';
import { CANARY, toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const PROBED_AT = '2026-11-22T10:55:00.000Z';
const ADDRESS = 'https://api.secret-host.example.com';
const BOUND = JSON.stringify({
  schema: 1,
  url: 'https://app.loadcraft.io',
  project: { id: SHOP_IDS.project, name: 'shop' },
});

type Probe = Record<string, unknown> | null;

const answered = (...statuses: readonly string[]): Probe => ({
  checked_at: PROBED_AT,
  protected: false,
  results: statuses.map((status, index) => ({
    kind: index === 0 ? 'base_url' : 'frontend_url',
    target: ADDRESS,
    status,
  })),
});

function world(fake: Fake): void {
  registerLookupRoutes(fake);
  registerFlowRoutes(fake);
  registerStatusRoutes(fake);
  seedShop(fake.store, { stage: 'flows' });
}

async function rig(
  probes: Partial<Record<'perf' | 'qa' | 'dev' | 'prod', Probe>>,
  names: Partial<Record<'perf' | 'qa' | 'dev' | 'prod', string>> = {},
): Promise<ToolRig> {
  const r = await toolRig({
    tools: [processGetStatus],
    world,
    clock: createTestClock(NOW),
    files: { 'loadcraft/project.json': BOUND },
  });
  const environments = r.fake.store.collection<{ id: string }>(SHOP_COLLECTIONS.environments);
  for (const key of ['perf', 'qa', 'dev', 'prod'] as const) {
    environments.update(SHOP_WORLD_IDS.environments[key], {
      last_probe: probes[key] ?? null,
      ...(names[key] === undefined ? {} : { name: names[key] }),
    });
  }
  return r;
}

interface Check {
  readonly state: string;
  readonly at?: string;
  readonly code?: string;
}
interface Warning {
  readonly code: string;
  readonly count: number;
  readonly item?: { readonly kind: string; readonly name: string };
}

async function read(r: ToolRig): Promise<{
  text: string;
  environments: { name: string; check?: Check; checked?: unknown }[];
  warnings: Warning[];
  raw: string;
}> {
  const result = await r.call('process_get_status', {});
  expect(result.isError, result.text).toBe(false);
  const data = (result.outcome as { data: Record<string, unknown> }).data;
  return {
    text: result.text,
    environments: data['environments'] as { name: string; check?: Check }[],
    warnings: data['warnings'] as Warning[],
    raw: JSON.stringify(data),
  };
}

const checkOf = (
  environments: readonly { name: string; check?: Check }[],
  name: string,
): Check | undefined => environments.find((item) => item.name === name)?.check;

describe('process_get_status environments[].check', () => {
  it('shows ok, failed with the probe code, and never, per environment', async () => {
    const r = await rig({
      perf: answered('ok', 'ok'),
      qa: answered('ok', 'blocked'),
      dev: null,
      prod: answered('unreachable'),
    });
    const { environments } = await read(r);
    expect(checkOf(environments, 'perf')).toEqual({ state: 'ok', at: PROBED_AT });
    expect(checkOf(environments, 'qa')).toEqual({
      state: 'failed',
      at: PROBED_AT,
      code: 'blocked',
    });
    expect(checkOf(environments, 'dev')).toEqual({ state: 'never' });
    expect(checkOf(environments, 'prod')).toEqual({
      state: 'failed',
      at: PROBED_AT,
      code: 'unreachable',
    });
  });

  it('never carries an address, a free text from the probe or a canary', async () => {
    const r = await rig({
      perf: answered('ok', 'ok'),
      qa: {
        checked_at: PROBED_AT,
        results: [
          {
            kind: 'base_url',
            target: ADDRESS,
            status: `blocked ${CANARY} at ${ADDRESS}`,
            detail: CANARY,
          },
        ],
      },
    });
    const { raw, text, environments } = await read(r);
    expect(raw).not.toContain('secret-host');
    expect(raw).not.toContain(CANARY);
    expect(text).not.toContain(CANARY);
    // a code that is not a short word of the probe's vocabulary is not passed on
    expect(checkOf(environments, 'qa')).toEqual({
      state: 'failed',
      at: PROBED_AT,
      code: 'unknown',
    });
  });

  it('reads the list the status already reads: no request more, no probe sent', async () => {
    const r = await rig({ perf: answered('ok') });
    const before = r.fake.calls.length;
    await read(r);
    const calls = r.fake.calls.slice(before);
    expect(calls.filter((call) => call.path.endsWith('/environments'))).toHaveLength(1);
    expect(calls.filter((call) => call.path.endsWith('/test-connection'))).toEqual([]);
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('keeps the deprecated checked field out of a failing environment', async () => {
    const r = await rig({ perf: answered('ok'), qa: answered('blocked') });
    const { environments } = await read(r);
    expect(environments.find((item) => item.name === 'qa')).not.toHaveProperty('checked');
  });

  it('leaves the text of the status as it was', async () => {
    const mixed = await read(await rig({ perf: answered('ok'), qa: answered('blocked') }));
    const none = await read(await rig({}));
    // the text lists the same environments whatever their probes say
    expect(mixed.text).toBe(none.text);
  });
});

describe('process_get_status environment warnings, per environment', () => {
  it('names the one environment that failed, masked, and counts those never checked', async () => {
    const r = await rig(
      { perf: answered('ok'), qa: answered('unreachable'), dev: null, prod: null },
      { qa: `qa ${CANARY}` },
    );
    const { warnings, raw } = await read(r);
    const failed = warnings.find((warning) => warning.code === 'env_failed');
    expect(failed).toMatchObject({ count: 1, item: { kind: 'environment' } });
    expect(failed?.item?.name).toContain('qa');
    expect(raw).not.toContain(CANARY);
    const unchecked = warnings.find((warning) => warning.code === 'env_unchecked');
    expect(unchecked).toMatchObject({ count: 2 });
    expect(unchecked).not.toHaveProperty('item');
  });

  it('names the one environment never checked', async () => {
    const r = await rig({
      perf: answered('ok'),
      qa: answered('ok'),
      dev: answered('ok'),
      prod: null,
    });
    const { warnings } = await read(r);
    expect(warnings.map((warning) => warning.code)).not.toContain('env_failed');
    const unchecked = warnings.find((warning) => warning.code === 'env_unchecked');
    expect(unchecked).toMatchObject({ count: 1, item: { kind: 'environment', name: 'prod' } });
  });

  it('is quiet when every environment answered', async () => {
    const r = await rig({
      perf: answered('ok', 'ok'),
      qa: answered('ok'),
      dev: answered('ok'),
      prod: answered('ok'),
    });
    const { warnings } = await read(r);
    const codes = warnings.map((warning) => warning.code);
    expect(codes).not.toContain('env_failed');
    expect(codes).not.toContain('env_unchecked');
  });
});
