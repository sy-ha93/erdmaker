import { describe, expect, test } from 'vitest';
import type { AttributeData, EntityData } from '../model/types.js';
import { ddlModel, primaryKey, table, typed } from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlIssue } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
const integer = { base: 'integer' } as const;

const oneTable = (attributes: AttributeData[], extra: Partial<EntityData>) =>
  ddlModel({ entities: [table('t', attributes, extra)] });

const keyIssue = (
  code: DdlIssue['code'],
  path: string,
  message: string,
): DdlIssue => ({
  code,
  severity: 'error',
  file: 'entities/t.yaml',
  path,
  message,
});

describe('키와 이름', () => {
  test('key-column: one for each logical attribute of a key that is not logical', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('b', integer, { scope: 'logical' }),
        typed('c', integer, { scope: 'logical' }),
      ],
      {
        keys: [
          ...primaryKey('a')!,
          { id: 'ak', kind: 'alternate', attributes: ['b', 'a', 'c'] },
          {
            id: 'quiet',
            kind: 'inversion',
            attributes: ['b'],
            scope: 'logical',
          },
        ],
      },
    );
    for (const dialect of DIALECTS) {
      expect(exportDdl(model, ddlDialects[dialect])).toMatchObject({
        text: '',
        issues: [
          keyIssue(
            'key-column',
            '/keys/1/attributes/0',
            'key "ak" of entity "t": attribute "b" is logical only, so the key has no column for it',
          ),
          keyIssue(
            'key-column',
            '/keys/1/attributes/2',
            'key "ak" of entity "t": attribute "c" is logical only, so the key has no column for it',
          ),
        ],
      });
    }
  });

  test('key-type: a string without a length as the primary key is an error in mysql only', () => {
    const model = oneTable(
      [typed('a', { base: 'string' }, { nullable: false })],
      {
        keys: primaryKey('a'),
      },
    );
    expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
      keyIssue(
        'key-type',
        '/keys/0/attributes/0',
        'key "pk" of entity "t": mysql cannot index the type longtext of attribute "a"',
      ),
    ]);
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.issues).toEqual([]);
    expect(pg.text).toContain('  CONSTRAINT "t_pk" PRIMARY KEY ("a")\n');
  });

  test('key-type: json in an alternate key is an error in both; a raw type is not looked at', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('j', { base: 'json' }),
        typed(
          'r',
          { base: 'json' },
          {
            physical: {
              name: 'r',
              types: { postgresql: 'json', mysql: 'json' },
            },
          },
        ),
      ],
      {
        keys: [
          ...primaryKey('a')!,
          { id: 'ak', kind: 'alternate', attributes: ['a', 'j', 'r'] },
        ],
      },
    );
    for (const dialect of DIALECTS) {
      expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
        keyIssue(
          'key-type',
          '/keys/1/attributes/1',
          `key "ak" of entity "t": ${dialect} cannot index the type json of attribute "j"`,
        ),
      ]);
    }
  });

  test('a logical key is left out and makes nothing NOT NULL', () => {
    const model = oneTable([typed('a', integer), typed('b', integer)], {
      keys: [
        { id: 'pk', kind: 'primary', attributes: ['a'], scope: 'logical' },
        { id: 'ak', kind: 'alternate', attributes: ['b'], scope: 'logical' },
        { id: 'ix', kind: 'inversion', attributes: ['b'], scope: 'logical' },
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.text).not.toContain('NOT NULL');
      expect(result.text).not.toContain('PRIMARY KEY');
      expect(result.text).not.toContain('UNIQUE');
      expect(result.text).not.toContain('INDEX');
      expect(result.counts).toMatchObject({
        primaryKeys: 0,
        uniqueKeys: 0,
        indexes: 0,
      });
    }
  });

  test('the key lines: postgresql names the primary key and writes the index after the table; mysql has no primary key name and the index inside', () => {
    const model = oneTable(
      [
        typed('a', integer, { nullable: false }),
        typed('b', integer, { nullable: false }),
        typed('c', integer),
      ],
      {
        physical: { name: 'T', schema: 's' },
        keys: [
          { id: 'ix', kind: 'inversion', attributes: ['c', 'a'] },
          {
            id: 'pk',
            kind: 'primary',
            attributes: ['b', 'a'],
            physical: { name: 'PK_T' },
          },
          { id: 'ak2', kind: 'alternate', attributes: ['c'] },
          {
            id: 'ak1',
            kind: 'alternate',
            attributes: ['c', 'b'],
            physical: { name: 'UQ' },
          },
          { id: 'ix2', kind: 'inversion', attributes: ['b'] },
        ],
      },
    );
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.issues).toEqual([]);
    expect(pg.text).toBe(
      [
        '-- erdmaker DDL export',
        '-- model: m',
        '-- dialect: postgresql',
        '',
        'CREATE TABLE "s"."T" (',
        '  "a" integer NOT NULL,',
        '  "b" integer NOT NULL,',
        '  "c" integer,',
        '  CONSTRAINT "PK_T" PRIMARY KEY ("b", "a"),',
        '  CONSTRAINT "T_ak2" UNIQUE ("c"),',
        '  CONSTRAINT "UQ" UNIQUE ("c", "b")',
        ');',
        'CREATE INDEX "T_ix" ON "s"."T" ("c", "a");',
        'CREATE INDEX "T_ix2" ON "s"."T" ("b");',
        `COMMENT ON TABLE "s"."T" IS 't';`,
        `COMMENT ON COLUMN "s"."T"."a" IS 'a';`,
        `COMMENT ON COLUMN "s"."T"."b" IS 'b';`,
        `COMMENT ON COLUMN "s"."T"."c" IS 'c';`,
        '',
      ].join('\n'),
    );
    expect(pg.counts).toEqual({
      tables: 1,
      columns: 3,
      primaryKeys: 1,
      uniqueKeys: 2,
      indexes: 2,
      foreignKeys: 0,
    });
    const my = exportDdl(model, ddlDialects.mysql);
    expect(my.issues).toEqual([]);
    expect(my.text).toBe(
      [
        '-- erdmaker DDL export',
        '-- model: m',
        '-- dialect: mysql',
        '',
        'CREATE TABLE `s`.`T` (',
        "  `a` int NOT NULL COMMENT 'a',",
        "  `b` int NOT NULL COMMENT 'b',",
        "  `c` int COMMENT 'c',",
        '  PRIMARY KEY (`b`, `a`),',
        '  CONSTRAINT `T_ak2` UNIQUE (`c`),',
        '  CONSTRAINT `UQ` UNIQUE (`c`, `b`),',
        '  INDEX `T_ix` (`c`, `a`),',
        '  INDEX `T_ix2` (`b`)',
        ") COMMENT = 't';",
        '',
      ].join('\n'),
    );
    expect(my.counts).toEqual(pg.counts);
    expect(my.text).not.toContain('PK_T');
  });

  test('a key without a physical name is <table name>_<key id>; the logical key name is not used', () => {
    const model = oneTable([typed('a', integer, { nullable: false })], {
      physical: { name: 'ORDERS' },
      keys: [
        { id: 'pk', kind: 'primary', name: 'Logical', attributes: ['a'] },
        { id: 'ak_x', kind: 'alternate', name: 'Other', attributes: ['a'] },
      ],
    });
    const pg = exportDdl(model, ddlDialects.postgresql);
    expect(pg.text).toContain('  CONSTRAINT "ORDERS_pk" PRIMARY KEY ("a"),\n');
    expect(pg.text).toContain('  CONSTRAINT "ORDERS_ak_x" UNIQUE ("a")\n');
    expect(exportDdl(model, ddlDialects.mysql).text).toContain(
      '  CONSTRAINT `ORDERS_ak_x` UNIQUE (`a`)\n',
    );
    for (const dialect of DIALECTS) {
      const text = exportDdl(model, ddlDialects[dialect]).text;
      expect(text).not.toContain('Logical');
      expect(text).not.toContain('Other');
    }
  });

  test('a table without a physical name makes its key names from the entity id', () => {
    const model = ddlModel({
      entities: [
        table('t', [typed('a', integer, { nullable: false })], {
          physical: {},
          keys: primaryKey('a'),
        }),
      ],
    });
    expect(exportDdl(model, ddlDialects.postgresql).text).toContain(
      '  CONSTRAINT "t_pk" PRIMARY KEY ("a")\n',
    );
  });
});
