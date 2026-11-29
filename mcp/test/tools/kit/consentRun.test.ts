// The gate of a tool that sends the load of a run to the target (src/tools/kit/consent.ts:
// `asksForRun`): level 3 for the reason `traffic`, the marker of a person's approval, never
// pre-allowed. The card is its only door; the tools that use it are tested on their own.

import { describe, expect, it } from 'vitest';
import type * as z from 'zod';

import {
  RUN_SET_SCHEDULE,
  RUN_START,
  RUN_START_SAVED,
} from '../../../src/tools/run/meta.generated.js';
import { SCENARIO_DELETE } from '../../../src/tools/scenario/meta.generated.js';
import { DATA_CREATE_ACCOUNTS } from '../../../src/tools/data/meta.generated.js';
import { TRAFFIC_CREATE_TOKEN } from '../../../src/tools/traffic/meta.generated.js';
import {
  asksConditionally,
  asksForRun,
  asksOnACard,
  asksUnlessLowered,
  lowersByArgument,
} from '../../../src/tools/kit/consent.js';
import { exposedTools, moduleTool, type RunMeta } from '../../../src/tools/moduleTool.js';

describe('run gate: which tools it may serve', () => {
  it('the entries that send the load of a run are served, and by no other gate', () => {
    for (const meta of [RUN_START_SAVED, RUN_START]) {
      expect(asksForRun(meta), meta.name).toBe(true);
      expect(asksOnACard(meta), meta.name).toBe(false);
      expect(asksConditionally(meta), meta.name).toBe(false);
      expect(asksUnlessLowered(meta), meta.name).toBe(false);
    }
    expect(asksForRun(SCENARIO_DELETE)).toBe(false);
    expect(asksForRun(TRAFFIC_CREATE_TOKEN)).toBe(false);
  });

  it('the other conditions hold: no secret, never pre-allowed, the marker set, nothing by argument, the reason traffic', () => {
    const base = RUN_START_SAVED;
    const served = (change: object): boolean => asksForRun({ ...base, ...change });
    expect(served({})).toBe(true);
    expect(served({ install_allow: true })).toBe(false);
    expect(served({ secret: true })).toBe(false);
    expect(served({ class: 'secret+costly' })).toBe(false);
    expect(served({ requires_user_interaction: false })).toBe(false);
    expect(served({ requires_user_interaction: null })).toBe(false);
    expect(served({ consent: { ...base.consent, target_traffic: null } })).toBe(false);
    expect(served({ consent: { ...base.consent, level3_reason: 'delete' } })).toBe(false);
    expect(served({ consent: { ...base.consent, level: 2 } })).toBe(false);
    // a level 1 by argument is the lowering of a run entry (a clear or a pause of a schedule): served
    expect(
      served({ consent: { ...base.consent, by_argument: { when: 'x', level: 1, why: null } } }),
    ).toBe(true);
    expect(
      served({ consent: { ...base.consent, by_argument: { when: 'x', level: 3, why: null } } }),
    ).toBe(false);
    expect(served({ consent: { ...base.consent, escalate_to_3: ['x'] } })).toBe(false);
  });

  it('an entry that lowers by argument is served by the same gate, and only a tool with `lowered` is written', () => {
    expect(asksForRun(RUN_SET_SCHEDULE)).toBe(true);
    expect(lowersByArgument(RUN_SET_SCHEDULE)).toBe(true);
    expect(lowersByArgument(RUN_START_SAVED)).toBe(false);
    expect(asksOnACard(RUN_SET_SCHEDULE)).toBe(false);
    expect(asksUnlessLowered(RUN_SET_SCHEDULE)).toBe(false);
    const common = {
      title: 'Toy',
      input: {},
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], cost: 'x', undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { x: 1 } }),
      render: () => 'x',
    };
    const lowered = moduleTool(RUN_SET_SCHEDULE, { ...common, lowered: () => false });
    expect(lowered.implemented).toBe(true);
    expect(lowered.onCard).toBe(true);
    // the predicate missing (a cast): the tool stays a scaffold, never offered
    const withoutPredicate = moduleTool(
      RUN_SET_SCHEDULE,
      common as unknown as Parameters<
        typeof moduleTool<z.ZodRawShape, object, { x: number }>
      >[1] & {
        lowered: () => boolean;
      },
    );
    expect(withoutPredicate.implemented).toBe(false);
    expect(exposedTools([withoutPredicate])).toEqual([]);
  });

  it('an entry built without the overload stays a scaffold, and one of another kind given a card stays out', () => {
    const scaffold = moduleTool(RUN_START_SAVED, { title: 'Scaffold', input: {} });
    expect(scaffold.implemented).toBe(false);
    expect(exposedTools([scaffold])).toEqual([]);
    const cast = moduleTool(DATA_CREATE_ACCOUNTS as unknown as RunMeta, {
      title: 'Cast',
      input: {},
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], cost: 'x', undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { written: true } }),
      render: () => 'written',
    });
    expect(cast.implemented).toBe(false);
    expect(cast.onCard).toBe(false);
  });
});
