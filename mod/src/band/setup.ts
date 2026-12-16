/**
 * Mode 1 of the band: the project is not ready to test, so the row names the steps of setting it up
 * (the one the user is at marked, the ones done ticked), the one phrase the user can say to move on,
 * and how many things are worth a look. Pure: no `$`, no clock, no exception.
 *
 * Every fact comes from the last status the mod read (`ModState.setup` and `ModState.hint`); a step
 * is done only when the status shows it. The row gives way from the right by the order the design
 * sets (`candidates` below) and never loses the step the user is at or the mark of a protected
 * environment.
 */

import type { Translator } from '../../../mcp/src/context.js';
import { bandTexts, type Locale } from '../i18n.js';
import type { ModState } from '../state/types.js';
import { ACCENT, phraseRow, type Tree } from '../view/band.js';
import { short } from '../view/tree.js';

export type SetupStepId =
  'project' | 'source' | 'environment' | 'profile' | 'flows' | 'scenario' | 'data';

export interface SetupStep {
  readonly id: SetupStepId;
  readonly state: 'done' | 'current' | 'ahead';
}

/** The words the user can say, by the step they belong to (`band.setup.phrase.*`). */
export type PhraseId =
  | 'project'
  | 'docs'
  | 'har'
  | 'environment'
  | 'analyze'
  | 'confirm'
  | 'flows'
  | 'scenario'
  | 'data'
  | 'run'
  | 'report';

/** What is worth a look in a project that is being set up, in the order the row counts them. */
export type WarningId = 'oldDocs' | 'envUnchecked' | 'needsInput' | 'uncertain';

/** The steps in the order of the way to a first test. */
const ORDER: readonly SetupStepId[] = [
  'project',
  'source',
  'environment',
  'profile',
  'flows',
  'scenario',
  'data',
];
/** A project the user has bound has no step for the project itself. */
const PROFILE_GATE: readonly string[] = ['analysis', 'profile', 'validators', 'test_types'];

/** The project and the environment are labels, not the place to read a name: cut at this many. */
const NAME_LIMIT = 32;
const ENVIRONMENT_SHORT = 10;
const PROJECT_SHORT = 12;
const PROTECTED_MARK = '⚠';

/**
 * The steps of the setting up with the state of each, or `undefined` while the mod has not read a
 * status that tells (nothing is guessed). With no current step every step is done.
 */
export function setupSteps(state: ModState): SetupStep[] | undefined {
  const { setup, hint } = state;
  if (state.isStale || setup === undefined || hint === undefined) return undefined;
  const unbound = hint === 'unbound';
  const done: Readonly<Record<SetupStepId, boolean>> = {
    project: !unbound,
    // an unbound workspace has no facts to read the other steps from
    source: !unbound && !setup.missing.includes('evidence'),
    environment: !unbound && !setup.missing.includes('environments'),
    profile: !unbound && !PROFILE_GATE.some((step) => setup.missing.some((item) => item === step)),
    flows: !unbound && setup.flows > 0,
    scenario: !unbound && setup.scenarios > 0,
    // the data are asked for once there is a scenario to run: before it, the step is still ahead
    data: !unbound && setup.scenarios > 0 && hint !== 'needs_data',
  };
  const listed = unbound ? ORDER : ORDER.filter((id) => id !== 'project');
  const current = listed.find((id) => !done[id]);
  return listed.map((id) => ({
    id,
    state: id === current ? 'current' : done[id] ? 'done' : 'ahead',
  }));
}

/**
 * The phrase each tool the server names as the next step stands for. `project_analyze_setup` is
 * absent on purpose: it stands for several things (the sources, the environment, the profile), and the
 * step the user is at tells which.
 */
const PHRASE_OF_TOOL: Readonly<Record<string, PhraseId>> = {
  project_create: 'project',
  project_apply_setup: 'confirm',
  flows_suggest_journeys: 'flows',
  scenario_suggest_split: 'scenario',
  // re-pinning a composition to its scenarios' current versions is part of building the scenario
  scenario_update_pins: 'scenario',
  data_check_readiness: 'data',
  run_start: 'run',
  results_get_report: 'report',
};

/**
 * The phrase to say: the one of the tool the server names as the next step, in the phase `setup` (or
 * `unbound`) only; with a status that says no phase, or a tool the mod does not know, the phrase of
 * the step the user is at, or `undefined` when no step is current.
 */
export function setupPhrase(state: ModState, steps: readonly SetupStep[]): PhraseId | undefined {
  if (state.phase === 'work') return undefined;
  const named = state.phase === undefined ? undefined : PHRASE_OF_TOOL[state.nextStep ?? ''];
  if (named !== undefined) return named;
  const current = steps.find((step) => step.state === 'current')?.id;
  switch (current) {
    case undefined:
      return undefined;
    case 'source':
      return state.setup?.recording === true ? 'har' : 'docs';
    case 'profile':
      return (state.setup?.uncertain ?? 0) > 0 ? 'confirm' : 'analyze';
    default:
      return current;
  }
}

/**
 * The warnings that hold now. A status of contract 1 lists them (`warnings`: the server's word, its
 * codes); with an older one the mod counts them from the facts it kept.
 */
export function setupWarnings(state: ModState): string[] {
  if (state.warnings !== undefined) return state.warnings.map((warning) => warning.code);
  const { setup } = state;
  if (setup === undefined) return [];
  const found: WarningId[] = [];
  if (setup.oldDocs > 0) found.push('oldDocs');
  // Only an environment that is known and a server that reports its checks: no check run is a warning, no report is not.
  if (state.environment !== undefined && setup.envChecked === false) found.push('envUnchecked');
  if (setup.needsInput > 0) found.push('needsInput');
  if (setup.uncertain > 0) found.push('uncertain');
  return found;
}

/** How much of the row is written: one entry of the list of forms the row gives way through. */
interface Form {
  readonly steps: 'names' | 'counts' | 'current';
  readonly warning: 'long' | 'short' | 'none';
  readonly hint: 'long' | 'short';
  /** Spaces between the groups of the row. */
  readonly gap: number;
  readonly environment: number;
  readonly project: number;
  /** `mark`: only the sign of a protected environment is left of the project and the environment. */
  readonly scope: 'full' | 'mark';
}

const WIDEST: Form = {
  steps: 'names',
  warning: 'long',
  hint: 'long',
  gap: 3,
  environment: NAME_LIMIT,
  project: NAME_LIMIT,
  scope: 'full',
};

/**
 * From the widest form to the narrowest, each one a cut of the one before: the names of
 * the steps (done ones counted, coming ones counted); the words of the hint; the words of the
 * warning; the name of the environment, then of the project; the counts; the warning; the project
 * and the environment but for the mark of a protected one.
 */
const FORMS: readonly Form[] = (() => {
  const third = { ...WIDEST, steps: 'counts', gap: 2 } as const;
  const fourth = { ...third, hint: 'short' } as const;
  const fifth = { ...fourth, warning: 'short' } as const;
  const sixth = { ...fifth, environment: ENVIRONMENT_SHORT } as const;
  const seventh = { ...sixth, project: PROJECT_SHORT } as const;
  const eighth = { ...seventh, steps: 'current' } as const;
  const ninth = { ...eighth, warning: 'none' } as const;
  const tenth = { ...ninth, scope: 'mark' } as const;
  return [WIDEST, third, fourth, fifth, sixth, seventh, eighth, ninth, tenth];
})();

type Style = Readonly<Record<string, string | number | boolean>>;
interface Piece {
  readonly text: string;
  readonly style: Style;
  /** The phrase a press of this piece puts in the prompt: the piece is drawn as a press (`phraseRow`). */
  readonly fill?: string;
}

const LABEL: Style = { color: 'inactive' };
const GUARDED: Style = { color: 'error', weight: 'bold' };
const DONE: Style = { color: ACCENT };
const CURRENT: Style = { weight: 'bold', inverse: true };
const AHEAD: Style = { dimColor: true };
const WARNING: Style = { color: 'warning' };
const HINT: Style = { dimColor: true };
const PHRASE: Style = { dimColor: true, weight: 'bold' };

const size = (text: string): number => [...text].length;

/** A group of the row: pieces that are written together; `kind` tells how far it stands from the one before. */
interface Group {
  readonly kind: 'scope' | 'step' | 'warning' | 'hint';
  readonly pieces: readonly Piece[];
}

/** Spaces before `group` when `before` stands left of it: two between steps, else the form's. */
function gapBefore(before: Group, group: Group, form: Form): number {
  return before.kind === 'step' && group.kind === 'step' ? 2 : form.gap;
}

/** Columns the groups take, with the spaces between them. */
function widthOf(parts: readonly Group[], form: Form): number {
  return parts.reduce((sum, group, index) => {
    const before = parts[index - 1];
    const own = group.pieces.reduce((inner, piece) => inner + size(piece.text), 0);
    return sum + own + (before === undefined ? 0 : gapBefore(before, group, form));
  }, 0);
}

/** The pieces of one form, as the groups of the row: each group is written apart from the next. */
function groups(state: ModState, steps: readonly SetupStep[], t: Translator, form: Form): Group[] {
  const result: Group[] = [];
  const guarded = state.environment?.protected === true;
  const scope: Piece[] = [];
  if (state.hint === 'unbound' || state.project === undefined) {
    if (form.scope === 'full') scope.push({ text: t('band.setup.noProject'), style: LABEL });
  } else if (form.scope === 'full') {
    scope.push({ text: short(state.project.name, form.project), style: LABEL });
    if (state.environment !== undefined) {
      const name = short(state.environment.name, form.environment);
      scope.push({ text: ' · ', style: LABEL });
      scope.push(
        guarded
          ? { text: `${PROTECTED_MARK} ${name}`, style: GUARDED }
          : { text: name, style: LABEL },
      );
    }
  } else if (guarded) {
    scope.push({ text: PROTECTED_MARK, style: GUARDED });
  }
  if (scope.length > 0) result.push({ kind: 'scope', pieces: scope });

  const name = (id: SetupStepId): string => t(`band.setup.step.${id}`);
  const mark = (step: SetupStep): Piece =>
    step.state === 'done'
      ? { text: `✓ ${name(step.id)}`, style: DONE }
      : step.state === 'current'
        ? { text: `● ${name(step.id)}`, style: CURRENT }
        : { text: `○ ${name(step.id)}`, style: AHEAD };
  if (form.steps === 'names') {
    steps.forEach((step) => result.push({ kind: 'step', pieces: [mark(step)] }));
  } else {
    const done = steps.filter((step) => step.state === 'done').length;
    const ahead = steps.filter((step) => step.state === 'ahead').length;
    const current = steps.find((step) => step.state === 'current');
    if (form.steps === 'counts' && done > 0) {
      result.push({
        kind: 'step',
        pieces: [{ text: `✓ ${String(done)}/${String(steps.length)}`, style: DONE }],
      });
    }
    if (current !== undefined) result.push({ kind: 'step', pieces: [mark(current)] });
    if (form.steps === 'counts' && ahead > 0) {
      result.push({
        kind: 'step',
        pieces: [
          {
            text: `○ ${t('band.setup.ahead', { count: ahead })}`,
            style: AHEAD,
          },
        ],
      });
    }
  }

  const warnings = setupWarnings(state).length;
  if (form.warning !== 'none' && warnings > 0) {
    const text =
      form.warning === 'long'
        ? `${PROTECTED_MARK} ${t.plural('band.setup.warnings', warnings)}`
        : `${PROTECTED_MARK} ${String(warnings)}`;
    result.push({ kind: 'warning', pieces: [{ text, style: WARNING }] });
  }

  const phrase = setupPhrase(state, steps);
  if (phrase !== undefined) {
    const lead = form.hint === 'long' ? `→ ${t('band.setup.say')}: ` : '→ ';
    result.push({
      kind: 'hint',
      pieces: [
        { text: lead, style: HINT },
        {
          text: t('band.setup.quote', {
            text: t(`band.setup.phrase.${phrase}`),
          }),
          style: PHRASE,
          fill: t(`band.setup.phrase.${phrase}`),
        },
      ],
    });
  }
  return result;
}

/**
 * The row for `width` cells, or `undefined` while the mod has no status that tells the steps (or
 * every step is done: that is the band of a project that is ready, not this one). The widest form
 * that fits; when none does, the narrowest, which the Text cuts at its right edge.
 */
export function setupTree(state: ModState, locale: Locale, width: number): Tree | undefined {
  const steps = setupSteps(state);
  if (steps === undefined || !steps.some((step) => step.state === 'current')) return undefined;
  const t = bandTexts(locale);
  const drawn = FORMS.map((form) => ({
    form,
    parts: groups(state, steps, t, form),
  }));
  const chosen =
    drawn.find(({ form, parts }) => widthOf(parts, form) <= width) ?? drawn[drawn.length - 1];
  if (chosen === undefined) return undefined;
  const nodes: (Tree | string)[] = [];
  let phrase: Parameters<typeof phraseRow>[1];
  chosen.parts.forEach((group, index) => {
    const before = chosen.parts[index - 1];
    if (before !== undefined) nodes.push(' '.repeat(gapBefore(before, group, chosen.form)));
    group.pieces.forEach((piece) => {
      if (piece.fill === undefined) {
        nodes.push({ type: 'Text', props: piece.style, children: [piece.text] });
      } else {
        phrase = { label: piece.text, fill: piece.fill, style: piece.style };
      }
    });
  });
  return phraseRow(nodes, phrase);
}
