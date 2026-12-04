/**
 * The rows the next panel lists, as plain data: a key, a label and what to say about it. No wording
 * (the panel's dictionary turns `mark` and `detail` into text) and no list component. Pure, with no `$`;
 * nothing imports it yet (see facts.ts).
 */

import type { FlowFact, RunRow, StepFact } from './facts.js';

export interface Row {
  /** The key of the entry: the number of a step, the name of a flow, the handle of a run. */
  readonly key: string;
  readonly label: string;
  /** Short facts to show next to the label, in order. */
  readonly detail?: readonly string[];
  /** A code the panel words: `pause`, `other`, `oldDocs`, or the verdict of a run. */
  readonly mark?: string;
}

/** The date of a run as `2026-11-22 10:00`, with `UTC` when the time says so. */
export function whenOf(when: string): string {
  const day = when.slice(0, 10);
  const time = when.slice(11, 16);
  return `${day} ${time}${when.endsWith('Z') ? ' UTC' : ''}`;
}

export function stepRows(steps: readonly StepFact[]): Row[] {
  return steps.map((step) => {
    const request = step.kind === 'request' && step.method !== undefined && step.path !== undefined;
    const label = request
      ? `${step.num} ${step.method ?? ''} ${step.path ?? ''}`
      : `${step.num} ${step.name}`;
    return {
      key: step.num,
      label,
      ...(request && step.name !== '' ? { detail: [step.name] } : {}),
      ...(step.kind === 'request' ? {} : { mark: step.kind }),
    };
  });
}

export function flowRows(flows: readonly FlowFact[]): Row[] {
  return flows.map((flow) => ({
    key: flow.name,
    label: flow.name,
    detail: [String(flow.steps)],
    ...(flow.oldDocs ? { mark: 'oldDocs' } : {}),
  }));
}

export function runRows(runs: readonly RunRow[]): Row[] {
  return runs.map((run) => ({
    key: run.handle,
    label: run.target === '' ? run.handle : run.target,
    detail: [...(run.when === undefined ? [] : [whenOf(run.when)]), run.handle],
    ...(run.verdict === undefined ? {} : { mark: run.verdict }),
  }));
}
