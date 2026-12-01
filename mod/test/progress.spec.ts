// Vitest file (*.spec.ts: see series.spec.ts).
import { describe, expect, it } from 'vitest';

import { progressRow } from '../src/view/progress.js';
import { text, textOf } from '../src/view/tree.js';

describe('progressRow', () => {
  const tree = text('test 6:40 / 10:00 · 690 requests/s', { wrap: 'truncate-end' });

  it('keeps the hint of Claude Code beneath the line, dim', () => {
    const row = progressRow(tree, '(ctrl+b to run in background)');
    expect(textOf(row)).toBe(`${textOf(tree)}\n(ctrl+b to run in background)`);
    expect(row.type === 'Box' ? row.children[1] : undefined).toMatchObject({
      props: { dimColor: true },
    });
  });

  it('leaves the line alone without a hint, and cleans a hint of control characters', () => {
    expect(progressRow(tree, undefined)).toBe(tree);
    expect(progressRow(tree, '')).toBe(tree);
    expect(progressRow(tree, 42)).toBe(tree);
    expect(textOf(progressRow(tree, '(ctrl+b)\u001b[31m\nrun'))).toBe(
      `${textOf(tree)}\n(ctrl+b) run`,
    );
  });
});
