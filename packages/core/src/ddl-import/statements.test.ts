import { describe, expect, test } from 'vitest';
import { importDdl } from './import.js';
import type { DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

const noTables: DdlImportIssue = {
  code: 'no-tables',
  severity: 'error',
  message:
    'no table was imported: the input has no CREATE TABLE statement the import could read',
};

const unparsed = (
  line: number,
  column: number,
  reason: string,
  kind = 'statement',
): DdlImportIssue => ({
  code: 'unparsed-statement',
  severity: 'warning',
  line,
  column,
  message: `${kind}: ${reason}`,
});

const unsupported = (
  line: number,
  column: number,
  label: string,
): DdlImportIssue => ({
  code: 'unsupported-statement',
  severity: 'warning',
  line,
  column,
  message: `${label} is not imported`,
});

const UNKNOWN = 'not a statement the import reads';

const statements = (
  imported: number,
  ignored: number,
  unsupported: number,
  unparsed: number,
) => ({ imported, ignored, unsupported, unparsed });

const zeroModel = {
  entities: 0,
  attributes: 0,
  primaryKeys: 0,
  alternateKeys: 0,
  inversionKeys: 0,
  relationships: 0,
  subjectAreas: 0,
};

describe('렉서와 문장', () => {
  test.each(both)(
    '%s: an empty text is no-tables alone, with no statement',
    (d) => {
      const result = importDdl('', d);
      expect(result).toEqual({
        issues: [noTables],
        counts: { statements: statements(0, 0, 0, 0), ...zeroModel },
      });
      expect('model' in result).toBe(false);
    },
  );

  test.each([
    [' \t\r\n\f\v-- a\n/* b */\n;;\n', pg],
    ['/* a /* b */ c */ --', pg],
    [' # a\n-- b\n/* c */ ;\n', my],
    ['/*!40101 */ ;', my],
  ] as const)('%j (%s): white space and comments only', (text, d) => {
    expect(importDdl(text, d)).toEqual({
      issues: [noTables],
      counts: { statements: statements(0, 0, 0, 0), ...zeroModel },
    });
  });

  test.each(both)('%s: text that is not SQL', (d) => {
    expect(importDdl('hello world; 1 2 3;', d)).toEqual({
      issues: [noTables, unparsed(1, 1, UNKNOWN), unparsed(1, 14, UNKNOWN)],
      counts: { statements: statements(0, 0, 0, 2), ...zeroModel },
    });
  });

  test.each([
    ["SELECT 1;\nSELECT 'ab; hello;", pg, 2, 8, 'string'],
    ["SELECT 1;\nSELECT 'ab\\'; hello;", my, 2, 8, 'string'],
    ['SELECT 1;\nSELECT "ab; hello;', my, 2, 8, 'string'],
    ["SELECT 1;\nSELECT E'ab\\'; hello;", pg, 2, 8, 'string'],
    ['SELECT 1;\n  x "ab; hello;', pg, 2, 5, 'quoted identifier'],
    ['SELECT 1;\n  x `ab; hello;', my, 2, 5, 'quoted identifier'],
    ['SELECT 1;\n\t/* a; hello;', pg, 2, 2, 'comment'],
    ['SELECT 1;\n\t/* a; hello;', my, 2, 2, 'comment'],
    ['SELECT 1;\n /* /* */ a; hello;', pg, 2, 2, 'comment'],
    ['SELECT 1;\nDO $f$ a; hello; $$;', pg, 2, 4, 'dollar-quoted string'],
  ] as const)(
    '%j (%s): the unclosed thing is one unparsed-statement from its start to the end',
    (text, d, line, column, what) => {
      expect(importDdl(text, d)).toEqual({
        issues: [noTables, unparsed(line, column, `unterminated ${what}`)],
        counts: { statements: statements(0, 1, 0, 1), ...zeroModel },
      });
    },
  );

  test('mysql: a conditional comment open at the end is an unclosed comment at its mark (D-06)', () => {
    expect(importDdl('SELECT 0;\n/*!40101 SET x=1;', my)).toEqual({
      issues: [noTables, unparsed(2, 1, 'unterminated comment')],
      counts: { statements: statements(0, 2, 0, 1), ...zeroModel },
    });
    expect(importDdl('/*!40101 SET x=1; SELECT 2', my)).toEqual({
      issues: [noTables, unparsed(1, 1, 'unterminated comment')],
      counts: { statements: statements(0, 1, 0, 1), ...zeroModel },
    });
    expect(importDdl('x;  /*M!100100 SELECT 1', my)).toEqual({
      issues: [
        noTables,
        unparsed(1, 1, UNKNOWN),
        unparsed(1, 5, 'unterminated comment'),
      ],
      counts: { statements: statements(0, 0, 0, 2), ...zeroModel },
    });
  });

  test("postgresql: a dump's silent statements are counted and give no issue", () => {
    const text = [
      '\\restrict abc',
      'SET statement_timeout = 0;',
      "SELECT pg_catalog.set_config('search_path', '', false);",
      'CREATE SCHEMA app;',
      'ALTER SCHEMA app OWNER TO postgres;',
      'CREATE SEQUENCE public.s START WITH 1;',
      'ALTER SEQUENCE public.s RESTART;',
      'ALTER TABLE public.t OWNER TO postgres;',
      "COMMENT ON SCHEMA app IS 'x';",
      'GRANT ALL ON TABLE public.t TO x;',
      'COPY public.t (a) FROM stdin;',
      "1\t;'",
      '\\.',
      'DROP VIEW v;',
      '\\unrestrict abc',
      '',
    ].join('\n');
    expect(importDdl(text, pg)).toEqual({
      issues: [noTables],
      counts: { statements: statements(0, 13, 0, 0), ...zeroModel },
    });
  });

  test("mysql: a dump's silent statements are counted and give no issue", () => {
    const text = [
      '/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;',
      '/*!50503 SET NAMES utf8mb4 */;',
      '/*!50001 DROP VIEW IF EXISTS `v`*/;',
      'LOCK TABLES `t` WRITE;',
      '/*!40000 ALTER TABLE `t` DISABLE KEYS */;',
      "INSERT INTO `t` VALUES (1,'a;b\\'c'),(2,_binary '\\0A');",
      '/*!40000 ALTER TABLE `t` ENABLE KEYS */;',
      'UNLOCK TABLES;',
      '',
    ].join('\n');
    expect(importDdl(text, my)).toEqual({
      issues: [noTables],
      counts: { statements: statements(0, 8, 0, 0), ...zeroModel },
    });
  });

  test.each([
    ['CREATE VIEW v AS SELECT 1;', both, 'CREATE VIEW'],
    [
      '  create materialized view mv as select 1;',
      [pg],
      'CREATE MATERIALIZED VIEW',
    ],
    ['CREATE FOREIGN TABLE f (a int) SERVER s;', [pg], 'CREATE FOREIGN TABLE'],
    ['CREATE RECURSIVE VIEW v (n) AS SELECT 1;', [pg], 'CREATE RECURSIVE VIEW'],
    [
      'CREATE TRIGGER t BEFORE INSERT ON x FOR EACH ROW EXECUTE FUNCTION f();',
      both,
      'CREATE TRIGGER',
    ],
    ["CREATE TYPE mood AS ENUM ('a');", [pg], 'CREATE TYPE'],
    ['CREATE DOMAIN d AS int;', [pg], 'CREATE DOMAIN'],
    ['CREATE TEMPORARY TABLE t (a int);', both, 'CREATE TEMPORARY TABLE'],
    ['CREATE TABLE t (a) AS SELECT 1;', both, 'CREATE TABLE … AS'],
    ['CREATE TABLE t (b int) SELECT 2 AS a;', [my], 'CREATE TABLE … AS'],
    ['CREATE TABLE t2 (LIKE t1);', [my], 'CREATE TABLE … LIKE'],
    [
      'CREATE TABLE p1 PARTITION OF p FOR VALUES IN (1);',
      [pg],
      'CREATE TABLE … PARTITION OF',
    ],
    ['CREATE TABLE x;', both, 'CREATE TABLE without a column list'],
    ['DROP INDEX i;', both, 'DROP INDEX'],
    [
      '/*!50001 CREATE ALGORITHM=UNDEFINED */ /*!50001 VIEW v AS select 1 */;',
      [my],
      'CREATE ALGORITHM',
    ],
    ['CREATE straße x;', both, 'CREATE STRAßE'],
  ] as const)(
    '%j is unsupported-statement at its first token',
    (text, ds, label) => {
      const at = text.search(/[A-Za-z]/);
      for (const d of ds) {
        expect(importDdl(text, d)).toEqual({
          issues: [noTables, unsupported(1, at + 1, label)],
          counts: { statements: statements(0, 0, 1, 0), ...zeroModel },
        });
      }
    },
  );

  test('postgresql: ; inside dollar quotes does not split the statement', () => {
    const text =
      'CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; SELECT 2; $$ LANGUAGE sql;\n' +
      'CREATE FUNCTION g() RETURNS int AS $body$ SELECT $$;$$; $body$ LANGUAGE sql;';
    expect(importDdl(text, pg)).toEqual({
      issues: [
        noTables,
        unsupported(1, 1, 'CREATE FUNCTION'),
        unsupported(2, 1, 'CREATE FUNCTION'),
      ],
      counts: { statements: statements(0, 0, 2, 0), ...zeroModel },
    });
  });

  test('mysql: ; inside a DELIMITER block does not split the statement', () => {
    const text = [
      'DELIMITER ;;',
      '/*!50003 CREATE*/ /*!50017 DEFINER=`r`@`%`*/ /*!50003 TRIGGER t BEFORE INSERT ON x FOR EACH ROW BEGIN SET NEW.a = 1; SET NEW.b = 2; END */;;',
      'CREATE PROCEDURE p() BEGIN SELECT 1; END;;',
      'DELIMITER ;',
      'hello;',
    ].join('\n');
    expect(importDdl(text, my)).toEqual({
      issues: [
        noTables,
        unsupported(2, 10, 'CREATE DEFINER'),
        unsupported(3, 1, 'CREATE PROCEDURE'),
        unparsed(5, 1, UNKNOWN),
      ],
      counts: { statements: statements(0, 2, 2, 1), ...zeroModel },
    });
  });

  test.each(both)('%s: the last statement needs no ;', (d) => {
    expect(importDdl('SELECT 1; hello', d)).toEqual({
      issues: [noTables, unparsed(1, 11, UNKNOWN)],
      counts: { statements: statements(0, 1, 0, 1), ...zeroModel },
    });
  });

  test.each(both)('%s: ;; is not a statement', (d) => {
    expect(importDdl(';;SELECT 1;;;\n;', d).counts.statements).toEqual(
      statements(0, 1, 0, 0),
    );
  });

  test('mysql: issues are sorted by line, then column', () => {
    expect(
      importDdl(
        'CREATE VIEW v AS SELECT 1; foo;\nbar; CREATE VIEW w AS SELECT 1;',
        my,
      ).issues,
    ).toEqual([
      noTables,
      unsupported(1, 1, 'CREATE VIEW'),
      unparsed(1, 28, UNKNOWN),
      unparsed(2, 1, UNKNOWN),
      unsupported(2, 6, 'CREATE VIEW'),
    ]);
  });

  test.each(both)(
    '%s: the byte order mark is removed before places are counted',
    (d) => {
      expect(importDdl('\uFEFFfoo; bar;', d).issues).toEqual([
        noTables,
        unparsed(1, 1, UNKNOWN),
        unparsed(1, 6, UNKNOWN),
      ]);
    },
  );

  test.each(both)(
    '%s: lines end at LF; CR before it belongs to the line',
    (d) => {
      expect(importDdl('a;\r\nb;\rc;\n\r\nd;', d).issues).toEqual([
        noTables,
        unparsed(1, 1, UNKNOWN),
        unparsed(2, 1, UNKNOWN),
        unparsed(2, 4, UNKNOWN),
        unparsed(4, 1, UNKNOWN),
      ]);
    },
  );

  test.each(both)('%s: the column counts UTF-16 code units', (d) => {
    expect(importDdl("SELECT '\u{1F600}'; y;", d).issues).toEqual([
      noTables,
      unparsed(1, 14, UNKNOWN),
    ]);
  });

  test.each([
    ['COPY t FROM stdin;\nfoo bar;\n\\.\nbaz;'],
    ['COPY t FROM STDIN;\r\nfoo bar;\r\n\\.\r\nbaz;'],
  ])('postgresql: the data lines of COPY are skipped: %j', (text) => {
    expect(importDdl(text, pg)).toEqual({
      issues: [noTables, unparsed(4, 1, UNKNOWN)],
      counts: { statements: statements(0, 1, 0, 1), ...zeroModel },
    });
  });

  test('postgresql: a psql meta command line is one silent statement', () => {
    expect(importDdl("\\connect db 'x\nfoo;", pg)).toEqual({
      issues: [noTables, unparsed(2, 1, UNKNOWN)],
      counts: { statements: statements(0, 1, 0, 1), ...zeroModel },
    });
  });

  test('the four counts add up to the number of statements', () => {
    const text = [
      'SET a = 1;',
      'CREATE VIEW v AS SELECT 1;',
      'DROP INDEX i;',
      'hello;',
      'GRANT x;',
      'SELECT 1',
    ].join('\n');
    const { statements: counted } = importDdl(text, pg).counts;
    expect(counted).toEqual(statements(0, 3, 2, 1));
  });

  describe('읽는 문장', () => {
    const nameOf = (text: string, d: DdlImportDialect) =>
      importDdl(text, d).model!.entities[0]!.data.name;

    test.each([
      ['CREATE TABLE t (a int)', both],
      ['CREATE TABLE t (a int); CREATE INDEX i ON t (a)', both],
      ['CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN b int', both],
      ["CREATE TABLE t (a int); COMMENT ON TABLE t IS 'x'", [pg]],
      ["CREATE TABLE t (a int); COMMENT ON COLUMN t.a IS 'x'", [pg]],
      ['CREATE TABLE t (a int); DROP TABLE u', both],
      ['USE s; CREATE TABLE t (a int)', [my]],
      ['SET search_path = s; CREATE TABLE t (a int)', [pg]],
      ['CREATE TABLE t (a int); ALTER SEQUENCE q OWNED BY t.a', [pg]],
    ] as const)('%j: each read statement is imported', (text, ds) => {
      const count = text.split(';').length;
      for (const d of ds) {
        expect(importDdl(text, d).counts.statements).toEqual(
          statements(count, 0, 0, 0),
        );
      }
    });

    test("postgresql: COMMENT ON … IS E'\\x41\\101\\u0041' is AAA", () => {
      expect(
        nameOf(
          "CREATE TABLE t (a int); COMMENT ON TABLE t IS E'\\x41\\101\\u0041'",
          pg,
        ),
      ).toBe('AAA');
    });

    test.each([["E'\\xEA'"], ["E'\\u00'"]])(
      'postgresql: IS %s is not read and the statements around it are',
      (literal) => {
        const text = `CREATE TABLE t (a int);\nCOMMENT ON TABLE t IS ${literal};\nCOMMENT ON TABLE t IS 'b';`;
        const result = importDdl(text, pg);
        expect(result.issues).toEqual([
          unparsed(2, 23, 'an escape that cannot be read', 'COMMENT ON'),
        ]);
        expect(result.model!.entities[0]!.data.name).toBe('b');
        expect(result.counts.statements).toEqual(statements(2, 0, 0, 1));
      },
    );

    test("postgresql: DEFAULT E'\\xEA' is the expression E'\\xEA'", () => {
      const result = importDdl("CREATE TABLE t (a text DEFAULT E'\\xEA')", pg);
      expect(result.issues).toEqual([]);
      expect(result.model!.entities[0]!.data.attributes[0]!.default).toEqual({
        expression: "E'\\xEA'",
      });
    });

    test.each([
      ["$$a'b$$", "a'b"],
      ['$tag$a;b$tag$', 'a;b'],
    ])('postgresql: IS %s gives %j', (literal, name) => {
      expect(
        nameOf(`CREATE TABLE t (a int); COMMENT ON TABLE t IS ${literal}`, pg),
      ).toBe(name);
    });

    test("postgresql: SET search_path = E'\\xEA' is not read; the table goes to the schema before", () => {
      const result = importDdl(
        "SET search_path = s;\nSET search_path = E'\\xEA';\nCREATE TABLE t (a int);",
        pg,
      );
      expect(result.issues).toEqual([
        unparsed(2, 19, 'an escape that cannot be read', 'SET search_path'),
      ]);
      expect(result.model!.entities[0]!.data.physical).toEqual({
        name: 't',
        schema: 's',
      });
    });

    test.each([
      ["CREATE TABLE t (a int COMMENT 'a'\n  'b');", my, 'CREATE TABLE'],
      [
        "CREATE TABLE t (a int);\nCOMMENT ON TABLE t IS 'a'\n  'b';",
        pg,
        'COMMENT ON',
      ],
    ] as const)(
      '%j: literals written one after another are not read, at the second',
      (text, d, kind) => {
        const lines = text.split('\n').length;
        expect(importDdl(text, d).issues).toEqual([
          ...(lines === 2 ? [noTables] : []),
          unparsed(lines, 3, 'unexpected "\'b\'"', kind),
        ]);
      },
    );

    test.each(both)(
      '%s: CREATE TABLE t (a int,, b int) is not read at the second comma',
      (d) => {
        expect(importDdl('CREATE TABLE t (a int,, b int)', d).issues).toEqual([
          noTables,
          unparsed(1, 23, 'unexpected ","', 'CREATE TABLE'),
        ]);
      },
    );

    test('mysql: a CREATE TABLE inside a conditional comment is read', () => {
      const result = importDdl('/*!40101 CREATE TABLE t (a int) */;', my);
      expect(result.issues).toEqual([]);
      expect(result.model!.entities.map((e) => e.data.id)).toEqual(['t']);
    });

    test.each([
      ['CREATE TABLE t ( -- c\n a int /* b */, # d\n b int)', my],
      ['CREATE TABLE t ( -- c\n a int /* b /* c */ */, b int)', pg],
    ] as const)('%j: comments inside a read statement', (text, d) => {
      const result = importDdl(text, d);
      expect(result.issues).toEqual([]);
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.id),
      ).toEqual(['a', 'b']);
    });

    test.each(both)(
      '%s: a byte order mark and CRLF: the place of a read statement',
      (d) => {
        const result = importDdl(
          '\uFEFFCREATE TABLE a (x int);\r\nCREATE TABLE b (x int,, y int);\r\n',
          d,
        );
        expect(result.issues).toEqual([
          unparsed(2, 23, 'unexpected ","', 'CREATE TABLE'),
        ]);
      },
    );
  });
});
