// Whether the target accepts the fixed headers of an environment, decided in code from the
// conformance probe LoadCraft already sends (`POST …/conformance`: GETs from LoadCraft's servers
// with the environment's fixed headers, the way a run sends them). The plugin sends nothing itself:
// it cannot, because the backend never shows a stored secret value.
//
// One operation of the active documentation is chosen, deterministically: a GET without path
// parameters, without a request body and without required parameters the fixed headers do not
// supply. One that declares a fixed header (an `apiKey` security scheme in a header, `http`
// authentication for an `Authorization` header, or a required header parameter) comes first; one
// that declares no security at all comes after; one whose declared security the fixed headers
// cannot satisfy, or that declares itself open, says nothing about them and is never chosen. Then
// by path. The first chosen operation the probe answered (a 404 or the SPA fallback says nothing)
// gives the verdict: 2xx accepted, 401 or 403 rejected, anything else unknown. The probe does not
// return response bodies, so a 400 can never be tied to a header: it stays unknown.

import type { HeaderVerdict } from '../../render/views/projectSetup.js';

/** One GET the conformance probe sent and got an HTTP status for (as `api/environments` reads it). */
export interface ProbedOperation {
  readonly path: string;
  /** `exists`, `missing` or `inconclusive`, as the backend classified it. */
  readonly classification: string;
  readonly status: number;
}
export type { HeaderVerdict } from '../../render/views/projectSetup.js';

/** A documented GET that can tell whether the fixed headers are accepted. */
export interface HeaderOperation {
  readonly path: string;
  /** `declared`: the operation declares one of the fixed headers; `undeclared`: no security at all. */
  readonly tier: 'declared' | 'undeclared';
  /** The fixed headers the operation depends on, as the environment names them. */
  readonly headers: readonly string[];
}

export { HEADER_REJECTED } from '../../render/views/projectSetup.js';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A local `$ref` (`#/components/...`) resolved, once per level; anything else as it is. */
function resolved(document: Json, value: unknown, depth = 0): unknown {
  if (!isObject(value) || typeof value['$ref'] !== 'string' || depth > 8) return value;
  const ref = value['$ref'];
  if (!ref.startsWith('#/')) return undefined;
  let node: unknown = document;
  for (const part of ref.slice(2).split('/')) {
    const key = part.replace(/~1/gu, '/').replace(/~0/gu, '~');
    node = isObject(node) ? node[key] : undefined;
  }
  return resolved(document, node, depth + 1);
}

/** The header a security scheme reads, lower case; undefined for one no header can satisfy. */
function schemeHeader(scheme: unknown): string | undefined {
  if (!isObject(scheme)) return undefined;
  if (
    scheme['type'] === 'apiKey' &&
    scheme['in'] === 'header' &&
    typeof scheme['name'] === 'string'
  ) {
    return scheme['name'].toLowerCase();
  }
  if (scheme['type'] === 'http') return 'authorization';
  return undefined;
}

interface Parameter {
  readonly name: string;
  readonly in: string;
  readonly required: boolean;
}

function parametersOf(document: Json, list: unknown): Parameter[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((item): Parameter[] => {
    const parameter = resolved(document, item);
    if (!isObject(parameter)) return [];
    const { name, in: where } = parameter;
    if (typeof name !== 'string' || typeof where !== 'string') return [];
    return [{ name: name.toLowerCase(), in: where, required: parameter['required'] === true }];
  });
}

/**
 * The documented GETs that can tell whether the fixed headers are accepted, in the order they are
 * tried: the ones that declare a fixed header first, then by path.
 */
export function headerOperations(document: unknown, fixed: readonly string[]): HeaderOperation[] {
  if (!isObject(document) || !isObject(document['paths'])) return [];
  const byLower = new Map(fixed.map((name) => [name.toLowerCase(), name]));
  const components = isObject(document['components']) ? document['components'] : {};
  const schemes = isObject(components['securitySchemes']) ? components['securitySchemes'] : {};
  const found: HeaderOperation[] = [];
  for (const [path, rawItem] of Object.entries(document['paths'])) {
    const item = resolved(document, rawItem);
    if (!isObject(item) || path.includes('{')) continue;
    const operation = item['get'];
    if (!isObject(operation) || operation['requestBody'] !== undefined) continue;
    const parameters = [
      ...parametersOf(document, item['parameters']),
      ...parametersOf(document, operation['parameters']),
    ];
    // a required input the fixed headers do not supply: a refusal could be about it
    const unmet = parameters.some(
      (parameter) =>
        parameter.required && !(parameter.in === 'header' && byLower.has(parameter.name)),
    );
    if (unmet) continue;
    const security = operation['security'] ?? document['security'];
    const bound = new Set(
      parameters
        .filter((parameter) => parameter.in === 'header' && parameter.required)
        .map((parameter) => parameter.name)
        .filter((name) => byLower.has(name)),
    );
    if (security === undefined) {
      found.push(
        bound.size === 0
          ? { path, tier: 'undeclared', headers: [...fixed] }
          : {
              path,
              tier: 'declared',
              headers: [...bound].map((name) => byLower.get(name) ?? name),
            },
      );
      continue;
    }
    if (!Array.isArray(security)) continue;
    const alternatives = security.filter(isObject);
    // an empty requirement makes the operation open: its answer says nothing about the headers
    if (alternatives.length === 0 || alternatives.some((item) => Object.keys(item).length === 0)) {
      continue;
    }
    const satisfied = alternatives
      .map((alternative) => Object.keys(alternative).map((name) => schemeHeader(schemes[name])))
      .find((headers) => headers.every((name) => name !== undefined && byLower.has(name)));
    if (satisfied === undefined) continue;
    for (const name of satisfied) if (name !== undefined) bound.add(name);
    found.push({
      path,
      tier: 'declared',
      headers: [...bound].map((name) => byLower.get(name) ?? name),
    });
  }
  const rank = (item: HeaderOperation): number => (item.tier === 'declared' ? 0 : 1);
  return found.sort(
    (a, b) => rank(a) - rank(b) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
  );
}

/** Statuses that refuse the credentials a request carried. */
const REJECTED = new Set([401, 403]);

/**
 * The verdict on the fixed headers `fixed` (the names the probe sent), from the active
 * documentation and the GETs the probe answered; undefined when no fixed header was sent.
 */
export function headerVerdict(
  document: unknown,
  fixed: readonly string[],
  probes: readonly ProbedOperation[],
): HeaderVerdict | undefined {
  if (fixed.length === 0) return undefined;
  const answered = new Map<string, ProbedOperation>();
  for (const probe of probes) {
    // a 404 or the SPA fallback says the path is not there, not what the headers are worth
    if (probe.classification === 'missing') continue;
    if (!answered.has(probe.path)) answered.set(probe.path, probe);
  }
  const operations = headerOperations(document, fixed);
  for (const operation of operations) {
    const probe = answered.get(operation.path);
    if (probe === undefined) continue;
    const shown = `GET ${operation.path}`;
    const { status } = probe;
    if (status >= 200 && status < 300) {
      return { state: 'accepted', headers: operation.headers, operation: shown, status };
    }
    if (REJECTED.has(status)) {
      return { state: 'rejected', headers: operation.headers, operation: shown, status };
    }
    return {
      state: 'unknown',
      headers: operation.headers,
      reason: 'status',
      operation: shown,
      status,
    };
  }
  return { state: 'unknown', headers: [...fixed], reason: 'no_operation' };
}
