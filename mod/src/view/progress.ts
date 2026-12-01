/**
 * The row under a call that waits: the line of its bar with the hint of Claude Code's own row
 * beneath it. Pure: no `$`, no clock, no exception.
 */

import { inline } from '../../../mcp/src/render/primitives.js';
import { column, text, type TreeNode } from './tree.js';

/** What the hint of the row (`(ctrl+b to run in background)`) is cut to. */
const MAX_HINT = 80;

/**
 * The line with the hint of Claude Code's own row beneath it, dim, so that the way to send the call
 * to the background is not lost. No hint (or one that is not text) leaves the line alone.
 */
export function progressRow(line: TreeNode, hint: unknown): TreeNode {
  const shown = typeof hint === 'string' ? inline(hint, MAX_HINT) : '';
  return shown === ''
    ? line
    : column([line, text(shown, { dimColor: true, wrap: 'truncate-end' })]);
}
