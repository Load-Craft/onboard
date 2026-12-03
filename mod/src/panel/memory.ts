/**
 * What the panel keeps of the project's own settings between two reads: the profile (application,
 * authentication), your role and the team, the load profiles (which one is the default), the HTTP
 * settings and the details of the environments. Pure functions of the answers (`format: "data"` with
 * `from_panel`), with no `$`, no clock and no exception.
 *
 * This is the module's own memory and nothing else: no atom, no store, no file, nothing the model
 * reads (see `PanelView.project` in register.ts). The answers are panel-safe already (an address as a
 * scheme and a masked host, the authentication as a state, names of headers and no value), and this
 * keeps only the fields the panel draws and refuses what would be a secret even if a server sent it: an
 * address that is not masked is hidden whole, the keys of the authentication, the values of headers, the
 * host and the password of a proxy and the user agent are never read. Every text of the server passes
 * the sieve.
 */

import { parseSelfCheck, type SelfCheckFacts } from '../data/selfCheck.js';
import { LIMIT, safe } from '../safe.js';
import { finite, isDict, list, str, type Dict } from '../view/tree.js';

/** The reads this memory holds, one entry each. */
export type MemoryKey =
  | 'profile'
  | 'me'
  | 'team'
  | 'profiles'
  | 'http'
  | 'envs'
  | 'compositions'
  | 'checks'
  | 'endpoints'
  | 'notes';

/** How the last read of a key ended: when, and whether it failed or is marked as built on something that changed. */
export interface Mark {
  readonly stamp: string;
  readonly failed?: true;
  readonly why?: string;
  readonly stale?: true;
}

export interface ProfileFacts {
  /** The project's name, for the header when the status has not been read. */
  readonly project: string | null;
  readonly app: string | null;
  readonly protocol: string | null;
  readonly auth: string | null;
  /** 0 to 1, from the provenance of the field; `null` when the project recorded none. */
  readonly authConfidence: number | null;
  readonly authUnsure: boolean;
  /** The first line of the free description, through the sieve. */
  readonly description: string | null;
  /** The profile fields the analysis was unsure of. */
  readonly unsure: readonly string[];
}

export interface MeFacts {
  readonly role: string;
  readonly admin: boolean;
  readonly edit: boolean;
  readonly execute: boolean;
}

export interface Member {
  readonly id: string;
  readonly role: string;
  /** `2026-11-20`; `null` when the answer gave no time. */
  readonly day: string | null;
}

export interface TeamFacts {
  readonly count: number;
  readonly members: readonly Member[];
}

export interface DefaultProfile {
  readonly name: string;
  readonly type: string;
  readonly users: number;
  readonly durationS: number;
  readonly rampS: number | null;
}

export interface ProfilesFacts {
  readonly count: number;
  readonly default: DefaultProfile | null;
}

export interface HttpFacts {
  readonly address: string | null;
  readonly connectMs: number | null;
  readonly requestMs: number | null;
  readonly maxConnections: number | null;
  readonly proxy: { readonly type: string | null; readonly port: number | null } | null;
  readonly headers: readonly string[];
  readonly headerCount: number;
  readonly options: readonly string[];
  readonly pause: string | null;
  readonly pauseDeviation: number | null;
  readonly thinkMs: number | null;
  readonly pollMax: number | null;
  readonly probes: boolean | null;
  readonly captureBodies: boolean | null;
  readonly captureSample: number | null;
  readonly throttleSteps: number | null;
  readonly assertions: number | null;
  readonly slo: string | null;
  readonly scenarios: number | null;
  readonly configurations: number | null;
  readonly feeders: number | null;
}

export type AuthState = 'set' | 'missing' | 'none';

export interface EnvDetails {
  /** The name as the status keeps it: what the two reads are joined by. */
  readonly name: string;
  readonly address: string | null;
  readonly frontend: string | null;
  readonly proxy: boolean;
  readonly isDefault: boolean;
  readonly protected: boolean;
  readonly auth: { readonly type: string | null; readonly state: AuthState | null };
  readonly headers: readonly string[];
  readonly headerCount: number;
  readonly variables: readonly string[];
  readonly variableCount: number;
  readonly caps: { readonly maxVu: number | null; readonly maxRps: number | null } | null;
}

/** A composition of the list, as the Scenarios block draws it (the key is the row's key). */
export interface CompositionFact {
  readonly key: string;
  readonly id: string;
  readonly name: string;
  /** The composition's own state (a word of the backend), not the status of the item. */
  readonly lifecycle: string | null;
  /** The item status: ready, stale, incomplete, failing or unchecked. */
  readonly status: string;
  readonly reasons: readonly string[];
  readonly members: number | null;
  readonly enabled: number | null;
  readonly valid: boolean | null;
}

/** An endpoint of the docs version, as the panel lists it: the method, the path and the first tag. */
export interface EndpointFact {
  readonly method: string;
  readonly path: string;
  readonly tag: string | null;
}

/** The endpoints of one docs version: how many each method has (all of them), and the ones the read listed. */
export interface EndpointsFacts {
  /** The id of the docs version the read was made for: the block shows it on that version's row only. */
  readonly docsId: string;
  readonly total: number;
  readonly byMethod: readonly {
    readonly method: string;
    readonly count: number;
  }[];
  readonly items: readonly EndpointFact[];
}

/** A note of the project: its first line and the day it was made. */
export interface NoteFact {
  readonly title: string;
  readonly day: string | null;
}

export interface NotesFacts {
  readonly count: number;
  readonly notes: readonly NoteFact[];
}

export interface ProjectMemory {
  readonly marks: Readonly<Partial<Record<MemoryKey, Mark>>>;
  readonly profile?: ProfileFacts;
  readonly me?: MeFacts;
  readonly team?: TeamFacts;
  readonly profiles?: ProfilesFacts;
  readonly http?: HttpFacts;
  readonly envs?: readonly EnvDetails[];
  readonly compositions?: readonly CompositionFact[];
  /** The newest self-check view the status carries; no scenarios when no check wrote one lately. */
  readonly checks?: SelfCheckFacts;
  readonly endpoints?: EndpointsFacts;
  readonly notes?: NotesFacts;
}

export const EMPTY_MEMORY: ProjectMemory = { marks: {} };

/** A key read within this time is not read again on entry. */
const FRESH_MS = 60_000;
const MAX_NAMES = 30;
const MAX_MEMBERS = 50;
const MAX_ENVS = 50;
const MAX_COMPOSITIONS = 50;
const MAX_ENDPOINTS = 200;
const MAX_NOTES = 50;
const NOTE_TITLE_LIMIT = 100;
const ITEM_STATUSES: ReadonlySet<string> = new Set([
  'ready',
  'stale',
  'failing',
  'incomplete',
  'unchecked',
]);
const REASON = /^[a-z][a-z_]{0,31}$/u;
/** An id the panel keeps as the key of a row: one word of letters, digits and `-`. */
const ROW_ID = /^[A-Za-z0-9][A-Za-z0-9-]{0,63}$/u;
const MAX_UNSURE = 20;
const DESCRIPTION_LIMIT = 100;
const SHORT = 30;
const WORD = /^[a-z][a-z0-9_]{0,39}$/u;
const MASKED = /^(?:https?:\/\/)\*\*\*(?:\.[A-Za-z0-9-]{1,63}){0,2}(?::\d{1,5})?$/u;
const HIDDEN = '***';
const METHOD = /^[A-Z]{3,7}$/u;
/** The order the counts by method are drawn in; the methods not named here follow, by name. */
const METHOD_ORDER = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?$/u;

const word = (value: unknown): string | null => {
  const raw = str(value);
  return raw !== undefined && WORD.test(raw) ? raw : null;
};

const text = (value: unknown, limit: number): string | null => {
  const raw = str(value);
  if (raw === undefined) return null;
  const clean = safe(raw, limit);
  return clean === '' ? null : clean;
};

const num = (value: unknown): number | null => finite(value) ?? null;
const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** `2026-11-20` of an ISO time, `null` for anything else. */
function dayOf(value: unknown): string | null {
  const raw = str(value);
  return raw !== undefined && ISO_TIME.test(raw) && !Number.isNaN(Date.parse(raw))
    ? raw.slice(0, 10)
    : null;
}

/** The fields of a named entry the server sends: anything else on it (a value) makes it no name. */
const NAME_FIELDS: ReadonlySet<string> = new Set(['name', 'inherited']);

/**
 * The names of a list, through the sieve: a plain string, or an entry that holds a name and at most the
 * mark of an inherited one. An entry that carries anything else (a value) is not a name.
 */
function names(value: unknown): string[] {
  return list(value)
    .flatMap((item): string[] => {
      const raw =
        typeof item === 'string'
          ? item
          : isDict(item) && Object.keys(item).every((key) => NAME_FIELDS.has(key))
            ? item['name']
            : undefined;
      const name = typeof raw === 'string' ? text(raw, LIMIT.name) : null;
      return name === null ? [] : [name];
    })
    .slice(0, MAX_NAMES);
}

/**
 * An address as the server masks it for the panel (`https://***.example.com:8443`). Anything else, a real
 * host, a password, a path, a query, is hidden whole: the panel draws no address that is not masked.
 */
export function maskedAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw === '') return null;
  return MASKED.test(raw) ? safe(raw, LIMIT.rowValue) : HIDDEN;
}

// ---- the parsers ----------------------------------------------------------------------------------

/** `project_get` (data): the profile of the project. */
export function parseProfile(data: unknown): ProfileFacts | undefined {
  if (!isDict(data) || !isDict(data['profile'])) return undefined;
  const profile: Dict = data['profile'];
  const unsure = list(data['uncertain'])
    .flatMap((item): string[] => {
      const field = word(item);
      return field === null ? [] : [field];
    })
    .slice(0, MAX_UNSURE);
  const proof = list(data['provenance']).find(
    (item): item is Dict => isDict(item) && item['field'] === 'auth_method',
  );
  const confidence = num(proof?.['confidence']);
  const notes = str(profile['additional_notes']);
  const first = notes?.split(/\r?\n/u).find((line) => line.trim() !== '');
  return {
    project: isDict(data['project']) ? text(data['project']['name'], LIMIT.name) : null,
    app: text(profile['app_architecture'], LIMIT.name),
    protocol: text(profile['api_protocol'], LIMIT.name),
    auth: text(profile['auth_method'], LIMIT.name),
    authConfidence: confidence !== null && confidence >= 0 && confidence <= 1 ? confidence : null,
    authUnsure: unsure.includes('auth_method'),
    description: first === undefined ? null : text(first, DESCRIPTION_LIMIT),
    unsure,
  };
}

/** `project_list_team` with `me` (data): your role and what it lets you do. */
export function parseMe(data: unknown): MeFacts | undefined {
  if (!isDict(data) || !isDict(data['me'])) return undefined;
  const me: Dict = data['me'];
  const role = text(me['role'], SHORT);
  if (role === null) return undefined;
  const permissions = isDict(me['permissions']) ? me['permissions'] : {};
  return {
    role,
    admin: permissions['admin'] === true,
    edit: permissions['edit'] === true,
    execute: permissions['execute'] === true,
  };
}

/** `project_list_team` (data): the members, each by id, role and the day they joined. */
export function parseTeam(data: unknown): TeamFacts | undefined {
  if (!isDict(data) || data['mode'] !== 'list' || !Array.isArray(data['members'])) return undefined;
  const members = list(data['members'])
    .slice(0, MAX_MEMBERS)
    .flatMap((item): Member[] => {
      if (!isDict(item)) return [];
      const id = text(item['user_id'], LIMIT.label) ?? text(item['id'], LIMIT.label);
      const role = text(item['role'], SHORT);
      if (id === null || role === null) return [];
      return [{ id, role, day: dayOf(item['joined_at']) }];
    });
  return { count: Math.max(members.length, Math.round(num(data['count']) ?? 0)), members };
}

/** `run_get_profiles` (data): how many profiles there are and which one is the default. */
export function parseProfiles(data: unknown): ProfilesFacts | undefined {
  if (!isDict(data) || !Array.isArray(data['items'])) return undefined;
  const items = list(data['items']);
  const found = items.find((item): item is Dict => isDict(item) && item['isDefault'] === true);
  const name = text(found?.['name'], LIMIT.name);
  const users = num(found?.['users']);
  const durationS = num(found?.['durationS']);
  const chosen =
    found === undefined || name === null || users === null || durationS === null
      ? null
      : {
          name,
          type: text(found['type'], SHORT) ?? '',
          users,
          durationS,
          rampS: num(found['rampS']),
        };
  return { count: Math.round(num(data['count']) ?? items.length), default: chosen };
}

/** `project_get_http_settings` (data): numbers, the proxy type and port, option and header names. */
export function parseHttp(data: unknown): HttpFacts | undefined {
  if (!isDict(data) || !isDict(data['protocol'])) return undefined;
  const protocol: Dict = data['protocol'];
  const headers = names(data['headers']);
  const proxy = isDict(protocol['proxy'])
    ? { type: text(protocol['proxy']['type'], SHORT), port: num(protocol['proxy']['port']) }
    : null;
  return {
    address: maskedAddress(data['base_url']),
    connectMs: num(protocol['connection_timeout_ms']),
    requestMs: num(protocol['request_timeout_ms']),
    maxConnections: num(protocol['max_connections_per_host']),
    proxy,
    headers,
    headerCount: Math.max(headers.length, Math.round(num(data['header_count']) ?? 0)),
    options: list(protocol['options_on']).flatMap((item): string[] => {
      const option = word(item);
      return option === null ? [] : [option];
    }),
    pause: word(data['pause_distribution']),
    pauseDeviation: num(data['pause_std_dev_percent']),
    thinkMs: num(data['think_time_ms']),
    pollMax: num(data['poll_max_iterations']),
    probes: flag(data['probes_enabled']),
    captureBodies: flag(data['capture_request_bodies']),
    captureSample: num(data['capture_sample_percent']),
    throttleSteps: num(data['throttle_steps']),
    assertions: num(data['global_assertions']),
    slo: text(data['slo_tier'], LIMIT.name),
    scenarios: num(data['scenarios_count']),
    configurations: num(data['configurations_count']),
    feeders: num(data['feeders_count']),
  };
}

const AUTH_STATES: ReadonlySet<string> = new Set(['set', 'missing', 'none']);

/** `project_get_envs` (data): each environment's masked address, authentication state, names and flags. */
export function parseEnvDetails(data: unknown): readonly EnvDetails[] | undefined {
  if (!isDict(data) || !Array.isArray(data['environments'])) return undefined;
  return list(data['environments'])
    .slice(0, MAX_ENVS)
    .flatMap((item): EnvDetails[] => {
      if (!isDict(item)) return [];
      const name = text(item['name'], LIMIT.name);
      if (name === null) return [];
      const auth = isDict(item['auth']) ? item['auth'] : {};
      const state = str(auth['state']);
      const headers = names(item['headers']);
      const variables = names(item['variables']);
      const caps = isDict(item['caps'])
        ? { maxVu: num(item['caps']['max_vu']), maxRps: num(item['caps']['max_rps']) }
        : null;
      return [
        {
          name,
          address: maskedAddress(item['base_url']),
          frontend: maskedAddress(item['frontend_url']),
          proxy: item['proxy'] === true,
          isDefault: item['is_default'] === true,
          protected: item['protected'] === true,
          auth: {
            type: text(auth['type'], LIMIT.short),
            state: state !== undefined && AUTH_STATES.has(state) ? (state as AuthState) : null,
          },
          headers,
          headerCount: Math.max(headers.length, Math.round(num(item['header_count']) ?? 0)),
          variables,
          variableCount: Math.max(variables.length, Math.round(num(item['variable_count']) ?? 0)),
          caps: caps === null || (caps.maxVu === null && caps.maxRps === null) ? null : caps,
        },
      ];
    });
}

/**
 * `scenario_list_compositions` (data, with `from_panel`): the compositions. `undefined` for data that is
 * no list. A row without a name is left out; one whose id is not an id gets a position key.
 */
export function parseCompositions(data: unknown): readonly CompositionFact[] | undefined {
  if (!isDict(data) || !Array.isArray(data['compositions'])) return undefined;
  return list(data['compositions'])
    .slice(0, MAX_COMPOSITIONS)
    .flatMap((item, index): CompositionFact[] => {
      if (!isDict(item)) return [];
      const name = text(item['name'], LIMIT.name);
      if (name === null) return [];
      const id = str(item['id']);
      const keyed = id !== undefined && ROW_ID.test(id);
      const status = str(item['item_status']);
      const members = num(item['members']);
      const enabled = num(item['enabled_members']);
      return [
        {
          key: keyed ? `c:${id}` : `c${String(index + 1)}`,
          id: keyed ? id : '',
          name,
          lifecycle: text(item['status'], LIMIT.short),
          status: status !== undefined && ITEM_STATUSES.has(status) ? status : 'unchecked',
          reasons: list(item['reasons']).flatMap((reason) =>
            typeof reason === 'string' && REASON.test(reason) ? [reason] : [],
          ),
          members: members === null ? null : Math.max(0, Math.round(members)),
          enabled: enabled === null ? null : Math.max(0, Math.round(enabled)),
          valid: flag(item['valid']),
        },
      ];
    });
}

/**
 * `process_get_status` with `progress` (data): the self-check view the state file holds, or none when no
 * check wrote one lately (an answer of the bars without a view is a read with nothing to show). `undefined`
 * for data that is no block of bars.
 */
export function parseChecks(data: unknown): SelfCheckFacts | undefined {
  if (!isDict(data) || !Array.isArray(data['progress'])) return undefined;
  return parseSelfCheck(data) ?? { key: '', savedAt: '', scenarios: [] };
}

/** The methods by the usual order, then any other by name. */
const byUsualOrder = (a: string, b: string): number => {
  const rank = (method: string): number => {
    const at = METHOD_ORDER.indexOf(method);
    return at === -1 ? METHOD_ORDER.length : at;
  };
  return rank(a) - rank(b) || a.localeCompare(b);
};

/**
 * `project_get_endpoints` (data, with `from_panel`): how many endpoints each method has, and the endpoints
 * listed with method, path and first tag. The counts are the server's (over all of them); with none given they
 * are counted from the list. `undefined` for data that is no list of a docs version.
 */
export function parseEndpoints(data: unknown): EndpointsFacts | undefined {
  if (!isDict(data) || data['mode'] !== 'list' || !Array.isArray(data['endpoints'])) {
    return undefined;
  }
  const docsId = str(data['docs_id']);
  if (docsId === undefined || !ROW_ID.test(docsId)) return undefined;
  const items = list(data['endpoints'])
    .slice(0, MAX_ENDPOINTS)
    .flatMap((item): EndpointFact[] => {
      if (!isDict(item)) return [];
      const method = str(item['method']);
      const path = text(item['path'], LIMIT.rowValue);
      if (method === undefined || !METHOD.test(method) || path === null) return [];
      return [{ method, path, tag: text(list(item['tags'])[0], SHORT) }];
    });
  const counted: Record<string, number> = {};
  if (isDict(data['by_method'])) {
    for (const [method, count] of Object.entries(data['by_method'])) {
      const n = num(count);
      if (METHOD.test(method) && n !== null && n > 0) counted[method] = Math.round(n);
    }
  } else {
    for (const item of items) counted[item.method] = (counted[item.method] ?? 0) + 1;
  }
  const byMethod = Object.entries(counted)
    .sort(([a], [b]) => byUsualOrder(a, b))
    .map(([method, count]) => ({ method, count }));
  const total = byMethod.reduce((sum, entry) => sum + entry.count, 0);
  return { docsId, total, byMethod, items };
}

/** `project_list_notes` (data): the notes, each by its first line and the day it was made. */
export function parseNotes(data: unknown): NotesFacts | undefined {
  if (!isDict(data) || !Array.isArray(data['notes'])) return undefined;
  const notes = list(data['notes'])
    .slice(0, MAX_NOTES)
    .flatMap((item): NoteFact[] => {
      if (!isDict(item)) return [];
      const raw = str(item['text']);
      const first = raw?.split(/\r?\n/u).find((line) => line.trim() !== '');
      const title = first === undefined ? null : text(first, NOTE_TITLE_LIMIT);
      return title === null ? [] : [{ title, day: dayOf(item['created_at']) }];
    });
  return {
    count: Math.max(notes.length, Math.round(num(data['count']) ?? 0)),
    notes,
  };
}

// ---- the memory -----------------------------------------------------------------------------------

function withValue(
  memory: ProjectMemory,
  key: MemoryKey,
  data: unknown,
): ProjectMemory | undefined {
  switch (key) {
    case 'profile': {
      const value = parseProfile(data);
      return value === undefined ? undefined : { ...memory, profile: value };
    }
    case 'me': {
      const value = parseMe(data);
      return value === undefined ? undefined : { ...memory, me: value };
    }
    case 'team': {
      const value = parseTeam(data);
      return value === undefined ? undefined : { ...memory, team: value };
    }
    case 'profiles': {
      const value = parseProfiles(data);
      return value === undefined ? undefined : { ...memory, profiles: value };
    }
    case 'http': {
      const value = parseHttp(data);
      return value === undefined ? undefined : { ...memory, http: value };
    }
    case 'envs': {
      const value = parseEnvDetails(data);
      return value === undefined ? undefined : { ...memory, envs: value };
    }
    case 'compositions': {
      const value = parseCompositions(data);
      return value === undefined ? undefined : { ...memory, compositions: value };
    }
    case 'checks': {
      const value = parseChecks(data);
      return value === undefined ? undefined : { ...memory, checks: value };
    }
    case 'endpoints': {
      const value = parseEndpoints(data);
      return value === undefined ? undefined : { ...memory, endpoints: value };
    }
    case 'notes': {
      const value = parseNotes(data);
      return value === undefined ? undefined : { ...memory, notes: value };
    }
  }
}

const marked = (memory: ProjectMemory, key: MemoryKey, mark: Mark): ProjectMemory => ({
  ...memory,
  marks: { ...memory.marks, [key]: mark },
});

/** The memory after a read of `key` at `stamp`: what the answer holds, or a failure when it holds nothing usable. */
export function keepRead(
  memory: ProjectMemory,
  key: MemoryKey,
  data: unknown,
  stamp: string,
): ProjectMemory {
  const next = withValue(memory, key, data);
  return next === undefined ? failRead(memory, key, 'no_data') : marked(next, key, { stamp });
}

/** The memory after a read of `key` that failed: the value kept is the one before, and the key is read again at the next visit. */
export function failRead(memory: ProjectMemory, key: MemoryKey, why: string): ProjectMemory {
  return marked(memory, key, {
    stamp: memory.marks[key]?.stamp ?? '',
    failed: true,
    why,
    stale: true,
  });
}

/** The keys marked as built on something that changed; one never read stays as it is. */
export function markStale(memory: ProjectMemory, keys: readonly MemoryKey[]): ProjectMemory {
  let next = memory;
  for (const key of keys) {
    const mark = next.marks[key];
    if (mark === undefined || mark.stamp === '' || mark.stale === true) continue;
    next = marked(next, key, { ...mark, stale: true });
  }
  return next;
}

/** Whether entering the section reads one of `keys`: never read, failed, marked stale, or read over a minute ago. */
export function memoryNeedsRead(
  memory: ProjectMemory,
  keys: readonly MemoryKey[],
  nowMs: number,
): boolean {
  return keys.some((key) => {
    const mark = memory.marks[key];
    if (mark === undefined || mark.stamp === '' || mark.failed === true || mark.stale === true) {
      return true;
    }
    const read = Date.parse(mark.stamp);
    return Number.isNaN(read) || nowMs - read > FRESH_MS;
  });
}
