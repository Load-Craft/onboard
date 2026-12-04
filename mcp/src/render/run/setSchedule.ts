// The view of `run_set_schedule` and of the lines of its consent card. The saved run's name, its target
// address (origin only) and its cron expression are texts a person wrote: they arrive masked and made
// one line. The card shows what the saved run does and what the schedule will do to it; the next start
// is the backend's own, shown and never bound to the card.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';
import { minute } from '../traffic/time.js';
import { savedRunLines, type SavedRunShape } from './startSaved.js';

/** Facts a card shows and is not bound to. */
type Volatile = Readonly<Record<string, string | number | boolean | null>>;

export type ScheduleState = 'scheduled' | 'paused' | 'cleared';

/** What the card froze: the saved run, what the call asks for, and what the saved run holds now. */
export interface SetScheduleFacts extends SavedRunShape {
  /** The cron asked for (checked and normalized), or the current one when the call does not give it; '' when none. */
  readonly cron: string;
  /** The cron the call sets; null when it leaves it. */
  readonly sets_cron: string | null;
  /** The pause the call asks for; null when it leaves it. */
  readonly paused: boolean | null;
  /** The saved run's schedule now. */
  readonly current: {
    readonly cron: string | null;
    readonly enabled: boolean;
    readonly paused: boolean;
  };
  /** A digest of the nine fields the card is bound to. */
  readonly binding: string;
}

/** What an undo of the call would pass: the values the schedule had, as `cron "…"` and `paused …`. */
export interface UndoValues {
  readonly cron?: string;
  readonly paused?: boolean;
}

export interface SetScheduleData {
  /** The undo of the call (absent when nothing changed). */
  readonly undo?: UndoValues;
  readonly saved_run_id: string;
  readonly name: string;
  readonly cron: string | null;
  readonly schedule_enabled: boolean;
  readonly paused: boolean;
  readonly next_run_at: string | null;
  readonly state: ScheduleState;
}

export function cardViewSetSchedule(
  facts: SetScheduleFacts,
  t: Translator,
  volatile: Volatile,
): CardView {
  const { sets_cron: sets, current } = facts;
  const cronLine =
    sets !== null
      ? current.cron === null
        ? t('run_set_schedule.card.cron.first', { cron: sets })
        : t('run_set_schedule.card.cron.replaces', { cron: sets, previous: current.cron })
      : current.cron === null
        ? t('run_set_schedule.card.cron.none')
        : t('run_set_schedule.card.cron.kept', { cron: current.cron });
  const next = volatile['next_run_at'];
  return {
    title: t('run_set_schedule.card.title', { name: facts.name, cron: facts.cron }),
    lines: [
      ...savedRunLines(facts, t),
      cronLine,
      ...(sets !== null && facts.paused === null ? [t('run_set_schedule.card.enables')] : []),
      ...(facts.paused === null
        ? []
        : [t(`run_set_schedule.card.paused.${facts.paused ? 'yes' : 'no'}`)]),
      ...(typeof next === 'string' ? [t('run_set_schedule.card.next', { at: minute(next) })] : []),
    ],
    cost: t('run_set_schedule.card.cost'),
    undo: t('run_set_schedule.card.undo'),
  };
}

export function undoValuesText(undo: UndoValues): string {
  return [
    ...(undo.cron === undefined ? [] : [`cron "${undo.cron}"`]),
    ...(undo.paused === undefined ? [] : [`paused ${String(undo.paused)}`]),
  ].join(', ');
}

export function renderSetSchedule(data: SetScheduleData, t: Translator): string {
  const head =
    data.state === 'cleared'
      ? t('run_set_schedule.cleared', { name: data.name })
      : data.state === 'paused'
        ? t('run_set_schedule.paused', { name: data.name, cron: data.cron ?? '' })
        : data.next_run_at === null
          ? t('run_set_schedule.scheduled_unknown', { name: data.name, cron: data.cron ?? '' })
          : t('run_set_schedule.scheduled', {
              name: data.name,
              cron: data.cron ?? '',
              next: minute(data.next_run_at),
            });
  if (data.undo === undefined || undoValuesText(data.undo) === '') return head;
  // an undo that sets a cron or resumes asks again; one that clears or pauses does not
  const asks =
    (data.undo.cron !== undefined && data.undo.cron !== '') || data.undo.paused === false;
  return [
    head,
    t(asks ? 'run_set_schedule.undo.asks' : 'run_set_schedule.undo.plain', {
      values: undoValuesText(data.undo),
    }),
  ].join('\n');
}
