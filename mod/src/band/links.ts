/**
 * The links of the band to the panel: the four groups (`p b u w`, the letters of the panel) and, for the
 * mode, one more link to the place the mode is about. Pure: no `$`, no clock (the time comes in), no
 * exception; nothing here opens anything. What opens the panel is the press of a button the caller draws
 * from this table (`register.ts`), and only that press.
 *
 * The groups are always there; the link of the mode is there when the mode points somewhere the mod can name:
 * a test at its run, an operation at the section of its tool, the alarm at the environments, a decision at what
 * waits, a step of the setup at its group, the nudge of the idle band at its section.
 */

import { panelTexts, type Locale } from '../i18n.js';
import { GROUPS, ITEM_ID, type Group, type PanelTarget } from '../panel/place.js';
import type { BarRow } from '../state/types.js';
import { operations, setupSteps, type DetailsInput } from './details.js';
import { askingOperations } from './mode.js';
import { pickNudge, type NudgeId } from './nudge.js';

/** One group of the panel as the band offers it: its letter (the hotkey) and where it opens. */
export interface GroupLink {
  readonly hotkey: Group;
  readonly target: PanelTarget;
}

export const GROUP_LINKS: readonly GroupLink[] = GROUPS.map((group) => ({
  hotkey: group,
  target: { group },
}));

/** The links need a row of their own beneath the two rows of the band: three rows to draw in. */
export function canLink(maxRows: number | undefined): boolean {
  return typeof maxRows === 'number' && maxRows >= 3;
}

const RUNS: PanelTarget = { group: 'w', section: 'runs' };
const PROJECT: PanelTarget = { group: 'p' };

/** Where an operation of this tool (or of this kind, when only the kind is known) belongs in the panel. */
function toolTarget(name: string | undefined): PanelTarget {
  if (name === undefined) return PROJECT;
  if (/^scenario/u.test(name)) return { group: 'b', section: 'scenarios' };
  if (/^flows?(_|$)/u.test(name)) return { group: 'b', section: 'flows' };
  if (/^data(_|$)/u.test(name)) return { group: 'b', section: 'datasets' };
  if (/^run_save_profile/u.test(name)) return { group: 'u', section: 'profiles' };
  if (/^run_save/u.test(name)) return { group: 'u', section: 'tests' };
  return PROJECT;
}

/** The run in Results, when the id of the run is one the panel may keep. */
function runTarget(run: string | undefined): PanelTarget {
  return run !== undefined && ITEM_ID.test(run) ? { ...RUNS, item: run } : RUNS;
}

const STEP_TARGETS: Readonly<Record<string, PanelTarget>> = {
  project: { group: 'p', section: 'docs' },
  source: { group: 'p', section: 'docs' },
  environment: { group: 'p', section: 'envs' },
  profile: { group: 'p', section: 'docs' },
  flows: { group: 'b', section: 'flows' },
  scenario: { group: 'b', section: 'scenarios' },
  data: { group: 'b', section: 'scenarios' },
};

const NUDGE_TARGETS: Readonly<Record<NudgeId, PanelTarget>> = {
  firstTest: RUNS,
  worseThanBaseline: RUNS,
  oldDocs: { group: 'b', section: 'flows' },
  noBaseline: RUNS,
  stale: RUNS,
  otherEnvironment: { group: 'p', section: 'envs' },
  oneScenario: { group: 'b', section: 'scenarios' },
};

/** The tool the operation that waits is on, found by the key it is counted by. */
function toolOfAsking(input: DetailsInput, key: string): string | undefined {
  const row: BarRow | undefined = input.input.bars.rows.find(
    (item) => (item.handle ?? `call:${item.call}`) === key,
  );
  if (row !== undefined) return row.tool === '' ? row.kind : row.tool;
  const known = input.input.state.operation;
  if (known?.handle === key) return known.tool === '' ? known.kind : known.tool;
  return input.input.state.waiting?.find((item) => item.handle === key)?.kind;
}

/**
 * Where the link of the mode opens the panel, or `undefined` when the mode points nowhere the mod can
 * name (a decision it cannot place, the end of an operation that is not a test, a band that is hidden).
 */
export function contextTarget(input: DetailsInput): PanelTarget | undefined {
  const { mode } = input;
  switch (mode.kind) {
    case 'hidden':
      return undefined;
    case 'alert':
      return { group: 'p', section: 'envs' };
    case 'test':
      return runTarget(input.input.snapshot?.run);
    case 'flash':
      return mode.recent.test ? runTarget(mode.recent.run) : undefined;
    case 'operation': {
      const [shown] = operations(input.input);
      return shown === undefined
        ? undefined
        : toolTarget(shown.tool === '' ? shown.kind : shown.tool);
    }
    case 'decision': {
      const [first] = askingOperations(input.input);
      if (first === undefined) return undefined;
      if (first.test) return RUNS;
      const name = toolOfAsking(input, first.key);
      return name === undefined ? undefined : toolTarget(name);
    }
    case 'setup': {
      const current = setupSteps(input.input.state)?.current;
      return current === undefined ? undefined : STEP_TARGETS[current];
    }
    case 'idle': {
      const nudge = pickNudge(input.input.state, input.now);
      return nudge === undefined ? undefined : NUDGE_TARGETS[nudge.id];
    }
  }
}

/** `Results › Runs`: the place a target opens, in the words of the panel. */
export function targetLabel(target: PanelTarget, locale: Locale): string {
  const t = panelTexts(locale);
  const group = t(`panel.group.${target.group}`);
  return target.section === undefined
    ? group
    : `${group} › ${t(`panel.section.${target.section}`)}`;
}

/** What the row of links draws: the groups with the word of each, and the link of the mode. */
export interface LinksPlan {
  readonly groups: readonly { readonly hotkey: Group; readonly label: string }[];
  /** The label of the link of the mode (`↗ Results › Runs`); absent when there is none or it does not fit. */
  readonly context?: string;
}

const INDENT = 2;
const GAP = 2;
const SHORT = 3;
const CONTEXT_MARK = '↗ ';
const CONTEXT_LIMIT = 40;

const size = (text: string): number => [...text].length;
const cut = (text: string, limit: number): string =>
  size(text) <= limit ? text : `${[...text].slice(0, limit - 1).join('')}…`;

/** The width a button drawn `hotkey: label` takes. */
const buttonWidth = (label: string): number => 3 + size(label);

function groupsWidth(labels: readonly string[]): number {
  return labels.reduce((sum, label) => sum + buttonWidth(label), 0) + GAP * (labels.length - 1);
}

/**
 * The row of links for `columns` cells: the groups in full and the link of the mode when they fit; the groups
 * of three letters before the link goes; the groups alone last of all. The letters never go.
 */
export function linksPlan(
  columns: number,
  locale: Locale,
  target: PanelTarget | undefined,
): LinksPlan {
  const t = panelTexts(locale);
  const full = GROUP_LINKS.map((link) => t(`panel.group.${link.hotkey}`));
  const short = full.map((label) => [...label].slice(0, SHORT).join(''));
  const context =
    target === undefined
      ? undefined
      : cut(`${CONTEXT_MARK}${targetLabel(target, locale)}`, CONTEXT_LIMIT);
  const room = columns - INDENT;
  const fits = (labels: readonly string[], extra: string | undefined): boolean =>
    groupsWidth(labels) + (extra === undefined ? 0 : GAP + size(extra)) <= room;
  const pick = (labels: readonly string[], link: string | undefined): LinksPlan => ({
    groups: GROUP_LINKS.map((item, index) => ({ hotkey: item.hotkey, label: labels[index] ?? '' })),
    ...(link === undefined ? {} : { context: link }),
  });
  if (fits(full, context)) return pick(full, context);
  if (fits(short, context)) return pick(short, context);
  if (fits(full, undefined)) return pick(full, undefined);
  return pick(short, undefined);
}
