// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// Mode 1 of the band, the one for setting a project up: the named steps with the missing one marked,
// the phrase the user can say, the warnings, and what gives way when the width runs out.
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  setupPhrase,
  setupSteps,
  setupTree,
  setupWarnings,
  type SetupStepId,
} from '../src/band/setup.js';
import { reduce } from '../src/state/reduce.js';
import { INITIAL_STATE, type ModState } from '../src/state/types.js';
import { ACCENT, type Tree } from '../src/view/band.js';

const NOW = 1_700_000_000_000;

type Hint =
  'unbound' | 'setup_incomplete' | 'no_flows' | 'no_compositions' | 'needs_data' | 'no_runs';

interface Options {
  readonly hint: Hint;
  readonly missing?: readonly string[];
  readonly flows?: number;
  readonly scenarios?: number;
  readonly compositions?: number;
  readonly project?: string;
  readonly env?: string;
  readonly protectedEnv?: boolean;
  readonly noEnvironment?: boolean;
  readonly recording?: boolean;
  readonly uncertain?: readonly string[];
  readonly oldDocs?: {
    readonly flows: readonly string[];
    readonly more: number;
  };
  readonly needsInput?: {
    readonly flows: readonly string[];
    readonly more: number;
  };
  /** `checks.envChecked.ok`: true, false, null; `'none'`: a bound project with no check run; absent: no `checks`. */
  readonly checked?: boolean | null | 'none';
}

/** The data block of `process_get_status` (`format: "data"`) as the server writes it. */
function status(options: Options): unknown {
  const bound = options.hint !== 'unbound';
  return {
    asOf: '2026-11-22T11:00:00.000Z',
    identity: { userId: 'u-1' },
    compat: { backendVersion: '2.4.0', apiRevision: 7, plugin: '1.0.0' },
    ...(bound ? { project: { id: 'p-1', name: options.project ?? 'demo-app' } } : {}),
    ...(bound
      ? {
          setup: {
            complete: (options.missing ?? []).length === 0,
            missing: options.missing ?? [],
          },
        }
      : {}),
    environments:
      !bound || options.noEnvironment === true
        ? []
        : [
            {
              name: options.env ?? 'staging',
              isDefault: true,
              protected: options.protectedEnv ?? false,
              active: true,
              caps: {},
            },
          ],
    path: {
      docs: false,
      recording: options.recording ?? false,
      frontend: false,
      journeys: [],
    },
    counts: {
      flows: options.flows ?? 0,
      scenarios: options.scenarios ?? 0,
      compositions: options.compositions ?? 0,
    },
    recentRuns: [],
    moreRuns: 0,
    operations: [],
    ...(options.oldDocs === undefined ? {} : { oldDocs: options.oldDocs }),
    ...(options.needsInput === undefined
      ? {}
      : { needsInput: { ...options.needsInput, definite: 1 } }),
    ...(options.uncertain === undefined ? {} : { uncertainFields: options.uncertain }),
    ...(options.checked === undefined
      ? {}
      : {
          checks:
            options.checked === 'none'
              ? {}
              : {
                  envChecked: {
                    ok: options.checked,
                    at: '2026-11-22T10:00:00.000Z',
                  },
                },
        }),
    next: { step: 'x', hint: options.hint },
  };
}

const stateOf = (options: Options): ModState =>
  reduce(INITIAL_STATE, { kind: 'status', data: status(options) }, NOW);

/** Setup finished, flows built: the Scenario step is the one ahead (the case of the mockups). */
const AT_FLOWS: Options = { hint: 'no_flows', missing: [] };
const AT_FLOWS_WARNED: Options = {
  ...AT_FLOWS,
  checked: false,
  uncertain: ['a', 'b'],
};

type Run = { text: string; props: Record<string, string | number | boolean> };

function runs(node: unknown): Run[] {
  if (typeof node !== 'object' || node === null) return [];
  const tree = node as Tree;
  const found: Run[] = [];
  const own = (tree.children ?? []).filter((child): child is string => typeof child === 'string');
  if (tree.type === 'Text' && own.length > 0) {
    found.push({ text: own.join(''), props: tree.props ?? {} });
  }
  for (const child of tree.children ?? []) found.push(...runs(child));
  return found;
}

function line(tree: Tree | undefined): string {
  if (tree === undefined) throw new Error('no tree');
  const text = (node: unknown): string => {
    if (typeof node === 'string') return node;
    if (typeof node !== 'object' || node === null) return '';
    return ((node as Tree).children ?? []).map(text).join('');
  };
  return text(tree);
}

const draw = (state: ModState, width: number, locale: 'en' | 'pl' = 'pl'): string =>
  line(setupTree(state, locale, width));
const size = (text: string): number => [...text].length;

describe('what the state keeps of a status', () => {
  it('keeps the facts of the setup beside the hint', () => {
    const state = stateOf({
      ...AT_FLOWS_WARNED,
      missing: ['profile'],
      recording: true,
    });
    expect(state.setup).toEqual({
      missing: ['profile'],
      flows: 0,
      scenarios: 0,
      recording: true,
      uncertain: 2,
      oldDocs: 0,
      needsInput: 0,
      envChecked: false,
    });
  });

  it('counts the scenarios and the compositions together, and the names the status lists with those it cuts', () => {
    const state = stateOf({
      hint: 'needs_data',
      flows: 2,
      scenarios: 1,
      compositions: 2,
      oldDocs: { flows: ['a', 'b'], more: 3 },
      needsInput: { flows: ['c'], more: 0 },
    });
    expect(state.setup).toMatchObject({
      scenarios: 3,
      oldDocs: 5,
      needsInput: 1,
    });
  });

  it('knows nothing of a check the server did not report, and a check that settled nothing is not a yes', () => {
    expect(stateOf({ hint: 'no_flows' }).setup?.envChecked).toBeUndefined();
    expect(stateOf({ hint: 'no_flows', checked: 'none' }).setup?.envChecked).toBe(false);
    expect(stateOf({ hint: 'no_flows', checked: null }).setup?.envChecked).toBe(false);
    expect(stateOf({ hint: 'no_flows', checked: true }).setup?.envChecked).toBe(true);
  });

  it('drops a setup step it does not know and keeps the others', () => {
    const state = stateOf({
      hint: 'setup_incomplete',
      missing: ['environments', 'surprise'],
    });
    expect(state.setup?.missing).toEqual(['environments']);
  });

  it('keeps no facts when the status has no counts (nothing is guessed)', () => {
    const data = status({ hint: 'no_flows' }) as Record<string, unknown>;
    const { counts: _counts, ...without } = data;
    expect(reduce(INITIAL_STATE, { kind: 'status', data: without }, NOW).setup).toBeUndefined();
  });

  it('takes the new facts of every status and leaves the state as it was when nothing changed', () => {
    const first = stateOf({ hint: 'no_flows', missing: [] });
    const again = reduce(first, { kind: 'status', data: status({ hint: 'no_flows' }) }, NOW + 5);
    expect(again).toBe(first);
    const later = reduce(
      first,
      { kind: 'status', data: status({ hint: 'no_compositions', flows: 2 }) },
      NOW + 5,
    );
    expect(later.setup?.flows).toBe(2);
  });
});

describe('the steps, one current', () => {
  const ids = (state: ModState): string[] =>
    (setupSteps(state) ?? []).map((step) => `${step.state}:${step.id}`);

  const CASES: readonly [string, Options, SetupStepId][] = [
    ['no project', { hint: 'unbound' }, 'project'],
    ['no API source', { hint: 'setup_incomplete', missing: ['evidence'] }, 'source'],
    [
      'no environment',
      {
        hint: 'setup_incomplete',
        missing: ['environments'],
        noEnvironment: true,
      },
      'environment',
    ],
    ['no analysis', { hint: 'setup_incomplete', missing: ['analysis', 'profile'] }, 'profile'],
    ['a profile not applied', { hint: 'setup_incomplete', missing: ['profile'] }, 'profile'],
    ['no validators', { hint: 'setup_incomplete', missing: ['validators'] }, 'profile'],
    ['no test types', { hint: 'setup_incomplete', missing: ['test_types'] }, 'profile'],
    ['no flows', { hint: 'no_flows' }, 'flows'],
    ['no scenario', { hint: 'no_compositions', flows: 2 }, 'scenario'],
    ['no data', { hint: 'needs_data', flows: 2, scenarios: 1 }, 'data'],
  ];

  for (const [name, options, current] of CASES) {
    it(`${name}: the current step is ${current}, the ones before it are done`, () => {
      const steps = setupSteps(stateOf(options)) ?? [];
      const at = steps.findIndex((step) => step.state === 'current');
      expect(steps[at]?.id).toBe(current);
      expect(steps.filter((step) => step.state === 'current')).toHaveLength(1);
      expect(steps.slice(0, at).every((step) => step.state === 'done')).toBe(true);
      expect(steps.slice(at + 1).every((step) => step.state !== 'current')).toBe(true);
    });
  }

  it('lists seven steps without a project and six with one', () => {
    expect(ids(stateOf({ hint: 'unbound' }))).toEqual([
      'current:project',
      'ahead:source',
      'ahead:environment',
      'ahead:profile',
      'ahead:flows',
      'ahead:scenario',
      'ahead:data',
    ]);
    expect(ids(stateOf(AT_FLOWS))).toEqual([
      'done:source',
      'done:environment',
      'done:profile',
      'current:flows',
      'ahead:scenario',
      'ahead:data',
    ]);
  });

  it('does not tick a step the status says nothing of: a step is done only by what the status shows', () => {
    // flows exist, so Flows is done even though the scenario is not
    const steps = setupSteps(stateOf({ hint: 'no_compositions', flows: 3 })) ?? [];
    expect(steps.find((step) => step.id === 'flows')?.state).toBe('done');
    expect(steps.find((step) => step.id === 'scenario')?.state).toBe('current');
  });

  it('ticks a step the status shows done even when one before it is not', () => {
    const steps = setupSteps(stateOf({ hint: 'setup_incomplete', missing: ['evidence'] })) ?? [];
    expect(steps.map((step) => step.state)).toEqual([
      'current',
      'done',
      'done',
      'ahead',
      'ahead',
      'ahead',
    ]);
  });

  it('has no steps before the first status (nothing is guessed)', () => {
    expect(setupSteps(INITIAL_STATE)).toBeUndefined();
    expect(setupTree(INITIAL_STATE, 'pl', 100)).toBeUndefined();
  });
});

describe('the phrase to say', () => {
  const phrase = (options: Options): string | undefined => {
    const state = stateOf(options);
    return setupPhrase(state, setupSteps(state) ?? []);
  };

  it('has one phrase for each current step', () => {
    expect(phrase({ hint: 'unbound' })).toBe('project');
    expect(phrase({ hint: 'setup_incomplete', missing: ['evidence'] })).toBe('docs');
    expect(phrase({ hint: 'setup_incomplete', missing: ['environments'] })).toBe('environment');
    expect(phrase({ hint: 'setup_incomplete', missing: ['analysis'] })).toBe('analyze');
    expect(phrase({ hint: 'no_flows' })).toBe('flows');
    expect(phrase({ hint: 'no_compositions', flows: 1 })).toBe('scenario');
    expect(phrase({ hint: 'needs_data', flows: 1, scenarios: 1 })).toBe('data');
  });

  it('asks for the recording when the project has one, and to confirm when the analysis is unsure', () => {
    expect(
      phrase({
        hint: 'setup_incomplete',
        missing: ['evidence'],
        recording: true,
      }),
    ).toBe('har');
    expect(
      phrase({
        hint: 'setup_incomplete',
        missing: ['profile'],
        uncertain: ['x'],
      }),
    ).toBe('confirm');
  });
});

/** The status of contract 1 in phase `setup` whose next step is the given tool. */
function stepState(step: string, extra: Record<string, unknown> = {}, phase = 'setup'): ModState {
  const base = status({
    hint: 'setup_incomplete',
    missing: ['analysis'],
  }) as Record<string, unknown>;
  return reduce(
    INITIAL_STATE,
    {
      kind: 'status',
      data: {
        ...base,
        v: 1,
        phase,
        revision: 1,
        ...extra,
        next: { step, hint: 'setup_incomplete' },
      },
    },
    NOW,
  );
}

describe('the phrase is chosen by the next step of the server, only in phase setup', () => {
  const phraseOf = (state: ModState): string | undefined =>
    setupPhrase(state, setupSteps(state) ?? []);

  /** Every tool the server names in `next.step`, read from its source. */
  const serverSteps = [
    ...new Set(
      [
        ...readFileSync(
          new URL('../../mcp/src/tools/process/getStatus.ts', import.meta.url),
          'utf8',
        ).matchAll(/step: '([a-z_]+)'/g),
      ].map((match) => match[1] ?? ''),
    ),
  ];

  it('knows the steps the server can give', () => {
    expect(serverSteps.sort()).toEqual([
      'data_check_readiness',
      'flows_suggest_journeys',
      'project_analyze_setup',
      'project_apply_setup',
      'project_create',
      'results_get_report',
      'run_start',
      'scenario_suggest_split',
      'scenario_update_pins',
    ]);
  });

  it.each(serverSteps)('has a phrase, in both languages, for %s', (step) => {
    const phrase = phraseOf(stepState(step));
    expect(phrase, step).toBeDefined();
    for (const locale of ['en', 'pl'] as const) {
      const tree = setupTree(stepState(step), locale, 200);
      expect(line(tree), `${step} ${locale}`).not.toContain('[band.setup.phrase');
    }
  });

  it('maps a tool to its phrase, whatever the counts say', () => {
    expect(phraseOf(stepState('project_create'))).toBe('project');
    expect(phraseOf(stepState('project_apply_setup'))).toBe('confirm');
    expect(phraseOf(stepState('flows_suggest_journeys'))).toBe('flows');
    expect(phraseOf(stepState('scenario_suggest_split'))).toBe('scenario');
    expect(phraseOf(stepState('data_check_readiness'))).toBe('data');
    expect(phraseOf(stepState('run_start'))).toBe('run');
    expect(phraseOf(stepState('results_get_report'))).toBe('report');
  });

  it('keeps the refinement by the facts for the analysis of the setup', () => {
    const missing = (items: string[], extra: Record<string, unknown> = {}): ModState =>
      stepState('project_analyze_setup', {
        setup: { complete: false, missing: items },
        ...extra,
      });
    expect(phraseOf(missing(['evidence']))).toBe('docs');
    expect(phraseOf(missing(['environments']))).toBe('environment');
    expect(phraseOf(missing(['analysis']))).toBe('analyze');
  });

  it('gives no phrase in phase work', () => {
    expect(phraseOf(stepState('flows_suggest_journeys', {}, 'work'))).toBeUndefined();
  });

  it('ignores an unknown tool and falls back on the current step', () => {
    expect(phraseOf(stepState('some_new_tool'))).toBe('analyze');
  });

  it('falls back on the current step for a status of contract 0', () => {
    expect(phraseOf(stateOf({ hint: 'no_flows' }))).toBe('flows');
  });
});

describe('the warnings', () => {
  const warnings = (options: Options): string[] => setupWarnings(stateOf(options));

  it('are none for a project with nothing to say', () => {
    expect(warnings({ ...AT_FLOWS, checked: true })).toEqual([]);
  });

  it('are one for each kind, in the order of the design', () => {
    expect(
      warnings({
        ...AT_FLOWS,
        oldDocs: { flows: ['a'], more: 0 },
        checked: false,
        needsInput: { flows: ['b'], more: 0 },
        uncertain: ['c'],
      }),
    ).toEqual(['oldDocs', 'envUnchecked', 'needsInput', 'uncertain']);
  });

  it('count an environment that was never checked, not one the server says nothing of', () => {
    expect(warnings({ ...AT_FLOWS, checked: 'none' })).toEqual(['envUnchecked']);
    expect(warnings({ ...AT_FLOWS })).toEqual([]);
    expect(warnings({ ...AT_FLOWS, checked: false, noEnvironment: true })).toEqual([]);
  });
});

describe('warnings of a status of contract 1', () => {
  /** The same status, as a block of contract 1 with the warnings the server lists. */
  const v1 = (options: Options, warnings: readonly unknown[]): ModState =>
    reduce(
      INITIAL_STATE,
      {
        kind: 'status',
        data: {
          ...(status(options) as Record<string, unknown>),
          v: 1,
          phase: 'setup',
          warnings,
        },
      },
      NOW,
    );
  const OLD_DOCS = {
    code: 'old_docs',
    count: 2,
    section: 'flows',
    severity: 'warning',
  };
  const ENV = {
    code: 'env_failed',
    count: 1,
    section: 'environments',
    severity: 'warning',
  };

  it('are the ones the server lists, not the ones the mod counts from its facts', () => {
    // The facts say old docs and an unchecked environment; the server lists one other warning.
    const state = v1({ ...AT_FLOWS, oldDocs: { flows: ['a'], more: 0 }, checked: false }, [ENV]);
    expect(setupWarnings(state)).toEqual(['env_failed']);
  });

  it('are none when the server lists none, whatever the facts say', () => {
    const state = v1({ ...AT_FLOWS, uncertain: ['a', 'b'], checked: false }, []);
    expect(setupWarnings(state)).toEqual([]);
    expect(line(setupTree(state, 'en', 155))).not.toContain('⚠');
  });

  it('are drawn as a count, from the list', () => {
    const state = v1(AT_FLOWS, [OLD_DOCS, ENV]);
    expect(draw(state, 155, 'en')).toContain('⚠ 2 warnings');
    expect(draw(state, 115)).toContain('⚠ 2 ostrzeżenia');
  });

  it('ignore a code the mod does not know', () => {
    const state = v1(AT_FLOWS, [OLD_DOCS, { code: 'solar_flare', count: 1 }]);
    expect(setupWarnings(state)).toEqual(['old_docs']);
  });

  it('an older status still counts them from the facts', () => {
    expect(setupWarnings(stateOf({ ...AT_FLOWS, uncertain: ['a'] }))).toEqual(['uncertain']);
  });
});

describe('the row at each width', () => {
  const state = stateOf(AT_FLOWS_WARNED);

  it('155: the whole row, in Polish', () => {
    expect(draw(state, 155)).toBe(
      'demo-app · staging   ✓ Źródło API  ✓ Środowisko  ✓ Profil  ● Flowy  ○ Scenariusz  ○ Dane   ⚠ 2 ostrzeżenia   → powiedz: „zbuduj flowy”',
    );
  });

  it('155: the same in English', () => {
    expect(draw(state, 155, 'en')).toBe(
      'demo-app · staging   ✓ API source  ✓ Environment  ✓ Profile  ● Flows  ○ Scenario  ○ Data   ⚠ 2 warnings   → say: “build the flows”',
    );
  });

  it('140: the title goes first', () => {
    expect(draw(state, 140)).toBe(
      'demo-app · staging   ✓ Źródło API  ✓ Środowisko  ✓ Profil  ● Flowy  ○ Scenariusz  ○ Dane   ⚠ 2 ostrzeżenia   → powiedz: „zbuduj flowy”',
    );
  });

  it('115: the done and the coming steps are counted, the words of the hint and of the warning stay', () => {
    expect(draw(state, 115)).toBe(
      'demo-app · staging  ✓ 3/6  ● Flowy  ○ 2 dalej  ⚠ 2 ostrzeżenia  → powiedz: „zbuduj flowy”',
    );
  });

  it('72: the hint and the warning lose their words', () => {
    expect(draw(state, 72)).toBe(
      'demo-app · staging  ✓ 3/6  ● Flowy  ○ 2 dalej  ⚠ 2  → „zbuduj flowy”',
    );
  });

  it('35: the current step and the phrase stay, the rest gives way', () => {
    const tight = draw(state, 35);
    expect(size(tight)).toBeLessThanOrEqual(35);
    expect(tight).toContain('● Flowy');
    expect(tight).toContain('„zbuduj flowy”');
  });

  it('never wraps and never draws more than the width, down to the narrowest form that can', () => {
    for (let width = 30; width <= 160; width += 1) {
      const row = draw(state, width);
      expect(row).toContain('● Flowy');
      if (width >= 35) expect(size(row)).toBeLessThanOrEqual(width);
      expect(row).not.toContain('\n');
    }
  });

  it('gives way in the order of the design: every width gives a form that is a cut of a wider one', () => {
    const forms = new Set<string>();
    for (let width = 160; width >= 35; width -= 1) forms.add(draw(state, width));
    // The title is gone from the row (the line above the band carries it): one form fewer than before.
    expect([...forms].length).toBeGreaterThanOrEqual(7);
    expect([...forms].some((form) => form.includes('LoadCraft'))).toBe(false);
    const sizes = [...forms].map(size);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('shortens the environment before the project, and cuts neither before it must', () => {
    const long = stateOf({
      ...AT_FLOWS_WARNED,
      project: 'checkout-service-prod',
      env: 'staging-eu-west',
    });
    const widest = draw(long, 200);
    expect(widest).toContain('checkout-service-prod · staging-eu-west');
    const cut = draw(long, 72);
    expect(cut).toContain('checkout-se…');
    expect(cut).toContain('staging-e…');
  });

  it('keeps the mark of a protected environment at every width', () => {
    const guarded = stateOf({
      ...AT_FLOWS_WARNED,
      env: 'production',
      protectedEnv: true,
    });
    for (const width of [35, 50, 72, 115, 155]) {
      expect(draw(guarded, width)).toContain('⚠ ');
    }
    expect(draw(guarded, 155)).toContain('demo-app · ⚠ production');
    const mark = runs(setupTree(guarded, 'pl', 155)).find((run) => run.text.startsWith('⚠ prod'));
    expect(mark?.props).toMatchObject({ color: 'error', weight: 'bold' });
  });

  it('without a project: the step names, the empty project and what to say', () => {
    const unbound = stateOf({ hint: 'unbound' });
    expect(draw(unbound, 155)).toBe(
      '(brak projektu)   ● Projekt  ○ Źródło API  ○ Środowisko  ○ Profil  ○ Flowy  ○ Scenariusz  ○ Dane   → powiedz: „utwórz projekt”',
    );
    expect(draw(unbound, 72)).toBe(
      '(brak projektu)  ● Projekt  ○ 6 dalej  → powiedz: „utwórz projekt”',
    );
    expect(draw(unbound, 60)).toBe('(brak projektu)  ● Projekt  ○ 6 dalej  → „utwórz projekt”');
    expect(draw(unbound, 40)).toContain('● Projekt');
  });

  it('leaves the warning out when there is none, and the hint is always there', () => {
    const quiet = stateOf({ ...AT_FLOWS, checked: true });
    const row = draw(quiet, 155);
    expect(row).not.toContain('⚠');
    expect(row).toContain('→ powiedz: „zbuduj flowy”');
  });

  it('draws the hint of each current step in the words of the language', () => {
    expect(draw(stateOf({ hint: 'setup_incomplete', missing: ['evidence'] }), 155, 'en')).toContain(
      '→ say: “add the API documentation”',
    );
    expect(draw(stateOf({ hint: 'needs_data', flows: 1, scenarios: 1 }), 155)).toContain(
      '„przygotuj dane testowe”',
    );
  });
});

describe('how it is drawn', () => {
  const state = stateOf(AT_FLOWS_WARNED);
  const tree = setupTree(state, 'pl', 155);

  it('is one Text that cuts at the end, then the phrase as a press, in a Box row', () => {
    expect(tree?.type).toBe('Box');
    expect(tree?.props).toEqual({ flexDirection: 'row' });
    expect(tree?.children).toHaveLength(2);
    expect((tree?.children?.[0] as Tree).props).toEqual({
      wrap: 'truncate-end',
    });
    expect((tree?.children?.[1] as Tree).type).toBe('Phrase');
  });

  it('marks the current step in reverse video, the done ones in the accent, the coming ones dim', () => {
    const all = runs(tree);
    expect(all.find((run) => run.text === '● Flowy')?.props).toEqual({
      weight: 'bold',
      inverse: true,
    });
    expect(all.find((run) => run.text === '✓ Profil')?.props).toEqual({
      color: ACCENT,
    });
    expect(all.find((run) => run.text === '○ Dane')?.props).toEqual({
      dimColor: true,
    });
    expect(all.find((run) => run.text === 'LoadCraft')).toBeUndefined();
    expect(all.find((run) => run.text.startsWith('⚠ 2'))?.props).toEqual({
      color: 'warning',
    });
  });

  it('writes the phrase as a press after a dim hint: its label quoted, what it puts in the prompt bare', () => {
    const phrase = tree?.children?.[1] as Tree;
    expect(phrase.children).toEqual(['„zbuduj flowy”']);
    expect(phrase.props).toEqual({ dimColor: true, weight: 'bold', fill: 'zbuduj flowy' });
    expect(runs(tree).find((run) => run.text.startsWith('→ '))?.props).toEqual({ dimColor: true });
  });

  it('uses no colour that is neither a theme key nor the accent', () => {
    const colors = new Set(
      runs(tree).flatMap((run) =>
        typeof run.props['color'] === 'string' ? [run.props['color']] : [],
      ),
    );
    expect([...colors].sort()).toEqual([ACCENT, 'inactive', 'warning'].sort());
  });
});

describe('what the server wrote', () => {
  it('is one line, without escape sequences, and cut', () => {
    const hostile = '\u001b[31mred\u001b[0m\nsecond line‮evil ' + 'x'.repeat(100);
    const row = draw(stateOf({ ...AT_FLOWS, project: hostile, env: hostile }), 400);
    for (const forbidden of ['\u001b', '\n', '\u202e']) expect(row).not.toContain(forbidden);
    expect(size(row)).toBeLessThan(250);
  });
});
