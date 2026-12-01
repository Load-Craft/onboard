/**
 * The one door text goes through to reach the card component. `SafeText` can be made here and
 * nowhere else (a raw string is refused by type): the sieve puts the text on one line (`inline`:
 * breaks, escape sequences, control and bidi characters go), masks what looks like a credential and
 * whatever secret the caller registered, and cuts it to a length.
 *
 * A card kept as data (`$.state`) comes back through `reviveCard`, which runs every text of it
 * through the sieve again and refuses what is not a card, so a value written by hand, or by an older
 * version, is never trusted.
 */

import { inline, oneLine } from '../../../mcp/src/render/primitives.js';
import { maskText } from '../../../mcp/src/security/traceMask.js';
import { finite, isDict, list, str, type Dict } from '../view/tree.js';
import {
  kept,
  type ActionSpec,
  type BlockSpec,
  type ButtonRank,
  type ButtonSpec,
  type ButtonTone,
  type CardRole,
  type CardSpec,
  type Cell,
  type ChoiceItem,
  type Mark,
  type MetaSpec,
  type Num,
  type PaneTab,
  type Param,
  type SafeText,
  type TableColumn,
} from './types.js';

/** The longest a text of each kind may run; a longer one is cut with an ellipsis. */
export const LIMIT = {
  default: 200,
  title: 160,
  label: 60,
  part: 80,
  line: 600,
  rowLabel: 40,
  rowValue: 120,
  summary: 160,
  full: 1_500,
  reason: 160,
  ask: 800,
  value: 120,
  param: 120,
  short: 24,
  badge: 40,
  chip: 24,
  cell: 60,
  name: 40,
} as const;

/** Samples a chart keeps, and rows and cells of a block. */
const MAX_SERIES = 60;
const MAX_ROWS = 40;
/** A list to choose from keeps more rows than a table: it pages them. */
const MAX_CHOICE_ROWS = 100;
const MAX_CELLS = 8;

/**
 * The sentence every `ask` ends with: what Claude is asked is a question, never a consent. The same
 * words as the production card (mod/src/card/make.ts); mod/test/componentActions.spec.ts checks.
 */
export const NOT_CONSENT = 'It is a question, not consent to anything that writes or costs.';

/** Makes a `SafeText` of any string: one line, masked, cut to `max` characters. */
export interface Sieve {
  readonly text: (raw: string, max?: number) => SafeText;
}

// The one place a string becomes a SafeText: it has been through `oneLine`, the masks and `inline`.
const branded = (clean: string): SafeText => clean as SafeText;

/**
 * The sieve. `mask` is the caller's own masking (the registered secrets of a session, for example
 * `Masker.text`); it sees the text on one line and runs first. Then the shape mask of the server
 * (`maskText`: a credential after its name, a token, an address with a password) hides what no one
 * registered, so a text is masked here exactly as the server masks the text it hands the model.
 */
export function sieve(mask: (text: string) => string = (text) => text): Sieve {
  return {
    text: (raw, max = LIMIT.default) => branded(inline(maskText(mask(oneLine(raw))).text, max)),
  };
}

/** The sieve with no registered secrets: the shape mask of the server only. */
export const safe: Sieve['text'] = sieve().text;

// ---- a card that comes back from storage --------------------------------------------------

const ROLES: readonly CardRole[] = ['success', 'failure', 'warning', 'info', 'neutral'];
const TONES: readonly ButtonTone[] = ['primary', 'danger', 'neutral'];
const RANKS: readonly ButtonRank[] = ['primary', 'normal', 'closing'];
const MARKS: readonly Mark[] = ['ok', 'bad', 'unknown'];
const FORMATS: readonly Num['format'][] = ['rate', 'ms', 'pct', 'int', 'clock'];
const CUTS = ['never', 'middle'] as const;
const ATS = ['start', 'end', 'checked', 'reading'] as const;
const ALIGNS = ['left', 'right'] as const;
const PER_ROW = [1, 2, 3, 4] as const;
const TABS: readonly PaneTab[] = ['run', 'project', 'results', 'path'];

const KEY = /^[A-Za-z0-9:._-]{1,80}$/u;
const BUTTON_ID = /^[a-z][a-z0-9-]{0,39}$/u;
/** The name of a list to choose from. */
const LIST_ID = /^[a-z][a-z0-9-]{0,39}$/u;
/** The longest key of a row of a list (a name of a journey) and the most a list marks. */
const MAX_ROW_KEY = 200;
const MAX_MARKABLE = 200;
const COMMAND = /^[a-z][a-z0-9-]{0,39}$/u;
const FUNCTION = /^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9]*)*$/u;
const SHORTCUT = /^[0-9a-z]$/u;
const MAX_SNOOZE = 24 * 60;

const oneOf = <T extends string>(options: readonly T[], value: unknown): T | undefined =>
  options.find((option) => option === value);

function text(s: Sieve, value: unknown, max: number): SafeText | undefined {
  const raw = str(value);
  return raw === undefined ? undefined : s.text(raw, max);
}

function params(s: Sieve, value: unknown): Record<string, Param> | undefined {
  if (!isDict(value)) return undefined;
  const out: Record<string, Param> = {};
  for (const [name, item] of Object.entries(value)) {
    if (!/^[a-z][A-Za-z0-9]{0,39}$/u.test(name)) return undefined;
    if (typeof item === 'string') out[name] = s.text(item, LIMIT.param);
    else if (typeof item === 'boolean' || finite(item) !== undefined) out[name] = item as Param;
    else return undefined;
  }
  return out;
}

function action(s: Sieve, value: unknown): ActionSpec | undefined {
  const made = actionOf(s, value);
  return made !== undefined && isDict(value) && value['keepOpen'] === true ? kept(made) : made;
}

function actionOf(s: Sieve, value: unknown): ActionSpec | undefined {
  if (!isDict(value)) return undefined;
  switch (value['kind']) {
    case 'ask': {
      const ask = text(s, value['text'], LIMIT.ask);
      // A question for Claude that does not say it is one is not an `ask`.
      return ask === undefined || !ask.includes(NOT_CONSENT)
        ? undefined
        : { kind: 'ask', text: ask };
    }
    case 'pane': {
      const tab = oneOf(TABS, value['tab']);
      return tab === undefined ? undefined : { kind: 'pane', tab };
    }
    case 'command': {
      const name = str(value['name']);
      if (name === undefined || !COMMAND.test(name)) return undefined;
      const args = value['args'] === undefined ? undefined : text(s, value['args'], LIMIT.value);
      if (value['args'] !== undefined && args === undefined) return undefined;
      return args === undefined ? { kind: 'command', name } : { kind: 'command', name, args };
    }
    case 'copy': {
      const copy = text(s, value['value'], LIMIT.value);
      return copy === undefined ? undefined : { kind: 'copy', value: copy };
    }
    case 'expand':
      return { kind: 'expand' };
    case 'dismiss':
      return { kind: 'dismiss' };
    case 'snooze': {
      const minutes = finite(value['minutes']);
      return minutes !== undefined &&
        Number.isInteger(minutes) &&
        minutes >= 1 &&
        minutes <= MAX_SNOOZE
        ? { kind: 'snooze', minutes }
        : undefined;
    }
    case 'custom': {
      const name = str(value['name']);
      const plain = params(s, value['params']);
      return name !== undefined && FUNCTION.test(name) && plain !== undefined
        ? { kind: 'custom', name, params: plain }
        : undefined;
    }
    default:
      return undefined;
  }
}

function button(s: Sieve, value: unknown): ButtonSpec | undefined {
  if (!isDict(value)) return undefined;
  const id = str(value['id']);
  const label = text(s, value['label'], LIMIT.label);
  const act = action(s, value['action']);
  if (id === undefined || !BUTTON_ID.test(id) || label === undefined || act === undefined) {
    return undefined;
  }
  const tone = value['tone'] === undefined ? undefined : oneOf(TONES, value['tone']);
  if (value['tone'] !== undefined && tone === undefined) return undefined;
  const short = value['short'] === undefined ? undefined : text(s, value['short'], LIMIT.short);
  const rank = value['rank'] === undefined ? undefined : oneOf(RANKS, value['rank']);
  if (
    (value['short'] !== undefined && short === undefined) ||
    (value['rank'] !== undefined && rank === undefined)
  ) {
    return undefined;
  }
  const shortcut = value['shortcut'] === undefined ? undefined : str(value['shortcut']);
  if (value['shortcut'] !== undefined && (shortcut === undefined || !SHORTCUT.test(shortcut))) {
    return undefined;
  }
  let disabled: ButtonSpec['disabled'];
  if (value['disabled'] !== undefined) {
    const reason = isDict(value['disabled'])
      ? text(s, value['disabled']['reason'], LIMIT.reason)
      : undefined;
    if (reason === undefined) return undefined;
    disabled = { reason };
  }
  let requires: ButtonSpec['requires'];
  if (value['requires'] !== undefined) {
    const raw = value['requires'];
    const choice = isDict(raw) ? str(raw['choice']) : undefined;
    const need = isDict(raw) ? text(s, raw['need'], LIMIT.reason) : undefined;
    if (choice === undefined || !LIST_ID.test(choice) || need === undefined) return undefined;
    const exactly =
      isDict(raw) && raw['exactly'] !== undefined ? finite(raw['exactly']) : undefined;
    const needMore =
      isDict(raw) && raw['needMore'] !== undefined
        ? text(s, raw['needMore'], LIMIT.reason)
        : undefined;
    const needFewer =
      isDict(raw) && raw['needFewer'] !== undefined
        ? text(s, raw['needFewer'], LIMIT.reason)
        : undefined;
    if (
      (isDict(raw) &&
        raw['exactly'] !== undefined &&
        (exactly === undefined || !Number.isInteger(exactly) || exactly < 1 || exactly > 50)) ||
      (isDict(raw) && raw['needMore'] !== undefined && needMore === undefined) ||
      (isDict(raw) && raw['needFewer'] !== undefined && needFewer === undefined)
    ) {
      return undefined;
    }
    requires = {
      choice,
      need,
      ...(exactly === undefined ? {} : { exactly }),
      ...(needMore === undefined ? {} : { needMore }),
      ...(needFewer === undefined ? {} : { needFewer }),
    };
  }
  return {
    id,
    label,
    ...(short === undefined ? {} : { short }),
    ...(rank === undefined ? {} : { rank }),
    ...(tone === undefined ? {} : { tone }),
    ...(shortcut === undefined ? {} : { shortcut }),
    ...(disabled === undefined ? {} : { disabled }),
    ...(requires === undefined ? {} : { requires }),
    action: act,
  };
}

function numberOf(value: unknown): Num | undefined {
  if (!isDict(value)) return undefined;
  const format = oneOf(FORMATS, value['format']);
  const raw = value['value'];
  if (format === undefined || (raw !== null && finite(raw) === undefined)) return undefined;
  const mark = value['mark'] === undefined ? undefined : oneOf(MARKS, value['mark']);
  if (value['mark'] !== undefined && mark === undefined) return undefined;
  return {
    value: raw === null ? null : (raw as number),
    format,
    ...(value['approx'] === true ? { approx: true as const } : {}),
    ...(mark === undefined ? {} : { mark }),
  };
}

function cellOf(s: Sieve, value: unknown): Cell | undefined {
  if (typeof value === 'string') return s.text(value, LIMIT.cell);
  if (isDict(value) && value['sign'] !== undefined) {
    const sign = oneOf(MARKS, value['sign']);
    return sign === undefined ? undefined : { sign };
  }
  return numberOf(value);
}

function cells(s: Sieve, value: unknown): Cell[] | undefined {
  const out: Cell[] = [];
  for (const item of list(value).slice(0, MAX_CELLS)) {
    const made = cellOf(s, item);
    if (made === undefined) return undefined;
    out.push(made);
  }
  return out;
}

function block(s: Sieve, value: unknown): BlockSpec | undefined {
  if (!isDict(value)) return undefined;
  switch (value['kind']) {
    case 'line': {
      const line = text(s, value['text'], LIMIT.line);
      return line === undefined ? undefined : { kind: 'line', text: line };
    }
    case 'rows': {
      const rows: { label: SafeText; value: SafeText }[] = [];
      for (const item of list(value['rows'])) {
        const label = isDict(item) ? text(s, item['label'], LIMIT.rowLabel) : undefined;
        const cell = isDict(item) ? text(s, item['value'], LIMIT.rowValue) : undefined;
        if (label === undefined || cell === undefined) return undefined;
        rows.push({ label, value: cell });
      }
      return { kind: 'rows', rows };
    }
    case 'details': {
      const summary = text(s, value['summary'], LIMIT.summary);
      const full = text(s, value['full'], LIMIT.full);
      return summary === undefined || full === undefined
        ? undefined
        : { kind: 'details', summary, full };
    }
    case 'status': {
      const badge = text(s, value['badge'], LIMIT.badge);
      const tone = oneOf(ROLES, value['tone']);
      const note = value['note'] === undefined ? undefined : text(s, value['note'], LIMIT.line);
      const aside = value['aside'] === undefined ? undefined : text(s, value['aside'], LIMIT.part);
      const asideShort =
        value['asideShort'] === undefined ? undefined : text(s, value['asideShort'], LIMIT.part);
      if (
        badge === undefined ||
        tone === undefined ||
        (value['note'] !== undefined && note === undefined) ||
        (value['aside'] !== undefined && aside === undefined) ||
        (value['asideShort'] !== undefined && asideShort === undefined)
      ) {
        return undefined;
      }
      return {
        kind: 'status',
        badge,
        tone,
        ...(note === undefined ? {} : { note }),
        ...(aside === undefined ? {} : { aside }),
        ...(asideShort === undefined ? {} : { asideShort }),
      };
    }
    case 'stats': {
      const chips: { label: SafeText; short?: SafeText; value: Num }[] = [];
      for (const item of list(value['chips']).slice(0, MAX_CELLS)) {
        const label = isDict(item) ? text(s, item['label'], LIMIT.chip) : undefined;
        const short =
          isDict(item) && item['short'] !== undefined
            ? text(s, item['short'], LIMIT.chip)
            : undefined;
        const figure = isDict(item) ? numberOf(item['value']) : undefined;
        if (label === undefined || figure === undefined) return undefined;
        if (isDict(item) && item['short'] !== undefined && short === undefined) return undefined;
        chips.push({ label, ...(short === undefined ? {} : { short }), value: figure });
      }
      return { kind: 'stats', chips };
    }
    case 'grid': {
      const pairs: { label: SafeText; value: Num | SafeText }[] = [];
      for (const item of list(value['pairs']).slice(0, MAX_ROWS)) {
        const label = isDict(item) ? text(s, item['label'], LIMIT.rowLabel) : undefined;
        const raw = isDict(item) ? item['value'] : undefined;
        const cell = typeof raw === 'string' ? s.text(raw, LIMIT.rowValue) : numberOf(raw);
        if (label === undefined || cell === undefined) return undefined;
        pairs.push({ label, value: cell });
      }
      const perRow = value['perRow'];
      const fixed = PER_ROW.find((count) => count === perRow);
      return {
        kind: 'grid',
        pairs,
        ...(perRow === 'auto'
          ? { perRow: 'auto' as const }
          : fixed === undefined
            ? {}
            : { perRow: fixed }),
      };
    }
    case 'table': {
      const columns: TableColumn[] = [];
      for (const item of list(value['columns']).slice(0, MAX_CELLS)) {
        const align = isDict(item) ? oneOf(ALIGNS, item['align']) : undefined;
        const max = isDict(item) ? finite(item['max']) : undefined;
        const lead =
          isDict(item) && item['lead'] !== undefined
            ? text(s, item['lead'], LIMIT.chip)
            : undefined;
        if (
          align === undefined ||
          max === undefined ||
          (isDict(item) && item['lead'] !== undefined && lead === undefined)
        ) {
          return undefined;
        }
        columns.push({
          align,
          max: Math.min(40, Math.max(1, Math.floor(max))),
          ...(isDict(item) && item['dim'] === true ? { dim: true as const } : {}),
          ...(isDict(item) && item['fill'] === true ? { fill: true as const } : {}),
          ...(lead === undefined ? {} : { lead }),
        });
      }
      const rows: (readonly Cell[])[] = [];
      for (const item of list(value['rows']).slice(0, MAX_ROWS)) {
        const line = cells(s, item);
        if (line === undefined) return undefined;
        rows.push(line);
      }
      const more = value['more'] === undefined ? undefined : text(s, value['more'], LIMIT.part);
      if (value['more'] !== undefined && more === undefined) return undefined;
      return { kind: 'table', columns, rows, ...(more === undefined ? {} : { more }) };
    }
    case 'names': {
      const items: SafeText[] = [];
      for (const item of list(value['items']).slice(0, MAX_ROWS)) {
        const name = text(s, item, LIMIT.name);
        if (name === undefined) return undefined;
        items.push(name);
      }
      const more = finite(value['more']);
      return more === undefined || !Number.isInteger(more) || more < 0
        ? undefined
        : { kind: 'names', items, more };
    }
    case 'progress': {
      const right = text(s, value['right'], LIMIT.part);
      const fraction = value['fraction'] === undefined ? undefined : finite(value['fraction']);
      if (right === undefined || (value['fraction'] !== undefined && fraction === undefined)) {
        return undefined;
      }
      return { kind: 'progress', right, ...(fraction === undefined ? {} : { fraction }) };
    }
    case 'spark': {
      const series: number[] = [];
      for (const item of list(value['series']).slice(-MAX_SERIES)) {
        const sample = finite(item);
        if (sample === undefined) return undefined;
        series.push(sample);
      }
      const label = value['label'] === undefined ? undefined : text(s, value['label'], LIMIT.chip);
      const note = value['note'] === undefined ? undefined : text(s, value['note'], LIMIT.part);
      const link = value['link'] === undefined ? undefined : text(s, value['link'], LIMIT.part);
      if (
        (value['label'] !== undefined && label === undefined) ||
        (value['note'] !== undefined && note === undefined) ||
        (value['link'] !== undefined && link === undefined)
      ) {
        return undefined;
      }
      return {
        kind: 'spark',
        series,
        ...(label === undefined ? {} : { label }),
        ...(note === undefined ? {} : { note }),
        ...(link === undefined ? {} : { link }),
      };
    }
    case 'choice': {
      const items: ChoiceItem[] = [];
      for (const item of list(value['items']).slice(0, MAX_CHOICE_ROWS)) {
        const made = isDict(item) ? button(s, item['button']) : undefined;
        if (made === undefined || !isDict(item)) return undefined;
        const row = item['cells'] === undefined ? undefined : cells(s, item['cells']);
        const narrow =
          item['narrowCells'] === undefined ? undefined : cells(s, item['narrowCells']);
        const key = item['key'] === undefined ? undefined : str(item['key']);
        if (
          (item['cells'] !== undefined && row === undefined) ||
          (item['narrowCells'] !== undefined && narrow === undefined) ||
          (item['key'] !== undefined &&
            (key === undefined || key === '' || key.length > MAX_ROW_KEY || inline(key) !== key))
        ) {
          return undefined;
        }
        items.push({
          button: made,
          ...(key === undefined ? {} : { key }),
          ...(typeof item['checked'] === 'boolean' ? { checked: item['checked'] } : {}),
          ...(row === undefined ? {} : { cells: row }),
          ...(narrow === undefined ? {} : { narrowCells: narrow }),
        });
      }
      const id = value['id'] === undefined ? undefined : str(value['id']);
      const max = value['max'] === undefined ? undefined : finite(value['max']);
      const window = value['window'] === undefined ? undefined : finite(value['window']);
      const counter =
        value['counter'] === undefined ? undefined : text(s, value['counter'], LIMIT.line);
      const limitNote =
        value['limitNote'] === undefined ? undefined : text(s, value['limitNote'], LIMIT.reason);
      if (
        (value['id'] !== undefined && (id === undefined || !LIST_ID.test(id))) ||
        (value['max'] !== undefined &&
          (max === undefined || !Number.isInteger(max) || max < 1 || max > MAX_MARKABLE)) ||
        (value['window'] !== undefined &&
          (window === undefined ||
            !Number.isInteger(window) ||
            window < 1 ||
            window > MAX_MARKABLE)) ||
        (value['counter'] !== undefined && counter === undefined) ||
        (value['limitNote'] !== undefined && limitNote === undefined) ||
        // A list that is marked names every row it can mark.
        (id !== undefined && items.some((row) => row.key === undefined))
      ) {
        return undefined;
      }
      return {
        kind: 'choice',
        items,
        ...(id === undefined ? {} : { id }),
        ...(max === undefined ? {} : { max }),
        ...(window === undefined ? {} : { window }),
        ...(counter === undefined ? {} : { counter }),
        ...(limitNote === undefined ? {} : { limitNote }),
      };
    }
    default:
      return undefined;
  }
}

function meta(s: Sieve, value: unknown): MetaSpec | undefined | null {
  if (value === undefined) return undefined;
  if (!isDict(value)) return null;
  const strings = (raw: unknown): SafeText[] | null | undefined => {
    if (raw === undefined) return undefined;
    const out: SafeText[] = [];
    for (const item of list(raw)) {
      const part = text(s, item, LIMIT.part);
      if (part === undefined) return null;
      out.push(part);
    }
    return out;
  };
  const parts = strings(value['parts']);
  const context = strings(value['context']);
  if (parts === null || context === null) return null;
  const at = value['at'] === undefined ? undefined : finite(value['at']);
  const atLabel =
    value['atLabel'] === undefined ? undefined : ATS.find((item) => item === value['atLabel']);
  const count = value['count'] === undefined ? undefined : text(s, value['count'], LIMIT.part);
  const rawId = value['id'];
  const idText = isDict(rawId) ? text(s, rawId['text'], LIMIT.part) : undefined;
  const cut = isDict(rawId) ? CUTS.find((item) => item === rawId['cut']) : undefined;
  if (
    (value['at'] !== undefined && at === undefined) ||
    (value['atLabel'] !== undefined && atLabel === undefined) ||
    (value['count'] !== undefined && count === undefined) ||
    (rawId !== undefined && (idText === undefined || cut === undefined))
  ) {
    return null;
  }
  return {
    ...(parts === undefined ? {} : { parts }),
    ...(context === undefined ? {} : { context }),
    ...(value['protectedEnv'] === true ? { protectedEnv: true } : {}),
    ...(idText === undefined || cut === undefined ? {} : { id: { text: idText, cut } }),
    ...(at === undefined ? {} : { at }),
    ...(atLabel === undefined ? {} : { atLabel }),
    ...(count === undefined ? {} : { count }),
  };
}

/**
 * A card from what storage hands back. `undefined` when the value is not a card (no key, a role or
 * an action that does not exist, two buttons with one id); otherwise the card, every text of it
 * through the sieve and nothing but the known fields kept.
 */
export function reviveCard(value: unknown, s: Sieve = sieve()): CardSpec | undefined {
  if (!isDict(value)) return undefined;
  const dict: Dict = value;
  const key = str(dict['key']);
  const role = oneOf(ROLES, dict['role']);
  if (key === undefined || !KEY.test(key) || role === undefined) return undefined;
  const title = dict['title'] === undefined ? undefined : text(s, dict['title'], LIMIT.title);
  if (dict['title'] !== undefined && title === undefined) return undefined;
  const glance = dict['glance'] === undefined ? undefined : text(s, dict['glance'], LIMIT.part);
  if (dict['glance'] !== undefined && glance === undefined) return undefined;
  const head = meta(s, dict['meta']);
  if (head === null) return undefined;

  const body: BlockSpec[] = [];
  for (const item of list(dict['body'])) {
    const made = block(s, item);
    if (made === undefined) return undefined;
    body.push(made);
  }
  const buttons: ButtonSpec[] = [];
  for (const item of list(dict['buttons'])) {
    const made = button(s, item);
    if (made === undefined || buttons.some((other) => other.id === made.id)) return undefined;
    buttons.push(made);
  }
  const priority = dict['priority'] === undefined ? undefined : finite(dict['priority']);
  const expiresAt = dict['expiresAt'] === undefined ? undefined : finite(dict['expiresAt']);
  if (
    (dict['priority'] !== undefined && priority === undefined) ||
    (dict['expiresAt'] !== undefined && expiresAt === undefined)
  ) {
    return undefined;
  }
  return {
    key,
    role,
    ...(title === undefined ? {} : { title }),
    ...(glance === undefined ? {} : { glance }),
    ...(head === undefined ? {} : { meta: head }),
    body,
    buttons,
    ...(priority === undefined ? {} : { priority }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
    ...(dict['pinned'] === true ? { pinned: true } : {}),
  };
}
