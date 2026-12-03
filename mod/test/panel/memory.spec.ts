// Vitest file (*.spec.ts: see series.spec.ts).
//
// What the panel keeps of the project settings, the team, the load profiles, the HTTP settings and the
// environment details, in the module's own memory (never an atom, never the store): the parsers take
// only the fields the panel shows, from answers that are already panel-safe, and refuse to draw what
// would be a secret even if a server sent it (an address that is not masked, a value of a header, a
// key of the authentication).
import { describe, expect, it } from 'vitest';

import {
  EMPTY_MEMORY,
  failRead,
  keepRead,
  markStale,
  maskedAddress,
  memoryNeedsRead,
  parseEndpoints,
  parseEnvDetails,
  parseHttp,
  parseMe,
  parseNotes,
  parseProfile,
  parseProfiles,
  parseTeam,
  type ProjectMemory,
} from '../../src/panel/memory.js';

const CANARY = 'CANARY-SECRET-7f3a';
const STAMP = '2026-12-02T11:59:30.000Z';
const NOW = Date.parse('2026-12-02T12:00:00Z');

const PROJECT_GET = {
  project: { id: '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61', name: 'shop' },
  profile: {
    app_architecture: 'spa',
    api_protocol: 'rest',
    auth_method: 'bearer_jwt',
    auth_token_endpoint: `https://auth.example.com/token?key=${CANARY}`,
    additional_notes: 'Checkout is the busiest flow.\nSecond line that is not shown.',
    has_mfa: true,
  },
  uncertain: ['api_protocol'],
  provenance: [
    { field: 'auth_method', sources: ['openapi'], confidence: 0.95, status: 'accepted' },
    { field: 'api_protocol', sources: ['har'], confidence: 0.6, status: 'proposed' },
  ],
};

const ME = {
  mode: 'me',
  count: 1,
  members: [],
  me: { user_id: 'u-1', role: 'editor', permissions: { admin: false, edit: true, execute: true } },
};

const TEAM = {
  mode: 'list',
  count: 2,
  shown: 2,
  members: [
    {
      id: 'm-1',
      user_id: '3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70',
      role: 'owner',
      added_by: null,
      joined_at: '2026-11-20T09:00:00Z',
    },
    {
      id: 'm-2',
      user_id: '8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18',
      role: 'editor',
      added_by: '3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70',
      joined_at: '2026-11-21T09:00:00Z',
      email: `jan@example.com ${CANARY}`,
    },
  ],
};

const PROFILES = {
  count: 2,
  shown: 2,
  profile: null,
  items: [
    {
      id: 'c-1',
      name: 'ramp-50',
      type: 'ramp',
      users: 50,
      durationS: 600,
      rampS: 120,
      isDefault: false,
    },
    {
      id: 'c-2',
      name: 'smoke',
      type: 'smoke',
      users: 5,
      durationS: 60,
      rampS: null,
      isDefault: true,
    },
  ],
};

const HTTP = {
  project_id: 'p',
  base_url: 'https://***.example.com:8443',
  headers: ['x-api-key', 'x-tenant'],
  header_count: 2,
  protocol: {
    connection_timeout_ms: 10_000,
    request_timeout_ms: 60_000,
    max_connections_per_host: 20,
    user_agent: null,
    warm_up_url: null,
    proxy: { type: 'http', port: 3128 },
    no_proxy_count: 1,
    silent_patterns_count: 0,
    options_on: ['share_connections', 'disable_caching'],
  },
  pause_distribution: 'uniform',
  pause_std_dev_percent: 20,
  think_time_ms: 500,
  poll_max_iterations: 30,
  probes_enabled: true,
  capture_request_bodies: false,
  capture_sample_percent: 100,
  throttle_steps: 0,
  global_assertions: 2,
  slo_tier: 'default',
  scenarios_count: 4,
  configurations_count: 2,
  feeders_count: 1,
  updated_at: '2026-11-29T10:00:00Z',
};

const ENVS = {
  mode: 'list',
  count: 2,
  shown: 2,
  environments: [
    {
      id: 'e-1',
      name: 'staging',
      base_url: 'https://***.example.com',
      frontend_url: 'https://***.example.com:3000',
      proxy: false,
      is_default: true,
      is_active: true,
      protected: false,
      caps: { max_vu: 500, max_rps: 100 },
      current: true,
      parent_environment_id: null,
      auth: { type: 'bearer', keys: [], state: 'set' },
      headers: ['x-api-key', 'x-tenant', 'x-trace'],
      header_count: 3,
      variables: ['api_secret'],
      variable_count: 1,
    },
    {
      id: 'e-2',
      name: 'prod-eu',
      base_url: 'https://***',
      frontend_url: null,
      proxy: true,
      is_default: false,
      is_active: false,
      protected: true,
      caps: null,
      current: false,
      parent_environment_id: 'e-1',
      auth: { type: 'basic', keys: [], state: 'missing' },
      headers: [],
      header_count: 0,
      variables: [],
      variable_count: 0,
    },
  ],
};

describe('the profile of the project', () => {
  it('keeps the application, the authentication with its confidence, and the first line of the description', () => {
    expect(parseProfile(PROJECT_GET)).toEqual({
      project: 'shop',
      app: 'spa',
      protocol: 'rest',
      auth: 'bearer_jwt',
      authConfidence: 0.95,
      authUnsure: false,
      description: 'Checkout is the busiest flow.',
      unsure: ['api_protocol'],
    });
  });

  it('marks the authentication unsure when the project says so, and has no confidence without provenance', () => {
    const facts = parseProfile({
      ...PROJECT_GET,
      uncertain: ['auth_method'],
      provenance: undefined,
    });
    expect(facts?.authUnsure).toBe(true);
    expect(facts?.authConfidence).toBeNull();
  });

  it('keeps nothing of the fields it does not show: no endpoint, no flag, no other field', () => {
    expect(JSON.stringify(parseProfile(PROJECT_GET))).not.toContain(CANARY);
    expect(JSON.stringify(parseProfile(PROJECT_GET))).not.toContain('auth.example.com');
    expect(parseProfile(PROJECT_GET)).not.toHaveProperty('has_mfa');
  });

  it('masks a credential that sits in the description, and cuts it to one line', () => {
    const facts = parseProfile({
      ...PROJECT_GET,
      profile: {
        ...PROJECT_GET.profile,
        additional_notes: `Authorization: Bearer ${CANARY}\nmore`,
      },
    });
    expect(facts?.description ?? '').not.toContain(CANARY);
    expect(facts?.description ?? '').not.toContain('\n');
  });

  it('answers nothing for data that is not a profile', () => {
    expect(parseProfile('text')).toBeUndefined();
    expect(parseProfile({})).toBeUndefined();
    expect(parseProfile({ profile: 3 })).toBeUndefined();
  });
});

describe('the role and the team', () => {
  it('keeps the role and the three permissions', () => {
    expect(parseMe(ME)).toEqual({ role: 'editor', admin: false, edit: true, execute: true });
  });

  it('takes a permission that is not true as missing, and a role with control characters as one clean line', () => {
    expect(
      parseMe({ me: { role: 'viewer\n\u001b[31m', permissions: { admin: 'yes' } } })?.admin,
    ).toBe(false);
    expect(parseMe({ me: { role: 'a\nb', permissions: {} } })?.role).not.toContain('\n');
    expect(parseMe({})).toBeUndefined();
  });

  it('keeps of a member the id, the role and the day, and nothing else', () => {
    const team = parseTeam(TEAM);
    expect(team).toEqual({
      count: 2,
      members: [
        { id: '3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70', role: 'owner', day: '2026-11-20' },
        { id: '8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18', role: 'editor', day: '2026-11-21' },
      ],
    });
    expect(JSON.stringify(team)).not.toContain(CANARY);
    expect(JSON.stringify(team)).not.toContain('jan@');
  });

  it('answers nothing for the answer of the other mode', () => {
    expect(parseTeam(ME)).toBeUndefined();
    expect(parseMe(TEAM)).toBeUndefined();
  });
});

describe('the default load profile', () => {
  it('keeps the profile marked as the default, with its users and durations', () => {
    expect(parseProfiles(PROFILES)).toEqual({
      count: 2,
      default: { name: 'smoke', type: 'smoke', users: 5, durationS: 60, rampS: null },
    });
  });

  it('has no default when none is marked, and nothing for another answer', () => {
    expect(
      parseProfiles({ ...PROFILES, items: [{ ...PROFILES.items[0], isDefault: false }] })?.default,
    ).toBeNull();
    expect(parseProfiles({ nothing: true })).toBeUndefined();
  });
});

describe('the HTTP settings', () => {
  it('keeps the numbers, the proxy type and port, the option names and the names of the headers', () => {
    const http = parseHttp(HTTP);
    expect(http?.address).toBe('https://***.example.com:8443');
    expect(http?.connectMs).toBe(10_000);
    expect(http?.requestMs).toBe(60_000);
    expect(http?.maxConnections).toBe(20);
    expect(http?.proxy).toEqual({ type: 'http', port: 3128 });
    expect(http?.options).toEqual(['share_connections', 'disable_caching']);
    expect(http?.headers).toEqual(['x-api-key', 'x-tenant']);
    expect(http?.headerCount).toBe(2);
    expect(http?.slo).toBe('default');
    expect(http?.thinkMs).toBe(500);
    expect(http?.pollMax).toBe(30);
  });

  it('takes no value of a header, no proxy host and no user agent, even from a server that sends them', () => {
    const hostile = parseHttp({
      ...HTTP,
      default_headers: { 'x-api-key': CANARY },
      headers: [{ name: 'x-api-key', value: CANARY }, 'x-tenant'],
      protocol: {
        ...HTTP.protocol,
        user_agent: `agent ${CANARY}`,
        warm_up_url: `https://u:${CANARY}@host.example.com/x`,
        proxy: { type: 'http', port: 3128, host: `proxy.${CANARY}.example.com`, password: CANARY },
      },
    });
    expect(JSON.stringify(hostile)).not.toContain(CANARY);
    expect(hostile?.headers).toEqual(['x-tenant']);
  });

  it('answers nothing for data without the settings', () => {
    expect(parseHttp({})).toBeUndefined();
    expect(parseHttp('x')).toBeUndefined();
  });
});

describe('an address', () => {
  it('stays when it is a scheme, a masked host and a port', () => {
    expect(maskedAddress('https://***.example.com:8443')).toBe('https://***.example.com:8443');
    expect(maskedAddress('http://***')).toBe('http://***');
  });

  it('is hidden whole when it is not masked: a real host, a password, a path, a query', () => {
    for (const raw of [
      'https://api.shop.example.com',
      `https://user:${CANARY}@***.example.com`,
      `https://***.example.com/path?token=${CANARY}`,
      `https://***.example.com:8443#${CANARY}`,
      `not an address ${CANARY}`,
    ]) {
      const shown = maskedAddress(raw);
      expect(shown, raw).toBe('***');
    }
  });

  it('is absent when the answer has none', () => {
    expect(maskedAddress(null)).toBeNull();
    expect(maskedAddress(undefined)).toBeNull();
    expect(maskedAddress('')).toBeNull();
  });
});

describe('the environments with their details', () => {
  it('keeps of each the masked address, the state of the authentication, the names and the flags', () => {
    const envs = parseEnvDetails(ENVS);
    expect(envs).toHaveLength(2);
    expect(envs?.[0]).toEqual({
      name: 'staging',
      address: 'https://***.example.com',
      frontend: 'https://***.example.com:3000',
      proxy: false,
      isDefault: true,
      protected: false,
      auth: { type: 'bearer', state: 'set' },
      headers: ['x-api-key', 'x-tenant', 'x-trace'],
      headerCount: 3,
      variables: ['api_secret'],
      variableCount: 1,
      caps: { maxVu: 500, maxRps: 100 },
    });
    expect(envs?.[1]?.auth).toEqual({ type: 'basic', state: 'missing' });
    expect(envs?.[1]?.caps).toBeNull();
  });

  it('reads the names of headers and variables as the server sends them: objects with a name', () => {
    const found = parseEnvDetails({
      environments: [
        {
          ...ENVS.environments[0],
          headers: [{ name: 'x-region', inherited: false }, { name: 'x-channel' }],
          header_count: 2,
          variables: [{ name: 'tenant_id', inherited: true }],
          variable_count: 1,
        },
      ],
    });
    expect(found?.[0]?.headers).toEqual(['x-region', 'x-channel']);
    expect(found?.[0]?.variables).toEqual(['tenant_id']);
    const hostile = parseEnvDetails({
      environments: [
        {
          ...ENVS.environments[0],
          headers: [{ name: 'x-leak', value: CANARY }, { name: 'x-ok' }],
        },
      ],
    });
    expect(hostile?.[0]?.headers).toEqual(['x-ok']);
  });

  it('never keeps the key names of the authentication, a value of a header or an address that is not masked', () => {
    const hostile = parseEnvDetails({
      ...ENVS,
      environments: [
        {
          ...ENVS.environments[0],
          base_url: `https://admin:${CANARY}@api.shop.example.com/v1?key=${CANARY}`,
          frontend_url: `https://front.${CANARY}.example.com`,
          auth: { type: 'bearer', keys: [`token-${CANARY}`], state: 'set', token: CANARY },
          headers: ['x-api-key', { name: 'x-leak', value: CANARY }],
          default_headers: { 'x-api-key': CANARY },
          variables: ['api_secret'],
          variable_values: { api_secret: CANARY },
        },
      ],
    });
    expect(JSON.stringify(hostile)).not.toContain(CANARY);
    expect(hostile?.[0]?.address).toBe('***');
    expect(hostile?.[0]?.frontend).toBe('***');
  });

  it('takes a state of the authentication that is none of set, missing, none as unknown', () => {
    const envs = parseEnvDetails({
      ...ENVS,
      environments: [{ ...ENVS.environments[0], auth: { type: 'bearer', state: CANARY } }],
    });
    expect(envs?.[0]?.auth.state).toBeNull();
    expect(JSON.stringify(envs)).not.toContain(CANARY);
  });

  it('answers nothing for data without the list', () => {
    expect(parseEnvDetails({ mode: 'list' })).toBeUndefined();
  });
});

describe('the memory', () => {
  const kept = (): ProjectMemory => {
    let memory = EMPTY_MEMORY;
    memory = keepRead(memory, 'profile', PROJECT_GET, STAMP);
    memory = keepRead(memory, 'me', ME, STAMP);
    return memory;
  };

  it('starts with nothing read', () => {
    expect(EMPTY_MEMORY).toEqual({ marks: {} });
    expect(memoryNeedsRead(EMPTY_MEMORY, ['profile'], NOW)).toBe(true);
  });

  it('keeps what a read gave, with the time of the read, and does not touch the rest', () => {
    const memory = kept();
    expect(memory.profile?.app).toBe('spa');
    expect(memory.me?.role).toBe('editor');
    expect(memory.team).toBeUndefined();
    expect(memory.marks.profile).toEqual({ stamp: STAMP });
  });

  it('reads again what is old, failed, stale or never read; not what was read within the minute', () => {
    const memory = kept();
    expect(memoryNeedsRead(memory, ['profile', 'me'], NOW)).toBe(false);
    expect(memoryNeedsRead(memory, ['profile', 'team'], NOW)).toBe(true);
    expect(memoryNeedsRead(memory, ['profile'], NOW + 61_000)).toBe(true);
    expect(memoryNeedsRead(failRead(memory, 'me', 'read'), ['me'], NOW)).toBe(true);
    expect(memoryNeedsRead(markStale(memory, ['profile']), ['profile'], NOW)).toBe(true);
  });

  it('keeps the old value under a failed read and says why; a read of data it cannot use is a failure too', () => {
    const failed = failRead(kept(), 'profile', 'read');
    expect(failed.profile?.app).toBe('spa');
    expect(failed.marks.profile).toMatchObject({ failed: true, why: 'read' });
    const unusable = keepRead(kept(), 'me', { nothing: true }, STAMP);
    expect(unusable.marks.me).toMatchObject({ failed: true, why: 'no_data' });
    expect(unusable.me?.role).toBe('editor');
  });

  it('is replaced, not changed: the memory it was made from stays as it was', () => {
    const before = kept();
    const copy = JSON.stringify(before);
    keepRead(before, 'team', TEAM, STAMP);
    failRead(before, 'me', 'read');
    markStale(before, ['profile']);
    expect(JSON.stringify(before)).toBe(copy);
  });
});

const DOCS_ID = '5b1c7e20-8d4a-4f6b-9c3e-2a7f0d9e4b61';
const ENDPOINTS = {
  mode: 'list',
  docs_id: DOCS_ID,
  count: 5,
  total: 5,
  shown: 5,
  by_method: { POST: 2, GET: 3 },
  endpoints: [
    {
      id: 'e1',
      method: 'GET',
      path: '/cart',
      tags: ['cart', 'extra'],
      summary: 'Cart',
    },
    {
      id: 'e2',
      method: 'POST',
      path: '/cart/items',
      tags: ['cart'],
      summary: null,
    },
    { id: 'e3', method: 'GET', path: '/health', tags: [], summary: null },
  ],
};

describe('the endpoints of a docs version', () => {
  it('keeps the counts by method in the usual order, the server counts, and method, path and first tag', () => {
    const facts = parseEndpoints(ENDPOINTS);
    expect(facts?.docsId).toBe(DOCS_ID);
    expect(facts?.byMethod).toEqual([
      { method: 'GET', count: 3 },
      { method: 'POST', count: 2 },
    ]);
    expect(facts?.total).toBe(5);
    expect(facts?.items).toEqual([
      { method: 'GET', path: '/cart', tag: 'cart' },
      { method: 'POST', path: '/cart/items', tag: 'cart' },
      { method: 'GET', path: '/health', tag: null },
    ]);
  });

  it('counts from the list when the server gave no counts, and leaves out an entry with no method or path', () => {
    const facts = parseEndpoints({
      ...ENDPOINTS,
      by_method: undefined,
      endpoints: [...ENDPOINTS.endpoints, { method: 'get', path: '/x' }, { method: 'PUT' }],
    });
    expect(facts?.byMethod).toEqual([
      { method: 'GET', count: 2 },
      { method: 'POST', count: 1 },
    ]);
    expect(facts?.items).toHaveLength(3);
  });

  it('is nothing for an answer that is no list of a version, or names no id', () => {
    expect(parseEndpoints({ ...ENDPOINTS, mode: 'one' })).toBeUndefined();
    expect(parseEndpoints({ ...ENDPOINTS, docs_id: undefined })).toBeUndefined();
    expect(parseEndpoints({ ...ENDPOINTS, docs_id: 'a b' })).toBeUndefined();
    expect(parseEndpoints('text')).toBeUndefined();
  });

  it('passes a path through the sieve', () => {
    const facts = parseEndpoints({
      ...ENDPOINTS,
      endpoints: [{ method: 'GET', path: `/x Authorization: Bearer ${CANARY}`, tags: [] }],
    });
    expect(JSON.stringify(facts)).not.toContain(CANARY);
  });

  it('is kept under its key with a mark, and a read that holds no list is a failure', () => {
    const kept = keepRead(EMPTY_MEMORY, 'endpoints', ENDPOINTS, STAMP);
    expect(kept.endpoints?.total).toBe(5);
    expect(kept.marks.endpoints).toEqual({ stamp: STAMP });
    const failed = keepRead(kept, 'endpoints', { error: 'x' }, STAMP);
    expect(failed.marks.endpoints?.failed).toBe(true);
    expect(failed.endpoints?.total).toBe(5);
  });
});

describe('the notes of the project', () => {
  const NOTES = {
    project_id: 'p',
    count: 3,
    shown: 2,
    notes: [
      {
        id: 'n1',
        text: '\nAccept the banner first.\nThen go on.',
        created_at: '2026-11-20T10:00:00Z',
      },
      {
        id: 'n2',
        text: `Quote Authorization: Bearer ${CANARY}`,
        created_at: null,
      },
      { id: 'n3', text: '   ' },
    ],
  };

  it('keeps the first line of each and the day, and the count the server gave', () => {
    const facts = parseNotes(NOTES);
    expect(facts?.count).toBe(3);
    expect(facts?.notes[0]).toEqual({
      title: 'Accept the banner first.',
      day: '2026-11-20',
    });
    expect(facts?.notes[1]?.day).toBeNull();
    expect(facts?.notes).toHaveLength(2);
    expect(JSON.stringify(facts)).not.toContain(CANARY);
  });

  it('is nothing for an answer with no list of notes', () => {
    expect(parseNotes({ count: 1 })).toBeUndefined();
    expect(parseNotes(null)).toBeUndefined();
  });
});
