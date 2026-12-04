// The view of `functional_start_run` and of the lines of its consent card. Names of flows, test types
// and the environment, the address of the target (its origin only) and the reason a run failed are texts
// a person or the target wrote: they arrive masked and made one line. The cells and the requests of the
// run are never read; the counts are the backend's own.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';
import { inline } from '../primitives.js';

/** How many names a card lists before it counts the rest. */
export const NAMES_SHOWN = 10;

export interface StartRunFacts {
  /** The number of flows and the environment's name: the slots of the log entry. */
  readonly n: number;
  readonly env: string;
  readonly environment: {
    readonly id: string;
    readonly name: string;
    readonly protected: boolean;
    /** The origin of the environment's address; null when it does not parse. */
    readonly origin: string | null;
    /** A digest of the whole address, so that a change of it is a new card. */
    readonly address: string;
  };
  /** Each flow with a digest of its version and its last change (a flow edited after the card is a new card). */
  readonly flows: readonly { readonly id: string; readonly name: string; readonly fp: string }[];
  readonly types: {
    readonly ids: readonly string[];
    readonly count: number;
    readonly names: readonly string[];
  };
  readonly retry: { readonly id: string; readonly status: string; readonly flows: number } | null;
  readonly stop_on_first_failure: boolean;
}

export interface RunSummary {
  readonly total_flows: number;
  readonly completed_flows: number;
  readonly passed_flows: number;
  readonly failed_flows: number;
  readonly total_validations: number;
  readonly passed_validations: number;
  readonly failed_validations: number;
}

export interface StartRunData {
  readonly run_id: string;
  readonly status: string;
  readonly env: { readonly id: string; readonly name: string; readonly protected: boolean };
  readonly flows: {
    readonly count: number;
    readonly items: readonly { readonly id: string; readonly name: string }[];
  };
  readonly test_types: number;
  readonly retry_of: string | null;
  readonly stop_on_first_failure: boolean;
  /** The counts of the run, as the backend gives them. */
  readonly summary: RunSummary;
  /** Why the run failed, masked; null otherwise. */
  readonly error: string | null;
  /**
   * What the start answered about the run (a flow generated against another environment, a header or
   * auth pair the environment inherits from another origin, which the run does not send): the
   * backend's sentences, masked; absent when it said nothing.
   */
  readonly warnings?: readonly string[];
}

const listed = (names: readonly string[], total: number, t: Translator): string =>
  [
    names.map((name) => `"${name}"`).join(', '),
    ...(total > names.length
      ? [t('functional_start_run.card.more', { count: total - names.length })]
      : []),
  ].join(' ');

export function cardViewStartRun(facts: StartRunFacts, t: Translator): CardView {
  const { environment } = facts;
  return {
    title: t('functional_start_run.card.title', { n: facts.n, env: facts.env }),
    lines: [
      ...(environment.protected
        ? [t('functional_start_run.card.protected', { env: environment.name })]
        : []),
      environment.origin === null
        ? t('functional_start_run.card.env_unknown_origin', { env: environment.name })
        : t('functional_start_run.card.env', { env: environment.name, origin: environment.origin }),
      t('functional_start_run.card.flows', {
        n: facts.flows.length,
        names: listed(
          facts.flows.slice(0, NAMES_SHOWN).map((flow) => flow.name),
          facts.flows.length,
          t,
        ),
      }),
      t('functional_start_run.card.types', {
        n: facts.types.count,
        names: listed(facts.types.names.slice(0, NAMES_SHOWN), facts.types.count, t),
      }),
      t(`functional_start_run.card.stop.${facts.stop_on_first_failure ? 'yes' : 'no'}`),
      ...(facts.retry === null
        ? []
        : [
            t('functional_start_run.card.retry', {
              id: facts.retry.id,
              status: facts.retry.status,
              n: facts.retry.flows,
            }),
          ]),
    ],
    cost: t('functional_start_run.card.cost', { n: facts.flows.length, types: facts.types.count }),
    undo: t('functional_start_run.card.undo'),
  };
}

/** The line that says a run started: its id, where, and how many flows and test types. */
export function startedLine(
  data: Pick<StartRunData, 'run_id' | 'env' | 'flows' | 'test_types' | 'retry_of'>,
  t: Translator,
): string {
  const params = {
    id: data.run_id,
    env: data.env.name,
    flows: data.flows.count,
    types: data.test_types,
    old: data.retry_of ?? '',
  };
  return t(
    data.retry_of === null ? 'functional_start_run.started' : 'functional_start_run.started.retry',
    params,
  );
}

/** One line per warning of the start of the run. */
export function startWarningLines(warnings: readonly string[], t: Translator): string[] {
  return warnings.map((warning) => t('functional_start_run.warning', { warning: inline(warning) }));
}

export function renderStartRun(data: StartRunData, t: Translator): string {
  const { summary } = data;
  return [
    startedLine(data, t),
    ...startWarningLines(data.warnings ?? [], t),
    t('functional_start_run.finished', {
      status: data.status,
      passed: summary.passed_flows,
      failed: summary.failed_flows,
      total: summary.total_flows,
      vpassed: summary.passed_validations,
      vfailed: summary.failed_validations,
      vtotal: summary.total_validations,
    }),
    ...(data.error === null ? [] : [t('functional_start_run.reason', { error: data.error })]),
  ].join('\n');
}
