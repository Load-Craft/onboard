/**
 * The status line of VS Code, which has no band: the same mode the band is in (`bandMode`), told in
 * one plain line. The rows of the band are drawn at their widest and flattened to text, so that the
 * words, their order and their masks are the band's own; what a colour carried is carried by
 * capitals instead: a protected environment (the name and the mark) and the decision.
 * Pure: no `$`, no clock, no exception. The line never sends text and never opens anything.
 */

import { bandTexts, type Locale } from '../i18n.js';
import { safe } from '../safe.js';
import type { ModProgress, ModState } from '../state/types.js';
import type { Tree } from '../view/band.js';
import { alertTree } from './alert.js';
import { activeTree } from './active.js';
import { decisionTree } from './decision.js';
import { idleTree } from './idle.js';
import { bandMode, type ModeInput } from './mode.js';
import { setupTree } from './setup.js';

/** The longest the status line may run, in characters. */
export const VSCODE_LINE_LIMIT = 200;
/** Wide enough that every row of the band takes its widest form; the line cuts at its own limit. */
const WIDEST = 400;
const BLOCKS = /[▀-▟⠀-⣿]/gu;

function flat(tree: Tree | string | undefined): string {
  if (tree === undefined) return '';
  if (typeof tree === 'string') return tree;
  return (tree.children ?? []).map(flat).join('');
}

/** What the line needs that the mode input does not hold. */
export interface LineInput {
  readonly input: ModeInput;
  readonly progress: ModProgress;
  readonly locale: Locale;
  readonly now: number;
}

const NAME_LIMIT = 32;

/**
 * The state with the names masked, and the name of a protected environment in capitals: where the
 * band used a colour. The names are all the line holds that comes from the server and is not
 * masked further on (the words of the alarm are the plugin's own: a sieve would take "token
 * rejected" for a credential).
 */
function loud(state: ModState): ModState {
  const { environment, project } = state;
  return {
    ...state,
    ...(project === undefined
      ? {}
      : { project: { ...project, name: safe(project.name, NAME_LIMIT) } }),
    ...(environment === undefined
      ? {}
      : {
          environment: {
            ...environment,
            name: environment.protected
              ? safe(environment.name, NAME_LIMIT).toUpperCase()
              : safe(environment.name, NAME_LIMIT),
          },
        }),
  };
}

const squeeze = (text: string): string => text.replace(/\s{2,}/gu, ' · ').trim();

/** The line, or `undefined` where the band shows nothing (the mode is hidden, nothing is known). */
export function vscodeLine({ input, progress, locale, now }: LineInput): string | undefined {
  const mode = bandMode({ ...input, suppressed: false }, now);
  const state = loud(input.state);
  let tree: Tree | undefined;
  switch (mode.kind) {
    case 'hidden':
      return undefined;
    case 'alert':
      tree = alertTree(mode, state, locale, WIDEST);
      break;
    case 'decision':
      tree = decisionTree(mode, state, locale, WIDEST);
      break;
    case 'test':
    case 'operation':
    case 'flash':
      tree = activeTree({
        mode,
        state,
        bars: input.bars,
        ...(input.snapshot === undefined ? {} : { snapshot: input.snapshot }),
        progress,
        locale,
        width: WIDEST,
        now,
      });
      break;
    case 'setup':
      tree = setupTree(state, locale, WIDEST);
      break;
    case 'idle':
      tree = idleTree(state, locale, WIDEST, now);
      break;
  }
  let text = flat(tree).replace(BLOCKS, '');
  if (mode.kind === 'decision') {
    const words = bandTexts(locale)('band.decision.long');
    text = text.replace(words, words.toLocaleUpperCase(locale));
  }
  text = squeeze(text);
  if (text === '') return undefined;
  if (!/^LoadCraft\b/u.test(text)) text = `LoadCraft · ${text}`;
  // The rest of the words came masked from the drawings of the band; the alarm is fixed words only.
  const masked = mode.kind === 'alert' ? text : safe(text, VSCODE_LINE_LIMIT);
  const chars = [...masked];
  return chars.length > VSCODE_LINE_LIMIT
    ? `${chars.slice(0, VSCODE_LINE_LIMIT - 1).join('')}…`
    : masked;
}
