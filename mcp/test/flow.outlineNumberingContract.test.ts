// One step numbering on every surface: the plugin numbers a flow's steps as the LoadCraft Flow
// Outline screen does, so "step 7" means the same block in the plugin, on the screen and to the
// flow copilot. The cases in `fixtures/outline-numbering/cases.json` are copied unchanged from the
// numbering contract LoadCraft keeps, which the screen and the backend's outline both read. When
// the contract changes there, copy its cases here again.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { outlineBlocks, type OutlineSource } from '../src/flow/outline.js';

interface ContractCase {
  readonly name: string;
  readonly about: string;
  readonly flow: {
    readonly name: string;
    readonly blocks: Record<string, unknown>[];
    readonly edges: Record<string, unknown>[];
    readonly entry_block_id: string | null;
  };
  readonly steps: { readonly id: string; readonly num: string }[];
}

const CASES = (
  JSON.parse(
    readFileSync(new URL('./fixtures/outline-numbering/cases.json', import.meta.url), 'utf8'),
  ) as { cases: ContractCase[] }
).cases;

describe('outline numbering contract', () => {
  it('has cases', () => {
    expect(CASES.length).toBeGreaterThan(0);
  });

  it.each(CASES.map((one) => [one.name, one] as const))('%s', (_name, contractCase) => {
    const source: OutlineSource = {
      id: contractCase.name,
      name: contractCase.flow.name,
      current_version: 1,
      blocks: contractCase.flow.blocks,
      edges: contractCase.flow.edges,
      entry_block_id: contractCase.flow.entry_block_id,
    };
    const numbered = [...outlineBlocks(source)].map(([num, block]) => ({ id: block.id, num }));
    expect(numbered).toEqual(contractCase.steps);
  });
});
