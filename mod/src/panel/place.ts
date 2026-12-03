/**
 * Where the panel is: one of four groups (Project, Build, Run, Results), the section of it the focus
 * is in (its number) and the current item of each section (its id). Pure: no `$`, no clock, no exception.
 *
 * The place is what the panel keeps between sessions (`$.store`, key `panel.place`): a version, the
 * group letter, the section number and an item id per section, and nothing else. Another version, or a
 * value that is not a place, starts at Project, the first section.
 */

export const GROUPS = ['p', 'b', 'u', 'w'] as const;
export type Group = (typeof GROUPS)[number];

export type Section =
  | 'settings'
  | 'docs'
  | 'envs'
  | 'http'
  | 'flows'
  | 'scenarios'
  | 'datasets'
  | 'profiles'
  | 'tests'
  | 'runs';

/** The sections of each group, in the order of their digits. */
export const SECTIONS: Readonly<Record<Group, readonly Section[]>> = {
  p: ['settings', 'docs', 'envs', 'http'],
  b: ['flows', 'scenarios', 'datasets'],
  u: ['profiles', 'tests'],
  w: ['runs'],
};

/** From this many columns a group that has a split lays its blocks out in two columns. */
export const WIDE_FROM = 110;

/**
 * The blocks of a group in two columns when the panel is wide: the left one first, each in the order it is
 * drawn (and the ring walks). Project puts its facts on the left and its tables on the right.
 */
export const TWO_COLUMNS: Readonly<
  Partial<Record<Group, readonly [readonly Section[], readonly Section[]]>>
> = {
  p: [
    ['settings', 'http'],
    ['docs', 'envs'],
  ],
};

/** The gap between the two columns. */
export const COLUMN_GAP = 1;

export const isWide = (columns: number): boolean => columns >= WIDE_FROM;

/**
 * The columns a block of `group` has: the whole panel, or half of it less the gap when the group is laid
 * out in two columns (`full`: one section holds the whole panel, so it has all of it).
 */
export function blockColumns(columns: number, group: Group, full = false): number {
  if (full || !isWide(columns) || TWO_COLUMNS[group] === undefined) return columns;
  return Math.floor((columns - COLUMN_GAP) / 2);
}

/** The id of the item a section is on, by section: each section remembers its own. */
export type Items = Readonly<Partial<Record<Section, string>>>;

export interface Place {
  readonly group: Group;
  /** The digit of the section the focus is in, in its group, from 1. */
  readonly section: number;
  /** The current item of each section (a handle, a key), never its name. */
  readonly items?: Items;
}

export const START: Place = { group: 'p', section: 1 };

/** The key of the store and the version of what is written under it. */
export const PLACE_KEY = 'panel.place';
export const PLACE_VERSION = 2;

/** An id the panel may keep: short, one word of letters, digits and `_ . : -`. */
export const ITEM_ID = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/u;

export interface StoredPlace {
  readonly v: 2;
  readonly group: Group;
  readonly section: number;
  readonly items?: Items;
}

const isGroup = (value: unknown): value is Group =>
  typeof value === 'string' && (GROUPS as readonly string[]).includes(value);

const ALL_SECTIONS: readonly Section[] = Object.values(SECTIONS).flat();

export function sectionOf(place: Place): Section {
  return SECTIONS[place.group][place.section - 1] ?? SECTIONS[place.group][0] ?? 'docs';
}

/** The current item the place keeps for `section`, if it keeps one. */
export function itemOf(place: Place, section: Section): string | undefined {
  return place.items?.[section];
}

/** The place with `item` as the current item of `section`, the focus in that section (when it is in the group). */
export function withItem(place: Place, section: Section, item: string): Place {
  if (!ITEM_ID.test(item)) return place;
  const index = SECTIONS[place.group].indexOf(section);
  return {
    group: place.group,
    section: index < 0 ? place.section : index + 1,
    items: { ...place.items, [section]: item },
  };
}

/** The items worth keeping: known sections, ids that may be kept. */
function cleanItems(items: Items | undefined): Items | undefined {
  if (items === undefined) return undefined;
  const kept: Partial<Record<Section, string>> = {};
  for (const section of ALL_SECTIONS) {
    const id = items[section];
    if (typeof id === 'string' && ITEM_ID.test(id)) kept[section] = id;
  }
  return Object.keys(kept).length === 0 ? undefined : kept;
}

/** What goes into the store: the version and the fields of the place, nothing around them. */
export function storedPlace(place: Place): StoredPlace {
  const items = cleanItems(place.items);
  return {
    v: PLACE_VERSION,
    group: place.group,
    section: place.section,
    ...(items === undefined ? {} : { items }),
  };
}

/** The place a stored value holds; Project for anything else, another version included. */
export function parsePlace(raw: unknown): Place {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return START;
  const value = raw as Readonly<Record<string, unknown>>;
  const { group, section, items } = value;
  if (value['v'] !== PLACE_VERSION || !isGroup(group)) return START;
  if (typeof section !== 'number' || !Number.isInteger(section)) return START;
  if (section < 1 || section > SECTIONS[group].length) return START;
  const raws =
    typeof items === 'object' && items !== null && !Array.isArray(items)
      ? (items as Readonly<Record<string, unknown>>)
      : undefined;
  const kept: Partial<Record<Section, string>> = {};
  for (const name of ALL_SECTIONS) {
    const id = raws?.[name];
    if (typeof id === 'string' && ITEM_ID.test(id)) kept[name] = id;
  }
  return { group, section, ...(Object.keys(kept).length === 0 ? {} : { items: kept }) };
}

/** Into `group`, at the section it was left at when it has one, else the first; the items stay. */
export function moveToGroup(from: Place, group: Group, lastSection = 1): Place {
  const section = lastSection >= 1 && lastSection <= SECTIONS[group].length ? lastSection : 1;
  return { group, section, ...(from.items === undefined ? {} : { items: from.items }) };
}

/**
 * Where something outside the panel (a link of the band) asks it to open: a group, and in it a section and
 * the item of that section to stand on. A group alone is the section it was left at.
 */
export interface PanelTarget {
  readonly group: Group;
  readonly section?: Section;
  /** The id of the current item of `section`; kept only when the id may be kept (`ITEM_ID`). */
  readonly item?: string;
}

/** The place `target` names, from `from`: the group (at its last section), else the section, else the item. */
export function placeOf(from: Place, target: PanelTarget, lastSection?: number): Place {
  const group = moveToGroup(from, target.group, lastSection);
  const index = target.section === undefined ? -1 : SECTIONS[target.group].indexOf(target.section);
  if (target.section === undefined || index < 0) return group;
  const at: Place = { ...group, section: index + 1 };
  return target.item === undefined ? at : withItem(at, target.section, target.item);
}

/** True when two places are the same group, section and items. */
export function samePlace(a: Place, b: Place): boolean {
  if (a.group !== b.group || a.section !== b.section) return false;
  return ALL_SECTIONS.every((name) => a.items?.[name] === b.items?.[name]);
}

/** To section `section` of the current group, or `undefined` when the group has no such digit. */
export function moveToSection(from: Place, section: number): Place | undefined {
  if (!Number.isInteger(section) || section < 1 || section > SECTIONS[from.group].length) {
    return undefined;
  }
  return { ...from, section };
}

const WORDS: Readonly<Record<string, Group>> = {
  p: 'p',
  projekt: 'p',
  project: 'p',
  b: 'b',
  budowa: 'b',
  build: 'b',
  u: 'u',
  uruchamianie: 'u',
  run: 'u',
  w: 'w',
  wyniki: 'w',
  results: 'w',
};

/** The group the argument of `/loadcraft-panel` names (its letter or its word), if it names one. */
export function parseTarget(args: string): Group | undefined {
  const word = args.trim().toLowerCase();
  return Object.hasOwn(WORDS, word) ? WORDS[word] : undefined;
}
