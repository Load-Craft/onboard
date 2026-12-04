// What the lists the mod reads for its panel share: the argument that says a read is the panel's, and the
// operations that work on the objects of a list right now.

import * as z from 'zod';

import { liveNames } from '../status/itemStatus.js';
import type { ToolContext } from '../context.js';
import { content } from './moduleCall.js';

/** `from_panel`: declared by the catalog on the reads of the panel, set only by the mod. */
export const FROM_PANEL_INPUT = {
  from_panel: z.boolean().default(false).describe('Set only by the LoadCraft mod.'),
};

/** The names (masked) of the objects the operations of these kinds work on now. */
export function liveNamesOf(
  ctx: Pick<ToolContext, 'state'>,
  kinds: readonly string[],
): Set<string> {
  return liveNames(ctx.state.runningOperations(), kinds);
}

/** Whether a call is the panel's own read: the mod sets `from_panel`, nothing else does. */
export function isPanelCall(args: { readonly from_panel?: boolean }): boolean {
  return args.from_panel === true;
}

const MASK = '***';
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/u;

/**
 * An address as the panel shows it: the scheme, the host with its first label hidden (an address, a
 * numeric host or a single label is hidden whole) and the port. Credentials, path, query and fragment are
 * not carried at all, so nothing in the text can be a secret; an address that cannot be read is hidden whole.
 */
export function maskedAddress(
  ctx: Pick<ToolContext, 'secrets'>,
  raw: string | null | undefined,
): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return MASK;
  }
  const labels = url.hostname.split('.');
  const kept =
    IPV4.test(url.hostname) || url.hostname.startsWith('[') || labels.length < 2
      ? []
      : labels.slice(labels.length >= 3 ? -2 : -1);
  const host = kept.length === 0 ? MASK : `${MASK}.${kept.join('.')}`;
  const port = url.port === '' ? '' : `:${url.port}`;
  return content(ctx, `${url.protocol}//${host}${port}`, 120);
}

/** Whether the credentials of an authentication are set, never what they are. */
export type AuthState = 'set' | 'missing' | 'none';

/** `none` for no authentication, `set` when a credential has a value, else `missing`. */
export function authStateOf(type: string, config: Readonly<Record<string, unknown>>): AuthState {
  if (type === 'none') return 'none';
  const filled = Object.values(config).some(
    (value) => value !== null && value !== undefined && value !== '',
  );
  return filled ? 'set' : 'missing';
}
