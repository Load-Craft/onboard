/**
 * How the card writes what it is told as data: a number in the form of its kind (the same fixed
 * decimals and thousands separator in every row of a column), a time as it fits the room, a text cut
 * in the middle. Pure functions of their arguments; the primitives of the server views do the
 * formatting, so the card and the tools of the plugin write one number one way.
 */

import {
  clock,
  decimal,
  inline,
  num,
  percent,
  visibleWidth,
} from '../../../mcp/src/render/primitives.js';
import type { Mark, Num } from './types.js';

type Locale = 'pl' | 'en';

/** What stands where a value is missing. */
export const MISSING = '—';

/** The sign of a threshold: met, not met, unknown. */
export const MARK_GLYPH: Readonly<Record<Mark, string>> = { ok: '✓', bad: '✗', unknown: '?' };

/** `1 284`, `42,5`, `412 ms`, `12,4 s`, `0,6%`, `<0,1%`, `1,2 mln`, `6:40`; `≈` before an approximation; `—` for no value. */
export function formatNum(value: Num, locale: Locale): string {
  const raw = value.value;
  if (raw === null || !Number.isFinite(raw)) return MISSING;
  let body: string;
  switch (value.format) {
    case 'rate':
      body = raw === 0 ? '0' : raw >= 100 ? num(raw, locale) : decimal(raw, 1, locale);
      break;
    case 'ms':
      body = raw >= 10_000 ? `${decimal(raw / 1000, 1, locale)} s` : `${num(raw, locale)} ms`;
      break;
    case 'pct':
      body =
        raw === 0
          ? '0%'
          : raw > 0 && raw < 0.1
            ? `<${percent(0.1, 1, locale)}`
            : percent(raw, 1, locale);
      break;
    case 'int':
      body =
        raw >= 1_000_000
          ? `${decimal(raw / 1_000_000, 1, locale)} ${locale === 'pl' ? 'mln' : 'M'}`
          : num(raw, locale);
      break;
    case 'clock':
      body = clock(raw);
      break;
  }
  return value.approx === true ? `≈${body}` : body;
}

/**
 * `content` cut in the middle to `room` columns: the start of it, `…`, and the last nine characters
 * (`:` and eight of the identifier), so that two operations of one kind stay told apart.
 */
export function middle(content: string, room: number): string {
  if (visibleWidth(content) <= room) return content;
  const chars = [...content];
  const tail = chars.slice(-9).join('');
  const headRoom = room - 1 - visibleWidth(tail);
  if (headRoom < 1) return inline(content, Math.max(1, room));
  return `${chars.slice(0, headRoom).join('')}…${tail}`;
}

/** `content` cut at the end to `room` columns, the last of them `…`. */
export const fit = (content: string, room: number): string => inline(content, Math.max(1, room));
