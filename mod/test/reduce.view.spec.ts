// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// What the state keeps of the status block by contract number: `v` absent is the old block (read as
// before, the new fields ignored), `v: 1` and later carry the phase, the revision, the warnings,
// the work summary and the attention list. A field the contract knows is read; one it does not is
// ignored; a value of an enum it does not know is absent, never guessed.
import { describe, expect, it } from 'vitest';

import { bandMode } from '../src/band/mode.js';
import { reduce } from '../src/state/reduce.js';
import { INITIAL_BARS, INITIAL_STATE, type ModState } from '../src/state/types.js';

const NOW = 1_700_000_000_000;

/** The block of the old contract: no `v`, no phase, no revision. */
function old(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    asOf: '2026-12-01T10:00:00.000Z',
    identity: { userId: 'u-1' },
    compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
    project: { id: 'p-1', name: 'demo-app' },
    setup: { complete: true, missing: [] },
    environments: [{ name: 'staging', isDefault: true, protected: false, active: true, caps: {} }],
    counts: { flows: 2, scenarios: 1, compositions: 0 },
    recentRuns: [],
    moreRuns: 0,
    operations: [],
    next: { step: 'run_start', hint: 'no_runs' },
    ...over,
  };
}

const WORK = {
  environments: { total: 2, failing: 1, unchecked: 0 },
  flows: { total: 2, stale: 0, incomplete: 1 },
  scenarios: { total: 3, ready: 1, unchecked: 1, stale: 0, incomplete: 0, failing: 1 },
  runsTotal: 4,
};

/** A block of contract `v` with every field of it. */
function block(v: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return old({
    v,
    revision: 7,
    phase: 'work',
    warnings: [
      {
        code: 'env_failed',
        count: 1,
        section: 'environments',
        severity: 'warning',
        item: { kind: 'environment', id: 'e-1', name: 'qa' },
      },
      { code: 'env_missing', count: 1, section: 'environments', severity: 'blocker' },
    ],
    operations: [
      {
        handle: 'scenario_generation:g1',
        kind: 'scenario_generation',
        status: 'waiting_user',
        label: 'Checkout',
        startedAt: '2026-12-01T09:00:00.000Z',
      },
    ],
    environments: [
      {
        name: 'staging',
        isDefault: true,
        protected: false,
        active: true,
        caps: {},
        check: { state: 'failed', at: '2026-12-01T08:00:00.000Z', code: 'blocked' },
      },
      {
        name: 'qa',
        isDefault: false,
        protected: true,
        active: false,
        caps: {},
        check: { state: 'never' },
      },
      {
        name: 'perf',
        isDefault: false,
        protected: false,
        active: false,
        caps: {},
        check: { state: 'ok' },
      },
    ],
    recentRuns: [],
    work: WORK,
    attention: [
      {
        kind: 'environment',
        id: 'e-1',
        name: 'staging',
        status: 'failing',
        reasons: ['probe_failed'],
      },
      {
        kind: 'scenario',
        id: 's-1',
        name: 'Checkout',
        status: 'incomplete',
        reasons: ['needs_input', 'slot_missing'],
      },
    ],
    ...over,
  });
}

const read = (data: unknown, from: ModState = INITIAL_STATE): ModState =>
  reduce(from, { kind: 'status', data }, NOW);

describe('a block of the old contract (no v)', () => {
  it('is read as before: the hint and the facts, none of the new fields', () => {
    const state = read(old());
    expect(state.hint).toBe('no_runs');
    expect(state.project).toEqual({ name: 'demo-app', id: 'p-1' });
    for (const key of ['phase', 'revision', 'warnings', 'work', 'attention'] as const) {
      expect(state[key], key).toBeUndefined();
    }
    expect(state.operation).toBeUndefined();
  });

  it('ignores new fields a block without v happens to carry', () => {
    const state = read(old({ phase: 'work', revision: 3, warnings: [], work: WORK }));
    expect(state.phase).toBeUndefined();
    expect(state.revision).toBeUndefined();
    expect(state.warnings).toBeUndefined();
    expect(state.work).toBeUndefined();
  });

  it('ignores a v that is not a whole number from 1 up', () => {
    for (const v of [0, -1, 1.5, '1', null, true]) {
      expect(read(old({ v, phase: 'work' })).phase, String(v)).toBeUndefined();
    }
  });
});

describe('a block of contract 1', () => {
  const state = read(block(1));

  it('keeps the phase and the revision', () => {
    expect(state.phase).toBe('work');
    expect(state.revision).toBe(7);
  });

  it('keeps the warnings with severity and item, in the order the server gave', () => {
    expect(state.warnings).toEqual([
      {
        code: 'env_failed',
        count: 1,
        section: 'environments',
        severity: 'warning',
        item: { kind: 'environment', id: 'e-1', name: 'qa' },
      },
      { code: 'env_missing', count: 1, section: 'environments', severity: 'blocker' },
    ]);
  });

  it('keeps the status and the label of the operation', () => {
    expect(state.operation).toMatchObject({
      handle: 'scenario_generation:g1',
      kind: 'scenario_generation',
      status: 'waiting_user',
      label: 'Checkout',
    });
  });

  it('keeps every operation that waits for the user, for the decision of the band', () => {
    const several = read(
      block(1, {
        operations: [
          {
            handle: 'scenario_generation:g1',
            kind: 'scenario_generation',
            status: 'waiting_user',
            label: 'Checkout',
          },
          { handle: 'test_run:e-1', kind: 'test_run', status: 'running' },
          {
            handle: 'flow_generation:f1',
            kind: 'flow_generation',
            status: 'waiting_user',
            label: `Or\nders password=hunter2secret`,
          },
        ],
      }),
    );
    expect(several.waiting?.map(({ handle }) => handle)).toEqual([
      'scenario_generation:g1',
      'flow_generation:f1',
    ]);
    expect(JSON.stringify(several.waiting)).not.toContain('hunter2secret');
    expect(JSON.stringify(several.waiting)).not.toContain('\\n');
    expect(bandMode({ state: several, bars: INITIAL_BARS }, NOW)).toMatchObject({
      kind: 'decision',
      more: 1,
    });
  });

  it('keeps no list for a block of the old contract, or when nothing waits', () => {
    expect(
      read(old({ operations: [{ handle: 'scenario_generation:g1', status: 'waiting_user' }] }))
        .waiting,
    ).toBeUndefined();
    expect(read(block(1, { revision: 9, operations: [] })).waiting).toBeUndefined();
  });

  it('follows the status of the operation it already follows', () => {
    const running = read(
      block(1, {
        revision: 8,
        operations: [
          {
            handle: 'scenario_generation:g1',
            kind: 'scenario_generation',
            status: 'running',
            startedAt: '2026-12-01T09:00:00.000Z',
          },
        ],
      }),
      state,
    );
    expect(running.operation?.status).toBe('running');
    expect(running.operation).not.toHaveProperty('label');
  });

  it('keeps the check of each environment, never an address', () => {
    expect(state.runs?.environments).toEqual([
      { name: 'staging', protected: false, check: { state: 'failed', code: 'blocked' } },
      { name: 'qa', protected: true, check: { state: 'never' } },
      { name: 'perf', protected: false, check: { state: 'ok' } },
    ]);
  });

  it('keeps the work summary and the attention list', () => {
    expect(state.work).toEqual(WORK);
    expect(state.attention).toEqual([
      {
        kind: 'environment',
        id: 'e-1',
        name: 'staging',
        status: 'failing',
        reasons: ['probe_failed'],
      },
      {
        kind: 'scenario',
        id: 's-1',
        name: 'Checkout',
        status: 'incomplete',
        reasons: ['needs_input', 'slot_missing'],
      },
    ]);
  });

  it('keeps no work and no attention when the block carries none', () => {
    const bare = read(block(1, { phase: 'setup', work: undefined, attention: undefined }));
    expect(bare.phase).toBe('setup');
    expect(bare.work).toBeUndefined();
    expect(bare.attention).toBeUndefined();
  });

  it('an empty list of warnings is a status that says there are none, not one that says nothing', () => {
    expect(read(block(1, { warnings: [] })).warnings).toEqual([]);
    expect(read(block(1, { warnings: undefined })).warnings).toBeUndefined();
    expect(read(block(1, { warnings: 'many' })).warnings).toBeUndefined();
  });
});

describe('a block of a later contract (2): what it knows is read, what it does not is ignored', () => {
  it('reads the known fields and does not keep the unknown ones anywhere', () => {
    const state = read(block(2, { future: { deep: ['x'] }, phase_detail: 'late' }));
    expect(state.phase).toBe('work');
    expect(state.revision).toBe(7);
    expect(JSON.stringify(state)).not.toContain('future');
    expect(JSON.stringify(state)).not.toContain('late');
  });

  it('ignores a field of a warning, an item, an environment check or an attention item it does not know', () => {
    const data = block(2, {
      warnings: [
        {
          code: 'env_failed',
          count: 1,
          section: 'environments',
          severity: 'warning',
          extra: 'x',
          item: { kind: 'environment', id: 'e-1', name: 'qa', extra: 'y' },
        },
      ],
      attention: [
        {
          kind: 'flow',
          id: 'f-1',
          name: 'Cart',
          status: 'stale',
          reasons: ['old_docs'],
          extra: 'z',
        },
      ],
    });
    expect(JSON.stringify(read(data))).not.toMatch(/"extra"/);
  });

  it('a phase it does not know is absent, and the hint decides as before', () => {
    const state = read(block(2, { phase: 'paused' }));
    expect(state.phase).toBeUndefined();
    expect(state.hint).toBe('no_runs');
  });

  it('a severity, a section or a kind of item it does not know is absent; the warning stays', () => {
    const state = read(
      block(2, {
        warnings: [
          {
            code: 'old_docs',
            count: 2,
            section: 'nowhere',
            severity: 'catastrophe',
            item: { kind: 'gizmo', id: 'g-1', name: 'x' },
          },
        ],
      }),
    );
    expect(state.warnings).toEqual([{ code: 'old_docs', count: 2 }]);
  });

  it('a warning with a code it does not know, or a count that is no number, is ignored', () => {
    const state = read(
      block(2, {
        warnings: [
          { code: 'solar_flare', count: 1, section: 'project', severity: 'warning' },
          { code: 'old_docs', count: 'many', section: 'flows', severity: 'warning' },
          { code: 'needs_input', count: 3, section: 'flows', severity: 'warning' },
        ],
      }),
    );
    expect(state.warnings).toEqual([
      { code: 'needs_input', count: 3, section: 'flows', severity: 'warning' },
    ]);
  });

  it('a status of an operation or a check it does not know is absent', () => {
    const state = read(
      block(2, {
        operations: [
          {
            handle: 'test_run:e-1',
            kind: 'test_run',
            status: 'sleeping',
            startedAt: '2026-12-01T09:00:00.000Z',
          },
        ],
        environments: [
          {
            name: 'staging',
            isDefault: true,
            protected: false,
            active: true,
            caps: {},
            check: { state: 'maybe', code: 'x' },
          },
        ],
      }),
    );
    expect(state.operation).toBeDefined();
    expect(state.operation).not.toHaveProperty('status');
    expect(state.runs?.environments).toEqual([{ name: 'staging', protected: false }]);
  });

  it('an attention item of a kind or a status it does not know is dropped; a reason it does not know is left out', () => {
    const state = read(
      block(2, {
        attention: [
          { kind: 'gizmo', id: 'g-1', name: 'x', status: 'failing', reasons: ['probe_failed'] },
          { kind: 'flow', id: 'f-1', name: 'Cart', status: 'melting', reasons: ['old_docs'] },
          {
            kind: 'flow',
            id: 'f-2',
            name: 'Pay',
            status: 'stale',
            reasons: ['old_docs', 'moon_phase'],
          },
        ],
      }),
    );
    expect(state.attention).toEqual([
      { kind: 'flow', id: 'f-2', name: 'Pay', status: 'stale', reasons: ['old_docs'] },
    ]);
  });

  it('a work summary with a number that is not one is absent as a whole', () => {
    const state = read(block(2, { work: { ...WORK, runsTotal: 'four' } }));
    expect(state.work).toBeUndefined();
  });

  it('keeps at most five attention items', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      kind: 'flow',
      id: `f-${String(index)}`,
      name: `Flow ${String(index)}`,
      status: 'stale',
      reasons: ['old_docs'],
    }));
    expect(read(block(2, { attention: many })).attention).toHaveLength(5);
  });
});

describe('the revision: an answer older than the one held is dropped', () => {
  const held = read(block(1, { revision: 10 }));

  it('drops an older answer, whatever else it says', () => {
    const next = read(
      block(1, { revision: 9, phase: 'setup', next: { step: 'x', hint: 'no_flows' } }),
      held,
    );
    expect(next).toBe(held);
  });

  it('takes the same revision and a newer one', () => {
    const same = read(
      block(1, { revision: 10, counts: { flows: 5, scenarios: 1, compositions: 0 } }),
      held,
    );
    expect(same.setup?.flows).toBe(5);
    const newer = read(block(1, { revision: 11 }), held);
    expect(newer.revision).toBe(11);
  });

  it('takes an answer with no revision (an old server)', () => {
    const next = read(old({ counts: { flows: 4, scenarios: 1, compositions: 0 } }), held);
    expect(next.setup?.flows).toBe(4);
    expect(next.revision).toBeUndefined();
  });

  it('does not compare the revisions of two projects', () => {
    const other = read(block(1, { revision: 1, project: { id: 'p-2', name: 'other' } }), held);
    expect(other.project?.id).toBe('p-2');
    expect(other.revision).toBe(1);
  });

  it('ignores a revision that is not a whole number from 0 up', () => {
    for (const revision of [-1, 1.5, '3', null, Number.NaN]) {
      const next = read(block(1, { revision }), held);
      expect(next.revision, String(revision)).toBeUndefined();
    }
  });
});

describe('the phase of the server is the band: setup only in the phase setup, work never back', () => {
  const input = (state: ModState): Parameters<typeof bandMode>[0] => ({
    state,
    bars: INITIAL_BARS,
  });
  const kind = (state: ModState): string => bandMode(input(state), NOW).kind;

  it('setup and unbound draw mode 1 even when the hint says the project is ready', () => {
    expect(kind(read(block(1, { operations: [], phase: 'setup' })))).toBe('setup');
    expect(kind(read(block(1, { operations: [], phase: 'unbound' })))).toBe('setup');
  });

  it('work draws mode 3 even when the hint says the project is still being set up', () => {
    const state = read(
      block(1, { operations: [], phase: 'work', next: { step: 'x', hint: 'no_flows' } }),
    );
    expect(kind(state)).toBe('idle');
  });

  it('with no phase the hint decides, as before', () => {
    expect(kind(read(old({ next: { step: 'x', hint: 'no_flows' } })))).toBe('setup');
    expect(kind(read(old()))).toBe('idle');
  });

  it('a project that reached work does not go back to setup in the same project', () => {
    const work = read(block(1, { operations: [], revision: 1, phase: 'work' }));
    const back = read(
      block(1, {
        operations: [],
        revision: 2,
        phase: 'setup',
        next: { step: 'x', hint: 'no_flows' },
      }),
      work,
    );
    expect(back.phase).toBe('work');
    expect(kind(back)).toBe('idle');
  });

  it('another project starts from the phase the server says', () => {
    const work = read(block(1, { operations: [], phase: 'work' }));
    const other = read(
      block(1, {
        operations: [],
        revision: 1,
        phase: 'setup',
        project: { id: 'p-2', name: 'other' },
      }),
      work,
    );
    expect(other.phase).toBe('setup');
  });
});

describe('the epoch: a different state file is not an older one', () => {
  const held = read(block(1, { revision: 10, epoch: 'aaaa1111bbbb2222' }));

  it('takes a lower revision from a different epoch and replaces what it holds', () => {
    const next = read(
      block(1, {
        revision: 0,
        epoch: 'cccc3333dddd4444',
        counts: { flows: 9, scenarios: 1, compositions: 0 },
      }),
      held,
    );
    expect(next).not.toBe(held);
    expect(next.setup?.flows).toBe(9);
    expect(next.revision).toBe(0);
    expect(next.epoch).toBe('cccc3333dddd4444');
  });

  it('drops a lower revision of the same epoch', () => {
    const next = read(block(1, { revision: 9, epoch: 'aaaa1111bbbb2222' }), held);
    expect(next).toBe(held);
  });

  it('takes the same epoch with the same or a newer revision', () => {
    expect(read(block(1, { revision: 11, epoch: 'aaaa1111bbbb2222' }), held).revision).toBe(11);
    expect(read(block(1, { revision: 10, epoch: 'aaaa1111bbbb2222' }), held)).not.toBe(held);
  });

  it('takes a lower revision of a block that names no epoch when the held one has an epoch', () => {
    const next = read(block(1, { revision: 1 }), held);
    expect(next).not.toBe(held);
    expect(next.epoch).toBeUndefined();
  });

  it('compares revisions as before when neither side has an epoch', () => {
    const noEpoch = read(block(1, { revision: 10 }));
    expect(read(block(1, { revision: 9 }), noEpoch)).toBe(noEpoch);
  });

  it('ignores an epoch that is not a short hex id, and an epoch in an old block', () => {
    expect(read(block(1, { epoch: 'x'.repeat(200) })).epoch).toBeUndefined();
    expect(read(block(1, { epoch: 7 })).epoch).toBeUndefined();
    expect(read(old({ epoch: 'aaaa1111bbbb2222' })).epoch).toBeUndefined();
  });
});
