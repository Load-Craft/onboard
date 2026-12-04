// The switch of the telemetry. It is off unless both `LOADCRAFT_OTEL=1` and a loopback
// `LOADCRAFT_OTEL_ENDPOINT` are set in the environment of the server: standard `OTEL_*` variables switch
// nothing on, and an endpoint that is not on this machine is refused. The OpenTelemetry modules are
// loaded only after the switch said yes, so a server with the switch off imports none of them.

import type { Logger } from '../log.js';
import type { Telemetry } from './types.js';

export type Switch =
  | { readonly kind: 'off' }
  | { readonly kind: 'refused'; readonly reason: string }
  | { readonly kind: 'on'; readonly endpoint: string };

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function readSwitch(env: NodeJS.ProcessEnv): Switch {
  if (env['LOADCRAFT_OTEL']?.trim() !== '1') return { kind: 'off' };
  const raw = env['LOADCRAFT_OTEL_ENDPOINT']?.trim() ?? '';
  if (raw === '') {
    return { kind: 'refused', reason: 'LOADCRAFT_OTEL_ENDPOINT is not set' };
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { kind: 'refused', reason: 'LOADCRAFT_OTEL_ENDPOINT is not an address' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { kind: 'refused', reason: 'LOADCRAFT_OTEL_ENDPOINT is not an http address' };
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    return { kind: 'refused', reason: 'LOADCRAFT_OTEL_ENDPOINT is not on this machine' };
  }
  if (url.username !== '' || url.password !== '') {
    return { kind: 'refused', reason: 'LOADCRAFT_OTEL_ENDPOINT carries credentials' };
  }
  return { kind: 'on', endpoint: `${url.protocol}//${url.host}` };
}

/** What `startTelemetry` needs of the server: the token, which is never exported, and the version. */
export interface TelemetryStart {
  readonly token: string;
  readonly version: string;
}

export type LoadOtel = () => Promise<typeof import('./otel.js')>;

const loadOtel: LoadOtel = () => import('./otel.js');

/**
 * The telemetry of the process, or undefined when the switch is off (or refused: the reason is logged,
 * without the address). `load` is the import of the OpenTelemetry modules; tests pass their own to see
 * whether it was asked for.
 */
export async function startTelemetry(
  env: NodeJS.ProcessEnv,
  log: Pick<Logger, 'warn'>,
  from: TelemetryStart,
  load: LoadOtel = loadOtel,
): Promise<Telemetry | undefined> {
  const state = readSwitch(env);
  if (state.kind === 'off') return undefined;
  if (state.kind === 'refused') {
    log.warn('telemetry stays off', { reason: state.reason });
    return undefined;
  }
  const otel = await load();
  return otel.createTelemetry({
    exporter: otel.createOtlpExporter(state.endpoint),
    secrets: [from.token],
    version: from.version,
  });
}
