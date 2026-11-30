import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createEditor } from '../command/editor.js';
import { writeChanges } from '../command/write-changes.js';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Model } from '../model/types.js';
import { writeModel } from '../model/write.js';
import { adapterFiles } from '../testing/editing.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { importDdl } from './import.js';
import type { DdlImportDialect } from './types.js';

/**
 * AC-13 (FR-11 "F04와의 맞음", decision 5): an imported model without
 * foreign-key-type, foreign-key-mixed-nullability and foreign key cycles is
 * already what F04's reconciliation makes it.
 */

const both: DdlImportDialect[] = ['postgresql', 'mysql'];

const golden = (dialect: DdlImportDialect): string =>
  readFileSync(
    new URL(`../ddl/golden/shop.${dialect}.sql`, import.meta.url),
    'utf8',
  );

const imported = (text: string, dialect: DdlImportDialect): Model => {
  const result = importDdl(text, dialect, { modelId: 'shop' });
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  return result.model!;
};

/** `resync` on every relationship in turn: each accepted. */
function resyncAll(model: Model) {
  const editor = createEditor(model);
  for (const { data } of model.relationships) {
    const result = editor.execute({
      type: 'relationship.update',
      id: data.id,
      resync: true,
    });
    expect(result.ok ? 'ok' : result.message).toBe('ok');
  }
  return editor;
}

const attributeOf = (model: Model, entity: string, attribute: string) =>
  model.entities
    .find((e) => e.data.id === entity)!
    .data.attributes.find((a) => a.id === attribute)!;

describe('편집기와의 맞음', () => {
  test.each(both)(
    '%s: resync on every relationship of the golden DDL changes no file',
    (dialect) => {
      const model = imported(golden(dialect), dialect);
      expect(model.relationships).toHaveLength(12);
      const editor = resyncAll(model);
      expect(serializeModel(editor.model as Model)).toEqual(
        serializeModel(model),
      );
    },
  );

  test.each([
    ['postgresql', 1],
    ['mysql', 2],
  ] as const)(
    '%s with %i schema(s): resync on every relationship of the synthetic schema changes no file',
    (dialect, schemas) => {
      const text = syntheticDdl(
        syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES, schemas),
        dialect,
      );
      const result = importDdl(text, dialect);
      // The condition of FR-11: no foreign-key-type, no mixed nullability.
      expect(result.issues).toEqual([]);
      const model = result.model!;
      expect(model.relationships.length).toBeGreaterThanOrEqual(400);
      const editor = resyncAll(model);
      expect(serializeModel(editor.model as Model)).toEqual(
        serializeModel(model),
      );
    },
  );

  test.each(both)(
    '%s: entity.update then writeChanges writes the one entity file',
    async (dialect) => {
      const model = imported(golden(dialect), dialect);
      const fs = createMemoryFileSystem();
      await writeModel(fs, model);
      const before = await adapterFiles(fs);
      const loaded = (await loadModel(fs, '')).model as Model;
      const editor = createEditor(loaded);
      const result = editor.execute({
        type: 'entity.update',
        id: 'orders',
        set: { definition: '주문 한 건' },
      });
      expect(result.ok).toBe(true);
      const saved = await writeChanges(fs, loaded, editor.model);
      expect(saved).toEqual({ written: ['entities/orders.yaml'], removed: [] });
      const after = await adapterFiles(fs);
      const changed = [...after.keys()].filter(
        (file) => after.get(file) !== before.get(file),
      );
      expect(changed).toEqual(['entities/orders.yaml']);
      expect([...after.keys()]).toEqual([...before.keys()]);
      expect(before.size).toBe(25);
    },
  );

  test('postgresql: after resync the child of foreign-key-type loses its physical.types', () => {
    const result = importDdl(
      'CREATE TABLE p (id varchar(10) PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, pid varchar(20) REFERENCES p (id));',
      'postgresql',
    );
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'foreign-key-type',
    ]);
    const model = result.model!;
    expect(attributeOf(model, 'c', 'pid').physical?.types).toEqual({
      postgresql: 'varchar(20)',
    });
    const editor = resyncAll(model);
    const pid = attributeOf(editor.model as Model, 'c', 'pid');
    expect(pid.physical?.types).toBeUndefined();
    expect(pid.type).toEqual(attributeOf(model, 'p', 'id').type);
  });

  test('mysql: after resync the child of foreign-key-type loses its physical.types', () => {
    const result = importDdl(
      'CREATE TABLE p (id varchar(10) PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, pid varchar(20), FOREIGN KEY (pid) REFERENCES p (id));',
      'mysql',
    );
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'foreign-key-type',
    ]);
    const editor = resyncAll(result.model!);
    expect(
      attributeOf(editor.model as Model, 'c', 'pid').physical?.types,
    ).toBeUndefined();
  });

  test.each(both)(
    '%s: two tables that reference each other with the same type text are not changed by resync',
    (dialect) => {
      const result = importDdl(
        'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id int PRIMARY KEY); ALTER TABLE a ADD FOREIGN KEY (id) REFERENCES b (id); ALTER TABLE b ADD FOREIGN KEY (id) REFERENCES a (id);',
        dialect,
      );
      expect(result.issues).toEqual([]);
      const model = result.model!;
      expect(model.relationships).toHaveLength(2);
      const editor = resyncAll(model);
      expect(serializeModel(editor.model as Model)).toEqual(
        serializeModel(model),
      );
    },
  );

  test('postgresql: a column referencing a bigserial parent and a bigint parent is refused by resync with validation', () => {
    const result = importDdl(
      'CREATE TABLE a (id bigserial PRIMARY KEY); CREATE TABLE b (id bigint PRIMARY KEY); CREATE TABLE c (x bigint, FOREIGN KEY (x) REFERENCES a (id), FOREIGN KEY (x) REFERENCES b (id));',
      'postgresql',
    );
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'foreign-key-type',
    ]);
    const model = result.model!;
    expect(model.relationships).toHaveLength(2);
    const editor = createEditor(model);
    for (const { data } of model.relationships) {
      const refused = editor.execute({
        type: 'relationship.update',
        id: data.id,
        resync: true,
      });
      expect(refused.ok ? 'ok' : refused.code).toBe('validation');
    }
  });
});
