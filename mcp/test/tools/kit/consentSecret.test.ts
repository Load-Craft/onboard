// The gate of a tool that issues a secret (src/tools/kit/consent.ts: `asksForSecret`): level 3 for the
// reason `secret`, the marker of a person's approval, never pre-allowed. The card is its only door, and
// the kit itself keeps the secret out of the card, the state and the answer: a tool that lets one
// through is refused, not trusted. The tools that use the gate are tested on their own.

import { describe, expect, it } from 'vitest';

import { DATA_CREATE_ACCOUNTS } from '../../../src/tools/data/meta.generated.js';
import { SCENARIO_DELETE } from '../../../src/tools/scenario/meta.generated.js';
import { RUN_START_SAVED } from '../../../src/tools/run/meta.generated.js';
import { TRAFFIC_CREATE_TOKEN } from '../../../src/tools/traffic/meta.generated.js';
import {
  asksConditionally,
  asksForRun,
  asksForSecret,
  asksOnACard,
  asksUnlessLowered,
} from '../../../src/tools/kit/consent.js';
import { exposedTools, moduleTool, type SecretMeta } from '../../../src/tools/moduleTool.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { toolRig } from '../../helpers/rig.js';

const SECRET = 'lc_toy_Zx81QwErTy92UiOpAs03DfGhJk14';

describe('secret gate: which tools it may serve', () => {
  it('the entry that issues a secret is served, and by no other gate', () => {
    expect(asksForSecret(TRAFFIC_CREATE_TOKEN)).toBe(true);
    expect(asksOnACard(TRAFFIC_CREATE_TOKEN)).toBe(false);
    expect(asksConditionally(TRAFFIC_CREATE_TOKEN)).toBe(false);
    expect(asksUnlessLowered(TRAFFIC_CREATE_TOKEN)).toBe(false);
    expect(asksForRun(TRAFFIC_CREATE_TOKEN)).toBe(false);
    for (const meta of [SCENARIO_DELETE, RUN_START_SAVED]) {
      expect(asksForSecret(meta), meta.name).toBe(false);
    }
  });

  it('every other condition holds: level 3, reason secret, nothing by argument, no escalation, no traffic, the marker, never pre-allowed', () => {
    const base = TRAFFIC_CREATE_TOKEN;
    const served = (change: object): boolean => asksForSecret({ ...base, ...change });
    expect(served({})).toBe(true);
    expect(served({ install_allow: true })).toBe(false);
    expect(served({ requires_user_interaction: false })).toBe(false);
    expect(served({ requires_user_interaction: null })).toBe(false);
    expect(served({ requires_user_interaction: undefined })).toBe(false);
    expect(served({ secret: false })).toBe(false);
    expect(served({ class: 'write' })).toBe(false);
    expect(served({ consent: { ...base.consent, level: 2 } })).toBe(false);
    expect(served({ consent: { ...base.consent, level: 1 } })).toBe(false);
    expect(served({ consent: { ...base.consent, level3_reason: 'delete' } })).toBe(false);
    expect(served({ consent: { ...base.consent, level3_reason: null } })).toBe(false);
    expect(served({ consent: { ...base.consent, level3_reason: 'traffic' } })).toBe(false);
    expect(served({ consent: { ...base.consent, target_traffic: 'run' } })).toBe(false);
    expect(
      served({ consent: { ...base.consent, by_argument: { when: 'x', level: 1, why: null } } }),
    ).toBe(false);
    expect(
      served({ consent: { ...base.consent, by_argument: { when: 'x', level: 3, why: null } } }),
    ).toBe(false);
    expect(served({ consent: { ...base.consent, escalate_to_3: ['x'] } })).toBe(false);
  });

  it('a tool written without the card stays a scaffold, and an entry of another kind given a card stays out', () => {
    const scaffold = moduleTool(TRAFFIC_CREATE_TOKEN, { title: 'Scaffold', input: {} });
    expect(scaffold.implemented).toBe(false);
    expect(exposedTools([scaffold])).toEqual([]);
    const cast = moduleTool(DATA_CREATE_ACCOUNTS as unknown as SecretMeta, {
      title: 'Cast',
      input: {},
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { x: 1 } }),
      render: () => 'x',
    });
    expect(cast.implemented).toBe(false);
    expect(cast.onCard).toBe(false);
  });
});

/** A toy tool of the gate: what `card` and `run` do is the test's. */
async function toy(spec: {
  readonly card?: (ctx: { secrets: { add(value: string): unknown } }) => object;
  readonly run: (ctx: {
    secrets: { add(value: string): unknown };
  }) => Promise<{ status: 'done'; data: object; update?: object }>;
}) {
  const tool = moduleTool(TRAFFIC_CREATE_TOKEN, {
    title: 'Toy',
    input: {},
    card(ctx) {
      return Promise.resolve({ facts: spec.card?.(ctx) ?? {} });
    },
    cardView: () => ({ title: 'Toy', lines: [], undo: 'x' }),
    // the log entry of the catalog names {name} and {path}: the toy fills them unless the test did
    run: async (ctx) => {
      const outcome = await spec.run(ctx);
      return { update: { log: { values: { name: 'toy', path: 'x' } } }, ...outcome };
    },
    render: (data) => JSON.stringify(data),
  });
  const who = person();
  const r = await toolRig({
    tools: [tool],
    clock: createTestClock(Date.parse('2026-11-28T10:00:00Z')),
    elicit: answering(who),
  });
  return { r, who };
}

const NAME = TRAFFIC_CREATE_TOKEN.name;

describe('secret gate: the kit keeps the secret out', () => {
  it('a tool whose answer carries the secret it registered is refused, the secret goes nowhere', async () => {
    const { r } = await toy({
      run(ctx) {
        ctx.secrets.add(SECRET);
        return Promise.resolve({ status: 'done', data: { leaked: SECRET } });
      },
    });
    await r.call(NAME, {});
    const result = await r.call(NAME, {});
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(SECRET);
    expect(JSON.stringify(r.logRecords())).not.toContain(SECRET);
  });

  it('a tool whose state update carries the secret is refused', async () => {
    const { r } = await toy({
      run(ctx) {
        ctx.secrets.add(SECRET);
        return Promise.resolve({
          status: 'done',
          data: { ok: true },
          update: { log: { values: { note: SECRET } } },
        });
      },
    });
    await r.call(NAME, {});
    const result = await r.call(NAME, {});
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(SECRET);
  });

  it('a tool whose card holds a secret known to the call is refused before any question', async () => {
    const { r, who } = await toy({
      card(ctx) {
        ctx.secrets.add(SECRET);
        return { leaked: SECRET };
      },
      run: () => Promise.resolve({ status: 'done', data: {} }),
    });
    const result = await r.call(NAME, {});
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(SECRET);
    expect(who.asked).toEqual([]);
  });

  it('an error of the run that quotes the secret reaches the model without it', async () => {
    const { r } = await toy({
      run(ctx) {
        ctx.secrets.add(SECRET);
        return Promise.reject(new Error(`the file could not be written for ${SECRET}`));
      },
    });
    await r.call(NAME, {});
    const result = await r.call(NAME, {});
    expect(result.isError).toBe(true);
    expect(result.text).not.toContain(SECRET);
    expect(JSON.stringify(r.logRecords())).not.toContain(SECRET);
  });

  it('a clean tool goes through: the card first, then the yes, then its answer', async () => {
    const { r, who } = await toy({
      run: () => Promise.resolve({ status: 'done', data: { made: true } }),
    });
    const card = await r.call(NAME, {});
    expect(card.isError).toBe(false);
    expect(who.asked).toEqual([]);
    const done = await r.call(NAME, {});
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
  });
});
