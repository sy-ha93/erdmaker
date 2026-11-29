import { describe, expect, test } from 'vitest';
import type {
  AttributeData,
  DataType,
  DefaultValue,
  EntityData,
} from '../model/types.js';
import {
  column,
  DDL_DICTIONARY,
  ddlModel,
  primaryKey,
  table,
  typed,
} from '../testing/ddl/models.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlIssue } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];
const QUOTE: Readonly<Record<Dialect, string>> = {
  postgresql: '"',
  mysql: '`',
};

const integer = { base: 'integer' } as const;
const ENTITY = 'entities/t.yaml';

/** The line of column `name` in `text`, without the comma that ends it. */
function columnLine(
  text: string,
  dialect: Dialect,
  name: string,
): string | undefined {
  const q = QUOTE[dialect];
  const start = `  ${q}${name}${q} `;
  const line = text.split('\n').find((one) => one.startsWith(start));
  return line?.endsWith(',') ? line.slice(0, -1) : line;
}

/** A model of one table `t` with `attributes`. */
const oneTable = (
  attributes: AttributeData[],
  extra: Partial<EntityData> = {},
  domains?: unknown[],
) =>
  ddlModel({
    entities: [table('t', attributes, extra)],
    ...(domains === undefined ? {} : { domains }),
  });

/** A domain `d` of `type` with `extra`. */
const domain = (type: DataType, extra: Record<string, unknown> = {}) => ({
  id: 'd',
  name: 'D',
  type,
  ...extra,
});

/** An issue of the entity file `t`. */
const entityIssue = (
  code: DdlIssue['code'],
  severity: DdlIssue['severity'],
  path: string,
  message: string,
): DdlIssue => ({ code, severity, file: ENTITY, path, message });

/** An issue of the dictionary file. */
const dictionaryIssue = (
  code: DdlIssue['code'],
  path: string,
  message: string,
  file = DDL_DICTIONARY,
): DdlIssue => ({ code, severity: 'error', file, path, message });

const NULLABLE_PK = (attribute: string, index: number) =>
  entityIssue(
    'nullable-primary-key',
    'warning',
    `/attributes/${index}`,
    `attribute "${attribute}" of entity "t": in the primary key but allows NULL; exported as NOT NULL`,
  );

const unencodable = (path: string, message: string) =>
  entityIssue('unencodable-text', 'error', path, message);

describe('NULL, 기본값, 주석, 글자', () => {
  describe('NULL 여부', () => {
    test('the whole table: nullable false is NOT NULL, true and absent write nothing', () => {
      const model = oneTable([
        typed('a', integer, { nullable: false }),
        typed('b', integer, { nullable: true }),
        typed('c', integer),
      ]);
      const pg = exportDdl(model, ddlDialects.postgresql);
      expect(pg.issues).toEqual([]);
      expect(pg.text).toBe(
        [
          '-- erdmaker DDL export',
          '-- model: m',
          '-- dialect: postgresql',
          '',
          'CREATE TABLE "t" (',
          '  "a" integer NOT NULL,',
          '  "b" integer,',
          '  "c" integer',
          ');',
          `COMMENT ON TABLE "t" IS 't';`,
          `COMMENT ON COLUMN "t"."a" IS 'a';`,
          `COMMENT ON COLUMN "t"."b" IS 'b';`,
          `COMMENT ON COLUMN "t"."c" IS 'c';`,
          '',
        ].join('\n'),
      );
      const my = exportDdl(model, ddlDialects.mysql);
      expect(my.issues).toEqual([]);
      expect(my.text).toBe(
        [
          '-- erdmaker DDL export',
          '-- model: m',
          '-- dialect: mysql',
          '',
          'CREATE TABLE `t` (',
          "  `a` int NOT NULL COMMENT 'a',",
          "  `b` int COMMENT 'b',",
          "  `c` int COMMENT 'c'",
          ") COMMENT = 't';",
          '',
        ].join('\n'),
      );
    });

    test.each(DIALECTS)(
      '%s: a primary key attribute without nullable is NOT NULL with a warning, one for each of a two-column key',
      (dialect) => {
        const model = oneTable([typed('a', integer), typed('b', integer)], {
          keys: primaryKey('a', 'b'),
        });
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([
          NULLABLE_PK('a', 0),
          NULLABLE_PK('b', 1),
        ]);
        const type = dialect === 'postgresql' ? 'integer' : 'int';
        expect(columnLine(result.text, dialect, 'a')).toMatch(
          new RegExp(`^ {2}.a. ${type} NOT NULL(?: COMMENT 'a')?$`),
        );
        expect(columnLine(result.text, dialect, 'b')).toMatch(
          new RegExp(`^ {2}.b. ${type} NOT NULL(?: COMMENT 'b')?$`),
        );
        expect(result.counts.primaryKeys).toBe(1);
      },
    );

    test('a primary key attribute with nullable: true is NOT NULL with the warning; nullable: false has none', () => {
      const model = oneTable(
        [
          typed('a', integer, { nullable: true }),
          typed('b', integer, { nullable: false }),
        ],
        { keys: primaryKey('a', 'b') },
      );
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([NULLABLE_PK('a', 0)]);
        expect(columnLine(result.text, dialect, 'a')).toContain(' NOT NULL');
      }
    });

    test('nullable-primary-key is at the place of the attribute in attributes, not in the key', () => {
      const model = oneTable(
        [
          typed('x', integer, { nullable: false }),
          typed('a', integer),
          typed('b', integer),
        ],
        { keys: primaryKey('b', 'a') },
      );
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          NULLABLE_PK('a', 1),
          NULLABLE_PK('b', 2),
        ]);
      }
    });

    test('a logical primary key makes no column NOT NULL and gives no warning', () => {
      const model = oneTable([typed('a', integer)], {
        keys: [
          { id: 'pk', kind: 'primary', attributes: ['a'], scope: 'logical' },
        ],
      });
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(columnLine(result.text, dialect, 'a')).not.toContain('NOT NULL');
        expect(result.text).not.toContain('PRIMARY KEY');
        expect(result.counts.primaryKeys).toBe(0);
      }
    });

    test('a logical attribute in the primary key is key-column, not nullable-primary-key', () => {
      const model = oneTable(
        [
          typed('a', integer, { nullable: false }),
          typed('b', integer, { scope: 'logical' }),
        ],
        { keys: primaryKey('a', 'b') },
      );
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          entityIssue(
            'key-column',
            'error',
            '/keys/0/attributes/1',
            'key "pk" of entity "t": attribute "b" is logical only, so the key has no column for it',
          ),
        ]);
      }
    });

    test('an alternate key and an index do not make their columns NOT NULL', () => {
      const model = oneTable([typed('a', integer), typed('b', integer)], {
        keys: [
          { id: 'ak', kind: 'alternate', attributes: ['a'] },
          { id: 'ix', kind: 'inversion', attributes: ['b'] },
        ],
      });
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(columnLine(result.text, dialect, 'a')).not.toContain('NOT NULL');
        expect(columnLine(result.text, dialect, 'b')).not.toContain('NOT NULL');
      }
    });
  });

  describe('기본값의 모양', () => {
    const withDefault = (type: DataType, value: DefaultValue, extra = {}) =>
      oneTable([typed('c', type, { default: value, ...extra })]);
    const line = (
      type: DataType,
      value: DefaultValue,
      dialect: Dialect,
      extra = {},
    ) => {
      const result = exportDdl(
        withDefault(type, value, extra),
        ddlDialects[dialect],
      );
      expect(result.issues).toEqual([]);
      return columnLine(result.text, dialect, 'c');
    };
    const varchar = { base: 'string', length: 9 } as const;
    const decimal = { base: 'decimal', precision: 9, scale: 8 } as const;

    test("a text default is a literal: it's is 'it''s'", () => {
      expect(line(varchar, "it's", 'postgresql')).toBe(
        `  "c" varchar(9) DEFAULT 'it''s'`,
      );
      expect(line(varchar, "it's", 'mysql')).toBe(
        "  `c` varchar(9) DEFAULT 'it''s' COMMENT 'c'",
      );
    });

    test('a backslash is kept by postgresql and doubled by mysql: a\\b', () => {
      expect(line(varchar, 'a\\b', 'postgresql')).toBe(
        `  "c" varchar(9) DEFAULT 'a\\b'`,
      );
      expect(line(varchar, 'a\\b', 'mysql')).toBe(
        "  `c` varchar(9) DEFAULT 'a\\\\b' COMMENT 'c'",
      );
    });

    test.each([
      [1.5, '1.5'],
      [-3, '-3'],
      [1e-7, '1e-7'],
      [-0, '0'],
      [12, '12'],
    ])('a number default on decimal is its text: %s is %s', (value, text) => {
      expect(line(decimal, value, 'postgresql')).toBe(
        `  "c" numeric(9,8) DEFAULT ${text}`,
      );
      expect(line(decimal, value, 'mysql')).toBe(
        `  \`c\` decimal(9,8) DEFAULT ${text} COMMENT 'c'`,
      );
    });

    test('-0 on an integer column is 0 too', () => {
      expect(line(integer, -0, 'postgresql')).toBe('  "c" integer DEFAULT 0');
    });

    test('a boolean default is TRUE or FALSE in both', () => {
      const boolean = { base: 'boolean' } as const;
      expect(line(boolean, true, 'postgresql')).toBe(
        '  "c" boolean DEFAULT TRUE',
      );
      expect(line(boolean, false, 'postgresql')).toBe(
        '  "c" boolean DEFAULT FALSE',
      );
      expect(line(boolean, true, 'mysql')).toBe(
        "  `c` tinyint(1) DEFAULT TRUE COMMENT 'c'",
      );
      expect(line(boolean, false, 'mysql')).toBe(
        "  `c` tinyint(1) DEFAULT FALSE COMMENT 'c'",
      );
    });

    test('NOT NULL comes before DEFAULT, and the comment last', () => {
      expect(line(integer, 7, 'postgresql', { nullable: false })).toBe(
        '  "c" integer NOT NULL DEFAULT 7',
      );
      expect(line(integer, 7, 'mysql', { nullable: false })).toBe(
        "  `c` int NOT NULL DEFAULT 7 COMMENT 'c'",
      );
    });
  });

  describe('맞지 않는 리터럴', () => {
    type Kind = 'boolean' | 'number' | 'string';
    const VALUES: Readonly<Record<Kind, DefaultValue>> = {
      boolean: true,
      number: 2,
      string: 'x',
    };
    const FITS: Readonly<Record<DataType['base'], Kind>> = {
      boolean: 'boolean',
      integer: 'number',
      decimal: 'number',
      float: 'number',
      string: 'string',
      date: 'string',
      time: 'string',
      datetime: 'string',
      uuid: 'string',
      json: 'string',
      binary: 'string',
    };
    const CELLS: [DataType['base'], Kind][] = [];
    for (const base of Object.keys(FITS) as DataType['base'][]) {
      for (const kind of ['boolean', 'number', 'string'] as const) {
        CELLS.push([base, kind]);
      }
    }

    test('mysql: an unsupported type is not a known type, so its literal default is not looked at (own or from the domain)', () => {
      const long = { base: 'string', length: 70000 } as const;
      const reason =
        'attribute "a" of entity "t": mysql cannot express string(length 70000): length is over 16383';
      const own = exportDdl(
        oneTable([typed('a', long, { default: true })]),
        ddlDialects.mysql,
      );
      expect(own.issues).toEqual([
        entityIssue('unsupported-type', 'error', '/attributes/0/type', reason),
      ]);
      const inherited = exportDdl(
        oneTable([column('a', { domain: 'd' })], {}, [
          domain(long, { default: true }),
        ]),
        ddlDialects.mysql,
      );
      expect(inherited.issues).toEqual([
        entityIssue(
          'unsupported-type',
          'error',
          '/attributes/0/domain',
          reason,
        ),
      ]);
    });

    test.each(CELLS)(
      'FR-05 table: a %s column with a %s default',
      (base, kind) => {
        const model = oneTable([
          typed('c', base === 'decimal' ? { base, precision: 9 } : { base }, {
            default: VALUES[kind],
          }),
        ]);
        for (const dialect of DIALECTS) {
          const result = exportDdl(model, ddlDialects[dialect]);
          if (FITS[base] === kind) {
            expect(result.issues).toEqual([]);
            expect(result.text).not.toBe('');
          } else {
            expect(result).toEqual({
              text: '',
              issues: [
                entityIssue(
                  'default-type',
                  'error',
                  '/attributes/0/default',
                  `attribute "c" of entity "t": a ${kind} default does not fit the type ${base}`,
                ),
              ],
              counts: {
                tables: 0,
                columns: 0,
                primaryKeys: 0,
                uniqueKeys: 0,
                indexes: 0,
                foreignKeys: 0,
              },
            });
          }
        }
      },
    );

    test('a number that is not an integer on an integer column has its own message', () => {
      const model = oneTable([typed('c', integer, { default: 1.5 })]);
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          entityIssue(
            'default-type',
            'error',
            '/attributes/0/default',
            'attribute "c" of entity "t": the default 1.5 is not an integer, but the type is integer',
          ),
        ]);
      }
    });

    test('a raw type is not checked: the same default on a column with physical.types has no issue', () => {
      const model = oneTable([
        typed('c', integer, {
          default: true,
          physical: {
            name: 'c',
            types: { postgresql: 'integer', mysql: 'int' },
          },
        }),
      ]);
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(columnLine(result.text, dialect, 'c')).toContain(
          ' DEFAULT TRUE',
        );
      }
    });

    test('an expression is not checked: TRUE as an expression on an integer has no issue', () => {
      const model = oneTable([
        typed('c', integer, { default: { expression: 'TRUE' } }),
      ]);
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([]);
      }
    });

    test('a column without a type is no-type only: its default is not checked', () => {
      const model = oneTable([column('c', { default: true })]);
      for (const dialect of DIALECTS) {
        expect(
          exportDdl(model, ddlDialects[dialect]).issues.map(
            (issue) => issue.code,
          ),
        ).toEqual(['no-type']);
      }
    });
  });

  describe('물려받은 것', () => {
    test('a domain default that does not fit is one default-type on the domain, however many attributes use it', () => {
      const model = oneTable(
        [column('a', { domain: 'd' }), column('b', { domain: 'd' })],
        {},
        [domain(integer, { default: true })],
      );
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect])).toMatchObject({
          text: '',
          issues: [
            dictionaryIssue(
              'default-type',
              '/domains/0/default',
              'domain "d": a boolean default does not fit the type integer',
            ),
          ],
        });
      }
    });

    test('a number that is not an integer on an integer domain has the message of the domain', () => {
      const model = oneTable([column('a', { domain: 'd' })], {}, [
        domain(integer, { default: 2.5 }),
      ]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        dictionaryIssue(
          'default-type',
          '/domains/0/default',
          'domain "d": the default 2.5 is not an integer, but the type is integer',
        ),
      ]);
    });

    test('a domain default with U+0000 is one unencodable-text at the domain', () => {
      const model = oneTable(
        [column('a', { domain: 'd' }), column('b', { domain: 'd' })],
        {},
        [domain({ base: 'string', length: 5 }, { default: 'x\u0000' })],
      );
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          dictionaryIssue(
            'unencodable-text',
            '/domains/0/default',
            'domain "d": default holds a character that cannot be written to DDL',
          ),
        ]);
      }
    });

    test('a domain expression with U+0000 is at /domains/<i>/default/expression', () => {
      const model = oneTable([column('a', { domain: 'd' })], {}, [
        domain(
          { base: 'datetime' },
          { default: { expression: 'now()\u0000' } },
        ),
      ]);
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        dictionaryIssue(
          'unencodable-text',
          '/domains/0/default/expression',
          'domain "d": default/expression holds a character that cannot be written to DDL',
        ),
      ]);
    });

    test('a domain raw type with U+0000 is one unencodable-text at /domains/<i>/physicalTypes/<d>, only where it is used', () => {
      const model = oneTable(
        [column('a', { domain: 'd' }), column('b', { domain: 'd' })],
        {},
        [domain(integer, { physicalTypes: { postgresql: 'big\u0000int' } })],
      );
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        dictionaryIssue(
          'unencodable-text',
          '/domains/0/physicalTypes/postgresql',
          'domain "d": physicalTypes/postgresql holds a character that cannot be written to DDL',
        ),
      ]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([]);
      const own = oneTable(
        [
          column('a', {
            domain: 'd',
            physical: { name: 'a', types: { postgresql: 'bigint' } },
          }),
        ],
        {},
        [domain(integer, { physicalTypes: { postgresql: 'big\u0000int' } })],
      );
      expect(exportDdl(own, ddlDialects.postgresql).issues).toEqual([]);
    });

    test("an attribute with its own default does not use the domain's; when all have one the domain's issue is gone", () => {
      const d = domain(integer, { default: true });
      const one = oneTable(
        [
          column('a', { domain: 'd', default: 5 }),
          column('b', { domain: 'd' }),
        ],
        {},
        [d],
      );
      expect(exportDdl(one, ddlDialects.postgresql).issues).toEqual([
        dictionaryIssue(
          'default-type',
          '/domains/0/default',
          'domain "d": a boolean default does not fit the type integer',
        ),
      ]);
      const both = oneTable(
        [
          column('a', { domain: 'd', default: 5 }),
          column('b', { domain: 'd', default: 6 }),
        ],
        {},
        [d],
      );
      for (const dialect of DIALECTS) {
        const result = exportDdl(both, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(columnLine(result.text, dialect, 'a')).toContain(' DEFAULT 5');
        expect(columnLine(result.text, dialect, 'b')).toContain(' DEFAULT 6');
      }
    });

    test('a domain used only by logical attributes and by a table of a linked schema is not read', () => {
      const model = ddlModel({
        schemas: [{ name: 'main' }, { name: 'ext', role: 'linked' }],
        entities: [
          table('t', [
            typed('a', integer),
            column('b', { domain: 'd', scope: 'logical' }),
          ]),
          table('theirs', [column('x', { domain: 'd' })], {
            physical: { name: 'THEIRS', schema: 'ext' },
          }),
        ],
        domains: [
          domain(integer, {
            default: 'x\u0000',
            physicalTypes: { postgresql: 'a\u0000' },
          }),
        ],
      });
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([]);
      }
    });

    test("the domain's default is used without one of the attribute's own, the attribute's wins otherwise, and a raw type keeps it", () => {
      const model = oneTable(
        [
          column('a', { domain: 'd' }),
          column('b', { domain: 'd', default: 'own' }),
          column('c', {
            domain: 'd',
            physical: {
              name: 'c',
              types: { postgresql: 'text', mysql: 'text' },
            },
          }),
        ],
        {},
        [domain({ base: 'string', length: 5 }, { default: 'dom' })],
      );
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(columnLine(result.text, dialect, 'a')).toContain(
          ` varchar(5) DEFAULT 'dom'`,
        );
        expect(columnLine(result.text, dialect, 'b')).toContain(
          ` varchar(5) DEFAULT 'own'`,
        );
        expect(columnLine(result.text, dialect, 'c')).toContain(
          ` text DEFAULT 'dom'`,
        );
      }
    });

    test('the file and place of the domain are those of its dictionary file', () => {
      const model = ddlModel({
        entities: [table('t', [column('a', { domain: 'd' })])],
        dictionaries: [
          {
            file: 'dictionary/extra.yaml',
            data: {
              domains: [
                { id: 'other', name: 'Other', type: integer },
                domain(integer, { default: 'x' }),
              ],
            },
          },
        ],
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        dictionaryIssue(
          'default-type',
          '/domains/1/default',
          'domain "d": a string default does not fit the type integer',
          'dictionary/extra.yaml',
        ),
      ]);
    });
  });

  describe('날것 타입과 갈리는 방언', () => {
    const d = domain(integer, {
      physicalTypes: { postgresql: 'bigint' },
      default: true,
    });

    test('a domain whose raw type is only for postgresql: default-type in mysql, nothing in postgresql', () => {
      const model = oneTable([column('a', { domain: 'd' })], {}, [d]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        dictionaryIssue(
          'default-type',
          '/domains/0/default',
          'domain "d": a boolean default does not fit the type integer',
        ),
      ]);
      const pg = exportDdl(model, ddlDialects.postgresql);
      expect(pg.issues).toEqual([]);
      expect(columnLine(pg.text, 'postgresql', 'a')).toBe(
        '  "a" bigint DEFAULT TRUE',
      );
    });

    test('with its own mysql raw type the attribute is not checked; another attribute without one brings the issue back', () => {
      const own = column('a', {
        domain: 'd',
        physical: { name: 'a', types: { mysql: 'int' } },
      });
      const alone = oneTable([own], {}, [d]);
      const mine = exportDdl(alone, ddlDialects.mysql);
      expect(mine.issues).toEqual([]);
      expect(columnLine(mine.text, 'mysql', 'a')).toBe(
        "  `a` int DEFAULT TRUE COMMENT 'a'",
      );
      const two = oneTable([own, column('b', { domain: 'd' })], {}, [d]);
      expect(exportDdl(two, ddlDialects.mysql).issues).toEqual([
        dictionaryIssue(
          'default-type',
          '/domains/0/default',
          'domain "d": a boolean default does not fit the type integer',
        ),
      ]);
    });
  });

  describe('식', () => {
    const at = (
      type: DataType | string,
      expression: string,
      dialect: Dialect,
    ) => {
      const attribute =
        typeof type === 'string'
          ? column('c', {
              physical: { name: 'c', types: { postgresql: type, mysql: type } },
              default: { expression },
            })
          : typed('c', type, { default: { expression } });
      const result = exportDdl(oneTable([attribute]), ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      return columnLine(result.text, dialect, 'c');
    };
    const datetime = { base: 'datetime' } as const;

    test('UUID() is DEFAULT UUID() in postgresql and DEFAULT (UUID()) in mysql', () => {
      const uuid = { base: 'uuid' } as const;
      expect(at(uuid, 'UUID()', 'postgresql')).toBe(
        '  "c" uuid DEFAULT UUID()',
      );
      expect(at(uuid, 'UUID()', 'mysql')).toBe(
        "  `c` char(36) DEFAULT (UUID()) COMMENT 'c'",
      );
    });

    test.each([
      'CURRENT_TIMESTAMP',
      'now()',
      'current_timestamp ( 3 )',
      'LOCALTIME',
      'localtimestamp(6)',
    ])('mysql: on a datetime column %s is written as it is', (expression) => {
      expect(at(datetime, expression, 'mysql')).toBe(
        `  \`c\` datetime DEFAULT ${expression} COMMENT 'c'`,
      );
    });

    test.each([
      'CURRENT_DATE',
      'NOW',
      'CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
      'now(7)',
      'UUID()',
    ])('mysql: on a datetime column %s is put in parentheses', (expression) => {
      expect(at(datetime, expression, 'mysql')).toBe(
        `  \`c\` datetime DEFAULT (${expression}) COMMENT 'c'`,
      );
    });

    test('mysql: the expression is written as it is, spaces and all, not trimmed', () => {
      expect(at(datetime, ' now() ', 'mysql')).toBe(
        "  `c` datetime DEFAULT  now()  COMMENT 'c'",
      );
    });

    test('mysql: a column of raw type TIMESTAMP(3) is a time column; a varchar(30) column is not', () => {
      expect(at('TIMESTAMP(3)', 'CURRENT_TIMESTAMP', 'mysql')).toBe(
        "  `c` TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP COMMENT 'c'",
      );
      expect(at('varchar(30)', 'CURRENT_TIMESTAMP', 'mysql')).toBe(
        "  `c` varchar(30) DEFAULT (CURRENT_TIMESTAMP) COMMENT 'c'",
      );
      expect(at('  datetime(6)', 'NOW()', 'mysql')).toBe(
        "  `c`   datetime(6) DEFAULT NOW() COMMENT 'c'",
      );
    });

    test('mysql: only the six white space characters of appendix B are taken off the front of a raw type', () => {
      expect(at(' timestamp', 'CURRENT_TIMESTAMP', 'mysql')).toBe(
        "  `c`  timestamp DEFAULT (CURRENT_TIMESTAMP) COMMENT 'c'",
      );
      expect(at('\t\u000b\u000cDateTime', 'CURRENT_TIMESTAMP', 'mysql')).toBe(
        "  `c` \t\u000b\u000cDateTime DEFAULT CURRENT_TIMESTAMP COMMENT 'c'",
      );
    });

    test('mysql: an expression in parentheses already is put in them once more', () => {
      expect(at({ base: 'uuid' }, '(UUID())', 'mysql')).toBe(
        "  `c` char(36) DEFAULT ((UUID())) COMMENT 'c'",
      );
    });

    test('postgresql writes every expression as it is', () => {
      expect(at(datetime, 'CURRENT_DATE', 'postgresql')).toBe(
        '  "c" timestamp DEFAULT CURRENT_DATE',
      );
      expect(at('varchar(30)', 'now(7)', 'postgresql')).toBe(
        '  "c" varchar(30) DEFAULT now(7)',
      );
    });
  });

  describe('MySQL의 괄호 리터럴', () => {
    const line = (attribute: AttributeData, dialect: Dialect) => {
      const result = exportDdl(oneTable([attribute]), ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      return columnLine(result.text, dialect, 'c');
    };

    test.each([
      ['string without a length', { base: 'string' }, 'longtext'],
      ['json', { base: 'json' }, 'json'],
      ['binary without a length', { base: 'binary' }, 'longblob'],
    ] as const)(
      'a literal on %s is in parentheses in mysql only',
      (_, type, text) => {
        const attribute = typed('c', type, { default: 'x' });
        expect(line(attribute, 'mysql')).toBe(
          `  \`c\` ${text} DEFAULT ('x') COMMENT 'c'`,
        );
        expect(line(attribute, 'postgresql')).toMatch(/ DEFAULT 'x'$/);
      },
    );

    test('a varchar literal and a raw longtext literal are not in parentheses', () => {
      expect(
        line(
          typed('c', { base: 'string', length: 5 }, { default: 'x' }),
          'mysql',
        ),
      ).toBe("  `c` varchar(5) DEFAULT 'x' COMMENT 'c'");
      expect(
        line(
          column('c', {
            physical: { name: 'c', types: { mysql: 'longtext' } },
            default: 'x',
          }),
          'mysql',
        ),
      ).toBe("  `c` longtext DEFAULT 'x' COMMENT 'c'");
    });

    test('an expression on longtext is in parentheses once', () => {
      expect(
        line(
          typed('c', { base: 'string' }, { default: { expression: 'UUID()' } }),
          'mysql',
        ),
      ).toBe("  `c` longtext DEFAULT (UUID()) COMMENT 'c'");
    });
  });

  describe('글자', () => {
    test('a name with CR LF and a quote: the comment keeps CR and LF and doubles the quote', () => {
      const model = oneTable([typed('c', integer, { name: "a\r\nb'c" })], {
        name: "T'\\",
      });
      const pg = exportDdl(model, ddlDialects.postgresql);
      expect(pg.issues).toEqual([]);
      expect(pg.text).toContain(`COMMENT ON COLUMN "t"."c" IS 'a\r\nb''c';\n`);
      expect(pg.text).toContain(`COMMENT ON TABLE "t" IS 'T''\\';\n`);
      const my = exportDdl(model, ddlDialects.mysql);
      expect(my.issues).toEqual([]);
      expect(my.text).toContain("\n  `c` int COMMENT 'a\r\nb''c'\n");
      expect(my.text).toContain(") COMMENT = 'T''\\\\';\n");
    });

    test('the comment is the name, not the definition', () => {
      const model = oneTable(
        [typed('c', integer, { name: 'Name', definition: 'DEFINED' })],
        { name: 'Table', definition: 'DEFINED' },
      );
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.text).toContain("'Name'");
        expect(result.text).toContain("'Table'");
        expect(result.text).not.toContain('DEFINED');
      }
    });

    test('a quote in a name is doubled in its own quoting; other characters are kept', () => {
      const model = ddlModel({
        entities: [
          table(
            't',
            [
              typed('a', integer, { physical: { name: 'a"b' } }),
              typed('b', integer, { physical: { name: 'a`b' } }),
              typed('c', integer, { physical: { name: "x\\'y\t한 z" } }),
            ],
            { physical: { name: 'T"`', schema: 's"`' } },
          ),
        ],
      });
      const pg = exportDdl(model, ddlDialects.postgresql);
      expect(pg.issues).toEqual([]);
      expect(pg.text).toContain('CREATE TABLE "s""`"."T""`" (\n');
      expect(pg.text).toContain('\n  "a""b" integer,\n');
      expect(pg.text).toContain('\n  "a`b" integer,\n');
      expect(pg.text).toContain(`\n  "x\\'y\t한 z" integer\n`);
      expect(pg.text).toContain(
        `COMMENT ON COLUMN "s""\`"."T""\`"."a""b" IS 'a';`,
      );
      const my = exportDdl(model, ddlDialects.mysql);
      expect(my.issues).toEqual([]);
      expect(my.text).toContain('CREATE TABLE `s"```.`T"``` (\n');
      expect(my.text).toContain("\n  `a\"b` int COMMENT 'a',\n");
      expect(my.text).toContain("\n  `a``b` int COMMENT 'b',\n");
      expect(my.text).toContain(`\n  \`x\\'y\t한 z\` int COMMENT 'c'\n`);
    });

    test('a raw type is written as it is, CR LF and all', () => {
      const model = oneTable([
        column('c', {
          physical: {
            name: 'c',
            types: { postgresql: 'x\r\ny', mysql: 'x\r\ny' },
          },
        }),
      ]);
      expect(exportDdl(model, ddlDialects.postgresql).text).toContain(
        '\n  "c" x\r\ny\n',
      );
      expect(exportDdl(model, ddlDialects.mysql).text).toContain(
        "\n  `c` x\r\ny COMMENT 'c'\n",
      );
    });
  });

  describe('쓸 수 없는 글자', () => {
    test.each([
      ['U+0000', 'x\u0000'],
      ['a lone surrogate', '\ud800'],
      ['a lone low surrogate', 'a\udc00b'],
    ])(
      '%s in the name and the text default of an attribute: one issue for each field',
      (_, bad) => {
        const model = oneTable([
          typed(
            'c',
            { base: 'string', length: 5 },
            { name: bad, default: bad },
          ),
        ]);
        for (const dialect of DIALECTS) {
          expect(exportDdl(model, ddlDialects[dialect])).toMatchObject({
            text: '',
            issues: [
              unencodable(
                '/attributes/0/default',
                'attribute "c" of entity "t": default holds a character that cannot be written to DDL',
              ),
              unencodable(
                '/attributes/0/name',
                'attribute "c" of entity "t": name holds a character that cannot be written to DDL',
              ),
            ],
          });
        }
      },
    );

    test('an expression default: the path ends with /default/expression and the field is default/expression', () => {
      const model = oneTable([
        typed('c', integer, { default: { expression: 'x\u0000' } }),
      ]);
      for (const dialect of DIALECTS) {
        expect(exportDdl(model, ddlDialects[dialect]).issues).toEqual([
          unencodable(
            '/attributes/0/default/expression',
            'attribute "c" of entity "t": default/expression holds a character that cannot be written to DDL',
          ),
        ]);
      }
    });

    test('the names and the comment of an entity, the physical name of an attribute and its raw type', () => {
      const model = ddlModel({
        entities: [
          table(
            't',
            [
              typed('a', integer),
              typed('c', integer, {
                physical: {
                  name: 'c\u0000',
                  types: { mysql: 'int\u0000' },
                },
              }),
            ],
            {
              name: 'T\u0000',
              physical: { name: 'T\ud800', schema: 's\u0000' },
            },
          ),
        ],
      });
      const entity = (field: string, path: string) =>
        unencodable(
          path,
          `entity "t": ${field} holds a character that cannot be written to DDL`,
        );
      const attribute = (field: string, path: string) =>
        unencodable(
          path,
          `attribute "c" of entity "t": ${field} holds a character that cannot be written to DDL`,
        );
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        attribute('physical/name', '/attributes/1/physical/name'),
        entity('name', '/name'),
        entity('physical/name', '/physical/name'),
        entity('physical/schema', '/physical/schema'),
      ]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        attribute('physical/name', '/attributes/1/physical/name'),
        attribute('physical/types/mysql', '/attributes/1/physical/types/mysql'),
        entity('name', '/name'),
        entity('physical/name', '/physical/name'),
        entity('physical/schema', '/physical/schema'),
      ]);
    });

    test('a schema name is checked for each entity that writes it', () => {
      const model = ddlModel({
        entities: [
          table('t', [typed('a', integer)], {
            physical: { name: 'T', schema: 's\u0000' },
          }),
          table('u', [typed('a', integer)], {
            physical: { name: 'U', schema: 's\u0000' },
          }),
        ],
      });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual(
        ['t', 'u'].map((id) => ({
          code: 'unencodable-text',
          severity: 'error',
          file: `entities/${id}.yaml`,
          path: '/physical/schema',
          message: `entity "${id}": physical/schema holds a character that cannot be written to DDL`,
        })),
      );
    });

    test('the written name of a key: checked where the dialect uses it (mysql writes no primary key name)', () => {
      const model = oneTable([typed('a', integer, { nullable: false })], {
        keys: [
          {
            id: 'pk',
            kind: 'primary',
            attributes: ['a'],
            physical: { name: 'P\u0000' },
          },
          {
            id: 'ak',
            kind: 'alternate',
            attributes: ['a'],
            physical: { name: 'A\u0000' },
          },
        ],
      });
      const key = (id: string, index: number) =>
        unencodable(
          `/keys/${index}/physical/name`,
          `key "${id}" of entity "t": physical/name holds a character that cannot be written to DDL`,
        );
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        key('pk', 0),
        key('ak', 1),
      ]);
      expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
        key('ak', 1),
      ]);
    });

    test('a surrogate pair is a character like any other', () => {
      const model = oneTable([
        typed(
          'c',
          { base: 'string', length: 5 },
          { name: '😀', default: '😀' },
        ),
      ]);
      for (const dialect of DIALECTS) {
        const result = exportDdl(model, ddlDialects[dialect]);
        expect(result.issues).toEqual([]);
        expect(result.text).toContain("DEFAULT '😀'");
      }
    });
  });

  describe('주석의 길이', () => {
    const model = (attribute: number, entity: number, letter = '가') =>
      oneTable([typed('c', integer, { name: letter.repeat(attribute) })], {
        name: letter.repeat(entity),
      });

    test('mysql: an attribute name of 1,025 characters and an entity name of 2,049 are comment-too-long', () => {
      expect(exportDdl(model(1025, 2049), ddlDialects.mysql).issues).toEqual([
        entityIssue(
          'comment-too-long',
          'error',
          '/attributes/0/name',
          'attribute "c" of entity "t": the name is 1025 characters long; mysql allows a comment of 1024',
        ),
        entityIssue(
          'comment-too-long',
          'error',
          '/name',
          'entity "t": the name is 2049 characters long; mysql allows a comment of 2048',
        ),
      ]);
    });

    test('mysql: 1,024 and 2,048 characters pass', () => {
      expect(exportDdl(model(1024, 2048), ddlDialects.mysql).issues).toEqual(
        [],
      );
    });

    test('mysql: the length is in code points (1,024 faces are 2,048 code units)', () => {
      expect(
        exportDdl(model(1024, 2048, '😀'), ddlDialects.mysql).issues,
      ).toEqual([]);
      expect(
        exportDdl(model(1025, 1, '😀'), ddlDialects.mysql).issues,
      ).toMatchObject([
        {
          code: 'comment-too-long',
          message:
            'attribute "c" of entity "t": the name is 1025 characters long; mysql allows a comment of 1024',
        },
      ]);
    });

    test('the comment limits of the built-in dialects: mysql 2,048 for a table and 1,024 for a column, frozen; postgresql none', () => {
      expect(ddlDialects.mysql.commentLimit).toEqual({
        table: 2048,
        column: 1024,
      });
      expect(Object.isFrozen(ddlDialects.mysql.commentLimit)).toBe(true);
      expect(ddlDialects.postgresql.commentLimit).toBeUndefined();
    });

    test('postgresql has no comment limit', () => {
      expect(
        exportDdl(model(5000, 5000), ddlDialects.postgresql).issues,
      ).toEqual([]);
    });
  });
});
