// An environment address LoadCraft may not reach, told from the address alone before anything is
// written: a loopback or private address is refused by the backend's SSRF guard unless the instance
// runs with BROWSER_AGENT_ALLOW_PRIVATE_TARGETS=1 (a local or self-hosted instance); a link-local
// address is refused with every setting; `host.docker.internal` resolves only inside a container and
// the backend refuses to store it (a local Gatling run maps `localhost` to it on its own). The
// backend's connection test stays the verdict: a public name that resolves to a private address is
// only found there.

import { isIP } from 'node:net';

import { ToolError } from '../../errors.js';

export type PrivateKind = 'loopback' | 'private' | 'link_local' | 'container_host';

/** The opt-in an environment carries once the user confirmed the instance reaches private addresses. */
export const PRIVATE_OPT_IN = 'instance_allows';

/** Host names that are local by convention (mDNS, home routers, internal zones). */
const LOCAL_SUFFIXES = ['.local', '.lan', '.home.arpa', '.internal', '.intranet'];

function ipv4Kind(address: string): PrivateKind | undefined {
  const [a = -1, b = -1] = address.split('.').map(Number);
  if (a === 127 || a === 0) return 'loopback';
  if (a === 169 && b === 254) return 'link_local';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'private'; // carrier-grade NAT, also Tailscale
  return undefined;
}

/** `::ffff:7f00:1` (the URL parser's form of `::ffff:127.0.0.1`) → `127.0.0.1`. */
function mappedIpv4(address: string): string | undefined {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u.exec(address);
  if (match === null) return undefined;
  const high = Number.parseInt(match[1] ?? '0', 16);
  const low = Number.parseInt(match[2] ?? '0', 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

function ipv6Kind(address: string): PrivateKind | undefined {
  if (address === '::1' || address === '::') return 'loopback';
  const mapped = mappedIpv4(address);
  if (mapped !== undefined) return ipv4Kind(mapped);
  const first = Number.parseInt(address.split(':')[0] || '0', 16);
  if ((first & 0xffc0) === 0xfe80) return 'link_local';
  if ((first & 0xfe00) === 0xfc00) return 'private';
  return undefined;
}

/** What kind of non-public address `url` has, or undefined when nothing tells it from the address. */
export function privateKind(url: string): PrivateKind | undefined {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  const bare = host.replace(/^\[|\]$/gu, '').replace(/\.$/u, '');
  if (bare === 'host.docker.internal') return 'container_host';
  if (bare === 'localhost' || bare.endsWith('.localhost')) return 'loopback';
  if (isIP(bare) === 4) return ipv4Kind(bare);
  if (isIP(bare) === 6) return ipv6Kind(bare);
  if (!bare.includes('.')) return 'private'; // a single-label name resolves only on a local network
  return LOCAL_SUFFIXES.some((suffix) => bare.endsWith(suffix)) ? 'private' : undefined;
}

/** Whether the LoadCraft instance itself is on this machine or a private network. */
export function instanceIsLocal(appUrl: string): boolean {
  const kind = privateKind(appUrl);
  return kind === 'loopback' || kind === 'private';
}

export interface AddressToWrite {
  readonly environment: string;
  readonly field: 'api' | 'frontend';
  readonly url: string;
  /** The environment carries `private_address: "instance_allows"`. */
  readonly optedIn: boolean;
}

/** `scheme://localhost:port` for a `host.docker.internal` address: what the backend wants stored. */
function localhostOf(url: string): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//localhost${parsed.port === '' ? '' : `:${parsed.port}`}`;
}

/**
 * Refuses, before anything is written, an address LoadCraft cannot reach as written: link-local and
 * `host.docker.internal` always, a loopback or private one unless its environment carries the
 * opt-in. Every error names the environment, the field and the address (its origin), never more.
 */
export function refusePrivate(addresses: readonly AddressToWrite[], appUrl: string): void {
  for (const item of addresses) {
    const kind = privateKind(item.url);
    if (kind === undefined) continue;
    const { environment, field } = item;
    const address = new URL(item.url).origin;
    if (kind === 'container_host') {
      throw new ToolError('env_address_container_host', {
        params: { environment, field, address, localhost: localhostOf(item.url) },
      });
    }
    if (kind === 'link_local') {
      throw new ToolError('env_address_link_local', { params: { environment, field, address } });
    }
    if (item.optedIn) continue;
    const instance = new URL(appUrl).origin;
    throw new ToolError(
      instanceIsLocal(appUrl) ? 'env_address_private' : 'env_address_private_remote_instance',
      { params: { environment, field, address, kind, instance } },
    );
  }
}
