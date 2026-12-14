// `project_set_profile` (module project) on the kit's consent card, level 2: the first call reads the profile and makes
// the card (each field with its current and its new value, nothing written); the repeat with the same arguments asks the
// person in the dialog of the client; only their yes writes the fields and keeps every other field. The model has no
// argument that confirms (`confirm` is refused as unknown) and no `project`. The log entry keeps the previous values for
// the undo by the same tool. The fake backend is compared, not only the answer.

import { describe, expect, it } from 'vitest';

import { projectSetProfile } from '../../../src/tools/project/setProfile.js';
import { SHOP_IDS } from '../../golden/index.js';
import { SHAPE_CANARY } from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person } from '../../helpers/consentPerson.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig } from '../../helpers/rig.js';
import {
  BOUND,
  boundRig,
  card,
  flat,
  processOf,
  setStoredProfile,
  STORED_PROFILE,
  storedProfile,
  TOOLS,
  world,
  writes,
  type CardView,
} from './profileRig.js';

describe('project_set_profile: the catalog and the arguments', () => {
  it('is written as the catalog says: level 2, the card, the log, the undo, the argument fields', () => {
    expectCatalogEntry(projectSetProfile);
  });

  it('the legacy arguments and an unknown profile field are refused before anything is sent', async () => {
    const r = await boundRig();
    const before = r.fake.calls.length;
    for (const args of [
      { fields: { app_architecture: 'spa' }, project: 'shop' },
      { fields: { app_architecture: 'spa' }, confirm: true },
      { fields: { not_a_field: 1 } },
      { fields: {} },
      {},
    ]) {
      const result = await r.call('project_set_profile', args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    expect(r.fake.calls.slice(before)).toEqual([]);
  });

  it('a credential in additional_notes is masked on the card and the card writes nothing', async () => {
    const r = await boundRig();
    const before = r.fake.calls.length;
    const result = await card(r, { additional_notes: `Authorization: Bearer ${SHAPE_CANARY}` });
    expect(result.text).not.toContain(SHAPE_CANARY);
    expect(JSON.stringify(result.outcome)).not.toContain(SHAPE_CANARY);
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r)['additional_notes']).toBe('orders are paged by 20');
  });
});

describe('project_set_profile: a consent card first, the write on its repeat', () => {
  it('the card lives through other calls: reads of other tools, then the yes two minutes later (DOKTOR-11)', async () => {
    const clock = createTestClock(Date.parse('2026-11-27T20:00:00Z'));
    const r = await toolRig({
      tools: TOOLS,
      world: world('project'),
      elicit: answering(person()),
      env: { LOADCRAFT_LOCALE: 'pl' },
      files: BOUND,
      clock,
      processServices: true,
    });
    setStoredProfile(r, STORED_PROFILE);
    const fields = { app_architecture: 'spa' };
    await card(r, fields);
    // the person reads the card while the model looks around: status, the project, the status again
    for (const [name, args] of [
      ['process_get_status', {}],
      ['project_get', {}],
      ['process_get_status', { format: 'data' }],
      ['project_get', {}],
    ] as const) {
      await clock.advance(20_000);
      const read = await r.call(name, args);
      expect(read.isError, read.text).toBe(false);
    }
    await clock.advance(60_000);
    const done = await r.call('project_set_profile', { fields });
    expect(done.isError, done.text).toBe(false);
    expect(done.text).not.toContain('straciła ważność');
    expect(storedProfile(r)['app_architecture']).toBe('spa');
  });

  it('a card past its 30 minutes says when it was issued: a yes after 32 minutes gets a new card (DOKTOR-11)', async () => {
    const clock = createTestClock(Date.parse('2026-11-27T18:56:42Z'));
    const r = await toolRig({
      tools: TOOLS,
      world: world('project'),
      elicit: answering(person()),
      env: { LOADCRAFT_LOCALE: 'pl' },
      files: BOUND,
      clock,
    });
    setStoredProfile(r, STORED_PROFILE);
    const fields = { app_architecture: 'spa' };
    await card(r, fields);
    await clock.advance(32 * 60_000);
    const again = await r.call('project_set_profile', { fields });
    expect(again.isError, again.text).toBe(false);
    expect(flat(again.text)).toContain('Poprzednia karta wygasła: to jest nowa.');
    expect((again.outcome?.data as CardView).renewed).toBe('expired');
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
    const en = await toolRig({
      tools: TOOLS,
      world: world('project'),
      files: BOUND,
      clock,
      elicit: answering(person()),
    });
    setStoredProfile(en, STORED_PROFILE);
    await card(en, fields);
    await clock.advance(45 * 60_000);
    const enAgain = await en.call('project_set_profile', { fields });
    expect(flat(enAgain.text)).toContain('The earlier card expired: this is a new one.');
    expect(storedProfile(en)['app_architecture']).toBe('mobile');
  });

  it('the first call is a card with the current and the new values and writes nothing', async () => {
    const r = await boundRig();
    const before = r.fake.calls.length;
    const result = await card(r, { app_architecture: 'spa', has_pagination: true });
    const data = result.outcome?.data as CardView;

    expect(data.consent).toBe('needed');
    expect(data.level).toBe(2);
    expect(data.card.changes).toEqual([
      { field: 'app_architecture', current: 'mobile', value: 'spa' },
    ]);
    expect(data.card.unchanged).toEqual(['has_pagination']);
    expect(result.text).toContain('app_architecture: mobile → spa');
    expect(result.text).not.toMatch(/token|confirm:/iu);
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
  });

  it('the repeat with the token writes the fields once and keeps every other field', async () => {
    const r = await boundRig();
    await card(r, { app_architecture: 'spa', auth_method: 'session_cookie' });
    const before = r.fake.calls.length;
    const done = await r.call('project_set_profile', {
      fields: { app_architecture: 'spa', auth_method: 'session_cookie' },
    });
    expect(done.isError, done.text).toBe(false);

    const calls = r.fake.calls.slice(before);
    expect(writes(calls)).toEqual([`PUT /api/v1/projects/${SHOP_IDS.project}`]);
    const sent = calls.find((call) => call.method === 'PUT')?.body as {
      project_profile: Record<string, unknown>;
    };
    // the whole profile is sent: the backend replaces the stored one with it
    expect(sent.project_profile).toMatchObject({
      app_architecture: 'spa',
      auth_method: 'session_cookie',
      auth_token_endpoint: 'POST /auth/login',
      has_pagination: true,
      idp_domains: ['login.example.com'],
      additional_notes: 'orders are paged by 20',
      app_description: { summary: 'a shop with orders' },
    });
    const stored = storedProfile(r);
    expect(stored).toMatchObject({
      app_architecture: 'spa',
      auth_method: 'session_cookie',
      has_pagination: true,
      idp_domains: ['login.example.com'],
      app_description: { summary: 'a shop with orders' },
      agent_guidance: [{ id: 'g-1', text: 'skip the newsletter popup' }],
    });
    expect(done.text).toContain('2 profile fields set in project "shop"');
    expect(done.text).toContain('auth_method: bearer_jwt → session_cookie');
  });

  it('a profile changed after the card gets a new card and nothing is written', async () => {
    const r = await boundRig();
    await card(r, { app_architecture: 'spa' });
    setStoredProfile(r, { ...STORED_PROFILE, has_pagination: false });
    const before = r.fake.calls.length;
    const result = await r.call('project_set_profile', {
      fields: { app_architecture: 'spa' },
    });
    expect(result.isError, result.text).toBe(false);
    const renewed = result.outcome?.data as CardView & { renewed?: string };
    expect(renewed.consent).toBe('needed');
    expect(renewed.renewed).toBe('changed');
    expect(result.text).toContain('this is a new one');
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
  });

  it('a token of a card for other fields gets a new card and nothing is written', async () => {
    const r = await boundRig();
    await card(r, { app_architecture: 'spa' });
    const result = await r.call('project_set_profile', {
      fields: { app_architecture: 'ssr' },
    });
    expect(result.isError, result.text).toBe(false);
    const renewed = result.outcome?.data as CardView & { renewed?: string };
    expect(renewed.renewed).toBe('changed');
    expect(renewed.card.changes).toEqual([
      { field: 'app_architecture', current: 'mobile', value: 'ssr' },
    ]);
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
  });

  it('a value outside the contract is refused before anything is sent', async () => {
    const r = await boundRig();
    const before = r.fake.calls.length;
    const result = await r.call('project_set_profile', {
      fields: { app_architecture: 'desktop' },
    });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('app_architecture');
    expect(result.text).toContain('spa');
    expect(r.fake.calls.slice(before)).toEqual([]);
  });

  it('the log entry keeps the previous values, and the undo restores them through a new card', async () => {
    const r = await boundRig();
    const fields = { app_architecture: 'spa', idp_domains: [] };
    await card(r, fields);
    await r.call('project_set_profile', { fields });

    const entry = processOf(r).log.find(
      (item) => item.tool === 'project_set_profile' && item.undo !== undefined,
    );
    expect(entry?.undo).toEqual({
      tool: 'project_set_profile',
      args: { fields: { app_architecture: 'mobile', idp_domains: ['login.example.com'] } },
      level: 2,
      note: expect.any(String) as unknown,
    });
    // the card of the undo shows the way back; its repeat writes the previous values
    const undo = await card(r, entry?.undo?.args['fields'] as Record<string, unknown>);
    expect((undo.outcome?.data as CardView).card.changes).toEqual([
      { field: 'app_architecture', current: 'spa', value: 'mobile' },
      { field: 'idp_domains', current: [], value: ['login.example.com'] },
    ]);
    await r.call('project_set_profile', {
      fields: entry?.undo?.args['fields'],
    });
    expect(storedProfile(r)).toMatchObject({
      app_architecture: 'mobile',
      idp_domains: ['login.example.com'],
      additional_notes: 'orders are paged by 20',
    });
  });

  it('a yes serves one write: the same call after it, and again after its undo, is a card again', async () => {
    const r = await boundRig();
    const fields = { app_architecture: 'spa' };
    await card(r, fields);
    const done = await r.call('project_set_profile', { fields });
    expect(done.isError, done.text).toBe(false);
    // the same call again finds the value set: nothing is sent
    const sent = r.fake.calls.length;
    const twice = await r.call('project_set_profile', { fields });
    expect(twice.text).toContain('nothing to change');
    expect(writes(r.fake.calls.slice(sent))).toEqual([]);

    const back = { app_architecture: 'mobile' };
    await card(r, back);
    await r.call('project_set_profile', { fields: back });
    expect(storedProfile(r)['app_architecture']).toBe('mobile');

    // the profile is again what the first card showed, yet the yes of that card is used up
    const before = r.fake.calls.length;
    const again = await r.call('project_set_profile', { fields });
    expect(again.isError, again.text).toBe(false);
    expect((again.outcome?.data as CardView).consent).toBe('needed');
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
  });

  it('the model has no confirm: any value is an unknown argument and writes nothing', async () => {
    const r = await boundRig();
    const fields = { app_architecture: 'spa' };
    await card(r, fields);
    const before = r.fake.calls.length;
    for (const confirm of ['0123456789abcdef', 'yes', true]) {
      const result = await r.call('project_set_profile', { fields, confirm });
      expect(result.isError, String(confirm)).toBe(true);
    }
    expect(writes(r.fake.calls.slice(before))).toEqual([]);
    expect(storedProfile(r)['app_architecture']).toBe('mobile');
  });

  it('no, a closed dialog and no person write nothing', async () => {
    const fields = { app_architecture: 'spa' };
    for (const answer of ['unticked', 'declined', 'cancelled'] as const) {
      const r = await toolRig({
        tools: TOOLS,
        world: world('project'),
        files: BOUND,
        elicit: answering(person(answer)),
      });
      setStoredProfile(r, STORED_PROFILE);
      await card(r, fields);
      const result = await r.call('project_set_profile', { fields });
      expect(result.text, answer).toMatch(/consent_missing/u);
      expect(storedProfile(r)['app_architecture']).toBe('mobile');
    }
    const mute = await toolRig({ tools: TOOLS, world: world('project'), files: BOUND });
    setStoredProfile(mute, STORED_PROFILE);
    await mute.call('project_set_profile', { fields }).catch(() => undefined);
    expect((await mute.call('project_set_profile', { fields })).text).not.toMatch(
      /consent_missing/u,
    );
    expect(storedProfile(mute)['app_architecture']).toBe('mobile');
  });

  it('only the confirmed write leaves an undo; the card leaves none', async () => {
    const r = await boundRig();
    await card(r, { app_architecture: 'spa' });
    expect(processOf(r).log.filter((item) => item.undo !== undefined)).toEqual([]);
  });
});
