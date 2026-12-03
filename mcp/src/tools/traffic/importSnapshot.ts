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
// directory, 15 MB, no symlink) and sent as its own bytes in base64, in the backend's one `file`
// envelope: `{format: 'file', files: [{name, data}], mapping, browser_timezone: null}`. LoadCraft tells
// what the file is (a JSON packet, a table, a Grafana export, a Prometheus answer), how its text is
// written and how its columns become a packet. `mapping` holds the answers the caller gave (the keys of
// the backend's file mapping, none other); a field left out keeps LoadCraft's proposal. What LoadCraft
// cannot tell from the file itself (the zone of times without one, gap or zero, the start and the
// bucket of bare numbers) it asks: the questions come back as the result, and nothing is stored or
// asked of the person until a call answers them.
// Operations: save=false -> POST .../production-traffic/snapshots/preview; save=true -> POST
// .../production-traffic/snapshots (201: stored; 200: the same content was stored already, nothing new).
// Log: result "snapshot {name}: quality {quality}" (the file name and "N buckets, G gaps", or the
// number of open questions).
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
  type ImportQuestion,
  type ImportQuestionsData,
  type ImportSnapshotData,
  type ImportSnapshotFacts,
  type QualityCounts,
} from '../../render/traffic/importSnapshot.js';
import { fileChanged } from '../../workspace/fileRead.js';
import { relativeToWorkspace } from '../../workspace/paths.js';
import { openAllowed, readBytesAllowed, type UploadKind } from '../../workspace/uploads.js';
import {
  callBackend,
  kind,
  LIMITS,
  projectIdOf,
  refuseRule,
  thirdParty,
  type BodyOf,
  type CallContext,
} from '../kit/transitional.js';
import { moduleTool } from '../moduleTool.js';
import { TRAFFIC_IMPORT_SNAPSHOT } from './meta.generated.js';

type PreviewId =
  'preview_snapshot_api_v1_projects__project_id__production_traffic_snapshots_preview_post';
type SaveId = 'save_snapshot_api_v1_projects__project_id__production_traffic_snapshots_post';
type Upload = Extract<BodyOf<SaveId>, { format: 'file' }>;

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
  body: BodyOf<SaveId>,
): Promise<OpOutput<SaveId>> {
  return callBackend(
    ctx,
    'save_snapshot_api_v1_projects__project_id__production_traffic_snapshots_post',
    { path, body },
  );
}

const TEXT_LIMIT = 120;
const SETTINGS_LIMIT = 300;
const OPTIONS_SHOWN = 20;
const ANSWER_LIMIT = 200;
const GAPS_CODE = 'traffic_snapshot_gaps';

type Mapping = NonNullable<Upload['mapping']>;
type Record_ = Readonly<Record<string, unknown>>;

/**
 * The fields of the backend's file mapping and the kind of answer each takes: a text (a column, a
 * zone, a word of the backend's vocabulary such as `gap`) or a whole number of seconds. The backend
 * judges each value; the plugin only keeps out what is no field of it.
 */
const MAPPING_FIELDS: Readonly<Record<keyof Mapping, 'text' | 'seconds'>> = {
  time_column: 'text',
  time_key: 'text',
  time_format: 'text',
  time_marks: 'text',
  count_column: 'text',
  count_kind: 'text',
  decimal_mark: 'text',
  missing: 'text',
  route_column: 'text',
  quality_column: 'text',
  unit: 'text',
  timezone: 'text',
  query: 'text',
  entry_route: 'text',
  start: 'text',
  bucket_seconds: 'seconds',
};

const isRecord = (value: unknown): value is Record_ =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isMappingField = (key: string): key is keyof Mapping => Object.hasOwn(MAPPING_FIELDS, key);

/** The answers given: fields of the backend's mapping only, each a text or a whole number of seconds. */
function checkMapping(ctx: ToolContext, given: Record_): Mapping {
  const answers: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(given)) {
    if (!isMappingField(key)) {
      refuseRule('traffic_import_mapping_key', { key: thirdParty(ctx, key, LIMITS.word) });
    }
    if (MAPPING_FIELDS[key] === 'seconds') {
      const whole = typeof value === 'number' && Number.isInteger(value) && value > 0;
      if (!whole && value !== null) refuseRule('traffic_import_mapping_seconds', { key });
    } else if (value !== null && (typeof value !== 'string' || value.length > ANSWER_LIMIT)) {
      refuseRule('traffic_import_mapping_text', { key });
    }
    answers[key] = value;
  }
  // the fields are the mapping's own; the backend judges each value (a zone, a word, an instant)
  return answers;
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

function parsePacket(ctx: ToolContext, shown: string, bytes: Uint8Array): Record_ {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ToolError('file_encoding_invalid', { params: { file: thirdParty(ctx, shown, 260) } });
  }
  if (text.startsWith('﻿')) text = text.slice(1);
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
 * Everything a call checks locally, then the file: the extension decides the format, the answers are
 * the mapping's fields, the file is read through the workspace reader and sent as its own bytes. A
 * JSON file is parsed here only to refuse one that is no JSON object and to show a packet's window
 * on the card; LoadCraft reads the bytes it gets.
 */
async function prepare(
  ctx: ToolContext,
  args: { readonly file: string; readonly mapping?: Record_ | undefined },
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
  const mapping = args.mapping === undefined ? {} : checkMapping(ctx, args.mapping);

  const root = ctx.config.workspaceRoot;
  const kindOfFile: UploadKind = format === 'json' ? 'traffic_json' : 'traffic_csv';
  const file = await openAllowed(root, args.file, kindOfFile);
  const shown = relativeToWorkspace(root, file.path);
  const bytes = await readBytesAllowed(file);
  const packet = format === 'json' ? packetOf(ctx, parsePacket(ctx, shown, bytes)) : null;
  return {
    facts: {
      file: thirdParty(ctx, shown, 260),
      format,
      size: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      packet,
      settings:
        Object.keys(mapping).length === 0
          ? null
          : thirdParty(ctx, JSON.stringify(mapping), SETTINGS_LIMIT),
    },
    body: {
      format: 'file',
      // the bytes as they are on disk: LoadCraft tells their encoding (a BOM, UTF-16) and their kind
      files: [{ name: file.name, data: Buffer.from(bytes).toString('base64') }],
      mapping,
      // no browser here: times without a zone are asked, and a packet without one is in UTC
      browser_timezone: null,
    },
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

const questionsText = (questions: readonly ImportQuestion[]): string =>
  `${String(questions.length)} ${questions.length === 1 ? 'question' : 'questions'} open`;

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
type SnapshotPreview = NonNullable<PreviewAnswer['snapshot']>;
type FileReading = NonNullable<PreviewAnswer['file']>;

function previewQuality(report: SnapshotPreview['report']): QualityCounts {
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

/**
 * The questions LoadCraft asks about the file before it reads it: the mapping field each answer
 * goes to, the question in LoadCraft's words, the answers to choose from when they are the file's
 * own (the keys of a JSON line) and what LoadCraft proposes, all masked. Never a column or a cell.
 */
function questionsOf(ctx: ToolContext, reading: FileReading): ImportQuestion[] {
  const proposal: Readonly<Record<string, unknown>> = reading.mapping ?? {};
  return (reading.questions ?? []).map((question) => {
    const proposed = proposal[question.field];
    return {
      field: kind(ctx, question.field),
      text: thirdParty(ctx, question.text, LIMITS.sentence),
      options: (question.options ?? [])
        .slice(0, OPTIONS_SHOWN)
        .map((option) => thirdParty(ctx, option, LIMITS.label)),
      proposed:
        typeof proposed === 'number'
          ? proposed
          : typeof proposed === 'string' && proposed !== ''
            ? thirdParty(ctx, proposed, TEXT_LIMIT)
            : null,
    };
  });
}

/** What a preview answered: the snapshot a save would store, or the questions still open about the file. */
type Read =
  | { readonly snapshot: SnapshotPreview }
  | { readonly snapshot: null; readonly questions: ImportQuestionsData };

function readOf(ctx: ToolContext, answer: PreviewAnswer, file: string, format: FileFormat): Read {
  if (answer.snapshot !== null && answer.snapshot !== undefined) {
    return { snapshot: answer.snapshot };
  }
  const reading = answer.file;
  if (reading === null || reading === undefined || (reading.questions ?? []).length === 0) {
    throw new ToolError('bad_gateway', {
      message: 'LoadCraft answered the preview with neither a snapshot nor a question.',
    });
  }
  return {
    snapshot: null,
    questions: {
      mode: 'questions',
      file,
      format,
      read_as: kind(ctx, reading.format),
      questions: questionsOf(ctx, reading),
    },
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
    mapping: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        "Answers to LoadCraft's questions about the file, by field: timezone (IANA), missing (gap|zero), start (ISO instant), bucket_seconds, time_key; also time_column, count_column, route_column, unit (sessions|requests), entry_route, query. A field left out keeps LoadCraft's proposal.",
      ),
    save: z
      .boolean()
      .default(true)
      .describe('false: only validate the file and show the result, save nothing.'),
  },
  lowered: (args) => !args.save,
  async card(ctx, args) {
    const prepared = await prepare(ctx, args);
    // What the backend would store and whether it holds it already, from the preview route, which only
    // reads. A refusal of the preview is the refusal of save=false: no card. Open questions are no card
    // either: there is nothing a yes could store until they are answered.
    const path = { project_id: projectIdOf(ctx, undefined) };
    const { file, format } = prepared.facts;
    const name = thirdParty(ctx, baseName(file), LIMITS.name);
    const read = readOf(ctx, await previewSnapshot(ctx, path, prepared.body), file, format);
    if (read.snapshot === null) {
      return {
        unchanged: read.questions,
        update: { log: { values: { name, quality: questionsText(read.questions.questions) } } },
      };
    }
    const preview = read.snapshot;
    const same = preview.already_saved;
    if (same !== null && same !== undefined) {
      const quality = previewQuality(preview.report);
      const data: ImportSnapshotData = {
        mode: 'saved',
        snapshot_id: same.id,
        created: false,
        ...summaryOf(ctx, file, format, preview, preview.report.routes?.length ?? 0, quality),
      };
      return {
        unchanged: data,
        update: { log: { values: { name, quality: qualityText(quality) } } },
      };
    }
    return { facts: { ...prepared.facts, content_sha256: preview.content_sha256 } };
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
      const read = readOf(ctx, await previewSnapshot(ctx, path, prepared.body), file, format);
      if (read.snapshot === null) {
        return {
          status: 'done',
          data: read.questions,
          inert: true,
          update: {
            log: { values: { name, quality: questionsText(read.questions.questions) } },
          },
        };
      }
      const { report } = read.snapshot;
      const quality = previewQuality(report);
      const data: ImportSnapshotData = {
        mode: 'preview',
        ...summaryOf(ctx, file, format, read.snapshot, report.routes?.length ?? 0, quality),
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
