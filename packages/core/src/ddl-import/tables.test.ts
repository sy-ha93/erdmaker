import { describe, expect, test } from 'vitest';
import { addSerialKeys, type ImportedKey } from './build/keys.js';
import { Unparsed } from './cursor.js';
import { importDdl } from './import.js';
import { parseStatement } from './parser.js';
import { splitStatements } from './statements.js';
import { Catalog } from './tables.js';
import type { DdlImport, DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

const ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** The place of the `nth` `marker` (at its `^`, if it has one) in a text of one line. */
const at = (text: string, marker: string, nth = 1) => {
  const shift = Math.max(marker.indexOf('^'), 0);
  const plain = marker.replace('^', '');
  let index = -1;
  for (let k = 0; k < nth; k += 1) index = text.indexOf(plain, index + 1);
  if (index < 0) throw new Error(`no ${marker} in ${text}`);
  return { line: 1, column: index + shift + 1 };
};

const warning = (
  code: DdlImportIssue['code'],
  text: string,
  marker: string,
  message: string,
  nth = 1,
): DdlImportIssue => ({
  code,
  severity: 'warning',
  ...at(text, marker, nth),
  message,
});

/** Each entity as id, name, nameSource, physical; in the model's order. */
const entitiesOf = (result: DdlImport) =>
  result.model!.entities.map(({ file, data }) => ({
    file,
    id: data.id,
    name: data.name,
    nameSource: data.nameSource,
    physical: data.physical,
  }));

const entityIds = (result: DdlImport) =>
  result.model!.entities.map((e) => e.data.id);

/** The attributes of the entity `id`: id, name, nameSource, the column. */
const attributesOf = (result: DdlImport, id: string) =>
  result
    .model!.entities.find((e) => e.data.id === id)!
    .data.attributes.map((a) => ({
      id: a.id,
      name: a.name,
      nameSource: a.nameSource,
      column: a.physical?.name,
    }));

const attributeIds = (result: DdlImport, id: string) =>
  attributesOf(result, id).map((a) => a.id);

const inferred = (name: string, id = name) => ({
  id,
  name,
  nameSource: 'inferred',
  column: name,
});

describe('테이블과 이름', () => {
  describe('논리명 (decision 15)', () => {
    test.each([
      ["'고객'", '고객', 'comment'],
      ["' 고객 \n'", ' 고객 \n', 'comment'],
      ["''", 'customer', 'inferred'],
      ["' \t\n\r\f\v'", 'customer', 'inferred'],
      ["'customer'", 'customer', 'inferred'],
      ["'Customer'", 'Customer', 'comment'],
      ['NULL', 'customer', 'inferred'],
    ])(
      'postgresql: COMMENT ON TABLE … IS %s gives %j (%s)',
      (value, name, nameSource) => {
        const result = importDdl(
          `CREATE TABLE customer (id int); COMMENT ON TABLE customer IS ${value}`,
          pg,
        );
        expect(entitiesOf(result)).toEqual([
          {
            file: 'entities/customer.yaml',
            id: 'customer',
            name,
            nameSource,
            physical: { name: 'customer' },
          },
        ]);
      },
    );

    test('postgresql: a column comment, IS NULL and the later of two', () => {
      const result = importDdl(
        [
          'CREATE TABLE t (a int, b int, c int);',
          "COMMENT ON COLUMN t.a IS '가';",
          "COMMENT ON COLUMN t.b IS '나';",
          'COMMENT ON COLUMN t.b IS NULL;',
          "COMMENT ON COLUMN t.c IS '다';",
          "COMMENT ON COLUMN t.c IS '라';",
        ].join('\n'),
        pg,
      );
      expect(attributesOf(result, 't')).toEqual([
        { id: 'a', name: '가', nameSource: 'comment', column: 'a' },
        inferred('b'),
        { id: 'c', name: '라', nameSource: 'comment', column: 'c' },
      ]);
    });

    test('mysql: a column COMMENT and a table COMMENT', () => {
      const result = importDdl(
        "CREATE TABLE `order` (`id` int COMMENT '주문번호', `x` int COMMENT 'x', `y` int COMMENT ' ') COMMENT='주문'",
        my,
      );
      expect(entitiesOf(result)).toEqual([
        {
          file: 'entities/order.yaml',
          id: 'order',
          name: '주문',
          nameSource: 'comment',
          physical: { name: 'order' },
        },
      ]);
      expect(attributesOf(result, 'order')).toEqual([
        { id: 'id', name: '주문번호', nameSource: 'comment', column: 'id' },
        inferred('x'),
        inferred('y'),
      ]);
    });
  });

  describe('이름의 접기와 견주기 (FR-03)', () => {
    test('postgresql: Customer folds and "Customer" stays; ordered by table name', () => {
      const result = importDdl(
        'CREATE TABLE Customer (Id int); CREATE TABLE "Customer" ("Id" int)',
        pg,
      );
      expect(entitiesOf(result)).toEqual([
        {
          file: 'entities/customer.yaml',
          id: 'customer',
          name: 'Customer',
          nameSource: 'inferred',
          physical: { name: 'Customer' },
        },
        {
          file: 'entities/customer_2.yaml',
          id: 'customer_2',
          name: 'customer',
          nameSource: 'inferred',
          physical: { name: 'customer' },
        },
      ]);
      expect(attributesOf(result, 'customer')).toEqual([inferred('Id', 'id')]);
      expect(attributesOf(result, 'customer_2')).toEqual([inferred('id')]);
    });

    test('postgresql: names are compared as written', () => {
      const text = 'CREATE TABLE "T" (a int); ALTER TABLE t ADD COLUMN b int';
      const result = importDdl(text, pg);
      expect(attributeIds(result, 't')).toEqual(['a']);
      expect(result.issues).toEqual([
        warning(
          'unknown-table',
          text,
          't',
          'ALTER TABLE: table "t" is not defined before this statement',
          2,
        ),
      ]);
    });

    test('mysql: Customer stays and customer finds it', () => {
      const result = importDdl(
        "CREATE TABLE Customer (Id int); ALTER TABLE customer ADD COLUMN b int; COMMENT ON TABLE x IS 'y'; ALTER TABLE CUSTOMER MODIFY ID bigint NOT NULL",
        my,
      );
      expect(entitiesOf(result)).toEqual([
        {
          file: 'entities/customer.yaml',
          id: 'customer',
          name: 'Customer',
          nameSource: 'inferred',
          physical: { name: 'Customer' },
        },
      ]);
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => [
          a.physical!.name,
          a.nullable,
        ]),
      ).toEqual([
        ['Id', false],
        ['b', undefined],
      ]);
    });

    test('mysql: con and CON are the same table; the message has the first spelling (D-06)', () => {
      const text = 'CREATE TABLE Con (a int); CREATE TABLE CON (b int);';
      const result = importDdl(text, my);
      expect(entitiesOf(result).map((e) => [e.id, e.physical])).toEqual([
        ['con_2', { name: 'Con' }],
      ]);
      expect(result.issues).toEqual([
        warning(
          'duplicate-table',
          text,
          'CON',
          'table "Con" is defined twice; the first definition is kept',
        ),
      ]);
    });
  });

  describe('엔터티 ID', () => {
    test.each(both)(
      '%s: the same table in two schemas gets the schema slug',
      (d) => {
        const result = importDdl(
          'CREATE TABLE sales.member (a int); CREATE TABLE crm.member (a int);',
          d,
        );
        expect(entitiesOf(result).map((e) => [e.id, e.physical])).toEqual([
          ['crm_member', { name: 'member', schema: 'crm' }],
          ['sales_member', { name: 'member', schema: 'sales' }],
        ]);
      },
    );

    test.each(both)(
      '%s: with a member without a schema, that one is member',
      (d) => {
        const result = importDdl(
          'CREATE TABLE sales.member (a int); CREATE TABLE crm.member (a int); CREATE TABLE member (a int);',
          d,
        );
        expect(entityIds(result)).toEqual([
          'crm_member',
          'member',
          'sales_member',
        ]);
        expect(entitiesOf(result)[1]!.physical).toEqual({ name: 'member' });
      },
    );

    test.each(both)('%s: a schema with no slug adds no prefix', (d) => {
      const result = importDdl(
        'CREATE TABLE a.member (a int); CREATE TABLE `가`.member (a int)'.replaceAll(
          '`',
          d === pg ? '"' : '`',
        ),
        d,
      );
      expect(entityIds(result)).toEqual(['a_member', 'ga_member']);
      const none = importDdl(
        'CREATE TABLE a.member (a int); CREATE TABLE "-".member (a int)'.replaceAll(
          '"',
          d === pg ? '"' : '`',
        ),
        d,
      );
      expect(entitiesOf(none).map((e) => [e.id, e.physical!.schema])).toEqual([
        ['a_member', 'a'],
        ['member', '-'],
      ]);
    });

    test.each(both)(
      '%s: two table names with the same slug, in table order',
      (d) => {
        const q = d === pg ? '"' : '`';
        const result = importDdl(
          `CREATE TABLE ${q}a b${q} (x int); CREATE TABLE ${q}A-B${q} (x int);`,
          d,
        );
        expect(entitiesOf(result).map((e) => [e.id, e.physical!.name])).toEqual(
          [
            ['a_b', 'A-B'],
            ['a_b_2', 'a b'],
          ],
        );
      },
    );

    test.each(both)('%s: con is con_2, its column con is con (FR-12)', (d) => {
      const result = importDdl('CREATE TABLE con (con int, nul int)', d);
      expect(entitiesOf(result)).toEqual([
        {
          file: 'entities/con_2.yaml',
          id: 'con_2',
          name: 'con',
          nameSource: 'inferred',
          physical: { name: 'con' },
        },
      ]);
      expect(attributeIds(result, 'con_2')).toEqual(['con', 'nul']);
    });

    test.each(both)('%s: a Korean table name is romanized', (d) => {
      const result = importDdl('CREATE TABLE 고객 (고객번호 int)', d);
      expect(entityIds(result)).toEqual(['gogaek']);
      expect(attributesOf(result, 'gogaek')).toEqual([
        inferred('고객번호', 'gogaekbeonho'),
      ]);
    });

    test.each(both)('%s: a name with no slug is entity', (d) => {
      const q = d === pg ? '"' : '`';
      const result = importDdl(
        `CREATE TABLE ${q}___${q} (a int); CREATE TABLE ${q}!${q} (a int)`,
        d,
      );
      expect(entityIds(result)).toEqual(['entity', 'entity_2']);
    });

    test.each(both)(
      '%s: 63 characters: two names alike in their first 63',
      (d) => {
        const head = 'a'.repeat(63);
        const result = importDdl(
          `CREATE TABLE ${head}xxxxxxx (x int); CREATE TABLE ${head}yyyyyyy (x int)`,
          d,
        );
        expect(entitiesOf(result).map((e) => [e.physical!.name, e.id])).toEqual(
          [
            [`${head}yyyyyyy`, `${'a'.repeat(61)}_2`],
            [`${head}xxxxxxx`, head],
          ],
        );
      },
    );

    test.each(both)('%s: a schema prefix past 63 characters is cut', (d) => {
      const name = 'b'.repeat(60);
      const result = importDdl(
        `CREATE TABLE sc.${name} (x int); CREATE TABLE ${name} (x int)`,
        d,
      );
      expect(entityIds(result)).toEqual([name, `sc_${'b'.repeat(60)}`]);
      const long = 'c'.repeat(63);
      const cut = importDdl(
        `CREATE TABLE s.${long} (x int); CREATE TABLE t.${long} (x int)`,
        d,
      );
      expect(entityIds(cut)).toEqual([
        `s_${'c'.repeat(61)}`,
        `t_${'c'.repeat(61)}`,
      ]);
    });

    test.each(both)('%s: every id made matches the id pattern', (d) => {
      const q = d === pg ? '"' : '`';
      const names = [
        'con',
        `${q}A-B${q}`,
        `${q}a b${q}`,
        `${q}___${q}`,
        '고객',
        'x'.repeat(70),
        `${'x'.repeat(63)}z`,
      ];
      const result = importDdl(
        names
          .map(
            (n, k) =>
              `CREATE TABLE ${k % 2 ? 's.' : ''}${n} (${names.join(' int, ')} int)`,
          )
          .join(';'),
        d,
      );
      expect(result.model!.entities).toHaveLength(names.length);
      for (const { data } of result.model!.entities) {
        expect(data.id).toMatch(ID);
        for (const attribute of data.attributes)
          expect(attribute.id).toMatch(ID);
      }
    });
  });

  describe('속성 ID와 같은 컬럼', () => {
    test.each(both)('%s: a b and A-B are a_b, a_b_2; ___ is attribute', (d) => {
      const q = d === pg ? '"' : '`';
      const result = importDdl(
        `CREATE TABLE t (${q}a b${q} int, ${q}A-B${q} int, ${q}___${q} int, ${q}%${q} int)`,
        d,
      );
      expect(attributeIds(result, 't')).toEqual([
        'a_b',
        'a_b_2',
        'attribute',
        'attribute_2',
      ]);
    });

    test.each(both)('%s: two columns alike in their first 63', (d) => {
      const head = 'a'.repeat(63);
      const result = importDdl(
        `CREATE TABLE t (${head}xx int, ${head}yy int)`,
        d,
      );
      expect(attributeIds(result, 't')).toEqual([head, `${'a'.repeat(61)}_2`]);
    });

    test('a column defined twice: duplicate-column at the later name, the first kept', () => {
      const text =
        'CREATE TABLE t (a int NOT NULL, b int, a int, c int); ALTER TABLE t ADD COLUMN b int';
      for (const d of both) {
        const result = importDdl(text, d);
        expect(attributeIds(result, 't')).toEqual(['a', 'b', 'c']);
        expect(result.model!.entities[0]!.data.attributes[0]!.nullable).toBe(
          false,
        );
        expect(result.issues).toEqual([
          warning(
            'duplicate-column',
            text,
            ', ^a int',
            'column "a" of table "t" is defined twice; the first definition is kept',
          ),
          warning(
            'duplicate-column',
            text,
            'COLUMN ^b',
            'column "b" of table "t" is defined twice; the first definition is kept',
          ),
        ]);
      }
    });

    test('mysql: A and a are one column, the message has the first (D-06)', () => {
      const text = 'CREATE TABLE t (A int, a int)';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'duplicate-column',
          text,
          'a int)',
          'column "A" of table "t" is defined twice; the first definition is kept',
        ),
      ]);
      expect(
        attributeIds(importDdl('CREATE TABLE t ("A" int, a int)', pg), 't'),
      ).toEqual(['a', 'a_2']);
    });

    test('the clauses of a column dropped as a duplicate go with it (D-06)', () => {
      const text = 'CREATE TABLE t (a int, a int CHECK (a > 0) NOT NULL)';
      for (const d of both) {
        const result = importDdl(text, d);
        expect(result.issues).toEqual([
          warning(
            'duplicate-column',
            text,
            'a int CHECK',
            'column "a" of table "t" is defined twice; the first definition is kept',
          ),
        ]);
        expect(
          result.model!.entities[0]!.data.attributes[0]!.nullable,
        ).toBeUndefined();
      }
    });
  });

  describe('NULL 여부 (가)', () => {
    test.each(both)(
      '%s: NOT NULL, and the last SET or DROP NOT NULL wins',
      (d) => {
        const result = importDdl(
          [
            'CREATE TABLE t (a int NOT NULL, b int NULL, c int, d int NOT NULL, e int);',
            'ALTER TABLE t ALTER COLUMN c SET NOT NULL;',
            'ALTER TABLE t ALTER d DROP NOT NULL;',
            'ALTER TABLE t ALTER COLUMN e SET NOT NULL, ALTER COLUMN e DROP NOT NULL, ALTER COLUMN e SET NOT NULL;',
          ].join('\n'),
          d,
        );
        expect(
          result.model!.entities[0]!.data.attributes.map((a) => a.nullable),
        ).toEqual([false, undefined, false, undefined, false]);
      },
    );

    test('mysql: MODIFY replaces NULL and the comment, keeps the place and the first name', () => {
      const result = importDdl(
        "CREATE TABLE t (Ab int NOT NULL COMMENT '가', c int); ALTER TABLE t MODIFY COLUMN AB bigint; ALTER TABLE t MODIFY c int NOT NULL COMMENT '다'",
        my,
      );
      expect(attributesOf(result, 't')).toEqual([
        inferred('Ab', 'ab'),
        { id: 'c', name: '다', nameSource: 'comment', column: 'c' },
      ]);
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.nullable),
      ).toEqual([undefined, false]);
    });
  });

  describe('NULL 여부 (나)', () => {
    const nullables = (result: DdlImport) =>
      result.model!.entities[0]!.data.attributes.map((a) => a.nullable);

    test.each(both)(
      '%s: a column of the primary key is not nullable without NOT NULL',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, c int UNIQUE, d int PRIMARY KEY); CREATE TABLE u (a int, b int, c int, PRIMARY KEY (b, a));',
          d,
        );
        expect(nullables(result)).toEqual([
          undefined,
          undefined,
          undefined,
          false,
        ]);
        expect(
          result.model!.entities[1]!.data.attributes.map((a) => a.nullable),
        ).toEqual([false, false, undefined]);
      },
    );

    test.each(both)('%s: DROP NOT NULL does not win over (나)', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int NOT NULL, b int, PRIMARY KEY (a)); ALTER TABLE t ALTER COLUMN a DROP NOT NULL;',
        d,
      );
      expect(nullables(result)).toEqual([false, undefined]);
    });

    test.each(both)(
      '%s: a primary key that is not imported does not make its columns NOT NULL',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, c int, PRIMARY KEY (c, nope), PRIMARY KEY (a), PRIMARY KEY (b));',
          d,
        );
        expect(nullables(result)).toEqual([false, undefined, undefined]);
      },
    );
  });

  describe('지금 스키마와 테이블 찾기', () => {
    test('mysql: USE sets the schema of the tables after it', () => {
      const result = importDdl(
        'CREATE TABLE a (x int); USE x; USE y; CREATE TABLE b (x int); CREATE TABLE z.c (x int)',
        my,
      );
      expect(entitiesOf(result).map((e) => e.physical)).toEqual([
        { name: 'a' },
        { name: 'b', schema: 'y' },
        { name: 'c', schema: 'z' },
      ]);
    });

    test('postgresql: the first schema of search_path; an empty list has no schema', () => {
      const result = importDdl(
        'SET search_path = s, t; CREATE TABLE a (x int); SET search_path = \'\'; CREATE TABLE b (x int); SET search_path TO "$user", public; CREATE TABLE c (x int)',
        pg,
      );
      expect(entitiesOf(result).map((e) => e.physical)).toEqual([
        { name: 'a', schema: 's' },
        { name: 'b' },
        { name: 'c', schema: 'public' },
      ]);
    });

    test('mysql: decision 54, a schema written in another case is one schema, spelled as the first table has it', () => {
      const result = importDdl(
        'USE Shop; CREATE TABLE a (id int); CREATE TABLE shop.b (id int);',
        my,
      );
      expect(entitiesOf(result).map((e) => [e.id, e.physical])).toEqual([
        ['a', { name: 'a', schema: 'Shop' }],
        ['b', { name: 'b', schema: 'Shop' }],
      ]);
    });

    test('mysql: a warning while reading names the schema as its table was made; the model has the one spelling (D-06)', () => {
      const text =
        'USE Shop; CREATE TABLE a (id int); CREATE TABLE shop.b (x int CHECK (x > 0));';
      const result = importDdl(text, my);
      expect(result.issues).toEqual([
        warning(
          'constraint-ignored',
          text,
          'CHECK',
          'table "shop.b": a CHECK constraint is not imported',
        ),
      ]);
      expect(entitiesOf(result).map((e) => e.physical!.schema)).toEqual([
        'Shop',
        'Shop',
      ]);
    });

    test('postgresql: "Shop" and shop are two schemas', () => {
      const result = importDdl(
        'CREATE TABLE "Shop".a (id int); CREATE TABLE shop.a (id int);',
        pg,
      );
      expect(entitiesOf(result).map((e) => [e.id, e.physical])).toEqual([
        ['shop_a', { name: 'a', schema: 'Shop' }],
        ['shop_a_2', { name: 'a', schema: 'shop' }],
      ]);
    });

    test('postgresql: an unqualified name looks in the search path in order, then among tables with no schema', () => {
      const result = importDdl(
        [
          'CREATE TABLE n (x int);',
          'CREATE TABLE b.t (x int);',
          'CREATE TABLE a.t (x int);',
          'SET search_path = a, b;',
          'ALTER TABLE t ADD COLUMN y int;',
          'ALTER TABLE n ADD COLUMN y int;',
          'SET search_path = b;',
          'ALTER TABLE t ADD COLUMN z int;',
          'ALTER TABLE a.t ADD COLUMN z int;',
        ].join('\n'),
        pg,
      );
      expect(result.issues).toEqual([]);
      expect(
        result.model!.entities.map((e) => [
          e.data.id,
          e.data.attributes.map((a) => a.id),
        ]),
      ).toEqual([
        ['a_t', ['x', 'y', 'z']],
        ['b_t', ['x', 'z']],
        ['n', ['x', 'y']],
      ]);
    });

    test('postgresql: a table of the search path comes before a table with no schema', () => {
      const result = importDdl(
        'CREATE TABLE t (x int); CREATE TABLE a.t (x int); SET search_path = a; ALTER TABLE t ADD COLUMN y int',
        pg,
      );
      expect(
        result.model!.entities.map((e) => [
          e.data.id,
          e.data.attributes.map((a) => a.id),
        ]),
      ).toEqual([
        ['a_t', ['x', 'y']],
        ['t', ['x']],
      ]);
    });

    test('a qualified name looks only in its schema', () => {
      const text = 'CREATE TABLE t (x int); ALTER TABLE s.t ADD COLUMN y int';
      for (const d of both) {
        expect(importDdl(text, d).issues).toEqual([
          warning(
            'unknown-table',
            text,
            's.t',
            'ALTER TABLE: table "s.t" is not defined before this statement',
          ),
        ]);
      }
    });

    test('the place of unknown-table is the first token of the qualified name (D-06)', () => {
      const text =
        'CREATE TABLE t (x int); CREATE INDEX i ON s . u (x); COMMENT ON COLUMN s.u.x IS NULL;';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unknown-table',
          text,
          's',
          'CREATE INDEX: table "s.u" is not defined before this statement',
          1,
        ),
        warning(
          'unknown-table',
          text,
          's.u.x',
          'COMMENT ON: table "s.u" is not defined before this statement',
        ),
      ]);
    });
  });

  describe('가져오지 않은 이름 (decision 51)', () => {
    test('postgresql: statements toward names of unsupported statements pass silently', () => {
      const text = [
        'CREATE VIEW v AS SELECT 1 AS c;',
        'CREATE MATERIALIZED VIEW mv AS SELECT 1 AS c;',
        'CREATE TYPE comp AS (a int);',
        'CREATE TABLE p (a int) PARTITION BY LIST (a);',
        'CREATE TABLE p1 PARTITION OF p FOR VALUES IN (1);',
        "COMMENT ON COLUMN v.c IS 'x';",
        "COMMENT ON COLUMN comp.a IS 'x';",
        'CREATE INDEX i ON mv (c);',
        'ALTER TABLE p1 ADD CONSTRAINT k UNIQUE (a);',
        "COMMENT ON COLUMN nope.c IS 'x';",
      ].join(' ');
      const result = importDdl(text, pg);
      expect(
        result.issues.filter((i) => i.code !== 'unsupported-statement'),
      ).toEqual([
        warning(
          'option-ignored',
          text,
          'PARTITION BY',
          'table "p": PARTITION BY is not imported',
        ),
        warning(
          'unknown-table',
          text,
          'nope',
          'COMMENT ON: table "nope" is not defined before this statement',
        ),
      ]);
      expect(result.counts.statements).toEqual({
        imported: 6,
        ignored: 0,
        unsupported: 4,
        unparsed: 0,
      });
    });

    test.each([
      ['CREATE TABLE x (a int) AS SELECT 1', both],
      ['CREATE TABLE x LIKE y', both],
      ['CREATE TABLE x', both],
      ['CREATE FOREIGN TABLE x (a int) SERVER s', [pg]],
      ['CREATE RECURSIVE VIEW x (a) AS SELECT 1', [pg]],
    ] as const)('%j: its name is remembered', (statement, ds) => {
      for (const d of ds) {
        const result = importDdl(
          `CREATE TABLE t (a int); ${statement}; ALTER TABLE x ADD COLUMN b int; CREATE INDEX i ON x (a)`,
          d,
        );
        expect(result.issues.map((i) => i.code)).toEqual([
          'unsupported-statement',
        ]);
      }
    });

    test('postgresql: a name is remembered in the first schema of the search path', () => {
      const text =
        'SET search_path = s; CREATE VIEW v AS SELECT 1; SET search_path = q; CREATE TABLE t (a int); ALTER TABLE v ADD COLUMN b int; ALTER TABLE s.v ADD COLUMN b int';
      expect(importDdl(text, pg).issues.map((i) => [i.code, i.column])).toEqual(
        [
          ['unsupported-statement', at(text, 'CREATE VIEW').column],
          ['unknown-table', at(text, 'v ADD').column],
        ],
      );
    });

    test('the table comes first: a table of the same name takes the statement', () => {
      const result = importDdl(
        'CREATE VIEW v AS SELECT 1; CREATE TABLE v (a int); ALTER TABLE v ADD COLUMN b int',
        pg,
      );
      expect(attributeIds(result, 'v')).toEqual(['a', 'b']);
    });

    test('DROP TABLE does not forget a name; a mysql view is not remembered', () => {
      const pgText =
        'CREATE TABLE t (a int); CREATE VIEW v AS SELECT 1; DROP TABLE v; ALTER TABLE v ADD COLUMN b int';
      expect(importDdl(pgText, pg).issues.map((i) => i.code)).toEqual([
        'unsupported-statement',
      ]);
      const myText =
        'CREATE TABLE t (a int); CREATE VIEW v AS SELECT 1; ALTER TABLE v ADD COLUMN b int';
      expect(importDdl(myText, my).issues).toEqual([
        {
          code: 'unsupported-statement',
          severity: 'warning',
          ...at(myText, 'CREATE VIEW'),
          message: 'CREATE VIEW is not imported',
        },
        warning(
          'unknown-table',
          myText,
          'v ADD',
          'ALTER TABLE: table "v" is not defined before this statement',
        ),
      ]);
    });
  });

  describe('같은 테이블 두 번과 DROP TABLE', () => {
    test('a second CREATE TABLE is duplicate-table, even with IF NOT EXISTS; the first is kept', () => {
      const text =
        'CREATE TABLE t (a int); CREATE TABLE IF NOT EXISTS t (b int CHECK (b > 0)) INHERITS (p); CREATE TABLE t (c int)';
      const result = importDdl(text, pg);
      expect(attributeIds(result, 't')).toEqual(['a']);
      expect(result.issues).toEqual([
        warning(
          'duplicate-table',
          text,
          't (b',
          'table "t" is defined twice; the first definition is kept',
        ),
        warning(
          'duplicate-table',
          text,
          't (c',
          'table "t" is defined twice; the first definition is kept',
        ),
      ]);
      expect(result.counts.statements).toEqual({
        imported: 3,
        ignored: 0,
        unsupported: 0,
        unparsed: 0,
      });
    });

    test('a second CREATE TABLE that is not read is only unparsed-statement', () => {
      const text = 'CREATE TABLE t (a int); CREATE TABLE t (a int,, b int)';
      for (const d of both) {
        expect(importDdl(text, d).issues.map((i) => i.code)).toEqual([
          'unparsed-statement',
        ]);
      }
    });

    test.each(both)(
      '%s: DROP TABLE then CREATE TABLE gives the new one, with no warning',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int); DROP TABLE t; CREATE TABLE t (b int); DROP TABLE IF EXISTS nope',
          d,
        );
        expect(attributeIds(result, 't')).toEqual(['b']);
        expect(result.issues).toEqual([]);
        expect(result.counts.statements).toEqual({
          imported: 4,
          ignored: 0,
          unsupported: 0,
          unparsed: 0,
        });
      },
    );

    test.each(both)(
      '%s: DROP TABLE removes that table only and its comment',
      (d) => {
        const result = importDdl(
          'CREATE TABLE s.t (a int); CREATE TABLE t (a int) ; CREATE TABLE u (a int); DROP TABLE s.t, u; ',
          d,
        );
        expect(entitiesOf(result).map((e) => e.physical)).toEqual([
          { name: 't' },
        ]);
      },
    );

    test('dropping every table leaves no-tables', () => {
      const result = importDdl('CREATE TABLE t (a int); DROP TABLE t', pg);
      expect(result.issues.map((i) => i.code)).toEqual(['no-tables']);
      expect(result.model).toBeUndefined();
    });

    test('the ADD COLUMN of a missing table and its constraints are one unknown-table', () => {
      const text =
        'CREATE TABLE t (a int); ALTER TABLE u ADD COLUMN b int CHECK (b > 0), DROP COLUMN c';
      for (const d of both) {
        expect(importDdl(text, d).issues).toEqual([
          warning(
            'unknown-table',
            text,
            'u',
            'ALTER TABLE: table "u" is not defined before this statement',
          ),
        ]);
      }
    });
  });

  describe('counts', () => {
    test('each read statement is imported, even when it changes nothing', () => {
      const text = [
        'CREATE TABLE t (a int);',
        'CREATE TABLE t (a int);',
        'ALTER TABLE nope ADD COLUMN b int;',
        'CREATE INDEX i ON nope (a);',
        "COMMENT ON TABLE nope IS 'x';",
        'DROP TABLE nope;',
        'SET search_path = public;',
        'ALTER SEQUENCE s OWNED BY t.a;',
        'CREATE TABLE u (a int,, b int);',
        'SET x = 1;',
        'CREATE VIEW v AS SELECT 1;',
      ].join('\n');
      const result = importDdl(text, pg);
      expect(result.counts).toMatchObject({
        statements: { imported: 8, ignored: 1, unsupported: 1, unparsed: 1 },
        entities: 1,
        attributes: 1,
      });
    });

    test('mysql: USE is imported', () => {
      expect(
        importDdl(
          'USE db; CREATE TABLE t (a int, b int); CREATE TABLE u (c int)',
          my,
        ).counts,
      ).toMatchObject({
        statements: { imported: 3, ignored: 0, unsupported: 0, unparsed: 0 },
        entities: 2,
        attributes: 3,
      });
    });

    test('the model has model.yaml with the options and the entities in id order', () => {
      const result = importDdl(
        'CREATE TABLE b (x int); CREATE TABLE a (x int)',
        pg,
        { modelId: 'shop', modelName: '상점' },
      );
      expect(result.model!.manifest).toEqual({
        file: 'model.yaml',
        data: {
          formatVersion: '0.1',
          id: 'shop',
          name: '상점',
          targets: [{ dbms: 'postgresql' }],
        },
      });
      expect(result.model!.dir).toBe('');
      expect(result.model!.entities.map((e) => e.file)).toEqual([
        'entities/a.yaml',
        'entities/b.yaml',
      ]);
      expect(result.model!.subtypes).toEqual([]);
      expect(result.model!.dictionaries).toEqual([]);
      expect(
        importDdl('CREATE TABLE a (x int)', my).model!.manifest!.data,
      ).toEqual({
        formatVersion: '0.1',
        id: 'imported',
        name: 'imported',
        targets: [{ dbms: 'mysql' }],
      });
    });
  });
});

/** The catalog a text leaves, read as `importDdl` reads it. */
function catalogOf(text: string, d: DdlImportDialect): Catalog {
  const catalog = new Catalog(d, () => {});
  for (const statement of splitStatements(text, d)) {
    if (statement.type !== 'read') continue;
    const parsed = parseStatement(statement.read, statement.tokens, d);
    if (!(parsed instanceof Unparsed)) catalog.apply(parsed);
  }
  return catalog;
}

describe('테이블과 이름: 단계 2 리뷰', () => {
  describe('찾기는 맵으로 (FR-15)', () => {
    const N = 1000;

    test('mysql: a column is found without a scan of the columns', () => {
      const lines = ['CREATE TABLE t (c0 int);'];
      for (let k = 1; k <= N; k += 1) {
        lines.push(`ALTER TABLE t ADD COLUMN C${k} int;`);
      }
      for (let k = 1; k <= N; k += 1) {
        lines.push(`ALTER TABLE t MODIFY c${k} bigint;`);
      }
      const catalog = catalogOf(lines.join('\n'), my);
      expect(catalog.remaining()[0]!.columns).toHaveLength(N + 1);
      expect(catalog.foldedNames).toBeLessThanOrEqual(10 * lines.length);
    });

    test('postgresql: a long search path is not walked for each lookup', () => {
      const path = Array.from({ length: N }, (_, k) => `s${k}`);
      const lines = [
        `SET search_path = ${path.join(', ')};`,
        'CREATE TABLE t (a int);',
      ];
      for (let k = 0; k < N; k += 1) lines.push("COMMENT ON TABLE t IS 'x';");
      const catalog = catalogOf(lines.join('\n'), pg);
      expect(catalog.remaining()[0]!.schema).toBe('s0');
      expect(catalog.foldedNames).toBeLessThanOrEqual(10 * (lines.length + N));
    });

    test('postgresql: the first schema of the path that has the table wins, whatever order they were made in', () => {
      const result = importDdl(
        "CREATE TABLE c.t (a int); CREATE TABLE b.t (a int); CREATE TABLE t (a int); SET search_path = a, b, c; COMMENT ON TABLE t IS 'x';",
        pg,
      );
      expect(
        entitiesOf(result).map((e) => [e.physical?.schema, e.nameSource]),
      ).toEqual([
        ['b', 'comment'],
        ['c', 'inferred'],
        [undefined, 'inferred'],
      ]);
    });
  });

  describe('살아남은 변이', () => {
    test('postgresql: a table with no schema is ordered first (M04)', () => {
      const result = importDdl(
        'CREATE TABLE crm.member (a int); CREATE TABLE member (a int); CREATE TABLE crm_member (a int);',
        pg,
      );
      expect(
        entitiesOf(result).map((e) => [e.id, e.physical?.schema ?? null]),
      ).toEqual([
        ['crm_member', null],
        ['crm_member_2', 'crm'],
        ['member', null],
      ]);
    });

    test('mysql: a comment of U+3000 alone is a name (M06)', () => {
      const result = importDdl("CREATE TABLE t (a int COMMENT '　');", my);
      expect(attributesOf(result, 't')).toEqual([
        { id: 'a', name: '　', nameSource: 'comment', column: 'a' },
      ]);
    });

    test('postgresql: DROP TABLE drops the first table found only (M07)', () => {
      const result = importDdl(
        'CREATE TABLE t (x int); CREATE TABLE s.t (y int); SET search_path = s; DROP TABLE t;',
        pg,
      );
      expect(entitiesOf(result).map((e) => e.physical)).toEqual([
        { name: 't' },
      ]);
      expect(attributeIds(result, 't')).toEqual(['x']);
    });

    test('postgresql: a name not imported is found through the search path (M09)', () => {
      const text =
        'CREATE TABLE t (a int); SET search_path = s; CREATE VIEW v AS SELECT 1; ALTER TABLE v ADD y int;';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unsupported-statement',
          text,
          'CREATE VIEW',
          'CREATE VIEW is not imported',
        ),
      ]);
    });
  });
});

describe('테이블과 이름: 수정분 재리뷰', () => {
  const N = 1000;

  test('postgresql: an unqualified name in many schemas is not looked for in each of them per statement (F3)', () => {
    const schemas = Array.from({ length: N }, (_, k) => `s${k}`);
    const lines = schemas.map((s) => `CREATE TABLE ${s}.t (a int);`);
    lines.push(`SET search_path = ${[...schemas].reverse().join(', ')};`);
    for (let k = 0; k < N; k += 1) lines.push(`ALTER TABLE t ADD c${k} int;`);
    const catalog = catalogOf(lines.join('\n'), pg);
    const found = catalog.remaining().find((t) => t.schema === `s${N - 1}`)!;
    expect(found.columns).toHaveLength(N + 1);
    expect(catalog.schemasLookedAt).toBeLessThanOrEqual(10 * lines.length);
  });

  test('postgresql: a table made or dropped later is seen by the next lookup', () => {
    const text = [
      'CREATE TABLE b.t (a int);',
      'SET search_path = a, b;',
      'ALTER TABLE t ADD x int;',
      'CREATE TABLE a.t (a int);',
      'ALTER TABLE t ADD y int;',
      'DROP TABLE a.t;',
      'ALTER TABLE t ADD z int;',
    ].join('\n');
    const catalog = catalogOf(text, pg);
    expect(
      catalog.remaining().map((t) => t.columns.map((c) => c.name)),
    ).toEqual([['a', 'x', 'z']]);
  });

  test('postgresql: SET search_path TO r, s, r finds r.t (surviving mutant 3)', () => {
    const text =
      'CREATE TABLE s.t (a int); CREATE TABLE r.t (a int); SET search_path TO r, s, r; ALTER TABLE t ADD c int;';
    const catalog = catalogOf(text, pg);
    expect(
      catalog.remaining().map((t) => [t.schema, t.columns.map((c) => c.name)]),
    ).toEqual([
      ['s', ['a']],
      ['r', ['a', 'c']],
    ]);
  });
});

describe('테이블과 이름: 단계 5 리뷰', () => {
  test('mysql: the keys of SERIAL columns are added without a walk of the keys per column (K2)', () => {
    const N = 2000;
    const columns = Array.from({ length: N }, (_, k) => `c${k} SERIAL`);
    const catalog = catalogOf(
      `CREATE TABLE t (a int, ${columns.join(', ')}, UNIQUE KEY C5 (c7), PRIMARY KEY (c3));`,
      my,
    );
    const table = catalog.remaining()[0]!;
    const imported: ImportedKey[] = [
      { kind: 'primary', columns: [table.columns[4]!] },
      { kind: 'alternate', name: 'C5', columns: [table.columns[8]!] },
    ];
    let reads = 0;
    const counted = new Proxy(imported, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    addSerialKeys(
      table,
      counted,
      (column) => column.name !== 'a',
      (name) => catalog.columnKey(name),
    );
    expect(imported).toHaveLength(2 + N - 2);
    // c3 and c7 are held; c5 is named C5 already, so its key has no name.
    expect(imported.find((k) => k.columns[0]!.name === 'c5')!.name).toBe(
      undefined,
    );
    expect(imported.find((k) => k.columns[0]!.name === 'c6')!.name).toBe('c6');
    expect(reads).toBeLessThanOrEqual(10 * N);
  });
});

describe('테이블과 이름: 단계 8 리뷰', () => {
  const N = 1000;

  test.each([
    [pg, (s: string) => `SET search_path = ${s};`],
    [my, (s: string) => `USE ${s};`],
  ] as const)(
    '%s: tables made after many cached search paths do not walk them (R1)',
    (d, select) => {
      const lines = ['CREATE TABLE z.t (id int PRIMARY KEY);'];
      for (let k = 0; k < N; k += 1) {
        lines.push(select(`s${k}`), 'DROP TABLE IF EXISTS t;');
      }
      for (let k = 0; k < N; k += 1) {
        lines.push(`CREATE TABLE s${k}.t (id int PRIMARY KEY);`);
      }
      const catalog = catalogOf(lines.join('\n'), d);
      expect(catalog.remaining()).toHaveLength(N + 1);
      expect(catalog.schemasLookedAt).toBeLessThanOrEqual(10 * lines.length);
    },
  );

  test('postgresql: the same search path again and again is one cached path (F7)', () => {
    const lines: string[] = [];
    for (let k = 0; k < N; k += 1) {
      lines.push('SET search_path = s0;', 'DROP TABLE IF EXISTS t;');
    }
    for (let k = 0; k < N; k += 1) lines.push(`CREATE TABLE s${k}.t (a int);`);
    const catalog = catalogOf(lines.join('\n'), pg);
    expect(catalog.remaining()).toHaveLength(N);
    expect(catalog.schemasLookedAt).toBeLessThanOrEqual(10 * lines.length);
  });

  test('postgresql: a path shorter than the schemas of a name finds its first schema (F6)', () => {
    const result = importDdl(
      'CREATE TABLE a.t (id int PRIMARY KEY); CREATE TABLE b.t (id int PRIMARY KEY); CREATE TABLE c.t (id int PRIMARY KEY); SET search_path = a, b; CREATE TABLE x.k (id int REFERENCES t (id));',
      pg,
    );
    expect(result.issues).toEqual([]);
    const parent = result.model!.relationships[0]!.data.parent;
    expect(
      entitiesOf(result).find((e) => e.id === parent)!.physical?.schema,
    ).toBe('a');
  });

  test('postgresql: a table made after a path was cached is seen by it, and one dropped is not', () => {
    const text = [
      'CREATE TABLE c.t (a int);',
      'SET search_path = a, b, c;',
      'ALTER TABLE t ADD x int;',
      'CREATE TABLE b.t (a int);',
      'CREATE TABLE a.t (a int);',
      'ALTER TABLE t ADD y int;',
      'DROP TABLE t;',
      'ALTER TABLE t ADD z int;',
      'CREATE TABLE a.t (a int);',
      'ALTER TABLE t ADD w int;',
    ].join('\n');
    const catalog = catalogOf(text, pg);
    expect(
      catalog.remaining().map((t) => [t.schema, t.columns.map((c) => c.name)]),
    ).toEqual([
      ['c', ['a', 'x']],
      ['b', ['a', 'z']],
      ['a', ['a', 'w']],
    ]);
  });
});

describe('테이블과 이름: 최종 리뷰', () => {
  test('postgresql: 130,000 schemas of one table name are left without a RangeError (FR-01)', () => {
    const n = 130_000;
    const lines = Array.from(
      { length: n },
      (_, k) => `CREATE TABLE s${k}.t (a int);`,
    );
    const catalog = catalogOf(lines.join('\n'), pg);
    const remaining = catalog.remaining();
    expect(remaining).toHaveLength(n);
    expect(remaining[n - 1]!.schema).toBe(`s${n - 1}`);
  });
});
