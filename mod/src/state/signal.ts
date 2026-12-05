/**
 * Turns what the mod sees into a `Signal`: pure text handling, no `$`. The hook on `tool.call`
 * sees the model's view of a result, which is rendered text in the user's language, so nothing
 * here reads a view for facts. It takes only the language-free marks the server puts in it: the
 * tool's name, an operation handle (`<kind>:<id>`) and the `[code]` the first line of an error
 * starts with. Facts come from the data block of `process_get_status` (`parseDataBlock`).
 */

import { OPERATION_KINDS } from '../../../mcp/src/ops/kinds.js';
import type { Signal } from './types.js';

const TOOL_PREFIX = 'mcp__plugin_loadcraft_lc__';

/** Operation kinds a handle can name: the list the server accepts (`process_wait` takes the same). */
const KINDS: readonly string[] = OPERATION_KINDS;

// The id may contain `.`, `_` and `-`, but ends on a letter or digit: a full stop after a handle in a
// sentence is not part of it.
const HANDLE = new RegExp(
  `\\b(?:${KINDS.join('|')}):[A-Za-z0-9](?:[A-Za-z0-9._-]{0,126}[A-Za-z0-9])?`,
);
/** True when `value` is one handle and nothing else (`test_run:<id>`). */
export function isHandle(value: string): boolean {
  return new RegExp(`^${HANDLE.source}$`).test(value);
}

const ERROR_CODE = /^\[([a-z][a-z0-9_]*)\]/;

/** `mcp__plugin_loadcraft_lc__run_start` → `run_start`; `undefined` for any other tool. */
export function shortToolName(tool: unknown): string | undefined {
  return typeof tool === 'string' && tool.startsWith(TOOL_PREFIX)
    ? tool.slice(TOOL_PREFIX.length)
    : undefined;
}

/** The text of what `next(e)` resolved to: its `text`, else the text blocks of its `result`. */
export function resultText(result: unknown): string {
  if (typeof result !== 'object' || result === null) return '';
  const { text, result: raw } = result as { text?: unknown; result?: unknown };
  if (typeof text === 'string') return text;
  if (typeof raw === 'string') return raw;
  if (!Array.isArray(raw)) return '';
  return raw
    .map((block: unknown) =>
      typeof block === 'object' && block !== null && 'text' in block ? String(block.text) : '',
    )
    .join('\n');
}

/** The signal for one finished call of a LoadCraft tool; `undefined` for another tool. */
export function toolSignal(tool: unknown, result: unknown): Signal | undefined {
  const name = shortToolName(tool);
  if (name === undefined) return undefined;
  const body = resultText(result);
  const handle = HANDLE.exec(body)?.[0];
  const errorCode = ERROR_CODE.exec(body)?.[1];
  return {
    kind: 'tool',
    tool: name,
    ...(handle === undefined ? {} : { handle }),
    ...(errorCode === undefined ? {} : { errorCode }),
  };
}

/**
 * The JSON a `$.mcp.call` answer carries (what `format: "data"` returns), or `undefined` when the answer is an
 * error or holds no JSON value. The server writes the data as one line and may add lines after it (a link
 * to the page of the thing, a note that the log entry was not saved), so the first line that is a JSON object
 * or array is the data; a text that is one JSON value on several lines is read whole first.
 */
export function parseDataBlock(answer: unknown): unknown {
  if (typeof answer !== 'object' || answer === null) return undefined;
  const { content, isError } = answer as {
    content?: unknown;
    isError?: unknown;
  };
  if (isError === true || !Array.isArray(content)) return undefined;
  const [first] = content as unknown[];
  if (typeof first !== 'object' || first === null) return undefined;
  const body = (first as { text?: unknown }).text;
  if (typeof body !== 'string') return undefined;
  const whole = parseJson(body);
  if (whole !== undefined) return whole;
  for (const line of body.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) continue;
    const found = parseJson(trimmed);
    if (found !== undefined) return found;
  }
  return undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * True when `next.origin` says that this mod's own `$` call raised a tool call (a hook of ours that
 * reads the status), and not the model: the plugin is named `loadcraft`, or `loadcraft@inline` /
 * `loadcraft#2` (the forms a load from a folder and a second registration give it). Anything else,
 * a missing origin or one of a shape not known included, is taken as the call of the model, so that
 * a surprise here costs a read, never the state.
 */
export function isFromThisMod(origin: unknown): boolean {
  if (typeof origin !== 'object' || origin === null) return false;
  const { plugin } = origin as { plugin?: unknown };
  return typeof plugin === 'string' && /^loadcraft(?:[@#][\w.-]+)?$/u.test(plugin);
}
