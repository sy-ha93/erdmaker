import { describe, expect, test } from 'vitest';
import { createEditor } from '../command/editor.js';
import type { DdlImportDialect } from '../ddl-import/types.js';
import { importDdl } from '../ddl-import/import.js';
import type { ReadonlyModel } from '../model/types.js';
import { cachedExampleFiles, loadFiles } from '../testing/editing.js';
import { versions } from '../testing/ddl-alter/cases.js';
import { ddlAlter } from './alter.js';

/** `docs/specs/ddl-alter.md`. The real databases are in `testing/ddl-alter/alter.dbtest.ts`. */

const both: DdlImportDialect[] = ['postgresql', 'mysql'];

const imported = (text: string, dialect: DdlImportDialect = 'postgresql') => {
  const { model, issues } = importDdl(text, dialect, { subjectAreas: false });
  if (!model) throw new Error(JSON.stringify(issues));
  return model as ReadonlyModel;
};

const changed = (model: ReadonlyModel, ...commands: unknown[]) => {
  const result = createEditor(model).execute({ type: 'batch', commands });
  if (!result.ok) throw new Error(result.message);
  return result.model;
};

/** The statements and warnings, without the head and the lines around. */
const body = (text: string) =>
  text
    .slice(text.indexOf('\n\n') + 2)
    .split('\n')
    // The names of BASE are their logical names too, which makes comments.
    .filter(
      (line) =>
        !/^COMMENT ON|^ {2}(MODIFY COLUMN .*COMMENT|COMMENT =)/.test(line),
    )
    .filter((line) => !/^(BEGIN;|COMMIT;|-- MySQL commits.*|)$/.test(line));

const BASE = `
  CREATE TABLE customer (customer_id integer NOT NULL, grade varchar(10), CONSTRAINT customer_pk PRIMARY KEY (customer_id));
  CREATE TABLE orders (order_id integer NOT NULL, customer_id integer NOT NULL, memo varchar(100), CONSTRAINT orders_pk PRIMARY KEY (order_id));
  CREATE INDEX orders_ix1 ON orders (memo);
  ALTER TABLE orders ADD CONSTRAINT orders_fk1 FOREIGN KEY (customer_id) REFERENCES customer (customer_id);
`;
const at = { entity: 'orders', id: 'memo' };

describe('ddlAlter', () => {
  test.each(both)(
    '%s: the same model has nothing to change',
    async (dialect) => {
      const model = await loadFiles(cachedExampleFiles());
      const draft = ddlAlter(model, model, dialect);
      expect(draft).toMatchObject({
        statements: 0,
        commented: 0,
        warnings: [],
      });
      expect(body(draft.text)).toEqual(['-- Nothing to change.']);
    },
  );

  test.each(both)('%s: the same input gives the same text', (dialect) => {
    const { before, after } = versions(dialect, 5);
    const { text, statements } = ddlAlter(before, after, dialect);
    expect(statements).toBeGreaterThan(5);
    expect(ddlAlter(before, after, dialect).text).toBe(text);
  });

  test('a name changed in the model is a RENAME', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      { type: 'attribute.update', ...at, set: { physical: { name: 'note' } } },
      {
        type: 'entity.update',
        id: 'orders',
        set: { physical: { name: 'purchase' } },
      },
    );
    expect(body(ddlAlter(before, after, 'postgresql').text)).toEqual([
      'ALTER TABLE "orders" RENAME TO "purchase";',
      'ALTER TABLE "purchase" RENAME COLUMN "memo" TO "note";',
      // Names the model makes of the table's name follow it.
      'ALTER INDEX "orders_ix1" RENAME TO "purchase_ix1";',
      'ALTER TABLE "purchase" RENAME CONSTRAINT "orders_pk" TO "purchase_pk";',
      'ALTER TABLE "purchase" RENAME CONSTRAINT "orders_fk1" TO "purchase_fk1";',
    ]);
    expect(body(ddlAlter(before, after, 'mysql').text)).toEqual(
      expect.arrayContaining([
        'RENAME TABLE `orders` TO `purchase`;',
        'ALTER TABLE `purchase` RENAME COLUMN `memo` TO `note`;',
      ]),
    );
  });

  test('two columns that change names go through a passing one', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      { type: 'attribute.update', ...at, set: { physical: { name: 'x' } } },
      {
        type: 'attribute.update',
        entity: 'orders',
        id: 'order_id',
        set: { physical: { name: 'memo' } },
      },
      {
        type: 'attribute.update',
        ...at,
        set: { physical: { name: 'order_id' } },
      },
    );
    const { text, warnings } = ddlAlter(before, after, 'postgresql');
    expect(body(text)).toHaveLength(3);
    expect(warnings).toEqual([]);
    expect(text).toContain('erdmaker_tmp_');
  });

  test('a removed column whose name another takes is set aside, not lost', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      { type: 'attribute.delete', ...at },
      {
        type: 'attribute.update',
        entity: 'orders',
        id: 'order_id',
        set: { physical: { name: 'memo' } },
      },
    );
    const draft = ddlAlter(before, after, 'postgresql');
    expect(draft.warnings.map(({ code }) => code)).toEqual([
      'name-in-use',
      'drop-column',
    ]);
    expect(
      body(draft.text).filter((line) => !line.includes('warning')),
    ).toEqual([
      'DROP INDEX "orders_ix1";',
      'ALTER TABLE "orders" RENAME COLUMN "memo" TO "memo_old";',
      'ALTER TABLE "orders" RENAME COLUMN "order_id" TO "memo";',
      '-- ALTER TABLE "orders" DROP COLUMN "memo_old";',
    ]);
  });

  test('a DROP of a table or a column is a comment', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      { type: 'attribute.delete', ...at },
      { type: 'entity.delete', id: 'customer' },
    );
    const draft = ddlAlter(before, after, 'postgresql');
    expect(draft).toMatchObject({ statements: 2, commented: 3 });
    expect(draft.warnings.map(({ code }) => code)).toEqual([
      'drop-column',
      'kept-not-null',
      'drop-column',
      'drop-table',
    ]);
    // Nothing but comments loses data.
    const live = body(draft.text).filter((line) => !line.startsWith('--'));
    expect(live).toEqual([
      'ALTER TABLE "orders" DROP CONSTRAINT "orders_fk1";',
      'DROP INDEX "orders_ix1";',
    ]);
    expect(draft.text).toContain('\n-- DROP TABLE "customer";\n');
  });

  test('a table made again under its name is the same table', () => {
    const before = imported(BASE);
    const other = imported(BASE);
    const after = {
      ...other,
      entities: other.entities.map((item) =>
        item.data.id === 'orders'
          ? {
              ...item,
              data: {
                ...item.data,
                id: 'orders_2',
                physical: { name: 'orders' },
              },
            }
          : item,
      ),
      relationships: other.relationships.map((item) => ({
        ...item,
        data: { ...item.data, child: 'orders_2' },
      })),
      layouts: [],
    } as ReadonlyModel;
    expect(ddlAlter(before, after, 'postgresql')).toMatchObject({
      statements: 0,
      commented: 0,
    });
  });

  test('what may fail on the data is warned of', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      {
        type: 'attribute.update',
        ...at,
        set: { type: { base: 'string', length: 50 }, nullable: false },
        unset: ['physical.types'],
      },
      {
        type: 'attribute.create',
        entity: 'orders',
        name: 'qty',
        nullable: false,
        dataType: { base: 'integer' },
        physical: { name: 'qty' },
      },
      {
        type: 'key.create',
        entity: 'customer',
        kind: 'alternate',
        attributes: ['grade'],
        physical: { name: 'customer_uk1' },
      },
      {
        type: 'relationship.create',
        kind: 'non-identifying',
        parent: 'customer',
        child: 'customer',
        rolenames: {
          customer_id: { name: 'boss', physical: { name: 'boss_id' } },
        },
      },
    );
    const { warnings, text } = ddlAlter(before, after, 'postgresql');
    expect(warnings.map(({ code, name }) => `${code} ${name}`)).toEqual(
      expect.arrayContaining([
        'length-reduced memo',
        'set-not-null memo',
        'add-not-null qty',
        'add-unique customer_uk1',
      ]),
    );
    expect(warnings.some(({ code }) => code === 'add-foreign-key')).toBe(true);
    for (const { message } of warnings) {
      expect(text).toContain(`-- warning: ${message}\n`);
    }
  });

  test.each([
    ['varchar(100)', 'varchar(200)', []],
    ['varchar(100)', 'text', []],
    ['integer', 'bigint', []],
    ['numeric(10,2)', 'numeric(12,2)', []],
    ['numeric(10,2)', 'numeric(10,4)', ['length-reduced']],
    ['bigint', 'integer', ['length-reduced']],
    ['text', 'varchar(10)', ['length-reduced']],
    ['varchar(10)', 'date', ['type-changed']],
    ['numeric(10,2)', 'integer', ['values-cut']],
    ['numeric(10,0)', 'bigint', ['type-changed']],
    ['double precision', 'numeric(10,2)', ['values-cut']],
    ['timestamp', 'date', ['values-cut']],
    ['timestamp', 'timestamptz', ['time-zone']],
    ['timestamp with time zone', 'timestamp', ['time-zone']],
    ['timestamp(3)', 'timestamp(6)', []],
    ['double precision', 'real', ['values-cut']],
    ['bigint', 'real', ['values-cut']],
    ['bit(8)', 'bit(16)', ['zeros-added']],
    ['bit(8)', 'bit(4)', ['length-reduced']],
    ['integer', 'serial', ['auto-increment', 'set-not-null']],
  ])('%s to %s', (from, to, codes) => {
    const of = (type: string) =>
      imported(`CREATE TABLE t (id integer PRIMARY KEY, a ${type});`);
    expect(
      ddlAlter(of(from), of(to), 'postgresql').warnings.map(({ code }) => code),
    ).toEqual(codes);
  });

  test.each([
    ['int unsigned', 'bigint unsigned', []],
    ['bigint unsigned', 'int unsigned', ['length-reduced']],
    ['int', 'int unsigned', ['type-changed']],
    ['datetime', 'timestamp', ['time-zone']],
    ['bit(1)', 'bit(8)', []],
    ['double', 'float', ['values-cut']],
  ])('MySQL: %s to %s', (from, to, codes) => {
    const of = (type: string) =>
      importDdl(`CREATE TABLE t (a ${type} NULL);`, 'mysql', {
        subjectAreas: false,
      }).model!;
    expect(
      ddlAlter(of(from), of(to), 'mysql').warnings.map(({ code }) => code),
    ).toEqual(codes);
  });

  test('a datetime that no timestamp of MySQL holds is told', () => {
    const of = (type: string) =>
      importDdl(`CREATE TABLE t (a ${type} NULL);`, 'mysql', {
        subjectAreas: false,
      }).model!;
    const told = (from: string, to: string) =>
      ddlAlter(of(from), of(to), 'mysql').warnings[0]!.message;
    expect(told('datetime', 'timestamp')).toContain('1970 to 2038');
    expect(told('timestamp', 'datetime')).not.toContain('1970');
  });

  test.each(['int unsigned', 'bigint unsigned zerofill', 'int'])(
    'MySQL rounds a decimal into %s',
    (to) => {
      const of = (type: string) =>
        importDdl(`CREATE TABLE t (a ${type});`, 'mysql', {
          subjectAreas: false,
        }).model!;
      expect(
        ddlAlter(of('decimal(10,2)'), of(to), 'mysql').warnings,
      ).toMatchObject([{ code: 'values-cut' }]);
    },
  );

  test('a foreign key goes and comes back around a type it stands on', () => {
    const before = imported(BASE);
    const after = imported(
      BASE.replaceAll('customer_id integer', 'customer_id bigint'),
    );
    const { text, warnings } = ddlAlter(before, after, 'postgresql');
    expect(warnings).toEqual([]);
    const lines = body(text);
    expect(lines[0]).toBe('ALTER TABLE "orders" DROP CONSTRAINT "orders_fk1";');
    expect(lines.slice(-3)[0]).toBe('ALTER TABLE "orders"');
    expect(lines).toHaveLength(6);
  });

  test('a schema or a type the database has not is told', () => {
    const before = imported(BASE);
    const after = changed(before, {
      type: 'entity.update',
      id: 'orders',
      set: { physical: { name: 'orders', schema: 'sales' } },
    });
    const { warnings, text } = ddlAlter(before, after, 'postgresql');
    expect(warnings).toMatchObject([{ code: 'prerequisite', name: 'sales' }]);
    expect(text).toContain('ALTER TABLE "orders" SET SCHEMA "sales";');
  });

  test('a side with an error has no draft', () => {
    const before = imported(BASE);
    const after = changed(before, {
      type: 'attribute.create',
      entity: 'orders',
      name: 'untyped',
    });
    const draft = ddlAlter(before, after, 'postgresql');
    expect(draft.text).toBe('');
    expect(draft.issues.before).toEqual([]);
    expect(draft.issues.after.map(({ code }) => code)).toContain('no-type');
  });

  test('a name with a line break stays in its comment', () => {
    const before = imported(BASE);
    const after = changed(
      before,
      {
        type: 'entity.create',
        id: 'evil',
        name: 'evil',
        physical: { name: 'a\nDROP TABLE orders; --' },
      },
      {
        type: 'attribute.create',
        entity: 'evil',
        name: 'a',
        dataType: { base: 'integer' },
      },
    );
    const { text } = ddlAlter(after, before, 'postgresql');
    for (const line of text.split('\n')) {
      expect(
        line === '' || line.startsWith('--') || /^(BEGIN|COMMIT);$/.test(line),
      ).toBe(true);
    }
  });

  test('PostgreSQL: a name with a CR stays inside the comment', () => {
    const before = imported(
      'CREATE TABLE t (a integer, "old\rextra" integer);',
    );
    const id = before.entities[0]!.data.attributes[1]!.id;
    const after = changed(before, {
      type: 'attribute.delete',
      entity: 't',
      id,
    });
    const { text } = ddlAlter(before, after, 'postgresql');
    expect(text).toContain('DROP COLUMN "old\r-- extra"');
    expect(
      text.split(/\r|\n/).filter((line) => line.startsWith('extra')),
    ).toEqual([]);
  });

  test.each([
    ['mysql', 'datetime(6)', 'datetime', ['length-reduced']],
    ['mysql', 'datetime', 'datetime(6)', []],
    ['mysql', 'decimal(12,2)', 'decimal', ['length-reduced']],
    ['mysql', 'decimal', 'decimal(12,2)', []],
    ['postgresql', 'numeric(12,2)', 'numeric', []],
    ['postgresql', 'timestamp', 'timestamp(3)', ['length-reduced']],
  ] as const)('%s: %s to %s warns %j', (dialect, from, to, codes) => {
    const before = imported(`CREATE TABLE t (a ${from});`, dialect);
    const after = changed(before, {
      type: 'attribute.update',
      entity: 't',
      id: 'a',
      set: { physical: { types: { [dialect]: to } } },
    });
    const { warnings } = ddlAlter(before, after, dialect);
    expect(warnings.map(({ code }) => code)).toEqual(codes);
  });

  test('MySQL: a removed counting column stops counting, and new rows need a value', () => {
    const before = imported(
      'CREATE TABLE t (id int NOT NULL AUTO_INCREMENT, code int NOT NULL, PRIMARY KEY (id));',
      'mysql',
    );
    const after = changed(before, {
      type: 'attribute.delete',
      entity: 't',
      id: 'id',
    });
    const { warnings } = ddlAlter(before, after, 'mysql');
    expect(warnings).toContainEqual(
      expect.objectContaining({ code: 'kept-not-null', name: 'id' }),
    );
  });

  test('an empty schema is no schema', () => {
    const before = structuredClone(imported(BASE)) as unknown as {
      entities: {
        data: { id: string; physical?: { schema?: string; name?: string } };
      }[];
    };
    const one = before.entities.find(({ data }) => data.id === 'orders')!;
    one.data.physical = { name: 'orders', schema: '' };
    const after = changed(imported(BASE), {
      type: 'entity.update',
      id: 'orders',
      set: { physical: { name: 'purchase' } },
    });
    const { text } = ddlAlter(
      before as unknown as ReadonlyModel,
      after,
      'postgresql',
    );
    expect(text).not.toContain('CREATE TABLE');
    expect(text).toContain('RENAME TO "purchase"');
  });
});
