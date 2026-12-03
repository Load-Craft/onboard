/**
 * The letters of the panel's keys, the same in both languages (the label changes, the letter does not).
 * Groups are `p b u w` (`GROUPS`); the keys of the arrows, Tab, Enter and Esc are the surface's own. No
 * letter is used twice in one view: a test holds the tree to it. Pure: no `$`.
 */

export const KEY = {
  refresh: 'o',
  full: 'f',
  hint: 'i',
  check: 's',
  /** The action on the current item of a list of Build (rebuild, show, run a check, attach data). */
  item: 'a',
  /** The action on a traffic profile that makes it the default. */
  makeDefault: 'd',
  /** The action that opens the editor of a traffic profile. */
  edit: 'e',
  /** The action that opens the editor for a new item (a traffic profile). */
  create: 'n',
  /** The action that makes a run the baseline of its pair. */
  baseline: 'r',
  /** The action that compares a run with another. */
  compare: 'c',
  /** The action that pauses or resumes the schedule of a saved test. */
  schedule: 'h',
  /** The action that stops the test that is running (asks first). */
  stop: 'x',
} as const;
