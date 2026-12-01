// The profile of a project around `project_set_profile` (the tool's own tests are in test/tools/project/setProfile.test.ts):
// the warning `profile_fields_uncertain` is opened by the analysis, shown by the status and by `project_get`,
// and closed by applying the setup or by setting the fields; an architecture nobody determined; the
// provenance of the applied profile.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { provenanceOf } from '../src/contract/setupGate.js';
import { PROFILE_DEFAULTS } from '../src/tools/project/profile.js';
import { unsureAfterApply } from '../src/tools/project/setup.js';
import { planSetup, seedProvenance, SETUP_SUGGESTIONS } from './fake-backend/routes/setup.js';
import { SHOP_IDS } from './golden/index.js';
import { settleClock } from './helpers/clock.js';
import { analysisHandle, type SetupEnvironment } from './helpers/projectSetup.js';
import { toolRig, type RigCallResult, type ToolRig } from './helpers/rig.js';
import { answering, person } from './helpers/consentPerson.js';
import {
  boundRig,
  card,
  flat,
  processOf,
  setStoredProfile,
  STORED_PROFILE,
  storedProfile,
  type CardView,
  TOOLS,
  uncertainOf,
  world,
  writes,
} from './tools/project/profileRig.js';

describe('project_get: the profile under the names project_set_profile takes', () => {
  it('shows a field the backend does not store with the default of the contract', () => {
    const contract = JSON.parse(
      readFileSync(
        join(import.meta.dirname, '..', '..', 'contracts', 'loadcraft-openapi.json'),
        'utf8',
      ),
    ) as {
      components: {
        schemas: { ProjectProfile: { properties: Record<string, { default?: unknown }> } };
      };
    };
    const properties = contract.components.schemas.ProjectProfile.properties;
    for (const [field, value] of Object.entries(PROFILE_DEFAULTS)) {
      const declared = properties[field];
      expect(declared, field).toBeDefined();
      // a field without a default in the contract is empty when not stored: null, or no items
      const expected = declared?.default ?? (Array.isArray(value) ? [] : null);
      expect(value, field).toEqual(expected);
    }
  });
});

// ---- the warning of the analysis ------------------------------------------------------------

const ENVIRONMENTS: readonly SetupEnvironment[] = [
  { name: 'perf', api: 'api.perf.example.com', frontend: 'perf.example.com', default: true },
];

/** The fixture's proposals with a weak guess of the client and a conflict about the login. */
const UNSURE_SUGGESTIONS = SETUP_SUGGESTIONS.map((item) =>
  item.field_path === 'project_profile.app_architecture'
    ? { ...item, value: 'mobile', confidence: 0.6 }
    : item.field_path === 'project_profile.auth_method'
      ? { ...item, status: 'conflicted' as const }
      : item.field_path === 'project_profile.has_async_operations'
        ? { ...item, confidence: 0.9 }
        : { ...item, status: 'suggested' as const },
);

function openapiDocument(): string {
  return JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'Shop API', version: '2.14.0', 'x-loadcraft-source': { commit: 'a41f9c2' } },
    paths: { '/items': { get: { operationId: 'listItems', summary: 'Items' } } },
  });
}

async function analysedRig(
  suggestions: typeof SETUP_SUGGESTIONS = UNSURE_SUGGESTIONS,
): Promise<{ r: ToolRig; id: string; analyze: RigCallResult }> {
  const r = await toolRig({
    tools: TOOLS,
    world: world('empty'),
    elicit: answering(person()),
    env: { LOADCRAFT_LOCALE: 'en' },
    files: { 'loadcraft/openapi.json': openapiDocument() },
  });
  planSetup(r.fake, { suggestions });
  const settle = (call: Promise<RigCallResult>): Promise<RigCallResult> => settleClock(r, call);
  const create = await settle(
    r.call('project_create', {
      name: 'shop',
      environment: { name: 'perf', api: ENVIRONMENTS[0]?.api },
    }),
  );
  expect(create.isError, create.text).toBe(false);
  const id = (create.outcome?.data as { project: { id: string } }).project.id;
  let analyze = await settle(
    r.call('project_analyze_setup', { openapi: 'loadcraft/openapi.json' }),
  );
  while (!analyze.isError && analyze.outcome?.status === 'running') {
    analyze = await settle(r.call('process_wait', { operation: analyze.outcome.operation }));
  }
  expect(analyze.isError, analyze.text).toBe(false);
  return { r, id, analyze };
}

describe('profile_fields_uncertain: opened by the analysis, closed by apply or by the fix', () => {
  it('the analysis names the unsure fields in its result and opens the warning', async () => {
    const { r, id, analyze } = await analysedRig();
    expect(flat(analyze.text)).toMatch(/2 fields unsure[^\n]*ask the user before applying/u);
    expect(analyze.text).toContain('app_architecture: mobile (confidence 60%)');
    expect(analyze.text).toContain('auth_method: bearer_jwt (sources disagree)');
    expect(analyze.text).toContain('project_set_profile');
    expect(uncertainOf(r, id)).toEqual(['auth_method', 'app_architecture']);
    const problem = processOf(r, id).problems.find(
      (item) => item.code === 'profile_fields_uncertain',
    );
    expect(problem?.severity).toBe('warning');
  });

  it('the status and project_get show it; apply closes it for the fields its result lists', async () => {
    const { r, id, analyze } = await analysedRig();
    const status = await r.call('process_get_status', {});
    expect(flat(status.text)).toMatch(/the analysis was unsure of: auth_method, app_architecture/u);
    const shown = await r.call('project_get', {});
    // nothing is applied yet: the stored value, marked
    expect(shown.text).toContain('app_architecture: spa (unsure)');
    expect(flat(shown.text)).toMatch(/the analysis was unsure of: auth_method, app_architecture/u);

    // apply lists app_architecture to check (a model wrote it), not auth_method (confident, from
    // the documentation): only the field the user was shown leaves the warning
    const handle = analysisHandle(analyze);
    const apply = await settleClock(r, r.call('project_apply_setup', { analysis: handle }));
    expect(apply.isError, apply.text).toBe(false);
    expect(apply.text).toContain('app_architecture: mobile');
    // not among the fields to check; named as still unsure, as the status names it
    expect(apply.text).not.toMatch(/^\s+auth_method:/mu);
    expect(flat(apply.text)).toContain('still unsure after the analysis: auth_method');
    expect(uncertainOf(r, id)).toEqual(['auth_method']);
    const after = await r.call('process_get_status', {});
    expect(flat(after.text)).toMatch(/the analysis was unsure of: auth_method →/u);
  });

  it('the world of the demo: after apply the status still names the field apply did not list', async () => {
    const { r, id, analyze } = await analysedRig(SETUP_SUGGESTIONS);
    expect(uncertainOf(r, id)).toEqual(['has_async_operations', 'uses_csrf']);
    const apply = await settleClock(
      r,
      r.call('project_apply_setup', { analysis: analysisHandle(analyze) }),
    );
    expect(apply.isError, apply.text).toBe(false);
    expect(uncertainOf(r, id)).toEqual(['uses_csrf']);
    const status = await r.call('process_get_status', {});
    expect(flat(status.text)).toContain('the analysis was unsure of: uses_csrf →');
  });

  it('setting a field drops it from the warning; the last one closes it', async () => {
    const { r, id } = await analysedRig();
    // the value the analysis proposed is confirmed as it is: nothing to write, the field is settled
    const confirmed = await r.call('project_set_profile', {
      fields: { auth_method: 'bearer_jwt' },
    });
    expect(confirmed.isError, confirmed.text).toBe(false);
    expect(uncertainOf(r, id)).toEqual(['app_architecture']);
    expect(flat(confirmed.text)).toContain('still unsure after the analysis: app_architecture');

    await card(r, { app_architecture: 'ssr' });
    expect(uncertainOf(r, id)).toEqual(['app_architecture']);
    await r.call('project_set_profile', {
      fields: { app_architecture: 'ssr' },
    });
    expect(uncertainOf(r, id)).toBeUndefined();
    expect(storedProfile(r, id)['app_architecture']).toBe('ssr');
  });
});

// ---- an architecture nobody determined and the provenance of the applied profile -------------

describe('app_architecture unknown: read, shown and settable', () => {
  it('project_set_profile takes unknown as a value of the contract', async () => {
    const r = await boundRig();
    const result = await card(r, { app_architecture: 'unknown' });
    expect((result.outcome?.data as CardView).card.changes).toEqual([
      { field: 'app_architecture', current: 'mobile', value: 'unknown' },
    ]);
  });

  it('applying the setup over a stored unknown architecture reads the profile and keeps it', async () => {
    const r = await boundRig();
    setStoredProfile(r, { ...STORED_PROFILE, app_architecture: 'unknown' });
    const apply = await settleClock(r, r.call('project_apply_setup', {}));
    expect(apply.isError, apply.text).toBe(false);
    expect(storedProfile(r)['app_architecture']).toBe('unknown');
  });

  it('an analysis that proposes unknown leaves the field to settle with the user after apply', async () => {
    const proposed = SETUP_SUGGESTIONS.map((item) =>
      item.field_path === 'project_profile.app_architecture'
        ? { ...item, value: 'unknown', confidence: 0.9, source_kinds: ['openapi' as const] }
        : { ...item, status: 'suggested' as const, confidence: 0.95 },
    );
    const { r, id, analyze } = await analysedRig(proposed);
    expect(analyze.text).toMatch(/app_architecture: unknown \(not determined/u);
    const apply = await settleClock(
      r,
      r.call('project_apply_setup', { analysis: analysisHandle(analyze) }),
    );
    expect(apply.isError, apply.text).toBe(false);
    expect(uncertainOf(r, id)).toEqual(['app_architecture']);
  });
});

describe('suggestions that need a confirmation', () => {
  const NEEDS_CONFIRMATION = SETUP_SUGGESTIONS.map((item) =>
    item.field_path === 'project_profile.has_async_operations'
      ? { ...item, status: 'needs_confirmation' as const, confidence: 0.6 }
      : { ...item, status: 'suggested' as const, confidence: 0.95 },
  );

  it('the analysis shows them as waiting for the user and opens the warning', async () => {
    const { r, id, analyze } = await analysedRig(NEEDS_CONFIRMATION);
    expect(flat(analyze.text)).toMatch(
      /has_async_operations: true \(needs the user's confirmation[^)]*\)/u,
    );
    expect(flat(analyze.text)).toMatch(
      /not applied: ask the user, then set it with project_set_profile/u,
    );
    expect(uncertainOf(r, id)).toEqual(['has_async_operations']);
  });

  it('apply leaves an unconfirmed one out of the profile and the field stays unsure', async () => {
    const { r, id, analyze } = await analysedRig(NEEDS_CONFIRMATION);
    const before = r.fake.calls.length;
    const apply = await settleClock(
      r,
      r.call('project_apply_setup', { analysis: analysisHandle(analyze) }),
    );
    expect(apply.isError, apply.text).toBe(false);
    const sent = r.fake.calls
      .slice(before)
      .find((call) => call.method === 'POST' && call.path.endsWith('/setup/apply'))?.body as {
      project_profile: Record<string, unknown>;
      confirmed_fields?: string[];
    };
    expect(sent.project_profile['has_async_operations']).toBe(false);
    expect(sent.confirmed_fields).toBeUndefined();
    expect(storedProfile(r, id)['has_async_operations']).toBe(false);
    expect(uncertainOf(r, id)).toEqual(['has_async_operations']);
  });

  it('apply takes no confirmation from the model: confirmed_fields is refused and the field stays held', async () => {
    const { r, id, analyze } = await analysedRig(NEEDS_CONFIRMATION);
    const before = r.fake.calls.length;
    const refused = await settleClock(
      r,
      r.call('project_apply_setup', {
        analysis: analysisHandle(analyze),
        confirmed_fields: ['has_async_operations'],
      }),
    );
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain('confirmed_fields');
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r, id)['has_async_operations']).not.toBe(true);
    expect(uncertainOf(r, id)).toEqual(['has_async_operations']);
  });

  it('the user settles a held field through the card of project_set_profile, which closes the warning', async () => {
    const { r, id, analyze } = await analysedRig(NEEDS_CONFIRMATION);
    await settleClock(r, r.call('project_apply_setup', { analysis: analysisHandle(analyze) }));
    expect(uncertainOf(r, id)).toEqual(['has_async_operations']);
    await card(r, { has_async_operations: true });
    expect(storedProfile(r, id)['has_async_operations']).toBe(false);
    await r.call('project_set_profile', {
      fields: { has_async_operations: true },
    });
    expect(storedProfile(r, id)['has_async_operations']).toBe(true);
    expect(uncertainOf(r, id)).toBeUndefined();
  });
});

describe('nothing unsure is no warning', () => {
  it('a missing or empty provenance names no field, and apply with nothing open lists none', () => {
    expect(provenanceOf(undefined)).toEqual([]);
    expect(provenanceOf({})).toEqual([]);
    expect(
      unsureAfterApply(
        { needsReview: [] },
        { open: [], recorded: [], held: [], unknownArchitecture: false },
      ),
    ).toEqual([]);
  });

  it('an analysis sure of every field leaves no line and no warning after apply', async () => {
    const sure = SETUP_SUGGESTIONS.map((item) => ({
      ...item,
      status: 'suggested' as const,
      confidence: 0.95,
      source_kinds: ['openapi' as const],
    }));
    const { r, id, analyze } = await analysedRig(sure);
    const apply = await settleClock(
      r,
      r.call('project_apply_setup', { analysis: analysisHandle(analyze) }),
    );
    expect(apply.isError, apply.text).toBe(false);
    expect(apply.text).not.toContain('still unsure');
    expect(uncertainOf(r, id)).toBeUndefined();
  });
});

describe('the provenance of the applied profile', () => {
  it('project_get shows where the applied values came from and marks the uncertain ones', async () => {
    const { r, analyze } = await analysedRig(SETUP_SUGGESTIONS);
    await settleClock(r, r.call('project_apply_setup', { analysis: analysisHandle(analyze) }));
    const shown = await r.call('project_get', {});
    expect(shown.isError, shown.text).toBe(false);
    const text = flat(shown.text);
    expect(text).toMatch(/auth_method: openapi · 95% · accepted/u);
    expect(text).toMatch(/uses_csrf: openapi · 93% · conflicted/u);
    expect(shown.text).toMatch(/uses_csrf \(unsure\)/u);
  });

  it('apply without an analysis opens the warning for fields the backend reports as uncertain', async () => {
    const r = await boundRig();
    seedProvenance(r.fake.store, SHOP_IDS.project, {
      app_architecture: {
        value: 'mobile',
        source_kinds: ['llm'],
        confidence: 0.55,
        rationale: 'The documentation mentions a phone client once.',
        status: 'needs_confirmation',
      },
      auth_method: {
        value: 'bearer_jwt',
        source_kinds: ['openapi'],
        confidence: 0.97,
        status: 'accepted',
      },
    });
    const apply = await settleClock(r, r.call('project_apply_setup', {}));
    expect(apply.isError, apply.text).toBe(false);
    expect(uncertainOf(r)).toEqual(['app_architecture']);
    const shown = await r.call('project_get', {});
    expect(flat(shown.text)).toMatch(
      /app_architecture: llm · 55% · needs_confirmation — The documentation mentions a phone client once\./u,
    );
  });
});
