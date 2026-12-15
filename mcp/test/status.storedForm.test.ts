// LoadCraft does not keep an OpenAPI document byte for byte: its parser writes every Schema Object
// into its exact 3.0 form before it stores the document (`translate_31_constructs` of its
// OpenAPI parser), on 3.0 documents too. The status compares the
// repository file in that same form, so a file LoadCraft keeps rewritten is `same`, and a real change
// is still `differs`. The fixture's expected form is what the backend's translation returns for it.

import { describe, expect, it } from 'vitest';

import { compareDocs } from '../src/status/docsSync.js';
import { storedForm } from '../src/status/storedForm.js';

/** A made-up analyzed commit of the stamp. */
const STAMP = 'a41f9c2d83b05e17c6a94f0b2d38e5a1c7f09b46';

// JSON text, so `minLength: 1.0` is written the way a producer writes it.
const REPO_TEXT = `{
  "openapi": "3.0.3",
  "info": {
    "title": "Orders API",
    "version": "1.0.0",
    "x-loadcraft-source": { "commit": "${STAMP}" }
  },
  "servers": [{ "url": "https://app.example.com" }],
  "paths": {
    "/api/orders": {
      "parameters": [
        { "name": "status", "in": "query", "schema": { "type": "string", "enum": ["open", "open", "closed"] } }
      ],
      "get": {
        "operationId": "listOrders",
        "parameters": [
          { "name": "limit", "in": "query", "schema": { "type": "integer", "enum": [] } },
          { "$ref": "#/components/parameters/OrderTag" }
        ],
        "responses": {
          "200": {
            "description": "OK",
            "content": {
              "application/json": {
                "schema": { "type": "array", "minItems": 1.0, "items": { "$ref": "#/components/schemas/Order" } },
                "example": [{ "id": "order-example", "required": [], "enum": [] }]
              }
            }
          },
          "404": { "$ref": "#/components/responses/NotFound" }
        }
      },
      "post": {
        "operationId": "createOrder",
        "requestBody": {
          "content": {
            "application/json": {
              "schema": {
                "type": "object",
                "required": [],
                "properties": {
                  "note": { "type": "string", "minLength": 1.0, "maxLength": 200.0 },
                  "required": { "type": "boolean", "enum": [true, true] }
                }
              }
            }
          }
        },
        "responses": {
          "201": {
            "description": "Created",
            "headers": { "X-Request-Id": { "schema": { "type": "string", "minLength": 1.0 } } }
          }
        }
      }
    }
  },
  "components": {
    "schemas": {
      "Order": {
        "type": "object",
        "required": ["id"],
        "properties": {
          "id": { "type": "string", "minLength": 1.0 },
          "tags": { "type": "array", "items": { "type": "string", "enum": ["a", "a", "b"] } },
          "extra": { "allOf": [{ "type": "object", "required": [] }, { "enum": [1, 1.0, true] }] }
        }
      }
    },
    "parameters": {
      "OrderTag": { "name": "tag", "in": "query", "schema": { "type": "string", "enum": [] } }
    },
    "responses": {
      "NotFound": {
        "description": "Not found",
        "content": {
          "application/json": {
            "schema": {
              "type": "object",
              "required": [],
              "properties": { "code": { "type": "string", "enum": ["order-example", "order-example"] } }
            }
          }
        }
      }
    }
  }
}`;

/** What LoadCraft stores for REPO_TEXT, with the keys the backend appends written last. */
const STORED = {
  openapi: '3.0.3',
  info: {
    title: 'Orders API',
    version: '1.0.0',
    'x-loadcraft-source': { commit: 'a41f9c2d83b05e17c6a94f0b2d38e5a1c7f09b46' },
  },
  servers: [{ url: 'https://app.example.com' }],
  paths: {
    '/api/orders': {
      parameters: [
        { name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'closed'] } },
      ],
      get: {
        operationId: 'listOrders',
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', not: {} } },
          { $ref: '#/components/parameters/OrderTag' },
        ],
        responses: {
          '200': {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'array',
                  minItems: 1,
                  items: { $ref: '#/components/schemas/Order' },
                },
                example: [{ id: 'order-example', required: [], enum: [] }],
              },
            },
          },
          '404': { $ref: '#/components/responses/NotFound' },
        },
      },
      post: {
        operationId: 'createOrder',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  note: { type: 'string', minLength: 1, maxLength: 200 },
                  required: { type: 'boolean', enum: [true] },
                },
              },
            },
          },
        },
        responses: {
          '201': {
            description: 'Created',
            headers: { 'X-Request-Id': { schema: { type: 'string', minLength: 1 } } },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Order: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', minLength: 1 },
          tags: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } },
          extra: { allOf: [{ type: 'object' }, { enum: [1, true] }] },
        },
      },
    },
    parameters: {
      OrderTag: { name: 'tag', in: 'query', schema: { type: 'string', not: {} } },
    },
    responses: {
      NotFound: {
        description: 'Not found',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: { code: { type: 'string', enum: ['order-example'] } },
            },
          },
        },
      },
    },
  },
};

const repo = (): Record<string, unknown> => JSON.parse(REPO_TEXT) as Record<string, unknown>;

describe('compareDocs against the document LoadCraft stores', () => {
  it('is same when LoadCraft keeps the repository file rewritten into its 3.0 form', () => {
    expect(compareDocs(repo(), STORED)).toMatchObject({
      state: 'same',
      repo: { operations: 2 },
      project: { operations: 2 },
    });
  });

  it('still differs when the content really changed', () => {
    const edited = repo();
    const order = (edited['components'] as { schemas: { Order: { required: string[] } } }).schemas
      .Order;
    order.required = ['id', 'tags'];
    expect(compareDocs(edited, STORED)).toMatchObject({
      state: 'differs',
      onlyInRepo: { count: 0 },
      onlyInProject: { count: 0 },
    });
  });

  it('still differs when an enum keeps a member the stored one lost', () => {
    const edited = repo();
    const tags = (
      edited['components'] as {
        schemas: { Order: { properties: { tags: { items: { enum: string[] } } } } };
      }
    ).schemas.Order.properties.tags.items;
    tags.enum = ['a', 'c'];
    expect(compareDocs(edited, STORED).state).toBe('differs');
  });

  it('never changes the document it is given', () => {
    const document = repo();
    storedForm(document);
    expect(document).toEqual(repo());
  });
});

describe('storedForm', () => {
  it('writes the 3.1 schema constructs with an exact 3.0 form the way the backend does', () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Orders API', version: '1.0.0' },
      paths: {},
      components: {
        schemas: {
          Status: { const: 'open', examples: ['open'] },
          Both: { const: 'open', enum: ['closed'] },
          Count: { type: 'integer', exclusiveMinimum: 0, exclusiveMaximum: 10, maximum: 5 },
          Any: true,
          None: false,
          Pair: {
            type: 'array',
            prefixItems: [{ type: 'string' }, { type: 'string' }],
            maxItems: 2,
          },
          Open: { type: 'object', additionalProperties: false },
        },
      },
    };
    expect(storedForm(document)).toEqual({
      state: 'known',
      document: {
        ...document,
        components: {
          schemas: {
            Status: { enum: ['open'], examples: ['open'], example: 'open' },
            Both: { not: {} },
            Count: { type: 'integer', minimum: 0, exclusiveMinimum: true, maximum: 5 },
            Any: {},
            None: { not: {} },
            Pair: { type: 'array', maxItems: 2, items: { type: 'string' } },
            Open: { type: 'object', additionalProperties: false },
          },
        },
      },
    });
  });

  it('writes a schema an internal $ref names outside the object model', () => {
    const document = {
      openapi: '3.0.3',
      info: { title: 'Orders API', version: '1.0.0' },
      paths: {
        '/api/orders': {
          get: {
            responses: {
              '200': {
                description: 'OK',
                content: { 'application/json': { schema: { $ref: '#/x-shared/Order' } } },
              },
            },
          },
        },
      },
      'x-shared': { Order: { type: 'object', required: [] }, Unused: { required: [] } },
    };
    const result = storedForm(document);
    expect(result.state === 'known' && result.document['x-shared']).toEqual({
      Order: { type: 'object' },
      Unused: { required: [] },
    });
  });

  it('writes 3.2 example values and security requirement URIs the way the backend does', () => {
    const document = {
      openapi: '3.2.0',
      info: { title: 'Orders API', version: '1.0.0' },
      security: [{ '#/components/securitySchemes/token': [] }],
      paths: {},
      components: {
        securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
        examples: { order: { dataValue: { id: 'order-example' } } },
      },
    };
    expect(storedForm(document)).toEqual({
      state: 'known',
      document: {
        ...document,
        security: [{ token: [] }],
        components: {
          ...document.components,
          examples: { order: { value: { id: 'order-example' } } },
        },
      },
    });
  });

  it('is unknown for a nullable type union: the backend judges it with a JSON Schema validator', () => {
    const document = {
      openapi: '3.1.0',
      info: { title: 'Orders API', version: '1.0.0' },
      paths: {},
      components: { schemas: { Note: { type: ['string', 'null'] } } },
    };
    expect(storedForm(document)).toEqual({ state: 'unknown', reason: 'docs_nullable_union' });
    expect(compareDocs(document, document)).toEqual({
      state: 'unknown',
      reason: 'docs_nullable_union',
    });
  });

  it('is unknown with $self: the backend resolves references against the URL it read from', () => {
    const document = {
      openapi: '3.2.0',
      $self: 'https://app.example.com/openapi.json',
      info: { title: 'Orders API', version: '1.0.0' },
      paths: {},
    };
    expect(storedForm(document)).toEqual({ state: 'unknown', reason: 'docs_self_base' });
  });
});
