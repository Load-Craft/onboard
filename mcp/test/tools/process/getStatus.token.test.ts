// `process_get_status` names the API token it runs with: its scopes and when it expires (every token does:
// 90 days unless chosen otherwise, at most 365), read from `GET /api/v1/auth/api-tokens/self`. The list of
// the user's tokens (`GET /api/v1/auth/api-tokens`) answers a browser session only, never a token.

import { describe, expect, it } from 'vitest';

import { processGetStatus } from '../../../src/tools/process/getStatus.js';
import type { StartFakeOptions } from '../../fake-backend/server.js';
import { createTestClock } from '../../helpers/clock.js';
import { toolRig, type ToolRig } from '../../helpers/rig.js';

const NOW = Date.parse('2026-11-22T11:00:00Z');
const DAY = 86_400_000;
const SCOPES = ['meta', 'api_token_scopes'];

interface TokenView {
  readonly expiresAt: string;
  readonly daysLeft: number;
  readonly scopes: readonly string[];
}

async function rig(
  fake: Omit<StartFakeOptions, 'clock' | 'scope'>,
  locale: 'en' | 'pl' = 'en',
): Promise<ToolRig> {
  return toolRig({
    tools: [processGetStatus],
    fake,
    clock: createTestClock(NOW),
    env: { LOADCRAFT_LOCALE: locale },
  });
}

async function status(r: ToolRig): Promise<{ text: string; token: TokenView | null | undefined }> {
  const result = await r.call('process_get_status', {});
  if (result.isError) throw new Error(`process_get_status failed: ${result.text}`);
  const outcome = result.outcome as { data: { identity: { token?: TokenView | null } } };
  // the view wraps long lines; the sentences are checked on one line
  return { text: result.text.replace(/\s+/gu, ' '), token: outcome.data.identity.token };
}

const paths = (r: ToolRig): string[] => r.fake.calls.map((call) => call.path);

describe('process_get_status: the API token', () => {
  it('reads its own entry, never the list of tokens, and shows its scopes and expiry', async () => {
    const r = await rig({
      meta: { capabilities: SCOPES },
      apiToken: { scopes: ['read', 'run'], expires_at: new Date(NOW + 90 * DAY).toISOString() },
    });
    const { text, token } = await status(r);
    expect(token).toEqual({
      expiresAt: '2027-02-20T11:00:00.000Z',
      daysLeft: 90,
      scopes: ['read', 'run'],
    });
    expect(paths(r)).toContain('/api/v1/auth/api-tokens/self');
    expect(paths(r)).not.toContain('/api/v1/auth/api-tokens');
    expect(text).toContain('API token: read, run · expires 2027-02-20 (in 90 days)');
    // far from the date: no advice yet
    expect(text).not.toContain('Account → API tokens');
  });

  it('close to the date it says what to do before the token expires', async () => {
    const r = await rig({
      meta: { capabilities: SCOPES },
      apiToken: {
        scopes: ['write', 'read', 'run'],
        expires_at: new Date(NOW + 5 * DAY + 3_600_000).toISOString(),
      },
    });
    const { text, token } = await status(r);
    expect(token?.daysLeft).toBe(5);
    // the scopes in one order, whatever the backend's
    expect(token?.scopes).toEqual(['read', 'run', 'write']);
    expect(text).toContain('API token: read, run, write · expires 2026-11-27 (in 5 days)');
    expect(text).toContain('Account → API tokens');
    expect(text).toContain('365');
    expect(text).toContain('plugin options');
  });

  it('pl: zakresy i termin, a blisko terminu co zrobić', async () => {
    const r = await rig(
      {
        meta: { capabilities: SCOPES },
        apiToken: { scopes: ['read'], expires_at: new Date(NOW + 2 * DAY).toISOString() },
      },
      'pl',
    );
    const { text } = await status(r);
    expect(text).toContain('token API: read · wygasa 2026-11-24 (za 2 dni)');
    expect(text).toContain('Konto → Tokeny API');
  });

  it('a credential that is not an API token has no entry: said so, the status still answers', async () => {
    const r = await rig({ meta: { capabilities: SCOPES }, apiToken: null });
    const { text, token } = await status(r);
    expect(token).toBeNull();
    expect(text).toContain('not an API token');
  });

  it('a backend without token scopes is not asked', async () => {
    const r = await rig({ meta: { capabilities: ['meta'] } });
    const { text, token } = await status(r);
    expect(token).toBeUndefined();
    expect(paths(r).filter((path) => path.startsWith('/api/v1/auth/api-tokens'))).toEqual([]);
    expect(text).not.toContain('API token');
  });
});
