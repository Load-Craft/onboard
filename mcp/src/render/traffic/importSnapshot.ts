// The view of `traffic_import_snapshot` and of the lines of its consent card. What the card knows is
// local: the file's format, size and sha256, for a JSON packet its window and unit, and the answers of
// the mapping the caller gave. What the views show of the result are the backend's counts, the window
// and the kind of the source, or the questions LoadCraft asks about the file before it reads it: the
// series, the query of the source, the columns and any value of the file are never copied. Texts a
// sender, the file or LoadCraft wrote (the timezone, the entry route, the kind, a question) arrive masked.

import type { Translator } from '../../context.js';
import type { CardView } from '../consentCard.js';

export type FileFormat = 'json' | 'csv';

/** What the card froze: the file as the plugin read it (a changed file is a new card). */
export interface ImportSnapshotFacts {
  /** The path as the plugin resolved it, relative to the project directory. */
  readonly file: string;
  readonly format: FileFormat;
  readonly size: number;
  readonly sha256: string;
  /** The backend's digest of the packet's canonical form (from its preview): what makes a stored copy the same. */
  readonly content_sha256: string;
  /** A JSON packet: `start → end, unit` as the file says, masked; else null. */
  readonly packet: string | null;
  /** The answers of the mapping given, as one masked line; null when none was given. */
  readonly settings: string | null;
}

/** The counts of the quality report, as the backend gives them (the lists are counted). */
export interface QualityCounts {
  readonly buckets: number;
  readonly gaps: number;
  readonly partials: number;
  readonly resets: number;
  readonly rows: number;
  readonly total_count: number;
  readonly unusable: number;
}

interface Summary {
  readonly file: string;
  readonly format: FileFormat;
  readonly window_start: string;
  readonly window_end: string;
  readonly bucket_seconds: number;
  readonly unit: string;
  readonly timezone: string;
  readonly entry_route: string | null;
  readonly source_kind: string;
  /** Number of routes (series). */
  readonly routes: number;
  readonly content_sha256: string;
  readonly quality: QualityCounts;
}

export interface ImportPreviewData extends Summary {
  readonly mode: 'preview';
}

export interface ImportSavedData extends Summary {
  readonly mode: 'saved';
  readonly snapshot_id: string;
  /** True for a new snapshot (201); false when the same content was stored already (200). */
  readonly created: boolean;
}

/** A question LoadCraft asks about the file before it can read it, answered by one field of `mapping`. */
export interface ImportQuestion {
  /** The field of the mapping that answers it (`timezone`, `missing`, `start`, `bucket_seconds`, `time_key`). */
  readonly field: string;
  /** The question in LoadCraft's words, masked. */
  readonly text: string;
  /** The answers to choose from when they are the file's own (the keys of a JSON line), masked. */
  readonly options: readonly string[];
  /** What LoadCraft proposes for the field, masked; null when it proposes nothing. */
  readonly proposed: string | number | null;
}

/** The file is not read yet: LoadCraft asks what it cannot tell from it. Nothing is stored. */
export interface ImportQuestionsData {
  readonly mode: 'questions';
  readonly file: string;
  readonly format: FileFormat;
  /** What LoadCraft read the file as: `table`, `grafana_export`, `prometheus_answer`, `access_log`. */
  readonly read_as: string;
  readonly questions: readonly ImportQuestion[];
}

export type ImportSnapshotData = ImportPreviewData | ImportSavedData | ImportQuestionsData;

const SHA_SHOWN = 16;

export function cardViewImportSnapshot(facts: ImportSnapshotFacts, t: Translator): CardView {
  return {
    title: t('traffic_import_snapshot.card.title', { file: facts.file }),
    lines: [
      t('traffic_import_snapshot.card.file', {
        file: facts.file,
        format: facts.format,
        size: String(facts.size),
      }),
      t('traffic_import_snapshot.card.save'),
      t('traffic_import_snapshot.card.content', {
        size: String(facts.size),
        sha: facts.sha256.slice(0, SHA_SHOWN),
      }),
      ...(facts.packet === null
        ? []
        : [t('traffic_import_snapshot.card.packet', { packet: facts.packet })]),
      ...(facts.settings === null
        ? []
        : [t('traffic_import_snapshot.card.settings', { settings: facts.settings })]),
    ],
    cost: t('traffic_import_snapshot.card.cost'),
    undo: t('traffic_import_snapshot.card.undo'),
  };
}

/** `2026-06-01 00:00`, in UTC; a stamp that does not parse is shown as it came. */
function stamp(iso: string): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return iso;
  const text = new Date(at).toISOString();
  return `${text.slice(0, 10)} ${text.slice(11, 16)}`;
}

function renderQuestions(data: ImportQuestionsData, t: Translator): string {
  return [
    t('traffic_import_snapshot.questions', { file: data.file, read_as: data.read_as }),
    ...data.questions.map(
      (question) =>
        `- ${question.field}: ${question.text}` +
        (question.options.length === 0
          ? ''
          : t('traffic_import_snapshot.question.options', {
              options: question.options.join(', '),
            })) +
        (question.proposed === null
          ? ''
          : t('traffic_import_snapshot.question.proposed', {
              proposed: String(question.proposed),
            })),
    ),
    t('traffic_import_snapshot.answer'),
  ].join('\n');
}

export function renderImportSnapshot(data: ImportSnapshotData, t: Translator): string {
  if (data.mode === 'questions') return renderQuestions(data, t);
  const detail = t('traffic_import_snapshot.detail', {
    start: stamp(data.window_start),
    end: stamp(data.window_end),
    bucket: String(data.bucket_seconds),
    unit: data.unit,
    routes: String(data.routes),
  });
  const quality = t('traffic_import_snapshot.quality', {
    buckets: String(data.quality.buckets),
    gaps: String(data.quality.gaps),
    resets: String(data.quality.resets),
  });
  if (data.mode === 'preview') {
    return [t('traffic_import_snapshot.preview', { file: data.file, detail }), quality].join('\n');
  }
  return [
    t(data.created ? 'traffic_import_snapshot.saved' : 'traffic_import_snapshot.already', {
      id: `[${data.snapshot_id}]`,
    }),
    detail,
    quality,
    ...(data.created ? [t('traffic_import_snapshot.undo')] : []),
  ].join('\n');
}
