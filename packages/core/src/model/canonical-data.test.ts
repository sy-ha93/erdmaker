import { describe, expect, test } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { parseJson } from '../parse/json.js';
import { parseYaml } from '../parse/yaml.js';
import { type SchemaName, schemaValidator } from '../schema/ajv.js';
import { exampleFiles } from '../testing/example.js';
import { canonicalData } from './canonical-data.js';
import { loadModel } from './load.js';
import { serializeItem } from './serialize-item.js';
import type { Model } from './types.js';

/** The data `loadModel` reads back from the text of `file`. */
function readBack(file: string, schema: SchemaName, text: string): unknown {
  const parsed =
    schema === 'layout' ? parseJson(file, text) : parseYaml(file, text);
  expect(parsed.issues).toEqual([]);
  return parsed.value;
}

/** Whether `loadModel` keeps the item it reads from `text` at `file`, beside the example. */
async function loads(
  file: string,
  schema: SchemaName,
  text: string,
): Promise<boolean> {
  const files = exampleFiles();
  files[file] = text;
  const { model } = await loadModel(createMemoryFileSystem(files), '');
  const lists: Record<string, readonly { file: string }[]> = {
    entity: model.entities,
    relationship: model.relationships,
    subtype: model.subtypes,
    'subject-area': model.subjectAreas,
    layout: model.layouts,
  };
  let found = false;
  for (const item of lists[schema]!) if (item.file === file) found = true;
  return found;
}

const valid = (schema: SchemaName, data: unknown) =>
  schemaValidator(schema)(data) as boolean;

/** Every item of `model` with its schema: 29 in the example. */
function itemsOf(model: Model): [string, unknown, SchemaName][] {
  const items: [string, unknown, SchemaName][] = [];
  if (model.manifest) {
    items.push([model.manifest.file, model.manifest.data, 'model']);
  }
  const lists = [
    [model.dictionaries, 'dictionary'],
    [model.entities, 'entity'],
    [model.relationships, 'relationship'],
    [model.subtypes, 'subtype'],
    [model.subjectAreas, 'subject-area'],
    [model.layouts, 'layout'],
  ] as const;
  for (const [list, schema] of lists) {
    for (const { file, data } of list) items.push([file, data, schema]);
  }
  return items;
}

/**
 * Items of the five lists made here, with defaults, empty optional keys,
 * YAML 1.1 keywords, `-0`, `=`, and an `ext` key `__proto__` (made with
 * `JSON.parse`, which keeps it an own key). Some break the schema.
 */
const MADE: [string, SchemaName, string][] = [
  [
    'entities/gen_e.yaml',
    'entity',
    `{"id": "gen_e", "name": "yes", "definition": "NO", "scope": "both",
      "physical": {},
      "attributes": [
        {"id": "a", "name": "1:30", "nullable": true, "rolenamed": false,
         "scope": "both", "term": "=", "physical": {"name": "="},
         "default": -0,
         "type": {"scale": 2, "precision": 10, "base": "decimal"}},
        {"id": "b", "name": "y", "nullable": false, "rolenamed": true,
         "scope": "logical", "physical": {"types": {"oracle": "NUMBER", "mysql": "INT"}}}
      ],
      "keys": [{"id": "pk", "kind": "primary", "attributes": ["a"], "scope": "both"}],
      "ext": {"__proto__": {"x": -0}, "=": "1:30", "list": []}}`,
  ],
  [
    'entities/gen_keys.yaml',
    'entity',
    `{"id": "gen_keys", "name": "K", "attributes": [], "keys": []}`,
  ],
  [
    'entities/gen_bad.yaml',
    'entity',
    `{"id": "gen_bad", "name": "B", "attributes": [{"id": "a", "nullable": true}]}`,
  ],
  [
    'relationships/gen_r.yaml',
    'relationship',
    `{"id": "gen_r", "kind": "identifying", "parent": "a", "child": "b",
      "cardinality": {"parent": "one", "child": "zero-or-more"},
      "physical": {"name": "NO"}, "scope": "both"}`,
  ],
  [
    'relationships/gen_m.yaml',
    'relationship',
    `{"id": "gen_m", "kind": "many-to-many", "parent": "a", "child": "b",
      "cardinality": {"parent": "one"}}`,
  ],
  [
    'relationships/gen_x.yaml',
    'relationship',
    `{"id": "gen_x", "kind": "non-identifying", "parent": "a", "child": "b",
      "cardinality": {"child": "exactly"}}`,
  ],
  [
    'relationships/gen_c.yaml',
    'relationship',
    `{"id": "gen_c", "kind": "non-identifying", "parent": "a", "child": "b",
      "cardinality": {"count": 2, "child": "exactly", "parent": "zero-or-one"},
      "referentialIntegrity": {}, "ext": {"__proto__": "yes"}}`,
  ],
  [
    'subtypes/gen_s.yaml',
    'subtype',
    `{"id": "gen_s", "supertype": "a", "completeness": "incomplete",
      "exclusivity": "exclusive", "scope": "both",
      "members": [{"id": "m", "entity": "b", "discriminatorValue": -0},
                  {"id": "n", "entity": "c", "discriminatorValue": "yes"}]}`,
  ],
  [
    'subject-areas/gen_a.yaml',
    'subject-area',
    `{"id": "gen_a", "name": "=", "entities": ["z", "b", "a"], "order": -0}`,
  ],
  [
    'layouts/gen_l.json',
    'layout',
    `{"formatVersion": "0.1", "display": {"level": "entity"},
      "nodes": {"z": {"y": 1, "x": 2}, "a": {"x": 0, "y": 0, "color": "NO"}},
      "edges": {"r2": {}, "r1": {"waypoints": [{"x": 1, "y": 2}]}},
      "ext": {"__proto__": 1, "=": [-0]}}`,
  ],
  [
    'layouts/gen_bad.json',
    'layout',
    `{"formatVersion": "0.1", "nodes": {"a": {"x": "0", "y": 0}}}`,
  ],
];

describe('정규형 데이터', () => {
  test('each item of the example: the canonical data is the data its text reads back as, and the schema takes it', async () => {
    const { model } = await loadModel(
      createMemoryFileSystem(exampleFiles()),
      '',
    );
    const items = itemsOf(model);
    expect(items).toHaveLength(29);
    for (const [file, data, schema] of items) {
      const text = serializeItem(file, data, schema);
      const canonical = canonicalData(file, data, schema);
      expect(canonical, file).toEqual(readBack(file, schema, text));
      expect(valid(schema, canonical), file).toBe(true);
    }
  });

  test.each(MADE)(
    '%s: the canonical data is the data its text reads back as, and the schema answers as loadModel does',
    async (file, schema, json) => {
      const data: unknown = JSON.parse(json);
      const text = serializeItem(file, data, schema);
      const canonical = canonicalData(file, data, schema);
      const back = readBack(file, schema, text);
      expect(canonical).toEqual(back);
      expect(valid(schema, canonical)).toBe(await loads(file, schema, text));
    },
  );

  test('the canonical data keeps -0, keeps __proto__ an own key, and leaves out defaults and emptied keys', () => {
    const [, , entityJson] = MADE[0]!;
    const entity = canonicalData(
      'entities/gen_e.yaml',
      JSON.parse(entityJson),
      'entity',
    ) as Record<string, Record<string, unknown>>;
    expect(Object.keys(entity)).toEqual([
      'id',
      'name',
      'definition',
      'physical',
      'attributes',
      'keys',
      'ext',
    ]);
    const ext = entity.ext!;
    expect(Object.getPrototypeOf(ext)).toBe(Object.prototype);
    expect(Object.hasOwn(ext, '__proto__')).toBe(true);
    expect(Object.keys(ext)).toEqual(['__proto__', '=', 'list']);
    expect(Object.is((ext['__proto__'] as { x: number }).x, -0)).toBe(true);
    const [a, b] = entity.attributes as unknown as Record<string, unknown>[];
    expect(a).toEqual({
      id: 'a',
      name: '1:30',
      // F02 writes an attribute's `scope` even at its default: the default
      // sits behind the `$ref` (the written text has it too).
      scope: 'both',
      term: '=',
      type: { base: 'decimal', precision: 10, scale: 2 },
      default: -0,
      physical: { name: '=' },
    });
    expect(Object.hasOwn(a!, 'nullable')).toBe(false);
    expect(Object.hasOwn(a!, 'rolenamed')).toBe(false);
    expect(Object.is(a!.default, -0)).toBe(true);
    // The schema orders the type's keys; physical.types keeps its own order.
    expect(Object.keys(a!.type as object)).toEqual([
      'base',
      'precision',
      'scale',
    ]);
    expect(Object.keys((b!.physical as { types: object }).types)).toEqual([
      'oracle',
      'mysql',
    ]);
    expect(entity.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['a'] },
    ]);
  });

  test('a many-to-many with cardinality { parent: one } breaks the schema in memory and keeps it canonically', async () => {
    const [file, schema, json] = MADE[4]!;
    const data: unknown = JSON.parse(json);
    expect(valid(schema, data)).toBe(false);
    const canonical = canonicalData(file, data, schema);
    expect(canonical).toEqual({
      id: 'gen_m',
      kind: 'many-to-many',
      parent: 'a',
      child: 'b',
    });
    expect(valid(schema, canonical)).toBe(true);
    expect(await loads(file, schema, serializeItem(file, data, schema))).toBe(
      true,
    );
  });

  test('items that break the schema canonically are refused by loadModel too', async () => {
    for (const at of [2, 5, 10]) {
      const [file, schema, json] = MADE[at]!;
      const data: unknown = JSON.parse(json);
      const canonical = canonicalData(file, data, schema);
      expect(valid(schema, canonical), file).toBe(false);
      expect(
        await loads(file, schema, serializeItem(file, data, schema)),
        file,
      ).toBe(false);
    }
  });
});
