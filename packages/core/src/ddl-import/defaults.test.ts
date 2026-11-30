import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import type { AttributeData, DefaultValue } from '../model/types.js';
import { serializeModel } from '../model/serialize.js';
import { validateModel } from '../validate/index.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

const attributeOf = (result: DdlImport, column = 'c'): AttributeData => {
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  const found = result
    .model!.entities.find((e) => e.data.physical?.name === 't')!
    .data.attributes.find((a) => a.physical?.name === column);
  if (!found) throw new Error(`no column ${column}`);
  return found;
};

/** The attribute of column `c` of `CREATE TABLE t (c <definition>)`, read with no issue. */
const columnOf = (d: DdlImportDialect, definition: string): AttributeData => {
  const result = importDdl(`CREATE TABLE t (c ${definition});`, d);
  expect(result.issues).toEqual([]);
  return attributeOf(result);
};

const defaultOf = (
  d: DdlImportDialect,
  definition: string,
): DefaultValue | undefined => columnOf(d, definition).default;

const expression = (text: string): DefaultValue => ({ expression: text });

/** `text` is not read: one `unparsed-statement` at the `marker` of line 2. */
const unparsedAt = (text: string, marker: string, reason: string) => {
  const line = text.split('\n')[1]!;
  return {
    code: 'unparsed-statement',
    severity: 'warning',
    line: 2,
    column: line.indexOf(marker) + 1,
    message: `CREATE TABLE: ${reason}`,
  };
};

const exported = (result: DdlImport, d: DdlImportDialect) =>
  exportDdl(result.model!, ddlDialects[d]);

describe('기본값', () => {
  describe('값의 종류: 1행 (기본값 없음)', () => {
    test.each(both)('%s: DEFAULT NULL has no default key', (d) => {
      expect('default' in columnOf(d, 'int DEFAULT NULL')).toBe(false);
    });

    test.each(both)('%s: DEFAULT null in lower case', (d) => {
      expect('default' in columnOf(d, 'varchar(10) DEFAULT null')).toBe(false);
    });

    test.each([
      ['integer DEFAULT NULL::integer'],
      ['character varying(10) DEFAULT NULL::character varying'],
      ['numeric(10,2) DEFAULT NULL::numeric(10,2)'],
    ])('postgresql: %s has no default key', (definition) => {
      expect('default' in columnOf(pg, definition)).toBe(false);
    });

    test('mysql: (NULL) loses its brackets and is no default', () => {
      expect('default' in columnOf(my, 'int DEFAULT (NULL)')).toBe(false);
    });
  });

  describe('값의 종류: 2행 (TRUE, FALSE)', () => {
    test.each([
      [pg, 'boolean DEFAULT TRUE', true],
      [pg, 'boolean DEFAULT false', false],
      [pg, 'bool DEFAULT True', true],
      [my, 'boolean DEFAULT TRUE', true],
      [my, 'tinyint(1) DEFAULT FALSE', false],
    ] as const)('%s: %s is %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [pg, 'integer DEFAULT TRUE', 'TRUE'],
      [my, 'int DEFAULT FALSE', 'FALSE'],
      [pg, 'text DEFAULT true', 'true'],
    ] as const)(
      '%s: %s on a type that is not boolean is an expression',
      (d, definition, text) => {
        expect(defaultOf(d, definition)).toEqual(expression(text));
      },
    );
  });

  describe('값의 종류: 3행 (수)', () => {
    test.each([
      [pg, 'integer DEFAULT 5', 5],
      [pg, 'integer DEFAULT -5', -5],
      [pg, 'integer DEFAULT +5', 5],
      [pg, 'numeric(10,2) DEFAULT 1.50', 1.5],
      [pg, 'double precision DEFAULT .25', 0.25],
      [my, 'int DEFAULT 9007199254740991', 9007199254740991],
      [my, 'double DEFAULT -2.5', -2.5],
      [my, 'tinyint(1) DEFAULT 1', true],
      [my, 'tinyint(1) DEFAULT 0', false],
    ] as const)('%s: %s is %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [pg, 'integer DEFAULT 1.5', '1.5'],
      [pg, 'boolean DEFAULT 1', '1'],
      [pg, 'text DEFAULT 5', '5'],
      [pg, 'integer DEFAULT - 5', '- 5'],
      [pg, 'integer DEFAULT 1e3', '1e3'],
      [my, 'tinyint(1) DEFAULT 2', '2'],
      [my, 'varchar(10) DEFAULT 7', '7'],
      [my, 'date DEFAULT 0', '0'],
    ] as const)(
      '%s: %s is not a number and is an expression',
      (d, definition, text) => {
        expect(defaultOf(d, definition)).toEqual(expression(text));
      },
    );
  });

  describe('값의 종류: 4행 (글 리터럴)', () => {
    test.each([
      [pg, "text DEFAULT 'x'", 'x'],
      [pg, "varchar(10) DEFAULT 'it''s'", "it's"],
      [pg, "text DEFAULT E'a\\nb'", 'a\nb'],
      [pg, "text DEFAULT 'a\\b'", 'a\\b'],
      [pg, 'text DEFAULT $$a;b$$', 'a;b'],
      [pg, "date DEFAULT '2020-01-01'", '2020-01-01'],
      [pg, "timestamp DEFAULT '2020-01-01 00:00:00'", '2020-01-01 00:00:00'],
      [pg, "time DEFAULT '12:00'", '12:00'],
      [
        pg,
        "uuid DEFAULT '00000000-0000-0000-0000-000000000000'",
        '00000000-0000-0000-0000-000000000000',
      ],
      [pg, "bytea DEFAULT '\\x00'", '\\x00'],
      [pg, "public.mood DEFAULT 'sad'", 'sad'],
      [my, "varchar(10) DEFAULT 'a\\'b'", "a'b"],
      [my, 'varchar(10) DEFAULT "q"', 'q'],
      [my, "char(1) DEFAULT ''", ''],
      [my, "datetime DEFAULT '2020-01-01 00:00:00'", '2020-01-01 00:00:00'],
      [my, "enum('a','b') DEFAULT 'a'", 'a'],
    ] as const)('%s: %s is the text %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [pg, "integer DEFAULT '42'", 42],
      [pg, "numeric(5,2) DEFAULT '-1.5'", -1.5],
      [my, "int DEFAULT '5'", 5],
      [my, "double DEFAULT '2.5'", 2.5],
      [my, "tinyint(1) DEFAULT '1'", true],
    ] as const)('%s: %s is read as the number %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [pg, "integer DEFAULT 'abc'", "'abc'"],
      [pg, "boolean DEFAULT '1'", "'1'"],
      [pg, "boolean DEFAULT 't'", "'t'"],
      [my, "tinyint(1) DEFAULT 'true'", "'true'"],
      [my, "int DEFAULT '1e3'", "'1e3'"],
    ] as const)(
      '%s: %s cannot be read as a number and is an expression',
      (d, definition, text) => {
        expect(defaultOf(d, definition)).toEqual(expression(text));
      },
    );

    test.each([["E'\\xEA'"], ["E'\\u00'"], ["E'\\0'"]])(
      'postgresql: an escape literal that cannot be read, %s, is the expression as written',
      (literal) => {
        expect(defaultOf(pg, `text DEFAULT ${literal}`)).toEqual(
          expression(literal),
        );
      },
    );

    test.each([
      [pg, "text DEFAULT U&'x'", "U&'x'"],
      [my, "varchar(10) DEFAULT _utf8mb4'x'", "_utf8mb4'x'"],
      [my, "bit(1) DEFAULT b'0'", "b'0'"],
      [my, "varchar(10) DEFAULT N'x'", "N'x'"],
    ] as const)(
      '%s: %s is not one literal and is an expression',
      (d, definition, text) => {
        expect(defaultOf(d, definition)).toEqual(expression(text));
      },
    );
  });

  describe('값의 종류: 5행 (식)', () => {
    test.each([
      [pg, 'timestamp DEFAULT now()', 'now()'],
      [pg, 'timestamp DEFAULT CURRENT_TIMESTAMP', 'CURRENT_TIMESTAMP'],
      [pg, 'integer DEFAULT (1 + 2)', '(1 + 2)'],
      [pg, 'integer DEFAULT (1)', '(1)'],
      [pg, "text DEFAULT lower(  'X'  )", "lower( 'X' )"],
      [my, 'datetime DEFAULT CURRENT_TIMESTAMP', 'CURRENT_TIMESTAMP'],
      [my, 'int DEFAULT (1) + (2)', '(1) + (2)'],
      [my, "varchar(10) DEFAULT (concat('a', 'b'))", "concat('a', 'b')"],
    ] as const)('%s: %s is the expression %j', (d, definition, text) => {
      expect(defaultOf(d, definition)).toEqual(expression(text));
    });
  });

  describe('확인한 예', () => {
    test.each([
      [my, "int DEFAULT '5'", 5],
      [my, 'int DEFAULT 0', 0],
      [my, "int DEFAULT '0'", 0],
      [my, 'int DEFAULT -0', 0],
      [my, "tinyint(1) DEFAULT '0'", false],
      [my, "decimal(10,2) DEFAULT '00000001.50'", 1.5],
      [my, "decimal(5,2) DEFAULT '0.50'", 0.5],
      [my, "tinyint(1) DEFAULT '1'", true],
      [my, 'decimal(20,0) DEFAULT 9007199254740991', 9007199254740991],
      [my, "enum('a','b') DEFAULT 'a'", 'a'],
      [pg, "character varying(10) DEFAULT 'x'::character varying", 'x'],
      [pg, "jsonb DEFAULT '{}'::jsonb", '{}'],
    ] as const)('%s: %s is %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [my, 'decimal(10,8) DEFAULT 0.0000001', '0.0000001'],
      [my, "bigint DEFAULT '12345678901234567890'", "'12345678901234567890'"],
      [my, 'int DEFAULT 1.5', '1.5'],
      [my, 'decimal(20,0) DEFAULT 9007199254740992', '9007199254740992'],
      [my, "text DEFAULT ('x')", "'x'"],
      [my, 'varchar(36) DEFAULT (uuid())', 'uuid()'],
      [pg, 'timestamp DEFAULT now()', 'now()'],
      [pg, 'integer DEFAULT (1 + 2)', '(1 + 2)'],
    ] as const)('%s: %s is the expression %j', (d, definition, text) => {
      expect(defaultOf(d, definition)).toEqual(expression(text));
    });

    test('mysql: datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP', () => {
      const attribute = columnOf(
        my,
        'datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
      );
      expect(attribute.default).toEqual(expression('CURRENT_TIMESTAMP'));
      expect(attribute.physical?.types).toEqual({
        mysql: 'datetime ON UPDATE CURRENT_TIMESTAMP',
      });
    });
  });

  describe('MySQL의 괄호', () => {
    test.each([
      ['int DEFAULT ((1))', expression('(1)')],
      ['int DEFAULT (1)', 1],
      ["varchar(10) DEFAULT ('x')", 'x'],
      ["varchar(10) DEFAULT (('x'))", expression("('x')")],
      ['int DEFAULT (-1)', -1],
    ] as const)('%s: one pair is taken off, once', (definition, value) => {
      expect(defaultOf(my, definition)).toEqual(value);
    });

    test.each([
      ["varchar(10) DEFAULT ('x')", expression("('x')")],
      ['int DEFAULT ((1))', expression('((1))')],
    ] as const)('postgresql keeps the brackets: %s', (definition, value) => {
      expect(defaultOf(pg, definition)).toEqual(value);
    });
  });

  describe('MySQL의 TEXT 계열', () => {
    const WORDS = [
      'tinytext',
      'text',
      'mediumtext',
      'longtext',
      'tinyblob',
      'blob',
      'mediumblob',
      'longblob',
      'json',
      'geometry',
      'point',
      'linestring',
      'polygon',
      'multipoint',
      'multilinestring',
      'multipolygon',
      'geometrycollection',
      'geomcollection',
    ];

    test.each(WORDS)(
      "%s INVISIBLE DEFAULT ('x') keeps its raw type and is the expression 'x'",
      (word) => {
        const attribute = columnOf(my, `${word} INVISIBLE DEFAULT ('x')`);
        expect(attribute.physical?.types).toEqual({
          mysql: `${word} INVISIBLE`,
        });
        expect(attribute.default).toEqual(expression("'x'"));
      },
    );

    test.each([
      ['text'],
      ['mediumtext'],
      ['blob'],
      ['geometry'],
      ['longtext CHARACTER SET latin1'],
      ['TEXT'],
    ])("%s DEFAULT ('x') is exported as DEFAULT ('x')", (type) => {
      const result = importDdl(`CREATE TABLE t (c ${type} DEFAULT ('x'));`, my);
      expect(attributeOf(result).physical?.types).toEqual({ mysql: type });
      expect(attributeOf(result).default).toEqual(expression("'x'"));
      expect(exported(result, my).text).toContain(`${type} DEFAULT ('x')`);
    });

    test("text DEFAULT 'x' without brackets is the expression 'x'", () => {
      expect(defaultOf(my, "text DEFAULT 'x'")).toEqual(expression("'x'"));
    });

    test.each([['longtext'], ['json'], ['longblob']])(
      "%s DEFAULT ('x') keeps no raw type, is the literal x and is exported as DEFAULT ('x')",
      (type) => {
        const result = importDdl(
          `CREATE TABLE t (c ${type} DEFAULT ('x'));`,
          my,
        );
        const attribute = attributeOf(result);
        expect(attribute.physical?.types).toBeUndefined();
        expect(attribute.default).toBe('x');
        expect(exported(result, my).text).toContain(`${type} DEFAULT ('x')`);
      },
    );

    test("varchar(10) DEFAULT 'x' is the literal x and is exported without brackets", () => {
      const result = importDdl(
        "CREATE TABLE t (c varchar(10) DEFAULT 'x');",
        my,
      );
      expect(attributeOf(result).default).toBe('x');
      expect(exported(result, my).text).toContain("varchar(10) DEFAULT 'x'");
    });

    test('postgresql text takes the literal', () => {
      expect(defaultOf(pg, "text DEFAULT 'x'")).toBe('x');
    });
  });

  describe('CASE', () => {
    test('postgresql: x integer DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL', () => {
      const result = importDdl(
        'CREATE TABLE t (c integer DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL);',
        pg,
      );
      expect(result.issues).toEqual([]);
      const attribute = attributeOf(result);
      expect(attribute.default).toEqual(
        expression('CASE WHEN TRUE THEN NULL ELSE 0 END'),
      );
      expect(attribute.type).toEqual({ base: 'integer' });
      expect(attribute.physical?.types).toBeUndefined();
      expect(attribute.nullable).toBe(false);
    });

    test.each([
      [
        'CREATE TABLE t (x integer DEFAULT CASE WHEN TRUE THEN 0);',
        'CASE',
        'unexpected "CASE"',
      ],
      [
        'CREATE TABLE t (x integer DEFAULT 0 NOT NULL foo);',
        'foo',
        'unexpected "foo"',
      ],
    ])('postgresql: %s is not read', (statement, marker, reason) => {
      const text = `CREATE TABLE a (x int);\n${statement}\nCREATE TABLE b (x int);`;
      const result = importDdl(text, pg);
      expect(result.issues).toEqual([unparsedAt(text, marker, reason)]);
      expect(result.model!.entities.map((e) => e.data.id)).toEqual(['a', 'b']);
    });
  });

  describe('끊긴 식', () => {
    test.each([
      ['x int DEFAULT 0 IS NOT NULL', ' IS', 'IS'],
      ['x int DEFAULT 1 + NOT NULL', ' +', '+'],
      ['x int DEFAULT NOT NULL', ' NOT', 'NOT'],
    ])('%s is not read at %j', (definition, marker, token) => {
      for (const d of both) {
        const text = `CREATE TABLE a (x int);\nCREATE TABLE t (${definition});\nCREATE TABLE b (x int);`;
        const result = importDdl(text, d);
        const expected = unparsedAt(text, marker, `unexpected "${token}"`);
        expect(result.issues).toEqual([
          { ...expected, column: expected.column + 1 },
        ]);
        expect(result.model!.entities.map((e) => e.data.id)).toEqual([
          'a',
          'b',
        ]);
      }
    });

    test('postgresql: x boolean DEFAULT (0 IS NOT NULL) is an expression', () => {
      expect(defaultOf(pg, 'boolean DEFAULT (0 IS NOT NULL)')).toEqual(
        expression('(0 IS NOT NULL)'),
      );
    });

    test.each(both)('%s: x int DEFAULT 1 + 2 NOT NULL', (d) => {
      const attribute = columnOf(d, 'int DEFAULT 1 + 2 NOT NULL');
      expect(attribute.default).toEqual(expression('1 + 2'));
      expect(attribute.nullable).toBe(false);
    });

    test('postgresql: DEFAULT true AND false is not cut and is an expression', () => {
      expect(defaultOf(pg, 'boolean DEFAULT true AND false')).toEqual(
        expression('true AND false'),
      );
    });
  });

  describe('안전한 정수가 아닌 수', () => {
    test.each([
      [pg, 'numeric(16,0) DEFAULT 9007199254740992', '9007199254740992'],
      [my, "decimal(20,0) DEFAULT '9007199254740992'", "'9007199254740992'"],
    ] as const)(
      '%s: %s is an expression and the model is valid',
      (d, definition, text) => {
        const result = importDdl(`CREATE TABLE t (c ${definition});`, d);
        expect(result.issues).toEqual([]);
        expect(attributeOf(result).default).toEqual(expression(text));
        expect(
          validateModel(result.model!).filter((i) => i.severity === 'error'),
        ).toEqual([]);
      },
    );
  });

  describe('수 읽기', () => {
    test.each([
      ['int DEFAULT 0'],
      ["int DEFAULT '0'"],
      ['int DEFAULT -0'],
      ["decimal(5,2) DEFAULT '0.00'"],
      ["decimal(5,2) DEFAULT '00'"],
      ["decimal(5,2) DEFAULT '+0.'"],
      ["decimal(5,2) DEFAULT '-0.0'"],
    ])('mysql: %s is the number 0, not -0', (definition) => {
      expect(Object.is(defaultOf(my, definition), 0)).toBe(true);
    });

    test.each([
      [my, "tinyint(1) DEFAULT '0'", false],
      [my, "decimal(10,2) DEFAULT '00000001.50'", 1.5],
      [my, 'decimal(5,2) DEFAULT .5', 0.5],
      [my, "int DEFAULT '007'", 7],
      [my, "int DEFAULT '-007'", -7],
      [my, "decimal(5,2) DEFAULT '5.'", 5],
      [my, "int DEFAULT '1.0'", 1],
      [pg, "numeric(5,2) DEFAULT '.5'", 0.5],
    ] as const)('%s: %s is %j', (d, definition, value) => {
      expect(defaultOf(d, definition)).toBe(value);
    });

    test.each([
      [my, 'decimal(10,8) DEFAULT 0.0000001', '0.0000001'],
      [
        pg,
        'numeric(30,0) DEFAULT 1000000000000000000000',
        '1000000000000000000000',
      ],
      [my, "double DEFAULT '1e3'", "'1e3'"],
      [
        my,
        "decimal(30,20) DEFAULT '0.12345678901234567890'",
        "'0.12345678901234567890'",
      ],
      [my, "int DEFAULT ' 1'", "' 1'"],
      [my, "int DEFAULT '1.'", 1],
    ] as const)('%s: %s', (d, definition, value) => {
      expect(defaultOf(d, definition)).toEqual(
        typeof value === 'string' ? expression(value) : value,
      );
    });
  });

  describe('캐스트가 붙은 글', () => {
    test.each([
      ["text DEFAULT 'x'::text", 'x'],
      ["character varying(10) DEFAULT 'x'::character varying(10)", 'x'],
      ["text DEFAULT 'x'::pg_catalog.text", 'x'],
      ['text DEFAULT \'x\'::"char"', 'x'],
      ["text[] DEFAULT '{}'::text[]", '{}'],
      ["integer DEFAULT '5'::integer", 5],
      ["numeric(10,2) DEFAULT '1.50'::numeric", 1.5],
      ["date DEFAULT '2020-01-01'::date", '2020-01-01'],
      ['text DEFAULT \'x\'::text COLLATE "C"', 'x'],
    ] as const)('postgresql: %s is %j', (definition, value) => {
      expect(defaultOf(pg, definition)).toBe(value);
    });

    test.each([
      ["integer DEFAULT 'abc'::text", "'abc'::text"],
      ["boolean DEFAULT 'true'::boolean", "'true'::boolean"],
      ["text DEFAULT 'x'::text || 'y'::text", "'x'::text || 'y'::text"],
      ["text DEFAULT ('x'::text)", "('x'::text)"],
    ] as const)(
      'postgresql: %s is the expression with its cast',
      (definition, text) => {
        expect(defaultOf(pg, definition)).toEqual(expression(text));
      },
    );
  });

  describe('SET DEFAULT와 DROP DEFAULT', () => {
    const altered = (d: DdlImportDialect, alter: string) => {
      const result = importDdl(
        `CREATE TABLE t (c varchar(10) DEFAULT 'a', d int);\nALTER TABLE t ${alter};`,
        d,
      );
      expect(result.issues).toEqual([]);
      return attributeOf(result);
    };

    test.each(both)('%s: SET DEFAULT replaces the default', (d) => {
      expect(altered(d, "ALTER COLUMN c SET DEFAULT 'b'").default).toBe('b');
    });

    test('postgresql: SET DEFAULT runs to the end of the action, past stop words', () => {
      expect(
        altered(pg, 'ALTER COLUMN c SET DEFAULT \'b\' COLLATE "C"').default,
      ).toEqual(expression('\'b\' COLLATE "C"'));
    });

    test.each(both)(
      '%s: SET DEFAULT ends at the comma of the next action',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (c int, d int);\nALTER TABLE t ALTER COLUMN c SET DEFAULT 5, ALTER COLUMN d SET DEFAULT 6;',
          d,
        );
        expect(attributeOf(result, 'c').default).toBe(5);
        expect(attributeOf(result, 'd').default).toBe(6);
      },
    );

    test.each(both)('%s: DROP DEFAULT removes the default', (d) => {
      expect('default' in altered(d, 'ALTER COLUMN c DROP DEFAULT')).toBe(
        false,
      );
    });

    test('mysql: SET DEFAULT takes one pair of brackets off and reads the value by the type', () => {
      const result = importDdl(
        "CREATE TABLE t (c int);\nALTER TABLE t ALTER COLUMN c SET DEFAULT ('7');",
        my,
      );
      expect(attributeOf(result).default).toBe(7);
    });
  });

  describe('내보내기와 왕복', () => {
    const COLUMNS = {
      mysql: [
        "a int DEFAULT '5'",
        'b int DEFAULT 0',
        "c int DEFAULT '0'",
        'd int DEFAULT -0',
        "e tinyint(1) DEFAULT '0'",
        "f decimal(10,2) DEFAULT '00000001.50'",
        'g decimal(10,8) DEFAULT 0.0000001',
        "h decimal(5,2) DEFAULT '0.50'",
        "i tinyint(1) DEFAULT '1'",
        "j bigint DEFAULT '12345678901234567890'",
        'k int DEFAULT 1.5',
        'l decimal(20,0) DEFAULT 9007199254740992',
        'm datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP',
        "n enum('a','b') DEFAULT 'a'",
        "o text DEFAULT ('x')",
        "p decimal(5,2) DEFAULT '0.00'",
        'q decimal(5,2) DEFAULT .5',
        "r int DEFAULT '007'",
        "s decimal(20,0) DEFAULT '9007199254740992'",
        "t2 longtext DEFAULT ('x')",
        "u json DEFAULT ('x')",
        "v varchar(10) DEFAULT 'x'",
        'w varchar(36) DEFAULT (uuid())',
        "x longtext CHARACTER SET latin1 DEFAULT ('x')",
        'y int DEFAULT NULL',
        'z int DEFAULT ((1))',
      ],
      postgresql: [
        "a character varying(10) DEFAULT 'x'::character varying",
        "b jsonb DEFAULT '{}'::jsonb",
        'c timestamp without time zone DEFAULT now()',
        'd integer DEFAULT (1 + 2)',
        'e numeric(16,0) DEFAULT 9007199254740992',
        'f numeric(30,0) DEFAULT 1000000000000000000000',
        'g integer DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL',
        'h boolean DEFAULT (0 IS NOT NULL)',
        'i integer DEFAULT 1 + 2 NOT NULL',
        'j boolean DEFAULT true',
        "k text DEFAULT E'\\xEA'",
        'l integer DEFAULT NULL::integer',
        "m numeric(10,2) DEFAULT '1.50'::numeric",
        "n integer DEFAULT 'abc'::text",
      ],
    } as const;

    test.each(both)(
      '%s: the table of the examples exports with no default-type and comes back the same',
      (d) => {
        const text = `CREATE TABLE t (\n  ${COLUMNS[d].join(',\n  ')}\n);`;
        const first = importDdl(text, d);
        expect(first.issues).toEqual([]);
        const out = exported(first, d);
        expect(out.issues.map((i) => i.code)).not.toContain('default-type');
        expect(out.issues.filter((i) => i.severity === 'error')).toEqual([]);
        const second = importDdl(out.text, d);
        expect(second.issues).toEqual([]);
        expect(serializeModel(second.model!)).toEqual(
          serializeModel(first.model!),
        );
      },
    );
  });
});

describe('기본값: 단계 4 리뷰', () => {
  /** The one `unparsed-statement` of a text of one line, at the `nth` `marker`. */
  const unparsedOne = (
    text: string,
    marker: string,
    reason: string,
    kind: string,
    nth = 1,
  ) => {
    let index = -1;
    for (let k = 0; k < nth; k += 1) index = text.indexOf(marker, index + 1);
    return {
      code: 'unparsed-statement',
      severity: 'warning',
      line: 1,
      column: index + 1,
      message: `${kind}: ${reason}`,
    };
  };
  const unparsedOf = (result: DdlImport) =>
    result.issues.filter((i) => i.code === 'unparsed-statement');

  describe('TEXT 계열의 첫 낱말 (D-06)', () => {
    test.each([['textä'], ['text$'], ['blobé']])(
      "mysql: %s DEFAULT 'x' is the literal x",
      (type) => {
        const attribute = columnOf(my, `${type} DEFAULT 'x'`);
        expect(attribute.physical?.types).toEqual({ mysql: type });
        expect(attribute.default).toBe('x');
      },
    );
  });

  describe('SET DEFAULT의 값 검사 (D-06)', () => {
    const T =
      'CREATE TABLE t (c int); ALTER TABLE t ALTER COLUMN c SET DEFAULT';

    test.each([
      [pg, `${T} CASE WHEN TRUE THEN 0;`, 'CASE', 'unexpected "CASE"'],
      [my, `${T} CASE WHEN TRUE THEN 0;`, 'CASE', 'unexpected "CASE"'],
      [pg, `${T} f(1;`, '1;', 'unexpected end of statement'],
      [my, `${T} (1;`, '1;', 'unexpected end of statement'],
      [pg, `${T} (1];`, ']', 'unexpected "]"'],
      [pg, `${T} 1 END;`, 'END', 'unexpected "END"'],
      [my, `${T} END;`, 'END', 'unexpected "END"'],
    ] as const)('%s: %s is not read', (d, text, marker, reason) => {
      const result = importDdl(text, d);
      expect(unparsedOf(result)).toEqual([
        unparsedOne(text, marker, reason, 'ALTER TABLE'),
      ]);
      expect(result.model!.entities).toHaveLength(1);
    });

    test.each([
      [pg, '\'b\' COLLATE "C"', '\'b\' COLLATE "C"'],
      [pg, '1 IS NOT NULL', '1 IS NOT NULL'],
      [pg, 'f(END)', 'f(END)'],
      [pg, 'CASE WHEN TRUE THEN 0 END', 'CASE WHEN TRUE THEN 0 END'],
    ] as const)('%s: SET DEFAULT %s is the expression', (d, value, text) => {
      const result = importDdl(`${T} ${value};`, d);
      expect(result.issues).toEqual([]);
      expect(attributeOf(result).default).toEqual(expression(text));
    });

    test.each(both)(
      '%s: ADD COLUMN with a bracket left open in its default is not read',
      (d) => {
        const text =
          'CREATE TABLE t (c int); ALTER TABLE t ADD COLUMN a int DEFAULT f(1;';
        expect(unparsedOf(importDdl(text, d))).toEqual([
          unparsedOne(text, '1;', 'unexpected end of statement', 'ALTER TABLE'),
        ]);
      },
    );
  });

  describe('짝 없는 END (D-06)', () => {
    test.each([
      ['CREATE TABLE t (c int DEFAULT 1 END);', 1],
      ['CREATE TABLE t (c int DEFAULT END);', 1],
      ['CREATE TABLE t (c int DEFAULT CASE WHEN TRUE THEN 1 END END);', 2],
    ])('%s is not read at the END', (text, nth) => {
      for (const d of both) {
        expect(unparsedOf(importDdl(text, d))).toEqual([
          unparsedOne(text, 'END', 'unexpected "END"', 'CREATE TABLE', nth),
        ]);
      }
    });

    test.each(both)('%s: f(END) is an expression', (d) => {
      expect(defaultOf(d, 'int DEFAULT f(END)')).toEqual(expression('f(END)'));
    });
  });

  describe('MySQL의 DEFAULT (()) (D-06)', () => {
    test('is not read at the inner closer', () => {
      const text = 'CREATE TABLE t (c int DEFAULT (()));';
      expect(unparsedOf(importDdl(text, my))).toEqual([
        unparsedOne(text, ')', 'unexpected ")"', 'CREATE TABLE'),
      ]);
    });

    test.each([
      ['CREATE TABLE t (c int DEFAULT ((())));', 1],
      ['CREATE TABLE t (c int DEFAULT (((()))));', 1],
      [
        'CREATE TABLE t (c int); ALTER TABLE t ALTER COLUMN c SET DEFAULT ((()));',
        2,
      ],
    ])(
      '%s: brackets only are empty, at the first closer (D-06, fix recheck)',
      (text, nth) => {
        const kind = text.includes('ALTER') ? 'ALTER TABLE' : 'CREATE TABLE';
        expect(unparsedOf(importDdl(text, my))).toEqual([
          unparsedOne(text, ')', 'unexpected ")"', kind, nth),
        ]);
      },
    );

    test('SET DEFAULT (()) too', () => {
      const text =
        'CREATE TABLE t (c int); ALTER TABLE t ALTER COLUMN c SET DEFAULT (());';
      expect(unparsedOf(importDdl(text, my))).toEqual([
        unparsedOne(text, ')', 'unexpected ")"', 'ALTER TABLE', 2),
      ]);
    });
  });

  describe('sequence-not-imported의 nextval (D-06)', () => {
    const warned = (value: string) => {
      const text = `CREATE TABLE t (c int DEFAULT ${value});`;
      return importDdl(text, pg).issues;
    };

    test.each([
      ["nextval ('q')"],
      ["pg_catalog.nextval('q')"],
      ["coalesce(nextval('q'), 0)"],
      ["1 + NEXTVAL('q')"],
      ["0 + 1 + 2 + nextval('q')"],
      ['nextval(x)'],
    ])('%s warns once', (value) => {
      expect(warned(value)).toEqual([
        {
          code: 'sequence-not-imported',
          severity: 'warning',
          line: 1,
          column: 17,
          message: `column "t"."c": the default "${value}" uses a sequence, and sequences are not imported; the exported DDL needs that sequence to exist`,
        },
      ]);
    });

    test.each([
      ["nextvalue('q')"],
      ["other.nextval('q')"],
      ['nextval'],
      ['nextval + 1'],
    ])('%s does not warn', (value) => {
      expect(warned(value)).toEqual([]);
    });
  });

  describe('살아남은 변이', () => {
    test.each([
      ['boolean DEFAULT 0', '0'],
      ["boolean DEFAULT '0'", "'0'"],
    ])('postgresql: %s is an expression (1)', (definition, text) => {
      expect(defaultOf(pg, definition)).toEqual(expression(text));
    });

    test.each([
      [pg, 'int DEFAULT NULL + 1', 'NULL + 1'],
      [my, 'int DEFAULT NULL + 1', 'NULL + 1'],
      [pg, 'text DEFAULT NULL::int::text', 'NULL::int::text'],
    ] as const)('%s: %s is an expression (3)', (d, definition, text) => {
      expect(defaultOf(d, definition)).toEqual(expression(text));
    });

    test.each([
      ["tinyint(1) DEFAULT '1.0'", "'1.0'"],
      ['tinyint(1) DEFAULT +1', '+1'],
      ["tinyint(1) DEFAULT '01'", "'01'"],
    ])('mysql: %s is an expression (4)', (definition, text) => {
      expect(defaultOf(my, definition)).toEqual(expression(text));
    });
  });
});
