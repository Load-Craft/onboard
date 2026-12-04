// The cron expression of a saved run's schedule, checked before anything is sent: five fields (minute,
// hour, day of month, month, day of week), each a list of values, ranges and steps in the ranges cron
// allows (month and weekday names too). The backend accepts five or six fields and any tick; the
// plugin accepts five and refuses a schedule that ticks more often than every five minutes, because
// each tick of a saved run's schedule is a full load run on the target.

/** The shortest time between two runs of a schedule the plugin sets, in minutes. */
export const MIN_EVERY_MINUTES = 5;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

interface FieldSpec {
  readonly low: number;
  readonly high: number;
  readonly names?: readonly string[];
  /** The first name's number (months start at 1). */
  readonly nameBase?: number;
}

const FIELDS: readonly FieldSpec[] = [
  { low: 0, high: 59 },
  { low: 0, high: 23 },
  { low: 1, high: 31 },
  { low: 1, high: 12, names: MONTHS, nameBase: 1 },
  { low: 0, high: 7, names: WEEKDAYS, nameBase: 0 },
];

function valueOf(token: string, spec: FieldSpec): number | null {
  if (/^\d{1,2}$/u.test(token)) {
    const value = Number(token);
    return value >= spec.low && value <= spec.high ? value : null;
  }
  const at = spec.names?.indexOf(token.toLowerCase()) ?? -1;
  return at < 0 ? null : at + (spec.nameBase ?? 0);
}

/** The values a field names, or null when it is not a valid field. */
function expand(field: string, spec: FieldSpec): ReadonlySet<number> | null {
  const values = new Set<number>();
  for (const part of field.split(',')) {
    const [base = '', step, extra] = part.split('/');
    if (extra !== undefined || base === '') return null;
    let from: number | null;
    let to: number | null;
    if (base === '*') {
      from = spec.low;
      to = spec.high;
    } else if (base.includes('-')) {
      const [a = '', b = '', more] = base.split('-');
      if (more !== undefined) return null;
      from = valueOf(a, spec);
      to = valueOf(b, spec);
      if (from === null || to === null || from > to) return null;
    } else {
      from = valueOf(base, spec);
      // `a/n` runs from a to the end of the field
      to = step === undefined ? from : spec.high;
    }
    if (from === null || to === null) return null;
    let every = 1;
    if (step !== undefined) {
      if (!/^\d{1,3}$/u.test(step) || Number(step) < 1) return null;
      every = Number(step);
    }
    for (let value = from; value <= to; value += every) values.add(value);
  }
  return values;
}

export type CronCheck =
  | { readonly ok: true; readonly cron: string; readonly everyMinutes: number }
  | { readonly ok: false };

/**
 * Whether the text is a five-field cron expression, and the shortest time between two ticks of it
 * in minutes (the days, months and weekdays only remove ticks, so the count of the day's ticks
 * bounds it from below; a day with one tick is a day).
 */
export function checkCron(text: string): CronCheck {
  const fields = text.trim().split(/\s+/u);
  if (fields.length !== FIELDS.length) return { ok: false };
  const sets = fields.map((field, at) => expand(field, FIELDS[at] as FieldSpec));
  const [minutes, hours] = sets;
  if (sets.some((set) => set === null || set.size === 0) || !minutes || !hours)
    return { ok: false };
  const ticks = [...hours].flatMap((hour) => [...minutes].map((minute) => hour * 60 + minute));
  ticks.sort((a, b) => a - b);
  let shortest = 24 * 60;
  ticks.forEach((tick, at) => {
    const next = ticks[at + 1] ?? (ticks[0] ?? 0) + 24 * 60;
    if (next - tick > 0) shortest = Math.min(shortest, next - tick);
  });
  return { ok: true, cron: fields.join(' '), everyMinutes: shortest };
}
