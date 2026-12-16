// Small async helpers shared by tool tests: the error of a failing call, polling for a condition
// and the address of a port nothing listens on.

import { createServer } from 'node:net';

import { vi } from 'vitest';

/** The error a promise rejects with; fails the test when the promise resolves instead. */
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

/**
 * Waits until `check` holds, then lets pending continuations (for instance registering the next
 * sleep on a test clock) run. Names `what` in the error when the wait times out.
 *
 * The limit is real time and only a guard against a hang: what is waited for is an event (a socket
 * that opened, a frame that arrived), which a loaded machine delays but does not lose. A wait that
 * holds costs nothing more under a longer limit; 3 s ran out on a machine busy with a parallel run.
 */
export async function waitFor(check: () => boolean, what: string, timeout = 30_000): Promise<void> {
  await vi.waitFor(
    () => {
      if (!check()) throw new Error(`waiting for ${what}`);
    },
    { timeout, interval: 5 },
  );
  await new Promise<void>((done) => setImmediate(done));
}

/**
 * `vi.waitFor` with the same guard as `waitFor`: retries `assertion` until it stops throwing. Vitest's
 * own default is one second of real time, which a loaded machine reaches with nothing wrong.
 */
export function eventually<T>(assertion: () => T | Promise<T>, timeout = 30_000): Promise<T> {
  return vi.waitFor(assertion, { timeout, interval: 5 });
}

/** `http://127.0.0.1:<port>` of a port that was free a moment ago and has no listener now. */
export async function closedPort(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('no port assigned');
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error === undefined) resolve();
      else reject(error);
    });
  });
  return `http://127.0.0.1:${String(address.port)}`;
}
