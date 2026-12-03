/**
 * The shell of the panel: a header line (the project and its environment, the count of what needs
 * attention), one row of group tabs, then the sections of the group as framed blocks one under another
 * (a title and a summary, a header of columns, the rows, and under the current row of each block its
 * details), and a footer that names the keys of the place the person is in. A pure function of what the
 * panel knows: no `$`, no clock, no exception. The text of the data comes in already through the sieve.
 *
 * Only the surface's own elements: `Box` (round border, flex), `Text`, `Button`, `Progress`. The height is
 * the pane's: the footer sits at the bottom when the blocks leave room, and a taller panel scrolls.
 */

import { panelTexts, type Locale } from '../i18n.js';
import { short } from '../view/tree.js';
import { KEY } from './keys.js';
import {
  COLUMN_GAP,
  GROUPS,
  SECTIONS,
  TWO_COLUMNS,
  blockColumns,
  isWide,
  itemOf,
  type Place,
  type Section,
} from './place.js';
import {
  box,
  button,
  link,
  text,
  textOfPanel,
  type ActName,
  type PanelBox,
  type PanelNode,
  type PanelText,
} from './tree.js';

/** A stretch of a row drawn in a theme colour; the parts of a row, joined, are its `cells`. */
export interface RowPart {
  readonly text: string;
  readonly color?: 'error' | 'warning' | 'success';
}

/** One `label  value` line under the current row. */
export interface Detail {
  readonly label: string;
  readonly value: string;
  /** The value is the label of a link to this address (the caller passes a safe `https` address only). */
  readonly href?: string;
  readonly color?: 'error' | 'warning' | 'success';
}

/** An action of an item: a key that puts a fixed phrase in the prompt; `text` is the line that says so. */
export interface RowAction {
  readonly act: ActName;
  readonly hotkey: string;
  readonly text: string;
}

export interface ListRow {
  /** The id of the row: what a press makes current and the ring is found by. */
  readonly key: string;
  /** The row as text, columns already laid out. */
  readonly cells: string;
  /** The same text in stretches, where a part has a colour; absent: the row is one colour. */
  readonly parts?: readonly RowPart[];
  readonly details: readonly Detail[];
  readonly actions: readonly RowAction[];
  /**
   * The details end in the steps of a flow: what is cut says "N more steps", and `beyond` counts the steps
   * the panel did not keep at all (they are said under Enter, and counted in the cut).
   */
  readonly steps?: { readonly beyond: number };
  /** How many lines of the details show before Enter (the first ones); absent: `SHORT_LINES`. */
  readonly short?: number;
  /**
   * The details end in rows of a table (the cells of a data set): `lines` of them show before Enter, `beyond` rows
   * were not read at all, and `more` says Enter reads the next page of them (when not, Enter only shows what is read).
   */
  readonly sample?: {
    readonly lines: number;
    readonly beyond: number;
    readonly more: boolean;
  };
}

/** One field of the editor of a block: a text of its own, a text field or a pick, with the error in words next to it. */
export interface EditorField {
  readonly field: 'name' | 'type' | 'users' | 'ramp' | 'duration';
  readonly kind: 'text' | 'input' | 'select';
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly options?: readonly {
    readonly value: string;
    readonly label: string;
  }[];
  readonly error?: string;
}

/** The editor drawn inside a block (the traffic profile's): a title, the fields, a live preview, two buttons. */
export interface EditorDraw {
  readonly title: string;
  readonly fields: readonly EditorField[];
  readonly preview: readonly Detail[];
  readonly save: string;
  readonly cancel: string;
}

export type BlockState = 'soon' | 'loading' | 'empty' | 'error' | 'rows' | 'facts';

export interface Block {
  readonly section: Section;
  readonly title: string;
  /** Right of the title: `2 versions`. */
  readonly summary: string;
  /** The part of the summary that needs attention, drawn in warning colour: `⚠ 1 unchecked`. */
  readonly alert?: string;
  /** The section is being read again; the old rows stay under a `Progress`. */
  readonly refreshing?: true;
  readonly state: BlockState;
  /** Empty: the sentence, and the phrase `i` puts in the prompt. */
  readonly emptyText?: string;
  readonly phrase?: string;
  /** Error: the reason, as one clean line. */
  readonly reason?: string;
  /** The header of the columns, and the rows (also kept under an error). */
  readonly header?: string;
  readonly rows?: readonly ListRow[];
  /**
   * Key to value lines, all drawn, with no row to choose (`state: 'facts'`, also kept under an error). Its
   * `rows`, when it has any, hold the one row Enter opens: `cells` is what it says closed, `details` the
   * lines it shows open.
   */
  readonly facts?: readonly Detail[];
  /** The editor that is open in this block: it takes the keys, so the row actions are not drawn. */
  readonly editor?: EditorDraw;
}

export interface ShellInput {
  readonly locale: Locale;
  /** `bodyColumns` of the pane. */
  readonly columns: number;
  /** `scroll.bodyRows` of the pane. */
  readonly rows: number;
  readonly place: Place;
  readonly scope?: {
    readonly project?: string;
    readonly environment?: {
      readonly name: string;
      readonly protected: boolean;
    };
  };
  /** How many things of the project need attention (the counter at the right of the header). */
  readonly attention?: number;
  readonly blocks: readonly Block[];
  /** The sections whose current item shows all its lines. */
  readonly open?: Readonly<Partial<Record<Section, true>>>;
  /** The section that holds the whole panel. */
  readonly full?: Section;
  /** What the last fill said; it takes the place of the keys in the footer. */
  readonly notice?: string;
}

/** Lines of details a current item shows before it cuts them. */
export const SHORT_LINES = 6;

const NARROW = 56;
const NAME_LIMIT = 24;
const BRIEF_LABEL = 3;
const MARK = '⚠';
const DETAIL_INDENT = 3;
const FOOTER_GAP = 2;

const size = (value: string): number => [...value].length;

/** `value` cut to `width` characters, with `…` where it was cut. */
function clip(value: string, width: number): string {
  if (size(value) <= width) return value;
  return width <= 1
    ? [...value].slice(0, width).join('')
    : `${[...value].slice(0, width - 1).join('')}…`;
}

type Texts = ReturnType<typeof panelTexts>;

const row = (children: readonly PanelNode[], columnGap: number): PanelBox =>
  box({ flexDirection: 'row', columnGap }, children);

const spread = (children: readonly PanelNode[]): PanelBox =>
  box({ flexDirection: 'row', justifyContent: 'space-between' }, children);

const blank = (): PanelText => text('');

/** The key of the element of a row: the section and the id of the item. */
export const rowKey = (section: Section, item: string): string => `row:${section}:${item}`;

const SECTION_NAMES: readonly string[] = Object.values(SECTIONS).flat();

/** The section and the item an element key of a row names; `undefined` for any other element. */
export function parseRowKey(key: string): { section: Section; item: string } | undefined {
  const match = /^row:([a-z]+):(.+)$/u.exec(key);
  const name = match?.[1];
  const item = match?.[2];
  if (name === undefined || item === undefined || !SECTION_NAMES.includes(name)) return undefined;
  return { section: name as Section, item };
}

/** The current item of a block: the one the place keeps when the block has it, else its first row. */
export function currentOf(place: Place, block: Block): ListRow | undefined {
  const rows = block.rows ?? [];
  const kept = itemOf(place, block.section);
  return rows.find((item) => item.key === kept) ?? rows[0];
}

// ---- the header and the tabs ---------------------------------------------------------------------

function headerRow(input: ShellInput, t: Texts): PanelBox {
  const left: PanelNode[] = [text(t('panel.title'), { bold: true })];
  const project = input.scope?.project;
  if (project !== undefined) {
    const environment = input.scope?.environment;
    const name = short(project, NAME_LIMIT);
    left.push(
      environment === undefined
        ? text(name, { dimColor: true, wrap: 'truncate-end' })
        : {
            type: 'Text',
            props: { dimColor: true, wrap: 'truncate-end' },
            children: [
              `${name} · `,
              environment.protected
                ? text(`${MARK} ${short(environment.name, NAME_LIMIT)}`, {
                    color: 'error',
                  })
                : text(short(environment.name, NAME_LIMIT)),
            ],
          },
    );
  }
  const attention = input.attention ?? 0;
  const right: PanelNode[] =
    attention > 0 ? [text(`${MARK} ${String(attention)}`, { color: 'warning' })] : [];
  return spread([row(left, 2), ...right]);
}

function tabsRow(input: ShellInput, t: Texts): PanelBox {
  const current = input.place.group;
  const brief = input.columns < NARROW;
  const chips = GROUPS.map((group): PanelNode => {
    const full = t(`panel.group.${group}`);
    const name = group === current || !brief ? full : [...full].slice(0, BRIEF_LABEL).join('');
    return group === current
      ? button({ key: `group:${group}`, label: name, hotkey: group }, { do: 'group', group })
      : button(
          { key: `group:${group}`, label: name, plain: true, dimColor: true },
          { do: 'group', group },
        );
  });
  // The letters of the other groups work without being drawn as `b: Build` before every name.
  const keys = GROUPS.filter((group) => group !== current).map((group) =>
    button(
      {
        key: `hotkey:${group}`,
        label: t(`panel.group.${group}`),
        hotkey: group,
        plain: true,
      },
      { do: 'group', group },
    ),
  );
  return box({ flexDirection: 'row', columnGap: 3 }, [...chips, box({ display: 'none' }, keys)]);
}

// ---- a block -------------------------------------------------------------------------------------

/**
 * The text of a row. The row under the focus is drawn in one colour: the surface inverts it, and a state
 * colour inverted would fill part of the row with it; the state stays in the details and on the other rows.
 */
function rowText(item: ListRow, marker: string, plain: boolean): PanelText {
  const parts =
    item.parts === undefined || plain
      ? [item.cells]
      : item.parts.map((part) =>
          part.color === undefined ? part.text : text(part.text, { color: part.color }),
        );
  return {
    type: 'Text',
    props: { wrap: 'truncate-end' },
    children: [marker, ...parts],
  };
}

function detailLine(detail: Detail, width: number, indent = DETAIL_INDENT): PanelBox {
  const label = detail.label + ' '.repeat(Math.max(0, width - [...detail.label].length));
  return box(
    {
      flexDirection: 'row',
      columnGap: 2,
      ...(indent === 0 ? {} : { paddingLeft: indent }),
    },
    [
      text(label, { dimColor: true }),
      detail.href === undefined
        ? text(detail.value, {
            dimColor: true,
            wrap: 'truncate-end',
            ...(detail.color === undefined ? {} : { color: detail.color }),
          })
        : {
            type: 'Text',
            props: { wrap: 'truncate-end' },
            children: [link(detail.href, detail.value)],
          },
    ],
  );
}

function detailLines(current: ListRow, focused: boolean, opened: boolean, t: Texts): PanelNode[] {
  const width = Math.max(0, ...current.details.map((detail) => [...detail.label].length));
  const sample = current.sample;
  const shown = opened
    ? current.details
    : current.details.slice(0, sample?.lines ?? current.short ?? SHORT_LINES);
  const lines: PanelNode[] = shown.map((detail) => detailLine(detail, width));
  const beyond = current.steps?.beyond ?? 0;
  const hidden = current.details.length - shown.length + (opened ? 0 : beyond);
  if (sample !== undefined) {
    // Rows of a table: those kept and not drawn, and those never read. Enter shows or reads more only when it can.
    const rows = current.details.length - shown.length + sample.beyond;
    if (rows > 0) {
      lines.push(
        box({ paddingLeft: DETAIL_INDENT }, [
          text(t.plural(!opened || sample.more ? 'panel.more.rows' : 'panel.more.rowsRest', rows), {
            dimColor: true,
            wrap: 'truncate-end',
          }),
        ]),
      );
    }
  } else if (hidden > 0) {
    lines.push(
      box({ paddingLeft: DETAIL_INDENT }, [
        text(
          current.steps === undefined
            ? t('panel.more', { n: hidden })
            : t.plural('panel.more.steps', hidden),
          { dimColor: true, wrap: 'truncate-end' },
        ),
      ]),
    );
  } else if (sample === undefined && opened && beyond > 0) {
    lines.push(
      box({ paddingLeft: DETAIL_INDENT }, [
        text(t.plural('panel.more.beyond', beyond), {
          dimColor: true,
          wrap: 'truncate-end',
        }),
      ]),
    );
  }
  if (focused) {
    for (const action of current.actions) {
      lines.push(
        box({ paddingLeft: DETAIL_INDENT }, [
          button(
            {
              key: `act:${action.act}`,
              label: action.text,
              hotkey: action.hotkey,
              plain: true,
            },
            { do: 'act', act: action.act },
          ),
        ]),
      );
    }
  }
  return lines;
}

const labelWidth = (details: readonly Detail[]): number =>
  Math.max(0, ...details.map((detail) => [...detail.label].length));

/**
 * The lines of a block of facts: every fact, then the one row Enter opens (the marker, what it says, and
 * under it the lines it shows when it is open).
 */
function factsOf(input: ShellInput, block: Block, focused: boolean, t: Texts): PanelNode[] {
  const facts = block.facts ?? [];
  const width = labelWidth(facts);
  const lines: PanelNode[] = facts.map((fact) => detailLine(fact, width, 0));
  const current = currentOf(input.place, block);
  if (current === undefined) return lines;
  const opened = input.open?.[block.section] === true;
  lines.push(
    button(
      {
        key: rowKey(block.section, current.key),
        label: current.cells,
        plain: true,
        ...(focused ? { autoFocus: true as const } : {}),
      },
      { do: 'open', section: block.section, item: current.key },
      [
        {
          type: 'Text',
          props: { wrap: 'truncate-end' },
          children: [focused ? '▸' : '›', opened ? t('panel.footer.enterBack') : current.cells],
        },
      ],
    ),
  );
  if (opened) {
    const inner = labelWidth(current.details);
    lines.push(...current.details.map((detail) => detailLine(detail, inner)));
  }
  return lines;
}

const KNOWN_REASONS: ReadonlySet<string> = new Set(['no_data', 'read', 'unknown']);

/** The error line of a section: the reason in words, and the code it came from dim after it. */
function errorLine(block: Block, t: Texts): PanelText {
  const code = block.reason ?? 'unknown';
  const known = KNOWN_REASONS.has(code);
  const line = t('panel.error', {
    section: block.title,
    reason: known ? t(`panel.reason.${code}`) : code,
  });
  return {
    type: 'Text',
    props: { wrap: 'truncate-end' },
    children: [
      text(line, { color: 'error' }),
      ...(known ? [text(` (${code})`, { dimColor: true })] : []),
    ],
  };
}

function titleRow(block: Block, t: Texts): PanelBox {
  const right: PanelNode[] = [];
  if (block.refreshing === true) {
    // A `Progress` with no value draws the surface's own English "Running…" next to the label.
    right.push(text(t('panel.summary.refreshing'), { dimColor: true }));
  } else {
    if (block.summary !== '') right.push(text(block.summary, { dimColor: true }));
    if (block.alert !== undefined) right.push(text(block.alert, { color: 'warning' }));
  }
  return spread([text(block.title, { bold: true, wrap: 'truncate-end' }), row(right, 1)]);
}

function rowsOf(input: ShellInput, block: Block, focused: boolean, t: Texts): PanelNode[] {
  // An open editor takes the keys: the rows are not the first thing the ring lands on, and have no actions.
  const editing = block.editor !== undefined;
  const current = currentOf(input.place, block);
  const lines: PanelNode[] = [
    text(` ${block.header ?? ''}`, { dimColor: true, wrap: 'truncate-end' }),
  ];
  for (const item of block.rows ?? []) {
    const isCurrent = item === current;
    const marker = isCurrent ? (focused ? '▸' : '›') : ' ';
    lines.push(
      button(
        {
          key: rowKey(block.section, item.key),
          label: item.cells,
          plain: true,
          ...(focused && isCurrent && !editing ? { autoFocus: true as const } : {}),
        },
        { do: 'open', section: block.section, item: item.key },
        [rowText(item, marker, focused && isCurrent)],
      ),
    );
    if (isCurrent) {
      lines.push(
        ...detailLines(item, focused && !editing, input.open?.[block.section] === true, t),
      );
    }
  }
  if (block.editor !== undefined) lines.push(...editorLines(block.editor));
  return lines;
}

/** The editor of a block, under its rows: native fields, the error of each in words, the preview, two buttons. */
function editorLines(editor: EditorDraw): PanelNode[] {
  const width = Math.max(0, ...editor.preview.map((detail) => [...detail.label].length));
  const lines: PanelNode[] = [blank(), text(editor.title, { bold: true, wrap: 'truncate-end' })];
  let first = true;
  for (const item of editor.fields) {
    if (item.kind === 'text') {
      lines.push(detailLine({ label: item.label, value: item.value }, 0, 0));
      continue;
    }
    const lead = first ? { autoFocus: true as const } : {};
    first = false;
    const key = `editor:${item.field}`;
    const control: PanelNode =
      item.kind === 'select'
        ? {
            type: 'Select',
            props: { key, label: item.label, value: item.value, ...lead },
            options: item.options ?? [],
            field: item.field,
          }
        : {
            type: 'Input',
            props: {
              key,
              label: item.label,
              value: item.value,
              ...(item.placeholder === undefined ? {} : { placeholder: item.placeholder }),
              ...lead,
            },
            field: item.field,
          };
    lines.push(
      item.error === undefined
        ? control
        : row(
            [
              control,
              text(`${MARK} ${item.error}`, {
                color: 'error',
                wrap: 'truncate-end',
              }),
            ],
            2,
          ),
    );
  }
  lines.push(...editor.preview.map((detail) => detailLine(detail, width, 0)));
  lines.push(
    row(
      [
        button({ key: 'editor:save', label: editor.save }, { do: 'editor', op: 'save' }),
        button({ key: 'editor:cancel', label: editor.cancel }, { do: 'editor', op: 'discard' }),
      ],
      2,
    ),
  );
  return lines;
}

function blockTree(input: ShellInput, block: Block, t: Texts): PanelBox {
  const focused = SECTIONS[input.place.group][input.place.section - 1] === block.section;
  const body: PanelNode[] = [];
  switch (block.state) {
    case 'soon':
      body.push(text(t('panel.soon.group'), { dimColor: true }));
      break;
    case 'loading':
      body.push(
        text(t('panel.loading', { section: block.title }), {
          dimColor: true,
          wrap: 'truncate-end',
        }),
      );
      break;
    case 'empty':
      body.push(text(block.emptyText ?? t('panel.empty'), { wrap: 'truncate-end' }));
      if (block.phrase !== undefined) {
        const [open, close] = input.locale === 'pl' ? ['„', '”'] : ['“', '”'];
        body.push(
          row(
            [
              text(`${open ?? ''}${block.phrase}${close ?? ''}`, {
                dimColor: true,
                wrap: 'truncate-end',
              }),
              button(
                {
                  key: 'act:hint',
                  label: t('panel.key.hint'),
                  hotkey: KEY.hint,
                  plain: true,
                },
                { do: 'hint', phrase: block.phrase },
              ),
            ],
            2,
          ),
        );
      }
      break;
    case 'error':
      body.push(errorLine(block, t));
      if ((block.facts ?? []).length > 0) {
        body.push(text(t('panel.error.keepOld'), { dimColor: true }));
        body.push(...factsOf(input, block, focused, t));
      } else if ((block.rows ?? []).length > 0) {
        body.push(text(t('panel.error.keepOld'), { dimColor: true }));
        body.push(...rowsOf(input, block, focused, t));
      }
      break;
    case 'rows':
      body.push(...rowsOf(input, block, focused, t));
      break;
    case 'facts':
      body.push(...factsOf(input, block, focused, t));
      break;
  }
  return box(
    {
      key: `block:${block.section}`,
      flexDirection: 'column',
      borderStyle: 'round',
      borderDimColor: !focused,
      paddingX: 1,
    },
    [titleRow(block, t), ...body],
  );
}

// ---- the footer ----------------------------------------------------------------------------------

function footerRow(input: ShellInput, t: Texts, focus: Block | undefined): PanelBox {
  const hint = (value: string): PanelText => text(value, { dimColor: true, wrap: 'truncate-end' });
  const state = focus?.state ?? 'soon';
  const current = focus === undefined ? undefined : currentOf(input.place, focus);
  const opened = focus !== undefined && input.open?.[focus.section] === true;
  // A block of facts shows no lines of its row until Enter; a list shows the first of them.
  const sample = current?.sample;
  const cut =
    sample === undefined
      ? (current?.details.length ?? 0) + (current?.steps?.beyond ?? 0) >
        (focus?.facts === undefined ? SHORT_LINES : 0)
      : (current?.details.length ?? 0) - sample.lines + sample.beyond > 0;
  const hasRows = current !== undefined;
  const items: PanelNode[] = [];
  const keys: PanelNode[] = [];
  const keyWidths: number[] = [];
  const key = (node: PanelNode): void => {
    keys.push(node);
    keyWidths.push(size(textOfPanel(node)));
  };
  if (hasRows && input.full === undefined) {
    key(
      button(
        {
          key: 'act:full',
          label: t('panel.key.full'),
          hotkey: KEY.full,
          plain: true,
        },
        { do: 'full' },
      ),
    );
  }
  if (state !== 'soon') {
    key(
      button(
        {
          key: 'act:refresh',
          label: t(state === 'error' ? 'panel.key.retry' : 'panel.key.refresh'),
          hotkey: KEY.refresh,
          plain: true,
        },
        { do: 'refresh' },
      ),
    );
  }
  const close = button(
    {
      key: 'act:close',
      label: t('panel.key.close'),
      plain: true,
      dimColor: true,
    },
    { do: 'close' },
  );
  if (input.notice !== undefined) {
    // One line: the notice gives way to the keys, it is cut to what they leave.
    const taken =
      keyWidths.reduce((sum, width) => sum + width + FOOTER_GAP, 0) + size(textOfPanel(close)) + 1;
    items.push(hint(clip(input.notice, Math.max(1, input.columns - taken))));
  } else {
    if (focus?.editor !== undefined) items.push(hint(t('panel.footer.editing')));
    else if (hasRows) items.push(hint(t('panel.footer.move')));
    if (
      focus?.editor === undefined &&
      hasRows &&
      input.full === undefined &&
      input.blocks.length > 1
    ) {
      items.push(hint(t('panel.footer.tab')));
    }
    if (hasRows && opened) {
      items.push(
        hint(t(sample?.more === true ? 'panel.footer.enterMore' : 'panel.footer.enterBack')),
      );
    } else if (hasRows && cut) {
      items.push(
        hint(t(sample === undefined ? 'panel.footer.enterAll' : 'panel.footer.enterMore')),
      );
    }
    if (input.full !== undefined) items.push(hint(t('panel.footer.escBack')));
    items.push(hint(t('panel.footer.groups')));
  }
  items.push(...keys);
  return spread([
    box(
      {
        flexDirection: 'row',
        columnGap: FOOTER_GAP,
        flexShrink: 1,
        ...(input.notice === undefined ? { flexWrap: 'wrap' } : {}),
      },
      items,
    ),
    close,
  ]);
}

/**
 * The blocks one under another, or, on a wide panel, in the two columns the group has (when each column
 * has a block to hold): the columns share the width, each is a column of blocks.
 */
function blocksLayout(input: ShellInput, shown: readonly Block[], t: Texts): PanelNode[] {
  const split = input.full === undefined ? TWO_COLUMNS[input.place.group] : undefined;
  if (split !== undefined && isWide(input.columns)) {
    const sides = split.map((sections) =>
      sections.flatMap((section) => shown.filter((block) => block.section === section)),
    );
    if (sides.every((side) => side.length > 0)) {
      const left = blockColumns(input.columns, input.place.group);
      return [
        box(
          { key: 'columns', flexDirection: 'row', columnGap: COLUMN_GAP },
          sides.map((side, index) =>
            box(
              {
                key: `column:${String(index)}`,
                flexDirection: 'column',
                // Whole columns, so that the two sides share the width the pane gave.
                width: index === 0 ? left : input.columns - COLUMN_GAP - left,
              },
              side.map((block) => blockTree(input, block, t)),
            ),
          ),
        ),
      ];
    }
  }
  return shown.map((block) => blockTree(input, block, t));
}

/** The whole panel as a tree, at least `rows` rows tall, in `columns` columns. */
export function shellTree(input: ShellInput): PanelBox {
  const t = panelTexts(input.locale);
  const focusSection = SECTIONS[input.place.group][input.place.section - 1];
  const shown =
    input.full === undefined
      ? input.blocks
      : input.blocks.filter((block) => block.section === input.full);
  const focus = input.blocks.find((block) => block.section === focusSection) ?? input.blocks[0];
  return box({ flexDirection: 'column', minHeight: Math.max(1, input.rows) }, [
    headerRow(input, t),
    blank(),
    tabsRow(input, t),
    blank(),
    ...blocksLayout(input, shown, t),
    box({ flexGrow: 1 }, []),
    footerRow(input, t, focus),
  ]);
}
