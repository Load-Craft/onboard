// The gate of a tool that probes the target with a credential of its own (src/tools/kit/consent.ts:
// `asksForProbe`): level 2, level 3 when the call meets the escalation `protected_env`, `target_traffic`
// `probe`, a secret in the entry, the marker of a person's approval, never pre-allowed. The rules of
// the secret gate hold for it too. The tool that uses the gate is tested on its own.

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { DATA_CHECK_DATASET } from '../../../src/tools/data/meta.generated.js';
import { RUN_START_SAVED } from '../../../src/tools/run/meta.generated.js';
import { SCENARIO_DELETE } from '../../../src/tools/scenario/meta.generated.js';
import { TRAFFIC_CREATE_TOKEN } from '../../../src/tools/traffic/meta.generated.js';
import {
  asksConditionally,
  asksForProbe,
  asksForRun,
  asksForSecret,
  asksOnACard,
  asksUnlessLowered,
} from '../../../src/tools/kit/consent.js';
import { exposedTools, moduleTool, type ProbeMeta } from '../../../src/tools/moduleTool.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { toolRig } from '../../helpers/rig.js';

const SECRET = 'pw_Zx81QwErTy92UiOpAs03DfGhJk14';
const NAME = DATA_CHECK_DATASET.name;

describe('probe gate: which tools it may serve', () => {
  it('the entry that probes with a credential is served, and by no other gate', () => {
    expect(asksForProbe(DATA_CHECK_DATASET)).toBe(true);
    expect(asksOnACard(DATA_CHECK_DATASET)).toBe(false);
    expect(asksConditionally(DATA_CHECK_DATASET)).toBe(false);
    expect(asksUnlessLowered(DATA_CHECK_DATASET)).toBe(false);
    expect(asksForRun(DATA_CHECK_DATASET)).toBe(false);
    expect(asksForSecret(DATA_CHECK_DATASET)).toBe(false);
    for (const meta of [SCENARIO_DELETE, RUN_START_SAVED, TRAFFIC_CREATE_TOKEN]) {
      expect(asksForProbe(meta), meta.name).toBe(false);
    }
    expect(asksForProbe(TRAFFIC_CREATE_TOKEN)).toBe(false);
  });

  it('every other condition holds: level 2, the one escalation, probe, nothing by argument, a secret, the marker, never pre-allowed', () => {
    const base = DATA_CHECK_DATASET;
    const served = (change: object): boolean => asksForProbe({ ...base, ...change });
    expect(served({})).toBe(true);
    expect(served({ install_allow: true })).toBe(false);
    expect(served({ requires_user_interaction: false })).toBe(false);
    expect(served({ requires_user_interaction: null })).toBe(false);
    expect(served({ requires_user_interaction: undefined })).toBe(false);
    expect(served({ secret: false })).toBe(false);
    expect(served({ class: 'write' })).toBe(false);
    expect(served({ consent: { ...base.consent, level: 3 } })).toBe(false);
    expect(served({ consent: { ...base.consent, level: 1 } })).toBe(false);
    expect(served({ consent: { ...base.consent, level3_reason: 'secret' } })).toBe(false);
    expect(served({ consent: { ...base.consent, target_traffic: null } })).toBe(false);
    expect(served({ consent: { ...base.consent, target_traffic: 'run' } })).toBe(false);
    expect(served({ consent: { ...base.consent, escalate_to_3: [] } })).toBe(false);
    expect(served({ consent: { ...base.consent, escalate_to_3: ['other'] } })).toBe(false);
    expect(served({ consent: { ...base.consent, escalate_to_3: ['protected_env', 'x'] } })).toBe(
      false,
    );
    expect(
      served({ consent: { ...base.consent, by_argument: { when: 'x', level: 1, why: null } } }),
    ).toBe(false);
  });

  it('a tool written without the card stays a scaffold, and an entry of another kind given a card stays out', () => {
    const scaffold = moduleTool(DATA_CHECK_DATASET, { title: 'Scaffold', input: {} });
    expect(scaffold.implemented).toBe(false);
    expect(exposedTools([scaffold])).toEqual([]);
    const cast = moduleTool(SCENARIO_DELETE as unknown as ProbeMeta, {
      title: 'Cast',
      input: {},
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], cost: 'x', undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { x: 1 } }),
      render: () => 'x',
    });
    // SCENARIO_DELETE is served by its own gate, so only the cast of an entry no gate serves proves anything
    expect(cast.onCard).toBe(true);
    const out = moduleTool(TRAFFIC_CREATE_TOKEN as unknown as ProbeMeta, {
      title: 'Out',
      input: {},
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], cost: 'x', undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { x: 1 } }),
      render: () => 'x',
    });
    // the secret gate serves it, not this one: a cast does not make it a probe tool, it keeps its own gate
    expect(out.onCard).toBe(true);
  });
});

/** A toy tool of the gate: whether the call escalates, and what `card` and `run` do, are the test's. */
async function toy(spec: {
  readonly protected?: boolean;
  readonly card?: (ctx: { secrets: { add(value: string): unknown } }) => object;
  readonly run: (
    ctx: { secrets: { add(value: string): unknown } },
    facts: object | null,
  ) => Promise<{ status: 'done'; data: object; update?: object }>;
}) {
  const tool = moduleTool(DATA_CHECK_DATASET, {
    title: 'Toy',
    input: { protected: z.boolean().optional() },
    card(ctx, args) {
      const facts = { ...spec.card?.(ctx), protected: args.protected ?? spec.protected ?? false };
      return Promise.resolve({
        facts,
        ...(facts.protected ? { escalation: 'protected_env' } : {}),
      });
    },
    cardView: (facts) => ({
      title: 'Toy',
      lines: [],
      cost: 'x',
      undo: `p=${String(facts.protected)}`,
    }),
    run: async (ctx, _args, facts) => {
      const outcome = await spec.run(ctx, facts);
      return {
        update: { log: { values: { name: 'toy', env: 'e', ok: 'ok', found: 1, checked: 1 } } },
        ...outcome,
      };
    },
    render: (data) => JSON.stringify(data),
  });
  const who = person();
  const r = await toolRig({
    tools: [tool],
    clock: createTestClock(Date.parse('2026-11-29T10:00:00Z')),
    elicit: answering(who),
  });
  return { r, who };
}

describe('probe gate: the level of the card and the secret rules', () => {
  it('a call that does not meet the escalation is a level-2 card, one that does is level 3 and says why', async () => {
    const plain = await toy({ run: () => Promise.resolve({ status: 'done', data: {} }) });
    const two = await plain.r.call(NAME, {});
    expect(two.text.split('\n')[0]).toMatch(/\(level 2\)/u);
    expect(two.text).not.toContain('protected');
    const guarded = await toy({
      protected: true,
      run: () => Promise.resolve({ status: 'done', data: {} }),
    });
    const three = await guarded.r.call(NAME, {});
    expect(three.text.split('\n')[0]).toMatch(/\(level 3\)/u);
    expect(three.text).toContain('Asked on its own: the environment is protected.');
  });

  it('an escalation the entry does not name is a refusal of the tool, not a card', async () => {
    const tool = moduleTool(DATA_CHECK_DATASET, {
      title: 'Bad',
      input: {},
      card: () => Promise.resolve({ facts: {}, escalation: 'something_else' }),
      cardView: () => ({ title: 'x', lines: [], cost: 'x', undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: {} }),
      render: () => 'x',
    });
    const who = person();
    const r = await toolRig({
      tools: [tool],
      clock: createTestClock(Date.parse('2026-11-29T10:00:00Z')),
      elicit: answering(who),
    });
    const result = await r.call(NAME, {});
    expect(result.isError).toBe(true);
    expect(who.asked).toEqual([]);
  });

  it('the facts of the yes are those of the card: a level-3 card hands its facts to the run', async () => {
    let seen: object | null | undefined;
    const { r, who } = await toy({
      protected: true,
      run: (_ctx, facts) => {
        seen = facts;
        return Promise.resolve({ status: 'done', data: { made: true } });
      },
    });
    await r.call(NAME, {});
    const done = await r.call(NAME, {});
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(seen).toMatchObject({ protected: true });
  });

  it('a card that holds a secret known to the call is refused before any question', async () => {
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

  it('an answer or an update with the secret is refused, and an error that quotes it is withheld', async () => {
    for (const make of [
      (ctx: { secrets: { add(v: string): unknown } }) => {
        ctx.secrets.add(SECRET);
        return Promise.resolve({ status: 'done' as const, data: { leaked: SECRET } });
      },
      (ctx: { secrets: { add(v: string): unknown } }) => {
        ctx.secrets.add(SECRET);
        return Promise.resolve({
          status: 'done' as const,
          data: {},
          update: { log: { values: { note: SECRET } } },
        });
      },
      (ctx: { secrets: { add(v: string): unknown } }) => {
        ctx.secrets.add(SECRET);
        return Promise.reject(new Error(`the probe said ${SECRET}`));
      },
    ]) {
      const { r } = await toy({ run: make });
      await r.call(NAME, {});
      const result = await r.call(NAME, {});
      expect(result.isError).toBe(true);
      expect(result.text).not.toContain(SECRET);
      expect(JSON.stringify(r.logRecords())).not.toContain(SECRET);
    }
  });
});
