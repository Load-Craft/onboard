// The protection and the limits an environment's runs are held to come from one reader
// (`inheritedOf`): an answer without them is `backend_too_old`, never "not protected" or "no limits",
// and no file of the plugin reads the two fields past it.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { inheritedOf } from '../src/contract/environmentInheritance.js';
import { ToolError } from '../src/errors.js';

const SRC = join(import.meta.dirname, '..', 'src');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : sources(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('inheritedOf', () => {
  it('reads the protection and the limits the server sends', () => {
    expect(
      inheritedOf({ effective_protected: true, effective_workload_caps: { max_vu: 100 } }),
    ).toEqual({ effective_protected: true, effective_workload_caps: { max_vu: 100 } });
    expect(inheritedOf({ effective_protected: false, effective_workload_caps: null })).toEqual({
      effective_protected: false,
      effective_workload_caps: null,
    });
  });

  it.each([
    [{ protected: true, workload_caps: null }, 'effective_protected'],
    [{ effective_protected: true }, 'effective_workload_caps'],
    [{ effective_protected: 'yes', effective_workload_caps: null }, 'effective_protected'],
  ])('an answer without them is backend_too_old naming the field (%j)', (item, field) => {
    let thrown: unknown;
    try {
      inheritedOf(item);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ToolError);
    expect((thrown as ToolError).code).toBe('backend_too_old');
    expect((thrown as ToolError).params).toMatchObject({ capability: field });
  });

  it('every file that reads the two fields takes them from inheritedOf', () => {
    const readers = sources(SRC).filter((path) =>
      /\.effective_(?:protected|workload_caps)\b|effective_protected:/u.test(
        readFileSync(path, 'utf8'),
      ),
    );
    expect(readers.length).toBeGreaterThan(0);
    for (const path of readers) {
      const text = readFileSync(path, 'utf8');
      if (path.endsWith(join('contract', 'environmentInheritance.ts'))) continue;
      expect(text, relative(SRC, path)).toMatch(/\binheritedOf\(/u);
    }
  });
});
