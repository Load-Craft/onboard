// What a tool receives besides its arguments.

import type { Config, Locale } from './config.js';
import type { HttpClient } from './http/client.js';
import type { Links } from './links.js';
import type { Logger } from './log.js';
import type { SecretScope } from './secret.js';
import type { Clock } from './ops/clock.js';
import type { Telemetry } from './telemetry/types.js';
import type { StateCache } from './workspace/cache.js';

export type TranslationParams = Readonly<Record<string, string | number>>;

export interface Translator {
  (key: string, params?: TranslationParams): string;
  plural(key: string, count: number, params?: TranslationParams): string;
  /** Whether the dictionary has the key; lets a caller fall back to a literal text. */
  has(key: string): boolean;
  readonly locale: Locale;
}

export interface ProgressReporter {
  /** Short status line for the client; `fraction` in 0..1 when known. */
  report(message: string, fraction?: number): void;
  /** The call follows long operation `handle`; its bar in the workspace state is keyed by it. */
  attach?(handle: string): void;
  /** Called by the registry once the handler finished; nothing is sent afterwards. */
  stop(): void;
}

/** A `live_metrics` frame of a run: what a listener of `holdLive` is called with. */
export interface LiveFrame {
  readonly projectId: string;
  readonly id: string;
  readonly users: number;
  readonly rps: number;
  /** The time the frame was read, on the clock of the process. */
  readonly at: number;
}

export type LiveListener = (frame: LiveFrame) => void;

/** One holder of a subscription: it keeps the socket open until `release`. */
export interface LiveHold {
  /** The subscription has ended (the run is over, the hold ran too long): hold again to follow on. */
  closed(): boolean;
  /** Tries the socket again when it failed and the pause is over; otherwise nothing. Never waits. */
  poke(): void;
  /** Lets go: the subscription goes on for `LIVE_IDLE_MS` more, unless somebody holds or reads it. */
  release(): void;
}

/** Process-wide clients shared by tools; created once per server process (see `createServices`). */
export interface Services {
  /** Typed LoadCraft REST client: token, time limit, retries for reads, `LoadcraftApiError`. */
  readonly http: HttpClient;
  /** Addresses of LoadCraft app screens, built from the configured app URL. */
  readonly links: Links;
  /**
   * Holds the live socket of a running test for a wait (`api/liveFeed.ts`); set by `createServices`. The code
   * under `ops` reaches the socket only through it, so a service without it follows nothing.
   */
  readonly holdLive?: (
    ctx: Pick<ToolContext, 'config' | 'log' | 'clock' | 'services'>,
    projectId: string,
    id: string,
    plannedS: number | null,
    listener: LiveListener,
  ) => LiveHold;
  /** Telemetry of the development build (`src/telemetry`); never set in any other build. */
  readonly telemetry?: Telemetry;
}

export interface ToolContext {
  readonly config: Config;
  readonly log: Logger;
  readonly signal: AbortSignal;
  readonly t: Translator;
  readonly progress: ProgressReporter;
  readonly secrets: SecretScope;
  readonly services: Services;
  /** Time source of the call; long operations wait and stamp entries with it. */
  readonly clock: Clock;
  /**
   * Workspace state (`loadcraft/.cache/state.json`), created for this call and bound to its
   * `secrets`: a value holding one of them is never written.
   */
  readonly state: StateCache;
  /**
   * The answers the client collected from the person for the questions of an earlier round of this
   * call (MCP `inputResponses`, outside the arguments the model writes); read with `consent/ask.ts`.
   */
  readonly inputResponses?: Readonly<Record<string, unknown>> | undefined;
  /** The client can ask the person a question (it declares form elicitation for this call). */
  readonly canAsk?: boolean;
}
