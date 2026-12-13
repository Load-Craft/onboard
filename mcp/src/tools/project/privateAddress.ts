// The refusal of an environment address LoadCraft cannot reach as written, before anything is
// written; the classification itself is in privateKind.ts.

import { ToolError } from '../../errors.js';
import { instanceIsLocal, privateKind } from './privateKind.js';

export { instanceIsLocal, PRIVATE_OPT_IN, privateKind, type PrivateKind } from './privateKind.js';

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
