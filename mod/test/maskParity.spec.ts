// Vitest file (see capabilities.spec.ts for why it is not named *.test.ts).
//
// One mask, two doors: the text of the card component (`SafeText`) and the text a tool of the
// server hands the model are masked by the same code. The same corpus goes through both: the
// secret scope of a call followed by the shape mask (what the server does with a text), and the
// sieve of the card component. The outputs must be equal, and the sentinels must be gone.
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { maskText } from '../../mcp/src/security/traceMask.js';
import { CallSecretScope } from '../../mcp/src/workspace/secrets.js';
import { sieve } from '../src/card/safe.js';

const REPO = resolve(import.meta.dirname, '..', '..');
// esbuild is a dev dependency of the server package (the build scripts take it from there too).
const { build } = createRequire(resolve(REPO, 'mcp', 'package.json'))('esbuild') as {
  build: (options: object) => Promise<{ outputFiles: { text: string }[] }>;
};

const CANARY = 'CANARY-SECRET-7f3a';
const PASSWORD = 'Pw-hunter2-Zq9!';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1rwW0gZ';

interface Case {
  readonly name: string;
  readonly secrets: readonly string[];
  readonly text: string;
  /** Substrings that must not survive in the masked text. */
  readonly gone: readonly string[];
}

const percent = encodeURIComponent('a b/c+d=ń');
const base64 = Buffer.from(`user:${PASSWORD}`).toString('base64');

const CORPUS: readonly Case[] = [
  { name: 'a registered token', secrets: [CANARY], text: `id ${CANARY} end`, gone: [CANARY] },
  {
    name: 'a registered token twice, side by side',
    secrets: [CANARY],
    text: `${CANARY}${CANARY}`,
    gone: [CANARY],
  },
  {
    name: 'a registered password in a sentence',
    secrets: [PASSWORD],
    text: `login failed for anna with ${PASSWORD} twice`,
    gone: [PASSWORD],
  },
  {
    name: 'a registered value percent-encoded',
    secrets: ['a b/c+d=ń'],
    text: `GET /x?v=${percent}&w=1`,
    gone: [percent],
  },
  {
    name: 'a registered value inside a Basic header',
    secrets: [`user:${PASSWORD}`],
    text: `Authorization: Basic ${base64}`,
    gone: [base64],
  },
  {
    name: 'a registered value cut by a view',
    secrets: [CANARY],
    text: `value ${CANARY.slice(0, 10)}…`,
    gone: [CANARY.slice(0, 10)],
  },
  {
    name: 'a short registered value only as a word',
    secrets: ['test'],
    text: 'password test rejected, run_start fine',
    gone: [],
  },
  {
    name: 'an Authorization header value, no secret registered',
    secrets: [],
    text: 'refused the header Authorization: Bearer abc.def-123456789',
    gone: ['abc.def-123456789'],
  },
  {
    name: 'a bare Bearer credential',
    secrets: [],
    text: `sent Bearer ${JWT} and went on`,
    gone: [JWT],
  },
  {
    name: 'an api key header',
    secrets: [],
    text: 'sent x-api-key=sk_live_0123456789abcdef and went on',
    gone: ['sk_live_0123456789abcdef'],
  },
  {
    name: 'a password after its name',
    secrets: [],
    text: 'password: Hunter2!x9 was in the form',
    gone: ['Hunter2!x9'],
  },
  {
    name: 'a JSON Web Token on its own',
    secrets: [],
    text: `the token ${JWT} came back`,
    gone: [JWT],
  },
  {
    name: 'the credentials of an address',
    secrets: [],
    text: 'open https://anna:s3cr3tPass9@shop.example.com/cart?sig=abcdef0123456789 now',
    gone: ['s3cr3tPass9', 'abcdef0123456789'],
  },
  {
    name: 'a cookie value',
    secrets: [],
    text: 'Cookie: session=0123456789abcdef0123456789abcdef; theme=dark',
    gone: ['0123456789abcdef0123456789abcdef'],
  },
  {
    name: 'text of the target that holds a registered value and a shape',
    secrets: [CANARY],
    text: `The page said: token=${CANARY}-x and password: Hunter2!x9`,
    gone: [CANARY, 'Hunter2!x9'],
  },
  {
    name: 'plain words that are no secret',
    secrets: [CANARY],
    text: 'The run passed 12 of 14 checks in 3.2 s on /api/orders',
    gone: [],
  },
];

function serverMask(secrets: readonly string[], text: string): string {
  const scope = new CallSecretScope({ registerSecret: () => undefined });
  for (const value of secrets) scope.add(value);
  return maskText(scope.scrub(text)).text;
}

describe('SafeText masks like the server', () => {
  for (const item of CORPUS) {
    it(`${item.name}: the same output`, () => {
      const scope = new CallSecretScope({ registerSecret: () => undefined });
      for (const value of item.secrets) scope.add(value);
      const card = sieve((text) => scope.scrub(text)).text(item.text, 400);
      const server = serverMask(item.secrets, item.text);
      expect(card).toBe(server);
      for (const word of item.gone) expect(card).not.toContain(word);
    });
  }

  it('the corpus masks something: at least one case changes the text', () => {
    const changed = CORPUS.filter((item) => serverMask(item.secrets, item.text) !== item.text);
    expect(changed.length).toBeGreaterThanOrEqual(10);
  });

  it('a card with no secrets registered still hides the shapes of a credential', () => {
    expect(sieve().text('Authorization: Bearer abc.def-123456789')).not.toContain('abc.def');
  });
});

describe('the mask core has no Node', () => {
  it('the card component bundles for a neutral platform with no node: module', async () => {
    const result = await build({
      absWorkingDir: REPO,
      entryPoints: ['mod/src/card/safe.ts'],
      bundle: true,
      write: false,
      platform: 'neutral',
      format: 'esm',
      target: 'es2023',
      logLevel: 'silent',
    });
    const text = result.outputFiles.map((file) => file.text).join('\n');
    expect(text).not.toMatch(/node:|\bBuffer\b|\brequire\(|\bprocess\./);
    expect(text).toContain('[redacted]');
  });
});
