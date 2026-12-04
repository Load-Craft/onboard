// The local observability stack (dev/obs) is a development tool: it is not part of the product.
// No built file, manifest or hook of the plugin names it, the packaging leaves dev/ out, and the
// stack itself stays on loopback, keeps prompts and raw API bodies off and sets nothing but env.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '..', '..');
const OBS = join(ROOT, 'dev', 'obs');
const NAMES = /dev\/obs|dev\/plugin|otel-lgtm|obs\/settings\.json/u;

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

const read = (path: string): string => readFileSync(path, 'utf8');

// Host ports already taken on a developer machine by the shared load-test stack.
const TAKEN_PORTS = [3000, 3001, 3100, 3200, 4317, 4318, 8888, 8889, 9099];

describe('the observability stack is not in the product', () => {
  it('is named by no built file of the server, no manifest, no hook and not by the production mod', () => {
    const product = [
      ...filesUnder(join(ROOT, 'mcp', 'dist')),
      ...filesUnder(join(ROOT, '.claude-plugin')),
      ...filesUnder(join(ROOT, '.codex-plugin')),
      ...filesUnder(join(ROOT, 'hooks')),
      join(ROOT, 'mcp', 'servers.json'),
      join(ROOT, 'mod', 'register.js'),
    ].filter((path) => existsSync(path));
    expect(product.length).toBeGreaterThan(5);
    expect(product.filter((path) => NAMES.test(read(path)))).toEqual([]);
  });

  it('is not in the stand-alone skill packages', () => {
    const script = read(join(ROOT, 'scripts', 'package.sh'));
    expect(script).not.toMatch(/\bdev\b/u);
    expect(script).not.toMatch(NAMES);
  });

  it('is left out of an archive of the repository', () => {
    const attributes = read(join(ROOT, '.gitattributes'));
    expect(attributes).toMatch(/^dev\/\S*\s+export-ignore\b/mu);
    for (const file of ['docker-compose.yaml', 'settings.json']) {
      const listed = execFileSync(
        'git',
        ['-C', ROOT, 'check-attr', 'export-ignore', `dev/obs/${file}`],
        { encoding: 'utf8' },
      );
      expect(listed).toContain('export-ignore: set');
    }
  });
});

describe('the stack files', () => {
  it('holds the four files', () => {
    for (const file of ['docker-compose.yaml', 'settings.json', 'README.md', 'T0-checklist.md']) {
      expect(existsSync(join(OBS, file)), file).toBe(true);
    }
  });

  it('runs one pinned image with every host port on loopback and a named data volume', () => {
    const compose = read(join(OBS, 'docker-compose.yaml'));
    const images = [...compose.matchAll(/^\s*image:\s*(\S+)/gmu)].map((match) => match[1] ?? '');
    expect(images).toHaveLength(1);
    expect(images[0]).toMatch(/^grafana\/otel-lgtm:\d+\.\d+\.\d+(?:@sha256:[0-9a-f]{64})?$/u);

    const ports = [...compose.matchAll(/^\s*-\s*["']?(\d[^"'\n]*:\d+(?::\d+)?)["']?\s*$/gmu)].map(
      (match) => match[1] ?? '',
    );
    expect(ports.length).toBeGreaterThanOrEqual(3);
    for (const mapping of ports) {
      const parts = mapping.split(':');
      expect(parts, mapping).toHaveLength(3);
      expect(parts[0], mapping).toBe('127.0.0.1');
      expect(TAKEN_PORTS, mapping).not.toContain(Number(parts[1]));
    }
    expect(compose).toMatch(/^volumes:\s*\n\s+\S+:/mu);
    expect(compose).not.toMatch(/^\s*privileged:/mu);
  });
});

describe('settings.json for claude --settings', () => {
  const settings = (): Record<string, unknown> =>
    JSON.parse(read(join(OBS, 'settings.json'))) as Record<string, unknown>;
  const env = (): Record<string, string> => settings()['env'] as Record<string, string>;

  it('sets nothing but env', () => {
    expect(Object.keys(settings())).toEqual(['env']);
  });

  it('turns metrics, logs and traces on towards a loopback endpoint', () => {
    expect(env()['CLAUDE_CODE_ENABLE_TELEMETRY']).toBe('1');
    expect(env()['CLAUDE_CODE_ENHANCED_TELEMETRY_BETA']).toBe('1');
    expect(env()['OTEL_METRICS_EXPORTER']).toBe('otlp');
    expect(env()['OTEL_LOGS_EXPORTER']).toBe('otlp');
    expect(env()['OTEL_TRACES_EXPORTER']).toBe('otlp');
    expect(env()['OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE']).toBe('cumulative');
    expect(env()['OTEL_RESOURCE_ATTRIBUTES']).toContain('deployment.environment=dev');
    expect(env()['OTEL_EXPORTER_OTLP_ENDPOINT']).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
  });

  it('shares tool details but never prompts, answers, tool content or raw API bodies', () => {
    expect(env()['OTEL_LOG_TOOL_DETAILS']).toBe('1');
    for (const name of [
      'OTEL_LOG_USER_PROMPTS',
      'OTEL_LOG_ASSISTANT_RESPONSES',
      'OTEL_LOG_TOOL_CONTENT',
      'OTEL_LOG_RAW_API_BODIES',
    ]) {
      expect(env(), name).not.toHaveProperty(name);
    }
  });

  it('points at a host port the compose file publishes', () => {
    const compose = read(join(OBS, 'docker-compose.yaml'));
    const port = /:(\d+)$/u.exec(env()['OTEL_EXPORTER_OTLP_ENDPOINT'] ?? '')?.[1] ?? '';
    expect(compose).toContain(`127.0.0.1:${port}:`);
  });

  it('holds no secret-looking value', () => {
    expect(JSON.stringify(env())).not.toMatch(/token|secret|password|bearer|key/iu);
  });
});
