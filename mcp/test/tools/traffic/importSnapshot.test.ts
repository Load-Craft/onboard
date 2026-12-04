// `traffic_import_snapshot` (module traffic) on a consent card that a level 1 lowers: with save=false
// the file is only validated (one request to the preview route, nothing stored, no card, nobody asked);
// with save=true (the default) the first call makes a card from what the plugin knows of the file
// (its format, size and sha256) and only the person's yes uploads it. The file goes as its own bytes
// in the backend's `file` envelope; what LoadCraft cannot tell from it, it asks, and the questions are
// the answer of the call (no card while one is open). The fake backend is compared, not only the
// answer; the undo (`traffic_delete`) is the entry's own.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { trafficDelete } from '../../../src/tools/traffic/delete.js';
import { trafficImportSnapshot } from '../../../src/tools/traffic/importSnapshot.js';
import { registerAllRoutes } from '../../fake-backend/routes/index.js';
import { seedTrafficUploadPlan } from '../../fake-backend/routes/traffic.js';
import type { Fake } from '../../fake-backend/server.js';
import { seedShop } from '../../fake-backend/worlds/shop.js';
import { SHOP_IDS } from '../../golden/index.js';
import {
  BACKEND_CANARY,
  CANARY,
  CANARY_PREFIX_LENGTH,
  SHAPE_CANARY,
} from '../../helpers/canary.js';
import { createTestClock } from '../../helpers/clock.js';
import { answering, person, type Person } from '../../helpers/consentPerson.js';
import { dataOf } from '../../helpers/dataWorlds.js';
import { expectCatalogEntry } from '../../helpers/moduleContract.js';
import { toolRig, type RigCallResult, type ToolRig } from '../../helpers/rig.js';
import { loggedCalls } from '../../helpers/undo.js';

const TOOL = 'traffic_import_snapshot';
const PROJECT = SHOP_IDS.project;

const CSV = [
  'bucket_start,count,route',
  '2026-06-01T00:00:00Z,10,GET /',
  '2026-06-01T00:01:00Z,12,GET /',
  '2026-06-01T00:00:00Z,3,POST /cart',
  '',
].join('\n');
// a table LoadCraft reads without asking: times with their offset, a bucket the times tell
const MAPPING = { unit: 'requests', entry_route: 'GET /' };
// wall times without a zone, and a minute without a row: LoadCraft asks the zone and gap or zero
const LOCAL_CSV = [
  'time,count',
  '2026-06-01 00:00:00,10',
  '2026-06-01 00:01:00,12',
  '2026-06-01 00:03:00,4',
  '',
].join('\n');
const ANSWERS = { timezone: 'Europe/Warsaw', missing: 'gap' };
const PACKET = {
  schema_version: 1,
  window: { start: '2026-06-01T00:00:00Z', end: '2026-06-02T00:00:00Z' },
  bucket_seconds: 3600,
  unit: 'requests',
  timezone: 'Europe/Warsaw',
  source: { kind: 'prometheus', query: `up{job="x"} password=${BACKEND_CANARY}` },
  entry_route: `GET / Authorization: Bearer ${SHAPE_CANARY}`,
  rows: [
    { bucket_start: '2026-06-01T00:00:00Z', route: 'GET /', count: 5 },
    { bucket_start: '2026-06-01T01:00:00Z', route: 'GET /', count: 7 },
    { bucket_start: '2026-06-01T00:00:00Z', route: 'POST /cart', count: 1 },
  ],
};
const DETAIL = '2026-06-01 00:00 → 2026-06-01 00:02, 60 s buckets, requests, 2 routes.';

/** The body the plugin sends for a file: its bytes in base64, the answers given, no browser zone. */
const envelope = (
  name: string,
  bytes: string | Buffer,
  mapping: Readonly<Record<string, unknown>> = {},
) => ({
  format: 'file',
  files: [{ name, data: Buffer.from(bytes).toString('base64') }],
  mapping,
  browser_timezone: null,
});

interface Options {
  readonly who?: Person | null;
  readonly locale?: 'en' | 'pl';
  readonly files?: Readonly<Record<string, string>>;
  readonly plan?: Parameters<typeof seedTrafficUploadPlan>[2];
}

function rig(options: Options = {}): Promise<ToolRig> {
  const who = options.who === undefined ? person() : options.who;
  return toolRig({
    tools: [trafficImportSnapshot, trafficDelete],
    world: (fake: Fake) => {
      registerAllRoutes(fake);
      seedShop(fake.store, { stage: 'project' });
      if (options.plan !== undefined) seedTrafficUploadPlan(fake.store, PROJECT, options.plan);
    },
    clock: createTestClock(Date.parse('2026-11-27T12:00:00Z')),
    env: { LOADCRAFT_LOCALE: options.locale ?? 'en' },
    files: {
      'loadcraft/project.json': JSON.stringify({
        schema: 1,
        url: 'https://app.loadcraft.io',
        project: { id: PROJECT, name: 'shop' },
      }),
      'traffic/june.csv': CSV,
      'traffic/day.json': JSON.stringify(PACKET),
      'traffic/local.csv': LOCAL_CSV,
      ...options.files,
    },
    ...(who === null ? {} : { elicit: answering(who) }),
  });
}

const code = (result: RigCallResult): string | undefined =>
  result.isError ? /^\[([a-z_]+)\]/u.exec(result.text)?.[1] : undefined;
const uploads = (r: ToolRig) =>
  r.fake.calls.filter(
    (call) => call.method === 'POST' && call.path.includes('/production-traffic/snapshots'),
  );
const previews = (r: ToolRig) => uploads(r).filter((call) => call.path.endsWith('/preview'));
const saves = (r: ToolRig) => uploads(r).filter((call) => !call.path.endsWith('/preview'));
const stored = (r: ToolRig): { id: string }[] =>
  r.fake.store.collection<{ id: string }>('traffic_snapshots').list();
const stateFile = (r: ToolRig): string => join(r.workspace, 'loadcraft', '.cache', 'state.json');
const kept = (r: ToolRig): string[] => {
  if (!existsSync(stateFile(r))) return [];
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    drafts?: Record<string, unknown>;
  };
  return Object.keys(state.drafts ?? {}).filter((key) => key.startsWith(`card:${TOOL}:`));
};

interface ProcessView {
  readonly choices: { readonly run: { readonly traffic_snapshot_id?: string } };
  readonly steps: {
    readonly traffic: { readonly checks: { readonly snapshot?: { readonly ok: boolean | null } } };
  };
  readonly problems: readonly { readonly code: string; readonly severity: string }[];
  readonly operations: readonly unknown[];
}
const processOf = (r: ToolRig): ProcessView | undefined => {
  if (!existsSync(stateFile(r))) return undefined;
  const state = JSON.parse(readFileSync(stateFile(r), 'utf8')) as {
    process?: Record<string, ProcessView>;
  };
  return state.process?.[PROJECT];
};

describe('traffic_import_snapshot: save=false, the lowered call', () => {
  it('carries its catalog entry and is written on the consent card', () => {
    expectCatalogEntry(trafficImportSnapshot);
    expect(trafficImportSnapshot.implemented).toBe(true);
    expect(trafficImportSnapshot.onCard).toBe(true);
  });

  it('validates a CSV through the preview route without a card, and stores and writes nothing', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, { file: 'traffic/june.csv', save: false });
    expect(result.isError, result.text).toBe(false);
    expect(result.text).toBe(
      [
        `Traffic file traffic/june.csv is valid (nothing saved): ${DETAIL}`,
        'Quality: 2 buckets, 0 gaps, 0 resets.',
      ].join('\n'),
    );
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(saves(r)).toEqual([]);
    expect(previews(r)).toHaveLength(1);
    expect(previews(r)[0]?.body).toEqual(envelope('june.csv', CSV));
    expect(stored(r)).toEqual([]);
    const entry = loggedCalls(r).at(-1) as ReturnType<typeof loggedCalls>[number] & {
      consent?: unknown;
    };
    expect(entry).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Import traffic snapshot from traffic/june.csv',
      result: 'snapshot june.csv: quality 2 buckets, 0 gaps',
    });
    expect(entry.consent).toBeUndefined();
    expect(entry.undo).toBeUndefined();
    const process = processOf(r);
    expect(process?.choices.run.traffic_snapshot_id).toBeUndefined();
    expect(process?.steps.traffic.checks.snapshot).toBeUndefined();
    expect(process?.problems ?? []).toEqual([]);
    expect(process?.operations ?? []).toEqual([]);
  });

  it('sends a JSON packet file as its bytes, and runs for a client that cannot ask', async () => {
    const r = await rig({ who: null });
    const result = await r.call(TOOL, { file: 'traffic/day.json', save: false });
    expect(result.isError, result.text).toBe(false);
    expect(previews(r)[0]?.body).toEqual(envelope('day.json', JSON.stringify(PACKET)));
    expect(result.text.split('\n')[0]).toContain(
      'Traffic file traffic/day.json is valid (nothing saved): 2026-06-01 00:00 → 2026-06-02 00:00, 3600 s buckets, requests, 2 routes.',
    );
  });

  it('format=data: the counts as the backend gives them, no list and no value of the file', async () => {
    const r = await rig();
    const result = await r.call(TOOL, {
      file: 'traffic/june.csv',
      save: false,
      format: 'data',
    });
    const data = dataOf<Record<string, unknown>>(result);
    expect(data).toMatchObject({
      mode: 'preview',
      file: 'traffic/june.csv',
      format: 'csv',
      window_start: '2026-06-01T00:00:00Z',
      window_end: '2026-06-01T00:02:00Z',
      bucket_seconds: 60,
      unit: 'requests',
      timezone: 'UTC',
      entry_route: null,
      source_kind: 'table',
      routes: 2,
      quality: { buckets: 2, gaps: 0, partials: 0, resets: 0, rows: 3, unusable: 0 },
    });
    expect(data?.['content_sha256']).toMatch(/^[0-9a-f]{64}$/u);
    expect(JSON.stringify(data)).not.toContain('POST /cart');
  });

  it('a report with gaps shows their count, and a preview opens no problem', async () => {
    const r = await rig({ plan: { gaps: 3 } });
    const result = await r.call(TOOL, { file: 'traffic/june.csv', save: false });
    expect(result.text).toContain('Quality: 2 buckets, 3 gaps, 0 resets.');
    expect(processOf(r)?.problems ?? []).toEqual([]);
  });

  it("sends the file's own bytes: a UTF-16 table with its byte order mark is never decoded by the plugin", async () => {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(CSV, 'utf16le')]);
    const r = await rig();
    writeFileSync(join(r.workspace, 'traffic/excel.csv'), bytes);
    const result = await r.call(TOOL, { file: 'traffic/excel.csv', save: false });
    expect(result.isError, result.text).toBe(false);
    expect(previews(r)[0]?.body).toEqual(envelope('excel.csv', bytes));
    expect(result.text.split('\n')[0]).toBe(
      `Traffic file traffic/excel.csv is valid (nothing saved): ${DETAIL}`,
    );
  });

  it("LoadCraft's questions about the file are the answer: what it asks, what it proposes, nothing stored", async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, { file: 'traffic/local.csv', save: false });
    expect(result.isError, result.text).toBe(false);
    expect(result.text.split('\n')).toEqual([
      'LoadCraft reads traffic/local.csv as table and needs answers first (nothing saved):',
      "- timezone: These times carry no zone: a spreadsheet tool, and Grafana's Formatted data, writes them in local time. Which zone are they in? Proposed: UTC.",
      '- missing: 1 buckets have no row. Gap or zero?',
      expect.stringMatching(/^Ask the user, then call again with mapping: \{"<field>": answer\}/u),
    ]);
    const data = dataOf<Record<string, unknown>>(
      await r.call(TOOL, { file: 'traffic/local.csv', save: false, format: 'data' }),
    );
    expect(data).toEqual({
      mode: 'questions',
      file: 'traffic/local.csv',
      format: 'csv',
      read_as: 'table',
      questions: [
        expect.objectContaining({ field: 'timezone', options: [], proposed: 'UTC' }),
        expect.objectContaining({ field: 'missing', options: [], proposed: null }),
      ],
    });
    // the columns and the cells of the file are not part of the answer
    expect(JSON.stringify(data)).not.toMatch(/count|2026-06-01 00:0/u);
    expect(who.asked).toEqual([]);
    expect(saves(r)).toEqual([]);
    expect(stored(r)).toEqual([]);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      result: 'snapshot local.csv: quality 2 questions open',
    });
  });

  it('the answers go in mapping, as given, and the file is read with them', async () => {
    const r = await rig();
    const result = await r.call(TOOL, {
      file: 'traffic/local.csv',
      mapping: ANSWERS,
      save: false,
      format: 'data',
    });
    expect(result.isError, result.text).toBe(false);
    expect(previews(r)[0]?.body).toEqual(envelope('local.csv', LOCAL_CSV, ANSWERS));
    expect(dataOf<Record<string, unknown>>(result)).toMatchObject({
      mode: 'preview',
      timezone: 'Europe/Warsaw',
      bucket_seconds: 60,
      quality: { gaps: 1 },
    });
  });

  it('a question, its options and a proposal are masked like any text LoadCraft read from the file', async () => {
    const r = await rig();
    r.fake.faults.next(
      'POST',
      '/api/v1/projects/{project_id}/production-traffic/snapshots/preview',
      {
        status: 200,
        body: {
          snapshot: null,
          file: {
            format: 'access_log',
            data_rows: 3,
            missing_buckets: 0,
            filled_buckets: 0,
            mapping: { timezone: `password=${BACKEND_CANARY}` },
            questions: [
              {
                field: 'time_key',
                text: `None of the keys names a time. Authorization: Bearer ${SHAPE_CANARY}`,
                options: ['ts', `token=${BACKEND_CANARY}`],
              },
              { field: 'timezone', text: 'Which zone are they in?' },
            ],
          },
        },
      },
    );
    const result = await r.call(TOOL, { file: 'traffic/june.csv', save: false, format: 'data' });
    expect(result.isError, result.text).toBe(false);
    for (const text of [result.text, JSON.stringify(dataOf(result))]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
    }
    const data = dataOf<{ read_as: string; questions: { field: string; options: string[] }[] }>(
      result,
    );
    expect(data?.read_as).toBe('access_log');
    expect(data?.questions.map((question) => question.field)).toEqual(['time_key', 'timezone']);
    expect(data?.questions[0]?.options[0]).toBe('ts');
  });
});

describe('traffic_import_snapshot: save=true, the card and the decision', () => {
  it('the first call makes the card from the local facts and sends nothing', async () => {
    const who = person();
    const r = await rig({ who });
    const result = await r.call(TOOL, { file: 'traffic/june.csv', mapping: MAPPING });
    expect(result.isError, result.text).toBe(false);
    const size = Buffer.byteLength(CSV);
    expect(result.text.split('\n').slice(0, 5)).toEqual([
      'Consent needed (level 2) · Import traffic snapshot from traffic/june.csv',
      `  File: traffic/june.csv (csv, ${String(size)} bytes)`,
      '  Save: yes (stored as a snapshot of the project)',
      expect.stringMatching(
        new RegExp(`^ {2}File content: ${String(size)} bytes, sha256 [0-9a-f]{16}…$`, 'u'),
      ),
      '  Settings: {"unit":"requests","entry_route":"GET /"}',
    ]);
    expect(result.text).toContain('Cost: uploads the file');
    expect(result.text).toContain('Can be undone: traffic_delete with kind=snapshot removes it');
    expect(saves(r)).toEqual([]);
    expect(who.asked).toEqual([]);
    expect(kept(r)).toHaveLength(1);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'queued',
      args: 'Import traffic snapshot from traffic/june.csv',
    });
  });

  it('the card of a JSON packet shows its window and unit as masked text, never a row', async () => {
    const r = await rig();
    const card = await r.call(TOOL, { file: 'traffic/day.json' });
    expect(card.text).toContain('Packet: 2026-06-01T00:00:00Z → 2026-06-02T00:00:00Z, requests');
    for (const text of [card.text, JSON.stringify(dataOf(card))]) {
      expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(text).not.toContain('POST /cart');
    }
  });

  it("the person's yes uploads once: 201 stores it, the state remembers it, the entry carries the undo", async () => {
    const who = person();
    const r = await rig({ who });
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    const done = await r.call(TOOL, args);
    expect(done.isError, done.text).toBe(false);
    const [snapshot] = stored(r);
    expect(stored(r)).toHaveLength(1);
    const id = snapshot?.id ?? '';
    expect(done.text).toBe(
      [
        `Saved as snapshot [${id}].`,
        DETAIL,
        'Quality: 2 buckets, 0 gaps, 0 resets.',
        'To undo: traffic_delete with kind=snapshot and this snapshot.',
      ].join('\n'),
    );
    expect(who.asked).toHaveLength(1);
    expect(who.asked[0]).toContain('Cost: uploads the file');
    expect(saves(r)).toHaveLength(1);
    // every pass of the card reads the backend's digest through the preview route; only the yes saves, once
    expect(previews(r).length).toBeGreaterThanOrEqual(2);
    expect(saves(r)[0]?.body).toEqual(envelope('june.csv', CSV));
    const process = processOf(r);
    expect(process?.choices.run.traffic_snapshot_id).toBe(id);
    expect(process?.steps.traffic.checks.snapshot?.ok).toBe(true);
    expect(process?.operations ?? []).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(loggedCalls(r).at(-1)).toMatchObject({
      tool: TOOL,
      status: 'ok',
      args: 'Import traffic snapshot from traffic/june.csv',
      result: 'snapshot june.csv: quality 2 buckets, 0 gaps',
      consent: { via: 'client_dialog' },
      undo: { tool: 'traffic_delete', args: { kind: 'snapshot', item_id: id } },
    });
  });

  it('format=data of a saved call: the snapshot, created, the summary and the counts', async () => {
    const r = await rig();
    const args = { file: 'traffic/june.csv', format: 'data' };
    await r.call(TOOL, args);
    const done = await r.call(TOOL, args);
    const id = stored(r)[0]?.id;
    expect(dataOf<Record<string, unknown>>(done)).toMatchObject({
      mode: 'saved',
      snapshot_id: id,
      created: true,
      file: 'traffic/june.csv',
      format: 'csv',
      window_start: '2026-06-01T00:00:00Z',
      bucket_seconds: 60,
      unit: 'requests',
      source_kind: 'table',
      routes: 2,
      quality: { buckets: 2, gaps: 0, partials: 0, resets: 0, rows: 3, unusable: 0 },
    });
  });

  it('the same file again is already stored: no card, nobody asked, no save request, nothing new', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    const before = processOf(r)?.choices.run.traffic_snapshot_id;
    const asked = who.asked.length;
    const again = await r.call(TOOL, args);
    const id = stored(r)[0]?.id ?? '';
    expect(again.isError, again.text).toBe(false);
    expect(again.text.split('\n')[0]).toBe(
      `Already stored as snapshot [${id}] (same content), nothing new.`,
    );
    expect(again.text).not.toContain('Consent needed');
    expect(again.text).not.toContain('To undo');
    expect(stored(r)).toHaveLength(1);
    expect(saves(r)).toHaveLength(1);
    expect(who.asked).toHaveLength(asked);
    expect(kept(r)).toEqual([]);
    expect(processOf(r)?.choices.run.traffic_snapshot_id).toBe(before);
    expect(loggedCalls(r).at(-1)?.undo).toBeUndefined();
  });

  it('a JSON packet in other bytes with the same canonical content is already stored too (the backend digests the packet, not the file)', async () => {
    const reordered = { ...PACKET, rows: [...PACKET.rows].reverse() };
    const r = await rig({ files: { 'traffic/day-reordered.json': JSON.stringify(reordered) } });
    const first = { file: 'traffic/day.json' };
    await r.call(TOOL, first);
    await r.call(TOOL, first);
    const second = await r.call(TOOL, { file: 'traffic/day-reordered.json' });
    expect(second.text.split('\n')[0]).toContain('Already stored as snapshot');
    expect(stored(r)).toHaveLength(1);
    expect(saves(r)).toHaveLength(1);
  });

  it('a table in other bytes is another packet (LoadCraft names it by its bytes and the answers): a card', async () => {
    const r = await rig({
      files: {
        'traffic/june-reordered.csv': [
          'bucket_start,count,route',
          '2026-06-01T00:00:00Z,3,POST /cart',
          '2026-06-01T00:01:00Z,12,GET /',
          '2026-06-01T00:00:00Z,10,GET /',
          '',
        ].join('\n'),
      },
    });
    const first = { file: 'traffic/june.csv' };
    await r.call(TOOL, first);
    await r.call(TOOL, first);
    const second = await r.call(TOOL, { file: 'traffic/june-reordered.csv' });
    expect(second.text).toContain('Consent needed');
    expect(saves(r)).toHaveLength(1);
  });

  it('a file with open questions is no card: the questions come back, nobody is asked, nothing is saved', async () => {
    const who = person();
    const r = await rig({ who });
    const open = await r.call(TOOL, { file: 'traffic/local.csv' });
    expect(open.isError, open.text).toBe(false);
    expect(open.text).not.toContain('Consent needed');
    expect(open.text.split('\n')[0]).toBe(
      'LoadCraft reads traffic/local.csv as table and needs answers first (nothing saved):',
    );
    expect(who.asked).toEqual([]);
    expect(kept(r)).toEqual([]);
    expect(saves(r)).toEqual([]);
    // answered, it is a card like any other file, and the yes saves it with the answers
    const args = { file: 'traffic/local.csv', mapping: ANSWERS };
    const card = await r.call(TOOL, args);
    expect(card.text).toContain('Consent needed');
    expect(card.text).toContain('  Settings: {"timezone":"Europe/Warsaw","missing":"gap"}');
    const done = await r.call(TOOL, args);
    expect(done.isError, done.text).toBe(false);
    expect(who.asked).toHaveLength(1);
    expect(saves(r)).toHaveLength(1);
    expect(saves(r)[0]?.body).toEqual(envelope('local.csv', LOCAL_CSV, ANSWERS));
    expect(stored(r)).toHaveLength(1);
  });

  it('a file of another content is a card, as before, with the backend digest in its facts', async () => {
    const r = await rig();
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    writeFileSync(
      join(r.workspace, 'traffic/june.csv'),
      `${CSV}2026-06-01T00:01:00Z,4,POST /cart\n`,
    );
    const other = await r.call(TOOL, { ...args, format: 'data' });
    const data = dataOf<{ consent?: string; card?: { content_sha256?: string } }>(other);
    expect(data?.consent).toBe('needed');
    expect(data?.card?.content_sha256).toMatch(/^[0-9a-f]{16,}$/u);
    expect(saves(r)).toHaveLength(1);
  });

  it('the card may send the preview and nothing else that writes: the save route is not among its POSTs', async () => {
    const { CARD_READS } = await import('../../../src/tools/traffic/importSnapshot.js');
    expect(CARD_READS).toHaveLength(1);
    expect(CARD_READS[0]).toMatch(/\/production-traffic\/snapshots\/preview$/u);
    expect(CARD_READS).not.toContain(CARD_READS[0]?.replace(/\/preview$/u, ''));
  });

  it("a stored copy the preview does not name yet still ends as the backend's 200: already stored, nothing new", async () => {
    const r = await rig();
    const args = { file: 'traffic/day.json' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    expect(stored(r)).toHaveLength(1);
    const route = `/api/v1/projects/${PROJECT}/production-traffic/snapshots/preview`;
    const real = (await (
      await fetch(`${r.fake.url}${route}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${r.fake.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(envelope('day.json', JSON.stringify(PACKET))),
      })
    ).json()) as { file: null; snapshot: Record<string, unknown> };
    // the preview read in the card names no copy (it was stored a moment ago elsewhere): the card of
    // the next call reads it once, the repeat that asks the person twice
    for (let pass = 0; pass < 3; pass += 1) {
      r.fake.faults.next(
        'POST',
        '/api/v1/projects/{project_id}/production-traffic/snapshots/preview',
        { status: 200, body: { ...real, snapshot: { ...real.snapshot, already_saved: null } } },
      );
    }
    await r.call(TOOL, args);
    const again = await r.call(TOOL, args);
    expect(again.text.split('\n')[0]).toMatch(/^Already stored as snapshot \[/u);
    expect(saves(r)).toHaveLength(2);
    expect(stored(r)).toHaveLength(1);
  });

  it('the data of a 200 says created=false', async () => {
    const r = await rig();
    const args = { file: 'traffic/june.csv', format: 'data' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    const again = await r.call(TOOL, args);
    expect(dataOf<Record<string, unknown>>(again)).toMatchObject({ mode: 'saved', created: false });
  });

  it('the undo of the entry, run for real, removes the snapshot', async () => {
    const r = await rig();
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    const undo = loggedCalls(r).at(-1)?.undo;
    expect(undo?.tool).toBe('traffic_delete');
    const card = await r.call(undo?.tool ?? '', undo?.args ?? {});
    expect(card.isError, card.text).toBe(false);
    const done = await r.call(undo?.tool ?? '', undo?.args ?? {});
    expect(done.isError, done.text).toBe(false);
    expect(stored(r)).toEqual([]);
  });

  it('a report with gaps opens a warning of the traffic module; a later clean save closes it', async () => {
    const r = await rig({ plan: { gaps: 2 } });
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    await r.call(TOOL, args);
    const open = processOf(r)?.problems.filter((one) => one.code === 'traffic_snapshot_gaps');
    expect(open).toHaveLength(1);
    expect(open?.[0]?.severity).toBe('warning');
    seedTrafficUploadPlan(r.fake.store, PROJECT, { gaps: 0 });
    const other = { file: 'traffic/day.json' };
    await r.call(TOOL, other);
    await r.call(TOOL, other);
    expect(processOf(r)?.problems.filter((one) => one.code === 'traffic_snapshot_gaps')).toEqual(
      [],
    );
  });

  it.each(['unticked', 'declined', 'cancelled'] as const)(
    'the person answering %s uploads nothing: consent_missing, and the card is gone',
    async (answer) => {
      const r = await rig({ who: person(answer) });
      const args = { file: 'traffic/june.csv' };
      await r.call(TOOL, args);
      expect(code(await r.call(TOOL, args))).toBe('consent_missing');
      expect(saves(r)).toEqual([]);
      expect(kept(r)).toEqual([]);
    },
  );

  it('a client that cannot ask anyone gets consent_missing and no card for a saving call', async () => {
    const r = await rig({ who: null });
    for (let call = 0; call < 2; call += 1) {
      expect(code(await r.call(TOOL, { file: 'traffic/day.json' }))).toBe('consent_missing');
    }
    expect(saves(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it('another argument is a new card: nobody is asked, nothing is sent', async () => {
    const who = person();
    const r = await rig({ who });
    await r.call(TOOL, { file: 'traffic/june.csv', mapping: MAPPING });
    const other = await r.call(TOOL, {
      file: 'traffic/june.csv',
      mapping: { ...MAPPING, unit: 'sessions' },
    });
    expect(other.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(saves(r)).toEqual([]);
  });

  it('a file changed after the card is a new card; the next repeat uploads the file as it is now', async () => {
    const who = person();
    const r = await rig({ who });
    const args = { file: 'traffic/june.csv' };
    await r.call(TOOL, args);
    writeFileSync(
      join(r.workspace, 'traffic/june.csv'),
      `${CSV}2026-06-01T00:01:00Z,4,POST /cart\n`,
    );
    const next = await r.call(TOOL, args);
    expect(next.text).toContain('this is a new one');
    expect(who.asked).toEqual([]);
    expect(saves(r)).toEqual([]);
    const done = await r.call(TOOL, args);
    expect(done.isError, done.text).toBe(false);
    expect(saves(r)).toHaveLength(1);
    const sent = (saves(r)[0]?.body as { files: { data: string }[] }).files[0]?.data ?? '';
    expect(Buffer.from(sent, 'base64').toString('utf8')).toContain('4,POST /cart');
  });

  it('the model has no argument that confirms or lowers a call', async () => {
    const r = await rig();
    for (const extra of [{ confirm: true }, { consent: 'given' }, { level: 1 }, { token: 'x' }]) {
      const result = await r.call(TOOL, { file: 'traffic/day.json', ...extra });
      expect(result.isError, JSON.stringify(extra)).toBe(true);
      expect(result.text).not.toMatch(/^\[not_implemented\]/u);
    }
    expect(saves(r)).toEqual([]);
  });

  it('answers in Polish with every line of the card and of the preview', async () => {
    const r = await rig({ locale: 'pl' });
    const card = await r.call(TOOL, { file: 'traffic/june.csv' });
    const size = String(Buffer.byteLength(CSV));
    expect(card.text.split('\n').slice(0, 4)).toEqual([
      'Potrzebna zgoda (poziom 2) · Import zrzutu ruchu z traffic/june.csv',
      `  Plik: traffic/june.csv (csv, ${size} B)`,
      '  Zapis: tak (jako zrzut ruchu projektu)',
      expect.stringMatching(
        new RegExp(`^ {2}Zawartość pliku: ${size} B, sha256 [0-9a-f]{16}…$`, 'u'),
      ),
    ]);
    const preview = await r.call(TOOL, { file: 'traffic/june.csv', save: false });
    expect(preview.text.split('\n')).toEqual([
      'Plik ruchu traffic/june.csv jest poprawny (nic nie zapisano): 2026-06-01 00:00 → 2026-06-01 00:02, kubełki po 60 s, requests, tras: 2.',
      'Jakość: kubełków 2, luk 0, resetów 0.',
    ]);
    const questions = await r.call(TOOL, { file: 'traffic/local.csv', save: false });
    expect(questions.text.split('\n')[0]).toBe(
      'LoadCraft czyta traffic/local.csv jako table i najpierw potrzebuje odpowiedzi (nic nie zapisano):',
    );
    expect(questions.text).toContain(' Propozycja: UTC.');
    expect(questions.text.split('\n').at(-1)).toMatch(/^Zapytaj użytkownika, potem wywołaj/u);
  });
});

describe('traffic_import_snapshot: the file, before any request', () => {
  it('a field outside the file mapping and an answer of the wrong kind are invalid_arguments, for both modes', async () => {
    const r = await rig();
    const cases: readonly [Record<string, unknown>, string][] = [
      [
        { file: 'traffic/june.csv', mapping: { ...MAPPING, color: 'x' } },
        'mapping.color is not a field of the file mapping',
      ],
      // the settings of the old CSV upload are no fields of the mapping
      [
        { file: 'traffic/june.csv', mapping: { window: { start: 'x', end: 'y' } } },
        'mapping.window is not a field',
      ],
      [
        { file: 'traffic/day.json', mapping: { source: { kind: 'x' } } },
        'mapping.source is not a field',
      ],
      [{ file: 'traffic/june.csv', mapping: { bucket_seconds: 0 } }, 'mapping.bucket_seconds'],
      [{ file: 'traffic/june.csv', mapping: { bucket_seconds: 1.5 } }, 'mapping.bucket_seconds'],
      [{ file: 'traffic/june.csv', mapping: { bucket_seconds: '60' } }, 'mapping.bucket_seconds'],
      [{ file: 'traffic/june.csv', mapping: { timezone: 5 } }, 'mapping.timezone'],
      [{ file: 'traffic/june.csv', mapping: { missing: ['gap'] } }, 'mapping.missing'],
      [
        { file: 'traffic/june.csv', mapping: { entry_route: 'x'.repeat(201) } },
        'mapping.entry_route',
      ],
    ];
    for (const [args, said] of cases) {
      for (const save of [true, false]) {
        const result = await r.call(TOOL, { ...args, save });
        expect(code(result), `${JSON.stringify(args)} ${result.text}`).toBe('invalid_arguments');
        expect(result.text).toContain(said);
      }
    }
    expect(uploads(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });

  it('mapping may be left out, an answer may be null, and every answer is sent as it is', async () => {
    const r = await rig();
    const left = await r.call(TOOL, { file: 'traffic/june.csv', save: false });
    expect(left.isError, left.text).toBe(false);
    const named = await r.call(TOOL, {
      file: 'traffic/june.csv',
      mapping: { entry_route: 'GET /', route_column: '', start: null },
      save: false,
    });
    expect(named.isError, named.text).toBe(false);
    const sent = (index: number): unknown =>
      (previews(r)[index]?.body as { mapping: unknown }).mapping;
    expect(sent(0)).toEqual({});
    expect(sent(1)).toEqual({ entry_route: 'GET /', route_column: '', start: null });
  });

  it('a path outside the project, an absolute path, a missing file and another type are refused locally', async () => {
    const r = await rig({ files: { 'traffic/notes.txt': 'x' } });
    for (const file of [
      '../june.csv',
      '/etc/passwd',
      'traffic/../../x.csv',
      'traffic/none.csv',
      'traffic/notes.txt',
    ]) {
      const result = await r.call(TOOL, { file, save: false });
      expect(result.isError, file).toBe(true);
      expect(code(result), file).not.toBe('not_implemented');
    }
    expect(code(await r.call(TOOL, { file: 'traffic/notes.txt', save: false }))).toBe(
      'unsupported_file_type',
    );
    expect(uploads(r)).toEqual([]);
  });

  it('a file over 15 MB (the 20 MB body of the backend, in base64) is refused locally, before it is read into a request', async () => {
    const big = `bucket_start,count\n${'x'.repeat(16 * 1024 * 1024)}`;
    const r = await rig({ files: { 'traffic/big.csv': big } });
    const result = await r.call(TOOL, { file: 'traffic/big.csv', save: false });
    expect(code(result)).toBe('file_too_large');
    expect(result.text).toContain('15 MB');
    expect(uploads(r)).toEqual([]);
  });

  it('invalid JSON is refused without echoing the file, and so is JSON that is no object', async () => {
    const r = await rig({
      files: {
        'traffic/bad.json': `{"rows": [1,, "password=${BACKEND_CANARY}"]}`,
        'traffic/list.json': `["Authorization: Bearer ${SHAPE_CANARY}"]`,
        'traffic/cut.json': `{"note": "${BACKEND_CANARY}`,
      },
    });
    for (const file of ['traffic/bad.json', 'traffic/list.json', 'traffic/cut.json']) {
      const result = await r.call(TOOL, { file, save: false });
      expect(code(result), file).toBe('traffic_invalid_file');
      expect(result.text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(result.text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
      expect(result.text).toContain(file);
    }
    expect(uploads(r)).toEqual([]);
  });

  it('arguments outside the catalog are refused before anything is read', async () => {
    const r = await rig();
    for (const args of [
      {},
      { file: '' },
      { file: 'x'.repeat(261) },
      { file: 'traffic/day.json', save: 'yes' },
      { file: 'traffic/day.json', mapping: 'x' },
      { file: 'traffic/day.json', mapping: [1] },
      // the CSV settings of the old upload are no argument any more
      { file: 'traffic/june.csv', meta: { bucket_seconds: 60 } },
      { file: 'traffic/day.json', project_id: PROJECT },
      { file: 'traffic/day.json', run_id: 'x' },
    ]) {
      const result = await r.call(TOOL, args);
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    expect(uploads(r)).toEqual([]);
    expect(kept(r)).toEqual([]);
  });
});

describe('traffic_import_snapshot: the backend, and secrets', () => {
  it('a secret in source.query and in entry_route never comes out: not in the view, the data, the state or the log', async () => {
    const r = await rig();
    for (const save of [false, true]) {
      const args = { file: 'traffic/day.json', save };
      if (save) await r.call(TOOL, args);
      const view = await r.call(TOOL, args);
      const data = await r.call(TOOL, { ...args, format: 'data' });
      for (const text of [view.text, data.text, JSON.stringify(dataOf(data))]) {
        expect(text).not.toContain(BACKEND_CANARY.slice(0, CANARY_PREFIX_LENGTH));
        expect(text).not.toContain(SHAPE_CANARY.slice(0, CANARY_PREFIX_LENGTH));
        expect(text).not.toContain('up{job');
      }
    }
    const state = readFileSync(stateFile(r), 'utf8');
    expect(state).not.toContain(BACKEND_CANARY);
    expect(state).not.toContain(SHAPE_CANARY);
  });

  it('entry_route is shown as masked text', async () => {
    const r = await rig();
    const data = await r.call(TOOL, { file: 'traffic/day.json', save: false, format: 'data' });
    const route = dataOf<{ entry_route: string | null }>(data)?.entry_route;
    expect(route).toContain('GET /');
    expect(route).not.toContain(SHAPE_CANARY);
  });

  it('a long kind is cut, and the query is never copied', async () => {
    const packet = {
      ...PACKET,
      source: { kind: `k${'y'.repeat(400)}`, query: `q${'z'.repeat(400)}` },
    };
    const r = await rig({ files: { 'traffic/long.json': JSON.stringify(packet) } });
    const data = await r.call(TOOL, { file: 'traffic/long.json', save: false, format: 'data' });
    const kind = dataOf<{ source_kind: string }>(data)?.source_kind ?? '';
    expect(kind.length).toBeLessThanOrEqual(120);
    expect(data.text).not.toContain('zzzzzz');
  });

  it('a 500 whose body quotes the token does not leak it, in the answer, the log or the state', async () => {
    const r = await rig({
      plan: { failure: { status: 500, detail: `upload failed, key ${CANARY}` } },
    });
    const result = await r.call(TOOL, { file: 'traffic/june.csv', save: false });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^\[server_error\]/u);
    expect(result.text).not.toContain(CANARY);
    expect(JSON.stringify(r.logRecords())).not.toContain(CANARY);
    expect(readFileSync(stateFile(r), 'utf8')).not.toContain(CANARY);
    expect(processOf(r)?.operations ?? []).toEqual([]);
  });

  it('a refusal of the packet (422) is the refusal of the preview: no card, nothing asked, nothing stored', async () => {
    const who = person();
    const r = await rig({ who, files: { 'traffic/odd.csv': 'a,b\n1,2\n' } });
    const args = { file: 'traffic/odd.csv' };
    const refused = await r.call(TOOL, args);
    expect(refused.isError).toBe(true);
    expect(refused.text).not.toContain('Consent needed');
    expect(who.asked).toEqual([]);
    expect(saves(r)).toEqual([]);
    expect(stored(r)).toEqual([]);
    expect(processOf(r)?.choices.run.traffic_snapshot_id).toBeUndefined();
    expect(kept(r)).toEqual([]);
  });
});
