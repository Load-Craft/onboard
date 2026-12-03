// The view of `scenario_regenerate` and of the lines of its consent card. The names of the scenario, of
// its flow and of the environment, the address (origin only), the reason and the words of a failed
// self-check are texts a third party wrote: they arrive masked and made one line.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';
import { renderCheckWarnings, type SelfCheckWarning } from '../views/selfCheck.js';

/** What the card froze: the scenario, its source flow, the environment of the self-check, the reason. */
export interface RegenerateFacts {
  /** The scenario's name again, for the log entry's `{name}`. */
  readonly name: string;
  readonly scenario: { readonly id: string; readonly name: string; readonly version: number };
  readonly flow: {
    readonly id: string;
    readonly name: string;
    readonly version: number;
    /** The version of the flow the scenario was built from; null when unknown. */
    readonly built_from: number | null;
  };
  readonly env: {
    readonly name: string;
    readonly protected: boolean;
    readonly origin: string | null;
  };
  readonly change_reason: string | null;
}

export interface RegenerateSelfCheck {
  /** The status LoadCraft gives (`passed`, `passed_after_repair`, `failed`, `waiting_for_data`…). */
  readonly status: string;
  readonly passed: boolean;
  /** Requests of the last run that went through, and how many it made. */
  readonly requests_ok: number;
  readonly requests: number;
  /** The failing request and the words of the failure, masked. */
  readonly failed_request: string | null;
  readonly message: string | null;
}

export interface RegenerateData {
  readonly scenario_id: string;
  readonly name: string;
  readonly version_before: number;
  readonly version: number;
  readonly change_reason: string | null;
  /** Null while the self-check has not ended. */
  readonly self_check: RegenerateSelfCheck | null;
  /** What the start of the self-check said its run does not send; absent when it said nothing. */
  readonly self_check_warnings?: readonly SelfCheckWarning[];
  readonly env: { readonly name: string; readonly protected: boolean };
}

export function cardViewRegenerate(facts: RegenerateFacts, t: Translator): CardView {
  const { scenario, flow, env } = facts;
  return {
    title: t('scenario_regenerate.card.title', { name: scenario.name }),
    lines: [
      ...(env.protected ? [t('scenario_regenerate.card.protected', { env: env.name })] : []),
      t('scenario_regenerate.card.scenario', {
        name: scenario.name,
        version: String(scenario.version),
        flow: flow.name,
        flow_version: String(flow.version),
      }),
      t('scenario_regenerate.card.rewrites', { next: String(scenario.version + 1) }),
      ...(facts.change_reason === null
        ? []
        : [t('scenario_regenerate.card.reason', { reason: facts.change_reason })]),
      t(
        env.origin === null
          ? 'scenario_regenerate.card.check.noOrigin'
          : 'scenario_regenerate.card.check',
        { env: env.name, origin: env.origin ?? '' },
      ),
    ],
    cost: t('scenario_regenerate.card.cost'),
    undo: t('scenario_regenerate.card.undo', { version: String(scenario.version) }),
  };
}

/** `self-check` as the log and the head of the view say it: the status, with the requests that went through. */
export function selfCheckWords(check: RegenerateSelfCheck | null, t: Translator): string {
  if (check === null) return t('scenario_regenerate.check.pending');
  return t('scenario_regenerate.check.done', {
    status: check.status,
    ok: String(check.requests_ok),
    total: String(check.requests),
  });
}

export function renderRegenerate(data: RegenerateData, t: Translator): string {
  const lines = [
    t('scenario_regenerate.done', {
      name: data.name,
      before: String(data.version_before),
      version: String(data.version),
    }),
    t(
      data.self_check === null
        ? 'scenario_regenerate.check.line.pending'
        : 'scenario_regenerate.check.line',
      { check: selfCheckWords(data.self_check, t) },
    ),
  ];
  const { self_check: check } = data;
  if (check !== null && !check.passed) {
    if (check.failed_request !== null) {
      lines.push(t('scenario_regenerate.check.failed_request', { request: check.failed_request }));
    }
    if (check.message !== null) {
      lines.push(t('scenario_regenerate.check.message', { message: check.message }));
    }
  }
  lines.push(...renderCheckWarnings(data.self_check_warnings ?? [], t));
  lines.push(
    t('scenario_regenerate.undo', {
      version: String(data.version_before),
    }),
  );
  return lines.join('\n');
}
