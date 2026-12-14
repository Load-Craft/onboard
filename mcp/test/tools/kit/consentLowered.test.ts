// The consent card of a level-2 tool whose entry lowers it to level 1 for some calls
// (`consent.by_argument.level === 1`; src/tools/kit/consent.ts: `asksUnlessLowered`, `lowered`),
// through the whole server: a toy on the entry of `data_regenerate_column`. The call the tool's pure
// predicate over the validated arguments calls lowered runs at once like a level-1 tool; every other
// call asks on a card. The predicate sees the arguments only: `card` is not even called for a lowered
// call, so nothing the backend answers can lower a call, and nothing the model sends but the
// arguments themselves.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import {
  DATA_REGENERATE_COLUMN,
  DATA_REGENERATE_DATASET,
} from '../../../src/tools/data/meta.generated.js';
import { GITHUB_PUSH } from '../../../src/tools/github/meta.generated.js';
import {
  asksConditionally,
  asksOnACard,
  asksUnlessLowered,
} from '../../../src/tools/kit/consent.js';
import { LIMITS, projectIdOf, thirdParty } from '../../../src/tools/kit/transitional.js';
import {
  exposedTools,
  moduleTool,
  type LoweredMeta,
  type LoweredToolSpec,
} from '../../../src/tools/moduleTool.js';
import { getProject, updateProject } from '../../../src/tools/project/update.js';
import { RUN_SAVE } from '../../../src/tools/run/meta.generated.js';
import { DATA_CREATE_ACCOUNTS } from '../../../src/tools/data/meta.generated.js';
import { SCENARIO_DELETE } from '../../../src/tools/scenario/meta.generated.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import { SHOP_COLLECTIONS, seedShop } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, writesOf, type Person } from '../../helpers/consentPerson.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const PROJECT = SHOP_IDS.project;
const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: PROJECT, name: 'shop' },
  }),
};

interface Facts {
  readonly name: string;
  readonly to: string;
}

/** What the toy saw: how often `card` ran, and the facts `run` was given. */
const seen = { cards: 0, facts: [] as (Facts | null)[] };

const input = { to: z.string().min(1).max(40), quiet: z.boolean().default(false) };

/** A level-2 write that renames the project; with `quiet` it only looks (nothing is sent). */
const renameSpec: LoweredToolSpec<
  typeof input,
  Facts,
  { wrote: boolean; column: string; rows: number }
> = {
  title: 'Rename (a toy on a lowered card)',
  input,
  lowered: (args) => args.quiet,
  async card(ctx, args) {
    seen.cards += 1;
    const project = await getProject(ctx, { project_id: projectIdOf(ctx, undefined) });
    const facts: Facts = {
      name: thirdParty(ctx, project.name, LIMITS.name),
      to: thirdParty(ctx, args.to, LIMITS.name),
    };
    return { facts };
  },
  cardView: (facts) => ({
    title: `Rename ${facts.name} to ${facts.to}`,
    lines: [],
    cost: 'a generator is free',
    undo: 'rename it back',
  }),
  async run(ctx, args, facts) {
    seen.facts.push(facts);
    if (facts === null)
      return { status: 'done', data: { wrote: false, column: 'c', rows: 1 }, inert: true };
    await updateProject(ctx, { project_id: projectIdOf(ctx, undefined) }, { name: args.to });
    return {
      status: 'done',
      data: { wrote: true, column: 'c', rows: 1 },
      update: { log: { values: { name: facts.name } } },
    };
  },
  render: (data) => (data.wrote ? 'renamed' : 'looked'),
};
const rename = moduleTool(DATA_REGENERATE_COLUMN, renameSpec);

interface Options {
  readonly who?: Person | null;
  readonly tool?: ReturnType<typeof moduleTool>;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  seen.cards = 0;
  seen.facts = [];
  return toolRig({
    tools: [options.tool ?? rename],
    world: (fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: 'executed' });
    },
    clock: createTestClock(Date.parse('2026-11-27T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: BOUND,
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const writes = (r: ToolRig) => writesOf(r, PROJECT);
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const projectName = (r: ToolRig): string | undefined =>
  r.fake.store.collection<{ id: string; name: string }>(SHOP_COLLECTIONS.projects).get(PROJECT)
    ?.name;

function drafts(r: ToolRig): string[] {
  const file = join(r.workspace, 'loadcraft', '.cache', 'state.json');
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  return Object.keys(
    (JSON.parse(text) as { drafts?: Record<string, unknown> }).drafts ?? {},
  ).filter((key) => key.startsWith('card:data_regenerate_column:'));
}

describe('lowered card: which tools it may serve', () => {
  it('a level-2 entry that a level 1 lowers by argument is served, and no other entry is', () => {
    expect(asksUnlessLowered(DATA_REGENERATE_COLUMN)).toBe(true);
    expect(asksOnACard(DATA_REGENERATE_COLUMN)).toBe(false);
    expect(asksConditionally(DATA_REGENERATE_COLUMN)).toBe(false);
    expect(asksUnlessLowered(DATA_REGENERATE_DATASET)).toBe(false);
    expect(asksUnlessLowered(RUN_SAVE)).toBe(false);
    expect(asksUnlessLowered(SCENARIO_DELETE)).toBe(false);
    expect(asksUnlessLowered(GITHUB_PUSH)).toBe(false);
  });

  it('the other conditions of a card hold: no secret, no traffic to the target, never pre-allowed', () => {
    const base = DATA_REGENERATE_COLUMN;
    const lowered = (change: object): boolean => asksUnlessLowered({ ...base, ...change });
    expect(lowered({ install_allow: true })).toBe(false);
    expect(lowered({ secret: true })).toBe(false);
    expect(lowered({ class: 'secret+costly' })).toBe(false);
    expect(lowered({ consent: { ...base.consent, target_traffic: 'load' } })).toBe(false);
    expect(lowered({ consent: { ...base.consent, level3_reason: 'delete' } })).toBe(false);
    expect(lowered({ consent: { ...base.consent, by_argument: null } })).toBe(false);
    expect(
      lowered({
        consent: { ...base.consent, by_argument: { ...base.consent.by_argument, level: 3 } },
      }),
    ).toBe(false);
    expect(lowered({ consent: { ...base.consent, level: 1 } })).toBe(false);
    expect(lowered({ consent: { ...base.consent, level: 3 } })).toBe(false);
  });

  it('an entry built without `lowered` stays a scaffold, and so does one given it by a cast', () => {
    const scaffold = moduleTool(DATA_REGENERATE_COLUMN, { title: 'Scaffold', input: {} });
    expect(scaffold.implemented).toBe(false);
    expect(exposedTools([scaffold])).toEqual([]);
    const cast = moduleTool(DATA_CREATE_ACCOUNTS as unknown as LoweredMeta, {
      title: 'Cast',
      input: {},
      lowered: () => true,
      card: () => Promise.resolve({ facts: {} }),
      cardView: () => ({ title: 'x', lines: [], undo: 'x' }),
      run: () => Promise.resolve({ status: 'done' as const, data: { written: true } }),
      render: () => 'written',
    });
    expect(cast.implemented).toBe(false);
    expect(cast.onCard).toBe(false);
    expect(rename.implemented).toBe(true);
    expect(rename.onCard).toBe(true);
  });
});

describe('lowered card: the lowered call', () => {
  it('runs at once: nobody is asked, `card` is not called, `run` gets no facts, nothing is written, no consent is logged', async () => {
    const who = person();
    const r = await rig({ who });
    const done = await r.call('data_regenerate_column', { to: 'x', quiet: true });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toBe('looked');
    expect(who.asked).toEqual([]);
    expect(seen.cards).toBe(0);
    expect(seen.facts).toEqual([null]);
    expect(writes(r)).toEqual([]);
    expect(drafts(r)).toEqual([]);
    const entry = loggedCalls(r).at(-1) as ReturnType<typeof loggedCalls>[number] & {
      consent?: unknown;
    };
    expect(entry).toMatchObject({ tool: 'data_regenerate_column', status: 'ok' });
    expect(entry.consent).toBeUndefined();
  });

  it('without an answer of the user nothing is written: the card or the question, never a write', async () => {
    const r = await rig({ who: null });
    const done = await r.call('data_regenerate_column', { to: 'x', quiet: true });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).toBe('looked');
  });

  it('is decided by the arguments alone: the same arguments are lowered whatever the backend holds', async () => {
    const r = await rig();
    r.fake.store
      .collection<{ id: string; name: string }>(SHOP_COLLECTIONS.projects)
      .update(PROJECT, { name: 'something else' });
    await r.call('data_regenerate_column', { to: 'x', quiet: true });
    expect(seen.cards).toBe(0);
    expect(seen.facts).toEqual([null]);
  });
});

describe('lowered card: every other call asks', () => {
  it('the first call makes the card and sends nothing; the yes of the person runs it once with the facts', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { to: 'renamed', quiet: false };
    const card = await r.call('data_regenerate_column', args);
    expect(card.isError, card.text).toBe(false);
    expect(card.text).toContain('Consent needed (level 2) · Rename shop to renamed');
    expect(writes(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(drafts(r)).toHaveLength(1);
    const done = await r.call('data_regenerate_column', args);
    expect(done.text).toBe('renamed');
    expect(who.asked).toHaveLength(1);
    expect(seen.facts).toEqual([{ name: 'shop', to: 'renamed' }]);
    expect(projectName(r)).toBe('renamed');
    expect(writes(r)).toHaveLength(1);
    expect(drafts(r)).toEqual([]);
  });

  it('a no, or no answer at all, writes nothing', async () => {
    const declined = await rig({ who: person('declined') });
    const args = { to: 'renamed' };
    await declined.call('data_regenerate_column', args);
    expect(code(await declined.call('data_regenerate_column', args))).toBe('consent_missing');
    expect(writes(declined)).toEqual([]);
    const mute = await rig({ who: null });
    await mute.call('data_regenerate_column', args);
    const asked = await mute.call('data_regenerate_column', args);
    expect(asked.isError, asked.text).toBe(false);
    expect(asked.text).toContain("Nothing was done yet: this needs the user's yes.");
    expect(writes(mute)).toEqual([]);
  });

  it('the model has no argument that lowers a call: a non-token confirm, consent and level are refused', async () => {
    const r = await rig();
    for (const extra of [{ confirm: true }, { consent: 'given' }, { level: 1 }]) {
      const result = await r.call('data_regenerate_column', { to: 'x', ...extra });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
    }
    expect(seen.facts).toEqual([]);
    expect(writes(r)).toEqual([]);
  });
});

describe('lowered card: fail closed', () => {
  it('a predicate given to a tool whose entry is not lowered by argument never runs', async () => {
    const wrong = moduleTool(DATA_REGENERATE_DATASET as unknown as LoweredMeta, renameSpec);
    const r = await rig({ tool: wrong });
    const result = await r.call('data_regenerate_dataset', { to: 'x', quiet: true });
    expect(result.isError).toBe(true);
    expect(seen.facts).toEqual([]);
    expect(writes(r)).toEqual([]);
  });

  it('a card that answers `proceed` for a tool of this kind is a mistake of the tool, and nothing runs', async () => {
    // a type error for a tool written on this kind of entry; the cast is how a wrong tool would get there
    const proceeds = (() =>
      Promise.resolve({ proceed: true })) as unknown as typeof renameSpec.card;
    const proceeding = moduleTool(DATA_REGENERATE_COLUMN, {
      ...renameSpec,
      lowered: () => false,
      card: proceeds,
    });
    const r = await rig({ tool: proceeding });
    const result = await r.call('data_regenerate_column', { to: 'x' });
    expect(result.isError).toBe(true);
    expect(result.text).not.toBe('ran');
    expect(seen.facts).toEqual([]);
  });

  it('a spec given no `lowered` by a cast never runs without a card', async () => {
    const withoutPredicate = { ...renameSpec, lowered: undefined } as unknown as typeof renameSpec;
    const tool = moduleTool(DATA_REGENERATE_COLUMN, withoutPredicate);
    expect(tool.implemented).toBe(false);
    const r = await rig({ tool });
    const result = await r.call('data_regenerate_column', { to: 'x', quiet: true });
    expect(result.isError).toBe(true);
    expect(seen.facts).toEqual([]);
    expect(writes(r)).toEqual([]);
  });
});
