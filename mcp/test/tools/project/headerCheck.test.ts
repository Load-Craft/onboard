// The verdict on the fixed headers of an environment, decided in code from the documentation and
// the GETs LoadCraft's conformance probe answered: which operation is chosen, and how its status is
// read. Neutral fixtures: an `x-api-key` header, `/api/orders`.

import { describe, expect, it } from 'vitest';

import {
  headerOperations,
  headerVerdict,
  type ProbedOperation,
} from '../../../src/tools/project/headerCheck.js';

const KEY_SCHEME = { apiKey: { type: 'apiKey', in: 'header', name: 'x-api-key' } };

/** A document with these GET operations and the key scheme. */
function doc(
  paths: Record<string, unknown>,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    openapi: '3.0.3',
    info: { title: 'Shop', version: '1' },
    paths,
    components: { securitySchemes: KEY_SCHEME },
    ...extra,
  };
}

const keyed = { security: [{ apiKey: [] }], responses: {} };
const open = { security: [], responses: {} };
const plain = { responses: {} };

const probe = (path: string, status: number, classification = 'exists'): ProbedOperation => ({
  path,
  status,
  classification,
});

describe('headerOperations', () => {
  it('keeps GETs without path parameters, body or unmet required input; declared ones first, then by path', () => {
    const document = doc({
      '/api/status': { get: plain },
      '/api/orders': { get: keyed },
      '/api/orders/{id}': { get: keyed },
      '/api/carts': {
        get: { ...keyed, parameters: [{ name: 'page', in: 'query', required: true }] },
      },
      '/api/public': { get: open },
      '/api/admin': { get: { security: [{ bearer: [] }], responses: {} } },
      '/api/items': { get: { ...keyed, requestBody: {} } },
      '/api/catalog': { post: keyed },
      '/api/addresses': { get: keyed },
    });
    expect(headerOperations(document, ['x-api-key'])).toEqual([
      { path: '/api/addresses', tier: 'declared', headers: ['x-api-key'] },
      { path: '/api/orders', tier: 'declared', headers: ['x-api-key'] },
      { path: '/api/status', tier: 'undeclared', headers: ['x-api-key'] },
    ]);
  });

  it('reads a required header parameter (also through a $ref) and the root security; names keep their case', () => {
    const document = doc(
      {
        '/api/orders': {
          get: { parameters: [{ $ref: '#/components/parameters/Key' }], responses: {} },
        },
        '/api/carts': { get: plain },
      },
      {
        components: {
          securitySchemes: KEY_SCHEME,
          parameters: { Key: { name: 'X-Api-Key', in: 'header', required: true } },
        },
      },
    );
    expect(headerOperations(document, ['X-Api-Key'])).toEqual([
      { path: '/api/orders', tier: 'declared', headers: ['X-Api-Key'] },
      { path: '/api/carts', tier: 'undeclared', headers: ['X-Api-Key'] },
    ]);
    const rooted = doc({ '/api/orders': { get: plain } }, { security: [{ apiKey: [] }] });
    expect(headerOperations(rooted, ['x-api-key'])).toEqual([
      { path: '/api/orders', tier: 'declared', headers: ['x-api-key'] },
    ]);
  });

  it('a security scheme on another header than the fixed ones is never chosen', () => {
    const document = doc({ '/api/orders': { get: keyed } });
    expect(headerOperations(document, ['accept'])).toEqual([]);
  });
});

describe('headerVerdict', () => {
  const document = doc({ '/api/orders': { get: keyed }, '/api/status': { get: plain } });

  it('no fixed header sent: no verdict', () => {
    expect(headerVerdict(document, [], [probe('/api/orders', 401)])).toBeUndefined();
  });

  it('2xx on the chosen operation: the key is accepted', () => {
    expect(headerVerdict(document, ['x-api-key'], [probe('/api/orders', 200)])).toEqual({
      state: 'accepted',
      headers: ['x-api-key'],
      operation: 'GET /api/orders',
      status: 200,
    });
  });

  it.each([401, 403])('%i on the chosen operation: the key is rejected', (status) => {
    expect(
      headerVerdict(
        document,
        ['x-api-key'],
        [probe('/api/orders', status), probe('/api/status', 200)],
      ),
    ).toEqual({ state: 'rejected', headers: ['x-api-key'], operation: 'GET /api/orders', status });
  });

  it('a 400 names no cause (the probe returns no body): unknown, with the status', () => {
    expect(
      headerVerdict(document, ['x-api-key'], [probe('/api/orders', 400, 'inconclusive')]),
    ).toEqual({
      state: 'unknown',
      headers: ['x-api-key'],
      reason: 'status',
      operation: 'GET /api/orders',
      status: 400,
    });
  });

  it('a missing operation is skipped for the next one', () => {
    expect(
      headerVerdict(
        document,
        ['x-api-key'],
        [probe('/api/orders', 404, 'missing'), probe('/api/status', 401)],
      ),
    ).toEqual({
      state: 'rejected',
      headers: ['x-api-key'],
      operation: 'GET /api/status',
      status: 401,
    });
  });

  it('no chosen operation answered: unknown, no operation', () => {
    expect(headerVerdict(document, ['x-api-key'], [probe('/api/carts', 200)])).toEqual({
      state: 'unknown',
      headers: ['x-api-key'],
      reason: 'no_operation',
    });
  });
});
