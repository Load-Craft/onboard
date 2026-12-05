// Every channel of the backend admits only an authenticated watcher: since the backend's access rule of
// 3ef608766 each WebSocket handshake goes through `authenticate_watcher` (a signed session
// or an API token in the `Authorization` header, never in the address) before anything about a run is sent,
// and refuses everything else before `accept` (HTTP 403). A channel the plugin opens without the header is
// therefore refused, and a long operation reports `forbidden` while the backend goes on with the work it
// started. Three sources must agree on that, and this file fails as soon as one of them says a channel the
// plugin uses can be opened without the token:
// - the backend's description of the channels (`contracts/loadcraft-asyncapi.json`): security on every operation;
// - the plugin's own note of what each channel needs (`contracts/ws-frames.json`, `requires`);
// - what the client presents (`channelRequirement`, read from the generated table).

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CHANNELS as USED } from '../src/ws/frames.js';
import { CHANNELS as GENERATED } from '../src/ws/generated/channels.js';
import { channelRequirement } from '../src/ws/url.js';

interface Operation {
  readonly channel: { readonly $ref: string };
  readonly security?: readonly { readonly $ref: string }[];
}
interface Document {
  readonly channels: Readonly<Record<string, unknown>>;
  readonly operations: Readonly<Record<string, Operation>>;
}

const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../contracts/${name}`, import.meta.url), 'utf8'));
const asyncapi = read('loadcraft-asyncapi.json') as Document;
const frames = read('ws-frames.json') as {
  channels: Record<string, { requires: 'none' | 'identity' | 'identity_and_origin' }>;
};

/** The security schemes the document declares on the operations of `channel`, by name. */
function securityOf(channel: string): string[][] {
  return Object.values(asyncapi.operations)
    .filter((operation) => operation.channel.$ref === `#/channels/${channel}`)
    .map((operation) =>
      (operation.security ?? []).map((scheme) => scheme.$ref.split('/').at(-1) ?? ''),
    );
}

describe('the backend admits no anonymous watcher on any channel', () => {
  it.each(Object.keys(asyncapi.channels))(
    'channel %s declares security on every operation',
    (id) => {
      const operations = securityOf(id);
      expect(operations.length, id).toBeGreaterThan(0);
      for (const schemes of operations) expect(schemes, id).not.toEqual([]);
    },
  );
});

describe('every channel the plugin opens presents the API token', () => {
  it.each(USED)('%s: declared with bearerToken in the document and the generated table', (id) => {
    for (const schemes of securityOf(id)) expect(schemes, id).toContain('bearerToken');
    expect(GENERATED[id].security, id).toContain('bearerToken');
  });

  it.each(USED)('%s: the frame contract says the backend requires an identity', (id) => {
    expect(frames.channels[id]?.requires, id).not.toBe('none');
  });

  it.each(USED)('%s: the client sends the token in the Authorization header', (id) => {
    expect(channelRequirement(id), id).not.toBe('none');
  });
});
