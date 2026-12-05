// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// The rows the next panel lists (src/data/rows.ts, called by nothing yet): a key, a label and a few
// facts, without wording and without a list component.
import { describe, expect, it } from 'vitest';

import type { FlowFact, RunRow, StepFact } from '../../src/data/facts.js';
import { flowRows, runRows, stepRows, whenOf } from '../../src/data/rows.js';

const step = (fields: Partial<StepFact>): StepFact => ({
  num: '1',
  kind: 'request',
  name: 'Log in',
  uses: [],
  produces: [],
  feeder: [],
  statuses: [],
  validators: [],
  ...fields,
});

describe('the rows of the lists', () => {
  it('a step: the number, the request as the label and the name next to it; a pause and another step are marked', () => {
    const rows = stepRows([
      step({ method: 'POST', path: '/login' }),
      step({ num: '2', kind: 'pause', name: 'Think' }),
      step({ num: '3', kind: 'other', name: 'Group' }),
      step({ num: '4', method: 'GET', path: '/x', name: '' }),
    ]);
    expect(rows[0]).toEqual({ key: '1', label: '1 POST /login', detail: ['Log in'] });
    expect(rows[1]).toEqual({ key: '2', label: '2 Think', mark: 'pause' });
    expect(rows[2]).toEqual({ key: '3', label: '3 Group', mark: 'other' });
    expect(rows[3]).toEqual({ key: '4', label: '4 GET /x' });
  });

  it('a flow: its name is its key; one on older docs is marked', () => {
    const flows: FlowFact[] = [
      { name: 'Checkout', steps: 6, oldDocs: true },
      { name: 'Browse', steps: 3, oldDocs: false },
    ];
    expect(flowRows(flows)).toEqual([
      { key: 'Checkout', label: 'Checkout', detail: ['6'], mark: 'oldDocs' },
      { key: 'Browse', label: 'Browse', detail: ['3'] },
    ]);
  });

  it('a run: the target or the handle as the label, the time and the handle as facts, the verdict as the mark', () => {
    const runs: RunRow[] = [
      {
        handle: 'e-3f9a12c4',
        target: 'checkout',
        verdict: 'sla_failed',
        when: '2026-11-22T10:00:00Z',
      },
      { handle: 'e-11111111', target: '' },
    ];
    expect(runRows(runs)).toEqual([
      {
        key: 'e-3f9a12c4',
        label: 'checkout',
        detail: ['2026-11-22 10:00 UTC', 'e-3f9a12c4'],
        mark: 'sla_failed',
      },
      { key: 'e-11111111', label: 'e-11111111', detail: ['e-11111111'] },
    ]);
    expect(whenOf('2026-11-22T10:00:00+01:00')).toBe('2026-11-22 10:00');
  });
});
