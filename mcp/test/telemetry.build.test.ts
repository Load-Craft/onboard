// The telemetry exists in the development build only. The shipped bundle has none of it (no OpenTelemetry
// byte, no span name, no switch), the dependencies of the product did not grow, and the development
// build behaves: off without its switch (nothing imported, nothing on the network), on towards a
// receiver on this machine with the switch, never towards another host, and never with a secret in
// what it sends. `npm run build:dev` writes a plugin folder that holds the pieces and no value.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { registerAllRoutes } from './fake-backend/routes/index.js';
import { startFake, type Fake } from './fake-backend/server.js';
import { seedShop } from './fake-backend/worlds/shop.js';
import { SHOP_IDS } from './golden/index.js';
import { assertNoCanary, CANARY } from './helpers/canary.js';
import { createTestClock } from './helpers/clock.js';

const MCP = resolve(import.meta.dirname, '..');
const REPO = resolve(MCP, '..');
const DIST = join(MCP, 'dist');

interface BuildScripts {
  buildTo(outfile: string, entry?: string, options?: { telemetry?: boolean }): Promise<void>;
}
interface DevScripts {
  buildDev(out?: string): Promise<string>;
  devMcpConfig(shipped: unknown): {
    mcpServers: Record<string, { env: Record<string, string> }>;
  };
  OBS_ENDPOINT: string;
}
const scripts = async <T>(name: string): Promise<T> =>
  (await import(pathToFileURL(join(MCP, 'scripts', name)).href)) as T;

// (A comment of the MCP SDK says "OpenTelemetry" in three places; the product does not use the libraries.)
const FORBIDDEN_IN_PRODUCT = [
  '@opentelemetry',
  'OTLPTraceExporter',
  'otlp',
  'loadcraft-plugin',
  'LOADCRAFT_OTEL',
  'lc.tool',
  'lc.http',
  'lc.poll',
  'lc.consent',
  'src/telemetry/observe',
  'src/telemetry/otel',
  'src/telemetry/start',
  'src/telemetry/allowList',
];

const packageJson = (): {
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  scripts: Record<string, string>;
} => JSON.parse(readFileSync(join(MCP, 'package.json'), 'utf8')) as never;

describe('the shipped plugin', () => {
  it.each(['server.mjs', 'demo-backend.mjs'])('dist/%s has no telemetry in it', (file) => {
    const text = readFileSync(join(DIST, file), 'utf8');
    for (const word of FORBIDDEN_IN_PRODUCT) {
      expect(text.toLowerCase(), word).not.toContain(word.toLowerCase());
    }
  });

  it('dist/server.mjs holds the empty seam and nothing else of src/telemetry', () => {
    const text = readFileSync(join(DIST, 'server.mjs'), 'utf8');
    expect([...text.matchAll(/^\/\/ (src\/telemetry\/\S+)$/gmu)].map((match) => match[1])).toEqual([
      'src/telemetry/seam.off.ts',
    ]);
  });

  it('its dependencies are the four it had, and none of OpenTelemetry', () => {
    expect(packageJson().dependencies).toEqual({
      '@modelcontextprotocol/server': '2.4.0',
      'openapi-fetch': '0.17.0',
      ws: '8.23.0',
      zod: '4.6.7',
    });
  });

  it('the OpenTelemetry packages are development dependencies, each pinned to one version', () => {
    const dev = Object.entries(packageJson().devDependencies).filter(([name]) =>
      name.startsWith('@opentelemetry/'),
    );
    expect(dev.map(([name]) => name).sort()).toEqual([
      '@opentelemetry/api',
      '@opentelemetry/core',
      '@opentelemetry/exporter-trace-otlp-http',
      '@opentelemetry/resources',
      '@opentelemetry/sdk-trace-base',
    ]);
    for (const [name, version] of dev) expect(version, name).toMatch(/^\d+\.\d+\.\d+$/u);
  });

  it('is not named by the development plugin folder: that folder is not committed', () => {
    const ignored = execFileSync(
      'git',
      ['-C', REPO, 'check-ignore', 'dev/plugin/mcp/servers.json'],
      {
        encoding: 'utf8',
      },
    );
    expect(ignored).toContain('dev/plugin');
  });
});

describe('the development build', () => {
  let dir = '';
  let bundle = '';
  let fake: Fake;
  let receiver: { url: string; bodies: string[]; close(): Promise<void> };
  let workspace = '';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lc-telemetry-build-'));
    bundle = join(dir, 'server.mjs');
    await (
      await scripts<BuildScripts>('build.mjs')
    ).buildTo(bundle, 'src/server.ts', {
      telemetry: true,
    });
    fake = await startFake({
      clock: createTestClock(Date.parse('2026-11-22T11:00:00Z')),
      scope: 'manual',
    });
    registerAllRoutes(fake);
    seedShop(fake.store, { stage: 'executed' });
    workspace = join(dir, 'workspace');
    await mkdir(join(workspace, 'loadcraft'), { recursive: true });
    await writeFile(
      join(workspace, 'loadcraft', 'project.json'),
      JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: SHOP_IDS.project, name: 'shop' },
      }),
    );
    const bodies: string[] = [];
    const server: Server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        bodies.push(
          `${request.method ?? ''} ${request.url ?? ''}\n${Buffer.concat(chunks).toString('utf8')}`,
        );
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end('{}');
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    receiver = {
      url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
      bodies,
      close: () => new Promise<void>((done) => server.close(() => done())),
    };
  });

  afterAll(async () => {
    await receiver.close();
    await fake.close();
    await rm(dir, { recursive: true, force: true });
  });

  /** One call of `process_get_status` on the bundle with the given environment; the client is closed at the end. */
  async function runWith(env: Record<string, string>): Promise<string> {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [bundle],
      stderr: 'pipe',
      env: {
        LOADCRAFT_API_URL: `${fake.url}/api/v1`,
        LOADCRAFT_API_TOKEN: CANARY,
        LOADCRAFT_WORKSPACE: workspace,
        ...env,
      },
    });
    const client = new Client({ name: 'telemetry-build', version: '1.0.0' });
    let stderr = '';
    transport.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    try {
      await client.connect(transport);
      const result = await client.callTool({ name: 'process_get_status', arguments: {} });
      expect(result.isError ?? false).toBe(false);
    } finally {
      await client.close();
    }
    return stderr;
  }

  it('holds the OpenTelemetry code (so the check on the shipped bundle can fail)', () => {
    const text = readFileSync(bundle, 'utf8');
    expect(text).toContain('@opentelemetry');
    expect(text).toContain('loadcraft-plugin');
  });

  it('with the switch off sends nothing, though an endpoint is given', async () => {
    receiver.bodies.length = 0;
    await runWith({ LOADCRAFT_OTEL_ENDPOINT: receiver.url });
    await new Promise((done) => setTimeout(done, 1500));
    expect(receiver.bodies).toEqual([]);
  }, 30_000);

  it('standard OpenTelemetry variables switch nothing on', async () => {
    receiver.bodies.length = 0;
    await runWith({
      OTEL_EXPORTER_OTLP_ENDPOINT: receiver.url,
      OTEL_TRACES_EXPORTER: 'otlp',
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    });
    await new Promise((done) => setTimeout(done, 1500));
    expect(receiver.bodies).toEqual([]);
  }, 30_000);

  it('with the switch on sends the spans to the receiver on this machine, and none holds a secret', async () => {
    receiver.bodies.length = 0;
    await runWith({ LOADCRAFT_OTEL: '1', LOADCRAFT_OTEL_ENDPOINT: receiver.url });
    // the server flushes when its client closes; allow it a moment
    for (let waited = 0; waited < 5000 && receiver.bodies.length === 0; waited += 100) {
      await new Promise((done) => setTimeout(done, 100));
    }
    expect(receiver.bodies.length).toBeGreaterThan(0);
    const text = receiver.bodies.join('\n');
    for (const body of receiver.bodies) expect(body.startsWith('POST /v1/traces\n')).toBe(true);
    expect(text).toContain('loadcraft-plugin');
    expect(text).toContain('lc.tool');
    expect(text).toContain('process_get_status');
    expect(text).toContain('lc.http');
    assertNoCanary(text);
  }, 30_000);

  it('with the switch on and an endpoint on another host starts without telemetry and says why, without the address', async () => {
    receiver.bodies.length = 0;
    const stderr = await runWith({
      LOADCRAFT_OTEL: '1',
      LOADCRAFT_OTEL_ENDPOINT: 'http://collector.example.com:4320',
    });
    expect(stderr).toContain('telemetry stays off');
    expect(stderr).not.toContain('collector.example.com');
    expect(receiver.bodies).toEqual([]);
  }, 30_000);
});

describe('npm run build:dev', () => {
  let out = '';
  let dir = '';

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lc-dev-plugin-'));
    out = join(dir, 'plugin');
    await (await scripts<DevScripts>('build-dev.mjs')).buildDev(out);
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const filesUnder = (folder: string): string[] =>
    readdirSync(folder).flatMap((name) => {
      const path = join(folder, name);
      return statSync(path).isDirectory() ? filesUnder(path) : [path];
    });

  it('writes the layout Claude Code loads with --plugin-dir', () => {
    for (const path of [
      '.claude-plugin/plugin.json',
      'mcp/servers.json',
      'hooks/hooks.json',
      'hooks/session-start.mjs',
      'mod/register.js',
      'mod/types/index.d.ts',
      'mcp/dist/server.mjs',
      'mcp/dist/demo-backend.mjs',
      'skills',
    ]) {
      expect(existsSync(join(out, path)), path).toBe(true);
    }
    const manifest = JSON.parse(
      readFileSync(join(out, '.claude-plugin', 'plugin.json'), 'utf8'),
    ) as { name: string };
    expect(manifest.name).toBe('loadcraft');
  });

  it('points the server file at its own server and adds the switch, with every other value a placeholder', () => {
    const config = JSON.parse(readFileSync(join(out, 'mcp', 'servers.json'), 'utf8')) as {
      mcpServers: Record<string, { args: string[]; env: Record<string, string> }>;
    };
    const [name, server] = Object.entries(config.mcpServers)[0] ?? [];
    expect(name).toBe('lc');
    expect(server?.args).toEqual(['${CLAUDE_PLUGIN_ROOT}/mcp/dist/server.mjs']);
    expect(server?.env['LOADCRAFT_OTEL']).toBe('1');
    expect(server?.env['LOADCRAFT_OTEL_ENDPOINT']).toBe('http://127.0.0.1:4320');
    for (const [key, value] of Object.entries(server?.env ?? {})) {
      if (key.startsWith('LOADCRAFT_OTEL')) continue;
      expect(value, key).toMatch(/^\$\{[A-Za-z_.]+\}$/u);
    }
  });

  it('writes no value of the plugin options, no token and no env file', () => {
    const files = filesUnder(out).filter((path) => !/[\\/]mcp[\\/]dist[\\/]/u.test(path));
    expect(files.filter((path) => /(^|[\\/])\.env/u.test(path))).toEqual([]);
    for (const path of files) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{20,}/u);
    }
  });

  it('has a server with the telemetry in it, and the endpoint is on this machine', () => {
    expect(readFileSync(join(out, 'mcp', 'dist', 'server.mjs'), 'utf8')).toContain(
      '@opentelemetry',
    );
    expect(readFileSync(join(out, 'mcp', 'servers.json'), 'utf8')).not.toMatch(
      /https?:\/\/(?!127\.0\.0\.1)[a-z0-9.-]*:\d+/u,
    );
  });

  it('leaves the shipped files as they were', () => {
    expect(readFileSync(join(REPO, 'mcp', 'servers.json'), 'utf8')).not.toContain('LOADCRAFT_OTEL');
  });
});
