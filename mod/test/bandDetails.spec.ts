// Vitest file (*.spec.ts: see series.spec.ts).
//
// The second row of the band, the one the toggle `▾`/`▴` opens: what it says in each mode, that it
// is one line the Text cuts and never wraps, that it falls away with nothing to say, that it
// collapses when the mode changes, and that nothing a server wrote reaches it unmasked.
import { describe, expect, it } from 'vitest';

import {
  canExpand,
  detailsTree,
  INITIAL_DETAILS,
  isExpanded,
  modeKey,
  toggleDetails,
  toggleLabel,
  type DetailsInput,
} from '../src/band/details.js';
import { bandMode, type Mode, type ModeInput } from '../src/band/mode.js';
import {
  INITIAL_BARS,
  INITIAL_PROGRESS,
  INITIAL_STATE,
  type BarRow,
  type ModProgress,
  type ModState,
  type RecentEnd,
} from '../src/state/types.js';
import type { Tree } from '../src/view/band.js';
import { barLabel } from '../src/view/bars.js';
import type { OperationSnapshot } from '../src/view/status.js';

const NOW = 10_000_000;
const HANDLE = 'test_run:3f9a12c4-6b7d-4e21-a8f3-0c5d9e7b1a42';

const state = (over: Partial<ModState> = {}): ModState => ({
  ...INITIAL_STATE,
  project: { name: 'demo-app', id: 'p1' },
  environment: { name: 'staging', protected: false },
  step: 6,
  isStale: false,
  hint: 'all_done',
  ...over,
});

const row = (over: Partial<BarRow> = {}): BarRow => ({
  call: 'c1',
  handle: 'scenario_generation:s1',
  kind: 'scenario_generation',
  tool: 'scenario_generate',
  stage: 'scenario 2/3 · generating steps',
  n: 2,
  m: 3,
  startedAt: NOW - 100_000,
  updatedAt: NOW - 1_000,
  open: true,
  ...over,
});

const snapshot = (over: Partial<OperationSnapshot> = {}): OperationSnapshot => ({
  operation: HANDLE,
  kind: 'test_run',
  phase: 'running',
  elapsed_s: 135,
  load_elapsed_s: 130,
  planned_s: 300,
  live: { rps: 186, p95_ms: 412, error_pct: 0.3, users: 120 },
  run: 'e-7c41a2d9',
  target: { kind: 'scenario', name: 'checkout-mix' },
  ...over,
});

const progress = (over: Partial<ModProgress> = {}): ModProgress => ({
  ...INITIAL_PROGRESS,
  ...over,
});

function textOf(node: unknown): string {
  if (typeof node === 'string') return node;
  if (typeof node !== 'object' || node === null) return '';
  return ((node as Tree).children ?? []).map(textOf).join('');
}

/** True when the text holds a control character: the sieve leaves none in a line of the band. */
function hasControl(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  });
}

function wrapOf(node: unknown): unknown {
  if (typeof node !== 'object' || node === null) return undefined;
  const tree = node as Tree;
  if (tree.props?.['wrap'] !== undefined) return tree.props['wrap'];
  for (const child of tree.children ?? []) {
    const found = wrapOf(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

interface Given {
  readonly mode: Mode;
  readonly state?: ModState;
  readonly bars?: ModeInput['bars'];
  readonly snapshot?: OperationSnapshot;
  readonly progress?: ModProgress;
  readonly askOpen?: boolean;
  readonly locale?: 'en' | 'pl';
  readonly since?: number;
}

function input(given: Given): DetailsInput {
  const modeInput: ModeInput = {
    state: given.state ?? state(),
    bars: given.bars ?? INITIAL_BARS,
    ...(given.snapshot === undefined ? {} : { snapshot: given.snapshot }),
    ...(given.askOpen === undefined ? {} : { askOpen: given.askOpen }),
  };
  return {
    mode: given.mode,
    input: modeInput,
    progress: given.progress ?? INITIAL_PROGRESS,
    locale: given.locale ?? 'en',
    now: NOW,
  };
}

const draw = (given: Given): string | undefined => {
  const tree = detailsTree(input(given));
  return tree === undefined ? undefined : textOf(tree);
};

const alert = (code: string | undefined, extra: Partial<Extract<Mode, { kind: 'alert' }>> = {}) =>
  ({
    kind: 'alert',
    band: 'common',
    more: 0,
    failures: 0,
    ...(code === undefined ? {} : { code }),
    ...extra,
  }) satisfies Mode;

const test = (more = 0): Mode => ({ kind: 'test', band: 'active', more });
const operation = (more = 0): Mode => ({ kind: 'operation', band: 'active', more });
const decision = (more = 0): Mode => ({ kind: 'decision', band: 'active', more });
const setup: Mode = { kind: 'setup', band: 'setup', more: 0 };
const idle: Mode = { kind: 'idle', band: 'idle', more: 0 };
const flash = (recent: Partial<RecentEnd> = {}): Mode => {
  const full: RecentEnd = { at: NOW - 1_000, test: true, end: 'done', ...recent };
  return {
    kind: 'flash',
    band: 'active',
    more: 0,
    test: full.test,
    at: full.at,
    recent: full,
    ...(full.end === undefined ? {} : { end: full.end }),
  };
};

describe('the toggle: when the row can open, and what the press does', () => {
  it('needs two rows to draw in', () => {
    expect(canExpand(1)).toBe(false);
    expect(canExpand(0)).toBe(false);
    expect(canExpand(undefined)).toBe(false);
    expect(canExpand(2)).toBe(true);
    expect(canExpand(10)).toBe(true);
  });

  it('shows ▾ closed and ▴ open', () => {
    expect(toggleLabel(false)).toBe('▾');
    expect(toggleLabel(true)).toBe('▴');
  });

  it('opens on the press and closes on the next', () => {
    const opened = toggleDetails(false, 'idle');
    expect(opened).toEqual({ open: true, key: 'idle' });
    expect(isExpanded(opened, 'idle')).toBe(true);
    expect(toggleDetails(isExpanded(opened, 'idle'), 'idle')).toEqual({ open: false, key: 'idle' });
  });

  it('is closed by default and in another mode than the one it was opened in', () => {
    expect(isExpanded(INITIAL_DETAILS, 'idle')).toBe(false);
    const opened = toggleDetails(false, 'test');
    expect(isExpanded(opened, 'test')).toBe(true);
    expect(isExpanded(opened, 'flash')).toBe(false);
    expect(isExpanded(opened, 'idle')).toBe(false);
  });

  it('names the mode by its kind', () => {
    const kinds: Mode[] = [
      alert('timeout'),
      decision(),
      test(),
      operation(),
      flash(),
      setup,
      idle,
      { kind: 'hidden', band: 'common', more: 0 },
    ];
    expect(kinds.map(modeKey)).toEqual([
      'alert',
      'decision',
      'test',
      'operation',
      'flash',
      'setup',
      'idle',
      'hidden',
    ]);
  });
});

describe('the mode carries since when the alarm has gone on', () => {
  it('from the connection facts', () => {
    const mode = bandMode(
      {
        state: state(),
        bars: INITIAL_BARS,
        connection: { code: 'timeout', failures: 2, since: NOW - 180_000 },
      },
      NOW,
    );
    expect(mode).toMatchObject({ kind: 'alert', since: NOW - 180_000 });
  });

  it('and nothing when the connection facts do not say', () => {
    const mode = bandMode(
      { state: state(), bars: INITIAL_BARS, connection: { code: 'timeout', failures: 2 } },
      NOW,
    );
    expect(mode.kind).toBe('alert');
    expect('since' in mode).toBe(false);
  });
});

describe('setup: the steps in full and the warnings in words', () => {
  const setting = state({
    hint: 'setup_incomplete',
    phase: 'setup',
    setup: {
      missing: ['profile'],
      flows: 0,
      scenarios: 0,
      recording: false,
      uncertain: 2,
      oldDocs: 3,
      needsInput: 0,
      envChecked: false,
    },
  });

  it('lists every step with its mark', () => {
    expect(draw({ mode: setup, state: setting })).toContain(
      '✓ API source  ✓ Environment  ● Profile  ○ Flows  ○ Scenario  ○ Data',
    );
  });

  it('says each warning in words, counted', () => {
    const text = draw({ mode: setup, state: setting });
    expect(text).toContain('3 flows on older documentation');
    expect(text).toContain('2 profile fields to confirm');
    expect(text).toContain('environment not checked');
  });

  it('takes the warnings of a status of contract 1 as the server listed them', () => {
    const listed = state({
      ...setting,
      warnings: [
        { code: 'env_missing', count: 1, section: 'environments', severity: 'blocker' },
        { code: 'needs_data', count: 2 },
      ],
    });
    const text = draw({ mode: setup, state: listed });
    expect(text).toContain('no environment');
    expect(text).toContain('test data missing');
    expect(text).not.toContain('older documentation');
  });

  it('in Polish', () => {
    const text = draw({ mode: setup, state: setting, locale: 'pl' });
    expect(text).toContain('✓ Źródło API  ✓ Środowisko  ● Profil  ○ Flowy  ○ Scenariusz  ○ Dane');
    expect(text).toContain('3 flowy na starszej dokumentacji');
  });

  it('says only the steps when nothing warns', () => {
    const calm = state({
      ...setting,
      setup: { ...(setting.setup ?? { missing: [] }), uncertain: 0, oldDocs: 0, envChecked: true },
    } as Partial<ModState>);
    const text = draw({ mode: setup, state: calm }) ?? '';
    expect(text).toContain('● Profile');
    expect(text).not.toContain('⚠');
  });

  it('has nothing to say before a status told the steps', () => {
    expect(draw({ mode: setup, state: INITIAL_STATE })).toBeUndefined();
  });
});

describe('a test: the run, the target, the phase and what goes on behind', () => {
  it('names the run, the target and what the load does', () => {
    const text = draw({ mode: test(), snapshot: snapshot(), progress: progress() });
    expect(text).toContain('e-7c41a2d9');
    expect(text).toContain('checkout-mix');
    expect(text).toContain('applying load');
  });

  it('says a test that is built is being built', () => {
    expect(draw({ mode: test(), snapshot: snapshot({ phase: 'building' }) })).toContain(
      'building the simulation',
    );
  });

  it('lists the operations behind it with the +n of the mode', () => {
    const other = row();
    const text = draw({
      mode: test(3),
      snapshot: snapshot(),
      bars: { rows: [other], finished: [] },
    });
    expect(text).toContain(`also: ${barLabel(other, 'en')} 2/3`);
    // the mode counted three behind the test, the list names one of them: the rest is a number
    expect(text).toContain('+2');
  });

  it('lists nothing behind a test that has nothing behind it', () => {
    expect(draw({ mode: test(0), snapshot: snapshot() })).not.toContain('also');
  });

  it('has nothing to say with neither a snapshot nor a bar', () => {
    expect(draw({ mode: test() })).toBeUndefined();
  });

  it('never draws a name the sieve would cut: control characters and escapes are gone', () => {
    const hostile = snapshot({ target: { kind: 'scenario', name: 'a\u001b[31mred\u0007\nnext' } });
    const text = draw({ mode: test(), snapshot: hostile }) ?? '';
    expect(hasControl(text)).toBe(false);
    expect(text).toContain('a');
  });
});

describe('another operation: the stage in full and the list behind', () => {
  it('says the whole stage', () => {
    const text = draw({ mode: operation(), bars: { rows: [row()], finished: [] } });
    expect(text).toContain('scenario 2/3 · generating steps');
  });

  it('lists the operations behind the shown one', () => {
    const newest = row({ handle: 'scenario_generation:s2', startedAt: NOW - 10_000 });
    const older = row({
      handle: 'flows_generation:f1',
      kind: 'flows_generation',
      tool: 'flows_generate_from_suggestions',
      stage: 'flows 3/8 · building',
      n: 3,
      m: 8,
      startedAt: NOW - 90_000,
    });
    const text = draw({
      mode: operation(1),
      bars: { rows: [older, newest], finished: [] },
    });
    expect(text).toContain(`also: ${barLabel(older, 'en')} 3/8`);
  });

  it('says a stage that came from a server on one clean line', () => {
    const hostile = row({ stage: 'step 1\u001b[2J\nstep 2' });
    const text = draw({ mode: operation(), bars: { rows: [hostile], finished: [] } }) ?? '';
    expect(hasControl(text)).toBe(false);
  });
});

describe('a result that stays for a moment', () => {
  it('of a test: the run, the time, the figures and the environment', () => {
    const text = draw({
      mode: flash({
        run: 'e-7c41a2d9',
        verdict: 'sla_passed',
        p95Ms: 412,
        errorPct: 0.3,
        durationS: 300,
        environment: { name: 'staging', protected: false },
      }),
    });
    expect(text).toContain('e-7c41a2d9');
    expect(text).toContain('5:00');
    expect(text).toContain('p95 412 ms');
    expect(text).toContain('errors 0.3%');
    expect(text).toContain('staging');
  });

  it('has nothing to say of an operation that is not a test', () => {
    expect(draw({ mode: flash({ test: false, kind: 'scenario_generation' }) })).toBeUndefined();
  });

  it('has nothing to say when the end carries no facts', () => {
    expect(draw({ mode: flash({}) })).toBeUndefined();
  });
});

describe('a decision: what waits for the user', () => {
  const waiting = state({
    waiting: [
      { handle: 'scenario_generation:s1', kind: 'scenario_generation', label: 'checkout-mix' },
      { handle: 'flows_generation:f1', kind: 'flows_generation', label: 'Cart flows' },
    ],
  });

  it('names each operation that waits', () => {
    expect(draw({ mode: decision(1), state: waiting })).toContain(
      'Waiting on you: checkout-mix · Cart flows',
    );
  });

  it('keeps to five and counts the rest', () => {
    const many = state({
      waiting: Array.from({ length: 5 }, (_, index) => ({
        handle: `flows_generation:f${String(index)}`,
        kind: 'flows_generation',
        label: `flow-set-${String(index)}`,
      })),
    });
    const text = draw({ mode: decision(7), state: many }) ?? '';
    expect(text).toContain('flow-set-4');
    expect(text).toContain('+3');
  });

  it('says a question of the plugin itself waits when no operation does', () => {
    expect(draw({ mode: decision(), state: state(), askOpen: true })).toContain(
      'question of the plugin',
    );
  });

  it('in Polish', () => {
    expect(draw({ mode: decision(1), state: waiting, locale: 'pl' })).toContain(
      'Czeka na Ciebie: checkout-mix · Cart flows',
    );
  });
});

describe('spare time: what needs a look, else where the runs stand', () => {
  const attention = state({
    phase: 'work',
    attention: [
      {
        kind: 'scenario',
        id: 's1',
        name: 'Login',
        status: 'failing',
        reasons: ['self_check_failed'],
      },
      {
        kind: 'flow',
        id: 'f1',
        name: 'Cart',
        status: 'stale',
        reasons: ['old_docs', 'flow_stale', 'drifted'],
      },
    ],
  });

  it('lists what needs a look with the reasons in words, two at most for each', () => {
    const text = draw({ mode: idle, state: attention }) ?? '';
    expect(text).toContain(
      'Needs a look: Login (self-check failed) · Cart (older documentation, flow outdated)',
    );
    expect(text).not.toContain('drifted');
  });

  it('keeps to five items', () => {
    const many = state({
      phase: 'work',
      attention: Array.from({ length: 5 }, (_, index) => ({
        kind: 'flow' as const,
        id: `f${String(index)}`,
        name: `Flow ${String(index)}`,
        status: 'unchecked' as const,
        reasons: ['never_probed' as const],
      })),
    });
    const text = draw({ mode: idle, state: many }) ?? '';
    expect(text).toContain('Flow 4');
  });

  it('in Polish', () => {
    expect(draw({ mode: idle, state: attention, locale: 'pl' })).toContain(
      'Wymaga uwagi: Login (self-check nie przeszedł)',
    );
  });

  it('with nothing to look at says the runs and where they were tested', () => {
    const calm = state({
      phase: 'work',
      work: {
        environments: { total: 2, failing: 0, unchecked: 0 },
        flows: { total: 3, stale: 0, incomplete: 0 },
        scenarios: { total: 2, ready: 2, unchecked: 0, stale: 0, incomplete: 0, failing: 0 },
        runsTotal: 12,
      },
      runs: {
        testedOn: 'staging',
        environments: [
          { name: 'staging', protected: false, check: { state: 'ok' } },
          { name: 'qa', protected: true, check: { state: 'failed' } },
        ],
      },
    });
    const text = draw({ mode: idle, state: calm }) ?? '';
    expect(text).toContain('12 runs');
    expect(text).toContain('tested on staging');
    expect(text).toContain('staging ✓');
    expect(text).toContain('qa ✗');
  });

  it('has nothing to say when the status told neither', () => {
    expect(draw({ mode: idle, state: state() })).toBeUndefined();
  });

  it('draws a name from the server on one line, with no control character', () => {
    const hostile = state({
      phase: 'work',
      attention: [
        {
          kind: 'flow',
          id: 'f1',
          name: 'Cart\u001b[2J\u0007\nflow',
          status: 'stale',
          reasons: ['old_docs'],
        },
      ],
    });
    expect(hasControl(draw({ mode: idle, state: hostile }) ?? '')).toBe(false);
  });
});

describe('the alarm: since when, and what to do', () => {
  it('says how long it has gone on, how many reads failed and the advice', () => {
    const text = draw({
      mode: alert('timeout', { failures: 2, since: NOW - 180_000 }),
    });
    expect(text).toContain('failing for 3 min');
    expect(text).toContain('2 failed reads');
    expect(text).toContain('/loadcraft:doctor');
  });

  it('says just started under a minute', () => {
    expect(draw({ mode: alert('timeout', { since: NOW - 20_000 }) })).toContain('just started');
  });

  it('says the advice of a rejected token', () => {
    expect(draw({ mode: alert('unauthorized', { since: NOW - 60_000 }) })).toContain(
      'fix the token in the plugin settings',
    );
  });

  it('says what it knows when the time is not known', () => {
    const text = draw({ mode: alert('network_error', { failures: 3 }) }) ?? '';
    expect(text).toContain('3 failed reads');
    expect(text).not.toContain('failing for');
  });

  it('in Polish', () => {
    expect(
      draw({ mode: alert('timeout', { failures: 2, since: NOW - 180_000 }), locale: 'pl' }),
    ).toContain('od 3 min');
  });

  it('has nothing to say with neither the time nor a failure nor an advice', () => {
    expect(draw({ mode: alert('forbidden') })).toBeUndefined();
  });
});

describe('the row itself', () => {
  it('is one Text that the width cuts and never wraps', () => {
    const tree = detailsTree(input({ mode: test(), snapshot: snapshot(), progress: progress() }));
    expect(wrapOf(tree)).toBe('truncate-end');
  });

  it('is indented under the first row', () => {
    expect(draw({ mode: test(), snapshot: snapshot() })?.startsWith('  ')).toBe(true);
  });

  it('is nothing for a hidden band', () => {
    expect(draw({ mode: { kind: 'hidden', band: 'common', more: 0 } })).toBeUndefined();
  });
});
