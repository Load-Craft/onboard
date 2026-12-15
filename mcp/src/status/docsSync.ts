// Whether the repository's `loadcraft/openapi.json` is the project's active OpenAPI documentation in
// LoadCraft. The comparison is the plugin's, not the model's: `same` when the repository file, in the
// form LoadCraft stores it (`storedForm`: LoadCraft rewrites every Schema Object into its exact 3.0
// form before it stores a document), is equal as JSON to the active document, `differs` with the
// operations (method and path) only one of them has, `unknown` when the repository file cannot be read
// as an OpenAPI document or its stored form cannot be known. Without the file, or without active
// documentation, there is nothing to compare.

import { LoadcraftApiError } from '../http/apiError.js';
import { documentCommit, getStoredOpenapi } from '../api/setup.js';
import type { ToolContext } from '../context.js';
import { ToolError } from '../errors.js';
import { openAllowed, readDocumentAllowed } from '../workspace/uploads.js';
import { storedForm } from './storedForm.js';

/** Where the repository keeps the documentation the `loadcraft-openapi` skill writes. */
export const REPO_DOCS = 'loadcraft/openapi.json';

/** Operations of one side the verdict names; the rest is a count. */
const EXAMPLES = 5;

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'] as const;

/** Deep equality of parsed JSON, whatever the order of the keys. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((item, index) => sameJson(item, b[index]))
    );
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && sameJson(left[key], right[key]))
  );
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `METHOD /path` of every operation under `paths`, sorted. */
export function operationKeys(document: unknown): ReadonlySet<string> {
  const paths = isObject(document) && isObject(document['paths']) ? document['paths'] : {};
  const keys: string[] = [];
  for (const [path, item] of Object.entries(paths)) {
    if (!isObject(item)) continue;
    for (const method of METHODS) {
      if (isObject(item[method])) keys.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return new Set(keys.sort());
}

export interface DocsSide {
  /** Operations (method and path) the document describes. */
  readonly operations: number;
  /** `info.x-loadcraft-source.commit`; null when the document carries none. */
  readonly commit: string | null;
}

export interface DocsDiff {
  readonly count: number;
  /** Up to five of them, `METHOD /path`, sorted. */
  readonly examples: readonly string[];
}

export type DocsComparison =
  | { readonly state: 'same'; readonly repo: DocsSide; readonly project: DocsSide }
  | {
      readonly state: 'differs';
      readonly repo: DocsSide;
      readonly project: DocsSide;
      readonly onlyInRepo: DocsDiff;
      readonly onlyInProject: DocsDiff;
    }
  | {
      readonly state: 'unknown';
      /** Why the form LoadCraft stores the repository file in is not known (`storedForm`). */
      readonly reason: string;
    };

function diff(from: ReadonlySet<string>, other: ReadonlySet<string>): DocsDiff {
  const only = [...from].filter((key) => !other.has(key));
  return { count: only.length, examples: only.slice(0, EXAMPLES) };
}

/**
 * The verdict for the repository document `repo` against the project's active document `project`.
 * `repo` is compared in the form LoadCraft stores it in; the operations are counted on it as read.
 */
export function compareDocs(repo: unknown, project: unknown): DocsComparison {
  const stored = isObject(repo) ? storedForm(repo) : ({ state: 'known', document: repo } as const);
  if (stored.state === 'unknown') return { state: 'unknown', reason: stored.reason };
  const repoOps = operationKeys(repo);
  const projectOps = operationKeys(project);
  const sides = {
    repo: { operations: repoOps.size, commit: documentCommit(repo) },
    project: { operations: projectOps.size, commit: documentCommit(project) },
  };
  if (sameJson(stored.document, project)) return { state: 'same', ...sides };
  return {
    state: 'differs',
    ...sides,
    onlyInRepo: diff(repoOps, projectOps),
    onlyInProject: diff(projectOps, repoOps),
  };
}

/** What the status carries: the verdict, the file it read and, for the project, `info.version`. */
export type DocsSync =
  | (Exclude<DocsComparison, { readonly state: 'unknown' }> & {
      readonly file: string;
      readonly project: DocsSide & { readonly version: string };
    })
  | {
      readonly state: 'unknown';
      readonly file: string;
      /**
       * The code of the refusal of the file, `project_docs_unreadable`, or why the form LoadCraft
       * stores the file in is not known (`docs_nullable_union`, `docs_self_base`).
       */
      readonly reason: string;
    };

/**
 * Reads `loadcraft/openapi.json` of the workspace and, when it is there, the project's active OpenAPI
 * documentation, and compares them. Undefined when the file does not exist or the project has no
 * OpenAPI documentation: nothing is asked of LoadCraft without the file.
 */
export async function readDocsSync(
  ctx: ToolContext,
  projectId: string,
): Promise<DocsSync | undefined> {
  let local: unknown;
  try {
    local = await readDocumentAllowed(
      await openAllowed(ctx.config.workspaceRoot, REPO_DOCS, 'openapi'),
    );
  } catch (error) {
    if (!(error instanceof ToolError)) throw error;
    if (error.code === 'file_not_found') return undefined;
    return { state: 'unknown', file: REPO_DOCS, reason: error.code };
  }
  let stored;
  try {
    stored = await getStoredOpenapi(ctx, projectId);
  } catch (error) {
    if (!(error instanceof LoadcraftApiError)) throw error;
    return { state: 'unknown', file: REPO_DOCS, reason: 'project_docs_unreadable' };
  }
  if (stored === null) return undefined;
  const verdict = compareDocs(local, stored.content);
  if (verdict.state === 'unknown')
    return { state: 'unknown', file: REPO_DOCS, reason: verdict.reason };
  return {
    ...verdict,
    file: REPO_DOCS,
    project: { ...verdict.project, version: stored.version },
  };
}
