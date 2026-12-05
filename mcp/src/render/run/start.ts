// The view of `run_start` and of the lines of its consent card. What the card shows is read from LoadCraft and the
// workspace before anything is asked: the target (and the address of the environment it will load), the environment
// with its protection and limits, the load AS IT WILL RUN (when the limits of the environment lower it, both the
// asked and the capped numbers), the thresholds, the data check and a run already under way. Names and addresses
// are texts a person wrote: they arrive masked and made one line. The result is the view of a finished run
// (`views/run.ts`), as before.

import type { Translator } from '../../context.js';
import type { SlaThreshold } from '../../api/executions.js';
import type { ClampNote, EnvironmentCaps } from '../../profiles/caps.js';
import type { Profile } from '../../profiles/presets.js';
import type { CardView } from '../consentCard.js';
import { inline, num } from '../primitives.js';
import { amount, capsText, shape, type RunDataSlot } from '../views/run.js';

/** What the card froze. `target` and `env` are also the slots of the log entry. */
export interface RunStartFacts {
  /** The name of the composition or scenario. */
  readonly target: string;
  readonly target_kind: 'composition' | 'scenario';
  /** The origin of the address of the environment (what the load goes to); null when it has none. */
  readonly origin: string | null;
  /** The name of the environment. */
  readonly env: string;
  readonly protected: boolean;
  readonly caps: EnvironmentCaps;
  /** Product name of the profile type. */
  readonly label: string;
  readonly requested: Profile;
  /** The load that will run, after the limits of the environment. */
  readonly effective: Profile;
  readonly clamped: boolean;
  readonly note?: ClampNote;
  readonly thresholds: readonly SlaThreshold[];
  readonly dataCheck: readonly RunDataSlot[];
  /** Seconds the load is planned for; null when the profile has no fixed length. */
  readonly planned_s: number | null;
  /** The handle of a run of this target and load that is under way (the yes joins it). */
  readonly running: string | null;
}

const hasCaps = (caps: EnvironmentCaps): boolean =>
  caps.maxVu !== undefined || caps.maxRps !== undefined;

function thresholdText(threshold: SlaThreshold, t: Translator): string {
  return threshold.type === 'responseTime'
    ? t('run_start.card.threshold.p95', { ms: num(threshold.max_ms, t.locale) })
    : t('run_start.card.threshold.errors', { percent: String(threshold.max_percent) });
}

export function cardViewRunStart(facts: RunStartFacts, t: Translator): CardView {
  const kind = t(`resolve.kind.${facts.target_kind}`);
  const target = inline(facts.target, 80);
  const env = inline(facts.env, 80);
  const protection = t(`run_start.card.protection.${facts.protected ? 'yes' : 'no'}`);
  const lines: string[] = [
    ...(facts.protected ? [t('run_start.card.protected', { environment: env })] : []),
    facts.origin === null
      ? t('run_start.card.target_unknown_origin', { kind, target })
      : t('run_start.card.target', { kind, target, origin: facts.origin }),
    hasCaps(facts.caps)
      ? t('run_start.card.environment.limits', {
          environment: env,
          protection,
          limits: capsText(facts.caps, t),
        })
      : t('run_start.card.environment.open', { environment: env, protection }),
    facts.clamped
      ? t('run_start.card.load.clamped', {
          label: facts.label,
          requested: amount(facts.requested, t),
          effective: amount(facts.effective, t),
          environment: env,
          limit: capsText(facts.caps, t),
          shape: shape(facts.effective, t),
        })
      : t('run_start.card.load', { label: facts.label, shape: shape(facts.effective, t) }),
    ...(facts.thresholds.length === 0
      ? [t('run_start.card.thresholds.none')]
      : [
          t('run_start.card.thresholds', {
            thresholds: facts.thresholds.map((threshold) => thresholdText(threshold, t)).join(', '),
          }),
        ]),
    facts.dataCheck.length === 0
      ? t('run_start.card.data.none')
      : t('run_start.card.data', {
          slots: facts.dataCheck
            .map((slot) =>
              slot.need === null
                ? inline(slot.slot, 60)
                : t('run_start.card.data.slot', {
                    slot: inline(slot.slot, 60),
                    have: num(slot.have ?? 0, t.locale),
                    need: num(slot.need, t.locale),
                  }),
            )
            .join(' · '),
        }),
    ...(facts.running === null ? [] : [t('run_start.card.running', { handle: facts.running })]),
  ];
  return {
    title: t('run_start.card.title', { target, env }),
    lines,
    cost: t('run_start.card.cost', {
      vusers: amount(facts.effective, t),
      duration:
        facts.planned_s === null
          ? t('run_start.card.duration.unknown')
          : t('run_start.card.duration', { minutes: String(Math.ceil(facts.planned_s / 60)) }),
    }),
    undo: t('run_start.card.undo'),
  };
}
