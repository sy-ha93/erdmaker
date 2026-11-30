import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import type { AttributeData, RelationshipData } from '../model/types.js';
import {
  buildRelationships,
  dropForeignKeyIndexes,
  resolveForeignKeys,
  type ForeignKeyWork,
} from './build/foreign-keys.js';
import { resolveKeys, type ImportedKey } from './build/keys.js';
import { Unparsed } from './cursor.js';
import { importDdl } from './import.js';
import { parseStatement } from './parser.js';
import { splitStatements } from './statements.js';
import { Catalog, type Column, type Table } from './tables.js';
import type { DdlImport, DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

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

const imported = (text: string, dialect: DdlImportDialect): DdlImport => {
  const result = importDdl(text, dialect);
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  return result;
};

const relationshipsOf = (result: DdlImport): RelationshipData[] => {
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  return result.model!.relationships.map((r) => r.data);
};

/** The attribute of the column `column` of the entity `entity`. */
const attributeOf = (
  result: DdlImport,
  entity: string,
  column: string,
): AttributeData => {
  const found = result
    .model!.entities.find((e) => e.data.id === entity)!
    .data.attributes.find((a) => a.physical?.name === column);
  if (!found) throw new Error(`no column ${column} in ${entity}`);
  return found;
};

/** `migratedFrom` and `rolenamed` of an attribute. */
const migrated = (attribute: AttributeData) => ({
  migratedFrom: attribute.migratedFrom,
  rolenamed: attribute.rolenamed,
});

const P = 'CREATE TABLE p (id int PRIMARY KEY);';
const P2 = 'CREATE TABLE p (x int, y int, PRIMARY KEY (x, y));';

describe('FK와 관계', () => {
  describe('풀기 (FR-08의 표)', () => {
    /** An FK that is dropped: its one issue, no relationship, and the columns stay. */
    const dropped = (
      text: string,
      dialect: DdlImportDialect,
      issue: DdlImportIssue,
      columns: string[],
    ) => {
      const result = imported(text, dialect);
      expect(result.issues).toEqual([issue]);
      expect(relationshipsOf(result)).toEqual([]);
      const child = result.model!.entities.find((e) => e.data.id === 'c')!;
      expect(child.data.attributes.map((a) => a.physical?.name)).toEqual(
        columns,
      );
      for (const attribute of child.data.attributes) {
        expect(attribute.migratedFrom).toBeUndefined();
      }
    };

    test.each(both)('%s 1: the parent table is not found', (d) => {
      const text =
        'CREATE TABLE c (id int PRIMARY KEY, pid int, CONSTRAINT fk FOREIGN KEY (pid) REFERENCES nope (id));';
      dropped(
        text,
        d,
        warning(
          'foreign-key-unknown-table',
          text,
          'CONSTRAINT',
          'foreign key "fk" of table "c": table "nope" is not defined in the input',
        ),
        ['id', 'pid'],
      );
    });

    test('postgresql 1: a column clause with a schema, at REFERENCES', () => {
      const text = 'CREATE TABLE c (pid int REFERENCES s.nope (id));';
      dropped(
        text,
        pg,
        warning(
          'foreign-key-unknown-table',
          text,
          'REFERENCES',
          'a foreign key of table "c": table "s.nope" is not defined in the input',
        ),
        ['pid'],
      );
    });

    test('postgresql 1: the current schema is not put on the parent not found', () => {
      const text =
        'SET search_path = s; CREATE TABLE c (pid int REFERENCES nope);';
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-unknown-table',
          text,
          'REFERENCES',
          'a foreign key of table "s.c": table "nope" is not defined in the input',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
    });

    test.each(both)('%s 2: a child column is missing', (d) => {
      const text = `${P} CREATE TABLE c (pid int, CONSTRAINT fk FOREIGN KEY (zz) REFERENCES p (id));`;
      dropped(
        text,
        d,
        warning(
          'unknown-column',
          text,
          'CONSTRAINT',
          'foreign key "fk" of table "c": table "c" has no column "zz"',
        ),
        ['pid'],
      );
    });

    test.each(both)(
      '%s 2: a parent column is missing, named with the parent',
      (d) => {
        const text = `${P} CREATE TABLE c (pid int, CONSTRAINT fk FOREIGN KEY (pid) REFERENCES p (zz));`;
        dropped(
          text,
          d,
          warning(
            'unknown-column',
            text,
            'CONSTRAINT',
            'foreign key "fk" of table "c": table "p" has no column "zz"',
          ),
          ['pid'],
        );
      },
    );

    test.each(both)('%s 2: with both missing, the child column first', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (zz) REFERENCES p (yy));`;
      dropped(
        text,
        d,
        warning(
          'unknown-column',
          text,
          'FOREIGN',
          'a foreign key of table "c": table "c" has no column "zz"',
        ),
        ['pid'],
      );
    });

    test.each(both)('%s 3: no parent columns and no primary key', (d) => {
      const text =
        'CREATE TABLE p (id int UNIQUE); CREATE TABLE c (pid int, CONSTRAINT fk FOREIGN KEY (pid) REFERENCES p);';
      dropped(
        text,
        d,
        warning(
          'foreign-key-no-key',
          text,
          'CONSTRAINT',
          'foreign key "fk" of table "c": table "p" has no primary key',
        ),
        ['pid'],
      );
    });

    test.each([
      [
        P,
        'FOREIGN KEY (a, b) REFERENCES p (id)',
        '2 column(s) reference 1 column(s)',
      ],
      [P2, 'FOREIGN KEY (a) REFERENCES p', '1 column(s) reference 2 column(s)'],
      [
        P2,
        'FOREIGN KEY (a, a) REFERENCES p (x, y)',
        'column "a" is listed twice',
      ],
      [
        P2,
        'FOREIGN KEY (a, b) REFERENCES p (x, x)',
        'column "x" is listed twice',
      ],
    ])('4: %s with %s', (parent, fk, reason) => {
      for (const d of both) {
        const text = `${parent} CREATE TABLE c (a int, b int, ${fk});`;
        dropped(
          text,
          d,
          warning(
            'foreign-key-invalid',
            text,
            'FOREIGN',
            `a foreign key of table "c": ${reason}`,
          ),
          ['a', 'b'],
        );
      }
    });

    test('mysql 4: the same column written in two cases is listed twice, by its defined name', () => {
      const text = `${P2} CREATE TABLE c (a int, b int, FOREIGN KEY (a, A) REFERENCES p (x, y));`;
      dropped(
        text,
        my,
        warning(
          'foreign-key-invalid',
          text,
          'FOREIGN',
          'a foreign key of table "c": column "a" is listed twice',
        ),
        ['a', 'b'],
      );
    });

    test('postgresql 5: no key on the parent columns (an index is not a key)', () => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY, x int, y int); CREATE INDEX ix ON p (x); CREATE TABLE c (a int, b int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES p (x), CONSTRAINT fk2 FOREIGN KEY (a, b) REFERENCES p (x, y));';
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-no-key',
          text,
          'CONSTRAINT fk ',
          'foreign key "fk" of table "c": table "p" has no primary key or unique key on (x)',
        ),
        warning(
          'foreign-key-no-key',
          text,
          'CONSTRAINT fk2',
          'foreign key "fk2" of table "c": table "p" has no primary key or unique key on (x, y)',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
    });

    test('mysql 5: no key on the parent columns (a KEY is not a key)', () => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY, x int, KEY ix (x)); CREATE TABLE c (a int, FOREIGN KEY (a) REFERENCES p (x));';
      dropped(
        text,
        my,
        warning(
          'foreign-key-no-key',
          text,
          'FOREIGN',
          'a foreign key of table "c": table "p" has no primary key or unique key on (x)',
        ),
        ['a'],
      );
    });

    test.each(both)('%s 6: a column references itself', (d) => {
      const text =
        'CREATE TABLE t (id int PRIMARY KEY, CONSTRAINT f FOREIGN KEY (id) REFERENCES t (id));';
      const result = imported(text, d);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-not-representable',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "t": column "id" references itself',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
    });

    test.each(both)(
      '%s 6: one pair of a composite key references itself',
      (d) => {
        const text =
          'CREATE TABLE t (a int, b int, c int, PRIMARY KEY (a, c), FOREIGN KEY (a, b) REFERENCES t (a, c));';
        const result = imported(text, d);
        expect(result.issues).toEqual([
          warning(
            'foreign-key-not-representable',
            text,
            'FOREIGN',
            'a foreign key of table "t": column "a" references itself',
          ),
        ]);
        expect(relationshipsOf(result)).toEqual([]);
      },
    );

    test.each(both)(
      '%s 7: part of it is the whole one-column primary key',
      (d) => {
        const text = `${P2} CREATE TABLE c (a int PRIMARY KEY, b int, CONSTRAINT f FOREIGN KEY (a, b) REFERENCES p (x, y));`;
        dropped(
          text,
          d,
          warning(
            'foreign-key-not-representable',
            text,
            'CONSTRAINT',
            'foreign key "f" of table "c": only part of it is in the primary key of table "c", and that part is the whole primary key',
          ),
          ['a', 'b'],
        );
      },
    );

    test.each(both)('%s 7 is not for a primary key of two columns', (d) => {
      const text = `${P2} CREATE TABLE c (a int, b int NOT NULL, z int, PRIMARY KEY (a, z), FOREIGN KEY (a, b) REFERENCES p (x, y));`;
      const result = imported(text, d);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([
        { id: 'p_c', kind: 'non-identifying', parent: 'p', child: 'c' },
      ]);
    });

    test.each(both)('%s: the first reason wins (2 before 4)', (d) => {
      const text = `${P} CREATE TABLE c (a int, FOREIGN KEY (a, zz) REFERENCES p (id));`;
      dropped(
        text,
        d,
        warning(
          'unknown-column',
          text,
          'FOREIGN',
          'a foreign key of table "c": table "c" has no column "zz"',
        ),
        ['a'],
      );
    });

    test.each(both)('%s: the parent columns are a set (5)', (d) => {
      const text = `${P2} CREATE TABLE c (a int, b int, FOREIGN KEY (b, a) REFERENCES p (y, x));`;
      const result = imported(text, d);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([
        {
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
          cardinality: { parent: 'zero-or-one' },
        },
      ]);
      expect(attributeOf(result, 'c', 'a').migratedFrom).toEqual([
        { relationship: 'p_c', attribute: 'x' },
      ]);
      expect(attributeOf(result, 'c', 'b').migratedFrom).toEqual([
        { relationship: 'p_c', attribute: 'y' },
      ]);
    });
  });

  describe('parentKey', () => {
    test.each(both)(
      '%s: the primary key comes before an alternate key on the same columns',
      (d) => {
        const text =
          'CREATE TABLE p (id int PRIMARY KEY, UNIQUE (id)); CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id));';
        const [relationship] = relationshipsOf(imported(text, d));
        expect(relationship!.parentKey).toBeUndefined();
      },
    );

    test.each(both)('%s: the first alternate key in the key list', (d) => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY, x int, CONSTRAINT u2 UNIQUE (x), CONSTRAINT u1 UNIQUE (x)); CREATE TABLE c (px int, FOREIGN KEY (px) REFERENCES p (x));';
      const result = imported(text, d);
      expect(relationshipsOf(result)).toEqual([
        {
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
          cardinality: { parent: 'zero-or-one' },
          parentKey: 'u2',
        },
      ]);
    });

    test.each(both)('%s: an unnamed alternate key gives its id', (d) => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY, x int UNIQUE); CREATE TABLE c (px int NOT NULL, FOREIGN KEY (px) REFERENCES p (x));';
      expect(relationshipsOf(imported(text, d))).toEqual([
        {
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
          parentKey: 'ak',
        },
      ]);
    });

    test('postgresql: REFERENCES p with no columns takes the primary key', () => {
      const text = `${P} CREATE TABLE c (pid int NOT NULL REFERENCES p);`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([
        { id: 'p_c', kind: 'non-identifying', parent: 'p', child: 'c' },
      ]);
      expect(attributeOf(result, 'c', 'pid').migratedFrom).toEqual([
        { relationship: 'p_c', attribute: 'id' },
      ]);
    });

    test('mysql: FOREIGN KEY … REFERENCES p with no columns takes the primary key', () => {
      const text = `${P2} CREATE TABLE c (a int NOT NULL, b int NOT NULL, FOREIGN KEY (a, b) REFERENCES p);`;
      const result = imported(text, my);
      expect(relationshipsOf(result)).toEqual([
        { id: 'p_c', kind: 'non-identifying', parent: 'p', child: 'c' },
      ]);
      expect(attributeOf(result, 'c', 'b').migratedFrom).toEqual([
        { relationship: 'p_c', attribute: 'y' },
      ]);
    });
  });

  describe('식별과 카디널리티', () => {
    const shape = (result: DdlImport) =>
      relationshipsOf(result).map(({ kind, cardinality }) => ({
        kind,
        cardinality,
      }));

    test.each(both)('%s: all of it in the primary key is identifying', (d) => {
      const text = `${P} CREATE TABLE c (pid int, n int, PRIMARY KEY (pid, n), FOREIGN KEY (pid) REFERENCES p (id));`;
      expect(shape(imported(text, d))).toEqual([
        { kind: 'identifying', cardinality: undefined },
      ]);
    });

    test.each(both)(
      '%s: the whole primary key is identifying and zero-or-one for the child',
      (d) => {
        const text = `${P} CREATE TABLE c (id int, PRIMARY KEY (id), FOREIGN KEY (id) REFERENCES p (id));`;
        expect(shape(imported(text, d))).toEqual([
          { kind: 'identifying', cardinality: { child: 'zero-or-one' } },
        ]);
      },
    );

    test.each(both)(
      '%s: part of a primary key of two columns is non-identifying',
      (d) => {
        const text = `${P2} CREATE TABLE c (a int, b int NOT NULL, z int, PRIMARY KEY (a, z), FOREIGN KEY (a, b) REFERENCES p (x, y));`;
        expect(shape(imported(text, d))).toEqual([
          { kind: 'non-identifying', cardinality: undefined },
        ]);
      },
    );

    test.each(both)(
      '%s: none of it in the primary key, NOT NULL: no cardinality',
      (d) => {
        const text = `${P} CREATE TABLE c (id int PRIMARY KEY, pid int NOT NULL, FOREIGN KEY (pid) REFERENCES p (id));`;
        expect(shape(imported(text, d))).toEqual([
          { kind: 'non-identifying', cardinality: undefined },
        ]);
      },
    );

    test.each(both)(
      '%s: a column that allows NULL is zero-or-one for the parent',
      (d) => {
        const text = `${P} CREATE TABLE c (id int PRIMARY KEY, pid int, FOREIGN KEY (pid) REFERENCES p (id));`;
        expect(shape(imported(text, d))).toEqual([
          { kind: 'non-identifying', cardinality: { parent: 'zero-or-one' } },
        ]);
      },
    );

    test.each(both)(
      '%s: the columns of a unique key are zero-or-one for the child',
      (d) => {
        const text = `${P} CREATE TABLE c (id int PRIMARY KEY, pid int NOT NULL UNIQUE, FOREIGN KEY (pid) REFERENCES p (id));`;
        expect(shape(imported(text, d))).toEqual([
          { kind: 'non-identifying', cardinality: { child: 'zero-or-one' } },
        ]);
      },
    );

    test.each(both)('%s: both', (d) => {
      const text = `${P} CREATE TABLE c (id int PRIMARY KEY, pid int UNIQUE, FOREIGN KEY (pid) REFERENCES p (id));`;
      expect(shape(imported(text, d))).toEqual([
        {
          kind: 'non-identifying',
          cardinality: { parent: 'zero-or-one', child: 'zero-or-one' },
        },
      ]);
    });
  });

  describe('참조 동작', () => {
    test.each([
      ['CASCADE', 'cascade'],
      ['RESTRICT', 'restrict'],
      ['SET NULL', 'set-null'],
      ['SET DEFAULT', 'set-default'],
      ['NO ACTION', 'none'],
    ])('ON DELETE and ON UPDATE %s are %s', (written, action) => {
      for (const d of both) {
        for (const [on, key] of [
          ['DELETE', 'parentDelete'],
          ['UPDATE', 'parentUpdate'],
        ] as const) {
          const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) ON ${on} ${written});`;
          const result = imported(text, d);
          expect(result.issues).toEqual([]);
          expect(relationshipsOf(result)[0]!.referentialIntegrity).toEqual({
            [key]: action,
          });
        }
      }
    });

    test.each(both)('%s: both clauses', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) ON UPDATE RESTRICT ON DELETE CASCADE);`;
      expect(
        relationshipsOf(imported(text, d))[0]!.referentialIntegrity,
      ).toEqual({ parentDelete: 'cascade', parentUpdate: 'restrict' });
    });

    test.each(both)('%s: no clause, no referentialIntegrity', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id));`;
      expect(
        relationshipsOf(imported(text, d))[0]!.referentialIntegrity,
      ).toBeUndefined();
    });
  });

  describe('MATCH (decision 46)', () => {
    test.each(both)('%s: MATCH SIMPLE keeps both actions, silently', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) MATCH SIMPLE ON DELETE CASCADE ON UPDATE SET NULL);`;
      const result = imported(text, d);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)[0]!.referentialIntegrity).toEqual({
        parentDelete: 'cascade',
        parentUpdate: 'set-null',
      });
    });

    test.each(both)('%s: MATCH FULL keeps the action and warns once', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) MATCH FULL ON DELETE CASCADE);`;
      const result = imported(text, d);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'FOREIGN',
          'a foreign key of table "c": MATCH FULL is not imported',
        ),
      ]);
      expect(relationshipsOf(result)[0]!.referentialIntegrity).toEqual({
        parentDelete: 'cascade',
      });
    });

    test.each(both)('%s: MATCH PARTIAL', (d) => {
      const text = `${P} CREATE TABLE c (pid int, CONSTRAINT f FOREIGN KEY (pid) REFERENCES p (id) MATCH PARTIAL);`;
      expect(imported(text, d).issues).toEqual([
        warning(
          'option-ignored',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": MATCH PARTIAL is not imported',
        ),
      ]);
    });
  });

  describe('FK의 옵션 (postgresql)', () => {
    test('DEFERRABLE INITIALLY DEFERRED: two warnings, the relationship stays', () => {
      const text = `${P} CREATE TABLE c (pid int, CONSTRAINT f FOREIGN KEY (pid) REFERENCES p (id) DEFERRABLE INITIALLY DEFERRED);`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": DEFERRABLE is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": INITIALLY DEFERRED is not imported',
        ),
      ]);
      expect(relationshipsOf(result)).toHaveLength(1);
    });

    test('NOT DEFERRABLE INITIALLY IMMEDIATE is silent', () => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) NOT DEFERRABLE INITIALLY IMMEDIATE);`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toHaveLength(1);
    });

    test('NOT VALID of ALTER TABLE … ADD, at the token after ADD', () => {
      const text = `${P} CREATE TABLE c (pid int); ALTER TABLE c ADD CONSTRAINT f FOREIGN KEY (pid) REFERENCES p (id) NOT VALID;`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": NOT VALID is not imported',
        ),
      ]);
      expect(relationshipsOf(result)).toHaveLength(1);
    });

    test.each([
      ['SET NULL', 'set-null'],
      ['SET DEFAULT', 'set-default'],
    ])('the column list of ON DELETE %s', (written, action) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id) ON DELETE ${written} (pid));`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'FOREIGN',
          `a foreign key of table "c": the column list of ${written} is not imported`,
        ),
      ]);
      expect(relationshipsOf(result)[0]!.referentialIntegrity).toEqual({
        parentDelete: action,
      });
    });

    test('the option warning of an FK is given when it is read, even if the FK is dropped', () => {
      const text =
        'CREATE TABLE c (pid int, CONSTRAINT f FOREIGN KEY (pid) REFERENCES nope (id) DEFERRABLE);';
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-unknown-table',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": table "nope" is not defined in the input',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT',
          'foreign key "f" of table "c": DEFERRABLE is not imported',
        ),
      ]);
    });

    test('REFERENCES p DEFERRABLE in a column: a relationship, a warning, nothing in the type', () => {
      const text = `${P} CREATE TABLE c (pid int REFERENCES p DEFERRABLE);`;
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'REFERENCES',
          'a foreign key of table "c": DEFERRABLE is not imported',
        ),
      ]);
      expect(relationshipsOf(result)).toHaveLength(1);
      const pid = attributeOf(result, 'c', 'pid');
      expect(pid.type).toEqual({ base: 'integer' });
      expect(pid.physical).toEqual({ name: 'pid' });
    });
  });

  describe('한정되지 않은 부모 (decision 40)', () => {
    test('postgresql: the search path of the statement, not the schema of the child', () => {
      const text =
        'CREATE TABLE a.p (id int PRIMARY KEY); CREATE TABLE b.p (id int PRIMARY KEY); SET search_path = b, a; CREATE TABLE a.c (pid int REFERENCES p (id));';
      const result = imported(text, pg);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([
        {
          id: 'b_p_c',
          kind: 'non-identifying',
          parent: 'b_p',
          child: 'c',
          cardinality: { parent: 'zero-or-one' },
        },
      ]);
    });

    test('postgresql: a path of public only does not find a.p', () => {
      const text =
        'CREATE TABLE a.p (id int PRIMARY KEY); SET search_path = public; CREATE TABLE a.c (pid int REFERENCES p (id));';
      const result = imported(text, pg);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-unknown-table',
          text,
          'REFERENCES',
          'a foreign key of table "a.c": table "p" is not defined in the input',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
    });

    test('mysql: the schema of the child, not USE', () => {
      const text =
        'CREATE TABLE xa.p (id int PRIMARY KEY); CREATE TABLE xb.p (id int PRIMARY KEY); USE xb; CREATE TABLE xa.c (pid int, FOREIGN KEY (pid) REFERENCES p (id));';
      const result = imported(text, my);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result).map((r) => r.parent)).toEqual(['xa_p']);
    });

    test('mysql: xb.p is not found for a child in xa', () => {
      const text =
        'CREATE TABLE xb.p (id int PRIMARY KEY); USE xb; CREATE TABLE xa.c (pid int, FOREIGN KEY (pid) REFERENCES p (id));';
      const result = imported(text, my);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-unknown-table',
          text,
          'FOREIGN',
          'a foreign key of table "xa.c": table "p" is not defined in the input',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
    });

    test('mysql: a child with no schema finds the parent with no schema', () => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES P (id));`;
      expect(relationshipsOf(imported(text, my)).map((r) => r.parent)).toEqual([
        'p',
      ]);
    });
  });

  describe('MySQL의 인덱스 이름과 컬럼 절', () => {
    test('FOREIGN KEY idx (a): an unnamed relationship and no key', () => {
      const text = `${P} CREATE TABLE c (a int, FOREIGN KEY idx (a) REFERENCES p (id));`;
      const result = imported(text, my);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([
        {
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
          cardinality: { parent: 'zero-or-one' },
        },
      ]);
      expect(
        result.model!.entities.find((e) => e.data.id === 'c')!.data.keys,
      ).toBeUndefined();
    });

    test('CONSTRAINT cn FOREIGN KEY idx2 (a) is named cn', () => {
      const text = `${P} CREATE TABLE c (a int, CONSTRAINT cn FOREIGN KEY idx2 (a) REFERENCES p (id));`;
      const result = imported(text, my);
      expect(relationshipsOf(result).map((r) => [r.id, r.physical])).toEqual([
        ['cn', { name: 'cn' }],
      ]);
    });

    test('KEY idx (a) with an unnamed FOREIGN KEY (a) stays', () => {
      const text = `${P} CREATE TABLE c (a int, KEY idx (a), FOREIGN KEY (a) REFERENCES p (id));`;
      const result = imported(text, my);
      expect(
        result.model!.entities.find((e) => e.data.id === 'c')!.data.keys,
      ).toEqual([
        {
          id: 'idx',
          kind: 'inversion',
          attributes: ['a'],
          physical: { name: 'idx' },
        },
      ]);
      expect(relationshipsOf(result)).toHaveLength(1);
    });

    test('REFERENCES in a column definition is no relationship', () => {
      const text = `${P} CREATE TABLE c (pid int REFERENCES p (id));`;
      const result = imported(text, my);
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'REFERENCES',
          'column "c"."pid": REFERENCES in a column definition is not a foreign key in mysql and is not imported',
        ),
      ]);
      expect(relationshipsOf(result)).toEqual([]);
      expect(attributeOf(result, 'c', 'pid').migratedFrom).toBeUndefined();
    });
  });

  describe('이주와 롤네임', () => {
    test.each(both)(
      '%s: a column in two FKs migrates from both, in relationship id order',
      (d) => {
        const text =
          'CREATE TABLE p1 (id int PRIMARY KEY); CREATE TABLE p2 (id int PRIMARY KEY); CREATE TABLE c (k int, CONSTRAINT zz FOREIGN KEY (k) REFERENCES p1 (id), CONSTRAINT aa FOREIGN KEY (k) REFERENCES p2 (id));';
        const result = imported(text, d);
        expect(result.issues).toEqual([]);
        expect(migrated(attributeOf(result, 'c', 'k'))).toEqual({
          migratedFrom: [
            { relationship: 'aa', attribute: 'id' },
            { relationship: 'zz', attribute: 'id' },
          ],
          rolenamed: true,
        });
        expect(relationshipsOf(result).map((r) => [r.id, r.parent])).toEqual([
          ['aa', 'p2'],
          ['zz', 'p1'],
        ]);
      },
    );

    test.each(both)('%s: the same name is not a rolename', (d) => {
      const text = `${P} CREATE TABLE c (id int, FOREIGN KEY (id) REFERENCES p (id));`;
      expect(migrated(attributeOf(imported(text, d), 'c', 'id'))).toEqual({
        migratedFrom: [{ relationship: 'p_c', attribute: 'id' }],
        rolenamed: undefined,
      });
    });

    test.each(both)('%s: a recursive relationship is a rolename', (d) => {
      const text =
        'CREATE TABLE e (id int PRIMARY KEY, boss int, FOREIGN KEY (boss) REFERENCES e (id));';
      const result = imported(text, d);
      expect(migrated(attributeOf(result, 'e', 'boss'))).toEqual({
        migratedFrom: [{ relationship: 'e_e', attribute: 'id' }],
        rolenamed: true,
      });
      expect(relationshipsOf(result)).toEqual([
        {
          id: 'e_e',
          kind: 'non-identifying',
          parent: 'e',
          child: 'e',
          cardinality: { parent: 'zero-or-one' },
        },
      ]);
    });

    test('mysql: only the logical name differs', () => {
      const text =
        "CREATE TABLE p (id int PRIMARY KEY COMMENT 'a'); CREATE TABLE c (id int COMMENT 'b', FOREIGN KEY (id) REFERENCES p (id));";
      expect(migrated(attributeOf(imported(text, my), 'c', 'id'))).toEqual({
        migratedFrom: [{ relationship: 'p_c', attribute: 'id' }],
        rolenamed: true,
      });
    });

    test('mysql: only physical.name differs', () => {
      const text =
        "CREATE TABLE p (id int PRIMARY KEY COMMENT 'n'); CREATE TABLE c (pid int COMMENT 'n', FOREIGN KEY (pid) REFERENCES p (id));";
      const result = imported(text, my);
      expect(attributeOf(result, 'c', 'pid').name).toBe(
        attributeOf(result, 'p', 'id').name,
      );
      expect(migrated(attributeOf(result, 'c', 'pid'))).toEqual({
        migratedFrom: [{ relationship: 'p_c', attribute: 'id' }],
        rolenamed: true,
      });
    });

    test('postgresql: the same logical name and physical.name is not a rolename', () => {
      const text = `${P} CREATE TABLE c (id int REFERENCES p); COMMENT ON COLUMN p.id IS 'n'; COMMENT ON COLUMN c.id IS 'n';`;
      expect(
        attributeOf(imported(text, pg), 'c', 'id').rolenamed,
      ).toBeUndefined();
    });
  });

  describe('NULL 허용이 섞인 FK', () => {
    test.each(both)(
      '%s: the NOT NULL column of a zero-or-one relationship',
      (d) => {
        const text = `${P2} CREATE TABLE c (a int NOT NULL, b int, CONSTRAINT f FOREIGN KEY (a, b) REFERENCES p (x, y));`;
        const result = imported(text, d);
        expect(result.issues).toEqual([
          warning(
            'foreign-key-mixed-nullability',
            text,
            'CONSTRAINT',
            'foreign key "f" of table "c": column "a" is NOT NULL but another column of the foreign key allows NULL; editing the relationship makes "a" nullable',
          ),
        ]);
        expect(relationshipsOf(result)[0]!.cardinality).toEqual({
          parent: 'zero-or-one',
        });
        expect(attributeOf(result, 'c', 'a').nullable).toBe(false);
      },
    );

    test.each(both)(
      '%s: not when the column is in another relationship that is not zero-or-one',
      (d) => {
        const text = `${P2} CREATE TABLE q (id int PRIMARY KEY); CREATE TABLE c (a int NOT NULL, b int, CONSTRAINT f FOREIGN KEY (a, b) REFERENCES p (x, y), CONSTRAINT g FOREIGN KEY (a) REFERENCES q (id));`;
        const result = imported(text, d);
        expect(result.issues).toEqual([]);
        expect(relationshipsOf(result).map((r) => r.cardinality)).toEqual([
          { parent: 'zero-or-one' },
          undefined,
        ]);
      },
    );

    test.each(both)('%s: one per relationship and column', (d) => {
      const text = `${P2} CREATE TABLE q (u int, v int, PRIMARY KEY (u, v)); CREATE TABLE c (a int NOT NULL, b int, e int, CONSTRAINT f FOREIGN KEY (a, b) REFERENCES p (x, y), CONSTRAINT g FOREIGN KEY (a, e) REFERENCES q (u, v));`;
      const result = imported(text, d);
      expect(result.issues.map((i) => [i.code, i.column])).toEqual([
        ['foreign-key-mixed-nullability', at(text, 'CONSTRAINT f').column],
        ['foreign-key-mixed-nullability', at(text, 'CONSTRAINT g').column],
      ]);
    });
  });

  describe('DROP TABLE와 뒤에 정의된 부모', () => {
    test.each(both)('%s: a parent defined later', (d) => {
      const text = `CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id)); ${P}`;
      expect(relationshipsOf(imported(text, d)).map((r) => r.parent)).toEqual([
        'p',
      ]);
    });

    test.each(both)('%s: the parent is found again after DROP TABLE', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id)); DROP TABLE p; CREATE TABLE p (id bigint PRIMARY KEY);`;
      const result = imported(text, d);
      expect(relationshipsOf(result).map((r) => r.parent)).toEqual(['p']);
      expect(attributeOf(result, 'p', 'id').physical?.types).toEqual({
        [d]: 'bigint',
      });
    });

    test.each(both)('%s: a dropped parent is not found', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id)); DROP TABLE p;`;
      const result = imported(text, d);
      expect(result.issues).toEqual([
        warning(
          'foreign-key-unknown-table',
          text,
          'FOREIGN',
          'a foreign key of table "c": table "p" is not defined in the input',
        ),
      ]);
    });

    test.each(both)('%s: DROP TABLE of the child drops its FKs', (d) => {
      const text = `${P} CREATE TABLE c (pid int, FOREIGN KEY (pid) REFERENCES p (id)); DROP TABLE c; CREATE TABLE c (pid int);`;
      const result = imported(text, d);
      expect(result.issues).toEqual([]);
      expect(relationshipsOf(result)).toEqual([]);
    });
  });

  describe('관계의 ID (FR-07, decision 23)', () => {
    test('postgresql: "ORDERS_order_ships_to" is order_ships_to', () => {
      const text =
        'CREATE TABLE address (id int PRIMARY KEY); CREATE TABLE "ORDERS" (id int PRIMARY KEY, addr int, CONSTRAINT "ORDERS_order_ships_to" FOREIGN KEY (addr) REFERENCES address (id));';
      expect(
        relationshipsOf(imported(text, pg)).map((r) => [r.id, r.physical]),
      ).toEqual([['order_ships_to', undefined]]);
    });

    test.each(both)('%s: rests that repeat keep their names', (d) => {
      const text =
        'CREATE TABLE orders (id int PRIMARY KEY); CREATE TABLE invoice (orders_id int, CONSTRAINT invoice_orders_id_fkey FOREIGN KEY (orders_id) REFERENCES orders (id)); CREATE TABLE pay (orders_id int, CONSTRAINT pay_orders_id_fkey FOREIGN KEY (orders_id) REFERENCES orders (id));';
      expect(
        relationshipsOf(imported(text, d)).map((r) => [r.id, r.physical]),
      ).toEqual([
        ['invoice_orders_id_fkey', { name: 'invoice_orders_id_fkey' }],
        ['pay_orders_id_fkey', { name: 'pay_orders_id_fkey' }],
      ]);
    });

    test.each(both)(
      '%s: two unnamed FKs are orders_pay and orders_pay_2, and come back so',
      (d) => {
        const text =
          'CREATE TABLE orders (id int PRIMARY KEY); CREATE TABLE pay (a int, b int, FOREIGN KEY (a) REFERENCES orders (id), FOREIGN KEY (b) REFERENCES orders (id));';
        const first = imported(text, d);
        expect(relationshipsOf(first).map((r) => [r.id, r.physical])).toEqual([
          ['orders_pay', undefined],
          ['orders_pay_2', undefined],
        ]);
        expect(attributeOf(first, 'pay', 'b').migratedFrom).toEqual([
          { relationship: 'orders_pay_2', attribute: 'id' },
        ]);
        const exported = exportDdl(first.model!, ddlDialects[d]);
        expect(exported.issues.filter((i) => i.severity === 'error')).toEqual(
          [],
        );
        expect(exported.text).toContain('pay_orders_pay');
        expect(exported.text).toContain('pay_orders_pay_2');
        const second = imported(exported.text, d);
        expect(relationshipsOf(second)).toEqual(relationshipsOf(first));
      },
    );

    test.each(both)('%s: the first group, a rest that is an id', (d) => {
      const text = `${P} CREATE TABLE c (pid int, CONSTRAINT c_fk1 FOREIGN KEY (pid) REFERENCES p (id));`;
      expect(
        relationshipsOf(imported(text, d)).map((r) => [r.id, r.physical]),
      ).toEqual([['fk1', undefined]]);
    });

    test.each(both)(
      '%s: the second group in the order of the input, across tables',
      (d) => {
        const text =
          'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (x int, y int); CREATE TABLE b_2 (x int, FOREIGN KEY (x) REFERENCES a (id)); ALTER TABLE b ADD FOREIGN KEY (x) REFERENCES a (id); ALTER TABLE b ADD FOREIGN KEY (y) REFERENCES a (id);';
        const result = imported(text, d);
        expect(attributeOf(result, 'b_2', 'x').migratedFrom).toEqual([
          { relationship: 'a_b_2', attribute: 'id' },
        ]);
        expect(attributeOf(result, 'b', 'x').migratedFrom).toEqual([
          { relationship: 'a_b', attribute: 'id' },
        ]);
        expect(attributeOf(result, 'b', 'y').migratedFrom).toEqual([
          { relationship: 'a_b_3', attribute: 'id' },
        ]);
      },
    );

    test('postgresql: the third group is by schema, then table, then name', () => {
      const text = `${P} CREATE TABLE sb.a (pid int, CONSTRAINT x FOREIGN KEY (pid) REFERENCES p (id)); CREATE TABLE sa.z (pid int, CONSTRAINT x FOREIGN KEY (pid) REFERENCES p (id)); CREATE TABLE y (pid int, CONSTRAINT x FOREIGN KEY (pid) REFERENCES p (id));`;
      const result = imported(text, pg);
      expect(attributeOf(result, 'y', 'pid').migratedFrom).toEqual([
        { relationship: 'x', attribute: 'id' },
      ]);
      expect(attributeOf(result, 'z', 'pid').migratedFrom).toEqual([
        { relationship: 'x_2', attribute: 'id' },
      ]);
      expect(attributeOf(result, 'a', 'pid').migratedFrom).toEqual([
        { relationship: 'x_3', attribute: 'id' },
      ]);
    });

    test.each(both)('%s: an FK named con is con_2 (decision 4)', (d) => {
      const text = `${P} CREATE TABLE t (pid int, CONSTRAINT con FOREIGN KEY (pid) REFERENCES p (id));`;
      const result = imported(text, d);
      expect(relationshipsOf(result).map((r) => [r.id, r.physical])).toEqual([
        ['con_2', { name: 'con' }],
      ]);
      expect(result.model!.relationships[0]!.file).toBe(
        'relationships/con_2.yaml',
      );
    });

    test.each(both)(
      '%s: t_con is not a made name (its rest is reserved)',
      (d) => {
        const text = `${P} CREATE TABLE t (pid int, CONSTRAINT t_con FOREIGN KEY (pid) REFERENCES p (id), CONSTRAINT t_lpt9 FOREIGN KEY (pid) REFERENCES p (id));`;
        expect(
          relationshipsOf(imported(text, d)).map((r) => [r.id, r.physical]),
        ).toEqual([
          ['t_con', { name: 't_con' }],
          ['t_lpt9', { name: 't_lpt9' }],
        ]);
      },
    );

    test.each(both)(
      '%s: the relationships are in id order with their files, and counted',
      (d) => {
        const text =
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (a int, b int, CONSTRAINT zz FOREIGN KEY (a) REFERENCES p (id), FOREIGN KEY (b) REFERENCES p (id));';
        const result = imported(text, d);
        expect(result.model!.relationships.map((r) => r.file)).toEqual([
          'relationships/p_c.yaml',
          'relationships/zz.yaml',
        ]);
        expect(result.counts.relationships).toBe(2);
      },
    );
  });
});

/**
 * Steps 2, 6 and 7 of FR-01 as `importDdl` runs them, for the structural
 * tests: the catalog the text leaves and the imported keys of its tables.
 */
function pipeline(text: string, d: DdlImportDialect) {
  const warn = () => {};
  const catalog = new Catalog(d, warn);
  for (const statement of splitStatements(text, d)) {
    if (statement.type !== 'read') continue;
    const parsed = parseStatement(statement.read, statement.tokens, d);
    if (!(parsed instanceof Unparsed)) catalog.apply(parsed);
  }
  const remaining = catalog.remaining();
  const keyed = new Map<Table, ImportedKey[]>(
    remaining.map((table) => [
      table,
      resolveKeys(
        table,
        (name) => table.columnIndex.get(catalog.columnKey(name)),
        warn,
      ),
    ]),
  );
  const work: ForeignKeyWork = { steps: 0 };
  const links = () =>
    resolveForeignKeys(remaining, keyed, catalog, d, warn, work);
  return { catalog, remaining, keyed, warn, work, links };
}

/** `list` that counts the reads of its items in `seen`. */
function counted<T>(list: T[], seen: { reads: number }): T[] {
  return new Proxy(list, {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property))
        seen.reads += 1;
      return Reflect.get(target, property, receiver);
    },
  });
}

describe('FK와 관계: 단계 6 리뷰', () => {
  const N = 1000;
  const range = (f: (k: number) => string) =>
    Array.from({ length: N }, (_, k) => f(k));

  describe('찾기는 맵으로 (FR-15)', () => {
    test('mysql: the indexes of FKs are dropped with one fold per name (L1)', () => {
      const text = [
        'CREATE TABLE p (id int PRIMARY KEY);',
        `CREATE TABLE c (a int, b int, ${range((k) => `KEY k${k} (b)`).join(', ')}, KEY f0 (a), ${range((k) => `CONSTRAINT f${k} FOREIGN KEY (a) REFERENCES p (id)`).join(', ')});`,
      ].join('\n');
      const run = pipeline(text, my);
      const links = run.links();
      expect(links).toHaveLength(N);
      const before = run.catalog.foldedNames;
      dropForeignKeyIndexes(links, run.keyed, run.catalog, run.work);
      expect(run.catalog.foldedNames - before).toBeLessThanOrEqual(3 * N);
      const child = run.remaining.find((t) => t.name === 'c')!;
      expect(run.keyed.get(child)!.map((k) => k.name)).toEqual(
        range((k) => `k${k}`),
      );
    });

    test("postgresql: a parent's keys and a child's are read once, not per FK (L2, L3)", () => {
      const text = [
        `CREATE TABLE p (id int PRIMARY KEY, ${range((k) => `u${k} int UNIQUE`).join(', ')});`,
        `CREATE TABLE c (${range((k) => `x${k} int UNIQUE REFERENCES p (u${k})`).join(', ')});`,
      ].join('\n');
      const run = pipeline(text, pg);
      const seen = { reads: 0 };
      for (const [table, keys] of run.keyed) {
        run.keyed.set(table, counted(keys, seen));
      }
      const links = run.links();
      expect(links).toHaveLength(N);
      expect(links.every((l) => l.key.kind === 'alternate')).toBe(true);
      expect(seen.reads).toBeLessThanOrEqual(4 * N);
      expect(seen.reads).toBeGreaterThan(0);
      seen.reads = 0;
      const attributes = new Map<Column, AttributeData>();
      const attributeOf = (column: Column): AttributeData => {
        let attribute = attributes.get(column);
        if (!attribute) {
          attribute = { id: column.name, name: column.name };
          attributes.set(column, attribute);
        }
        return attribute;
      };
      const relationships = buildRelationships(
        {
          links,
          ids: links.map((_, k) => ({ id: `r${k}` })),
          entityOf: (table) => ({
            id: table.name,
            name: table.name,
            attributes: [],
          }),
          attributeOf,
          keyId: (key) => key.name ?? 'k',
          keysOf: (table) => run.keyed.get(table)!,
        },
        run.warn,
        run.work,
      );
      expect(
        relationships.every((r) => r.cardinality?.child === 'zero-or-one'),
      ).toBe(true);
      expect(seen.reads).toBeLessThanOrEqual(4 * N);
      expect(seen.reads).toBeGreaterThan(0);
    });

    test('postgresql: a NOT NULL column of many zero-or-one FKs has its sources seen once (L4)', () => {
      const text = [
        `CREATE TABLE p (x int, ${range((k) => `y${k} int, UNIQUE (x, y${k})`).join(', ')}, id int PRIMARY KEY);`,
        `CREATE TABLE c (a int NOT NULL, ${range((k) => `b${k} int, FOREIGN KEY (a, b${k}) REFERENCES p (x, y${k})`).join(', ')});`,
      ].join('\n');
      const run = pipeline(text, pg);
      const links = run.links();
      expect(links).toHaveLength(N);
      const warnings: string[] = [];
      const before = run.work.steps;
      buildRelationships(
        {
          links,
          ids: links.map((_, k) => ({ id: `r${String(k).padStart(4, '0')}` })),
          entityOf: (table) => ({
            id: table.name,
            name: table.name,
            attributes: [],
          }),
          attributeOf: (() => {
            const made = new Map<Column, AttributeData>();
            return (column: Column) => {
              let attribute = made.get(column);
              if (!attribute) {
                attribute = { id: column.name, name: column.name };
                if (column.notNull) attribute.nullable = false;
                made.set(column, attribute);
              }
              return attribute;
            };
          })(),
          keyId: (key) => key.name ?? 'k',
          keysOf: (table) => run.keyed.get(table)!,
        },
        (code) => warnings.push(code),
        run.work,
      );
      expect(warnings).toEqual(range(() => 'foreign-key-mixed-nullability'));
      expect(run.work.steps - before).toBeGreaterThan(0);
      expect(run.work.steps - before).toBeLessThanOrEqual(10 * N);
    });

    test('mysql: unqualified parents in many schemas are looked for once, not per FK (L5)', () => {
      const text = [
        ...range((k) => `CREATE TABLE s${k}.p (id int PRIMARY KEY);`),
        'CREATE TABLE p (id int PRIMARY KEY);',
        ...range(
          (k) =>
            `CREATE TABLE c${k} (a int, FOREIGN KEY (a) REFERENCES p (id));`,
        ),
      ].join('\n');
      const run = pipeline(text, my);
      const links = run.links();
      expect(links).toHaveLength(N);
      expect(links.every((l) => l.parent.schema === undefined)).toBe(true);
      expect(run.catalog.schemasLookedAt).toBeLessThanOrEqual(4 * N);
    });

    test('postgresql: FKs read under search paths that take turns find their parents once per path (L6)', () => {
      const text = [
        'CREATE TABLE p (id int PRIMARY KEY);',
        ...range((k) => `CREATE TABLE s${k}.p (id int PRIMARY KEY);`),
        ...range(
          (k) =>
            `SET search_path = s${k % 2};\nCREATE TABLE c${k} (a int REFERENCES p);`,
        ),
      ].join('\n');
      const run = pipeline(text, pg);
      const links = run.links();
      expect(links.map((l) => l.parent.schema)).toEqual(
        range((k) => `s${k % 2}`),
      );
      expect(run.catalog.schemasLookedAt).toBeLessThanOrEqual(4 * N);
    });
  });

  describe('살아남은 변이', () => {
    test('a column twice in both lists names the child column (M5, D-06)', () => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY, x int); CREATE TABLE c (a int, b int, FOREIGN KEY (a, a) REFERENCES p (x, x));';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'foreign-key-invalid',
          text,
          'FOREIGN KEY',
          'a foreign key of table "c": column "a" is listed twice',
        ),
      ]);
    });

    test('mysql: an index of the FK name on its columns in another order is kept (M6)', () => {
      const result = imported(
        'CREATE TABLE p (u int, v int, PRIMARY KEY (u, v)); CREATE TABLE c (a int, b int, KEY f (b, a), CONSTRAINT f FOREIGN KEY (a, b) REFERENCES p (u, v));',
        my,
      );
      const child = result.model!.entities.find((e) => e.data.id === 'c')!;
      expect(child.data.keys).toEqual([
        {
          id: 'f',
          kind: 'inversion',
          attributes: ['b', 'a'],
          physical: { name: 'f' },
        },
      ]);
    });

    test('mysql: an inversion key on the FK columns does not make the child zero-or-one (M9)', () => {
      const result = imported(
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (a int, KEY idx (a), FOREIGN KEY (a) REFERENCES p (id));',
        my,
      );
      expect(
        result.model!.relationships.map((r) => r.data.cardinality),
      ).toEqual([{ parent: 'zero-or-one' }]);
    });

    test('postgresql: a cycle takes the type of its first column (M30)', () => {
      const result = imported(
        'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id varchar(10) PRIMARY KEY); ALTER TABLE a ADD FOREIGN KEY (id) REFERENCES b (id); ALTER TABLE b ADD FOREIGN KEY (id) REFERENCES a (id);',
        pg,
      );
      expect(
        result.model!.entities.map((e) => e.data.attributes[0]!.type),
      ).toEqual([{ base: 'integer' }, { base: 'integer' }]);
    });

    test('mysql: an auto-increment child of the same decimal type has one warning only (M36)', () => {
      const text =
        'CREATE TABLE p (id decimal(10, 2) PRIMARY KEY); CREATE TABLE c (a decimal(10, 2) AUTO_INCREMENT, UNIQUE KEY (a), FOREIGN KEY (a) REFERENCES p (id));';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'auto-increment-removed',
          text,
          'a decimal',
          'column "c"."a": the type "decimal(10, 2) AUTO_INCREMENT" generates values, but the column takes its value from a foreign key; imported as "decimal(10, 2)"',
        ),
      ]);
    });
  });
});

describe('FK와 관계: 단계 8 리뷰', () => {
  test('mysql: two foreign keys of one name drop the index named so on the columns of either (F3)', () => {
    const result = imported(
      'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (a int, b int, KEY f (b), CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id), CONSTRAINT f FOREIGN KEY (b) REFERENCES p (id));',
      my,
    );
    expect(result.counts.inversionKeys).toBe(0);
  });

  test('postgresql: a NOT NULL column in a zero-or-one foreign key and in another that is not gets no warning (F4)', () => {
    const text =
      'CREATE TABLE p (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE r (a int, b int, c int, PRIMARY KEY (a, b, c)); CREATE TABLE q (id int PRIMARY KEY); CREATE TABLE c (x int NOT NULL, y int NOT NULL, n1 int, n2 int, FOREIGN KEY (x, n1) REFERENCES p (a, b), FOREIGN KEY (x, y, n2) REFERENCES r (a, b, c), FOREIGN KEY (y) REFERENCES q (id));';
    const result = imported(text, pg);
    const message = (column: string) =>
      `a foreign key of table "c": column "${column}" is NOT NULL but another column of the foreign key allows NULL; editing the relationship makes "${column}" nullable`;
    expect(
      result.issues.filter((i) => i.code === 'foreign-key-mixed-nullability'),
    ).toEqual([
      warning('foreign-key-mixed-nullability', text, 'FOREIGN', message('x')),
      warning(
        'foreign-key-mixed-nullability',
        text,
        'FOREIGN',
        message('x'),
        2,
      ),
    ]);
  });
});

describe('FK와 관계: 최종 리뷰', () => {
  /**
   * P3 of the final review: N search paths cached for `t` and `c`, then N
   * schemas of `t`; the FKs are resolved after the text with their paths.
   */
  const manyPaths = (n: number): string[] => {
    const lines = [
      'CREATE TABLE public.t (a int PRIMARY KEY);',
      'CREATE TABLE public.c (a int);',
    ];
    for (let k = 0; k < n; k += 1) {
      lines.push(
        `SET search_path = q${k}, public;`,
        'ALTER TABLE t ALTER COLUMN a SET NOT NULL;',
        'ALTER TABLE c ADD FOREIGN KEY (a) REFERENCES t (a);',
      );
    }
    for (let k = 0; k < n; k += 1) {
      lines.push(
        `CREATE SCHEMA z${k};`,
        `CREATE TABLE z${k}.t (a int PRIMARY KEY);`,
      );
    }
    return lines;
  };

  test.each([1000, 2000])(
    'postgresql: %i search paths cached before the schemas of a name are made do not look at each new schema (FR-15)',
    (n) => {
      const lines = manyPaths(n);
      const run = pipeline(lines.join('\n'), pg);
      const links = run.links();
      expect(links).toHaveLength(n);
      expect(links.every((l) => l.parent.schema === 'public')).toBe(true);
      expect(run.catalog.schemasLookedAt).toBeLessThanOrEqual(4 * lines.length);
    },
  );

  test('postgresql: a long cached path catches up on one new schema at a time instead of looking again (FR-15)', () => {
    const N = 1000;
    const lines: string[] = [];
    for (let k = 0; k < N; k += 1) lines.push(`CREATE TABLE o${k}.t (a int);`);
    lines.push(
      'CREATE TABLE s.t (a int);',
      `SET search_path = ${Array.from({ length: N }, (_, k) => `p${k}`).join(', ')}, s;`,
    );
    for (let k = 0; k < N; k += 1) {
      lines.push(
        `CREATE TABLE x${k}.t (a int);`,
        `ALTER TABLE t ADD c${k} int;`,
      );
    }
    const run = pipeline(lines.join('\n'), pg);
    expect(run.remaining.find((t) => t.schema === 's')!.columns).toHaveLength(
      N + 1,
    );
    expect(run.catalog.schemasLookedAt).toBeLessThanOrEqual(4 * lines.length);
  });

  test('postgresql: a path cached before tables are made and dropped finds the first of its schemas each time', () => {
    const text = [
      'CREATE TABLE c.t (a int);',
      'SET search_path = a, b, c;',
      'ALTER TABLE t ADD x int;',
      ...Array.from({ length: 20 }, (_, k) => `CREATE TABLE z${k}.t (a int);`),
      'ALTER TABLE t ADD y int;',
      'CREATE TABLE b.t (a int);',
      'ALTER TABLE t ADD z int;',
      'CREATE TABLE a.t (a int);',
      ...Array.from({ length: 20 }, (_, k) => `CREATE TABLE w${k}.t (a int);`),
      'ALTER TABLE t ADD w int;',
      'DROP TABLE b.t;',
      'ALTER TABLE t ADD v int;',
    ].join('\n');
    const run = pipeline(text, pg);
    const columns = (schema: string) =>
      run.remaining
        .find((t) => t.schema === schema)
        ?.columns.map((c) => c.name);
    expect(columns('c')).toEqual(['a', 'x', 'y']);
    expect(columns('b')).toBeUndefined();
    expect(columns('a')).toEqual(['a', 'w', 'v']);
  });
});
