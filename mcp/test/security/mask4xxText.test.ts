// The text a 4xx answer quotes to the model passes the same shape mask as any text of a third party: a Bearer
// header, a JWT, a `key=value` pair, a cookie, an address with `user:pass@` and a long hex token are hidden in the
// tool text, the data, the state file (journal) and the server log; a registered secret still is; an ordinary
// validation message comes through unchanged. A 5xx and a 401 show no text at all, as before.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { projectGet } from '../../src/tools/project/get.js';
import { registerLookupRoutes } from '../fake-backend/routes/lookup.js';
import { registerProjectRoutes } from '../fake-backend/routes/projects.js';
import { seedSklep } from '../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../golden/index.js';
import { toolRig, type ToolRig } from '../helpers/rig.js';

const JWT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4ifQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
const HEX = '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b';
const SECRETS = [
  {
    name: 'a Bearer header',
    value: 'Bearer abcDEF123456ghiJKL7890mnoPQR',
    needle: 'abcDEF123456ghiJKL7890mnoPQR',
  },
  { name: 'a JWT', value: JWT, needle: 'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c' },
  {
    name: 'an api_key pair',
    value: 'api_key=sk_live_51HxyzABCdefGHI',
    needle: 'sk_live_51HxyzABCdefGHI',
  },
  {
    name: 'a Set-Cookie value',
    value: 'Set-Cookie: session=7a8b9c0d1e2f3a4b5c6d7e8f; Path=/',
    needle: '7a8b9c0d1e2f3a4b5c6d7e8f',
  },
  {
    name: 'an address with user:pass@',
    value: 'https://deploy:hunter2pass@git.example.com/repo',
    needle: 'hunter2pass',
  },
  { name: 'a 40-character hex token', value: `token ${HEX}`, needle: HEX },
] as const;

const BOUND = {
  'loadcraft/project.json': JSON.stringify({
    schema: 1,
    url: 'https://app.loadcraft.io',
    project: { id: SKLEP_IDS.project, name: 'sklep' },
  }),
};

async function rig(): Promise<ToolRig> {
  return toolRig({
    tools: [projectGet],
    world: (fake) => {
      registerLookupRoutes(fake);
      registerProjectRoutes(fake);
      seedSklep(fake.store, { stage: 'project' });
    },
    files: BOUND,
  });
}

const ROUTE = '/api/v1/projects/{project_id}';

function stateText(r: ToolRig): string {
  try {
    return readFileSync(join(r.workspace, 'loadcraft/.cache/state.json'), 'utf8');
  } catch {
    return '';
  }
}

describe('the quoted text of a 4xx answer passes the shape mask', () => {
  describe.each([400, 403, 409, 422])('status %i', (status) => {
    it.each(SECRETS)('hides $name in the text, the data, the state and the log', async (item) => {
      const r = await rig();
      r.fake.faults.next('GET', ROUTE, {
        status,
        // a 422 of the contract is FastAPI's validation list; the others carry the backend's envelope
        body:
          status === 422
            ? {
                detail: [
                  {
                    loc: ['query', 'x'],
                    msg: `rejected: ${item.value} was sent`,
                    type: 'value_error',
                  },
                ],
              }
            : {
                detail: `rejected: ${item.value} was sent`,
                error: 'invalid',
                field: { echo: item.value },
              },
      });
      const result = await r.call('project_get', {});
      expect(result.isError, result.text).toBe(true);
      expect(result.text).toContain('rejected:');
      expect(result.text).toContain('[redacted]');
      const everything = [
        result.text,
        JSON.stringify(result.structured ?? null),
        JSON.stringify(result.outcome ?? null),
        stateText(r),
        r.lines.join('\n'),
      ].join('\n');
      expect(everything).not.toContain(item.needle);
    });
  });

  it('keeps an ordinary validation message unchanged', async () => {
    const r = await rig();
    const message = "column 'password' carries a secret; field required: name";
    r.fake.faults.next('GET', ROUTE, { status: 409, body: { detail: message } });
    const result = await r.call('project_get', {});
    expect(result.isError).toBe(true);
    expect(result.text).toContain(message);
  });

  it('still shows no text of a 5xx or a 401', async () => {
    for (const status of [500, 401]) {
      const r = await rig();
      r.fake.faults.next('GET', ROUTE, { status, body: { detail: 'plain words of the server' } });
      const result = await r.call('project_get', {});
      expect(result.isError).toBe(true);
      expect(result.text).not.toContain('plain words of the server');
    }
  });
});
