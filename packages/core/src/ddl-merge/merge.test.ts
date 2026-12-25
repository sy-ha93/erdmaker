import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createEditor } from '../command/editor.js';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { importDdl } from '../ddl-import/import.js';
import type { DdlImportDialect } from '../ddl-import/types.js';
import type { Model, ReadonlyModel } from '../model/types.js';
import { cachedExampleFiles, loadFiles } from '../testing/editing.js';
import {
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { ddlMergeCommand } from './command.js';
import { type MergeRename, planDdlMerge } from './plan.js';

/** `docs/specs/ddl-merge.md`. */

const both: DdlImportDialect[] = ['postgresql', 'mysql'];

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const golden = (dialect: DdlImportDialect) =>
  read(`../ddl/golden/shop.${dialect}.sql`);

const imported = (text: string, dialect: DdlImportDialect): Model => {
  const { model, issues } = importDdl(text, dialect, { subjectAreas: false });
  if (!model) throw new Error(JSON.stringify(issues));
  return model;
};

const example = async (): Promise<ReadonlyModel> =>
  loadFiles(cachedExampleFiles());

const lines = (plan: ReturnType<typeof planDdlMerge>) =>
  plan.items.map(
    ({ change, kind, table, name, fields }) =>
      `${change} ${kind} ${table}.${name}: ${fields
        .map(({ field, before, after }) => `${field} ${before}→${after}`)
        .join('; ')}`,
  );

/** Takes `chosen` (all when absent) and gives the model after. */
function taken(
  model: ReadonlyModel,
  next: ReadonlyModel,
  dialect: DdlImportDialect,
  renames: MergeRename[] = [],
  chosen?: string[],
): ReadonlyModel {
  const plan = planDdlMerge(model, next, dialect, { renames });
  const command = ddlMergeCommand(model, next, dialect, {
    renames,
    chosen: chosen ?? plan.items.map(({ id }) => id),
  });
  if (!command) return model;
  const editor = createEditor(model);
  const result = editor.execute(command);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.model;
}

const entity = (model: ReadonlyModel, id: string) =>
  model.entities.find(({ data }) => data.id === id)!.data;

const replaced = (text: string, from: string, to: string) => {
  expect(text.split(from)).toHaveLength(2);
  return text.replace(from, to);
};

describe('a database that did not change', () => {
  test.each(both)('%s: the DDL of the model itself', async (dialect) => {
    const model = await example();
    const plan = planDdlMerge(
      model,
      imported(golden(dialect), dialect),
      dialect,
    );
    expect(lines(plan)).toEqual([]);
    expect(plan.candidates).toEqual([]);
  });

  test.each([
    ['postgresql', 'shop.pg_dump.sql'],
    ['mysql', 'shop.mysqldump.sql'],
  ] as const)('%s: a dump of the database', async (dialect, file) => {
    const model = await example();
    const next = imported(read(`../ddl-import/fixtures/${file}`), dialect);
    expect(lines(planDdlMerge(model, next, dialect))).toEqual([]);
  });
});

describe('synthetic schemas', () => {
  test.each(
    both.flatMap((dialect) =>
      [1, 2, 3, 4, 5, 6].map((seed) => [dialect, seed] as const),
    ),
  )('%s, seed %i: one becomes the other', (dialect, seed) => {
    const of = (one: number) =>
      imported(syntheticDdl(syntheticSchema(one, 30), dialect), dialect);
    const from = of(seed);
    const to = of(seed + 100);
    expect(planDdlMerge(from, to, dialect).items.length).toBeGreaterThan(10);
    const after = taken(from, to, dialect);
    expect(lines(planDdlMerge(after, to, dialect))).toEqual([]);
    const text = (model: ReadonlyModel) =>
      exportDdl(model, ddlDialects[dialect])
        .text.split('\n')
        .map((line) => line.replace(/[,;]$/, ''))
        .filter((line) => !/COMMENT|NO ACTION/.test(line))
        .sort();
    expect(text(after).length).toBeGreaterThan(0);
    if (dialect === 'postgresql') expect(text(after)).toEqual(text(to));
  });
});

/** A small generator of its own, so that a seed gives the same run. */
const random = (seed: number) => {
  let state = seed;
  return (below: number) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * below);
  };
};

describe('random changes of one database', () => {
  test.each(
    both.flatMap((dialect) =>
      Array.from({ length: 10 }, (_, seed) => [dialect, seed + 1] as const),
    ),
  )('%s, seed %i', (dialect, seed) => {
    const from = imported(
      syntheticDdl(syntheticSchema(7, 25), dialect),
      dialect,
    );
    const pick = random(seed * 7919);
    const editor = createEditor(from);
    const one = <T>(list: readonly T[]) => list[pick(list.length)];
    let done = 0;
    for (let n = 0; n < 60; n += 1) {
      const table = one(editor.model.entities)!.data;
      const other = one(editor.model.entities)!.data;
      const column = one(table.attributes);
      const link = one(editor.model.relationships);
      const primary = table.keys?.find((key) => key.kind === 'primary');
      const commands: unknown[] = [
        {
          type: 'attribute.create',
          entity: table.id,
          name: `new_${n}`,
          dataType: { base: 'integer' },
          physical: { name: `new_${n}` },
        },
        column && { type: 'attribute.delete', entity: table.id, id: column.id },
        column && {
          type: 'attribute.update',
          entity: table.id,
          id: column.id,
          set: { type: { base: 'string', length: 77 } },
          unset: ['physical.types', 'default'],
        },
        column && {
          type: 'attribute.update',
          entity: table.id,
          id: column.id,
          set: { nullable: column.nullable !== false ? false : true },
        },
        column && {
          type: 'key.create',
          entity: table.id,
          kind: one(['alternate', 'inversion']),
          attributes: [column.id],
          physical: { name: `key_${n}` },
        },
        column &&
          primary && {
            type: 'key.update',
            entity: table.id,
            id: primary.id,
            set: { attributes: [column.id] },
          },
        {
          type: 'relationship.create',
          kind: one(['identifying', 'non-identifying']),
          parent: other.id,
          child: table.id,
          physical: { name: `fk_${n}` },
        },
        link && { type: 'relationship.delete', id: link.data.id },
        link && {
          type: 'relationship.delete',
          id: link.data.id,
          keepAttributes: true,
        },
        n % 10 === 0 && { type: 'entity.delete', id: table.id },
      ];
      const command = one(commands);
      if (command && editor.execute(command).ok) done += 1;
    }
    expect(done).toBeGreaterThan(15);
    const exported = exportDdl(editor.model, ddlDialects[dialect]);
    expect(exported.issues.filter((one) => one.severity === 'error')).toEqual(
      [],
    );
    const to = imported(exported.text, dialect);
    const after = taken(from, to, dialect);
    expect(lines(planDdlMerge(after, to, dialect))).toEqual([]);
    // Any part of it is a change the editor takes.
    const plan = planDdlMerge(from, to, dialect);
    for (let n = 0; n < 4; n += 1) {
      const some = plan.items.filter(() => pick(3) === 0).map(({ id }) => id);
      taken(from, to, dialect, [], some);
    }
    // And back.
    expect(
      lines(planDdlMerge(taken(after, from, dialect), from, dialect)),
    ).toEqual([]);
  });
});

describe('what is taken and what stays', () => {
  const pg = 'postgresql' as const;
  const base = `
    CREATE TABLE customer (customer_id integer NOT NULL, grade varchar(10) DEFAULT 'N', nick varchar(20), CONSTRAINT customer_pk PRIMARY KEY (customer_id));
    CREATE TABLE orders (order_id integer NOT NULL, customer_id integer NOT NULL, memo varchar(100), CONSTRAINT orders_pk PRIMARY KEY (order_id));
    CREATE INDEX orders_ix1 ON orders (memo);
    ALTER TABLE orders ADD CONSTRAINT orders_fk1 FOREIGN KEY (customer_id) REFERENCES customer (customer_id) ON DELETE CASCADE;
  `;
  /** The model of `base` as people work on it: names, texts, a relationship's phrase. */
  const worked = (): ReadonlyModel => {
    const editor = createEditor(imported(base, pg));
    const result = editor.execute({
      type: 'batch',
      commands: [
        {
          type: 'entity.update',
          id: 'orders',
          set: { name: '주문', definition: '고객의 주문' },
        },
        {
          type: 'attribute.update',
          entity: 'orders',
          id: 'memo',
          set: { name: '메모', definition: '적은 글' },
        },
        {
          type: 'relationship.update',
          id: 'fk1',
          set: { verbPhrase: { parentToChild: '주문한다' } },
        },
      ],
    });
    if (!result.ok) throw new Error(result.message);
    return result.model;
  };

  test('a type changes, and the names and texts stay', () => {
    const model = worked();
    const next = imported(
      replaced(base, 'memo varchar(100)', 'memo varchar(500) NOT NULL'),
      pg,
    );
    expect(lines(planDdlMerge(model, next, pg))).toEqual([
      'modified attribute orders.memo: type varchar(100)→varchar(500); notNull false→true',
    ]);
    const memo = entity(taken(model, next, pg), 'orders').attributes[2]!;
    expect(memo).toMatchObject({
      id: 'memo',
      name: '메모',
      definition: '적은 글',
      type: { base: 'string', length: 500 },
      nullable: false,
    });
  });

  test('a foreign key on a column that was there takes that column', () => {
    const bare = base.replace(/ALTER TABLE[^;]*;/, '');
    const model = imported(bare, pg);
    const next = imported(base, pg);
    const plan = planDdlMerge(model, next, pg);
    expect(plan.items.map(({ change, kind }) => `${change} ${kind}`)).toEqual([
      'added relationship',
    ]);
    const orders = entity(taken(model, next, pg), 'orders');
    expect(orders.attributes.map(({ id }) => id)).toEqual([
      'order_id',
      'customer_id',
      'memo',
    ]);
    expect(orders.attributes[1]!.migratedFrom).toEqual([
      { relationship: 'fk1', attribute: 'customer_id' },
    ]);
  });

  test('a foreign key the DDL has not is not taken unasked; taken, its column stays', () => {
    const model = worked();
    const next = imported(base.replace(/ALTER TABLE[^;]*;/, ''), pg);
    const plan = planDdlMerge(model, next, pg);
    expect(plan.items).toMatchObject([
      { change: 'removed', kind: 'relationship', suggested: false },
    ]);
    const after = taken(model, next, pg);
    expect(after.relationships).toEqual([]);
    expect(entity(after, 'orders').attributes[1]).toEqual({
      id: 'customer_id',
      name: 'customer_id',
      type: { base: 'integer' },
      nameSource: 'inferred',
      nullable: false,
      physical: { name: 'customer_id' },
    });
  });

  test('a changed key of the parent makes the foreign key anew, with its id and phrase', () => {
    const model = worked();
    const next = imported(
      `CREATE TABLE customer (customer_id integer NOT NULL, grade varchar(10) DEFAULT 'N', nick varchar(20), seq integer NOT NULL, CONSTRAINT customer_pk PRIMARY KEY (customer_id, seq));
       CREATE TABLE orders (order_id integer NOT NULL, customer_id integer NOT NULL, memo varchar(100), customer_seq integer NOT NULL, CONSTRAINT orders_pk PRIMARY KEY (order_id));
       CREATE INDEX orders_ix1 ON orders (memo);
       ALTER TABLE orders ADD CONSTRAINT orders_fk1 FOREIGN KEY (customer_id, customer_seq) REFERENCES customer (customer_id, seq) ON DELETE CASCADE;`,
      pg,
    );
    const plan = planDdlMerge(model, next, pg);
    const key = plan.items.find(({ kind }) => kind === 'key')!;
    // The key alone brings the columns and the foreign key it needs.
    const after = taken(model, next, pg, [], [key.id]);
    expect(lines(planDdlMerge(after, next, pg))).toEqual([]);
    expect(after.relationships[0]!.data).toMatchObject({
      id: 'fk1',
      verbPhrase: { parentToChild: '주문한다' },
      referentialIntegrity: { parentDelete: 'cascade' },
    });
  });

  test('a new name is a question; answered, the object stays the same one', () => {
    const model = worked();
    const next = imported(
      base
        .replace('memo varchar(100)', 'note varchar(100)')
        .replace('(memo)', '(note)'),
      pg,
    );
    const plan = planDdlMerge(model, next, pg);
    expect(plan.candidates).toEqual([
      {
        entity: 'orders',
        attribute: 'memo',
        to: 'note',
        table: 'orders',
        from: 'memo',
      },
    ]);
    expect(plan.items.find(({ change }) => change === 'removed')).toMatchObject(
      {
        name: 'memo',
        suggested: false,
      },
    );
    const renames = [{ entity: 'orders', attribute: 'memo', to: 'note' }];
    expect(lines(planDdlMerge(model, next, pg, { renames }))).toEqual([
      'modified attribute orders.memo: physical.name memo→note',
    ]);
    const after = taken(model, next, pg, renames);
    expect(entity(after, 'orders').attributes[2]).toMatchObject({
      id: 'memo',
      name: '메모',
      physical: { name: 'note' },
    });
    expect(lines(planDdlMerge(after, next, pg))).toEqual([]);
  });

  test('a name and a type changed at once are asked about too', () => {
    const next = imported(
      base
        .replace('memo varchar(100)', 'note varchar(300)')
        .replace('(memo)', '(note)'),
      pg,
    );
    const renames = [{ entity: 'orders', attribute: 'memo', to: 'note' }];
    expect(planDdlMerge(worked(), next, pg).candidates).toMatchObject(renames);
    const after = taken(worked(), next, pg, renames);
    expect(entity(after, 'orders').attributes[2]).toMatchObject({
      id: 'memo',
      definition: '적은 글',
      type: { base: 'string', length: 300 },
      physical: { name: 'note' },
    });
  });

  test('a renamed column of a key leaves the name of the foreign key column', () => {
    const model = worked();
    const next = imported(
      base
        .replace('customer (customer_id integer', 'customer (id integer')
        .replace('PRIMARY KEY (customer_id)', 'PRIMARY KEY (id)')
        .replace(
          'REFERENCES customer (customer_id)',
          'REFERENCES customer (id)',
        ),
      pg,
    );
    const renames = [
      { entity: 'customer', attribute: 'customer_id', to: 'id' },
    ];
    const after = taken(model, next, pg, renames);
    expect(entity(after, 'customer').attributes[0]!.physical).toEqual({
      name: 'id',
    });
    expect(entity(after, 'orders').attributes[1]).toMatchObject({
      physical: { name: 'customer_id' },
      rolenamed: true,
    });
    expect(lines(planDdlMerge(after, next, pg))).toEqual([]);
  });

  test('a table with another name, and a new one', () => {
    const model = worked();
    const next = imported(
      `${base.replaceAll(' orders ', ' purchase ')}
       CREATE TABLE coupon (coupon_id integer NOT NULL, order_id integer, CONSTRAINT coupon_pk PRIMARY KEY (coupon_id));
       ALTER TABLE coupon ADD CONSTRAINT coupon_fk1 FOREIGN KEY (order_id) REFERENCES purchase (order_id);`,
      pg,
    );
    const plan = planDdlMerge(model, next, pg);
    expect(plan.candidates).toMatchObject([
      { entity: 'orders', to: 'purchase' },
    ]);
    expect(
      plan.items.find(
        ({ change, kind }) => change === 'removed' && kind === 'entity',
      )!.suggested,
    ).toBe(false);
    const after = taken(model, next, pg, [
      { entity: 'orders', to: 'purchase' },
    ]);
    expect(entity(after, 'orders')).toMatchObject({
      name: '주문',
      physical: { name: 'purchase' },
    });
    expect(entity(after, 'coupon').attributes[1]!.migratedFrom).toHaveLength(1);
    expect(lines(planDdlMerge(after, next, pg))).toEqual([]);
  });

  test('a dump of some tables suggests no removal of the others', () => {
    const model = worked();
    const next = imported(
      'CREATE TABLE orders (order_id integer NOT NULL, customer_id integer NOT NULL, memo varchar(100), CONSTRAINT orders_pk PRIMARY KEY (order_id)); CREATE INDEX orders_ix1 ON orders (memo);',
      pg,
    );
    expect(
      planDdlMerge(model, next, pg).items.filter(({ suggested }) => suggested),
    ).toEqual([]);
  });

  test('tables without a schema meet those of the one schema of the dump', () => {
    const next = imported(
      base.replaceAll(
        /(TABLE|ON|REFERENCES) (customer|orders) /g,
        '$1 public.$2 ',
      ),
      pg,
    );
    expect(next.entities[0]!.data.physical!.schema).toBe('public');
    expect(lines(planDdlMerge(worked(), next, pg))).toEqual([]);
  });

  test('a domain is left when the type is no longer its own', async () => {
    const model = await example();
    const using = model.entities
      .flatMap(({ data }) => data.attributes.map((one) => ({ data, one })))
      .find(
        ({ data, one }) =>
          one.domain &&
          !one.migratedFrom &&
          !data.keys?.some((key) => key.attributes.includes(one.id)),
      )!;
    const name = using.one.physical!.name!;
    const text = golden(pg)
      .split('CREATE TABLE ')
      .map((part) =>
        part.includes(`"${using.data.physical!.name!}" (`)
          ? part.replace(
              new RegExp(`"${name}" [^,\\n]*`),
              `"${name}" varchar(77)`,
            )
          : part,
      )
      .join('CREATE TABLE ');
    const after = taken(model, imported(text, pg), pg);
    const changed = entity(after, using.data.id).attributes.find(
      ({ id }) => id === using.one.id,
    )!;
    expect(changed.domain).toBeUndefined();
    expect(changed.type).toEqual({ base: 'string', length: 77 });
    expect(changed.name).toBe(using.one.name);
  });

  test('363 tables: the plan and the command in time', () => {
    const from = imported(syntheticDdl(syntheticSchema(1), pg), pg);
    const to = imported(
      syntheticDdl(syntheticSchema(1), pg).replaceAll(
        'character varying(100)',
        'character varying(120)',
      ),
      pg,
    );
    const start = performance.now();
    const plan = planDdlMerge(from, to, pg);
    const planned = performance.now() - start;
    expect(plan.items.length).toBeGreaterThan(20);
    taken(from, to, pg);
    expect(planned).toBeLessThan(2000);
    expect(performance.now() - start).toBeLessThan(8000);
  });
});
