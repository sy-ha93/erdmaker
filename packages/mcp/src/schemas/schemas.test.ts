import { readFileSync } from 'node:fs';
import { commandSchemas } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { COMMON_DEFS } from './common.js';
import { expandRefs } from './expand.js';
import { TOOL_NAMES, toolInputSchemas, type ToolName } from './tools.js';

type Json = Record<string, unknown>;

/** The format's common schema, read from the repository (not from the server's copy). */
const COMMON_FILE = JSON.parse(
  readFileSync(
    new URL('../../../../format/v0/schema/common.schema.json', import.meta.url),
    'utf8',
  ),
) as { $defs: Record<string, unknown> };

const COMMON_URN = 'urn:erdmaker:format:0.1:common#/$defs/';

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The test's own `$ref` expansion, written apart from the server's: every
 * `{ $ref }` to a common definition becomes a fresh copy of that definition.
 */
function expand(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(expand);
  if (!isObject(value)) return value;
  const ref = value.$ref;
  if (typeof ref === 'string') {
    const name = ref.startsWith(COMMON_URN)
      ? ref.slice(COMMON_URN.length)
      : ref.startsWith('#/$defs/')
        ? ref.slice('#/$defs/'.length)
        : undefined;
    if (name === undefined || !Object.hasOwn(COMMON_FILE.$defs, name)) {
      throw new Error(`test: unknown $ref ${ref}`);
    }
    const rest = { ...value };
    delete rest.$ref;
    return {
      ...(expand(COMMON_FILE.$defs[name]) as Json),
      ...(expand(rest) as Json),
    };
  }
  const copy: Json = {};
  for (const [key, sub] of Object.entries(value)) copy[key] = expand(sub);
  return copy;
}

/**
 * A copy without the `description` keyword at any depth. The names inside
 * `properties` are field names, not keywords, so a field named
 * `description` stays.
 */
function withoutDescriptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutDescriptions);
  if (!isObject(value)) return value;
  const copy: Json = {};
  for (const [key, sub] of Object.entries(value)) {
    if (key === 'description') continue;
    if (key === 'properties' && isObject(sub)) {
      copy[key] = Object.fromEntries(
        Object.entries(sub).map(([name, field]) => [
          name,
          withoutDescriptions(field),
        ]),
      );
    } else {
      copy[key] = withoutDescriptions(sub);
    }
  }
  return copy;
}

/** Every key used anywhere in `value`. */
function allKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) allKeys(item, keys);
  } else if (isObject(value)) {
    for (const [key, sub] of Object.entries(value)) {
      keys.add(key);
      allKeys(sub, keys);
    }
  }
  return keys;
}

/** `schema` without the named fields in `properties` and `required`. */
function withoutFields(schema: unknown, names: readonly string[]): Json {
  const copy = structuredClone(schema) as Json;
  const properties = copy.properties as Json;
  for (const name of names) delete properties[name];
  if (Array.isArray(copy.required)) {
    copy.required = copy.required.filter(
      (name: unknown) => !names.includes(name as string),
    );
  }
  return copy;
}

const tools = toolInputSchemas();
const schemaOf = (tool: ToolName) => tools[tool] as Json;
const fieldOf = (tool: ToolName, field: string) =>
  withoutDescriptions((schemaOf(tool).properties as Json)[field]);

const ENVELOPE = ['model', 'changeset'];
const EDIT_ENVELOPE = [...ENVELOPE, 'newChangeset', 'title', 'description'];
const EDIT_TOOLS: ToolName[] = [
  'create_entity',
  'add_attribute',
  'create_relationship',
  'rename',
  'update_entity',
  'update_attribute',
  'update_relationship',
  'create_key',
  'update_key',
  'create_subject_area',
  'update_subject_area',
  'create_subtype',
  'update_subtype',
  'create_word',
  'update_word',
  'create_term',
  'update_term',
  'create_domain',
  'update_domain',
  'delete_object',
];

const ID_FIELD = withoutDescriptions(COMMON_FILE.$defs.id);
const PAGE = (max: number, byDefault: number) => ({
  limit: { type: 'integer', minimum: 1, maximum: max, default: byDefault },
  cursor: { type: 'string' },
});

describe('AC-03 코어만 부르는 것: 스키마 동기화 (FR-13의 4)', () => {
  test('the tools of appendix A, in its order', () => {
    expect(TOOL_NAMES).toEqual([
      'list_entities',
      'get_entity',
      'search_model',
      'get_subject_area',
      'lookup_term',
      'create_entity',
      'add_attribute',
      'create_relationship',
      'rename',
      'update_entity',
      'update_attribute',
      'update_relationship',
      'create_key',
      'update_key',
      'create_subject_area',
      'update_subject_area',
      'create_subtype',
      'update_subtype',
      'create_word',
      'update_word',
      'create_term',
      'update_term',
      'create_domain',
      'update_domain',
      'delete_object',
      'apply_changeset',
      'validate_model',
      'check_naming',
      'generate_ddl',
    ]);
    expect(Object.keys(tools)).toEqual(TOOL_NAMES);
  });

  test('the common definitions equal the $defs of common.schema.json, key set included', () => {
    expect(Object.keys(COMMON_DEFS).sort()).toEqual(
      Object.keys(COMMON_FILE.$defs).sort(),
    );
    expect(COMMON_DEFS).toStrictEqual(COMMON_FILE.$defs);
  });

  test.each(TOOL_NAMES)('%s: an object of known keys only', (tool) => {
    expect(schemaOf(tool).type).toBe('object');
    expect(schemaOf(tool).additionalProperties).toBe(false);
  });

  test.each(TOOL_NAMES)('%s: no $ref and no $defs anywhere', (tool) => {
    const keys = allKeys(schemaOf(tool));
    expect(keys.has('$ref')).toBe(false);
    expect(keys.has('$defs')).toBe(false);
  });

  test('create_entity without the envelope and attributes is entity.create without type', () => {
    expect(
      withoutDescriptions(
        withoutFields(schemaOf('create_entity'), [
          ...EDIT_ENVELOPE,
          'attributes',
        ]),
      ),
    ).toStrictEqual(
      withoutDescriptions(
        withoutFields(expand(commandSchemas['entity.create']), ['type']),
      ),
    );
  });

  test('create_entity attributes.items without primaryKey is attribute.create without type, entity and before', () => {
    const attributes = (schemaOf('create_entity').properties as Json)
      .attributes as Json;
    expect(
      withoutDescriptions(withoutFields(attributes.items, ['primaryKey'])),
    ).toStrictEqual(
      withoutDescriptions(
        withoutFields(expand(commandSchemas['attribute.create']), [
          'type',
          'entity',
          'before',
        ]),
      ),
    );
  });

  test('add_attribute without the envelope and primaryKey is attribute.create without type', () => {
    expect(
      withoutDescriptions(
        withoutFields(schemaOf('add_attribute'), [
          ...EDIT_ENVELOPE,
          'primaryKey',
        ]),
      ),
    ).toStrictEqual(
      withoutDescriptions(
        withoutFields(expand(commandSchemas['attribute.create']), ['type']),
      ),
    );
  });

  test('create_relationship without the envelope is relationship.create without type', () => {
    expect(
      withoutDescriptions(
        withoutFields(schemaOf('create_relationship'), EDIT_ENVELOPE),
      ),
    ).toStrictEqual(
      withoutDescriptions(
        withoutFields(expand(commandSchemas['relationship.create']), ['type']),
      ),
    );
  });

  test('the conditions outside properties come through (not, allOf)', () => {
    expect(schemaOf('add_attribute').not).toEqual({
      required: ['domain', 'dataType'],
    });
    const attributes = (schemaOf('create_entity').properties as Json)
      .attributes as Json;
    expect((attributes.items as Json).not).toEqual({
      required: ['domain', 'dataType'],
    });
    expect(Array.isArray(schemaOf('create_relationship').allOf)).toBe(true);
  });

  test('the extra fields of the edit tools (appendix A.2)', () => {
    const attributes = fieldOf('create_entity', 'attributes') as Json;
    expect({ ...attributes, items: undefined }).toEqual({
      type: 'array',
      minItems: 1,
      maxItems: 200,
    });
    expect(((attributes.items as Json).properties as Json).primaryKey).toEqual({
      type: 'boolean',
    });
    expect(fieldOf('add_attribute', 'primaryKey')).toEqual({
      type: 'boolean',
    });
  });

  test.each(TOOL_NAMES)('%s: model and changeset (appendix A.0)', (tool) => {
    expect(fieldOf(tool, 'model')).toEqual({
      type: 'string',
      minLength: 1,
      maxLength: 4096,
    });
    expect(fieldOf(tool, 'changeset')).toEqual(ID_FIELD);
  });

  test.each(TOOL_NAMES)(
    '%s: newChangeset, title and description on the edit tools only',
    (tool) => {
      const names = Object.keys(schemaOf(tool).properties as Json);
      const edit = EDIT_TOOLS.includes(tool);
      for (const name of ['newChangeset', 'title', 'description']) {
        expect(names.includes(name)).toBe(edit);
      }
      if (edit) {
        expect(fieldOf(tool, 'newChangeset')).toEqual({ type: 'boolean' });
        expect(fieldOf(tool, 'title')).toEqual({
          type: 'string',
          minLength: 1,
          maxLength: 200,
        });
        expect(fieldOf(tool, 'description')).toEqual({
          type: 'string',
          minLength: 1,
          maxLength: 2000,
        });
      }
    },
  );

  test('the read tools (appendix A.1)', () => {
    const read = (tool: ToolName) =>
      withoutDescriptions(withoutFields(schemaOf(tool), ENVELOPE));
    expect(read('list_entities')).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { subjectArea: ID_FIELD, ...PAGE(500, 100) },
    });
    expect(read('get_entity')).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['entity'],
      properties: { entity: ID_FIELD },
    });
    expect(read('search_model')).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200 },
        kinds: {
          type: 'array',
          minItems: 1,
          uniqueItems: true,
          items: {
            type: 'string',
            enum: [
              'entity',
              'attribute',
              'relationship',
              'subjectArea',
              'word',
              'term',
              'domain',
            ],
          },
        },
        ...PAGE(200, 50),
      },
    });
    expect(read('get_subject_area')).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: { subjectArea: ID_FIELD, ...PAGE(500, 100) },
    });
    expect(read('lookup_term')).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['name'],
      properties: {
        name: { type: 'string', maxLength: 1000 },
        term: ID_FIELD,
      },
    });
  });

  test('rename (appendix A.2)', () => {
    expect(
      withoutDescriptions(withoutFields(schemaOf('rename'), EDIT_ENVELOPE)),
    ).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'id'],
      properties: {
        kind: {
          enum: ['entity', 'attribute', 'key', 'relationship', 'subjectArea'],
        },
        id: ID_FIELD,
        entity: ID_FIELD,
        name: { type: 'string' },
        physicalName: { type: 'string', minLength: 1 },
      },
    });
  });

  test('apply_changeset takes model and changeset only (appendix A.3)', () => {
    expect(Object.keys(schemaOf('apply_changeset').properties as Json)).toEqual(
      ENVELOPE,
    );
    expect(schemaOf('apply_changeset').required).toBeUndefined();
  });

  test('the check and generate tools (appendix A.4)', () => {
    const check = (tool: ToolName) =>
      withoutDescriptions(withoutFields(schemaOf(tool), ENVELOPE));
    expect(check('validate_model')).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: PAGE(500, 100),
    });
    expect(check('check_naming')).toEqual({
      type: 'object',
      additionalProperties: false,
      properties: {
        kinds: {
          type: 'array',
          minItems: 1,
          uniqueItems: true,
          items: {
            type: 'string',
            enum: [
              'unknown-word',
              'term',
              'abbreviation',
              'domain',
              'unassessable',
            ],
          },
        },
        ...PAGE(500, 100),
      },
    });
    expect(check('generate_ddl')).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['dialect'],
      properties: {
        dialect: { enum: ['mysql', 'postgresql'] },
        startLine: { type: 'integer', minimum: 1, default: 1 },
        maxLines: { type: 'integer', minimum: 1, maximum: 2000, default: 500 },
      },
    });
  });

  test('every uniqueItems list has typed items, which Ajv compares by hash (plan 2.23)', () => {
    let holders = 0;
    for (const tool of TOOL_NAMES) {
      const walk = (value: unknown, path: string) => {
        if (Array.isArray(value)) {
          value.forEach((item, i) => walk(item, `${path}/${i}`));
        } else if (isObject(value)) {
          if (value.uniqueItems !== undefined) {
            holders += 1;
            expect((value.items as Json).type, `${tool}${path}`).toBe('string');
          }
          for (const [key, sub] of Object.entries(value)) {
            walk(sub, `${path}/${key}`);
          }
        }
      };
      walk(schemaOf(tool), '');
    }
    expect(holders).toBeGreaterThan(20);
  });

  /** The tools that are one core command (appendix A.5), and the fields they add to it. */
  const OF_COMMAND: readonly [
    ToolName,
    keyof typeof commandSchemas,
    readonly string[],
  ][] = [
    ['update_entity', 'entity.update', []],
    ['update_attribute', 'attribute.update', ['primaryKey', 'before']],
    ['update_relationship', 'relationship.update', []],
    ['create_key', 'key.create', []],
    ['update_key', 'key.update', []],
    ['create_subject_area', 'subjectArea.create', []],
    [
      'update_subject_area',
      'subjectArea.update',
      ['addEntities', 'removeEntities'],
    ],
    ['create_subtype', 'subtype.create', []],
    ['update_subtype', 'subtype.update', ['addMembers', 'removeMembers']],
    ['create_word', 'word.create', []],
    ['update_word', 'word.update', []],
    ['create_term', 'term.create', []],
    ['update_term', 'term.update', []],
    ['create_domain', 'domain.create', []],
    ['update_domain', 'domain.update', []],
  ];

  test.each(OF_COMMAND)(
    '%s without the envelope and its own fields is %s without type',
    (tool, command, own) => {
      const want = withoutDescriptions(
        withoutFields(expand(commandSchemas[command]), ['type']),
      ) as { properties: Json };
      // The one difference: the names of `unset` are typed (plan 2.23).
      const unset = want.properties.unset as { items: Json } | undefined;
      if (unset !== undefined) unset.items.type = 'string';
      expect(
        withoutDescriptions(
          withoutFields(schemaOf(tool), [...EDIT_ENVELOPE, ...own]),
        ),
      ).toStrictEqual(want);
    },
  );

  test('every field of a set has an English description', () => {
    for (const [tool] of OF_COMMAND) {
      const set = (schemaOf(tool).properties as Json).set as Json | undefined;
      for (const [name, field] of Object.entries(
        (set?.properties ?? {}) as Json,
      )) {
        expect((field as Json).description, `${tool} set.${name}`).toMatch(
          /^[\x20-\x7e]+$/,
        );
      }
    }
  });

  test('delete_object (appendix A.5)', () => {
    expect(
      withoutDescriptions(
        withoutFields(schemaOf('delete_object'), EDIT_ENVELOPE),
      ),
    ).toEqual({
      type: 'object',
      additionalProperties: false,
      required: ['kind', 'id'],
      properties: {
        kind: {
          enum: [
            'entity',
            'attribute',
            'key',
            'relationship',
            'subjectArea',
            'subtype',
            'word',
            'term',
            'domain',
          ],
        },
        id: ID_FIELD,
        entity: ID_FIELD,
      },
    });
  });

  test('every field of every tool has an English description', () => {
    const missing: string[] = [];
    for (const tool of TOOL_NAMES) {
      for (const [name, field] of Object.entries(
        schemaOf(tool).properties as Json,
      )) {
        const text = (field as Json).description;
        if (typeof text !== 'string' || !/^[\x20-\x7e]+$/.test(text)) {
          missing.push(`${tool}.${name}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('made once and frozen all the way down', () => {
    expect(toolInputSchemas()).toBe(tools);
    const pending: unknown[] = [tools];
    let objects = 0;
    while (pending.length > 0) {
      const next = pending.pop();
      if (typeof next !== 'object' || next === null) continue;
      objects += 1;
      expect(Object.isFrozen(next)).toBe(true);
      pending.push(...Object.values(next));
    }
    expect(objects).toBeGreaterThan(100);
  });

  test('the published schemas are JSON values (a JSON round trip keeps them)', () => {
    for (const tool of TOOL_NAMES) {
      expect(JSON.parse(JSON.stringify(schemaOf(tool)))).toStrictEqual(
        schemaOf(tool),
      );
    }
  });
});

describe('kinds의 항목 (2단계 리뷰)', () => {
  test.each(['search_model', 'check_naming'] as const)(
    '%s: the published kinds items are typed strings',
    (tool) => {
      const kinds = (
        toolInputSchemas()[tool] as {
          properties: { kinds: { items: { type: unknown } } };
        }
      ).properties.kinds;
      expect(kinds.items.type).toBe('string');
    },
  );
});

describe('expandRefs (2단계 리뷰)', () => {
  test('an unknown $ref throws', () => {
    expect(() => expandRefs({ $ref: '#/$defs/nope' })).toThrow(
      'Unknown $ref #/$defs/nope',
    );
    expect(() => expandRefs({ $ref: 'other.json#/x' })).toThrow(
      'Unknown $ref other.json#/x',
    );
  });

  test('a $ref inside an allOf list is expanded', () => {
    expect(
      expandRefs({
        allOf: [{ $ref: 'urn:erdmaker:format:0.1:common#/$defs/scope' }],
      }),
    ).toEqual({ allOf: [COMMON_DEFS.scope] });
  });
});
