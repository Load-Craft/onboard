// Vitest file (*.spec.ts: see series.spec.ts).
//
// The blocks of the Project group that read the project's own settings: "Ustawienia projektu" (the
// application, the authentication with its confidence, the description, the default load profile and
// SLA, your role with ⚠ when the permissions are limited, the team under Enter), "Ustawienia HTTP"
// (limits, proxy, option and header NAMES) and the environments with their details (masked address,
// state of the authentication, header names, protection, the check). At the widths the panel is seen
// at: 65, 116 and 156, and in the half a wide panel gives a block (57).
import { describe, expect, it } from 'vitest';

import { EMPTY_PANEL_DATA } from '../../src/panel/data.js';
import {
  keepRead,
  EMPTY_MEMORY,
  failRead,
  markStale,
  type ProjectMemory,
} from '../../src/panel/memory.js';
import { parseEnvs, envsBlock, type BodyContext } from '../../src/panel/project.js';
import { httpBlock, settingsBlock } from '../../src/panel/settings.js';
import { SHORT_LINES, shellTree, type Block, type ListRow } from '../../src/panel/shell.js';
import { blockColumns } from '../../src/panel/place.js';
import { drawnLines, minWidth, textOfPanel } from '../../src/panel/tree.js';

const CANARY = 'CANARY-SECRET-7f3a';
const STAMP = '2026-12-02T11:59:30.000Z';
const NOW = Date.parse('2026-12-02T12:00:00Z');
const WIDTHS = [65, 116, 156] as const;

const PROJECT_GET = {
  project: { id: 'p', name: 'shop' },
  profile: {
    app_architecture: 'spa',
    api_protocol: 'rest',
    auth_method: 'bearer_jwt',
    additional_notes: 'Checkout is the busiest flow.\nSecond line.',
  },
  uncertain: [],
  provenance: [
    { field: 'auth_method', sources: ['openapi'], confidence: 0.95, status: 'accepted' },
  ],
};
const ME_OWNER = {
  mode: 'me',
  me: { user_id: 'u', role: 'owner', permissions: { admin: true, edit: true, execute: true } },
};
const ME_EDITOR = {
  mode: 'me',
  me: { user_id: 'u', role: 'editor', permissions: { admin: false, edit: true, execute: true } },
};
const ME_VIEWER = {
  mode: 'me',
  me: { user_id: 'u', role: 'viewer', permissions: { admin: false, edit: false, execute: false } },
};
const TEAM = {
  mode: 'list',
  count: 2,
  members: [
    {
      id: 'm-1',
      user_id: '3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70',
      role: 'owner',
      joined_at: '2026-11-20T09:00:00Z',
    },
    {
      id: 'm-2',
      user_id: '8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18',
      role: 'editor',
      joined_at: '2026-11-21T09:00:00Z',
    },
  ],
};
const PROFILES = {
  count: 2,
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
      durationS: 90,
      rampS: null,
      isDefault: true,
    },
  ],
};
const HTTP = {
  base_url: 'https://***.example.com:8443',
  headers: ['x-api-key', 'x-tenant'],
  header_count: 2,
  protocol: {
    connection_timeout_ms: 10_000,
    request_timeout_ms: 60_000,
    max_connections_per_host: 20,
    proxy: { type: 'http', port: 3128 },
    options_on: ['share_connections'],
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
const MANY_HEADERS = {
  ...HTTP,
  headers: ['x-a', 'x-b', 'x-c', 'x-d', 'x-e', 'x-f'],
  header_count: 6,
};
const ENV_DETAILS = {
  mode: 'list',
  environments: [
    {
      id: 'e-1',
      name: 'staging',
      base_url: 'https://***.example.com',
      frontend_url: 'https://***.example.com:3000',
      proxy: false,
      is_default: true,
      protected: false,
      caps: { max_vu: 500, max_rps: 100 },
      auth: { type: 'bearer', keys: [], state: 'set' },
      headers: ['x-api-key', 'x-tenant', 'x-trace', 'x-extra', 'x-more'],
      header_count: 5,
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
      protected: true,
      caps: null,
      auth: { type: 'basic', keys: [], state: 'missing' },
      headers: [],
      header_count: 0,
      variables: [],
      variable_count: 0,
    },
  ],
};
const STATUS = {
  environments: [
    { name: 'staging', protected: false, check: { state: 'ok', at: '2026-12-02T10:00:00Z' } },
    {
      name: 'prod-eu',
      protected: true,
      check: { state: 'failed', at: '2026-12-01T12:00:00Z', code: 'blocked' },
    },
  ],
};

const fill = (me: unknown = ME_OWNER, http: unknown = HTTP): ProjectMemory => {
  let memory = EMPTY_MEMORY;
  memory = keepRead(memory, 'profile', PROJECT_GET, STAMP);
  memory = keepRead(memory, 'me', me, STAMP);
  memory = keepRead(memory, 'team', TEAM, STAMP);
  memory = keepRead(memory, 'profiles', PROFILES, STAMP);
  memory = keepRead(memory, 'http', http, STAMP);
  memory = keepRead(memory, 'envs', ENV_DETAILS, STAMP);
  return memory;
};

const ctx = (over: Partial<BodyContext> = {}): BodyContext => ({
  locale: 'pl',
  columns: 116,
  nowMs: NOW,
  ...over,
});

const factOf = (block: Block, label: string) => block.facts?.find((fact) => fact.label === label);

describe('Ustawienia projektu', () => {
  it('is a block of facts, key to value, with no list to choose from', () => {
    const block = settingsBlock(fill(), ctx());
    expect(block.section).toBe('settings');
    expect(block.title).toBe('Ustawienia projektu');
    expect(block.state).toBe('facts');
    expect(block.header).toBeUndefined();
  });

  it('says the application, the authentication with its confidence and the description', () => {
    const block = settingsBlock(fill(), ctx());
    expect(factOf(block, 'Aplikacja')?.value).toBe('spa · rest');
    expect(factOf(block, 'Uwierzytelnianie')?.value).toBe('bearer_jwt · pewność 95%');
    expect(factOf(block, 'Opis')?.value).toBe('Checkout is the busiest flow.');
  });

  it('marks the authentication when the analysis was unsure of it', () => {
    const memory = keepRead(
      fill(),
      'profile',
      { ...PROJECT_GET, uncertain: ['auth_method'] },
      STAMP,
    );
    const fact = factOf(settingsBlock(memory, ctx()), 'Uwierzytelnianie');
    expect(fact?.value).toMatch(/^⚠ /u);
    expect(fact?.color).toBe('warning');
  });

  it('says the default load profile and the SLA tier, and a summary of the HTTP settings', () => {
    const block = settingsBlock(fill(), ctx());
    expect(factOf(block, 'Domyślny profil')?.value).toBe('smoke · smoke · 5 VU · 1 min 30 s');
    expect(factOf(block, 'SLA')?.value).toBe('default');
    expect(factOf(block, 'HTTP')?.value).toBe('żądanie 60000 ms · 20 połączeń · 2 nagłówki');
  });

  it('says there is no default profile when none is marked', () => {
    const memory = keepRead(
      fill(),
      'profiles',
      { ...PROFILES, items: [{ ...PROFILES.items[0] }] },
      STAMP,
    );
    expect(factOf(settingsBlock(memory, ctx()), 'Domyślny profil')?.value).toBe('brak');
  });

  it('leaves out what was not read: no profile line without the read, no SLA without the HTTP read', () => {
    let memory = keepRead(EMPTY_MEMORY, 'profile', PROJECT_GET, STAMP);
    memory = keepRead(memory, 'me', ME_OWNER, STAMP);
    const block = settingsBlock(memory, ctx());
    expect(factOf(block, 'Domyślny profil')).toBeUndefined();
    expect(factOf(block, 'SLA')).toBeUndefined();
    expect(factOf(block, 'HTTP')).toBeUndefined();
    expect(factOf(block, 'Aplikacja')).toBeDefined();
  });

  it('says your role and what it lets you do; no ⚠ when it lets you do everything', () => {
    const fact = factOf(settingsBlock(fill(ME_OWNER), ctx()), 'Twoja rola');
    expect(fact?.value).toBe('owner · administracja, edycja, uruchamianie');
    expect(fact?.color).toBeUndefined();
  });

  it('puts ⚠ in warning colour on a role with limited permissions, and says a viewer only reads', () => {
    const editor = factOf(settingsBlock(fill(ME_EDITOR), ctx()), 'Twoja rola');
    expect(editor?.value).toBe('⚠ editor · edycja, uruchamianie');
    expect(editor?.color).toBe('warning');
    const viewer = factOf(settingsBlock(fill(ME_VIEWER), ctx()), 'Twoja rola');
    expect(viewer?.value).toBe('⚠ viewer · tylko odczyt');
    expect(viewer?.color).toBe('warning');
    expect(settingsBlock(fill(ME_VIEWER), ctx()).alert).toBe('⚠ ograniczone uprawnienia');
    expect(settingsBlock(fill(ME_OWNER), ctx()).alert).toBeUndefined();
  });

  it('gives no list of members until Enter: one row that says how many, whose details are id, role and date', () => {
    const block = settingsBlock(fill(), ctx());
    expect(block.facts?.some((fact) => fact.label === 'Zespół')).toBe(false);
    expect(block.rows).toHaveLength(1);
    const row = block.rows?.[0] as ListRow;
    expect(row.key).toBe('all');
    expect(row.cells).toContain('Zespół');
    expect(row.cells).toContain('2');
    expect(row.details.map((detail) => `${detail.label} ${detail.value}`)).toEqual([
      'owner 3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70 · 2026-11-20',
      'editor 8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18 · 2026-11-21',
    ]);
  });

  it('has no row when the team was not read', () => {
    const memory = keepRead(EMPTY_MEMORY, 'profile', PROJECT_GET, STAMP);
    expect(settingsBlock(memory, ctx()).rows ?? []).toEqual([]);
  });

  it('is loading before the first read and says why when the profile could not be read', () => {
    expect(settingsBlock(EMPTY_MEMORY, ctx()).state).toBe('loading');
    const failed = failRead(EMPTY_MEMORY, 'profile', 'read');
    const block = settingsBlock(failed, ctx());
    expect(block.state).toBe('error');
    expect(block.reason).toBe('read');
  });

  it('keeps the facts read before under a failed read, and says it is refreshing when stale', () => {
    const failed = failRead(fill(), 'me', 'read');
    const block = settingsBlock(failed, ctx());
    expect(block.state).toBe('error');
    expect(factOf(block, 'Aplikacja')).toBeDefined();
    // A mark of "read again at the next visit" is not a read in flight: only a read that runs says so.
    expect(settingsBlock(markStale(fill(), ['profile']), ctx()).refreshing).toBeUndefined();
    expect(
      settingsBlock(markStale(fill(), ['profile']), ctx({ refreshing: true })).refreshing,
    ).toBe(true);
  });

  it('keeps every text short and on one line', () => {
    const memory = keepRead(
      fill(),
      'profile',
      {
        ...PROJECT_GET,
        profile: { ...PROJECT_GET.profile, additional_notes: `x\u001b[31m${'y'.repeat(900)}` },
      },
      STAMP,
    );
    for (const fact of settingsBlock(memory, ctx()).facts ?? []) {
      expect(fact.value).not.toContain('\n');
      expect(fact.value).not.toContain(String.fromCharCode(27));
      expect([...fact.value].length).toBeLessThanOrEqual(200);
    }
  });
});

describe('Ustawienia HTTP', () => {
  it('is a block of facts: the masked address, the limits, the proxy, the options, the pauses, the SLA, the counts', () => {
    const block = httpBlock(fill(), ctx());
    expect(block.section).toBe('http');
    expect(block.title).toBe('Ustawienia HTTP');
    expect(block.state).toBe('facts');
    expect(factOf(block, 'Adres bazowy')?.value).toBe('https://***.example.com:8443');
    expect(factOf(block, 'Limity czasu')?.value).toBe('połączenie 10000 ms · żądanie 60000 ms');
    expect(factOf(block, 'Połączenia')?.value).toBe('20 na host');
    expect(factOf(block, 'Proxy')?.value).toBe('http · port 3128');
    expect(factOf(block, 'Opcje')?.value).toBe('share_connections');
    expect(factOf(block, 'Pauzy')?.value).toContain('uniform');
    expect(factOf(block, 'Pauzy')?.value).toContain('500 ms');
    expect(factOf(block, 'Odpytywanie')?.value).toBe('do 30 prób');
    expect(factOf(block, 'SLA')?.value).toContain('default');
    expect(factOf(block, 'Zawartość')?.value).toBe(
      'scenariusze 4 · konfiguracje 2 · zestawy danych 1',
    );
  });

  it('shows the names of the headers, and no value', () => {
    const fact = factOf(httpBlock(fill(), ctx()), 'Nagłówki');
    expect(fact?.value).toBe('x-api-key, x-tenant');
  });

  it('says there is no proxy, and no options, when there are none', () => {
    const memory = keepRead(
      fill(),
      'http',
      { ...HTTP, protocol: { ...HTTP.protocol, proxy: null, options_on: [] } },
      STAMP,
    );
    const block = httpBlock(memory, ctx());
    expect(factOf(block, 'Proxy')?.value).toBe('brak');
    expect(factOf(block, 'Opcje')?.value).toBe('brak');
  });

  it('shows a few names and the rest under Enter: one line per header name', () => {
    // All the names fit in a wide block: no row to open.
    const wide = httpBlock(fill(ME_OWNER, MANY_HEADERS), ctx());
    expect(factOf(wide, 'Nagłówki')?.value).toBe('x-a, x-b, x-c, x-d, x-e, x-f');
    expect(wide.rows ?? []).toEqual([]);
    const block = httpBlock(fill(ME_OWNER, MANY_HEADERS), ctx({ columns: 36 }));
    expect(factOf(block, 'Nagłówki')?.value).toBe('x-a, x-b +4');
    const row = block.rows?.[0] as ListRow;
    expect(row.key).toBe('all');
    expect(row.details.map((detail) => detail.value)).toEqual([
      'x-a',
      'x-b',
      'x-c',
      'x-d',
      'x-e',
      'x-f',
    ]);
    expect(row.cells).toContain('6');
  });

  it('has no row when every header name is already shown', () => {
    expect(httpBlock(fill(), ctx()).rows ?? []).toEqual([]);
  });

  it('is loading, then an error with the reason', () => {
    expect(httpBlock(EMPTY_MEMORY, ctx()).state).toBe('loading');
    const failed = failRead(EMPTY_MEMORY, 'http', 'read');
    expect(httpBlock(failed, ctx()).state).toBe('error');
  });
});

describe('Środowiska with their details', () => {
  const known = () => {
    const loaded = parseEnvs(STATUS, STAMP);
    if (loaded === undefined) throw new Error('status did not parse');
    return loaded;
  };
  const rowOf = (block: Block, key: string): ListRow => {
    const found = block.rows?.find((row) => row.key === key);
    if (found === undefined) throw new Error(`no row ${key}`);
    return found;
  };
  const detailOf = (row: ListRow, label: string): string | undefined =>
    row.details.find((detail) => detail.label === label)?.value;

  it('adds a column that says which environment is the default', () => {
    const block = envsBlock(known(), ctx({ columns: 116 }), fill());
    expect(block.header).toContain('DOMYŚLNE');
    expect(rowOf(block, 'staging').cells).toContain('✓');
    expect(rowOf(block, 'prod-eu').cells.trimEnd().endsWith('✓')).toBe(false);
  });

  it('has no such column in the half of a wide panel, and says the default in the details instead', () => {
    const block = envsBlock(known(), ctx({ columns: 57 }), fill());
    expect(block.header).not.toContain('DOMYŚLNE');
    expect(block.rows?.[0]?.cells ?? '').toContain('staging');
    expect(block.rows?.[0]?.cells ?? '').not.toContain('…');
    expect(detailOf(rowOf(block, 'staging'), 'Domyślne')).toBe('tak');
    expect(detailOf(rowOf(block, 'prod-eu'), 'Domyślne')).toBeUndefined();
    expect(
      detailOf(rowOf(envsBlock(known(), ctx({ columns: 116 }), fill()), 'staging'), 'Domyślne'),
    ).toBeUndefined();
  });

  it('shows the masked address, the state of the authentication and the names of the headers first', () => {
    const row = rowOf(envsBlock(known(), ctx(), fill()), 'staging');
    expect(row.details.slice(0, 3).map((detail) => detail.label)).toEqual([
      'Adres',
      'Uwierzytelnianie',
      'Nagłówki',
    ]);
    expect(detailOf(row, 'Adres')).toBe('https://***.example.com');
    expect(detailOf(row, 'Uwierzytelnianie')).toBe('bearer · ustawione');
    expect(detailOf(row, 'Nagłówki')).toBe('x-api-key, x-tenant, x-trace, x-extra, x-more');
  });

  it('says none when an environment has no headers, and how many when the names did not come', () => {
    const none = rowOf(envsBlock(known(), ctx(), fill()), 'prod-eu');
    expect(detailOf(none, 'Nagłówki')).toBe('brak');
    const unread = keepRead(
      fill(),
      'envs',
      {
        ...ENV_DETAILS,
        environments: [{ ...ENV_DETAILS.environments[0], headers: [], header_count: 2 }],
      },
      STAMP,
    );
    expect(detailOf(rowOf(envsBlock(known(), ctx(), unread), 'staging'), 'Nagłówki')).toBe(
      '2 nagłówki',
    );
  });

  it('cuts the names to the width of the block and counts the rest', () => {
    const row = rowOf(envsBlock(known(), ctx({ columns: 56 }), fill()), 'staging');
    expect(detailOf(row, 'Nagłówki')).toBe('x-api-key, x-tenant +3');
  });

  it('warns on an authentication whose credentials are missing, and says there is none when there is none', () => {
    const row = rowOf(envsBlock(known(), ctx(), fill()), 'prod-eu');
    expect(detailOf(row, 'Uwierzytelnianie')).toBe('⚠ basic · brak danych');
    expect(row.details.find((d) => d.label === 'Uwierzytelnianie')?.color).toBe('warning');
    const none = keepRead(
      fill(),
      'envs',
      {
        ...ENV_DETAILS,
        environments: [
          { ...ENV_DETAILS.environments[0], auth: { type: 'none', keys: [], state: 'none' } },
        ],
      },
      STAMP,
    );
    expect(detailOf(rowOf(envsBlock(known(), ctx(), none), 'staging'), 'Uwierzytelnianie')).toBe(
      'brak',
    );
  });

  it('keeps the protection text and the check in the details, with the address and the headers above', () => {
    const row = rowOf(envsBlock(known(), ctx(), fill()), 'prod-eu');
    expect(row.details.map((detail) => detail.label).slice(0, 5)).toEqual([
      'Adres',
      'Uwierzytelnianie',
      'Nagłówki',
      'Ochrona',
      'Sprawdzone',
    ]);
    expect(detailOf(row, 'Ochrona')).toBe('test na tym środowisku wymaga Twojej zgody');
  });

  it('keeps the first lines to six and puts the rest under Enter: front, proxy, limits, variables, each header name', () => {
    const row = rowOf(envsBlock(known(), ctx({ columns: 56 }), fill()), 'staging');
    expect(row.details.length).toBeGreaterThan(SHORT_LINES);
    const labels = row.details.map((detail) => detail.label);
    for (const label of ['Front', 'Proxy', 'Limity', 'Zmienne']) expect(labels).toContain(label);
    // Every header name has its own line, and all of them are past the short view.
    const named = row.details.slice(SHORT_LINES).filter((detail) => detail.label === 'Nagłówek');
    expect(named.map((detail) => detail.value)).toEqual([
      'x-api-key',
      'x-tenant',
      'x-trace',
      'x-extra',
      'x-more',
    ]);
    expect(detailOf(row, 'Limity')).toBe('500 użytkowników · 100 żądań/s');
    expect(detailOf(row, 'Proxy')).toBe('brak');
  });

  it('is what it was before the read of the details when they are not there', () => {
    const row = rowOf(envsBlock(known(), ctx(), EMPTY_MEMORY), 'prod-eu');
    expect(row.details.map((detail) => detail.label)).toEqual(['Ochrona', 'Sprawdzone', 'Powód']);
  });

  it('draws nothing that looks like an address of the environment but the masked one', () => {
    for (const width of WIDTHS) {
      const block = envsBlock(known(), ctx({ columns: width }), fill());
      const all = JSON.stringify(block);
      expect(all).not.toContain('api.shop');
      expect(all).toContain('https://***.example.com');
    }
  });

  it('is empty before any status was read', () => {
    expect(envsBlock(EMPTY_PANEL_DATA, ctx(), EMPTY_MEMORY).state).toBe('loading');
  });
});

describe('what is drawn', () => {
  const hostile = (): ProjectMemory => {
    let memory = fill();
    memory = keepRead(
      memory,
      'profile',
      {
        ...PROJECT_GET,
        profile: {
          ...PROJECT_GET.profile,
          auth_token_endpoint: `https://auth.example.com/token?key=${CANARY}`,
          additional_notes: `Bearer ${CANARY}`,
        },
      },
      STAMP,
    );
    memory = keepRead(
      memory,
      'http',
      {
        ...HTTP,
        base_url: `https://admin:${CANARY}@api.shop.example.com/v1`,
        default_headers: { 'x-api-key': CANARY },
        protocol: { ...HTTP.protocol, user_agent: CANARY, warm_up_url: `https://x/${CANARY}` },
      },
      STAMP,
    );
    memory = keepRead(
      memory,
      'envs',
      {
        ...ENV_DETAILS,
        environments: ENV_DETAILS.environments.map((env) => ({
          ...env,
          base_url: `https://root:${CANARY}@db.internal.example.com/x?t=${CANARY}`,
          auth: { type: 'bearer', keys: [CANARY], state: 'set', token: CANARY },
          default_headers: { 'x-api-key': CANARY },
        })),
      },
      STAMP,
    );
    return memory;
  };

  for (const width of WIDTHS) {
    it(`at ${String(width)}: no canary, no real host and no password in any line of the group`, () => {
      const memory = hostile();
      const envs = parseEnvs(STATUS, STAMP);
      const body: BodyContext = ctx({ columns: width });
      const blocks = [
        settingsBlock(memory, body),
        httpBlock(memory, body),
        envsBlock(envs ?? EMPTY_PANEL_DATA, body, memory),
      ];
      const tree = shellTree({
        locale: 'pl',
        columns: width,
        rows: 40,
        place: { group: 'p', section: 1 },
        blocks,
        open: { settings: true, http: true, envs: true },
      });
      const drawn = drawnLines(tree).join('\n') + textOfPanel(tree);
      expect(drawn).not.toContain(CANARY);
      expect(drawn).not.toContain('api.shop');
      expect(drawn).not.toContain('db.internal');
      expect(drawn).not.toMatch(/root|admin:/u);
      expect(JSON.stringify(memory)).not.toContain(CANARY);
    });
  }
});

describe('the group at the widths the panel is seen at', () => {
  const group = (width: number, open: Parameters<typeof shellTree>[0]['open'] = {}) => {
    const memory = fill(ME_EDITOR, MANY_HEADERS);
    const body = ctx({ columns: blockColumns(width, 'p') });
    const envs = parseEnvs(STATUS, STAMP);
    const tree = shellTree({
      locale: 'pl',
      columns: width,
      rows: 60,
      place: { group: 'p', section: 1 },
      blocks: [
        settingsBlock(memory, body),
        envsBlock(envs ?? EMPTY_PANEL_DATA, body, memory),
        httpBlock(memory, body),
      ],
      open,
    });
    return { tree, text: textOfPanel(tree) };
  };

  for (const width of WIDTHS) {
    it(`at ${String(width)}: every block says what it holds and no row is wider than the panel`, () => {
      const { tree, text } = group(width);
      for (const needle of [
        'Ustawienia projektu',
        'Aplikacja',
        'spa · rest',
        'Twoja rola',
        '⚠ editor',
        'Środowiska',
        'Ustawienia HTTP',
        'Adres bazowy',
        'https://***.example.com:8443',
        'Nagłówki',
      ]) {
        expect(text, needle).toContain(needle);
      }
      for (const node of tree.children) {
        expect(minWidth(node), textOfPanel(node).slice(0, 40)).toBeLessThanOrEqual(width);
      }
    });

    it(`at ${String(width)}: Enter shows the whole team and every header name, and nothing but names`, () => {
      const { text } = group(width, { settings: true, http: true, envs: true });
      expect(text).toContain('3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70 · 2026-11-20');
      expect(text).toContain('8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18 · 2026-11-21');
      for (const name of ['x-a', 'x-b', 'x-c', 'x-d', 'x-e', 'x-f']) {
        expect(text, name).toContain(name);
      }
      expect(text).toContain('Enter zwiń');
    });
  }

  it('is two columns from 110 columns and one below it', () => {
    const grid = (width: number) =>
      group(width).tree.children.some(
        (node) => node.type === 'Box' && node.props['key'] === 'columns',
      );
    expect([65, 109, 110, 116, 156].map(grid)).toEqual([false, false, true, true, true]);
  });

  it('offers no action of its own: a block of facts holds no phrase and the environments only the check', () => {
    const memory = fill();
    const body = ctx();
    for (const block of [settingsBlock(memory, body), httpBlock(memory, body)]) {
      for (const row of block.rows ?? []) expect(row.actions).toEqual([]);
    }
    const acts = (envsBlock(parseEnvs(STATUS, STAMP) ?? EMPTY_PANEL_DATA, body, memory).rows ?? [])
      .flatMap((row) => row.actions)
      .map((action) => action.act);
    expect([...new Set(acts)]).toEqual(['checkEnv']);
  });

  it('says the same in English', () => {
    const block = settingsBlock(fill(ME_EDITOR), ctx({ locale: 'en' }));
    expect(block.title).toBe('Project settings');
    expect(factOf(block, 'Your role')?.value).toBe('⚠ editor · edit, run tests');
    expect(block.alert).toBe('⚠ limited permissions');
    expect(httpBlock(fill(), ctx({ locale: 'en' })).title).toBe('HTTP settings');
  });
});

describe('Ustawienia projektu: the notes', () => {
  const NOTES = {
    project_id: 'p',
    count: 3,
    shown: 3,
    notes: [
      {
        id: 'n1',
        text: 'Accept the banner first.\nThen go on.',
        created_at: '2026-11-20T10:00:00Z',
      },
      {
        id: 'n2',
        text: 'Login asks the e-mail first.',
        created_at: '2026-11-22T08:00:00Z',
      },
      { id: 'n3', text: 'A note with no day.' },
    ],
  };

  it('says how many notes the project has, as one fact', () => {
    const memory = keepRead(fill(), 'notes', NOTES, STAMP);
    expect(factOf(settingsBlock(memory, ctx()), 'Notatki')?.value).toBe('3');
    expect(factOf(settingsBlock(memory, ctx({ locale: 'en' })), 'Notes')?.value).toBe('3');
    expect(factOf(settingsBlock(fill(), ctx()), 'Notatki')).toBeUndefined();
  });

  it('opens the notes under the same Enter as the team, each part under a heading, a note as day and first line', () => {
    const memory = keepRead(fill(), 'notes', NOTES, STAMP);
    const block = settingsBlock(memory, ctx());
    expect(block.rows).toHaveLength(1);
    const row = block.rows?.[0] as ListRow;
    expect(row.key).toBe('all');
    expect(row.cells).toBe('Zespół: 2 · Notatki: 3 · Enter pokaż');
    expect(row.details.map((detail) => `${detail.label} ${detail.value}`.trim())).toEqual([
      'Zespół',
      'owner 3f2a9c1e-7b45-4d68-a0e2-9c1d5b8f3e70 · 2026-11-20',
      'editor 8c1d4e72-2b50-49a3-b6f1-0d7e9a3c5b18 · 2026-11-21',
      'Notatki',
      '2026-11-20 Accept the banner first.',
      '2026-11-22 Login asks the e-mail first.',
      '— A note with no day.',
    ]);
    expect(settingsBlock(memory, ctx({ locale: 'en' })).rows?.[0]?.cells).toBe(
      'Team: 2 · Notes: 3 · Enter show',
    );
  });

  it('opens the notes alone when there is no team, and the team alone when there are no notes', () => {
    const noTeam = keepRead(
      keepRead(EMPTY_MEMORY, 'profile', PROJECT_GET, STAMP),
      'notes',
      NOTES,
      STAMP,
    );
    const row = settingsBlock(noTeam, ctx()).rows?.[0] as ListRow;
    expect(row.cells).toBe('Notatki: 3 · Enter pokaż');
    expect(row.details[0]?.label).toBe('2026-11-20');
    const noNotes = settingsBlock(fill(), ctx()).rows?.[0] as ListRow;
    expect(noNotes.cells).toBe('Zespół: 2 · Enter pokaż');
    expect(noNotes.details).toHaveLength(2);
  });

  it('shows a count of notes with no list behind it as the count only', () => {
    const memory = keepRead(
      keepRead(EMPTY_MEMORY, 'profile', PROJECT_GET, STAMP),
      'notes',
      { count: 4, notes: [] },
      STAMP,
    );
    const block = settingsBlock(memory, ctx());
    expect(factOf(block, 'Notatki')?.value).toBe('4');
    expect(block.rows ?? []).toEqual([]);
  });

  it('draws the notes only when Enter has opened them, at every width', () => {
    for (const width of WIDTHS) {
      const memory = keepRead(fill(), 'notes', NOTES, STAMP);
      const draw = (open: Readonly<Partial<Record<'settings', true>>>) =>
        textOfPanel(
          shellTree({
            locale: 'pl',
            columns: width,
            rows: 60,
            place: { group: 'p', section: 0 },
            blocks: [settingsBlock(memory, ctx({ columns: blockColumns(width, 'p') }))],
            open,
          }),
        );
      expect(draw({}), String(width)).not.toContain('Login asks the e-mail first.');
      expect(draw({ settings: true }), String(width)).toContain('Login asks the e-mail first.');
      expect(draw({}), String(width)).toContain('Notatki');
    }
  });
});
