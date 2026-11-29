// `traffic_import_snapshot` (module traffic): Import a production traffic file (JSON or CSV):
// validate it and, with save=true, store it as a snapshot.
// The name, the description, the class, the consent level, the annotations and the card and log
// templates are the catalog's (meta.generated.ts); this file holds the input, the reads and the
// view. Without `run` and `render` the tool is registered but not offered to the client, and a call
// answers `not_implemented` (docs/module-tools.md: how to write it).
// Log: args "Import traffic snapshot from {file}", result "snapshot {name}: quality {quality}": the
// data of the result carries the fields.
// Consent: level 2, lowered to level 1 by argument. It asks for every call but the lowered ones:
// write it with `lowered` (a pure predicate over the validated arguments), `card`, `cardView`,
// `run` (which gets `null` facts for a lowered call) and `render` (docs/consent-card.md); without
// them it stays a scaffold, not offered.
// Card: "Import traffic snapshot from {file}"; fields: File, Save, File content.
//
// Consent: level 2, and a level 1 for save=false (the file is only validated through the preview
// route: nothing is stored, no card, nobody asked). Every other call is a card made from what the
// plugin knows of the file (its format, size and sha256: a changed file is a new card, and a file that
// changed after the repeat is refused at the yes); the person's yes uploads it once.
// The file is read through the workspace reader (`traffic_json`, `traffic_csv`: inside the project
// directory, 20 MB, no symlink): .json is sent as `{format: 'json', packet}`, .csv as `{format: 'csv',
// text, meta}`. `meta` is for a CSV only (the keys of the backend's CSV settings, none other).
// Operations: save=false -> POST .../production-traffic/snapshots/preview; save=true -> POST
// .../production-traffic/snapshots (201: stored; 200: the same content was stored already, nothing new).
// Log: result "snapshot {name}: quality {quality}" (the file name and "N buckets, G gaps").
// Undo (a new snapshot only): `traffic_delete` with kind=snapshot. State (a new snapshot only): the
// choice of the snapshot for runs, the step's check, and a warning when the report has gaps.
// A failure of the upload is the error the model gets; the file's cells, the series and the query of
// the source are never read into a text.

import { createHash } from 'node:crypto';
import { extname } from 'node:path';

import * as z from 'zod';

import type { ToolContext } from '../../context.js';
import { ToolError } from '../../errors.js';
import { OPERATIONS } from '../../http/generated/operations.js';
import type { OpOutput } from '../../http/operation.js';
import {
  cardViewImportSnapshot,
  renderImportSnapshot,
  type FileFormat,
  type ImportSnapshotData,
  type ImportSnapshotFacts,
  type QualityCounts,
} from '../../render/traffic/importSnapshot.js';
import { fileChanged } from '../../workspace/fileRead.js';
import { relativeToWorkspace } from '../../workspace/paths.js';
import { openAllowed, readBytesAllowed, type UploadKind } from '../../workspace/uploads.js';
import {
  callBackend,
  LIMITS,
  projectIdOf,
  refuseRule,
  thirdParty,
  type BodyOf,
  type CallContext,
} from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { TRAFFIC_IMPORT_SNAPSHOT } from './meta.generated.js';
import { listSnapshots } from './listSnapshots.js';

type PreviewId =
  'preview_snapshot_api_v1_projects__project_id__production_traffic_snapshots_preview_post';
type SaveId = 'save_snapshot_api_v1_projects__project_id__production_traffic_snapshots_post';
type Upload = BodyOf<SaveId>;

/** POST /projects/{project_id}/production-traffic/snapshots/preview (REST API v1) */
export function previewSnapshot(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: BodyOf<PreviewId>,
): Promise<OpOutput<PreviewId>> {
  return callBackend(
    ctx,
    'preview_snapshot_api_v1_projects__project_id__production_traffic_snapshots_preview_post',
    { path, body },
  );
}

/** POST /projects/{project_id}/production-traffic/snapshots (REST API v1) */
export function saveSnapshot(
  ctx: CallContext,
  path: { readonly project_id: string },
  body: Upload,
): Promise<OpOutput<SaveId>> {
  return callBackend(
    ctx,
    'save_snapshot_api_v1_projects__project_id__production_traffic_snapshots_post',
    { path, body },
  );
}

const TEXT_LIMIT = 120;
const SETTINGS_LIMIT = 300;
const GAPS_CODE = 'traffic_snapshot_gaps';
const MAX_BUCKET_SECONDS = 3600;
const META_KEYS = [
  'bucket_seconds',
  'timezone',
  'unit',
  'window',
  'source',
  'entry_route',
] as const;
const REQUIRED_META = ['bucket_seconds', 'timezone', 'unit', 'window', 'source'] as const;

type Meta = Extract<Upload, { format: 'csv' }>['meta'];
type Record_ = Readonly<Record<string, unknown>>;

const isRecord = (value: unknown): value is Record_ =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length >= 1 && value.length <= max;
const isInstant = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}T/u.test(value) &&
  !Number.isNaN(Date.parse(value));

/** The settings of a CSV packet: exactly the backend's keys, each of the right kind. */
function checkMeta(ctx: ToolContext, given: Record_): Meta {
  for (const key of Object.keys(given)) {
    if (!(META_KEYS as readonly string[]).includes(key)) {
      refuseRule('traffic_import_meta_key', { key: thirdParty(ctx, key, LIMITS.word) });
    }
  }
  for (const key of REQUIRED_META) {
    if (given[key] === undefined) refuseRule('traffic_import_meta_missing', { key });
  }
  const { bucket_seconds: bucket, timezone, unit, window, source, entry_route: route } = given;
  if (
    typeof bucket !== 'number' ||
    !Number.isFinite(bucket) ||
    bucket <= 0 ||
    bucket > MAX_BUCKET_SECONDS
  ) {
    refuseRule('traffic_import_meta_bucket');
  }
  if (!isText(timezone, 64)) refuseRule('traffic_import_meta_timezone');
  if (unit !== 'sessions' && unit !== 'requests') refuseRule('traffic_import_meta_unit');
  if (
    !isRecord(window) ||
    Object.keys(window).some((key) => key !== 'start' && key !== 'end') ||
    !isInstant(window['start']) ||
    !isInstant(window['end']) ||
    Date.parse(window['start']) >= Date.parse(window['end'])
  ) {
    refuseRule('traffic_import_meta_window');
  }
  if (
    !isRecord(source) ||
    Object.keys(source).some((key) => key !== 'kind' && key !== 'query') ||
    !isText(source['kind'], 64) ||
    (source['query'] !== undefined && typeof source['query'] !== 'string')
  ) {
    refuseRule('traffic_import_meta_source');
  }
  if (route !== undefined && route !== null && !isText(route, 200)) {
    refuseRule('traffic_import_meta_entry_route');
  }
  return {
    bucket_seconds: bucket,
    timezone,
    unit,
    window: { start: window['start'], end: window['end'] },
    source: {
      kind: source['kind'],
      ...(typeof source['query'] === 'string' ? { query: source['query'] } : {}),
    },
    entry_route: route ?? null,
  };
}

interface Prepared {
  readonly facts: Omit<ImportSnapshotFacts, 'content_sha256'>;
  readonly body: Upload;
}

/** Where a JSON parser stopped, in bytes, when its message says so; the message itself is never shown. */
function offsetOf(error: unknown, text: string): number | undefined {
  const found = error instanceof Error ? /position (\d+)/u.exec(error.message) : null;
  return found?.[1] === undefined
    ? undefined
    : Buffer.byteLength(text.slice(0, Number(found[1])), 'utf8');
}

function parsePacket(ctx: ToolContext, shown: string, text: string): Record_ {
  let packet: unknown;
  try {
    packet = JSON.parse(text);
  } catch (error) {
    const offset = offsetOf(error, text);
    throw new ToolError('traffic_invalid_file', {
      params: {
        file: thirdParty(ctx, shown, 260),
        where:
          offset === undefined
            ? ctx.t('traffic_import_snapshot.where.syntax')
            : ctx.t('traffic_import_snapshot.where.near', { offset: String(offset) }),
      },
    });
  }
  if (!isRecord(packet)) {
    throw new ToolError('traffic_invalid_file', {
      params: {
        file: thirdParty(ctx, shown, 260),
        where: ctx.t('traffic_import_snapshot.where.shape'),
      },
    });
  }
  return packet;
}

/** The text of a JSON packet's window and unit, masked, when the file has them as texts. */
function packetOf(ctx: ToolContext, packet: Record_): string | null {
  const { window, unit } = packet;
  if (
    !isRecord(window) ||
    typeof window['start'] !== 'string' ||
    typeof window['end'] !== 'string'
  ) {
    return null;
  }
  const text = `${window['start']} → ${window['end']}${typeof unit === 'string' ? `, ${unit}` : ''}`;
  return thirdParty(ctx, text, TEXT_LIMIT);
}

/**
 * Everything a call checks locally, then the file: the extension decides the format, `meta` is for a
 * CSV only, the file is read through the workspace reader and sent as it is read (a JSON packet parsed).
 */
async function prepare(
  ctx: ToolContext,
  args: { readonly file: string; readonly meta?: Record_ | undefined },
): Promise<Prepared> {
  const extension = extname(args.file).toLowerCase();
  const format: FileFormat | undefined =
    extension === '.json' ? 'json' : extension === '.csv' ? 'csv' : undefined;
  if (format === undefined) {
    throw new ToolError('unsupported_file_type', {
      params: {
        file: thirdParty(ctx, args.file, 260),
        kind: 'a traffic file',
        extension: '.json or .csv',
      },
    });
  }
  if (format === 'json' && args.meta !== undefined) refuseRule('traffic_import_meta_json');
  if (format === 'csv' && args.meta === undefined) refuseRule('traffic_import_meta_needed');
  const meta = args.meta === undefined ? undefined : checkMeta(ctx, args.meta);

  const root = ctx.config.workspaceRoot;
  const kind: UploadKind = format === 'json' ? 'traffic_json' : 'traffic_csv';
  const file = await openAllowed(root, args.file, kind);
  const shown = relativeToWorkspace(root, file.path);
  const bytes = await readBytesAllowed(file);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ToolError('file_encoding_invalid', { params: { file: thirdParty(ctx, shown, 260) } });
  }
  if (text.startsWith('﻿')) text = text.slice(1);
  const base = {
    file: thirdParty(ctx, shown, 260),
    format,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
  if (format === 'csv' && meta !== undefined) {
    return {
      facts: {
        ...base,
        packet: null,
        settings: thirdParty(ctx, JSON.stringify(meta), SETTINGS_LIMIT),
      },
      body: { format: 'csv', text, meta },
    };
  }
  const packet = parsePacket(ctx, shown, text);
  return {
    facts: { ...base, packet: packetOf(ctx, packet), settings: null },
    // the packet is the file as the backend defines it; the backend judges its content
    body: { format: 'json', packet: packet as Extract<Upload, { format: 'json' }>['packet'] },
  };
}

/** The status of the answer of the one request a call makes (the body does not say 200 from 201). */
function withStatus(ctx: ToolContext): {
  readonly ctx: ToolContext;
  readonly status: () => number;
} {
  let seen = 0;
  type Request = (...args: unknown[]) => Promise<{ response: Response }>;
  const http = new Proxy(ctx.services.http, {
    get(target, property, receiver): unknown {
      const value = Reflect.get(target, property, receiver) as unknown;
      if (property !== 'request') return value;
      return async (...args: unknown[]): Promise<unknown> => {
        const answer = await Reflect.apply(value as Request, target, args);
        seen = answer.response.status;
        return answer;
      };
    },
  });
  return { ctx: { ...ctx, services: { ...ctx.services, http } }, status: () => seen };
}

const baseName = (file: string): string => file.slice(file.lastIndexOf('/') + 1);

const qualityText = (counts: QualityCounts): string =>
  `${String(counts.buckets)} buckets, ${String(counts.gaps)} gaps`;

/** The fields of the previewed or stored packet a result shows, its texts masked. */
type SummarySource = {
  readonly bucket_seconds: number;
  readonly content_sha256: string;
  readonly entry_route?: string | null | undefined;
  readonly source: { readonly kind: string };
  readonly timezone: string;
  readonly unit: string;
  readonly window_end: string;
  readonly window_start: string;
};

function summaryOf(
  ctx: ToolContext,
  file: string,
  format: FileFormat,
  source: SummarySource,
  routes: number,
  quality: QualityCounts,
) {
  return {
    file,
    format,
    window_start: thirdParty(ctx, source.window_start, 40),
    window_end: thirdParty(ctx, source.window_end, 40),
    bucket_seconds: source.bucket_seconds,
    unit: source.unit,
    timezone: thirdParty(ctx, source.timezone, 64),
    entry_route:
      source.entry_route === null || source.entry_route === undefined
        ? null
        : thirdParty(ctx, source.entry_route, 200),
    source_kind: thirdParty(ctx, source.source.kind, TEXT_LIMIT),
    routes,
    content_sha256: source.content_sha256,
    quality,
  };
}

type PreviewAnswer = OpOutput<PreviewId>;

function previewQuality(report: PreviewAnswer['report']): QualityCounts {
  return {
    buckets: report.buckets,
    gaps: report.gaps?.length ?? 0,
    partials: report.partials,
    resets: report.resets,
    rows: report.rows,
    total_count: report.total_count,
    unusable: report.unusable?.length ?? 0,
  };
}

/** The POSTs `card` may send: the preview route only reads (it stores nothing), the save route is never among them. */
export const CARD_READS: readonly string[] = [
  OPERATIONS.preview_snapshot_api_v1_projects__project_id__production_traffic_snapshots_preview_post
    .path,
];

export const trafficImportSnapshot = moduleTool(TRAFFIC_IMPORT_SNAPSHOT, {
  title: 'Import a production traffic file (JSON or CSV)',
  input: {
    file: z
      .string()
      .min(1)
      .max(260)
      .describe(
        'A .json traffic packet or a .csv file: a relative path in the project directory; the plugin reads it.',
      ),
    meta: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'CSV only: {bucket_seconds, timezone, unit (sessions|requests), window {start, end}, source {kind, query}, entry_route}.',
      ),
    save: z
      .boolean()
      .default(true)
      .describe('false: only validate the file and show the result, save nothing.'),
  },
  lowered: (args) => !args.save,
  async card(ctx, args) {
    const prepared = await prepare(ctx, args);
    // What the backend would store: its own digest of the packet's canonical form (not the bytes), from the
    // preview route, which only reads. A refusal of the preview is the refusal of save=false: no card.
    const path = { project_id: projectIdOf(ctx, undefined) };
    const answer = await previewSnapshot(ctx, path, prepared.body);
    const { file, format } = prepared.facts;
    const stored = (await listSnapshots(ctx, path)).snapshots ?? [];
    const same = stored.find((item) => item.content_sha256 === answer.content_sha256);
    if (same !== undefined) {
      const quality = previewQuality(answer.report);
      const data: ImportSnapshotData = {
        mode: 'saved',
        snapshot_id: same.id,
        created: false,
        ...summaryOf(ctx, file, format, answer, answer.report.routes?.length ?? 0, quality),
      };
      return {
        unchanged: data,
        update: {
          log: {
            values: {
              name: thirdParty(ctx, baseName(file), LIMITS.name),
              quality: qualityText(quality),
            },
          },
        },
      };
    }
    return { facts: { ...prepared.facts, content_sha256: answer.content_sha256 } };
  },
  readsByPost: CARD_READS,
  cardView: cardViewImportSnapshot,
  async run(ctx, args, facts) {
    // `null` facts: the lowered call (save=false), which went on without a card
    const lowered = facts === null;
    if (lowered && args.save) {
      throw new TypeError('traffic_import_snapshot: only save=false goes on without a card');
    }
    const prepared = await prepare(ctx, args);
    if (
      facts !== null &&
      (prepared.facts.sha256 !== facts.sha256 || prepared.facts.size !== facts.size)
    ) {
      throw fileChanged(facts.file);
    }
    const path = { project_id: projectIdOf(ctx, undefined) };
    const { file, format } = prepared.facts;
    const name = thirdParty(ctx, baseName(file), LIMITS.name);
    if (lowered) {
      const answer = await previewSnapshot(ctx, path, prepared.body);
      const { report } = answer;
      const quality = previewQuality(report);
      const data: ImportSnapshotData = {
        mode: 'preview',
        ...summaryOf(ctx, file, format, answer, report.routes?.length ?? 0, quality),
      };
      return {
        status: 'done',
        data,
        inert: true,
        update: { log: { values: { name, quality: qualityText(quality) } } },
      };
    }

    const tracked = withStatus(ctx);
    const saved = await saveSnapshot(tracked.ctx, path, prepared.body);
    const created = tracked.status() !== 200;
    const quality: QualityCounts = {
      buckets: saved.quality.buckets,
      gaps: saved.quality.gaps,
      partials: saved.quality.partials,
      resets: saved.quality.resets,
      rows: saved.quality.rows,
      total_count: saved.quality.total_count,
      unusable: saved.quality.unusable,
    };
    const data: ImportSnapshotData = {
      mode: 'saved',
      snapshot_id: saved.id,
      created,
      ...summaryOf(ctx, file, format, saved, saved.routes_count, quality),
    };
    const values = { name, quality: qualityText(quality) };
    if (!created) {
      return { status: 'done', data, inert: true, update: { log: { values } } };
    }
    return {
      status: 'done',
      data,
      update: {
        choices: { run: { traffic_snapshot_id: saved.id } },
        checks: { traffic: { snapshot: { ok: true } } },
        problems: {
          close: [{ code: GAPS_CODE }],
          open:
            quality.gaps === 0
              ? []
              : [
                  {
                    module: 'traffic',
                    tool: 'traffic_import_snapshot',
                    code: GAPS_CODE,
                    severity: 'warning',
                    message: ctx.t('traffic_import_snapshot.gaps_problem', {
                      gaps: String(quality.gaps),
                    }),
                    ref: { kind: 'snapshot', id: saved.id },
                  },
                ],
        },
        log: { values, undo_args: { kind: 'snapshot', item_id: saved.id } },
      },
    };
  },
  render: renderImportSnapshot,
});
