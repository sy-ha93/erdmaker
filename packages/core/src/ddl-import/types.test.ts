import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { serializeModel } from '../model/serialize.js';
import type { AttributeData, DataType } from '../model/types.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';

/** The attribute of column `column` of the entity `entity`. */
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

/** What this stage fills: the logical type, the raw type and `nullable`. */
const typed = (attribute: AttributeData) => ({
  type: attribute.type,
  types: attribute.physical?.types,
  nullable: attribute.nullable,
});

/** The column `c` of `CREATE TABLE t (c <definition>)`. */
const column = (dialect: DdlImportDialect, definition: string) => {
  const result = importDdl(`CREATE TABLE t (c ${definition});`, dialect);
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  return typed(attributeOf(result, 't', 'c'));
};

const raw = (dialect: DdlImportDialect, text: string) => ({ [dialect]: text });

/** A row of appendix B: the column's type text, its `type`, and whether its raw text is kept. */
type Row = [string, DataType | undefined, boolean];

const integer: DataType = { base: 'integer' };
const decimal = (precision?: number, scale?: number): DataType => ({
  base: 'decimal',
  ...(precision === undefined ? {} : { precision }),
  ...(scale === undefined ? {} : { scale }),
});
const float = (precision?: number): DataType => ({
  base: 'float',
  ...(precision === undefined ? {} : { precision }),
});
const string = (length?: number): DataType => ({
  base: 'string',
  ...(length === undefined ? {} : { length }),
});
const binary = (length?: number): DataType => ({
  base: 'binary',
  ...(length === undefined ? {} : { length }),
});
const withPrecision = (
  base: 'time' | 'datetime',
  precision?: number,
): DataType => ({
  base,
  ...(precision === undefined ? {} : { precision }),
});

/** Appendix B, `postgresql`: each name of each row. */
const POSTGRESQL: Row[] = [
  ['integer', integer, false],
  ['int4', integer, false],
  ['int', integer, false],
  ['INTEGER', integer, false],
  ['smallint', integer, true],
  ['int2', integer, true],
  ['bigint', integer, true],
  ['int8', integer, true],
  ['smallserial', integer, true],
  ['serial2', integer, true],
  ['serial', integer, true],
  ['serial4', integer, true],
  ['bigserial', integer, true],
  ['serial8', integer, true],
  ['numeric', decimal(), false],
  ['decimal', decimal(), false],
  ['numeric(10)', decimal(10), false],
  ['numeric(10,2)', decimal(10, 2), false],
  ['decimal(10, 2)', decimal(10, 2), false],
  ['NUMERIC(10, 2)', decimal(10, 2), false],
  ['numeric(5,0)', decimal(5, 0), false],
  ['double precision', float(), false],
  ['float8', float(), false],
  ['float', float(), true],
  ['float(10)', float(10), false],
  ['real', float(), true],
  ['float4', float(), true],
  ['boolean', { base: 'boolean' }, false],
  ['bool', { base: 'boolean' }, false],
  ['character varying(10)', string(10), false],
  ['character varying', string(), true],
  ['varchar(10)', string(10), false],
  ['VARCHAR (10)', string(10), false],
  ['varchar', string(), true],
  ['bpchar', string(), true],
  ['bpchar(3)', string(3), true],
  ['character', string(1), true],
  ['character(5)', string(5), true],
  ['char', string(1), true],
  ['char(5)', string(5), true],
  ['text', string(), false],
  ['bytea', binary(), false],
  ['date', { base: 'date' }, false],
  ['time', withPrecision('time'), false],
  ['time(3)', withPrecision('time', 3), false],
  ['time without time zone', withPrecision('time'), false],
  ['time(3) without time zone', withPrecision('time', 3), false],
  ['time with time zone', withPrecision('time'), true],
  ['timetz', withPrecision('time'), true],
  ['time(3) with time zone', withPrecision('time', 3), true],
  ['timestamp', withPrecision('datetime'), false],
  ['timestamp(3)', withPrecision('datetime', 3), false],
  ['timestamp without time zone', withPrecision('datetime'), false],
  ['timestamp(3) without time zone', withPrecision('datetime', 3), false],
  ['timestamp with time zone', withPrecision('datetime'), true],
  ['timestamptz', withPrecision('datetime'), true],
  ['timestamp(3) with time zone', withPrecision('datetime', 3), true],
  ['json', { base: 'json' }, false],
  ['jsonb', { base: 'json' }, true],
  ['uuid', { base: 'uuid' }, false],
];

/** Appendix B, `mysql`: each name of each row. */
const MYSQL: Row[] = [
  ['tinyint(1)', { base: 'boolean' }, false],
  ['TINYINT(1)', { base: 'boolean' }, false],
  ['int', integer, false],
  ['integer', integer, false],
  ['int(11)', integer, false],
  ['INT(11)', integer, false],
  ['int unsigned', integer, true],
  ['int(10) unsigned', integer, true],
  ['tinyint', integer, true],
  ['tinyint(4)', integer, true],
  ['smallint', integer, true],
  ['mediumint', integer, true],
  ['bigint', integer, true],
  ['bigint(20)', integer, true],
  ['year', integer, true],
  ['year(4)', integer, true],
  ['decimal', decimal(), false],
  ['decimal(10,2)', decimal(10, 2), false],
  ['numeric(10, 2)', decimal(10, 2), false],
  ['dec(5)', decimal(5), false],
  ['fixed', decimal(), false],
  ['double precision', float(), false],
  ['double', float(), false],
  ['real', float(), false],
  ['double(10,2)', float(), true],
  ['float', float(), true],
  ['float(10)', float(10), false],
  ['boolean', { base: 'boolean' }, false],
  ['bool', { base: 'boolean' }, false],
  ['varchar(255)', string(255), false],
  ['char', string(1), true],
  ['char(36)', string(36), true],
  ['tinytext', string(), true],
  ['text', string(), true],
  ['mediumtext', string(), true],
  ['longtext', string(), false],
  ['varbinary(16)', binary(16), false],
  ['binary', binary(1), true],
  ['binary(16)', binary(16), true],
  ['tinyblob', binary(), true],
  ['blob', binary(), true],
  ['mediumblob', binary(), true],
  ['longblob', binary(), false],
  ['date', { base: 'date' }, false],
  ['time', withPrecision('time'), false],
  ['time(3)', withPrecision('time', 3), false],
  ['datetime', withPrecision('datetime'), false],
  ['datetime(6)', withPrecision('datetime', 6), false],
  ['timestamp', withPrecision('datetime'), true],
  ['timestamp(3)', withPrecision('datetime', 3), true],
  ['json', { base: 'json' }, false],
];

/** pg_dump's shape of a serial column: NOT NULL, OWNED BY, SET DEFAULT nextval. */
const dumped = (type: string, owner = 'public.t.id', notNull = 'NOT NULL') =>
  [
    `CREATE TABLE public.t (id ${type} ${notNull}, x integer, y integer);`,
    'CREATE SEQUENCE public.t_id_seq AS integer START WITH 1;',
    `ALTER SEQUENCE public.t_id_seq OWNED BY ${owner};`,
    "ALTER TABLE ONLY public.t ALTER COLUMN id SET DEFAULT nextval('public.t_id_seq'::regclass);",
  ].join('\n');

describe('타입', () => {
  describe('부록 B: postgresql', () => {
    test.each(POSTGRESQL)('%j', (text, type, kept) => {
      expect(column(pg, text)).toEqual({
        type,
        types: kept ? raw(pg, text) : undefined,
        nullable: text.includes('serial') ? false : undefined,
      });
    });
  });

  describe('부록 B: mysql', () => {
    test.each(MYSQL)('%j', (text, type, kept) => {
      expect(column(my, text)).toEqual({
        type,
        types: kept ? raw(my, text) : undefined,
        nullable: undefined,
      });
    });
  });

  describe('부록 B: parameters that do not fit', () => {
    test.each([
      [pg, 'integer(5)'],
      [pg, 'boolean(1)'],
      [pg, 'varchar(0)'],
      [pg, 'numeric(0)'],
      [pg, 'float(0)'],
      [pg, 'time(0)'],
      [pg, 'varchar(9007199254740992)'],
      [pg, 'numeric(10,9007199254740992)'],
      [pg, 'varchar(10,2)'],
      [my, 'json(5)'],
      [my, 'varchar(0)'],
      [my, 'datetime(9007199254740992)'],
    ])('%s: %j has no logical type and keeps its text', (dialect, text) => {
      expect(column(dialect, text)).toEqual({
        type: undefined,
        types: raw(dialect, text),
        nullable: undefined,
      });
    });

    test.each([
      [pg, 'varchar(10485761)', string(10485761)],
      [pg, 'numeric(1001,2)', decimal(1001, 2)],
      [my, 'varchar(70000)', string(70000)],
      [my, 'decimal(66,2)', decimal(66, 2)],
    ])(
      '%s: %j that mapType does not support keeps its text',
      (dialect, text, type) => {
        expect(column(dialect, text)).toEqual({
          type,
          types: raw(dialect, text),
          nullable: undefined,
        });
      },
    );
  });

  describe('부록 B: names not in the table, arrays, clauses', () => {
    test.each([
      [pg, "enum('a','b')"],
      [pg, 'public.mood'],
      [pg, '"char"'],
      [pg, 'geometry(Point,4326)'],
      [pg, 'interval'],
      [pg, 'money'],
      [pg, 'inet'],
      [pg, 'xml'],
      [pg, 'int4range'],
      [pg, 'integer[]'],
      [pg, 'varchar(10)[]'],
      [pg, 'numeric(10, 2)[]'],
      [my, "enum('a','b')"],
      [my, "set('a','b')"],
      [my, 'bit'],
      [my, 'geometry'],
      [my, 'national varchar(10)'],
      [my, 'integerx'],
    ])('%s: %j has no logical type', (dialect, text) => {
      expect(column(dialect, text)).toEqual({
        type: undefined,
        types: raw(dialect, text),
        nullable: undefined,
      });
    });

    test.each([
      [pg, 'text COLLATE "C"', string()],
      [pg, 'varchar(10) COLLATE "C"', string(10)],
      [my, 'varchar(10) CHARACTER SET latin1', string(10)],
      [my, 'int ZEROFILL', integer],
      [
        my,
        'datetime(3) ON UPDATE CURRENT_TIMESTAMP(3)',
        withPrecision('datetime', 3),
      ],
    ])('%s: %j keeps its logical type and its text', (dialect, text, type) => {
      expect(column(dialect, text)).toEqual({
        type,
        types: raw(dialect, text),
        nullable: undefined,
      });
    });

    test('a column with no type has no type', () => {
      expect(column(pg, 'NOT NULL')).toEqual({
        type: undefined,
        types: undefined,
        nullable: false,
      });
    });
  });

  describe('타입 글자의 잇기', () => {
    test.each([
      [my, 'int /* x */ unsigned', 'int unsigned'],
      [my, 'bigint NOT NULL AUTO_INCREMENT', 'bigint AUTO_INCREMENT'],
      [
        my,
        "varchar(10) CHARACTER SET latin1 COLLATE latin1_bin DEFAULT 'x'",
        'varchar(10) CHARACTER SET latin1 COLLATE latin1_bin',
      ],
      [my, 'bigint(\n   20 )', 'bigint( 20 )'],
      [my, 'int(10)unsigned', 'int(10)unsigned'],
      [pg, 'numeric(10, 2) []', 'numeric(10, 2) []'],
      [pg, 'varchar(10)  COLLATE\t"C"', 'varchar(10) COLLATE "C"'],
    ])('%s: %j is the text %j', (dialect, text, joined) => {
      expect(column(dialect, text).types).toEqual(raw(dialect, joined));
    });

    test('numeric(10, 2) is decimal 10, 2 with no raw text', () => {
      expect(column(pg, 'numeric(10, 2)')).toEqual({
        type: decimal(10, 2),
        types: undefined,
        nullable: undefined,
      });
    });
  });

  describe('시간대', () => {
    test.each([
      ['timestamp(3) with time zone', withPrecision('datetime', 3)],
      ['TIMESTAMP(3)  WITH TIME ZONE', withPrecision('datetime', 3)],
      ['time(3) with time zone', withPrecision('time', 3)],
    ])('%j has precision 3 and its text as written', (text, type) => {
      expect(column(pg, text)).toEqual({
        type,
        types: raw(pg, text.replace('  ', ' ')),
        nullable: undefined,
      });
    });

    test('the exported text has the zone as written', () => {
      const result = importDdl(
        'CREATE TABLE t (a timestamp(3) with time zone, b time(3) with time zone);',
        pg,
      );
      const text = exportDdl(result.model!, ddlDialects.postgresql).text;
      expect(text).toContain('timestamp(3) with time zone');
      expect(text).toContain('time(3) with time zone');
    });

    test('timestamp(3) without time zone is the type only', () => {
      expect(column(pg, 'timestamp(3) without time zone')).toEqual({
        type: withPrecision('datetime', 3),
        types: undefined,
        nullable: undefined,
      });
    });

    test('with time zone needs the whole words', () => {
      expect(column(pg, 'timestamp with time zonex')).toEqual({
        type: withPrecision('datetime'),
        types: raw(pg, 'timestamp with time zonex'),
        nullable: undefined,
      });
    });
  });

  describe('따옴표 안', () => {
    test.each([
      [my, "enum('a  b')"],
      [my, "ENUM('a  b', 'C')"],
      [my, "enum('a\\'B', 'c')"],
      [my, "enum('a\\'B' , 'c')"],
      [pg, 'varchar(10) COLLATE "Timestamp"'],
    ])('%s: the raw text of %j is as written', (dialect, text) => {
      expect(column(dialect, text).types).toEqual(raw(dialect, text));
    });

    test('a quoted type name is not a name of the table', () => {
      expect(column(pg, '"TIMESTAMP"')).toEqual({
        type: undefined,
        types: raw(pg, '"TIMESTAMP"'),
        nullable: undefined,
      });
    });
  });

  describe('선언의 NOT NULL', () => {
    test.each([
      [pg, 'serial', integer, 'serial'],
      [pg, 'BIGSERIAL', integer, 'BIGSERIAL'],
      [pg, 'serial8', integer, 'serial8'],
      [
        pg,
        'int GENERATED BY DEFAULT AS IDENTITY',
        integer,
        'int GENERATED BY DEFAULT AS IDENTITY',
      ],
      [
        pg,
        'int GENERATED BY DEFAULT AS IDENTITY (START WITH 5)',
        integer,
        'int GENERATED BY DEFAULT AS IDENTITY (START WITH 5)',
      ],
      [
        pg,
        'int4 generated always as identity',
        integer,
        'int4 generated always as identity',
      ],
      [
        pg,
        'int NOT NULL GENERATED BY DEFAULT AS IDENTITY',
        integer,
        'int GENERATED BY DEFAULT AS IDENTITY',
      ],
      [my, 'int AUTO_INCREMENT UNIQUE', integer, 'int AUTO_INCREMENT'],
      [my, 'int auto_increment', integer, 'int auto_increment'],
      [
        my,
        'bigint unsigned NOT NULL AUTO_INCREMENT',
        integer,
        'bigint unsigned AUTO_INCREMENT',
      ],
    ])('%s: %j is not nullable', (dialect, text, type, types) => {
      expect(column(dialect, text)).toEqual({
        type,
        types: raw(dialect, types),
        nullable: false,
      });
    });

    test.each([
      [pg, 'int GENERATED ALWAYS AS (a * 2) STORED', integer],
      [pg, 'identity', undefined],
      [pg, 'public.identity', undefined],
      [pg, 'public.serial', undefined],
      [pg, 'mytype(serial)', undefined],
      [pg, 'int COLLATE serial', integer],
      [my, 'mytype(auto_increment)', undefined],
      [my, "enum('AUTO_INCREMENT')", undefined],
      [my, 'int GENERATED ALWAYS AS (a * 2) STORED', integer],
    ])('%s: %j stays nullable', (dialect, text, type) => {
      expect(column(dialect, text)).toEqual({
        type,
        types: raw(dialect, text),
        nullable: undefined,
      });
    });

    const alter = (statements: string) =>
      typed(
        attributeOf(
          importDdl(`CREATE TABLE t (c integer);\n${statements}`, pg),
          't',
          'c',
        ),
      );

    test('ADD GENERATED ALWAYS AS IDENTITY is added to the type text', () => {
      expect(
        alter('ALTER TABLE t ALTER COLUMN c ADD GENERATED ALWAYS AS IDENTITY;'),
      ).toEqual({
        type: integer,
        types: raw(pg, 'integer GENERATED ALWAYS AS IDENTITY'),
        nullable: false,
      });
    });

    test('ADD GENERATED BY DEFAULT AS IDENTITY drops what is in brackets', () => {
      expect(
        alter(
          'ALTER TABLE ONLY t ALTER COLUMN c ADD GENERATED BY DEFAULT AS IDENTITY (\n  SEQUENCE NAME public.s\n  START WITH 1\n  CACHE 1\n);',
        ),
      ).toEqual({
        type: integer,
        types: raw(pg, 'integer GENERATED BY DEFAULT AS IDENTITY'),
        nullable: false,
      });
    });

    test('the words of ADD GENERATED keep their case', () => {
      expect(
        alter('ALTER TABLE t ALTER c add generated By Default as identity;')
          .types,
      ).toEqual(raw(pg, 'integer generated By Default as identity'));
    });

    test('a column with no type takes the words alone (D-06)', () => {
      const result = importDdl(
        'CREATE TABLE t (c NOT NULL);\nALTER TABLE t ALTER COLUMN c ADD GENERATED ALWAYS AS IDENTITY;',
        pg,
      );
      expect(typed(attributeOf(result, 't', 'c'))).toEqual({
        type: undefined,
        types: raw(pg, 'GENERATED ALWAYS AS IDENTITY'),
        nullable: false,
      });
    });

    test('an identity ALTER of another form is unsupported-alter and changes nothing', () => {
      const statement =
        'ALTER TABLE t ALTER COLUMN c ADD GENERATED ALWAYS AS IDENTITY (START WITH 1) CACHE;';
      const result = importDdl(`CREATE TABLE t (c integer);\n${statement}`, pg);
      expect(typed(attributeOf(result, 't', 'c'))).toEqual({
        type: integer,
        types: undefined,
        nullable: undefined,
      });
      expect(result.issues).toEqual([
        {
          code: 'unsupported-alter',
          severity: 'warning',
          line: 2,
          column: statement.indexOf('ALTER COLUMN') + 1,
          message: 'ALTER TABLE "t": ALTER COLUMN is not imported',
        },
      ]);
    });

    test('SET NOT NULL keeps the words of ADD GENERATED', () => {
      expect(
        alter(
          'ALTER TABLE t ALTER COLUMN c ADD GENERATED ALWAYS AS IDENTITY;\nALTER TABLE t ALTER COLUMN c SET NOT NULL;',
        ),
      ).toEqual({
        type: integer,
        types: raw(pg, 'integer GENERATED ALWAYS AS IDENTITY'),
        nullable: false,
      });
    });

    test.each([
      ['SET NOT NULL', 'DROP NOT NULL', undefined],
      ['DROP NOT NULL', 'SET NOT NULL', false],
    ])('%s then %s: the last one wins', (first, second, nullable) => {
      expect(
        alter(
          `ALTER TABLE t ALTER COLUMN c ${first};\nALTER TABLE t ALTER COLUMN c ${second};`,
        ).nullable,
      ).toBe(nullable);
    });

    test.each([
      [
        pg,
        'CREATE TABLE t (c serial);\nALTER TABLE t ALTER COLUMN c DROP NOT NULL;',
      ],
      [
        pg,
        'CREATE TABLE t (c int GENERATED ALWAYS AS IDENTITY NOT NULL);\nALTER TABLE t ALTER COLUMN c DROP NOT NULL;',
      ],
      [
        my,
        'CREATE TABLE t (c int NOT NULL AUTO_INCREMENT);\nALTER TABLE t MODIFY c int NULL AUTO_INCREMENT;',
      ],
    ])(
      '%s: DROP NOT NULL does not win over the declaration',
      (dialect, text) => {
        expect(
          typed(attributeOf(importDdl(text, dialect), 't', 'c')).nullable,
        ).toBe(false);
      },
    );
  });

  describe('serial 되돌리기의 타입', () => {
    test.each([
      ['smallint', 'smallserial'],
      ['int2', 'smallserial'],
      ['integer', 'serial'],
      ['int', 'serial'],
      ['INT4', 'serial'],
      ['bigint', 'bigserial'],
      ['int8', 'bigserial'],
    ])('%s in the shape of pg_dump becomes %s', (type, serial) => {
      const result = importDdl(dumped(type), pg);
      expect(typed(attributeOf(result, 't', 'id'))).toEqual({
        type: integer,
        types: raw(pg, serial),
        nullable: false,
      });
    });

    test('NOT NULL set by ALTER counts', () => {
      const text = [
        'CREATE TABLE public.t (id bigint);',
        'ALTER TABLE public.t ALTER COLUMN id SET NOT NULL;',
        'ALTER SEQUENCE public.t_id_seq OWNED BY public.t.id;',
        "ALTER TABLE public.t ALTER COLUMN id SET DEFAULT nextval('public.t_id_seq'::regclass);",
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id')).types).toEqual(
        raw(pg, 'bigserial'),
      );
    });

    test('the owner is found with the search path of ALTER SEQUENCE', () => {
      const text = [
        'CREATE TABLE public.t (id integer NOT NULL);',
        'SET search_path = public;',
        'ALTER SEQUENCE t_id_seq OWNED BY t.id;',
        'SET search_path = other;',
        "ALTER TABLE public.t ALTER COLUMN id SET DEFAULT nextval('t_id_seq'::regclass);",
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id')).types).toEqual(
        raw(pg, 'serial'),
      );
    });

    test('a quoted sequence name is read as a name', () => {
      const text = [
        'CREATE TABLE t (id integer NOT NULL);',
        'ALTER SEQUENCE "T_seq" OWNED BY t.id;',
        `ALTER TABLE t ALTER COLUMN id SET DEFAULT nextval('"T_seq"'::regclass);`,
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id')).types).toEqual(
        raw(pg, 'serial'),
      );
    });

    test('an unquoted sequence name is folded', () => {
      const text = [
        'CREATE TABLE t (id integer NOT NULL);',
        'ALTER SEQUENCE t_seq OWNED BY t.id;',
        `ALTER TABLE t ALTER COLUMN id SET DEFAULT nextval('T_SEQ'::regclass);`,
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id')).types).toEqual(
        raw(pg, 'serial'),
      );
    });

    test('a default written in the column definition counts', () => {
      const text = [
        "CREATE TABLE t (id bigint DEFAULT nextval('s'::regclass) NOT NULL);",
        'ALTER SEQUENCE s OWNED BY t.id;',
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id')).types).toEqual(
        raw(pg, 'bigserial'),
      );
    });

    test.each([
      ['a nullable column', dumped('integer', 'public.t.id', '')],
      ['no OWNED BY', dumped('integer').replace(/ALTER SEQUENCE .*\n/, '')],
      ['OWNED BY another column', dumped('integer', 'public.t.x')],
      ['OWNED BY NONE', dumped('integer', 'NONE')],
      ['OWNED BY a table of another schema', dumped('integer', 'other.t.id')],
      [
        'a schema on one side only',
        dumped('integer').replace("'public.t_id_seq'", "'t_id_seq'"),
      ],
      [
        'a name that is not a qualified name',
        dumped('integer').replace("'public.t_id_seq'", "'a.b.c.d'"),
      ],
      ['a type that is not one of the three', dumped('numeric')],
      [
        'NEXTVAL in capitals',
        dumped('integer').replace('nextval(', 'NEXTVAL('),
      ],
      ['a cast to text', dumped('integer').replace('::regclass', '::text')],
    ])('%s keeps the type', (_, text) => {
      const attribute = attributeOf(importDdl(text, pg), 't', 'id');
      expect(attribute.physical?.types).toBeUndefined();
    });

    test('a sequence two columns use keeps both types', () => {
      const text = [
        dumped('integer'),
        "ALTER TABLE ONLY public.t ALTER COLUMN x SET DEFAULT nextval('public.t_id_seq'::regclass);",
      ].join('\n');
      const result = importDdl(text, pg);
      expect(typed(attributeOf(result, 't', 'id')).types).toBeUndefined();
      expect(typed(attributeOf(result, 't', 'x')).types).toBeUndefined();
    });

    test('a sequence of two tables keeps both types', () => {
      const text = [
        dumped('integer'),
        "CREATE TABLE public.u (id integer NOT NULL DEFAULT nextval('public.t_id_seq'::regclass));",
      ].join('\n');
      const result = importDdl(text, pg);
      expect(typed(attributeOf(result, 't', 'id')).types).toBeUndefined();
    });

    test.each([
      [
        'a default dropped later',
        "ALTER TABLE ONLY public.t ALTER COLUMN x SET DEFAULT nextval('public.t_id_seq'::regclass);\nALTER TABLE public.t ALTER COLUMN x DROP DEFAULT;",
      ],
      [
        'a default replaced later',
        "ALTER TABLE ONLY public.t ALTER COLUMN x SET DEFAULT nextval('public.t_id_seq'::regclass);\nALTER TABLE public.t ALTER COLUMN x SET DEFAULT 0;",
      ],
      [
        'a table dropped later',
        "CREATE TABLE public.u (id integer NOT NULL DEFAULT nextval('public.t_id_seq'::regclass));\nDROP TABLE public.u;",
      ],
    ])(
      'only the final defaults of remaining tables share a sequence (D-06): %s',
      (_, more) => {
        const result = importDdl(`${dumped('integer')}\n${more}`, pg);
        expect(typed(attributeOf(result, 't', 'id')).types).toEqual(
          raw(pg, 'serial'),
        );
      },
    );

    test('id serial stays serial', () => {
      expect(column(pg, 'serial')).toEqual({
        type: integer,
        types: raw(pg, 'serial'),
        nullable: false,
      });
    });

    test('mysql does not restore serials', () => {
      const text =
        "CREATE TABLE t (id int NOT NULL DEFAULT nextval('s'::regclass));";
      expect(typed(attributeOf(importDdl(text, my), 't', 'id'))).toEqual({
        type: integer,
        types: undefined,
        nullable: false,
      });
    });
  });

  describe('serial 되돌리기의 기본값과 경고', () => {
    const NEXTVAL = "nextval('public.t_id_seq'::regclass)";

    /** `sequence-not-imported` on column `c` of `public.t`, at its name in line 1. */
    const notImported = (
      text: string,
      c: string,
      value = NEXTVAL,
      table = 'public.t',
    ): DdlImportIssue => ({
      code: 'sequence-not-imported',
      severity: 'warning',
      line: 1,
      column: text.split('\n')[0]!.search(new RegExp(`[( ]${c} `)) + 2,
      message: `column "${table}"."${c}": the default "${value}" uses a sequence, and sequences are not imported; the exported DDL needs that sequence to exist`,
    });

    test.each([['smallint'], ['integer'], ['bigint']])(
      '%s in the shape of pg_dump has no default and no warning',
      (type) => {
        const result = importDdl(dumped(type), pg);
        expect(result.issues).toEqual([]);
        expect('default' in attributeOf(result, 't', 'id')).toBe(false);
      },
    );

    test.each([
      ['a nullable column', dumped('integer', 'public.t.id', '')],
      ['no OWNED BY', dumped('integer').replace(/ALTER SEQUENCE .*\n/, '')],
      ['OWNED BY another column', dumped('integer', 'public.t.x')],
    ])('%s keeps the default as an expression and warns once', (_, text) => {
      const result = importDdl(text, pg);
      expect(attributeOf(result, 't', 'id').default).toEqual({
        expression: NEXTVAL,
      });
      expect(result.issues).toEqual([notImported(text, 'id')]);
    });

    test('a sequence two columns use keeps both defaults and warns twice', () => {
      const text = [
        dumped('integer'),
        `ALTER TABLE ONLY public.t ALTER COLUMN x SET DEFAULT ${NEXTVAL};`,
      ].join('\n');
      const result = importDdl(text, pg);
      for (const c of ['id', 'x']) {
        expect(attributeOf(result, 't', c).default).toEqual({
          expression: NEXTVAL,
        });
      }
      expect(result.issues).toEqual([
        notImported(text, 'id'),
        notImported(text, 'x'),
      ]);
    });

    test('id serial has no default and no warning', () => {
      const result = importDdl('CREATE TABLE t (id serial);', pg);
      expect(result.issues).toEqual([]);
      expect('default' in attributeOf(result, 't', 'id')).toBe(false);
    });

    test("n integer DEFAULT nextval('sq') keeps its type and warns", () => {
      const text = "CREATE TABLE t (n integer DEFAULT nextval('sq'));";
      const result = importDdl(text, pg);
      const attribute = attributeOf(result, 't', 'n');
      expect(typed(attribute)).toEqual({
        type: integer,
        types: undefined,
        nullable: undefined,
      });
      expect(attribute.default).toEqual({ expression: "nextval('sq')" });
      expect(result.issues).toEqual([
        notImported(text, 'n', "nextval('sq')", 't'),
      ]);
    });

    test('NEXTVAL in capitals is not restored and warns', () => {
      const text = dumped('integer').replace('nextval(', 'NEXTVAL(');
      const result = importDdl(text, pg);
      expect(result.issues).toEqual([
        notImported(text, 'id', "NEXTVAL('public.t_id_seq'::regclass)"),
      ]);
    });

    test('mysql does not warn about nextval', () => {
      const result = importDdl(
        "CREATE TABLE t (id int NOT NULL DEFAULT nextval('s'));",
        my,
      );
      expect(result.issues).toEqual([]);
      expect(attributeOf(result, 't', 'id').default).toEqual({
        expression: "nextval('s')",
      });
    });

    test('the default after COLUMN_FORMAT DEFAULT is 3', () => {
      const result = importDdl(
        'CREATE TABLE t (c int NOT NULL COLUMN_FORMAT DEFAULT DEFAULT 3);',
        my,
      );
      expect(attributeOf(result, 't', 'c').default).toBe(3);
    });
  });

  describe('MySQL의 SERIAL', () => {
    const unfolded = {
      type: integer,
      types: raw(my, 'bigint unsigned AUTO_INCREMENT'),
      nullable: false,
    };

    test.each([
      'SERIAL',
      'serial',
      'Serial',
      'SERIAL PRIMARY KEY',
      'SERIAL UNIQUE',
    ])('%j is bigint unsigned AUTO_INCREMENT', (text) => {
      expect(column(my, text)).toEqual(unfolded);
    });

    test('CREATE TABLE p (id SERIAL, x int)', () => {
      const result = importDdl('CREATE TABLE p (id SERIAL, x int);', my);
      expect(typed(attributeOf(result, 'p', 'id'))).toEqual(unfolded);
      expect(typed(attributeOf(result, 'p', 'x'))).toEqual({
        type: integer,
        types: undefined,
        nullable: undefined,
      });
    });

    test('the tokens after SERIAL stay', () => {
      expect(column(my, "SERIAL COMMENT 'x' INVISIBLE")).toEqual({
        ...unfolded,
        types: raw(my, 'bigint unsigned AUTO_INCREMENT INVISIBLE'),
      });
    });

    test.each([
      ['MODIFY', 'CREATE TABLE t (c int);\nALTER TABLE t MODIFY c SERIAL;'],
      [
        'ADD COLUMN',
        'CREATE TABLE t (a int);\nALTER TABLE t ADD COLUMN c SERIAL;',
      ],
    ])('%s … SERIAL', (_, text) => {
      expect(typed(attributeOf(importDdl(text, my), 't', 'c'))).toEqual(
        unfolded,
      );
    });

    test('MODIFY … SERIAL then MODIFY … bigint', () => {
      const text =
        'CREATE TABLE t (c SERIAL);\nALTER TABLE t MODIFY c SERIAL;\nALTER TABLE t MODIFY c bigint;';
      expect(typed(attributeOf(importDdl(text, my), 't', 'c'))).toEqual({
        type: integer,
        types: raw(my, 'bigint'),
        nullable: undefined,
      });
    });

    test('postgresql keeps serial', () => {
      expect(column(pg, 'SERIAL').types).toEqual(raw(pg, 'SERIAL'));
    });
  });

  describe('MySQL의 SERIAL이 품은 키', () => {
    const keysOf = (result: DdlImport, entity = 't') =>
      result.model!.entities.find((e) => e.data.id === entity)!.data.keys;

    test('CREATE TABLE p (id SERIAL, x int): one alternate key id', () => {
      const result = importDdl('CREATE TABLE p (id SERIAL, x int);', my);
      expect(keysOf(result, 'p')).toEqual([
        {
          id: 'id',
          kind: 'alternate',
          attributes: ['id'],
          physical: { name: 'id' },
        },
      ]);
      expect(result.issues).toEqual([]);
    });

    test('it is the model of what mysqldump writes for it', () => {
      const serial = importDdl('CREATE TABLE p (id SERIAL, x int);', my);
      const dumpedSerial = importDdl(
        'CREATE TABLE p (id bigint unsigned NOT NULL AUTO_INCREMENT, x int, UNIQUE KEY id (id));',
        my,
      );
      expect(serializeModel(serial.model!)).toEqual(
        serializeModel(dumpedSerial.model!),
      );
    });

    test('the exported text has no serial and one UNIQUE', () => {
      const exported = exportDdl(
        importDdl('CREATE TABLE p (id SERIAL, x int);', my).model!,
        ddlDialects.mysql,
      );
      expect(exported.text).not.toMatch(/serial/i);
      expect(exported.text.match(/UNIQUE/g)).toHaveLength(1);
    });

    test.each([
      ['SERIAL PRIMARY KEY', { id: 'pk', kind: 'primary', attributes: ['id'] }],
      ['SERIAL UNIQUE', { id: 'ak', kind: 'alternate', attributes: ['id'] }],
    ])('id %s has that key only', (definition, expected) => {
      const result = importDdl(`CREATE TABLE t (id ${definition}, x int);`, my);
      expect(keysOf(result)).toEqual([expected]);
    });

    test('MODIFY … SERIAL again and again: one key, exported with no duplicate-name', () => {
      const result = importDdl(
        'CREATE TABLE t (id SERIAL); ALTER TABLE t MODIFY id SERIAL; ALTER TABLE t MODIFY id SERIAL;',
        my,
      );
      expect(keysOf(result)).toEqual([
        {
          id: 'id',
          kind: 'alternate',
          attributes: ['id'],
          physical: { name: 'id' },
        },
      ]);
      const exported = exportDdl(result.model!, ddlDialects.mysql);
      expect(
        exported.issues.filter((issue) => issue.code === 'duplicate-name'),
      ).toEqual([]);
    });

    test('a key named like the column leaves the serial key unnamed', () => {
      for (const text of [
        'CREATE TABLE u (a int, id int, KEY id (a)); ALTER TABLE u MODIFY id SERIAL;',
        'CREATE TABLE u (a int, Id int, KEY iD (a)); ALTER TABLE u MODIFY ID SERIAL;',
      ]) {
        const result = importDdl(text, my);
        const keys = keysOf(result, 'u')!;
        expect(keys[0]).toEqual({
          id: 'ak',
          kind: 'alternate',
          attributes: ['id'],
        });
        expect(keys).toHaveLength(2);
        expect(keys[1]!.kind).toBe('inversion');
      }
    });

    test('ALTER TABLE v ADD COLUMN x SERIAL is the key x', () => {
      const result = importDdl(
        'CREATE TABLE v (a int); ALTER TABLE v ADD COLUMN x SERIAL;',
        my,
      );
      expect(keysOf(result, 'v')).toEqual([
        {
          id: 'x',
          kind: 'alternate',
          attributes: ['x'],
          physical: { name: 'x' },
        },
      ]);
    });

    test('MODIFY … SERIAL then MODIFY … bigint has no key', () => {
      const result = importDdl(
        'CREATE TABLE t (id int); ALTER TABLE t MODIFY id SERIAL; ALTER TABLE t MODIFY id bigint;',
        my,
      );
      expect(keysOf(result)).toBeUndefined();
    });

    test('keys of more columns, an index and a key on another column do not count', () => {
      const result = importDdl(
        'CREATE TABLE t (id SERIAL, b int, PRIMARY KEY (id, b), UNIQUE (b), KEY k (id));',
        my,
      );
      expect(keysOf(result)).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id', 'b'] },
        { id: 'ak', kind: 'alternate', attributes: ['b'] },
        {
          id: 'id',
          kind: 'alternate',
          attributes: ['id'],
          physical: { name: 'id' },
        },
        {
          id: 'k',
          kind: 'inversion',
          attributes: ['id'],
          physical: { name: 'k' },
        },
      ]);
    });

    test('a key that is not imported does not count, the serial key is at the end of the alternates', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, id SERIAL, UNIQUE KEY u (id, id), UNIQUE KEY v (a)); ALTER TABLE t ADD UNIQUE KEY w (a);',
        my,
      );
      expect(keysOf(result)!.map((k) => k.id)).toEqual(['v', 'w', 'id']);
    });

    test('an unnamed serial key comes after the written unnamed keys (D-06)', () => {
      const result = importDdl(
        'CREATE TABLE t (id SERIAL, b int, KEY id (b), UNIQUE (b));',
        my,
      );
      expect(keysOf(result)).toEqual([
        { id: 'ak', kind: 'alternate', attributes: ['b'] },
        { id: 'ak_2', kind: 'alternate', attributes: ['id'] },
        {
          id: 'id',
          kind: 'inversion',
          attributes: ['b'],
          physical: { name: 'id' },
        },
      ]);
    });

    test('two serial columns, in the order of the columns', () => {
      const result = importDdl(
        'CREATE TABLE t (b SERIAL, a SERIAL, UNIQUE KEY z (a));',
        my,
      );
      expect(keysOf(result)!.map((k) => [k.id, k.attributes])).toEqual([
        ['z', ['a']],
        ['b', ['b']],
      ]);
    });
  });

  describe('serial 되돌리기의 (2): 가져온 PK (나)', () => {
    test('a column of the primary key without NOT NULL is restored', () => {
      const result = importDdl(
        dumped('integer', 'public.t.id', 'PRIMARY KEY'),
        pg,
      );
      const id = attributeOf(result, 't', 'id');
      expect(typed(id)).toEqual({
        type: integer,
        types: raw(pg, 'serial'),
        nullable: false,
      });
      expect(id.default).toBeUndefined();
      expect(result.issues).toEqual([]);
    });

    test('a primary key that is not imported does not count', () => {
      const text = [
        'CREATE TABLE public.t (id bigint, x integer, PRIMARY KEY (x), PRIMARY KEY (id));',
        'ALTER SEQUENCE public.t_id_seq OWNED BY public.t.id;',
        "ALTER TABLE ONLY public.t ALTER COLUMN id SET DEFAULT nextval('public.t_id_seq'::regclass);",
      ].join('\n');
      expect(typed(attributeOf(importDdl(text, pg), 't', 'id'))).toEqual({
        type: integer,
        types: raw(pg, 'bigint'),
        nullable: undefined,
      });
    });
  });

  describe('생성 절과 값을 받는 속성 낱말', () => {
    test.each([
      [pg, 'int GENERATED ALWAYS AS (id * 2) STORED', integer, undefined],
      [pg, 'generated', undefined, undefined],
      [pg, 'text STORAGE DEFAULT', string(), undefined],
      [pg, 'text COMPRESSION default NOT NULL', string(), false],
      [my, 'int GENERATED ALWAYS AS (t + 1) VIRTUAL NOT NULL', integer, false],
      [my, 'int AS (t * 2) STORED', integer, undefined],
      [my, 'int NOT NULL COLUMN_FORMAT DEFAULT DEFAULT 3', integer, false],
    ])('%s: %j', (dialect, text, type, nullable) => {
      const joined = text.replace(' NOT NULL', '').replace(' DEFAULT 3', '');
      expect(column(dialect, text)).toEqual({
        type,
        types: raw(dialect, joined),
        nullable,
      });
    });
  });

  describe('FK의 묶음', () => {
    /** The place of `marker` (at its `^`) in a text of one line. */
    const place = (text: string, marker: string) => {
      const index = text.indexOf(marker.replace('^', ''));
      if (index < 0) throw new Error(`no ${marker}`);
      return { line: 1, column: index + Math.max(marker.indexOf('^'), 0) + 1 };
    };
    const issue = (
      code: DdlImportIssue['code'],
      text: string,
      marker: string,
      message: string,
    ): DdlImportIssue => ({
      code,
      severity: 'warning',
      ...place(text, marker),
      message,
    });
    const read = (text: string, dialect: DdlImportDialect) => {
      const result = importDdl(text, dialect);
      expect(result.model, JSON.stringify(result.issues)).toBeDefined();
      return result;
    };
    const keeps = (c: string, own: string, parent: string, gives: string) =>
      `column "c"."${c}" has the type "${own}", but the referenced column ${parent} gives "${gives}"; the column keeps its type until the relationship is edited`;

    test('postgresql: parent bigserial, child bigint: the child has bigserial too, no warning', () => {
      const result = read(
        'CREATE TABLE p (id bigserial PRIMARY KEY); CREATE TABLE c (pid bigint, FOREIGN KEY (pid) REFERENCES p (id));',
        pg,
      );
      expect(result.issues).toEqual([]);
      expect(typed(attributeOf(result, 'c', 'pid'))).toEqual({
        type: integer,
        types: raw(pg, 'bigserial'),
        nullable: undefined,
      });
    });

    test('mysql: parent bigint AUTO_INCREMENT, child bigint: the same', () => {
      const result = read(
        'CREATE TABLE p (id bigint AUTO_INCREMENT PRIMARY KEY); CREATE TABLE c (pid bigint, FOREIGN KEY (pid) REFERENCES p (id));',
        my,
      );
      expect(result.issues).toEqual([]);
      expect(typed(attributeOf(result, 'c', 'pid')).types).toEqual(
        raw(my, 'bigint AUTO_INCREMENT'),
      );
    });

    test('child varchar(20), parent varchar(10): length 10, its own raw text, one warning', () => {
      const text =
        'CREATE TABLE p (id varchar(10) PRIMARY KEY); CREATE TABLE c (pid varchar(20), FOREIGN KEY (pid) REFERENCES p (id));';
      const result = read(text, pg);
      expect(typed(attributeOf(result, 'c', 'pid'))).toEqual({
        type: string(10),
        types: raw(pg, 'varchar(20)'),
        nullable: undefined,
      });
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^pid',
          'column "c"."pid" has the type "varchar(20)", but the referenced column "p"."id" gives "varchar(10)"; the column keeps its type until the relationship is edited',
        ),
      ]);
    });

    test('child integer, parent bigint: a warning', () => {
      const text =
        'CREATE TABLE p (id bigint PRIMARY KEY); CREATE TABLE c (pid integer, FOREIGN KEY (pid) REFERENCES p (id));';
      const result = read(text, pg);
      expect(typed(attributeOf(result, 'c', 'pid'))).toEqual({
        type: integer,
        types: undefined,
        nullable: undefined,
      });
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^pid',
          keeps('pid', 'integer', '"p"."id"', 'bigint'),
        ),
      ]);
    });

    test('one column of a bigserial parent and a bigint parent: (나)', () => {
      const text =
        'CREATE TABLE p1 (id bigserial PRIMARY KEY); CREATE TABLE p2 (id bigint PRIMARY KEY); CREATE TABLE c (k bigint, FOREIGN KEY (k) REFERENCES p1 (id), FOREIGN KEY (k) REFERENCES p2 (id));';
      const result = read(text, pg);
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^k',
          'column "c"."k" references "p1"."id" and "p2"."id", whose types are written differently ("bigserial" and "bigint"); the relationships cannot be edited until one of them gets a rolename',
        ),
      ]);
      expect(typed(attributeOf(result, 'c', 'k')).types).toEqual(
        raw(pg, 'bigint'),
      );
    });

    test('(나) names the texts of the parents as written, not their spellings', () => {
      const text =
        'CREATE TABLE p1 (id BIGSERIAL PRIMARY KEY); CREATE TABLE p2 (id serial PRIMARY KEY); CREATE TABLE p3 (id integer PRIMARY KEY); CREATE TABLE c (k bigint, l integer, FOREIGN KEY (k) REFERENCES p1 (id), FOREIGN KEY (k) REFERENCES p2 (id), FOREIGN KEY (l) REFERENCES p2 (id), FOREIGN KEY (l) REFERENCES p3 (id));';
      const result = read(text, pg);
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^k',
          keeps('k', 'bigint', '"p2"."id"', 'integer'),
        ),
        issue(
          'foreign-key-type',
          text,
          ', ^l integer',
          'column "c"."l" references "p2"."id" and "p3"."id", whose types are written differently ("serial" and "integer"); the relationships cannot be edited until one of them gets a rolename',
        ),
      ]);
    });

    test('(나) with BIGSERIAL as written', () => {
      const text =
        'CREATE TABLE p1 (id BIGSERIAL PRIMARY KEY); CREATE TABLE p2 (id bigint PRIMARY KEY); CREATE TABLE c (k bigint, FOREIGN KEY (k) REFERENCES p1 (id), FOREIGN KEY (k) REFERENCES p2 (id));';
      expect(read(text, pg).issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^k',
          'column "c"."k" references "p1"."id" and "p2"."id", whose types are written differently ("BIGSERIAL" and "bigint"); the relationships cannot be edited until one of them gets a rolename',
        ),
      ]);
    });

    test('a child of an integer parent and a varchar(10) parent: the second parent is integer', () => {
      const text =
        'CREATE TABLE p1 (id integer PRIMARY KEY); CREATE TABLE p2 (id varchar(10) PRIMARY KEY); CREATE TABLE c (k integer, FOREIGN KEY (k) REFERENCES p1 (id), FOREIGN KEY (k) REFERENCES p2 (id));';
      const result = read(text, pg);
      expect(typed(attributeOf(result, 'p2', 'id'))).toEqual({
        type: integer,
        types: raw(pg, 'varchar(10)'),
        nullable: false,
      });
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^k',
          keeps('k', 'integer', '"p2"."id"', 'varchar(10)'),
        ),
      ]);
    });

    test('mysql: AUTO_INCREMENT on a child column is removed, and the column stays NOT NULL', () => {
      const text =
        'CREATE TABLE p (id bigint PRIMARY KEY); CREATE TABLE c (pid bigint AUTO_INCREMENT, KEY (pid), FOREIGN KEY (pid) REFERENCES p (id));';
      const result = read(text, my);
      expect(result.issues).toEqual([
        issue(
          'auto-increment-removed',
          text,
          'c (^pid',
          'column "c"."pid": the type "bigint AUTO_INCREMENT" generates values, but the column takes its value from a foreign key; imported as "bigint"',
        ),
      ]);
      expect(typed(attributeOf(result, 'c', 'pid'))).toEqual({
        type: integer,
        types: raw(my, 'bigint'),
        nullable: false,
      });
    });

    test('postgresql: a serial column in the shape of pg_dump that is a child becomes bigint', () => {
      const text =
        "CREATE TABLE p (id bigint NOT NULL, CONSTRAINT p_pkey PRIMARY KEY (id)); CREATE TABLE c (id bigint NOT NULL, CONSTRAINT c_pkey PRIMARY KEY (id), CONSTRAINT c_id_fkey FOREIGN KEY (id) REFERENCES p (id)); ALTER SEQUENCE c_id_seq OWNED BY c.id; ALTER TABLE ONLY c ALTER COLUMN id SET DEFAULT nextval('c_id_seq'::regclass);";
      const result = read(text, pg);
      expect(result.issues).toEqual([
        issue(
          'auto-increment-removed',
          text,
          'c (^id',
          'column "c"."id": the type "bigserial" generates values, but the column takes its value from a foreign key; imported as "bigint"',
        ),
      ]);
      const id = attributeOf(result, 'c', 'id');
      expect(typed(id)).toEqual({
        type: integer,
        types: raw(pg, 'bigint'),
        nullable: false,
      });
      expect(id.default).toBeUndefined();
    });

    test('postgresql: a chain of three levels passes validateModel', () => {
      const result = read(
        'CREATE TABLE a (id bigserial PRIMARY KEY); CREATE TABLE b (id bigint PRIMARY KEY REFERENCES a); CREATE TABLE c (id bigint PRIMARY KEY REFERENCES b);',
        pg,
      );
      expect(result.issues).toEqual([]);
      expect(typed(attributeOf(result, 'c', 'id')).types).toEqual(
        raw(pg, 'bigserial'),
      );
      expect(result.model!.relationships.map((r) => r.data.kind)).toEqual([
        'identifying',
        'identifying',
      ]);
    });

    test('postgresql: columns that reference each other pass validateModel and keep their own texts', () => {
      const text =
        'CREATE TABLE x (a bigint PRIMARY KEY REFERENCES y); CREATE TABLE y (b integer PRIMARY KEY REFERENCES x);';
      const result = read(text, pg);
      expect(typed(attributeOf(result, 'x', 'a'))).toEqual({
        type: integer,
        types: raw(pg, 'bigint'),
        nullable: false,
      });
      expect(typed(attributeOf(result, 'y', 'b')).types).toBeUndefined();
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'x (^a',
          'column "x"."a" has the type "bigint", but the referenced column "y"."b" gives "integer"; the column keeps its type until the relationship is edited',
        ),
        issue(
          'foreign-key-type',
          text,
          'y (^b',
          'column "y"."b" has the type "integer", but the referenced column "x"."a" gives "bigint"; the column keeps its type until the relationship is edited',
        ),
      ]);
    });

    test('mysql: an FK to the key a SERIAL holds is a relationship to that key', () => {
      const result = read(
        'CREATE TABLE p (id SERIAL, x int); CREATE TABLE c (pid bigint unsigned, FOREIGN KEY (pid) REFERENCES p (id));',
        my,
      );
      expect(result.issues).toEqual([]);
      expect(result.model!.relationships.map((r) => r.data)).toEqual([
        {
          id: 'p_c',
          kind: 'non-identifying',
          parent: 'p',
          child: 'c',
          cardinality: { parent: 'zero-or-one' },
          parentKey: 'id',
        },
      ]);
      expect(typed(attributeOf(result, 'c', 'pid')).types).toEqual(
        raw(my, 'bigint unsigned AUTO_INCREMENT'),
      );
    });

    test("mysql: parent enum('a  b'), child enum('a b'): a warning, the child keeps its text", () => {
      const text =
        "CREATE TABLE p (id enum('a  b') PRIMARY KEY); CREATE TABLE c (pid enum('a b'), FOREIGN KEY (pid) REFERENCES p (id));";
      const result = read(text, my);
      expect(typed(attributeOf(result, 'c', 'pid')).types).toEqual(
        raw(my, "enum('a b')"),
      );
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^pid',
          keeps('pid', "enum('a b')", '"p"."id"', "enum('a  b')"),
        ),
      ]);
    });

    test("mysql: the same enum('a  b') on both sides: no warning", () => {
      const result = read(
        "CREATE TABLE p (id enum('a  b') PRIMARY KEY); CREATE TABLE c (pid enum('a  b'), FOREIGN KEY (pid) REFERENCES p (id));",
        my,
      );
      expect(result.issues).toEqual([]);
      expect(typed(attributeOf(result, 'c', 'pid')).types).toEqual(
        raw(my, "enum('a  b')"),
      );
    });

    test("mysql: enum('a\\'B', 'c') and enum('a\\'B','c') are spelled the same", () => {
      const result = read(
        "CREATE TABLE p (id enum('a\\'B', 'c') PRIMARY KEY); CREATE TABLE c (pid enum('a\\'B','c'), FOREIGN KEY (pid) REFERENCES p (id));",
        my,
      );
      expect(result.issues).toEqual([]);
      expect(typed(attributeOf(result, 'c', 'pid')).types).toEqual(
        raw(my, "enum('a\\'B', 'c')"),
      );
    });

    test("mysql: enum('a\\'b','c') is not spelled as enum('a\\'B', 'c')", () => {
      const text =
        "CREATE TABLE p (id enum('a\\'B', 'c') PRIMARY KEY); CREATE TABLE c (pid enum('a\\'b','c'), FOREIGN KEY (pid) REFERENCES p (id));";
      const result = read(text, my);
      expect(result.issues).toEqual([
        issue(
          'foreign-key-type',
          text,
          'c (^pid',
          keeps('pid', "enum('a\\'b','c')", '"p"."id"', "enum('a\\'B','c')"),
        ),
      ]);
    });
  });
});

describe('타입: 단계 3 리뷰', () => {
  describe('serial 되돌리기 (4): nextval의 모든 꼴 (D-06)', () => {
    const restoredWith = (other: string) => {
      const text = [
        `CREATE TABLE t (c integer NOT NULL DEFAULT nextval('s'::regclass), d int DEFAULT ${other});`,
        'ALTER SEQUENCE s OWNED BY t.c;',
      ].join('\n');
      return attributeOf(importDdl(text, pg), 't', 'c').physical?.types;
    };

    test.each([
      ["nextval('s')"],
      ["nextval('s'::text)"],
      ["pg_catalog.nextval('s'::regclass)"],
      ["NEXTVAL ('s')"],
      ["coalesce(nextval('s'), 0)"],
      ["nextval('s' || '')"],
      ["nextval('S')"],
    ])('another default %s keeps c from being restored', (other) => {
      expect(restoredWith(other)).toBeUndefined();
    });

    test.each([
      ['nextval(x)'],
      ["other.nextval('s')"],
      ["nextval('u')"],
      ["nextvalue('s')"],
    ])('another default %s does not use the sequence', (other) => {
      expect(restoredWith(other)).toEqual(raw(pg, 'serial'));
    });
  });

  describe('FR-04 (다)의 타입 이름 (D-06)', () => {
    test.each([
      ['"serial"', false],
      ['"bigserial"', false],
      ['"SERIAL"', undefined],
      ['public.serial', undefined],
      ['"public".serial', undefined],
      ['pg_catalog.serial', undefined],
    ])('postgresql: %s has nullable %j', (type, nullable) => {
      expect(column(pg, type)).toEqual({
        type: undefined,
        types: raw(pg, type),
        nullable,
      });
    });

    test.each([['serial.serial'], ['"serial".bigserial']])(
      'postgresql: %s is qualified by a serial name and allows NULL',
      (type) => {
        expect(column(pg, type).nullable).toBeUndefined();
      },
    );

    test('postgresql: an identity inside brackets is not one (mutant 2)', () => {
      expect(column(pg, 'int[generated always as identity]')).toEqual({
        type: undefined,
        types: raw(pg, 'int[generated always as identity]'),
        nullable: undefined,
      });
    });

    test('mysql: bigserial does not count up by itself (mutant 4)', () => {
      expect(column(my, 'bigserial').nullable).toBeUndefined();
    });
  });

  describe('부록 B의 이름 경계 (D-06)', () => {
    test.each([['inté'], ['int$x'], ['integerä'], ['int€']])(
      'postgresql: %s is not int',
      (type) => {
        expect(column(pg, type)).toEqual({
          type: undefined,
          types: raw(pg, type),
          nullable: undefined,
        });
      },
    );

    test('mysql: textä is not text', () => {
      expect(column(my, 'textä').type).toBeUndefined();
    });
  });

  describe('배열 (D-06)', () => {
    test.each([
      ['integer []'],
      ['integer ARRAY'],
      ['integer array[3]'],
      ['integer[]'],
      ['numeric(10,2) []'],
      ['numeric(10,2)[]'],
      ['varchar(10) ARRAY'],
      ['timestamp with time zone []'],
    ])('postgresql: %s is an array', (type) => {
      expect(column(pg, type)).toEqual({
        type: undefined,
        types: raw(pg, type),
        nullable: undefined,
      });
    });

    test('postgresql: integer arrayx is not an array', () => {
      expect(column(pg, 'integer arrayx').type).toEqual(integer);
    });

    test.each(['integer ARRAY', 'varchar(10) array'])(
      'mysql: %s is not an array: mysql has none (D-06, fix recheck)',
      (type) => {
        expect(column(my, type)).toEqual({
          type: type.startsWith('integer') ? integer : string(10),
          types: raw(my, type),
          nullable: undefined,
        });
      },
    );
  });

  describe('시퀀스 이름 (살아남은 변이)', () => {
    test.each([["'s x'"], ["'s /*'"]])(
      'postgresql: nextval(%s::regclass) is not one name and is not restored',
      (literal) => {
        const text = [
          `CREATE TABLE t (c integer NOT NULL DEFAULT nextval(${literal}::regclass));`,
          'ALTER SEQUENCE s OWNED BY t.c;',
        ].join('\n');
        expect(
          attributeOf(importDdl(text, pg), 't', 'c').physical?.types,
        ).toBeUndefined();
      },
    );
  });
});

describe('타입: 수정분 재리뷰의 살아남은 변이', () => {
  test('nextval("s") with a quoted identifier does not use the sequence s (mutant 4)', () => {
    const text = `CREATE SEQUENCE s; CREATE TABLE t (a integer NOT NULL DEFAULT nextval('s'::regclass), b int DEFAULT nextval("s")); ALTER SEQUENCE s OWNED BY t.a;`;
    expect(typed(attributeOf(importDdl(text, pg), 't', 'a')).types).toEqual(
      raw(pg, 'serial'),
    );
  });
});
