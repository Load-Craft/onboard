// The switch of the telemetry: off unless both `LOADCRAFT_OTEL=1` and a loopback endpoint are given, and
// the OpenTelemetry modules are not even loaded while it is off.

import { describe, expect, it } from 'vitest';

import { readSwitch, startTelemetry, type LoadOtel } from '../src/telemetry/start.js';

const ON = { LOADCRAFT_OTEL: '1', LOADCRAFT_OTEL_ENDPOINT: 'http://127.0.0.1:4320' };

describe('readSwitch', () => {
  it.each([
    ['nothing set', {}],
    ['an endpoint alone', { LOADCRAFT_OTEL_ENDPOINT: 'http://127.0.0.1:4320' }],
    ['the switch at 0', { ...ON, LOADCRAFT_OTEL: '0' }],
    ['the switch at true', { ...ON, LOADCRAFT_OTEL: 'true' }],
    [
      'the standard variables alone',
      {
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4319',
        OTEL_TRACES_EXPORTER: 'otlp',
        CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      },
    ],
  ])('%s: off', (_why, env) => {
    expect(readSwitch(env)).toEqual({ kind: 'off' });
  });

  it.each([
    ['127.0.0.1', 'http://127.0.0.1:4320', 'http://127.0.0.1:4320'],
    ['localhost', 'http://localhost:4320/', 'http://localhost:4320'],
    ['::1', 'http://[::1]:4320', 'http://[::1]:4320'],
    ['a path is dropped', 'http://127.0.0.1:4320/v1/traces?x=1', 'http://127.0.0.1:4320'],
  ])('on at %s', (_why, endpoint, expected) => {
    expect(readSwitch({ ...ON, LOADCRAFT_OTEL_ENDPOINT: endpoint })).toEqual({
      kind: 'on',
      endpoint: expected,
    });
  });

  it.each([
    ['another host', 'http://collector.example.com:4320'],
    ['a public address', 'https://203.0.113.9:4320'],
    ['a name that starts like a loopback', 'http://127.0.0.1.example.com:4320'],
    ['credentials', 'http://user:pw@127.0.0.1:4320'],
    ['a protocol that is no http', 'grpc://127.0.0.1:4320'],
    ['no address', 'not an address'],
    ['an empty one', ''],
  ])('refused: %s', (_why, endpoint) => {
    const state = readSwitch({ ...ON, LOADCRAFT_OTEL_ENDPOINT: endpoint });
    expect(state.kind).toBe('refused');
  });
});

describe('startTelemetry', () => {
  const quiet = { warn: () => undefined };
  const from = { token: 'a-token-value', version: '0.0.0' };

  it.each([
    [{}],
    [{ LOADCRAFT_OTEL: '1' }],
    [{ OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4319' }],
  ])('with the switch off or unusable it loads nothing and starts nothing: %j', async (env) => {
    let loaded = 0;
    const load: LoadOtel = () => {
      loaded += 1;
      return import('../src/telemetry/otel.js');
    };
    expect(await startTelemetry(env, quiet, from, load)).toBeUndefined();
    expect(loaded).toBe(0);
  });

  it('a refused endpoint loads nothing, and the log says why without the address', async () => {
    let loaded = 0;
    const lines: unknown[] = [];
    const load: LoadOtel = () => {
      loaded += 1;
      return import('../src/telemetry/otel.js');
    };
    const env = { ...ON, LOADCRAFT_OTEL_ENDPOINT: 'http://collector.example.com:4320' };
    const log = { warn: (...args: unknown[]) => lines.push(args) };
    expect(await startTelemetry(env, log, from, load)).toBeUndefined();
    expect(loaded).toBe(0);
    expect(JSON.stringify(lines)).not.toContain('collector.example.com');
  });

  it('with the switch on it loads the OpenTelemetry modules once and returns a telemetry', async () => {
    let loaded = 0;
    const load: LoadOtel = () => {
      loaded += 1;
      return import('../src/telemetry/otel.js');
    };
    const telemetry = await startTelemetry(ON, quiet, from, load);
    expect(loaded).toBe(1);
    expect(telemetry).toBeDefined();
    await telemetry?.shutdown();
  });
});
