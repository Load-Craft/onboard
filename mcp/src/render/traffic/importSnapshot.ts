// The view of `traffic_import_snapshot` and of the lines of its consent card. What the card knows is
// local: the file's format, size and sha256, and for a JSON packet its window and unit, for a CSV the
// settings the caller gave. What the views show of the result are the backend's counts, the window and
// the kind of the source: the series, the query of the source and any value of the file are never
// copied. Texts a sender or the file wrote (the timezone, the entry route, the kind) arrive masked.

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
  /** A CSV: the settings given, as one masked line; else null. */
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

export type ImportSnapshotData = ImportPreviewData | ImportSavedData;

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

export function renderImportSnapshot(data: ImportSnapshotData, t: Translator): string {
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
