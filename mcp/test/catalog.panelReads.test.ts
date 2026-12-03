// The tools of the catalog that are for the mod (`audience: "mod"`): reads the LoadCraft mod makes and the model
// never calls. The catalog entry is the authority on what such a tool may be: a read of level 1 that the model does
// not load, that no install allow list names, and that refuses a call the mod did not make (`from_panel`).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ALWAYS_LOAD, CATALOG, DEFAULT_MODE, TOOL_NAMES } from '../src/catalog.generated.js';

const root = join(import.meta.dirname, '..');

interface RawCatalog {
  numbers: { tools_for_mod: number; tools_total: number };
  convention: { verbs: Record<string, string>; verb_class: Record<string, string[]> };
}

const raw = JSON.parse(readFileSync(join(root, 'catalog', 'katalog.json'), 'utf8')) as RawCatalog;
const forMod = TOOL_NAMES.filter((name) => CATALOG[name].audience === 'mod');

describe('catalog: tools for the mod', () => {
  it('process_watch is the only tool for the mod, and numbers.tools_for_mod counts it', () => {
    expect(forMod).toEqual(['process_watch']);
    expect(raw.numbers.tools_for_mod).toBe(forMod.length);
  });

  it.each(forMod)('%s is a read of level 1 that the model does not load', (name) => {
    const tool = CATALOG[name];
    expect(tool.class).toBe('read');
    expect(tool.consent.level).toBe(1);
    expect(tool.consent.by_argument).toBeNull();
    expect(tool.consent.card).toBeNull();
    expect(tool.always_load).toBe(false);
    expect(ALWAYS_LOAD).not.toContain(name);
    expect(tool.annotations?.readOnlyHint).toBe(true);
    expect(tool.requires_user_interaction).toBe(false);
    expect(tool.secret).toBe(false);
  });

  it.each(forMod)('%s is not on the install allow list and says it is for the mod', (name) => {
    const tool = CATALOG[name];
    expect(tool.install_allow).toBe(false);
    expect(tool.description).toMatch(/^For the LoadCraft mod/u);
    expect(tool.description).toMatch(/Models do not call it\.$/u);
  });

  it.each(forMod)(
    "%s declares from_panel as an optional boolean (the refusal is the tool's)",
    (name) => {
      const argument = CATALOG[name].arguments?.find((item) => item.name === 'from_panel');
      expect(argument).toMatchObject({ type: 'boolean', default: false });
      expect(argument?.['required']).not.toBe(true);
    },
  );

  it('process_watch takes the cursor, the wait (1-25 s, default 20) and the tracked operation', () => {
    const args = CATALOG.process_watch.arguments ?? [];
    expect(args.map((item) => item.name)).toEqual([
      'since',
      'timeout_s',
      'operation',
      'from_panel',
    ]);
    expect(args.find((item) => item.name === 'timeout_s')).toMatchObject({
      type: 'integer',
      min: 1,
      max: 25,
      default: 20,
    });
    expect(CATALOG.process_watch.module).toBe('process');
    expect(CATALOG.process_watch.tier).toBe('core');
  });

  it('the verb `watch` is a read of the naming convention', () => {
    expect(raw.convention.verbs['watch']).toBeDefined();
    expect(raw.convention.verb_class['read']).toContain('watch');
  });

  it('the default mode offers it (a tool of the mod is not an extended one)', () => {
    expect(DEFAULT_MODE).toContain('process_watch');
  });
});
