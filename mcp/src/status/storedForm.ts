// The OpenAPI document as LoadCraft stores it. LoadCraft does not keep an uploaded document byte for
// byte: before it stores the document (`raw_spec`, served back as `spec_content`), its parser writes
// every Schema Object into its exact OpenAPI 3.0 form (`OpenAPIParser._parse_spec` ->
// `translate_31_constructs`, backend/domain/services/openapi_parser.py), and it does so whatever the
// `openapi` label says, 3.0 documents included (Draft 4 conformance fixes: `required: []` dropped,
// `enum: []` written as `not: {}`, repeated enum members kept once). The status compares the
// repository file in that same form, so a file LoadCraft stored rewritten is not reported as changed.
//
// Every rule below is a port of the backend function named next to it, and nothing else: no rule is
// guessed. Two rewrites are not ported and make the verdict `unknown` instead of a guess: a nullable
// type union (the backend judges it with a JSON Schema 2020-12 validator) and `$self` (the backend
// resolves references against the URL it read the document from, which the plugin does not know).
//
// Pure: the document it is given is never changed; it is used only to compare, never written.

export type StoredForm =
  | { readonly state: 'known'; readonly document: Record<string, unknown> }
  | {
      readonly state: 'unknown';
      /** `docs_nullable_union` or `docs_self_base`. */
      readonly reason: 'docs_nullable_union' | 'docs_self_base';
    };

type Json = Record<string, unknown>;
type Walk = (node: unknown, at: string) => unknown;
type ObjectPosition =
  | 'document'
  | 'pathItem'
  | 'operation'
  | 'parameter'
  | 'requestBody'
  | 'response'
  | 'mediaType'
  | 'encoding'
  | 'example'
  | 'callback';

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const has = (node: Json, key: string): boolean => Object.hasOwn(node, key);

/** Thrown inside the walk when a rewrite needs what the plugin cannot know. */
class Undecidable extends Error {
  constructor(readonly reason: 'docs_nullable_union' | 'docs_self_base') {
    super(reason);
  }
}

// openapi_parser `_OPERATION_METHODS`.
const OPERATION_METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
// openapi_parser `_DOCUMENT_SECTIONS`.
const DOCUMENT_SECTIONS = ['paths', 'webhooks'];
// openapi_parser `_COMPONENT_SECTIONS`, walked by `_SchemaPositions.document`.
const COMPONENT_SECTIONS = [
  'schemas',
  'parameters',
  'headers',
  'requestBodies',
  'responses',
  'callbacks',
  'pathItems',
  'mediaTypes',
  'examples',
];
// openapi_parser `_COMPONENT_NAME`.
const COMPONENT_NAME = /^[a-zA-Z0-9._-]+$/u;

// openapi_schema_dialect `SUBSCHEMA_KEYWORDS`, `SUBSCHEMA_LIST_KEYWORDS`, `SUBSCHEMA_MAP_KEYWORDS`
// and `BOOLEAN_FLAG_KEYWORDS`.
const SUBSCHEMA_KEYWORDS = [
  'items',
  'additionalItems',
  'additionalProperties',
  'not',
  'contains',
  'if',
  'then',
  'else',
  'propertyNames',
  'unevaluatedItems',
  'unevaluatedProperties',
  'contentSchema',
];
const SUBSCHEMA_LIST_KEYWORDS = ['items', 'allOf', 'anyOf', 'oneOf', 'prefixItems'];
const SUBSCHEMA_MAP_KEYWORDS = [
  'properties',
  'patternProperties',
  'dependencies',
  'definitions',
  'dependentSchemas',
  '$defs',
];
const BOOLEAN_FLAG_KEYWORDS = new Set(['additionalProperties', 'additionalItems']);

/** openapi_schema_dialect `pointer_token`: one JSON Pointer reference token (RFC 6901). */
const pointerToken = (name: string): string => name.replace(/~/gu, '~0').replace(/\//gu, '~1');

/**
 * openapi_parser `_json_identity`: a key under which two values are equal exactly when JSON says so
 * (`1` is `1.0`, `true` is not `1`, the order of object keys does not count).
 */
function identity(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return `boolean:${String(value)}`;
  if (typeof value === 'number') return `number:${String(value)}`;
  if (typeof value === 'string') return `string:${JSON.stringify(value)}`;
  if (Array.isArray(value)) return `array:[${value.map(identity).join(',')}]`;
  if (isObject(value)) {
    const members = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${identity(value[key])}`);
    return `object:{${members.join(',')}}`;
  }
  // parsed JSON holds nothing else
  return `other:${typeof value}`;
}

const isNumber = (value: unknown): value is number => typeof value === 'number';

/** openapi_parser `_nullable_member`: the single real type of a union that also allows null. */
function nullableMember(types: readonly unknown[]): unknown {
  if (!types.includes('null')) return undefined;
  const real = types.filter((item) => item !== 'null');
  return real.length === 1 ? real[0] : undefined;
}

/** openapi_parser `_translate_exclusive_bound`: numeric `exclusive*: n` -> `bound: n` + `true`. */
function translateExclusiveBound(
  schema: Json,
  exclusiveKey: string,
  boundKey: string,
  inclusiveIsStricter: (inclusive: number, exclusive: number) => boolean,
): void {
  const exclusive = schema[exclusiveKey];
  if (!isNumber(exclusive)) return;
  const inclusive = schema[boundKey];
  if (isNumber(inclusive) && inclusiveIsStricter(inclusive, exclusive)) {
    delete schema[exclusiveKey];
    return;
  }
  schema[boundKey] = exclusive;
  schema[exclusiveKey] = true;
}

/**
 * openapi_parser `_translate_enum_and_const`: `const` and `enum` as one 3.0 `enum` (their
 * intersection, members kept once by JSON equality), or `not: {}` when together they admit nothing
 * (so `enum: []` becomes `not: {}`).
 */
function translateEnumAndConst(schema: Json): void {
  if (has(schema, 'enum') && !Array.isArray(schema['enum'])) return;
  let enumeration: unknown[] | undefined;
  if (has(schema, 'enum')) {
    enumeration = schema['enum'] as unknown[];
    delete schema['enum'];
  }
  let admitted: unknown[];
  if (has(schema, 'const')) {
    const value = schema['const'];
    delete schema['const'];
    const key = identity(value);
    admitted =
      enumeration === undefined || enumeration.some((member) => identity(member) === key)
        ? [value]
        : [];
  } else if (enumeration !== undefined) {
    admitted = enumeration;
  } else {
    return;
  }
  const seen = new Set<string>();
  const unique: unknown[] = [];
  for (const member of admitted) {
    const key = identity(member);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(member);
    }
  }
  if (unique.length > 0) schema['enum'] = unique;
  else schema['not'] = {};
}

/** openapi_parser `_translate_prefix_items`: a homogeneous tuple -> `items` where it is exact. */
function translatePrefixItems(schema: Json): void {
  const prefix = schema['prefixItems'];
  if (!Array.isArray(prefix) || prefix.length === 0) return;
  const member: unknown = prefix[0];
  const memberKey = identity(member);
  if (prefix.some((item) => identity(item) !== memberKey)) return;
  const declaredMax = schema['maxItems'];
  const maxItems =
    typeof declaredMax === 'number' && Number.isInteger(declaredMax) ? declaredMax : undefined;
  if (!has(schema, 'items')) {
    if (maxItems === undefined || maxItems > prefix.length) return;
  } else if (schema['items'] === false) {
    schema['maxItems'] = maxItems === undefined ? prefix.length : Math.min(maxItems, prefix.length);
  } else if (identity(schema['items']) !== memberKey) {
    return;
  }
  delete schema['prefixItems'];
  schema['items'] = member;
}

/** openapi_parser `_translate_schema`: one Schema Object in its exact 3.0 form. */
function translateSchema(node: unknown): unknown {
  // boolean-schema: `true` -> `{}`, `false` -> `{not: {}}`
  if (node === true) return {};
  if (node === false) return { not: {} };
  if (!isObject(node)) return node;
  const schema: Json = { ...node };

  // `type: [T, 'null']`: whether `nullable: true` is written depends on whether the rest of the
  // Schema Object admits null under 2020-12, which the backend asks a JSON Schema validator
  // (`_translation.rest_admits_null`). Not ported: the verdict is unknown.
  const typeValue = schema['type'];
  if (Array.isArray(typeValue) && nullableMember(typeValue) !== undefined) {
    throw new Undecidable('docs_nullable_union');
  }

  // schema-examples: `examples: [x, ...]` -> `example: x` (the list stays)
  const examples = schema['examples'];
  if (!has(schema, 'example') && Array.isArray(examples) && examples.length > 0) {
    schema['example'] = examples[0];
  }

  // integral-float-count (`_COUNT_KEYWORDS`): `maxLength: 10.0` -> `10`. Nothing to write here:
  // JSON.parse already reads `10.0` as the number 10, the value the backend writes, and the two
  // sides are compared as parsed JSON.

  // exclusiveMinimum, exclusiveMaximum
  translateExclusiveBound(schema, 'exclusiveMinimum', 'minimum', (inclusive, ex) => inclusive > ex);
  translateExclusiveBound(schema, 'exclusiveMaximum', 'maximum', (inclusive, ex) => inclusive < ex);

  // empty-required: `required: []` constrains nothing -> dropped
  const required = schema['required'];
  if (Array.isArray(required) && required.length === 0) delete schema['required'];

  // const, empty-enum, duplicate-enum
  translateEnumAndConst(schema);
  // homogeneous-prefixItems
  translatePrefixItems(schema);
  return schema;
}

/** openapi_parser `_security_schemes_of`. */
function securitySchemesOf(document: Json): Json {
  const components = document['components'];
  const schemes = isObject(components) ? components['securitySchemes'] : undefined;
  return isObject(schemes) ? schemes : {};
}

/** openapi_parser `_is_uri_requirement_key`. */
const isUriRequirementKey = (key: string, schemes: Json): boolean =>
  !has(schemes, key) && !COMPONENT_NAME.test(key);

/** openapi_parser `_internal_ref_tokens`: the keys an internal `#/...` reference walks. */
const internalRefTokens = (ref: string): string[] => ref.slice(2).split('/');

/**
 * openapi_parser `_translated_requirement`: a requirement keyed by a local URI of a security
 * scheme (`#/components/securitySchemes/N`) keyed by `N`, scope lists of one scheme merged.
 */
function translatedRequirement(requirement: unknown, schemes: Json): unknown {
  if (!isObject(requirement)) return requirement;
  const result: Json = {};
  for (const [key, scopes] of Object.entries(requirement)) {
    let name = key;
    if (isUriRequirementKey(key, schemes) && key.startsWith('#/')) {
      const tokens = internalRefTokens(key).map((token) =>
        token.replace(/~1/gu, '/').replace(/~0/gu, '~'),
      );
      if (
        tokens.length === 3 &&
        tokens[0] === 'components' &&
        tokens[1] === 'securitySchemes' &&
        has(schemes, tokens[2]!)
      ) {
        name = tokens[2]!;
      }
    }
    const merged: unknown = result[name];
    if (Array.isArray(merged) && Array.isArray(scopes)) {
      const before = merged as unknown[];
      result[name] = [
        ...before,
        ...(scopes as unknown[]).filter((scope) => !before.includes(scope)),
      ];
    } else {
      result[name] = scopes;
    }
  }
  return result;
}

/** openapi_parser `_object_translation`: the 3.2 object constructs with an exact form. */
function translateObject(schemes: Json) {
  return (position: ObjectPosition, node: Json): Json => {
    // dataValue: `dataValue: x` -> `value: x` in an Example Object
    if (position === 'example' && has(node, 'dataValue') && !has(node, 'value')) {
      node['value'] = node['dataValue'];
      delete node['dataValue'];
    }
    // security-requirement-uri
    if ((position === 'document' || position === 'operation') && Array.isArray(node['security'])) {
      node['security'] = (node['security'] as unknown[]).map((requirement) =>
        translatedRequirement(requirement, schemes),
      );
    }
    return node;
  };
}

/** openapi_parser `_replaced_at`: a copy of `node` with `value` at the key path `tokens`. */
function replacedAt(node: unknown, tokens: readonly string[], value: unknown): unknown {
  if (tokens.length === 0) return value;
  const [head, ...rest] = tokens as [string, ...string[]];
  const copied: Json = { ...(node as Json) };
  copied[head] = replacedAt((node as Json)[head], rest, value);
  return copied;
}

/**
 * openapi_parser `_SchemaPositions` with the translation visits: every Schema Object position of
 * the document by the OpenAPI object model, then every target of an internal `$ref` the model walk
 * did not reach, read as the object the reference stands for.
 */
class SchemaPositions {
  private walked = new Set<string>();
  private refs: [string, Walk][] = [];

  constructor(private readonly visitObject: (position: ObjectPosition, node: Json) => Json) {}

  private note(node: unknown, at: string, walk: Walk): void {
    if (!isObject(node)) return;
    this.walked.add(at);
    const reference = node['$ref'];
    if (typeof reference === 'string' && reference.startsWith('#/')) {
      this.refs.push([reference, walk]);
    }
  }

  private visited(position: ObjectPosition, node: Json, at: string, walk: Walk): Json {
    const result = this.visitObject(position, { ...node });
    this.note(result, at, walk);
    return result;
  }

  document(document: Json): Json {
    this.walked = new Set();
    this.refs = [];
    let result = this.visitObject('document', { ...document });
    for (const section of DOCUMENT_SECTIONS) {
      if (has(result, section))
        result[section] = this.each(result[section], `#/${section}`, this.pathItem);
    }
    const components = result['components'];
    if (isObject(components)) {
      const walks: Record<string, Walk> = {
        schemas: this.schema,
        parameters: this.parameter,
        headers: this.parameter,
        requestBodies: this.requestBody,
        responses: this.response,
        callbacks: this.callback,
        pathItems: this.pathItem,
        mediaTypes: this.mediaType,
        examples: this.example,
      };
      const walked: Json = { ...components };
      for (const section of COMPONENT_SECTIONS) {
        if (has(walked, section)) {
          walked[section] = this.each(walked[section], `#/components/${section}`, walks[section]!);
        }
      }
      result['components'] = walked;
    }
    while (this.refs.length > 0) {
      const [pointer, walk] = this.refs.pop()!;
      if (this.walked.has(pointer)) continue;
      this.walked.add(pointer);
      const tokens = internalRefTokens(pointer);
      let target: unknown = result;
      let found = true;
      for (const token of tokens) {
        if (!(isObject(target) && has(target, token))) {
          found = false;
          break;
        }
        target = target[token];
      }
      if (found) result = replacedAt(result, tokens, walk(target, pointer)) as Json;
    }
    return result;
  }

  readonly schema: Walk = (node, at) => {
    if (!isObject(node) && typeof node !== 'boolean') return node;
    const visited = translateSchema(node);
    this.note(visited, at, this.schema);
    return isObject(visited) ? this.mapSubschemas(visited, at) : visited;
  };

  /** openapi_schema_dialect `map_subschemas`: only Schema Object positions, never payloads. */
  private mapSubschemas(schema: Json, at: string): Json {
    const result: Json = { ...schema };
    for (const key of SUBSCHEMA_KEYWORDS) {
      const value = result[key];
      if (isObject(value) || (typeof value === 'boolean' && !BOOLEAN_FLAG_KEYWORDS.has(key))) {
        result[key] = this.schema(value, `${at}/${key}`);
      }
    }
    for (const key of SUBSCHEMA_LIST_KEYWORDS) {
      const members = result[key];
      if (Array.isArray(members)) {
        result[key] = members.map((member: unknown, index) =>
          isObject(member) || typeof member === 'boolean'
            ? this.schema(member, `${at}/${key}/${index}`)
            : member,
        );
      }
    }
    for (const key of SUBSCHEMA_MAP_KEYWORDS) {
      const members = result[key];
      if (isObject(members)) {
        result[key] = Object.fromEntries(
          Object.entries(members).map(([name, member]) => [
            name,
            isObject(member) || typeof member === 'boolean'
              ? this.schema(member, `${at}/${key}/${pointerToken(name)}`)
              : member,
          ]),
        );
      }
    }
    return result;
  }

  private each(node: unknown, at: string, walk: Walk): unknown {
    if (!isObject(node)) return node;
    return Object.fromEntries(
      Object.entries(node).map(([name, value]) => [
        name,
        walk(value, `${at}/${pointerToken(name)}`),
      ]),
    );
  }

  private eachOfList(node: unknown, at: string, walk: Walk): unknown {
    if (!Array.isArray(node)) return node;
    return node.map((value: unknown, index) => walk(value, `${at}/${index}`));
  }

  readonly mediaType: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('mediaType', node, at, this.mediaType);
    for (const field of ['schema', 'itemSchema']) {
      if (has(result, field)) result[field] = this.schema(result[field], `${at}/${field}`);
    }
    this.encodings(result, at);
    if (has(result, 'examples'))
      result['examples'] = this.each(result['examples'], `${at}/examples`, this.example);
    return result;
  };

  private encodings(result: Json, at: string): void {
    if (has(result, 'encoding'))
      result['encoding'] = this.each(result['encoding'], `${at}/encoding`, this.encoding);
    if (has(result, 'prefixEncoding')) {
      result['prefixEncoding'] = this.eachOfList(
        result['prefixEncoding'],
        `${at}/prefixEncoding`,
        this.encoding,
      );
    }
    if (has(result, 'itemEncoding')) {
      result['itemEncoding'] = this.encoding(result['itemEncoding'], `${at}/itemEncoding`);
    }
  }

  readonly encoding: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visitObject('encoding', { ...node });
    if (has(result, 'headers'))
      result['headers'] = this.each(result['headers'], `${at}/headers`, this.parameter);
    this.encodings(result, at);
    return result;
  };

  readonly example: Walk = (node, at) => {
    if (!isObject(node)) return node;
    return this.visited('example', node, at, this.example);
  };

  readonly parameter: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('parameter', node, at, this.parameter);
    if (has(result, 'schema')) result['schema'] = this.schema(result['schema'], `${at}/schema`);
    if (has(result, 'content'))
      result['content'] = this.each(result['content'], `${at}/content`, this.mediaType);
    if (has(result, 'examples'))
      result['examples'] = this.each(result['examples'], `${at}/examples`, this.example);
    return result;
  };

  readonly requestBody: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('requestBody', node, at, this.requestBody);
    if (has(result, 'content'))
      result['content'] = this.each(result['content'], `${at}/content`, this.mediaType);
    return result;
  };

  readonly response: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('response', node, at, this.response);
    if (has(result, 'headers'))
      result['headers'] = this.each(result['headers'], `${at}/headers`, this.parameter);
    if (has(result, 'content'))
      result['content'] = this.each(result['content'], `${at}/content`, this.mediaType);
    return result;
  };

  readonly operation: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visitObject('operation', { ...node });
    if (has(result, 'parameters')) {
      result['parameters'] = this.eachOfList(
        result['parameters'],
        `${at}/parameters`,
        this.parameter,
      );
    }
    if (has(result, 'requestBody'))
      result['requestBody'] = this.requestBody(result['requestBody'], `${at}/requestBody`);
    if (has(result, 'responses'))
      result['responses'] = this.each(result['responses'], `${at}/responses`, this.response);
    if (has(result, 'callbacks'))
      result['callbacks'] = this.each(result['callbacks'], `${at}/callbacks`, this.callback);
    return result;
  };

  readonly callback: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('callback', node, at, this.callback);
    if (has(result, '$ref')) return result;
    return this.each(result, at, this.pathItem);
  };

  readonly pathItem: Walk = (node, at) => {
    if (!isObject(node)) return node;
    const result = this.visited('pathItem', node, at, this.pathItem);
    if (has(result, 'parameters')) {
      result['parameters'] = this.eachOfList(
        result['parameters'],
        `${at}/parameters`,
        this.parameter,
      );
    }
    for (const method of OPERATION_METHODS) {
      if (has(result, method)) result[method] = this.operation(result[method], `${at}/${method}`);
    }
    return result;
  };
}

/**
 * `document` as LoadCraft stores it (`OpenAPIParser._parse_spec`: `_with_self_resolved`, then
 * `translate_31_constructs`, then `raw_spec`), or `unknown` when a rewrite needs what the plugin
 * cannot know. Every `openapi` label is translated: the backend has no version dispatch here.
 */
export function storedForm(document: Record<string, unknown>): StoredForm {
  // `_with_self_resolved` returns a document without `$self` unchanged; with one, its references
  // resolve against the retrieval URL of the upload, which the plugin does not know.
  if (has(document, '$self')) return { state: 'unknown', reason: 'docs_self_base' };
  try {
    const walk = new SchemaPositions(translateObject(securitySchemesOf(document)));
    return { state: 'known', document: walk.document(document) };
  } catch (error) {
    if (error instanceof Undecidable) return { state: 'unknown', reason: error.reason };
    throw error;
  }
}
