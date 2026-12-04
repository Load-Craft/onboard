// The view of `run_start_saved` and of the lines of its consent card. What the card shows is read
// from the saved run, its environment and its target: the names, the address of the target (its origin
// only), the environment's protection and limits, the load as stored, and a schedule that also starts
// the run. Names and the address are texts a person wrote: they arrive masked and made one line. The
// feeder bindings are never shown: the card holds only a digest of them.

import type { Translator } from '../../context.js';
import type { Profile } from '../../profiles/presets.js';
import type { CardView } from '../consentCard.js';
import { capsText, renderRunDone, shape, type RunDoneData } from '../views/run.js';

export interface SavedRunCaps {
  readonly maxVu?: number;
  readonly maxRps?: number;
}

/** What the card froze: the saved run, where it goes, with what load, and whether a run is under way. */
export interface StartSavedFacts {
  readonly saved_run_id: string;
  readonly name: string;
  readonly target: { readonly kind: 'composition' | 'scenario'; readonly name: string };
  /** The origin of the saved target address; null when it has none or it does not parse. */
  readonly origin: string | null;
  readonly environment: {
    readonly name: string;
    readonly protected: boolean;
    readonly caps: SavedRunCaps;
  };
  /** Product name of the profile type, and the profile as stored (sent as it is). */
  readonly label: string;
  readonly profile: Profile;
  /** The cron expression, masked, and whether the schedule is on, paused or off; null without one. */
  readonly schedule: { readonly cron: string; readonly state: 'on' | 'paused' | 'off' } | null;
  /** The handle of a run of this saved run's target and load that is under way (the yes joins it). */
  readonly running: string | null;
  /** A digest of the nine fields the card is bound to (target, environment, address, load, schedule, bindings). */
  readonly binding: string;
}

/** The data of the result: what `run_start` returns, plus the saved run. */
export interface StartSavedData extends RunDoneData {
  readonly saved_run: { readonly id: string; readonly name: string };
  /** The run (its id) and how it ended; the slots of the log entry. */
  readonly run_id: string;
  readonly status: string;
}

const hasCaps = (caps: SavedRunCaps): boolean =>
  caps.maxVu !== undefined || caps.maxRps !== undefined;

/** What a card says of the saved run itself: its name, target, environment, limits and load. */
export type SavedRunShape = Pick<
  StartSavedFacts,
  'saved_run_id' | 'name' | 'target' | 'origin' | 'environment' | 'label' | 'profile'
>;

export function savedRunLines(facts: SavedRunShape, t: Translator): string[] {
  const { environment } = facts;
  const protection = t(`run_start_saved.card.protection.${environment.protected ? 'yes' : 'no'}`);
  const kind = t(`resolve.kind.${facts.target.kind}`);
  return [
    t('run_start_saved.card.saved', { name: facts.name, id: facts.saved_run_id }),
    facts.origin === null
      ? t('run_start_saved.card.target_unknown_origin', { kind, target: facts.target.name })
      : t('run_start_saved.card.target', {
          kind,
          target: facts.target.name,
          origin: facts.origin,
        }),
    hasCaps(environment.caps)
      ? t('run_start_saved.card.environment.limits', {
          environment: environment.name,
          protection,
          limits: capsText(environment.caps, t),
        })
      : t('run_start_saved.card.environment.open', { environment: environment.name, protection }),
    t('run_start_saved.card.load', { label: facts.label, shape: shape(facts.profile, t) }),
    ...(hasCaps(environment.caps) ? [t('run_start_saved.card.within')] : []),
  ];
}

export function cardViewStartSaved(facts: StartSavedFacts, t: Translator): CardView {
  return {
    title: t('run_start_saved.card.title', { name: facts.name }),
    lines: [
      ...savedRunLines(facts, t),
      ...(facts.schedule === null
        ? []
        : [
            t(`run_start_saved.card.schedule.${facts.schedule.state}`, {
              cron: facts.schedule.cron,
            }),
          ]),
      ...(facts.running === null
        ? []
        : [t('run_start_saved.card.running', { handle: facts.running })]),
    ],
    cost: t('run_start_saved.card.cost'),
    undo: t('run_start_saved.card.undo'),
  };
}

/** The limits as a refusal says them: `limits 100 users / 20 new/s`, or that there are none. */
export function limitsSentence(caps: SavedRunCaps, t: Translator): string {
  return hasCaps(caps)
    ? t('run_start_saved.limits.some', { limits: capsText(caps, t) })
    : t('run_start_saved.limits.none');
}

export function renderStartSaved(data: StartSavedData, t: Translator): string {
  return [t('run_start_saved.result', { name: data.saved_run.name }), renderRunDone(data, t)].join(
    '\n',
  );
}
