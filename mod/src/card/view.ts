/**
 * The card component as a tree: a pure function of the card and the context (no `$`, no clock, no
 * exception). The full form is a framed column laid out in zones that stand in the same order on
 * every card, a zone with nothing to say having no row:
 *
 * - N, the title row: the role icon and the title on the left, the time (or a count) on the right;
 * - K, the context row: target and environment on the left, the handle (or the pages) on the right;
 * - a rule;
 * - the blocks: the status (a badge and a sentence), the data (chips, a grid, a table, names, a bar,
 *   a chart, a list to choose from), details with their "more";
 * - the footer: the buttons (the main one first, the closing one last, what does not fit behind
 *   "More…"), the queue counter or the reason the main button is off on the right.
 *
 * Every two-sided row is a `Box` row that shares its width (`justifyContent: 'space-between'`), a
 * column of a grid is a `Box` of a fixed `width` and a number is pushed to its edge with
 * `justifyContent: 'flex-end'`: nothing is aligned with spaces, so the card lines up in a font that
 * is not monospaced too. The cuts are still made here (each text comes out as wide as its room), so
 * that the result is the same on every surface and a test reads it as text (`layout.ts`); the
 * `flexShrink` and `wrap` of the engine stay as the net underneath.
 *
 * The compact form is one row: icon, title, "more". The rule is a row of `─`: a `Box` has no border
 * text, and a row of `─` is drawn the same on the terminal, the desktop app and VS Code.
 */

import { sparkline, visibleWidth, wrap } from '../../../mcp/src/render/primitives.js';
import { text, type TreeText } from '../view/tree.js';
import {
  choiceOf,
  clampPage,
  liveMarks,
  pagesOf,
  rowsOnPage,
  whyRequires,
  windowOf,
} from './choice.js';
import { fit, formatNum, MARK_GLYPH, middle } from './format.js';
import { LIMIT, safe } from './safe.js';
import { cardTexts } from './texts.js';
import {
  BUILTIN,
  pageId,
  ROLE_COLOUR,
  ROLE_ICON,
  type BlockSpec,
  type ButtonRank,
  type ButtonSpec,
  type CardSpec,
  type Cell,
  type ChoiceBlock,
  type ChoiceItem,
  type ComponentBox,
  type ComponentBoxProps,
  type ComponentButton,
  type ComponentNode,
  type Mark,
  type MetaSpec,
  type Num,
  type RenderContext,
  tierOf,
} from './types.js';

export const RULE = '─';

/** Frame (2 columns) and padding (2). */
const CHROME = 4;
/** Between two buttons in a row, and between a label and its value. */
const GAP = 1;
/** `[ ` and ` ]` around the label of a button. */
const BRACKETS = 4;
/** Rows of one line of text at most, and of the open details. */
const MAX_LINE_ROWS = 2;
const MAX_DETAIL_ROWS = 4;
const MIN_ROOM = 8;
/** The icon and the space after it. */
const ICON = 2;
/** The widest an id of an operation is drawn (`scenario_gen…:7c1e9a40`). */
const ID_MAX = 22;
/** The least of the name of the target that is worth a row shared with a handle. */
const MIN_TARGET = 6;
/** The widest a label and a value of a grid are. */
const MAX_LABEL = 10;
const MAX_VALUE = 12;
/** From this many columns inside (a card of 60) the buttons of the footer take one row; under it two. */
const ONE_ROW_FROM = 56;

/** Buttons that change the state of the deck: a card in the conversation is a record and has none. */
const STATEFUL: ReadonlySet<string> = new Set(['expand', 'dismiss', 'snooze']);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Texts = ReturnType<typeof cardTexts>;
type Locale = RenderContext['locale'];

// ---- boxes and texts ------------------------------------------------------------------------

const box = (
  props: Partial<ComponentBoxProps>,
  children: readonly ComponentNode[],
): ComponentBox => ({
  type: 'Box',
  props: { flexDirection: 'row', ...props },
  children,
});

const row = (children: readonly ComponentNode[], gap = GAP): ComponentBox =>
  box({ columnGap: gap }, children);

/** A row of `room` columns: `left` gives way (its text is cut), `right` does not. */
function spread(
  room: number,
  left: ComponentNode | undefined,
  right: ComponentNode | undefined,
): ComponentBox {
  const children: ComponentNode[] = [
    box({ flexShrink: 1, minWidth: 0 }, left === undefined ? [] : [left]),
  ];
  if (right !== undefined) children.push(box({ flexShrink: 0 }, [right]));
  return box({ justifyContent: 'space-between', width: room }, children);
}

/** A cell of `width` columns whose content is pushed to the start or to the end. */
const cell = (width: number, content: ComponentNode | undefined, end = false): ComponentBox =>
  box(
    { width, ...(end ? { justifyContent: 'flex-end' as const } : {}) },
    content === undefined ? [] : [content],
  );

const dim = (content: string): TreeText => text(content, { dimColor: true, wrap: 'truncate-end' });
const plain = (content: string): TreeText => text(content, { wrap: 'truncate-end' });
const number = (content: string): TreeText => text(content, { tabular: true });

const widthOfLabel = (label: string): number => visibleWidth(label) + BRACKETS;

/** `content` as lines of at most `room` columns, at most `rows` of them, the last cut with `…`. */
function wrapped(content: string, room: number, rows: number): string[] {
  const lines = wrap(content, room);
  if (lines.length <= rows) return lines;
  return [...lines.slice(0, rows - 1), fit(lines.slice(rows - 1).join(' '), room)];
}

// ---- time -------------------------------------------------------------------------------------

/** The span as a short phrase of the language (`7 min`, `2 godz.`); under a minute nothing, or seconds when asked. */
function span(t: Texts, ms: number, seconds: boolean): string | undefined {
  const elapsed = Math.max(0, ms);
  if (seconds && elapsed < MINUTE)
    return t('card.ui.span.seconds', { count: Math.floor(elapsed / 1000) });
  if (elapsed < MINUTE) return undefined;
  if (elapsed < HOUR) return t('card.ui.span.minutes', { count: Math.floor(elapsed / MINUTE) });
  if (elapsed < DAY) return t('card.ui.span.hours', { count: Math.floor(elapsed / HOUR) });
  return t('card.ui.span.days', { count: Math.floor(elapsed / DAY) });
}

function ago(t: Texts, ms: number): string {
  const elapsed = Math.max(0, ms);
  if (elapsed < MINUTE) return t('card.ui.ago.now');
  if (elapsed < HOUR) return t('card.ui.ago.minutes', { count: Math.floor(elapsed / MINUTE) });
  if (elapsed < DAY) return t('card.ui.ago.hours', { count: Math.floor(elapsed / HOUR) });
  return t('card.ui.ago.days', { count: Math.floor(elapsed / DAY) });
}

/** What the right of the title row may say, the longest form first (`start 7 min temu`, `7 min temu`, `7 min`). */
function whenForms(t: Texts, meta: MetaSpec, now: number): string[] {
  if (meta.count !== undefined) return [meta.count];
  if (meta.at === undefined) return [];
  const ms = now - meta.at;
  if (meta.atLabel === 'reading') {
    const reading = span(t, ms, true);
    return reading === undefined
      ? [t('card.ui.ago.now')]
      : [t('card.ui.at.reading', { span: reading }), reading];
  }
  const since = ago(t, ms);
  const named =
    meta.atLabel === undefined ? undefined : t(`card.ui.at.${meta.atLabel}`, { ago: since });
  const bare = span(t, ms, false);
  return [...new Set([named, since, bare].flatMap((form) => (form === undefined ? [] : [form])))];
}

// ---- the title row and the context row -----------------------------------------------------------

function titleRow(
  t: Texts,
  card: CardSpec,
  heading: string,
  room: number,
  now: number,
): ComponentNode {
  const icon = ROLE_ICON[card.role];
  const full = heading === '' ? icon : `${icon} ${heading}`;
  const forms = card.meta === undefined ? [] : whenForms(t, card.meta, now);
  // The longest form of the time that leaves the whole title; else the shortest, and the title gives way.
  const chosen =
    forms.find((form) => visibleWidth(full) + GAP + visibleWidth(form) <= room) ?? forms.at(-1);
  const left = (limit: number): TreeText =>
    text(heading === '' ? icon : `${icon} ${fit(heading, limit - ICON)}`, {
      bold: true,
      color: ROLE_COLOUR[card.role],
      wrap: 'truncate-end',
    });
  if (chosen === undefined) return spread(room, left(room), undefined);
  return spread(room, left(room - visibleWidth(chosen) - GAP), text(chosen, { dimColor: true }));
}

/** The left of the context row: the target (cut first), then the environment with its mark, whole. */
function contextText(
  t: Texts,
  meta: MetaSpec,
  room: number,
): { readonly line: string; readonly cut: boolean; readonly target: string } {
  const [target = '', ...rest] = meta.context ?? meta.parts ?? [];
  const tail = (mark: string | undefined): string =>
    rest
      .map((part, index) =>
        index === rest.length - 1 && mark !== undefined ? `${part} ${mark}` : part,
      )
      .join(' · ');
  const warn = meta.protectedEnv === true && rest.length > 0;
  // The word after the mark goes first, then the name of the target is cut.
  const marks = warn ? [`⚠ ${t('card.ui.env.protected')}`, '⚠'] : [undefined];
  for (const mark of marks) {
    const whole = [target, tail(mark)].filter((part) => part !== '').join(' · ');
    if (visibleWidth(whole) <= room) return { line: whole, cut: false, target };
  }
  const after = rest.length === 0 ? '' : ` · ${tail(marks.at(-1))}`;
  const shown = fit(target, Math.max(1, room - visibleWidth(after)));
  return { line: `${shown}${after}`, cut: true, target: shown };
}

/** The rows under the title: the context and the handle, and what else of the project waits. */
function contextRows(
  t: Texts,
  meta: MetaSpec | undefined,
  room: number,
  waiting: number,
): ComponentNode[] {
  const rows = meta === undefined ? [] : contextLine(t, meta, room);
  return waiting > 0
    ? [
        ...rows,
        spread(room, dim(fit(t('card.attention.more', { count: waiting }), room)), undefined),
      ]
    : rows;
}

function contextLine(t: Texts, meta: MetaSpec, room: number): ComponentNode[] {
  const parts = meta.context ?? meta.parts ?? [];
  const handle =
    meta.id === undefined
      ? undefined
      : meta.id.cut === 'middle'
        ? middle(meta.id.text, Math.min(room, ID_MAX))
        : fit(meta.id.text, room);
  if (parts.length === 0 && handle === undefined) return [];
  if (handle === undefined) return [spread(room, dim(contextText(t, meta, room).line), undefined)];
  if (parts.length === 0) return [spread(room, undefined, dim(handle))];
  // The handle is whole and the name of the target gives way; when it would have to give way too
  // far, the handle has a row of its own.
  const beside = contextText(t, meta, room - visibleWidth(handle) - 2);
  if (!beside.cut || visibleWidth(beside.target) >= MIN_TARGET + 1) {
    return [spread(room, dim(beside.line), dim(handle))];
  }
  return [
    spread(room, dim(contextText(t, meta, room).line), undefined),
    spread(room, undefined, dim(handle)),
  ];
}

// ---- blocks ---------------------------------------------------------------------------------------

/** How many pairs of a grid stand in a row at this width. */
export function pairsPerRow(width: number): number {
  const tier = tierOf(width);
  if (tier === 'wide') return 4;
  if (tier === 'standard') return 3;
  return width >= 40 ? 2 : 1;
}

/** How many columns of names there are at this width. */
function nameColumns(width: number): number {
  const tier = tierOf(width);
  if (tier === 'wide') return 4;
  if (tier === 'standard') return 3;
  return tier === 'narrow' ? 2 : 1;
}

/** From the standard tier up a card has room for wide gaps, lead words and the long forms. */
const roomy = (width: number): boolean => {
  const tier = tierOf(width);
  return tier === 'standard' || tier === 'wide';
};

const gapOf = (width: number): number => (roomy(width) ? 3 : 2);

const isNum = (value: Cell | string): value is Num =>
  typeof value === 'object' && 'format' in value;

function cellText(value: Cell, locale: Locale): string {
  if (typeof value === 'string') return value;
  if ('sign' in value) return MARK_GLYPH[value.sign];
  return formatNum(value, locale);
}

function markNode(mark: Mark): TreeText {
  const colour = mark === 'ok' ? 'success' : mark === 'bad' ? 'error' : undefined;
  return text(MARK_GLYPH[mark], colour === undefined ? {} : { color: colour });
}

/** The least of the sentence of a status that is worth a row shared with its aside. */
const MIN_NOTE = 12;

function statusBlock(block: Extract<BlockSpec, { kind: 'status' }>, room: number): ComponentNode[] {
  const badge =
    block.badge === ''
      ? []
      : [
          text(` ${block.badge} `, {
            inverse: true,
            color: ROLE_COLOUR[block.tone],
          }),
        ];
  const badgeWidth = block.badge === '' ? 0 : visibleWidth(block.badge) + 2 + GAP;
  const noteMin = block.note === undefined ? 0 : MIN_NOTE;
  // The aside is the long form when it leaves the sentence its room, else the short one, else a row of its own.
  const asides = [block.aside, block.asideShort].flatMap((item) =>
    item === undefined ? [] : [item],
  );
  const beside = asides.find((item) => badgeWidth + noteMin + GAP + visibleWidth(item) <= room);
  const asideWidth = beside === undefined ? 0 : visibleWidth(beside) + GAP;
  const noteRoom = room - badgeWidth - asideWidth;
  const note = block.note === undefined || noteRoom < 4 ? [] : [plain(fit(block.note, noteRoom))];
  const lead = spread(
    room,
    row([...badge, ...note]),
    beside === undefined ? undefined : plain(beside),
  );
  const own = beside === undefined ? asides.at(-1) : undefined;
  return own === undefined ? [lead] : [lead, spread(room, undefined, plain(fit(own, room)))];
}

const MIN_SPACE = 2;

function statsBlock(
  block: Extract<BlockSpec, { kind: 'stats' }>,
  room: number,
  locale: Locale,
): ComponentNode[] {
  const make = (useShort: boolean): { width: number; drawn: ComponentNode }[] =>
    block.chips.map((chip) => {
      const label = useShort ? (chip.short ?? chip.label) : chip.label;
      const value = formatNum(chip.value, locale);
      return {
        width: visibleWidth(label) + GAP + visibleWidth(value),
        drawn: row([dim(label), number(value)]),
      };
    });
  const fits = (items: readonly { width: number }[]): boolean =>
    items.reduce((sum, item) => sum + item.width, 0) + MIN_SPACE * Math.max(0, items.length - 1) <=
    room;
  let items = make(false);
  if (!fits(items)) items = make(true);
  const rows: (typeof items)[] = [];
  let current: typeof items = [];
  for (const item of items) {
    if (current.length > 0 && !fits([...current, item])) {
      rows.push(current);
      current = [];
    }
    current.push(item);
  }
  if (current.length > 0) rows.push(current);
  return rows.map((line) =>
    box(
      { justifyContent: 'space-between', width: room, flexWrap: 'wrap' },
      line.map((item) => item.drawn),
    ),
  );
}

function gridBlock(
  pairs: Extract<BlockSpec, { kind: 'grid' }>['pairs'],
  perRowSpec: 'auto' | 1 | 2 | 3 | 4 | undefined,
  width: number,
  room: number,
  locale: Locale,
): ComponentNode[] {
  const gap = gapOf(width);
  const formatted = pairs.map((pair) => ({
    label: fit(pair.label, MAX_LABEL),
    value: fit(isNum(pair.value) ? formatNum(pair.value, locale) : pair.value, MAX_VALUE),
    mark: isNum(pair.value) ? pair.value.mark : undefined,
  }));
  const wanted =
    perRowSpec === undefined || perRowSpec === 'auto' ? pairsPerRow(width) : perRowSpec;
  for (let perRow = Math.min(wanted, Math.max(1, pairs.length)); perRow >= 1; perRow -= 1) {
    const columns = Array.from({ length: perRow }, (_, index) => {
      const own = formatted.filter((_item, at) => at % perRow === index);
      return {
        label: Math.max(0, ...own.map((item) => visibleWidth(item.label))),
        value: Math.max(0, ...own.map((item) => visibleWidth(item.value))),
        marked: own.some((item) => item.mark !== undefined),
      };
    });
    const sizes = columns.map(
      (column) => column.label + GAP + column.value + (column.marked ? GAP + 1 : 0),
    );
    const total = sizes.reduce((sum, size) => sum + size, 0) + gap * (perRow - 1);
    if (total > room && perRow > 1) continue;
    const lines: ComponentNode[] = [];
    for (let start = 0; start < formatted.length; start += perRow) {
      const cells = formatted.slice(start, start + perRow).map((item, index) => {
        const column = columns[index];
        if (column === undefined) return cell(0, undefined);
        const parts: ComponentNode[] = [
          cell(column.label, dim(item.label)),
          cell(column.value, number(item.value), true),
        ];
        if (column.marked) {
          parts.push(cell(1, item.mark === undefined ? undefined : markNode(item.mark)));
        }
        return box({ width: sizes[index] ?? 0, columnGap: GAP }, parts);
      });
      lines.push(box({ columnGap: gap }, cells));
    }
    return lines;
  }
  return [];
}

function tableBlock(
  block: Extract<BlockSpec, { kind: 'table' }>,
  width: number,
  room: number,
  locale: Locale,
): ComponentNode[] {
  const gap = gapOf(width);
  const withLead = roomy(width);
  const leadOf = (index: number): string | undefined =>
    withLead ? block.columns[index]?.lead : undefined;
  const texts = block.rows.map((line) => line.map((value) => cellText(value, locale)));
  const sizes = block.columns.map((column, index) => {
    const lead = leadOf(index);
    const prefix = lead === undefined ? 0 : visibleWidth(lead) + GAP;
    const widest = Math.max(0, ...texts.map((line) => visibleWidth(line[index] ?? '')));
    return Math.min(column.max, widest) + prefix;
  });
  // A column that is too wide gives way, the first one on the left first.
  const spare = (): number =>
    room - sizes.reduce((sum, size) => sum + size, 0) - gap * Math.max(0, sizes.length - 1);
  for (let index = 0; index < sizes.length && spare() < 0; index += 1) {
    if (block.columns[index]?.align === 'left') {
      sizes[index] = Math.max(MIN_TARGET, (sizes[index] ?? 0) + spare());
    }
  }
  const filling = block.columns.findIndex((column) => column.fill === true);
  if (filling >= 0) sizes[filling] = (sizes[filling] ?? 0) + Math.max(0, spare());
  const lines = block.rows.map((line, rowIndex) => {
    const cells = block.columns.map((column, index) => {
      const size = sizes[index] ?? 0;
      const lead = leadOf(index);
      const inner = size - (lead === undefined ? 0 : visibleWidth(lead) + GAP);
      const shown = fit(texts[rowIndex]?.[index] ?? '', Math.max(1, inner));
      const value = line[index];
      let piece: ComponentNode;
      if (value !== undefined && typeof value === 'object' && 'sign' in value) {
        piece = markNode(value.sign);
      } else if (column.dim === true) piece = dim(shown);
      else piece = typeof value === 'object' ? number(shown) : plain(shown);
      return cell(
        size,
        lead === undefined ? piece : row([dim(lead), piece]),
        column.align === 'right',
      );
    });
    return box({ columnGap: gap }, cells);
  });
  const last = lines.at(-1);
  if (block.more === undefined || last === undefined) return lines;
  // "and 1 more" stands at the right of the last row when it fits there, else under it.
  const used = sizes.reduce((sum, size) => sum + size, 0) + gap * Math.max(0, sizes.length - 1);
  if (used + GAP + visibleWidth(block.more) <= room) {
    return [...lines.slice(0, -1), spread(room, last, dim(block.more))];
  }
  return [...lines, spread(room, undefined, dim(block.more))];
}

function namesBlock(
  block: Extract<BlockSpec, { kind: 'names' }>,
  width: number,
  room: number,
  t: Texts,
): ComponentNode[] {
  const columns = nameColumns(width);
  const columnWidth = Math.floor((room - GAP * (columns - 1)) / columns);
  const capacity = columns * (columns === 1 ? 3 : 2);
  let items = [...block.items];
  let more = block.more;
  if (items.length + (more > 0 ? 1 : 0) > capacity) {
    // What does not fit is counted; the tag takes the place of the last name that would not fit.
    const keep = capacity - 1;
    more += items.length - keep;
    items = items.slice(0, keep);
  }
  const tag = more > 0 ? t('card.ui.names.more', { count: more }) : undefined;
  const names = items.map((name) => fit(name, columnWidth));
  const cells: ComponentNode[] = names.map((name) => cell(columnWidth, plain(name)));
  if (tag !== undefined) {
    const last = names.at(-1);
    if (last !== undefined && visibleWidth(last) + GAP + visibleWidth(tag) <= columnWidth) {
      cells[cells.length - 1] = spread(columnWidth, plain(last), dim(tag));
    } else {
      cells.push(cell(columnWidth, dim(fit(tag, columnWidth))));
    }
  }
  const lines: ComponentNode[] = [];
  for (let start = 0; start < cells.length; start += columns) {
    lines.push(box({ columnGap: GAP }, cells.slice(start, start + columns)));
  }
  return lines;
}

function progressBlock(
  block: Extract<BlockSpec, { kind: 'progress' }>,
  width: number,
  room: number,
  now: number,
): ComponentNode {
  const fraction =
    block.fraction === undefined || !Number.isFinite(block.fraction)
      ? undefined
      : Math.min(1, Math.max(0, block.fraction));
  const percent = fraction === undefined ? undefined : `${String(Math.round(fraction * 100))}%`;
  const right = fit(block.right, Math.max(1, room - 12));
  const tailGap = roomy(width) ? 2 : 1;
  const tailWidth =
    visibleWidth(right) + (percent === undefined ? 0 : visibleWidth(percent) + tailGap);
  const barWidth = Math.max(4, room - tailWidth - GAP);
  let bar: string;
  if (fraction === undefined) {
    // A moving piece: the frame comes from `now`, so the drawing stays a function of its arguments.
    const piece = Math.min(3, barWidth);
    const at = Math.floor(now / 400) % (barWidth - piece + 1);
    bar = `${'░'.repeat(at)}${'▓'.repeat(piece)}${'░'.repeat(barWidth - piece - at)}`;
  } else {
    const filled = Math.round(fraction * barWidth);
    bar = `${'█'.repeat(filled)}${'░'.repeat(barWidth - filled)}`;
  }
  const tail = row(
    [
      ...(percent === undefined ? [] : [text(percent, { bold: true, tabular: true })]),
      plain(right),
    ],
    tailGap,
  );
  return spread(room, text(bar), tail);
}

function sparkBlock(
  block: Extract<BlockSpec, { kind: 'spark' }>,
  width: number,
  room: number,
): ComponentNode[] {
  const series = block.series.slice(roomy(width) ? -24 : -16);
  const chart = series.length < 2 ? undefined : sparkline(series);
  // The label of the chart is the first thing to go; the top of the chart stays.
  const label = tierOf(width) === 'wide' ? block.label : undefined;
  const parts = [label, chart, block.note].flatMap((part) => (part === undefined ? [] : [part]));
  const leftWidth =
    parts.reduce((sum, part) => sum + visibleWidth(part), 0) + 2 * Math.max(0, parts.length - 1);
  const link = block.link === undefined ? undefined : text(block.link, { underline: true });
  const linkWidth = block.link === undefined ? 0 : visibleWidth(block.link);
  const rows: ComponentNode[] = [];
  if (!roomy(width)) {
    const left = row(
      [label, chart].flatMap((part) => (part === undefined ? [] : [text(part)])),
      GAP,
    );
    if (chart !== undefined || block.note !== undefined) {
      rows.push(spread(room, left, block.note === undefined ? undefined : dim(block.note)));
    }
    if (link !== undefined) rows.push(spread(room, link, undefined));
    return rows;
  }
  const left = row(
    parts.map((part) => (part === block.note ? dim(part) : text(part))),
    2,
  );
  if (link !== undefined && leftWidth + 2 + linkWidth <= room) return [spread(room, left, link)];
  if (parts.length > 0) rows.push(spread(room, left, undefined));
  if (link !== undefined) rows.push(spread(room, undefined, link));
  return rows;
}

// ---- buttons ----------------------------------------------------------------------------------------

const rankOf = (spec: ButtonSpec): ButtonRank =>
  spec.rank ??
  (spec.tone === 'primary'
    ? 'primary'
    : spec.action.kind === 'dismiss' || spec.action.kind === 'snooze'
      ? 'closing'
      : 'normal');

/** The buttons in the order of the footer: the main ones, the rest as given, the closing ones. */
const ordered = (specs: readonly ButtonSpec[]): ButtonSpec[] => [
  ...specs.filter((spec) => rankOf(spec) === 'primary'),
  ...specs.filter((spec) => rankOf(spec) === 'normal'),
  ...specs.filter((spec) => rankOf(spec) === 'closing'),
];

interface ButtonView {
  readonly context: RenderContext;
  readonly keyOf: (id: string) => string;
  readonly room: number;
}

interface Item {
  readonly width: number;
  readonly drawn: ComponentNode;
}

function buttonNode(spec: ButtonSpec, useShort: boolean, view: ButtonView, prefix = ''): Item {
  const { context } = view;
  const busy = context.busy.includes(spec.id);
  const hotkey =
    spec.shortcut !== undefined && context.surface !== 'vscode' ? spec.shortcut : undefined;
  // A disabled button carries a mark besides its dim colour, so it reads without colour too.
  const off = spec.disabled === undefined ? '' : ' ⊘';
  const word = `${prefix}${useShort && spec.short !== undefined ? spec.short : spec.label}`;
  const named = (hotkey === undefined ? word : `${word} (${hotkey})`) + off;
  const label = busy
    ? `${fit(named, view.room - BRACKETS - 2)} …`
    : fit(named, view.room - BRACKETS);
  // While one button of a card runs the others wait: they are dim too.
  const inert = context.chosen !== undefined || context.busy.length > 0;
  const node: ComponentButton = {
    type: 'Button',
    key: view.keyOf(spec.id),
    label,
    id: spec.id,
    plain: false,
    ...(hotkey === undefined ? {} : { hotkey }),
    ...(spec.disabled !== undefined || busy || inert ? { dimColor: true as const } : {}),
    ...(busy ? { busy: true as const } : {}),
    ...(spec.tone === undefined || spec.tone === 'neutral' ? {} : { tone: spec.tone }),
  };
  return { width: widthOfLabel(label), drawn: node };
}

/** The rows of a list that are drawn: the page of a marked list, with the marks as `☑`/`☐`; every row of a plain one. */
function shownRows(block: ChoiceBlock, context: RenderContext): readonly ChoiceItem[] {
  if (block.id === undefined) return block.items;
  const marked = new Set(liveMarks(block, context.marks?.[block.id]));
  return rowsOnPage(block, context.width, context.pages?.[block.id] ?? 0).map((item) => ({
    ...item,
    checked: item.key !== undefined && marked.has(item.key),
  }));
}

/** The text of the line over a marked list: how many are marked of how many, and the limit. */
function counterText(block: ChoiceBlock, context: RenderContext): string | undefined {
  if (block.id === undefined || block.counter === undefined) return undefined;
  const marked = liveMarks(block, context.marks?.[block.id]).length;
  return block.counter
    .replace('{marked}', String(marked))
    .replace('{total}', String(block.items.length))
    .replace('{limit}', String(block.max ?? block.items.length));
}

/** `‹ 1–5 z 9 ›` for a list that has more than one page; `undefined` for a list that has one. */
function pagerNode(
  block: ChoiceBlock,
  context: RenderContext,
  keyOf: (id: string) => string,
  t: Texts,
): Item | undefined {
  if (block.id === undefined || pagesOf(block, context.width) < 2) return undefined;
  const page = clampPage(block, context.width, context.pages?.[block.id] ?? 0);
  const size = windowOf(block, context.width);
  const from = page * size + 1;
  const to = Math.min(block.items.length, from + size - 1);
  const arrow = (by: -1 | 1, label: string, off: boolean): ComponentButton => ({
    type: 'Button',
    key: keyOf(pageId(block.id ?? '', by)),
    label,
    id: pageId(block.id ?? '', by),
    plain: true,
    ...(off ? { dimColor: true as const } : {}),
  });
  const middle = t('card.ui.pager', { from, to, total: block.items.length });
  return {
    width: 1 + GAP + visibleWidth(middle) + GAP + 1,
    drawn: row([
      arrow(-1, '‹', page === 0),
      plain(middle),
      arrow(1, '›', page === pagesOf(block, context.width) - 1),
    ]),
  };
}

/** The counter on the left and the pager on the right of one row when they fit, else a row each. */
function counterRows(
  block: ChoiceBlock,
  context: RenderContext,
  keyOf: (id: string) => string,
  room: number,
  t: Texts,
): ComponentNode[] {
  const line = counterText(block, context);
  const pager = pagerNode(block, context, keyOf, t);
  if (line === undefined) return pager === undefined ? [] : [pager.drawn];
  if (pager === undefined) return [plain(fit(line, room))];
  return visibleWidth(line) + GAP + pager.width <= room
    ? [spread(room, plain(line), pager.drawn)]
    : [plain(fit(line, room)), pager.drawn];
}

function choiceBlock(
  block: ChoiceBlock,
  view: ButtonView,
  width: number,
  room: number,
  locale: Locale,
): ComponentNode[] {
  const rows = shownRows(block, view.context);
  const gap = gapOf(width);
  const labelOf = (item: ChoiceItem): string =>
    `${item.checked === undefined ? '' : item.checked ? '☑ ' : '☐ '}${item.button.label}`;
  const natural = Math.max(0, ...rows.map((item) => widthOfLabel(labelOf(item))));
  const shownFor = (item: ChoiceItem, narrow: boolean): readonly Cell[] =>
    (narrow ? (item.narrowCells ?? item.cells?.slice(-1)) : item.cells) ?? [];
  const widthWith = (narrow: boolean): number => {
    const cols = rows.map((item) =>
      shownFor(item, narrow).map((value) => visibleWidth(cellText(value, locale))),
    );
    const sizes = Array.from(
      { length: Math.max(0, ...cols.map((line) => line.length)) },
      (_, index) => Math.max(0, ...cols.map((line) => line[index] ?? 0)),
    );
    return natural + sizes.reduce((sum, size) => sum + size + gap, 0);
  };
  // The full cells while they leave the button its whole label, else those of a narrow card.
  const narrow = !roomy(width) || widthWith(false) > room;
  const entries = rows.map((item) => {
    const cells = shownFor(item, narrow);
    return {
      item,
      prefix: item.checked === undefined ? '' : item.checked ? '☑ ' : '☐ ',
      values: cells,
      shown: cells.map((value) => cellText(value, locale)),
    };
  });
  const columns = Math.max(0, ...entries.map((entry) => entry.shown.length));
  const sizes = Array.from({ length: columns }, (_, index) =>
    Math.max(0, ...entries.map((entry) => visibleWidth(entry.shown[index] ?? ''))),
  );
  const cellsWidth = sizes.reduce((sum, size) => sum + size + gap, 0);
  const buttons = entries.map((entry) =>
    buttonNode(
      entry.item.button,
      false,
      { ...view, room: Math.max(12, room - cellsWidth) },
      entry.prefix,
    ),
  );
  const buttonWidth = Math.max(0, ...buttons.map((entry) => entry.width));
  // The last column takes what is left and is pushed to the right edge; the others keep their width.
  const lastWidth =
    room - buttonWidth - sizes.slice(0, -1).reduce((sum, size) => sum + size, 0) - gap * columns;
  const drawn = entries.map((entry, index) => {
    const parts: ComponentNode[] = [cell(buttonWidth, buttons[index]?.drawn)];
    entry.shown.forEach((shown, at) => {
      const last = at === columns - 1;
      const value = entry.values[at];
      const node = value !== undefined && isNum(value) ? number(shown) : plain(shown);
      parts.push(
        cell(
          last ? Math.max(sizes[at] ?? 0, lastWidth) : (sizes[at] ?? 0),
          node,
          last || isNum(value ?? ''),
        ),
      );
    });
    return box({ columnGap: gap, width: room }, parts);
  });
  return [...counterRows(block, view.context, view.keyOf, room, cardTexts(locale)), ...drawn];
}

/** The counter of the queue: `‹ 1/3 ✗ ›` with the arrows, `1/3 ✗` without. */
function counter(context: RenderContext, keyOf: (id: string) => string, arrows: boolean): Item {
  const urgent =
    context.position.urgent === undefined ? '' : ` ${ROLE_ICON[context.position.urgent]}`;
  const label = `${String(context.position.index + 1)}/${String(context.position.total)}${urgent}`;
  if (!arrows) return { width: visibleWidth(label), drawn: text(label) };
  return {
    width: 1 + GAP + visibleWidth(label) + GAP + 1,
    drawn: row([
      {
        type: 'Button',
        key: keyOf(BUILTIN.prev),
        label: '‹',
        id: BUILTIN.prev,
        plain: true,
      },
      text(label),
      {
        type: 'Button',
        key: keyOf(BUILTIN.next),
        label: '›',
        id: BUILTIN.next,
        plain: true,
      },
    ]),
  };
}

/** The items packed into rows of at most `room` columns; `reserve` columns of the last row stay for the right side. */
function packed(items: readonly Item[], room: number, reserve: number): Item[][] {
  const rows: Item[][] = [];
  let used = 0;
  for (const item of items) {
    const last = rows.at(-1);
    if (last === undefined || used + GAP + item.width > room) {
      rows.push([item]);
      used = item.width;
    } else {
      last.push(item);
      used += GAP + item.width;
    }
  }
  // The right side stands in the last row; when it does not fit there it has a row of its own.
  if (reserve > 0 && (rows.length === 0 || used + GAP + reserve > room)) rows.push([]);
  return rows;
}

const usedBy = (items: readonly Item[]): number =>
  items.reduce((sum, item) => sum + item.width, 0) + GAP * Math.max(0, items.length - 1);

function footerRows(
  shown: readonly ButtonSpec[],
  view: ButtonView,
  open: boolean,
  queued: boolean,
): ComponentNode[] {
  const { context, room } = view;
  const t = cardTexts(context.locale);
  const specs = ordered(shown);
  const primary = specs.filter((spec) => rankOf(spec) === 'primary');
  const normals = specs.filter((spec) => rankOf(spec) === 'normal');
  const closing = specs.filter((spec) => rankOf(spec) === 'closing');
  const limit = context.place === 'chat' ? Number.POSITIVE_INFINITY : room >= ONE_ROW_FROM ? 1 : 2;
  // Why the main button is off: it stands right in the footer, not in a row of its own.
  const reason = primary[0]?.disabled?.reason;
  const toggle = (label: string): Item => {
    const word = fit(label, room - BRACKETS);
    return {
      width: widthOfLabel(word),
      drawn: {
        type: 'Button',
        key: view.keyOf('@overflow'),
        label: word,
        id: BUILTIN.more,
        plain: false,
      },
    };
  };

  const attempt = (
    kept: readonly ButtonSpec[],
    hidden: readonly ButtonSpec[],
    useShort: boolean,
    arrows: boolean,
  ): { rows: ComponentNode[]; fits: boolean; alone: boolean } => {
    const items: Item[] = [
      ...primary.map((spec) => buttonNode(spec, useShort, view)),
      ...kept.map((spec) => buttonNode(spec, useShort, view)),
      ...(hidden.length > 0 ? [toggle(open ? t('card.ui.less') : t('card.ui.footer.more'))] : []),
      ...closing.map((spec) => buttonNode(spec, useShort, view)),
    ];
    const side = queued ? counter(context, view.keyOf, arrows) : undefined;
    const lines = packed(items, room, side === undefined ? 0 : side.width);
    const built: ComponentNode[] = lines.map((line, index) => {
      const nodes = row(line.map((item) => item.drawn));
      if (index < lines.length - 1) return nodes;
      const free = room - usedBy(line) - (side === undefined ? 0 : side.width + 2 * GAP) - 2 * GAP;
      const why =
        reason !== undefined && reason !== '' && visibleWidth(reason) <= free ? [dim(reason)] : [];
      const right = [...why, ...(side === undefined ? [] : [side.drawn])];
      return spread(room, nodes, right.length === 0 ? undefined : row(right, 2));
    });
    if (open && hidden.length > 0) {
      const rest = packed(
        hidden.map((spec) => buttonNode(spec, false, view)),
        room,
        0,
      );
      built.push(...rest.map((line) => row(line.map((item) => item.drawn))));
    }
    return {
      rows: built,
      fits: lines.length <= limit,
      // The counter has a row to itself: the buttons filled the row before it.
      alone: side !== undefined && lines.at(-1)?.length === 0 && lines.length > 1,
    };
  };

  if (limit === Number.POSITIVE_INFINITY) return attempt(normals, [], false, true).rows;
  // Collapse in the order of the design: the labels get short, the buttons go behind "More…" from
  // the end of the list (never the main one, never the closing one), then the arrows of the counter.
  // The counter shares a row with buttons (a row of its own only when nothing else works).
  for (const alone of [false, true]) {
    for (const arrows of queued ? [true, false] : [true]) {
      for (let drop = 0; drop <= normals.length; drop += 1) {
        const kept = normals.slice(0, normals.length - drop);
        const hidden = normals.slice(normals.length - drop);
        for (const useShort of [false, true]) {
          const made = attempt(kept, hidden, useShort, arrows);
          if (made.fits && (alone || !made.alone)) return made.rows;
        }
      }
    }
  }
  return attempt([], normals, false, false).rows;
}

function buttonsIn(node: ComponentNode): ComponentButton[] {
  if (node.type === 'Button') return [node];
  if (node.type === 'Box') return node.children.flatMap(buttonsIn);
  return [];
}

/**
 * The ring of the site starts on one button of the card: `preferred` (the main action), else the
 * first one drawn. Of several in one site the first drawn wins, so only one is marked.
 */
function withRing(tree: ComponentBox, preferred: string | undefined): ComponentBox {
  const all = buttonsIn(tree);
  const target = (all.find((item) => item.id === preferred) ?? all[0])?.key;
  if (target === undefined) return tree;
  const mark = (node: ComponentNode): ComponentNode => {
    if (node.type === 'Button') {
      return node.key === target ? { ...node, autoFocus: true as const } : node;
    }
    if (node.type === 'Box') return { ...node, children: node.children.map(mark) };
    return node;
  };
  return { ...tree, children: tree.children.map(mark) };
}

// ---- the compact form -------------------------------------------------------------------------------

/** The text a compact card reads: its title, else its first line, else the summary of its details. */
function headline(card: CardSpec, room: number): string {
  if (card.title !== undefined) {
    if (card.glance === undefined) return card.title;
    // The glance is what the row is for: a long title gives way to it, not the other way round.
    return `${fit(card.title, Math.max(1, room - visibleWidth(card.glance) - 1))} ${card.glance}`;
  }
  for (const block of card.body) {
    if (block.kind === 'line') return block.text;
    if (block.kind === 'details') return block.summary;
    if (block.kind === 'status') return block.badge;
    if (block.kind === 'rows' && block.rows[0] !== undefined) {
      return `${block.rows[0].label}: ${block.rows[0].value}`;
    }
  }
  return '';
}

function compactTree(card: CardSpec, context: RenderContext): ComponentBox {
  const t = cardTexts(context.locale);
  const label = t('card.ui.more');
  const position =
    context.position.total > 1
      ? ` ${String(context.position.index + 1)}/${String(context.position.total)}`
      : '';
  const room = Math.max(MIN_ROOM, context.width - widthOfLabel(label) - GAP);
  const line = `${ROLE_ICON[card.role]} ${fit(headline(card, room - ICON - visibleWidth(position)), room - ICON - visibleWidth(position))}${position}`;
  const more: ComponentButton = {
    type: 'Button',
    key: `component-${context.scope === undefined ? '' : `${context.scope}:`}${BUILTIN.more}`,
    label,
    id: BUILTIN.more,
    plain: false,
    ...(context.autoFocus ? { autoFocus: true as const } : {}),
  };
  // The button stands at the right edge, so that the buttons of a list of cards form one column.
  return spread(
    context.width,
    text(line, {
      bold: true,
      color: ROLE_COLOUR[card.role],
      wrap: 'truncate-end',
    }),
    more,
  );
}

// ---- the card ------------------------------------------------------------------------------------------

export function componentTree(card: CardSpec, context: RenderContext): ComponentBox {
  if (context.compact) return compactTree(card, context);
  const t = cardTexts(context.locale);
  const room = Math.max(MIN_ROOM, context.width - CHROME);
  const colour = ROLE_COLOUR[card.role];
  const inConversation = context.place === 'chat';
  const open = context.expanded || inConversation;
  const scope = context.scope === undefined ? '' : `${context.scope}:`;
  const keyOf = (id: string): string => `component-${scope}${id}`;
  const locale = context.locale;

  // Without a title the first line of the card leads the title row.
  const first = card.title === undefined ? card.body[0] : undefined;
  const heading = card.title ?? (first?.kind === 'line' ? first.text : '');
  const blocks =
    card.title === undefined && first?.kind === 'line' ? card.body.slice(1) : card.body;

  const content: ComponentNode[] = [titleRow(t, card, heading, room, context.now)];
  content.push(...contextRows(t, card.meta, room, context.waiting ?? 0));
  if (card.title !== undefined) {
    content.push(
      text(RULE.repeat(room), {
        color: colour,
        dimColor: true,
        wrap: 'truncate-end',
      }),
    );
  }

  const toggle = (label: string): ComponentButton => ({
    type: 'Button',
    key: keyOf(BUILTIN.more),
    label,
    id: BUILTIN.more,
    plain: false,
  });
  const view: ButtonView = { context, keyOf, room };

  let hasDetails = false;
  for (const block of blocks) {
    switch (block.kind) {
      case 'line':
        content.push(...wrapped(block.text, room, MAX_LINE_ROWS).map(plain));
        break;
      case 'rows':
        content.push(...gridBlock(block.rows, 'auto', context.width, room, locale));
        break;
      case 'details':
        hasDetails = true;
        if (open) {
          content.push(...wrapped(block.full, room, MAX_DETAIL_ROWS).map(plain));
        } else {
          const more = t('card.ui.more');
          content.push(
            spread(room, plain(fit(block.summary, room - widthOfLabel(more) - GAP)), toggle(more)),
          );
        }
        break;
      case 'status':
        content.push(...statusBlock(block, room));
        break;
      case 'stats':
        content.push(...statsBlock(block, room, locale));
        break;
      case 'grid':
        content.push(...gridBlock(block.pairs, block.perRow, context.width, room, locale));
        break;
      case 'table':
        content.push(...tableBlock(block, context.width, room, locale));
        break;
      case 'names':
        content.push(...namesBlock(block, context.width, room, t));
        break;
      case 'progress':
        content.push(progressBlock(block, context.width, room, context.now));
        break;
      case 'spark':
        content.push(...sparkBlock(block, context.width, room));
        break;
      case 'choice':
        content.push(...choiceBlock(block, view, context.width, room, locale));
        break;
    }
  }

  const shown = card.buttons
    .filter((spec) => !inConversation || !STATEFUL.has(spec.action.kind))
    .map((spec) => resolved(spec, card, context));
  const queued =
    context.position.total > 1 && (context.place === 'band' || context.place === 'gallery');
  const footer = shown.length === 0 && !queued ? [] : footerRows(shown, view, open, queued);
  const overflowed = footer.some((item) =>
    buttonsIn(item).some((button) => button.key === keyOf('@overflow')),
  );
  // An open card: the way back (to the short details, or to the compact form) is a button of its own row.
  if ((hasDetails || context.collapsible) && context.expanded && !inConversation && !overflowed) {
    content.push(row([toggle(t('card.ui.less'))]));
  }
  content.push(...footer);
  if (context.chosen !== undefined) {
    content.push(dim(fit(t('card.ui.chosen', { label: context.chosen }), room)));
  }

  const tree: ComponentBox = {
    type: 'Box',
    props: {
      flexDirection: 'column',
      borderStyle: 'round',
      borderColor: colour,
      paddingLeft: 1,
      paddingRight: 1,
    },
    children: content,
  };
  const choice = card.body.find((block) => block.kind === 'choice');
  const preferred =
    primaryId(shown) ?? (choice?.kind === 'choice' ? choice.items[0]?.button.id : undefined);
  return context.autoFocus ? withRing(tree, preferred ?? ordered(shown)[0]?.id) : tree;
}

/**
 * A button that sends the marks of a list: `{count}` in its label is the number marked, and it is off
 * (with the reason the card gave) while nothing is. Any other button is as it is.
 */
function resolved(spec: ButtonSpec, card: CardSpec, context: RenderContext): ButtonSpec {
  if (spec.requires === undefined) return spec;
  const block = choiceOf(card, spec.requires.choice);
  const count =
    block === undefined ? 0 : liveMarks(block, context.marks?.[spec.requires.choice]).length;
  const fill = (label: string): string =>
    count === 0 ? label.replace(/ ?\{count\}/u, '') : label.replace('{count}', String(count));
  const why = whyRequires(spec.requires, count);
  return {
    ...spec,
    label: safe(fill(spec.label), LIMIT.label),
    ...(spec.short === undefined ? {} : { short: safe(fill(spec.short), LIMIT.short) }),
    ...(why !== undefined && spec.disabled === undefined ? { disabled: { reason: why } } : {}),
  };
}

const primaryId = (shown: readonly ButtonSpec[]): string | undefined =>
  ordered(shown).find((spec) => rankOf(spec) === 'primary')?.id;
