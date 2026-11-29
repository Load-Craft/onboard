// `traffic_create_token` (module traffic): the first tool that issues a secret, on the gate of a tool
// that issues one (level 3, reason secret). The card reads the tokens and refuses a name that is taken;
// the person's yes creates the token, and its secret goes to one file, mode 0600, never overwritten, in a
// folder git ignores. The secret reaches no other place: not the answer, not the data, not the card, not
// the state, not the journal or its detail, not an error, not any encoding of it. These tests come first
// and are adversarial: they look for the secret everywhere, and for the ways the file write can fail.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { trafficCreateToken } from '../../../src/tools/traffic/createToken.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import {
  ISSUED_SECRET,
  ISSUED_TOKEN_ID,
  planTokenIssue,
  seedTrafficTokens,
  type TokenIssue,
} from '../../fake-backend/routes/traffic.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedSklep } from '../../fake-backend/worlds/sklep.js';
import { SKLEP_IDS } from '../../golden/index.js';
import { BACKEND_CANARY, CANARY, CANARY_PREFIX_LENGTH } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const TOOL = 'traffic_create_token';
const PROJECT = SKLEP_IDS.project;
const TOKENS_PATH = '/api/v1/projects/{project_id}/production-traffic/tokens';
const SECRET_DIR = 'loadcraft/secrets';
const FILE = `${SECRET_DIR}/traffic-push-${ISSUED_TOKEN_ID}.env`;

const TOKENS = [
  {
    id: '0d0c7034-0005-4000-8000-000000000001',
    label: 'nightly-sender',
    prefix: 'lcp_abcd',
    created_at: '2026-11-10T08:00:00Z',
    created_by: 'someone',
    last_used_at: null,
    revoked_at: null,
  },
  {
    id: '0d0c7034-0005-4000-8000-000000000002',
    label: 'old-sender',
    prefix: 'lcp_wxyz',
    created_at: '2026-10-01T08:00:00Z',
    created_by: 'someone',
    last_used_at: null,
    revoked_at: '2026-10-20T08:00:00Z',
  },
];

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly issue?: TokenIssue;
  readonly files?: Readonly<Record<string, string>>;
  readonly setup?: (fake: Fake) => void;
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [trafficCreateToken],
    world: (fake: Fake) => {
      registerAllRoutes(fake);
      seedSklep(fake.store, { stage: 'project' });
      seedTrafficTokens(fake.store, PROJECT, TOKENS);
      if (options.issue !== undefined) planTokenIssue(fake.store, PROJECT, options.issue);
      options.setup?.(fake);
    },
    clock: createTestClock(Date.parse('2026-11-28T10:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'sklep' },
      }),
      ...options.files,
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const call = (r: ToolRig, args: Record<string, unknown> = { name: 'ci-pusher' }) =>
  r.call(TOOL, args);
const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const creates = (r: ToolRig) =>
  r.fake.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/production-traffic/tokens'));
const revokes = (r: ToolRig) =>
  r.fake.calls.filter(
    (c) => c.method === 'DELETE' && c.path.includes('/production-traffic/tokens/'),
  );
const tokenRow = (r: ToolRig, id: string) =>
  r.fake.store
    .collection<{ id: string; token: { revoked_at: string | null } }>('traffic_tokens')
    .get(id);
const abs = (r: ToolRig, rel: string): string => join(r.workspace, rel);
const stateFile = (r: ToolRig): string => abs(r, 'loadcraft/.cache/state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};

// ---- the search for the secret -----------------------------------------------------------------

/** The secret as it may turn up: raw, in the encodings a log or a proxy would use, and in long pieces. */
function shapes(secret: string): string[] {
  const out = new Set<string>([
    secret,
    Buffer.from(secret).toString('base64'),
    Buffer.from(secret).toString('base64').replaceAll('=', ''),
    Buffer.from(secret).toString('base64url'),
    Buffer.from(secret).toString('hex'),
    encodeURIComponent(secret),
    JSON.stringify(secret).slice(1, -1),
    [...secret].reverse().join(''),
  ]);
  // a piece of nine characters or more is a leak of the secret, whatever its place
  for (let at = 0; at + 9 <= secret.length; at += 1) out.add(secret.slice(at, at + 9));
  return [...out];
}

function filesUnder(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile()) found.push(path);
    }
  };
  walk(root);
  return found;
}

/** Fails when any shape of `secret` is in `text`; `where` names the place. */
function expectNoSecret(where: string, text: string, secret = ISSUED_SECRET): void {
  for (const shape of shapes(secret)) {
    if (text.includes(shape))
      throw new Error(`the secret leaked into ${where}: "${shape.slice(0, 4)}…"`);
  }
}

/** Every place but the secret file: the workspace, the log of the server, the answers. */
function expectNoSecretAnywhere(r: ToolRig, results: readonly RigCallResult[]): void {
  const secretFile = abs(r, FILE);
  for (const file of filesUnder(r.workspace)) {
    if (file === secretFile) continue;
    expectNoSecret(`the file ${relative(r.workspace, file)}`, readFileSync(file, 'utf8'));
  }
  expectNoSecret('the log of the server', JSON.stringify(r.logRecords()));
  results.forEach((result, index) => {
    expectNoSecret(`the text of call ${String(index + 1)}`, result.text);
    expectNoSecret(
      `the outcome of call ${String(index + 1)}`,
      JSON.stringify(result.outcome ?? null),
    );
  });
}

async function created(
  options: Options = {},
  args: Record<string, unknown> = { name: 'ci-pusher' },
): Promise<{ r: ToolRig; card: RigCallResult; done: RigCallResult }> {
  const r = await rig(options);
  const card = await call(r, args);
  const done = await call(r, args);
  return { r, card, done };
}

interface Data {
  readonly token_id: string;
  readonly name: string;
  readonly prefix: string | null;
  readonly path: string;
  readonly created_at: string;
}

// ---- adversarial: the secret ----------------------------------------------------------------------

describe('traffic_create_token: the secret is in one file and nowhere else', () => {
  it('after the yes the secret is in the file and in no other place, in no encoding', async () => {
    const { r, card, done } = await created();
    expect(done.isError, done.text).toBe(false);
    const data = await call(r, { name: 'ci-pusher', format: 'data' });
    expect(readFileSync(abs(r, FILE), 'utf8')).toBe(`LOADCRAFT_INGEST_TOKEN=${ISSUED_SECRET}\n`);
    expectNoSecretAnywhere(r, [card, done, data]);
  });

  it('the data of the result has the fields of the contract and nothing that shows the secret or its size', async () => {
    const r = await rig();
    const args = { name: 'ci-pusher', format: 'data' };
    await call(r, args);
    const done = await call(r, args);
    expect(done.isError, done.text).toBe(false);
    const data = dataOf<Data>(done);
    expect(Object.keys(data ?? {}).sort()).toEqual([
      'created_at',
      'name',
      'path',
      'prefix',
      'token_id',
    ]);
    expect(data).toMatchObject({
      token_id: ISSUED_TOKEN_ID,
      name: 'ci-pusher',
      path: FILE,
      created_at: '2026-11-28T10:00:00Z',
    });
    // a prefix as long as the documented 14 characters is a piece of the secret: not shown at all
    expect(data?.prefix).toBeNull();
    expectNoSecret('the data', JSON.stringify(data));
    expect(JSON.stringify(data)).not.toMatch(/length|size|hash|digest/iu);
  });

  it('a short prefix, as the list shows it, is shown whole', async () => {
    const r = await rig({ issue: { prefix: 'lcp_abcd' } });
    const args = { name: 'ci-pusher', format: 'data' };
    await call(r, args);
    expect(dataOf<Data>(await call(r, args))?.prefix).toBe('lcp_abcd');
  });

  it('the text names the file, the revoking, and says the secret is shown nowhere else', async () => {
    const { done } = await created();
    expect(done.text.split('\n')).toEqual([
      `Push token "ci-pusher" created. Its secret is in ${FILE}: give that file to the system that pushes traffic; it is shown nowhere else.`,
      `To revoke it: traffic_delete with kind "token" and item_id ${ISSUED_TOKEN_ID}.`,
    ]);
  });

  it('the file is mode 0600, in a folder that git ignores, and the folder is not world-readable', async () => {
    const { r } = await created();
    expect(statSync(abs(r, FILE)).mode & 0o777).toBe(0o600);
    expect(readFileSync(abs(r, `${SECRET_DIR}/.gitignore`), 'utf8')).toBe('*\n');
    expect(statSync(abs(r, SECRET_DIR)).mode & 0o077).toBe(0);
  });

  it('the journal entry holds the template and the path, and its detail holds no secret', async () => {
    const { r, card, done } = await created();
    const entry = loggedCalls(r).at(-1);
    expect(entry).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Create a traffic push token',
      result: `token ci-pusher created; secret in ${FILE}`,
      consent: { via: 'client_dialog' },
      undo: { tool: 'traffic_delete', args: { kind: 'token', item_id: ISSUED_TOKEN_ID } },
    });
    expectNoSecret('the entry of the journal', JSON.stringify(entry));
    expectNoSecretAnywhere(r, [card, done]);
  });

  it('the state holds nothing of the call but the journal: no ids, no choices, no card left', async () => {
    const { r } = await created();
    expect(kept(r)).toEqual([]);
    const state = readFileSync(stateFile(r), 'utf8');
    expect(state).not.toContain(ISSUED_SECRET);
    expect(state).not.toContain('LOADCRAFT_INGEST_TOKEN');
  });

  it('the card says where the secret will go and holds no secret, before the token exists', async () => {
    const r = await rig();
    const card = await call(r);
    expect(card.isError, card.text).toBe(false);
    const lines = card.text.split('\n');
    expect(lines[0]).toBe('Consent needed (level 3) · Create a traffic push token');
    expect(lines).toContain('  Name: ci-pusher');
    expect(lines).toContain(
      '  Secret written to: loadcraft/secrets/traffic-push-<id>.env (mode 0600, ignored by git)',
    );
    expect(lines).toContain('  Active push tokens now: 1');
    expect(lines.at(-2)).toMatch(/secret/u);
    expect(creates(r)).toEqual([]);
    expect(existsSync(abs(r, SECRET_DIR))).toBe(false);
    expectNoSecret('the card', card.text);
  });
});

// ---- adversarial: when the write goes wrong -----------------------------------------------------

describe('traffic_create_token: the token was issued and the file cannot be written', () => {
  const none = (r: ToolRig): void => {
    expect(creates(r)).toHaveLength(1);
    expect(revokes(r)).toHaveLength(1);
    expect(revokes(r)[0]?.path).toBe(
      `/api/v1/projects/${PROJECT}/production-traffic/tokens/${ISSUED_TOKEN_ID}`,
    );
    expect(tokenRow(r, ISSUED_TOKEN_ID)?.token.revoked_at).not.toBeNull();
  };

  it('a file that exists is never overwritten: the new token is revoked and the error says so', async () => {
    const r = await rig({ files: { [FILE]: 'KEEP\n' } });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('traffic_token_file_failed');
    expect(readFileSync(abs(r, FILE), 'utf8')).toBe('KEEP\n');
    none(r);
    expect(result.text).toContain('revoked');
    expectNoSecretAnywhere(r, [result]);
    expect(kept(r)).toEqual([]);
  });

  it('a symlink in the place of the file is not followed, and what it points at is left as it is', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'lc-out-'));
    writeFileSync(join(outside, 'planted.env'), 'KEEP\n');
    const r = await rig();
    mkdirSync(abs(r, SECRET_DIR), { recursive: true });
    symlinkSync(join(outside, 'planted.env'), abs(r, FILE));
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('traffic_token_file_failed');
    expect(readFileSync(join(outside, 'planted.env'), 'utf8')).toBe('KEEP\n');
    none(r);
    expectNoSecret('the answer', result.text);
  });

  it('a folder of secrets that is a symlink out of the project is refused: nothing is written outside', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'lc-out-'));
    const r = await rig();
    mkdirSync(abs(r, 'loadcraft'), { recursive: true });
    symlinkSync(outside, abs(r, SECRET_DIR));
    await call(r);
    const result = await call(r);
    expect(result.isError, result.text).toBe(true);
    expect(readdirSync(outside)).toEqual([]);
    none(r);
    expectNoSecretAnywhere(r, [result]);
    for (const file of filesUnder(outside)) expectNoSecret(file, readFileSync(file, 'utf8'));
  });

  it('a folder that cannot be made (a file in its place): token revoked, clear error', async () => {
    const r = await rig({ files: { [SECRET_DIR]: 'not a folder' } });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('traffic_token_file_failed');
    none(r);
    expectNoSecretAnywhere(r, [result]);
  });

  it('a folder that cannot be written to: token revoked, clear error', async () => {
    const r = await rig();
    mkdirSync(abs(r, SECRET_DIR), { recursive: true });
    chmodSync(abs(r, SECRET_DIR), 0o500);
    try {
      await call(r);
      const result = await call(r);
      // a process that may write anyway (root) makes no failure to test
      if (result.isError) {
        expect(code(result)).toBe('traffic_token_file_failed');
        none(r);
        expectNoSecretAnywhere(r, [result]);
      }
    } finally {
      chmodSync(abs(r, SECRET_DIR), 0o700);
    }
  });

  it('when the revoking fails too, the error says which token to revoke by hand, and still has no secret', async () => {
    const r = await rig({ files: { [FILE]: 'KEEP\n' } });
    await call(r);
    r.fake.faults.next(
      'DELETE',
      '/api/v1/projects/{project_id}/production-traffic/tokens/{token_id}',
      { status: 500, body: { detail: `cannot revoke ${ISSUED_SECRET}` } },
    );
    const result = await call(r);
    expect(code(result), result.text).toBe('traffic_token_file_failed');
    expect(result.text).toContain(ISSUED_TOKEN_ID);
    expect(result.text).toMatch(/revoke it/iu);
    expectNoSecretAnywhere(r, [result]);
  });

  it('a 500 that quotes the secret does not leak it, on the way in or on the way out', async () => {
    const r = await rig({ files: { [FILE]: 'KEEP\n' } });
    await call(r);
    r.fake.faults.next('DELETE', `${TOKENS_PATH}/{token_id}`, {
      status: 500,
      body: { detail: `boom ${ISSUED_SECRET} ${Buffer.from(ISSUED_SECRET).toString('base64')}` },
    });
    const result = await call(r);
    expect(result.isError).toBe(true);
    expectNoSecretAnywhere(r, [result]);
    const other = await rig();
    await call(other);
    other.fake.faults.next('POST', TOKENS_PATH, {
      status: 500,
      body: { detail: `boom, key ${CANARY}` },
    });
    const failed = await call(other);
    expect(failed.isError).toBe(true);
    expect(failed.text).not.toContain(CANARY);
    expect(creates(other)).toHaveLength(1);
    expect(existsSync(abs(other, SECRET_DIR))).toBe(false);
    expect(kept(other)).toEqual([]);
  });

  it('a backend that issues no secret: the token is revoked and nothing is written', async () => {
    const r = await rig({ issue: { secret: '' } });
    await call(r);
    const result = await call(r);
    expect(code(result), result.text).toBe('traffic_token_no_secret');
    none(r);
    expect(existsSync(abs(r, FILE))).toBe(false);
  });

  it('a token id that is not a safe file name is never used as one', async () => {
    const r = await rig({ issue: { id: '../../escape' } });
    await call(r);
    const result = await call(r);
    expect(result.isError, result.text).toBe(true);
    expect(existsSync(join(r.workspace, '..', 'escape.env'))).toBe(false);
    expect(revokes(r)).toHaveLength(1);
  });
});

// ---- the card and the decision ---------------------------------------------------------------------

describe('traffic_create_token: the card and the decision', () => {
  it('carries its catalog entry, is on the gate of a tool that issues a secret, and is not pre-allowed', () => {
    expectCatalogEntry(trafficCreateToken);
    expect(trafficCreateToken.implemented).toBe(true);
    expect(trafficCreateToken.onCard).toBe(true);
    expect(trafficCreateToken.catalog.install_allow).toBe(false);
    expect(trafficCreateToken.catalog.secret).toBe(true);
    expect(trafficCreateToken.meta?.['anthropic/requiresUserInteraction']).toBe(true);
  });

  it('a name that an active token has is refused before any question; a revoked one may be used again', async () => {
    const who = person();
    const r = await rig({ who });
    for (const name of ['nightly-sender', ' Nightly-Sender ']) {
      const result = await call(r, { name });
      expect(code(result), result.text).toBe('traffic_token_name_taken');
    }
    expect(who.asked).toEqual([]);
    expect(creates(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
    const reuse = await call(r, { name: 'old-sender' });
    expect(reuse.isError, reuse.text).toBe(false);
  });

  it('no, a closed dialog and a session with no person create nothing', async () => {
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await rig({ who: person(answer) });
      await call(r);
      expect(code(await call(r))).toBe('consent_missing');
      expect(creates(r)).toEqual([]);
      expect(existsSync(abs(r, SECRET_DIR))).toBe(false);
      expect(kept(r)).toEqual([]);
    }
    const mute = await rig({ who: null });
    for (let n = 0; n < 2; n += 1) expect(code(await call(mute))).toBe('consent_missing');
    expect(creates(mute)).toEqual([]);
    expect(existsSync(abs(mute, SECRET_DIR))).toBe(false);
  });

  it('arguments outside the catalog and bad names are refused, nothing is read or sent', async () => {
    const who = person();
    const r = await rig({ who });
    for (const args of [
      { name: 'x', label: 'y' },
      { name: 'x', confirm: true },
      { name: 'x', project_id: PROJECT },
      { name: 'x', secret: 'abc' },
      { name: 'x', path: '/tmp/out.env' },
      { name: 'x', file: '../out.env' },
      {},
      { name: '' },
      { name: 'x'.repeat(101) },
    ]) {
      expect((await call(r, args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect(who.asked).toEqual([]);
    expect(creates(r)).toEqual([]);
  });

  it('the active tokens changed after the card is a new card; the yes then creates nothing', async () => {
    const who = person();
    const r = await rig({ who });
    await call(r);
    seedTrafficTokens(r.fake.store, PROJECT, [
      { ...TOKENS[0]!, id: '0d0c7034-0005-4000-8000-000000000009', label: 'another' },
    ]);
    const next = await call(r);
    expect(next.isError, next.text).toBe(false);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(creates(r)).toEqual([]);
  });

  it('a name that was taken between the card and the yes is refused after it: nothing is created', async () => {
    const r = await rig();
    await call(r);
    seedTrafficTokens(r.fake.store, PROJECT, [
      { ...TOKENS[0]!, id: '0d0c7034-0005-4000-8000-00000000000a', label: 'ci-pusher' },
    ]);
    const result = await call(r);
    expect(result.isError).toBe(true);
    expect(creates(r)).toEqual([]);
    expect(existsSync(abs(r, SECRET_DIR))).toBe(false);
  });

  it('answers in Polish', async () => {
    const { card, done } = await created({ locale: 'pl' });
    expect(card.text.split('\n')[0]).toBe(
      'Potrzebna zgoda (poziom 3) · Utworzenie tokenu do wysyłania ruchu',
    );
    expect(done.text.split('\n')[0]).toBe(
      `Token „ci-pusher” utworzony. Jego sekret jest w ${FILE}: przekaż ten plik systemowi, który wysyła ruch; nigdzie indziej go nie ma.`,
    );
  });

  it('secrets in the name do not reach the card, the data or the state', async () => {
    const name = `password: ${BACKEND_CANARY}`;
    const r = await rig();
    const args = { name };
    const card = await call(r, args);
    const done = await call(r, { ...args, format: 'data' });
    for (const text of [card.text, done.text, readFileSync(stateFile(r), 'utf8')]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    }
  });
});
