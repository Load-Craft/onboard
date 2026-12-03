// Vitest file (*.spec.ts: see series.spec.ts).
//
// Where the focus ring lands when it enters a section: on that section's current item.
import { describe, expect, it } from 'vitest';

import { landingOf } from '../../src/panel/ring.js';
import { rowKey } from '../../src/panel/shell.js';

const currents = { docs: rowKey('docs', 'v3'), envs: rowKey('envs', 'staging') } as const;

describe('landingOf', () => {
  it('sends the ring entering a section from another one to the current item of that section', () => {
    expect(landingOf(rowKey('docs', 'v3'), rowKey('envs', 'local'), currents)).toBe(
      rowKey('envs', 'staging'),
    );
    expect(landingOf(rowKey('envs', 'local'), rowKey('docs', 'v1'), currents)).toBe(
      rowKey('docs', 'v3'),
    );
  });

  it('sends the ring coming from a tab or from nowhere the same way', () => {
    expect(landingOf('group:p', rowKey('docs', 'v1'), currents)).toBe(rowKey('docs', 'v3'));
    expect(landingOf(undefined, rowKey('envs', 'local'), currents)).toBe(rowKey('envs', 'staging'));
  });

  it('leaves the ring alone inside a section: arrows move over its rows', () => {
    expect(landingOf(rowKey('docs', 'v3'), rowKey('docs', 'v1'), currents)).toBeUndefined();
  });

  it('leaves it alone when it already lands on the current item, or on something that is not a row', () => {
    expect(landingOf('group:p', rowKey('docs', 'v3'), currents)).toBeUndefined();
    expect(landingOf(rowKey('docs', 'v3'), 'act:refresh', currents)).toBeUndefined();
    expect(landingOf(rowKey('docs', 'v3'), undefined, currents)).toBeUndefined();
  });

  it('leaves it alone for a section that draws no current item', () => {
    expect(landingOf('group:p', rowKey('flows', 'x'), currents)).toBeUndefined();
  });
});
