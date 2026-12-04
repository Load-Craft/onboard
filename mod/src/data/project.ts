/**
 * What the next panel keeps of the project between two reads, as pure functions of the stored data
 * (`ProjectData`), with no `$`, no clock and no exception. Nothing imports it yet: there is no atom that
 * holds it and no read that feeds it (see facts.ts).
 */

import { isTerminal, type OperationSnapshot } from '../view/status.js';
import {
  projectFacts,
  reportFacts,
  safeHref,
  type FlowFact,
  type Loaded,
  type OutlineFacts,
  type ProjectFacts,
  type ReportFacts,
  type RunRow,
  type TestFailure,
} from './facts.js';
import type { SelfCheckFacts } from './selfCheck.js';

/** What the panel keeps beside the session state. */
export interface ProjectData {
  /** The last reading of the operation in progress. */
  readonly snapshot?: OperationSnapshot;
  /** The live preview of a test, from the result that started it. */
  readonly preview?: { readonly handle: string; readonly href: string };
  readonly project?: ProjectFacts;
  /** The last test that failed, until another test starts. */
  readonly failure?: TestFailure;
  readonly report?: ReportFacts;
  /** The flows of the project, the test runs and the steps of the flow open (data/lists.ts). */
  readonly flows?: Loaded<FlowFact>;
  readonly runs?: Loaded<RunRow>;
  readonly outline?: OutlineFacts;
  /** The newest self-check view the server wrote (data/selfCheck.ts), kept until a newer one comes. */
  readonly selfCheck?: SelfCheckFacts;
  /** The last read of the view failed; the view drawn is the one before. */
  readonly selfCheckFailed?: true;
}

export const EMPTY_PROJECT: ProjectData = {};

export const sameJson = (left: unknown, right: unknown): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

/**
 * The data after a reading of the operation in progress (`undefined`: none is). A reading of an
 * operation that is over clears the numbers.
 */
export function withSnapshot(
  data: ProjectData,
  snapshot: OperationSnapshot | undefined,
): ProjectData {
  const { snapshot: old, failure, ...rest } = data;
  const kept = failure === undefined ? {} : { failure };
  if (snapshot === undefined) return old === undefined ? data : { ...rest, ...kept };
  if (isTerminal(snapshot)) {
    // The end of a test that failed is kept apart from the numbers: the panel says why it failed.
    const failed =
      snapshot.kind === 'test_run' &&
      (snapshot.phase === 'failed' || snapshot.phase === 'abandoned');
    const next: TestFailure | undefined = failed
      ? {
          operation: snapshot.operation,
          ...(snapshot.reason === undefined ? {} : { reason: snapshot.reason }),
        }
      : undefined;
    if (old === undefined && sameJson(failure, next)) return data;
    return { ...rest, ...(next === undefined ? {} : { failure: next }) };
  }
  // A test that runs again takes back the failure of the one before.
  if (snapshot.kind === 'test_run') {
    return sameJson(old, snapshot) && failure === undefined ? data : { ...rest, snapshot };
  }
  return sameJson(old, snapshot) ? data : { ...rest, ...kept, snapshot };
}

export function withProject(data: ProjectData, answer: unknown): ProjectData {
  const project = projectFacts(answer);
  return project === undefined || sameJson(data.project, project) ? data : { ...data, project };
}

export function withReport(
  data: ProjectData,
  answer: unknown,
  href: string | undefined,
): ProjectData {
  const report = reportFacts(answer, href);
  return report === undefined || sameJson(data.report, report) ? data : { ...data, report };
}

export function withPreview(data: ProjectData, handle: string, href: string): ProjectData {
  const link = safeHref(href);
  if (link === undefined || (data.preview?.handle === handle && data.preview.href === link)) {
    return data;
  }
  return { ...data, preview: { handle, href: link } };
}
