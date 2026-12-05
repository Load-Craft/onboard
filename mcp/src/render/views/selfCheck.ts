// View of `scenario_check_self`: the request chain of every re-checked scenario. The line that names the
// environment is not part of the result (the mock-up has none there); it heads the progress.

import type { Translator } from '../../context.js';
import { inline } from '../primitives.js';
import {
  renderSelfCheckChain,
  renderSelfCheckHeader,
  type SelfCheckChainView,
} from './selfCheckChain.js';

/** A sentence of the backend about what the run of a check does not send (masked), and its scenario. */
export interface SelfCheckWarning {
  readonly scenario: string;
  readonly text: string;
}

export interface SelfCheckData extends SelfCheckChainView {
  /** The default environment the requests went to; `null` when the project has none. */
  readonly environment: string | null;
  /** What the starts of the checks said their runs do not send; absent when they said nothing. */
  readonly warnings?: readonly SelfCheckWarning[];
}

/** Where a check that has not ended stands. */
export type CheckPhase = 'pending' | 'running' | 'repairing';

/** One check that has not ended: where it stands and how many repair rounds it has been through. */
export interface ActiveCheck {
  readonly name: string;
  readonly phase: CheckPhase;
  /** The repair round under way (`repairing`), or the last one written (`running` again after it); 0 before any. */
  readonly round: number;
}

export interface SelfCheckProgress {
  readonly environment: string | null;
  /** Scenarios whose check ended, of `total`. */
  readonly done: number;
  readonly total: number;
  /** Plan steps answered of all the steps listed so far; `null` while no run lists its steps. */
  readonly steps: { readonly done: number; readonly total: number } | null;
  readonly active: readonly ActiveCheck[];
}

/** One line per warning of the start of a check: the scenario and the backend's sentence. */
export function renderCheckWarnings(
  warnings: readonly SelfCheckWarning[],
  t: Translator,
): string[] {
  return warnings.map((warning) =>
    t('selfCheck.warning', { scenario: inline(warning.scenario), warning: inline(warning.text) }),
  );
}

export function renderSelfCheck(data: SelfCheckData, t: Translator): string {
  return [renderSelfCheckChain(data, t), ...renderCheckWarnings(data.warnings ?? [], t)].join('\n');
}

function phaseText(item: ActiveCheck, t: Translator): string {
  const round = String(item.round);
  if (item.phase === 'repairing' && item.round > 0)
    return t('selfCheck.phase.repairingRound', { round });
  if (item.phase === 'running' && item.round > 0) return t('selfCheck.phase.recheck', { round });
  return t(`selfCheck.phase.${item.phase}`);
}

/**
 * One line for the progress of the wait: the plan steps answered (else the scenarios that ended),
 * the scenarios that ended when there are several, the stage of each check that has not ended, and the header.
 */
export function renderSelfCheckProgress(progress: SelfCheckProgress, t: Translator): string {
  const counts = [
    ...(progress.steps === null
      ? []
      : [
          t('selfCheck.progress.steps', {
            done: String(progress.steps.done),
            total: String(progress.steps.total),
          }),
        ]),
    ...(progress.steps === null || progress.total > 1
      ? [
          t('selfCheck.progress.scenarios', {
            done: String(progress.done),
            total: String(progress.total),
          }),
        ]
      : []),
  ];
  const active = progress.active.map((item) => `${inline(item.name)}: ${phaseText(item, t)}`);
  // The header goes last: a client keeps the first 80 characters of the stage, and the steps and the stage
  // of each check are what moves.
  return [
    ...counts,
    ...(active.length === 0 ? [] : [active.join(', ')]),
    renderSelfCheckHeader(progress.environment, t),
  ].join(' · ');
}
