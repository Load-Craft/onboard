// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The operation kinds a handle can name are the server's own list, not a copy kept in the mod.
import { describe, expect, it } from 'vitest';

import { OPERATION_KINDS } from '../../mcp/src/ops/operation.js';
import { isHandle, toolSignal } from '../src/state/signal.js';

const TOOL = 'mcp__plugin_loadcraft_lc__process_wait';

describe('operation kinds in a handle', () => {
  it('knows all 17 kinds of the server', () => {
    expect(OPERATION_KINDS).toHaveLength(17);
  });

  it.each([...OPERATION_KINDS])('recognises a %s handle', (kind) => {
    const handle = `${kind}:0b5c77aa-1`;
    expect(isHandle(handle)).toBe(true);
    expect(toolSignal(TOOL, { text: `Waiting for ${handle}.` })).toMatchObject({
      handle,
    });
  });

  it('does not take an unknown kind or a bare id for a handle', () => {
    expect(isHandle('unknown_kind:0b5c77aa')).toBe(false);
    expect(isHandle('0b5c77aa')).toBe(false);
    expect(toolSignal(TOOL, { text: 'unknown_kind:0b5c77aa' })).not.toHaveProperty('handle');
  });
});
