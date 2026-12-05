// The transitional mode of a module tool that asks (src/tools/kit/transitionalConsent.ts): until the
// consent card is redesigned, a tool of the allow-list keeps its consent as it is today (its own
// `confirm_*` arguments, the server's elicitation, the mod's dialog) on the module structure. The
// mode must not weaken the fail-closed guard of `moduleTool`: a tool that is not on the list is
// refused when it is registered, and a tool that asks nothing never needs the mode.

import * as z from 'zod';
import { describe, expect, it } from 'vitest';

import { LEGACY_TOOLS } from '../../../src/tools/index.js';
import { MODULE_TOOLS } from '../../../src/tools/_generated/modules.js';
import {
  TRANSITIONAL_CONSENT,
  transitionalModuleTool,
} from '../../../src/tools/kit/transitionalConsent.js';
import { moduleTool, type ToolMeta } from '../../../src/tools/moduleTool.js';
import {
  SCENARIO_DELETE,
  SCENARIO_SUGGEST_SPLIT,
} from '../../../src/tools/scenario/meta.generated.js';
import { PROJECT_LIST_NOTES } from '../../../src/tools/project/meta.generated.js';
import { asksNothing, catalogEntry } from '../../helpers/moduleContract.js';

const spec = {
  title: 'A tool',
  description: 'A description of today.',
  input: z.strictObject({ name: z.string() }),
  annotations: { openWorldHint: true },
  run: () => Promise.resolve({ status: 'done' as const, data: { done: true } }),
  render: () => 'done',
};

describe('transitional consent: the allow-list', () => {
  it('only shrinks: 23 tools today, a later step may lower the number, never raise it', () => {
    // Every move off the list (a tool written on the consent card) lowers this number in the same
    // commit. A tool that is not here yet is not added: it is written on the card or it stays a scaffold.
    expect(Object.keys(TRANSITIONAL_CONSENT)).toHaveLength(23);
  });

  it('gives each tool a one-line reason', () => {
    for (const [name, reason] of Object.entries(TRANSITIONAL_CONSENT)) {
      expect(reason, name).toMatch(/^[^\n]+$/u);
      expect(reason.length, name).toBeGreaterThan(10);
    }
  });

  it('names only tools of the catalog that ask: level 2 or 3, a level by argument or an escalation', () => {
    for (const name of Object.keys(TRANSITIONAL_CONSENT)) {
      const found = catalogEntry(name);
      expect(found, `${name} is not in the catalog`).toBeDefined();
      if (found === undefined) continue;
      expect(asksNothing(found.entry), `${name} asks nothing: it takes plain moduleTool`).toBe(
        false,
      );
    }
  });

  it('names only tools that are still on today’s registry or already written in the mode', () => {
    const today = new Set(LEGACY_TOOLS.map((tool) => tool.name));
    const written = new Set(
      MODULE_TOOLS.filter((tool) => tool.transitional === true).map((tool) => tool.name),
    );
    for (const name of Object.keys(TRANSITIONAL_CONSENT)) {
      expect(today.has(name) !== written.has(name), `${name}: in exactly one of the two`).toBe(
        true,
      );
    }
    // and no tool is written in the mode that the list does not name
    for (const name of written) expect(TRANSITIONAL_CONSENT, name).toHaveProperty(name);
  });
});

describe('transitional consent: registration', () => {
  it('refuses a tool that is not on the list', () => {
    for (const meta of [SCENARIO_DELETE, PROJECT_LIST_NOTES]) {
      expect(() => transitionalModuleTool(meta, spec), meta.name).toThrow(/allow-list/u);
    }
  });

  it('refuses a tool that asks nothing, even when its name is on the list', () => {
    const quiet = {
      ...SCENARIO_SUGGEST_SPLIT,
      consent: {
        ...SCENARIO_SUGGEST_SPLIT.consent,
        level: 1,
        by_argument: null,
        escalate_to_3: [],
      },
    } as unknown as ToolMeta;
    expect(() => transitionalModuleTool(quiet, spec)).toThrow(/asks nothing/u);
  });

  it('keeps today’s title, description, annotations, strict input and marker; takes the name and module from the catalog', () => {
    const tool = transitionalModuleTool(SCENARIO_SUGGEST_SPLIT, {
      ...spec,
      meta: { 'anthropic/requiresUserInteraction': true },
    });
    expect(tool.name).toBe('scenario_suggest_split');
    expect(tool.module).toBe('scenario');
    expect(tool.catalog).toBe(SCENARIO_SUGGEST_SPLIT);
    expect(tool.title).toBe('A tool');
    expect(tool.description).toBe('A description of today.');
    expect(tool.annotations).toEqual({ openWorldHint: true });
    expect(tool.meta).toEqual({ 'anthropic/requiresUserInteraction': true });
    expect(tool.transitional).toBe(true);
    expect(tool.implemented).toBe(true);
    expect(tool.onCard).toBe(false);
    // no `format` is added: the surface of the tool is the one it had
    expect(Object.keys(z.toJSONSchema(tool.input, { io: 'input' }).properties ?? {})).toEqual([
      'name',
    ]);
  });

  it('does not open the guard of moduleTool: run without a card on a tool that asks stays a scaffold', () => {
    const withRun = { title: 'x', input: {}, run: spec.run, render: spec.render };
    // @ts-expect-error a tool of level 2 takes no run without a card (tools/kit/consent.ts)
    const typed = moduleTool(SCENARIO_SUGGEST_SPLIT, withRun);
    expect(typed.implemented).toBe(false);
    expect(typed.transitional).toBeUndefined();
  });
});
