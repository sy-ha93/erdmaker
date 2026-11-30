import { describe, expect, test } from 'vitest';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

/** The place of the `nth` `marker` in a text of one line. */
const at = (text: string, marker: string, nth = 1) => {
  let index = -1;
  for (let k = 0; k < nth; k += 1) index = text.indexOf(marker, index + 1);
  if (index < 0) throw new Error(`no ${marker} in ${text}`);
  return { line: 1, column: index + 1 };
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

const unparsedOf = (result: DdlImport) =>
  result.issues.filter((issue) => issue.code === 'unparsed-statement');

/** The column names of each entity, by table name. */
const tablesOf = (result: DdlImport): Record<string, string[]> =>
  Object.fromEntries(
    (result.model?.entities ?? []).map(({ data }) => [
      data.physical!.name!,
      data.attributes.map((a) => a.physical!.name!),
    ]),
  );

const nullableOf = (result: DdlImport, table: string) =>
  result
    .model!.entities.find((e) => e.data.physical!.name === table)!
    .data.attributes.map((a) => a.nullable);

/** `text` is read: no unparsed statement, and these tables are left. */
function expectRead(
  text: string,
  d: DdlImportDialect,
  tables: Record<string, string[]>,
): DdlImport {
  const result = importDdl(text, d);
  expect(unparsedOf(result)).toEqual([]);
  expect(result.counts.statements.unparsed).toBe(0);
  expect(tablesOf(result)).toEqual(tables);
  return result;
}

/** The statement is not read: one `unparsed-statement` at the `nth` `marker`. */
function expectUnparsed(
  text: string,
  d: DdlImportDialect,
  marker: string,
  reason: string,
  kind = 'CREATE TABLE',
  nth = 1,
): DdlImport {
  const result = importDdl(text, d);
  expect(unparsedOf(result)).toEqual([
    warning('unparsed-statement', text, marker, `${kind}: ${reason}`, nth),
  ]);
  return result;
}

/** The `nth` `marker` after `prefix`, counted from the start of the text. */
const within = (prefix: string, marker: string, nth = 1): number =>
  prefix.split(marker).length - 1 + nth;

const unexpected = (token: string) => `unexpected "${token}"`;
const END = 'unexpected end of statement';

/** A table `t (a int)` before the statement under test. */
const T = 'CREATE TABLE t (a int); ';

describe('렉서와 문장: 읽는 문장의 문법', () => {
  describe('create-table: 요소', () => {
    test('postgresql: exclude is a column unless USING or ( follows (decision 49)', () => {
      const text =
        'CREATE TABLE kw1 (exclude integer, x integer, EXCLUDE USING gist (x WITH =)); ALTER TABLE kw1 ADD exclude2 int';
      const result = expectRead(text, pg, {
        kw1: ['exclude', 'x', 'exclude2'],
      });
      expect(result.issues).toEqual([
        warning(
          'constraint-ignored',
          text,
          'EXCLUDE',
          'table "kw1": a EXCLUDE constraint is not imported',
        ),
      ]);
    });

    test('postgresql: EXCLUDE ( is a constraint too', () => {
      const text = 'CREATE TABLE t (x int, EXCLUDE (x WITH =))';
      const result = expectRead(text, pg, { t: ['x'] });
      expect(result.issues).toEqual([
        warning(
          'constraint-ignored',
          text,
          'EXCLUDE',
          'table "t": a EXCLUDE constraint is not imported',
        ),
      ]);
    });

    test('mysql: exclude is always a column', () => {
      const result = expectRead('CREATE TABLE kw1 (exclude int, x int)', my, {
        kw1: ['exclude', 'x'],
      });
      expect(result.issues).toEqual([]);
    });

    test('postgresql: key, index, fulltext and spatial are columns', () => {
      expectRead(
        'CREATE TABLE t (key int, index int, fulltext int, spatial int)',
        pg,
        {
          t: ['key', 'index', 'fulltext', 'spatial'],
        },
      );
    });

    test('postgresql: a LIKE element is dropped with option-ignored', () => {
      const text = 'CREATE TABLE t (a int, LIKE s INCLUDING ALL, b int)';
      const result = expectRead(text, pg, { t: ['a', 'b'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'LIKE',
          'table "t": LIKE is not imported',
        ),
      ]);
    });

    test('postgresql: INHERITS after the list is option-ignored', () => {
      const text =
        'CREATE TABLE t (a int) INHERITS (p) WITH (fillfactor=70) TABLESPACE x';
      const result = expectRead(text, pg, { t: ['a'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'INHERITS',
          'table "t": INHERITS is not imported',
        ),
      ]);
    });

    test.each([
      ['CREATE TABLE t ( )', ')', unexpected(')')],
      ['CREATE TABLE t (a int,, b int)', ',', unexpected(','), 2],
      ['CREATE TABLE t (a int', 'int', END],
      ['CREATE TABLE t (a int, ', ',', END],
      ['CREATE TABLE t (a int) ; CREATE TABLE;', 'TABLE', END, 2],
      ['CREATE TABLE (a int)', '(', unexpected('(')],
      ['CREATE TABLE IF NOT EXISTS', 'EXISTS', END],
      ['CREATE TABLE t (1 int)', '1', unexpected('1')],
    ] as const)('%j is not read', (text, marker, reason, nth?: number) => {
      for (const d of both)
        expectUnparsed(text, d, marker, reason, 'CREATE TABLE', nth);
    });

    test.each(both)(
      '%s: four names joined by . are unexpected at the third . (D-06)',
      (d) => {
        expectUnparsed(
          'CREATE TABLE a.b.c.d (x int)',
          d,
          '.',
          unexpected('.'),
          'CREATE TABLE',
          3,
        );
        expectUnparsed('CREATE TABLE a. (x int)', d, '(', unexpected('('));
        expectRead('CREATE TABLE a.b.c (x int)', d, { c: ['x'] });
      },
    );
  });

  describe('create-table: 컬럼과 조각', () => {
    test.each([
      ['CREATE TABLE t (x int NOT NULL foo)', both, 'foo'],
      ['CREATE TABLE t (x NOT NULL int)', both, 'int'],
      ['CREATE TABLE t (x int NULL NOT foo)', both, 'NOT'],
      [
        'CREATE TABLE t (x int NOT NULL AUTO_INCREMENT)',
        [pg],
        'AUTO_INCREMENT',
      ],
      ['CREATE TABLE t (x int NOT NULL UNSIGNED)', [pg], 'UNSIGNED'],
      ['CREATE TABLE t (x text NOT NULL CHARSET utf8)', [pg], 'CHARSET'],
      ['CREATE TABLE t (x text NOT NULL COMPRESSION lz4)', [my], 'COMPRESSION'],
      ['CREATE TABLE t (x int NOT NULL ON UPDATE x)', [pg], 'ON'],
    ] as const)(
      '%j: a fragment that is not the first nor starts with an attribute word (%j)',
      (text, ds, marker) => {
        for (const d of ds) expectUnparsed(text, d, marker, unexpected(marker));
      },
    );

    test.each([
      ['g geometry(Point,4326) NOT NULL', both],
      ['m public.mood', both],
      ['b bigint unsigned zerofill', both],
      ['x int NOT foo', both],
      ['t timestamp with time zone NOT NULL', [pg]],
      ['c text NOT NULL COLLATE "C"', [pg]],
      ['c text NOT NULL COLLATE utf8mb4_bin', [my]],
    ] as const)('the first fragment takes any token: %j', (column, ds) => {
      for (const d of ds)
        expectRead(`CREATE TABLE t (${column})`, d, {
          t: [column.split(' ')[0]!],
        });
    });

    test.each([
      'AUTO_INCREMENT',
      'ON UPDATE CURRENT_TIMESTAMP',
      'CHARACTER SET latin1',
      'CHARSET latin1',
      'COLLATE latin1_bin',
      'AS (1) VIRTUAL',
      'VIRTUAL',
      'STORED',
      'UNSIGNED',
      'ZEROFILL',
      'VISIBLE',
      'INVISIBLE',
      'COLUMN_FORMAT FIXED',
      'STORAGE DISK',
      'SRID 4326',
      "ENGINE_ATTRIBUTE='x'",
      "SECONDARY_ENGINE_ATTRIBUTE='x'",
      'GENERATED ALWAYS AS (1) STORED',
    ])(
      'mysql: the attribute word %s starts a fragment after a clause',
      (words) => {
        const result = expectRead(
          `CREATE TABLE t (x int NOT NULL ${words})`,
          my,
          { t: ['x'] },
        );
        expect(nullableOf(result, 't')).toEqual([false]);
      },
    );

    test('mysql: SERIAL DEFAULT VALUE is unexpected at SERIAL as written (decision 55)', () => {
      expectUnparsed(
        'CREATE TABLE t (id int SERIAL DEFAULT VALUE)',
        my,
        'SERIAL',
        unexpected('SERIAL'),
      );
      expectUnparsed(
        'CREATE TABLE t (id serial default value)',
        my,
        'serial',
        unexpected('serial'),
      );
    });
  });

  describe('create-table: 생성 절과 값속성 (decision 47)', () => {
    test.each([
      ['id int GENERATED BY DEFAULT AS IDENTITY', [pg]],
      ['id int GENERATED BY DEFAULT AS IDENTITY (START WITH 5)', [pg]],
      ['id int GENERATED ALWAYS AS IDENTITY', [pg]],
      ['h int NOT NULL GENERATED BY DEFAULT AS IDENTITY', [pg]],
      ['g int GENERATED ALWAYS AS (id * 2) STORED', both],
      ['g int GENERATED ALWAYS AS (t + 1) VIRTUAL NOT NULL', [my]],
      ['h int AS (t * 2) STORED', [my]],
      ['x generated', both],
      ['x public.generated', both],
      ['x public.storage', both],
      ['t text STORAGE DEFAULT', [pg]],
      ['u text COMPRESSION default NOT NULL', [pg]],
      ['u int NOT NULL COLUMN_FORMAT DEFAULT DEFAULT 3', [my]],
      ['u int STORAGE DEFAULT NOT NULL', [my]],
    ] as const)('%j is read', (column, ds) => {
      for (const d of ds) {
        expectRead(`CREATE TABLE t (${column})`, d, {
          t: [column.split(' ')[0]!],
        });
      }
    });

    test('the DEFAULT of a value attribute is not a default clause: NOT NULL still reads', () => {
      const result = expectRead(
        'CREATE TABLE t (u text COMPRESSION default NOT NULL)',
        pg,
        {
          t: ['u'],
        },
      );
      expect(nullableOf(result, 't')).toEqual([false]);
    });

    test.each([
      [
        'CREATE TABLE t (id int GENERATED BY DEFAULT)',
        [pg],
        ')',
        unexpected(')'),
      ],
      [
        'CREATE TABLE t (id int GENERATED ALWAYS AS foo)',
        [pg],
        'foo',
        unexpected('foo'),
      ],
      [
        'CREATE TABLE t (id int GENERATED BY 3 AS IDENTITY)',
        [pg],
        '3',
        unexpected('3'),
      ],
      ['CREATE TABLE t (id int GENERATED)', both, ')', unexpected(')')],
      [
        'CREATE TABLE t (k int GENERATED BY DEFAULT AS IDENTITY)',
        [my],
        'BY',
        unexpected('BY'),
      ],
      ['CREATE TABLE t (id int GENERATED', both, 'GENERATED', END],
      ['CREATE TABLE t (t text STORAGE)', both, ')', unexpected(')')],
    ] as const)('%j is not read', (text, ds, marker, reason) => {
      for (const d of ds) expectUnparsed(text, d, marker, reason);
    });
  });

  describe('create-table: 컬럼절과 제약 옵션 (decision 42)', () => {
    test.each([
      'a int UNIQUE NULLS NOT DISTINCT',
      'a int UNIQUE NULLS DISTINCT',
      'a int PRIMARY KEY DEFERRABLE INITIALLY DEFERRED',
      'a int UNIQUE USING INDEX TABLESPACE ts',
      'a int UNIQUE INCLUDE (b)',
      'a int CONSTRAINT c UNIQUE NOT DEFERRABLE INITIALLY IMMEDIATE',
      'a int WITH (fillfactor = 70)',
      'a int NOT NULL NO INHERIT',
      'a int NOT ENFORCED',
      'a int ENFORCED',
      'a int DEFERRABLE',
      'a int REFERENCES p (id) DEFERRABLE',
    ])('postgresql: %s is read', (column) => {
      expectRead(`CREATE TABLE t (${column})`, pg, { t: ['a'] });
    });

    test.each([
      ['a int INITIALLY foo', 'foo'],
      ['a int NULLS foo', 'foo'],
      ['a int PRIMARY (a)', '(', 2],
      ['a int CONSTRAINT c DEFAULT 1', 'DEFAULT'],
      ['a int CHECK a > 0', 'a', 2],
    ] as const)(
      'postgresql: %s is not read',
      (column, marker, nth?: number) => {
        const text = `CREATE TABLE t (${column})`;
        expectUnparsed(
          text,
          pg,
          marker,
          unexpected(marker),
          'CREATE TABLE',
          nth,
        );
      },
    );

    test.each([
      'a int KEY',
      'a int UNIQUE KEY',
      "a int COMMENT 'x' NOT NULL",
      'a int CONSTRAINT c PRIMARY KEY',
    ])('mysql: %s is read', (column) => {
      expectRead(`CREATE TABLE t (${column})`, my, { t: ['a'] });
    });

    test('a column CHECK is constraint-ignored at CHECK', () => {
      const text = 'CREATE TABLE t (a int CONSTRAINT c CHECK (a > 0) NOT NULL)';
      for (const d of both) {
        const result = expectRead(text, d, { t: ['a'] });
        expect(result.issues).toEqual([
          warning(
            'constraint-ignored',
            text,
            'CHECK',
            'table "t": a CHECK constraint is not imported',
          ),
        ]);
        expect(nullableOf(result, 't')).toEqual([false]);
      }
    });

    test('mysql: REFERENCES in a column is option-ignored and read', () => {
      const text =
        'CREATE TABLE s.t (a int REFERENCES p (id) ON DELETE CASCADE)';
      const result = expectRead(text, my, { t: ['a'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'REFERENCES',
          'column "s.t"."a": REFERENCES in a column definition is not a foreign key in mysql and is not imported',
        ),
      ]);
    });
  });

  describe('create-table: 기본값', () => {
    test.each([
      ["a varchar(5) DEFAULT 'x'::character varying NOT NULL", [pg]],
      ['a int DEFAULT CASE WHEN TRUE THEN NULL ELSE 0 END NOT NULL', both],
      ['a boolean DEFAULT (0 IS NOT NULL) NOT NULL', both],
      ['a int DEFAULT 1 + 2 NOT NULL', both],
      ['a int DEFAULT NULL NOT NULL', both],
      ["a int DEFAULT 0 COMMENT 'c' NOT NULL", [my]],
      ['a int[] DEFAULT ARRAY[1, 2] NOT NULL', [pg]],
      ["a text DEFAULT E'\\xEA' NOT NULL", [pg]],
    ] as const)('%j is read and NOT NULL after it too', (column, ds) => {
      for (const d of ds) {
        const result = expectRead(`CREATE TABLE t (${column})`, d, {
          t: ['a'],
        });
        expect(nullableOf(result, 't')).toEqual([false]);
      }
    });

    test("postgresql: COMMENT is not a stop word, so DEFAULT 0 COMMENT 'c' is one value", () => {
      expectRead("CREATE TABLE t (a int DEFAULT 0 COMMENT 'c')", pg, {
        t: ['a'],
      });
      const result = importDdl(
        "CREATE TABLE t (a int DEFAULT 0 COMMENT 'c')",
        my,
      );
      expect(result.model!.entities[0]!.data.attributes[0]!.name).toBe('c');
    });

    test.each([
      [
        'CREATE TABLE t (x int DEFAULT CASE WHEN TRUE THEN 0)',
        'CASE',
        unexpected('CASE'),
      ],
      [
        'CREATE TABLE t (x int DEFAULT CASE WHEN CASE WHEN a THEN 1 END THEN 0)',
        'CASE',
        unexpected('CASE'),
      ],
      [
        'CREATE TABLE t (x int DEFAULT 0 NOT NULL foo)',
        'foo',
        unexpected('foo'),
      ],
      ['CREATE TABLE t (x int DEFAULT 0 IS NOT NULL)', 'IS', unexpected('IS')],
      ['CREATE TABLE t (x int DEFAULT 1 + NOT NULL)', '+', unexpected('+')],
      ['CREATE TABLE t (x int DEFAULT NOT NULL)', 'NOT', unexpected('NOT')],
      ['CREATE TABLE t (x int DEFAULT 1 :: NOT NULL)', '::', unexpected('::')],
      ['CREATE TABLE t (y int DEFAULT ())', ')', unexpected(')')],
      ['CREATE TABLE t (a int DEFAULT, b int)', ',', unexpected(',')],
      ['CREATE TABLE t (a int DEFAULT)', ')', unexpected(')')],
      ['CREATE TABLE t (a int DEFAULT', 'DEFAULT', END],
      ["CREATE TABLE t (a text DEFAULT 'a' 'b')", "'b'", unexpected("'b'")],
    ] as const)('%j is not read', (text, marker, reason) => {
      for (const d of both) expectUnparsed(text, d, marker, reason);
    });

    test('the tables before and after a cut default stay', () => {
      const text =
        'CREATE TABLE a (x int); CREATE TABLE b (x int DEFAULT 0 IS NOT NULL); CREATE TABLE c (x int);';
      for (const d of both) {
        const result = importDdl(text, d);
        expect(tablesOf(result)).toEqual({ a: ['x'], c: ['x'] });
        expect(result.counts.statements).toEqual({
          imported: 2,
          ignored: 0,
          unsupported: 0,
          unparsed: 1,
        });
      }
    });
  });

  describe('create-table: 테이블 제약', () => {
    test.each([
      ['PRIMARY KEY (a)', both],
      ['CONSTRAINT c PRIMARY KEY (a)', both],
      ['CONSTRAINT PRIMARY KEY (a)', both],
      ['UNIQUE (a)', both],
      [
        'CONSTRAINT u UNIQUE NULLS NOT DISTINCT (a) INCLUDE (b) DEFERRABLE',
        [pg],
      ],
      ['UNIQUE (a) USING INDEX TABLESPACE ts', [pg]],
      [
        'FOREIGN KEY (a) REFERENCES p (id) ON DELETE SET NULL (a) ON UPDATE NO ACTION',
        [pg],
      ],
      ['FOREIGN KEY (a) REFERENCES s.p MATCH FULL NOT VALID', both],
      ['PRIMARY KEY USING BTREE (a)', [my]],
      ['UNIQUE KEY u (a)', [my]],
      ['UNIQUE INDEX u USING HASH (a)', [my]],
      ['CONSTRAINT c UNIQUE KEY i (a)', [my]],
      ['KEY k (a) USING HASH', [my]],
      ['INDEX (a, b DESC)', [my]],
      ['FULLTEXT KEY f (a)', [my]],
      ['SPATIAL INDEX (a)', [my]],
      ['FOREIGN KEY idx (a) REFERENCES p (id)', [my]],
      ['KEY k (a(10), b)', [my]],
      [
        'UNIQUE (a DESC NULLS LAST, b COLLATE "C" pg_catalog.text_pattern_ops)',
        [pg],
      ],
      ['UNIQUE ((lower(a)), (a + 1))', [pg]],
    ] as const)('%j is read', (constraint, ds) => {
      for (const d of ds)
        expectRead(`CREATE TABLE t (a int, b int, ${constraint})`, d, {
          t: ['a', 'b'],
        });
    });

    test('CHECK is constraint-ignored at its first token', () => {
      const text = 'CREATE TABLE t (a int, CONSTRAINT ck CHECK (a > 0))';
      for (const d of both) {
        const result = expectRead(text, d, { t: ['a'] });
        expect(result.issues).toEqual([
          warning(
            'constraint-ignored',
            text,
            'CONSTRAINT',
            'table "t": a CHECK constraint is not imported',
          ),
        ]);
      }
    });

    test.each([
      ['PRIMARY (a)', both, '(', 1],
      ['PRIMARY KEY (a,,b)', both, ',', 2],
      ['UNIQUE ()', both, ')', 1],
      ['FOREIGN KEY (a, ) REFERENCES p', both, ')', 1],
      ['FOREIGN KEY (a b) REFERENCES p', both, 'b', 1],
      ['FOREIGN KEY (a) p', both, 'p', 1],
      ['FOREIGN KEY (a) REFERENCES p ON DELETE foo', both, 'foo', 1],
      ['FOREIGN KEY (a) REFERENCES p ON DELETE NO foo', both, 'foo', 1],
      ['FOREIGN KEY (a) REFERENCES p ON UPDATE SET foo', both, 'foo', 1],
      ['FOREIGN KEY (a) REFERENCES p MATCH 1', both, '1', 1],
      ['CONSTRAINT c KEY i (a)', [my], 'KEY', 1],
      ['CONSTRAINT c FULLTEXT (a)', [my], 'FULLTEXT', 1],
      ['PRIMARY KEY USING BTREE (a)', [pg], 'USING', 1],
      ['UNIQUE NULLS foo (a)', [pg], 'foo', 1],
    ] as const)('%j is not read', (constraint, ds, marker, nth) => {
      const text = `CREATE TABLE t (a int, ${constraint})`;
      for (const d of ds)
        expectUnparsed(
          text,
          d,
          marker,
          unexpected(marker),
          'CREATE TABLE',
          within('CREATE TABLE t (a int, ', marker, nth),
        );
    });
  });

  describe('create-index', () => {
    test.each([
      ['CREATE INDEX i ON t (a)', both],
      ['CREATE INDEX ON t (a)', [pg]],
      [
        'CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS i ON ONLY t USING btree (a) INCLUDE (a) NULLS NOT DISTINCT WHERE a > 0',
        [pg],
      ],
      ['CREATE INDEX i ON t (lower(a)) WHERE (a)', [pg]],
      ['CREATE FULLTEXT INDEX i ON t (a)', [my]],
      ['CREATE SPATIAL INDEX i ON t (a)', [my]],
      ['CREATE INDEX i USING HASH ON t (a)', [my]],
      ['CREATE INDEX i ON t (a) USING hash', both],
      ['CREATE UNIQUE INDEX i ON t (a(10) DESC)', [my]],
    ] as const)('%j is read', (statement, ds) => {
      for (const d of ds) {
        const result = expectRead(`${T}${statement}`, d, { t: ['a'] });
        expect(result.counts.statements.imported).toBe(2);
      }
    });

    test.each([
      ['CREATE INDEX i t (a)', 't', unexpected('t'), 1],
      ['CREATE INDEX i ON t', 't', END, 1],
      ['CREATE INDEX i ON t ()', ')', unexpected(')'), 1],
      ['CREATE INDEX i ON t (a,)', ')', unexpected(')'), 1],
    ] as const)('%j is not read', (statement, marker, reason, nth) => {
      for (const d of both)
        expectUnparsed(
          `${T}${statement}`,
          d,
          marker,
          reason,
          'CREATE INDEX',
          within(T, marker, nth),
        );
    });
  });

  describe('comment-on', () => {
    test.each([
      ["COMMENT ON COLUMN t.a IS 'x'", 'x'],
      ["COMMENT ON COLUMN public.t.a IS 'x'", 'x'],
      ["COMMENT ON COLUMN db.public.t.a IS 'x'", 'x'],
      ['COMMENT ON COLUMN t.a IS $$x$$', 'x'],
      ["COMMENT ON COLUMN t.a IS 'x'; COMMENT ON COLUMN t.a IS NULL", 'a'],
      ["COMMENT ON COLUMN t.a IS 'x'; COMMENT ON COLUMN t.a IS ''", 'a'],
    ])('%j gives the name %j', (statement, name) => {
      const result = expectRead(
        `SET search_path = public; ${T}${statement}`,
        pg,
        { t: ['a'] },
      );
      expect(result.model!.entities[0]!.data.attributes[0]!.name).toBe(name);
    });

    test.each([
      ["COMMENT ON COLUMN a.b.c.d.e IS 'x'", '.', unexpected('.'), 4],
      ["COMMENT ON COLUMN a IS 'x'", 'IS', unexpected('IS'), 1],
      ["COMMENT ON TABLE t IS 'x' foo", 'foo', unexpected('foo'), 1],
      ['COMMENT ON TABLE t IS 1', '1', unexpected('1'), 1],
      ["COMMENT ON TABLE t IS U&'x'", 'U', unexpected('U'), 1],
      ["COMMENT ON TABLE t IS 'a' 'b'", "'b'", unexpected("'b'"), 1],
      [
        "COMMENT ON TABLE t IS E'\\xEA'",
        "E'",
        'an escape that cannot be read',
        1,
      ],
      ['COMMENT ON TABLE t IS', 'IS', END, 1],
    ] as const)('%j is not read', (statement, marker, reason, nth) => {
      expectUnparsed(
        `${T}${statement}`,
        pg,
        marker,
        reason,
        'COMMENT ON',
        within(T, marker, nth),
      );
    });
  });

  describe('drop-table, alter-sequence, use', () => {
    test('drop-table takes names, IF EXISTS and CASCADE', () => {
      const result = expectRead(
        'CREATE TABLE a (x int); CREATE TABLE s.b (x int); CREATE TABLE c (x int); DROP TABLE IF EXISTS a, s.b CASCADE',
        pg,
        { c: ['x'] },
      );
      expect(result.counts.statements.imported).toBe(4);
    });

    test.each(both)('%s: DROP TABLE a b is not read', (d) => {
      expectUnparsed(
        `${T}DROP TABLE t b`,
        d,
        'b',
        unexpected('b'),
        'DROP TABLE',
      );
    });

    test.each([
      'ALTER SEQUENCE s OWNED BY t.a',
      'ALTER SEQUENCE IF EXISTS public.s OWNED BY public.t.a',
      'ALTER SEQUENCE s OWNED BY db.public.t.a',
      'ALTER SEQUENCE s OWNED BY NONE',
    ])('postgresql: %s is read', (statement) => {
      const result = expectRead(`${T}${statement}`, pg, { t: ['a'] });
      expect(result.counts.statements.imported).toBe(2);
    });

    test.each([
      ['ALTER SEQUENCE s OWNED BY a.b.c.d.e', '.', unexpected('.'), 4],
      ['ALTER SEQUENCE s OWNED BY t', 't', END, 1],
      ['ALTER SEQUENCE s OWNED BY NONE x', 'x', unexpected('x'), 1],
    ] as const)(
      'postgresql: %s is not read',
      (statement, marker, reason, nth) => {
        expectUnparsed(
          `${T}${statement}`,
          pg,
          marker,
          reason,
          'statement',
          within(T, marker, nth),
        );
      },
    );

    test('mysql: USE takes one name', () => {
      expectUnparsed(
        'USE a b; CREATE TABLE t (a int)',
        my,
        'b',
        unexpected('b'),
        'USE',
      );
      expectUnparsed('USE; CREATE TABLE t (a int)', my, 'USE', END, 'USE');
    });
  });

  describe('search-path', () => {
    test.each([
      ['SET search_path = s, "$user", pg_catalog', 's'],
      ["SET search_path TO 'q', s", 'q'],
      ['SET search_path = "S"', 'S'],
      ["SET search_path = '', s", 's'],
      ['SET search_path = PG_CATALOG, "Public"', 'Public'],
    ])('%j makes the schema %j', (statement, schema) => {
      const result = expectRead(`${statement}; CREATE TABLE t (a int)`, pg, {
        t: ['a'],
      });
      expect(result.model!.entities[0]!.data.physical!.schema).toBe(schema);
    });

    test.each([
      ["SET search_path = E'\\xEA'", "E'", 'an escape that cannot be read'],
      ["SET search_path = 'a' 'b'", "'b'", unexpected("'b'")],
      ['SET search_path = 1', '1', unexpected('1')],
      ["SET search_path = U&'a'", '&', unexpected('&')],
      ['SET search_path = ""', '""', 'an empty quoted identifier'],
      ['SET search_path = a b', 'b', unexpected('b')],
    ])(
      '%j is not read and the schema list stays',
      (statement, marker, reason) => {
        const text = `SET search_path = old; ${statement}; CREATE TABLE t (a int)`;
        const result = expectUnparsed(
          text,
          pg,
          marker,
          reason,
          'SET search_path',
        );
        expect(result.model!.entities[0]!.data.physical!.schema).toBe('old');
      },
    );

    test('SET LOCAL search_path is a silent SET', () => {
      const result = importDdl(
        'SET LOCAL search_path = s; CREATE TABLE t (a int)',
        pg,
      );
      expect(result.counts.statements).toEqual({
        imported: 1,
        ignored: 1,
        unsupported: 0,
        unparsed: 0,
      });
      expect(result.model!.entities[0]!.data.physical!.schema).toBeUndefined();
    });
  });

  describe('alter-table: 동작', () => {
    const alter = (actions: string) => `${T}ALTER TABLE t ${actions}`;

    test.each([
      ['ADD CONSTRAINT p PRIMARY KEY (a)', both],
      ['ADD UNIQUE (a)', both],
      ['ADD FOREIGN KEY (a) REFERENCES p (id)', both],
      ['ADD KEY k (a), ADD UNIQUE INDEX u (a), ADD FULLTEXT KEY f (a)', [my]],
      ['ADD SPATIAL INDEX (a)', [my]],
      ['ALTER COLUMN a SET DEFAULT 0, ALTER a DROP DEFAULT', both],
      ['ALTER COLUMN a SET STATISTICS 100, ALTER COLUMN a SET DEFAULT 1', [pg]],
      [
        'ALTER a SET STORAGE PLAIN, ALTER a SET (n_distinct = 1), ALTER a RESET (n_distinct), ALTER a SET DEFAULT 1',
        [pg],
      ],
      ['OWNER TO x, ALTER COLUMN a SET DEFAULT 1 + 2', [pg]],
      ['ENGINE = InnoDB, ALTER COLUMN a SET DEFAULT 1', [my]],
      ['ALTER COLUMN a ADD GENERATED ALWAYS AS IDENTITY', [pg]],
      [
        'ALTER COLUMN a ADD GENERATED BY DEFAULT AS IDENTITY (SEQUENCE NAME s START WITH 1)',
        [pg],
      ],
    ] as const)('%j is read without an issue', (actions, ds) => {
      for (const d of ds) {
        const result = expectRead(alter(actions), d, { t: ['a'] });
        expect(result.counts.statements.imported).toBe(2);
        // Stage 6 resolves the FK after the text: p is not defined here.
        expect(
          result.issues.filter(
            (issue) =>
              issue.code !== 'option-ignored' &&
              issue.code !== 'index-skipped' &&
              issue.code !== 'foreign-key-unknown-table',
          ),
        ).toEqual([]);
      }
    });

    test('ADD CHECK is constraint-ignored at the token after ADD', () => {
      const text = alter('ADD CHECK (a > 0)');
      for (const d of both) {
        expect(importDdl(text, d).issues).toEqual([
          warning(
            'constraint-ignored',
            text,
            'CHECK',
            'table "t": a CHECK constraint is not imported',
          ),
        ]);
      }
    });

    test.each([
      [
        'ADD PARTITION (PARTITION p1 VALUES LESS THAN (10))',
        [my],
        'ADD PARTITION',
      ],
      ['DROP COLUMN c', both, 'DROP COLUMN'],
      ['RENAME TO u', both, 'RENAME TO'],
      ['RENAME COLUMN a TO b', both, 'RENAME COLUMN'],
      ['CHANGE a b int', [my], 'CHANGE'],
      ['DROP c', both, 'DROP'],
      ['ALTER COLUMN a TYPE int', both, 'ALTER COLUMN'],
      ['ALTER a SET DATA TYPE int', [pg], 'ALTER COLUMN'],
      ['ALTER COLUMN a DROP IDENTITY', [pg], 'ALTER COLUMN'],
      ['ALTER COLUMN a ADD GENERATED foo', [pg], 'ALTER COLUMN'],
      [
        'ALTER COLUMN a ADD GENERATED ALWAYS AS IDENTITY x',
        [pg],
        'ALTER COLUMN',
      ],
      ['ATTACH PARTITION p FOR VALUES IN (1)', [pg], 'ATTACH PARTITION'],
      ['SET SCHEMA s', [pg], 'SET SCHEMA'],
      ['INHERIT p', [pg], 'INHERIT'],
      ['drop constraint c', both, 'DROP CONSTRAINT'],
    ] as const)(
      '%j is unsupported-alter with the label %j',
      (action, ds, label) => {
        const text = alter(action);
        for (const d of ds) {
          const result = importDdl(text, d);
          expect(result.issues).toEqual([
            warning(
              'unsupported-alter',
              text,
              action.split(' ')[0]!,
              `ALTER TABLE "t": ${label} is not imported`,
              within(`${T}ALTER TABLE t `, action.split(' ')[0]!),
            ),
          ]);
          expect(result.counts.statements.imported).toBe(2);
        }
      },
    );

    test('an action the import does not read and one it reads: the read one is applied', () => {
      const text = alter('DROP COLUMN c, ADD COLUMN b int NOT NULL');
      const result = importDdl(text, pg);
      expect(tablesOf(result)).toEqual({ t: ['a', 'b'] });
      expect(result.issues).toEqual([
        warning(
          'unsupported-alter',
          text,
          'DROP',
          'ALTER TABLE "t": DROP COLUMN is not imported',
        ),
      ]);
    });

    test.each(both)(
      '%s: one action that is not read leaves the statement unapplied',
      (d) => {
        const text = alter('ADD COLUMN y int, ADD COLUMN z int NOT NULL foo');
        const result = expectUnparsed(
          text,
          d,
          'foo',
          unexpected('foo'),
          'ALTER TABLE',
        );
        expect(tablesOf(result)).toEqual({ t: ['a'] });
      },
    );

    test.each([
      ['ALTER COLUMN a SET DEFAULT 1 +', '+', unexpected('+')],
      ['ALTER COLUMN a SET DEFAULT 0 IS', 'IS', unexpected('IS')],
      ['ALTER COLUMN a SET DEFAULT ()', ')', unexpected(')')],
      ["ALTER COLUMN a SET DEFAULT 'a' 'b'", "'b'", unexpected("'b'")],
      ['ALTER COLUMN a SET DEFAULT', 'DEFAULT', END],
      ['ALTER COLUMN a SET DEFAULT, ADD COLUMN b int', ',', unexpected(',')],
      ['ALTER COLUMN a SET NOT NULL foo', 'foo', unexpected('foo')],
      ['ALTER COLUMN a DROP DEFAULT x', 'x', unexpected('x')],
      ['ADD COLUMN', 'COLUMN', END],
    ] as const)(
      '%j is not read (D-06: default checks apply to SET DEFAULT)',
      (actions, marker, reason) => {
        for (const d of both)
          expectUnparsed(
            alter(actions),
            d,
            marker,
            reason,
            'ALTER TABLE',
            within(`${T}ALTER TABLE t `, marker),
          );
      },
    );

    test('postgresql: a statement with only silent actions is ignored', () => {
      const result = importDdl(
        alter('OWNER TO x, ALTER a SET STATISTICS 5'),
        pg,
      );
      expect(result.counts.statements).toEqual({
        imported: 1,
        ignored: 1,
        unsupported: 0,
        unparsed: 0,
      });
    });

    test('mysql: FIRST and AFTER are taken off with option-ignored', () => {
      const text = alter(
        'ADD COLUMN b int FIRST, ADD c int NOT NULL AFTER a, MODIFY a bigint AFTER c',
      );
      const result = expectRead(text, my, { t: ['a', 'b', 'c'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'FIRST',
          'column "t"."b": FIRST is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'AFTER',
          'column "t"."c": AFTER is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'AFTER',
          'column "t"."a": AFTER is not imported',
          2,
        ),
      ]);
      expect(nullableOf(result, 't')).toEqual([undefined, undefined, false]);
    });
  });

  describe('값을 쓰는 자리와 쓸 수 없는 글자 (decisions 43, 50)', () => {
    test.each([
      ["CREATE TABLE t (a int COMMENT 'a' 'b')", "'b'", unexpected("'b'")],
      ['CREATE TABLE t (a int COMMENT x)', 'x', unexpected('x')],
      [
        "CREATE TABLE t (a int COMMENT _utf8mb4'x')",
        '_utf8mb4',
        unexpected('_utf8mb4'),
      ],
      ['CREATE TABLE t (a int) COMMENT = 1', '1', unexpected('1')],
      ["CREATE TABLE t (a int) COMMENT 'a' 'b'", "'b'", unexpected("'b'")],
      ['CREATE TABLE t (a int COMMENT)', ')', unexpected(')')],
    ] as const)('mysql: %j is not read', (text, marker, reason) => {
      expectUnparsed(text, my, marker, reason);
    });

    test('mysql: COMMENT [=] of a table gives its name', () => {
      for (const text of [
        "CREATE TABLE t (a int) ENGINE=InnoDB COMMENT='주문'",
        "CREATE TABLE t (a int) COMMENT '주문'",
      ]) {
        expect(importDdl(text, my).model!.entities[0]!.data.name).toBe('주문');
      }
    });

    test.each([
      ["CREATE TABLE t (a varchar(3) DEFAULT 'a\\0b')", my, "'a"],
      ["CREATE TABLE t (a int COMMENT 'a\\0b')", my, "'a"],
      ["CREATE TABLE t (a varchar(3) DEFAULT ('a\\0b'))", my, "'a"],
      ['CREATE TABLE "t\u0000" (a int)', pg, '"t'],
      ['CREATE TABLE t (a "my\u0000type")', pg, '"my'],
      ["CREATE TABLE t (a text DEFAULT 'x\u0000y'::text)", pg, "'x"],
      ["CREATE TABLE t (a text DEFAULT concat('\u0000'))", pg, "'"],
      ["COMMENT ON TABLE t IS '\uD800'", pg, "'"],
    ] as const)(
      '%j is not read: a character that cannot be stored',
      (statement, d, marker) => {
        const text = statement.startsWith('COMMENT')
          ? `${T}${statement}`
          : statement;
        expectUnparsed(
          text,
          d,
          marker,
          'a character that cannot be stored',
          statement.startsWith('COMMENT') ? 'COMMENT ON' : 'CREATE TABLE',
        );
      },
    );

    test.each([
      ["CREATE TABLE t (a int, CHECK (a <> '\\0'))", my],
      ["CREATE TABLE t (a int, CHECK (a <> '\u0000'))", pg],
      ["CREATE TABLE t (a int, b int AS (concat(a, '\\0')))", my],
      ["CREATE TABLE t (a text DEFAULT (concat('a\\0b', 'c')))", my],
      [
        "CREATE TABLE t (a int); CREATE INDEX i ON t ((a || '\u0000')) WHERE a <> '\u0000'",
        pg,
      ],
    ] as const)(
      '%j: the tokens the model does not hold are not checked',
      (text, d) => {
        expect(unparsedOf(importDdl(text, d))).toEqual([]);
      },
    );

    test('mysql: the data dump INSERT with \\0 is ignored', () => {
      const result = importDdl(
        "CREATE TABLE t (a int); INSERT INTO t VALUES (1,_binary '\\0A');",
        my,
      );
      expect(result.issues).toEqual([]);
      expect(result.counts.statements).toEqual({
        imported: 1,
        ignored: 1,
        unsupported: 0,
        unparsed: 0,
      });
    });

    test.each([
      [
        'CREATE TABLE "" (a int DEFAULT ())',
        '""',
        'an empty quoted identifier',
      ],
      ['CREATE TABLE t (a int DEFAULT (), "" int)', ')', unexpected(')')],
      [
        'CREATE TABLE t ("" int, b int DEFAULT 0 IS NOT NULL)',
        '""',
        'an empty quoted identifier',
      ],
      [
        'CREATE TABLE t (a text DEFAULT 1 +, b "x\u0000" int)',
        '+',
        unexpected('+'),
      ],
      [
        'CREATE TABLE t (a int, UNIQUE (""))',
        '""',
        'an empty quoted identifier',
      ],
    ] as const)(
      'postgresql: %j: the earliest reason is given',
      (text, marker, reason) => {
        expectUnparsed(text, pg, marker, reason);
      },
    );

    test('mysql: an empty backquoted column name', () => {
      expectUnparsed(
        'CREATE TABLE t (`` int)',
        my,
        '``',
        'an empty quoted identifier',
      );
    });

    test('postgresql: an empty quoted name inside an expression is not a name', () => {
      expectRead('CREATE TABLE t (a int, UNIQUE ((a + "")))', pg, { t: ['a'] });
    });
  });
});

describe('렉서와 문장: 단계 2 리뷰', () => {
  describe('짝이 다른 괄호 (D-06)', () => {
    test.each([
      ['CREATE TABLE t (a int];', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int, b numeric(10,2]);', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int, CHECK (a > 0]);', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int[)];', ')', 'CREATE TABLE'],
      ['CREATE TABLE t (a int DEFAULT (1]);', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int DEFAULT ARRAY[1));', ')', 'CREATE TABLE'],
      ['CREATE TABLE t (a int] AS SELECT 1;', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int]) AS SELECT 1;', ']', 'CREATE TABLE'],
      ['CREATE TABLE t (a int) x(]) AS SELECT 1;', ']', 'CREATE TABLE'],
    ])('postgresql: %s is not read at the closer', (text, marker, kind) => {
      expectUnparsed(text, pg, marker, `unexpected "${marker}"`, kind);
    });

    test.each([
      ['CREATE TABLE u (b int); CREATE INDEX i ON u (b];', ']', 'CREATE INDEX'],
      [
        'CREATE TABLE u (b int); ALTER TABLE u ADD CHECK (b > 0];',
        ']',
        'ALTER TABLE',
      ],
      [
        'CREATE TABLE u (b int); ALTER TABLE u OWNER TO x(];',
        ']',
        'ALTER TABLE',
      ],
    ])(
      'postgresql: %s is not read at the closer, and u stays',
      (text, marker, kind) => {
        const result = expectUnparsed(
          text,
          pg,
          marker,
          `unexpected "${marker}"`,
          kind,
        );
        expect(tablesOf(result)).toEqual({ u: ['b'] });
      },
    );

    test('mysql: a closer of the other kind in a key is not read', () => {
      expectUnparsed(
        'CREATE TABLE t (a int, KEY k (a]);',
        my,
        ']',
        'unexpected "]"',
      );
    });

    test('the closer of the other kind is the place of CREATE TABLE t (a int]', () => {
      expect(unparsedOf(importDdl('CREATE TABLE t (a int];', pg))).toEqual([
        {
          code: 'unparsed-statement',
          severity: 'warning',
          line: 1,
          column: 22,
          message: 'CREATE TABLE: unexpected "]"',
        },
      ]);
    });

    test('an earlier grammar error comes first', () => {
      expectUnparsed(
        'CREATE TABLE t (a int,, b numeric(1]);',
        pg,
        ',',
        'unexpected ","',
        'CREATE TABLE',
        2,
      );
    });

    test.each([
      [
        'CREATE TABLE t (a int[], b int DEFAULT (ARRAY[(1), 2])[1]);',
        ['a', 'b'],
      ],
      ['CREATE TABLE t (a int, CHECK ((a) > ARRAY[1][1]));', ['a']],
    ])('postgresql: %s with matched brackets is read', (text, columns) => {
      expectRead(text, pg, { t: columns });
    });
  });

  describe('SET search_path TO DEFAULT (D-06)', () => {
    const schemaOf = (result: DdlImport) =>
      result.model!.entities[0]!.data.physical!.schema;

    test.each([
      'SET search_path TO DEFAULT',
      'SET search_path = DEFAULT',
      'SET search_path = default',
    ])('%s goes back to no schema', (set) => {
      const result = expectRead(
        `SET search_path = s; ${set}; CREATE TABLE t (a int);`,
        pg,
        { t: ['a'] },
      );
      expect(schemaOf(result)).toBeUndefined();
    });

    test('a quoted "default" is a schema', () => {
      const result = expectRead(
        'SET search_path = "default"; CREATE TABLE t (a int);',
        pg,
        { t: ['a'] },
      );
      expect(schemaOf(result)).toBe('default');
    });

    test.each([
      'SET search_path = DEFAULT, a;',
      'SET search_path = a, DEFAULT;',
    ])('%s is not read and the path stays', (set) => {
      const text = `SET search_path = s; ${set} CREATE TABLE t (a int);`;
      const result = expectUnparsed(
        text,
        pg,
        'DEFAULT',
        'unexpected "DEFAULT"',
        'SET search_path',
      );
      expect(schemaOf(result)).toBe('s');
    });
  });

  describe('MySQL ADD COLUMN after int (D-06)', () => {
    test.each([
      ['ADD COLUMN after int', ['x', 'after']],
      ['ADD COLUMN first int', ['x', 'first']],
      ['ADD after int', ['x', 'after']],
    ])('%s adds the column', (action, columns) => {
      const result = expectRead(
        `CREATE TABLE m (x int); ALTER TABLE m ${action};`,
        my,
        { m: columns },
      );
      expect(result.issues).toEqual([]);
    });

    test('ADD COLUMN after int AFTER x: the trailing AFTER is option-ignored', () => {
      const text =
        'CREATE TABLE m (x int); ALTER TABLE m ADD COLUMN after int AFTER x;';
      const result = expectRead(text, my, { m: ['x', 'after'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'AFTER',
          'column "m"."after": AFTER is not imported',
        ),
      ]);
    });
  });

  describe('NULL와 NOT NULL이 어긋남 (D-06)', () => {
    test.each(both)('%s: the later clause wins', (d) => {
      const result = expectRead(
        'CREATE TABLE t (a int NOT NULL NULL, b int NULL NOT NULL, c int CONSTRAINT n NOT NULL NULL);',
        d,
        { t: ['a', 'b', 'c'] },
      );
      expect(nullableOf(result, 't')).toEqual([undefined, false, undefined]);
    });
  });

  describe('unsupported-alter의 표시 (D-06)', () => {
    test.each([
      ['"x" column', '"x"'],
      ['`x` column', '`x`'],
    ])(
      '%s: a first token that is not a word is shown as written, and COLUMN still joins it (D-06)',
      (action, label) => {
        const d = action.startsWith('"') ? pg : my;
        const text = `CREATE TABLE t (a int); ALTER TABLE t ${action};`;
        expect(importDdl(text, d).issues).toEqual([
          warning(
            'unsupported-alter',
            text,
            label,
            `ALTER TABLE "t": ${label} COLUMN is not imported`,
          ),
        ]);
      },
    );

    test('postgresql: "x" COLUMN and "x" "COLUMN" (fix recheck F1)', () => {
      const text =
        'CREATE TABLE t (a int); ALTER TABLE t "x" COLUMN; ALTER TABLE t "x" "COLUMN";';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unsupported-alter',
          text,
          '"x" COLUMN',
          'ALTER TABLE "t": "x" COLUMN is not imported',
        ),
        warning(
          'unsupported-alter',
          text,
          '"x" "COLUMN"',
          'ALTER TABLE "t": "x" is not imported',
        ),
      ]);
    });
  });

  describe('살아남은 변이', () => {
    test('postgresql: CONSTRAINT c NULL is read (M13)', () => {
      const result = expectRead(
        'CREATE TABLE t (a int CONSTRAINT c NULL);',
        pg,
        {
          t: ['a'],
        },
      );
      expect(result.issues).toEqual([]);
    });

    test('postgresql: INHERITS twice is one option-ignored (M14)', () => {
      const text = 'CREATE TABLE t (a int) INHERITS (p) INHERITS (p);';
      const result = expectRead(text, pg, { t: ['a'] });
      expect(result.issues).toEqual([
        warning(
          'option-ignored',
          text,
          'INHERITS',
          'table "t": INHERITS is not imported',
        ),
      ]);
    });

    test.each(both)('%s: NOT NULL ENFORCED has no issue (M22)', (d) => {
      const result = expectRead(
        'CREATE TABLE t (a int NOT NULL ENFORCED);',
        d,
        {
          t: ['a'],
        },
      );
      expect(result.issues).toEqual([]);
    });

    test('postgresql: a lone low surrogate in a name is not stored (M26)', () => {
      expectUnparsed(
        'CREATE TABLE "a\uDC00" (x int);',
        pg,
        '"a',
        'a character that cannot be stored',
      );
    });
  });
});

describe('렉서와 문장: 수정분 재리뷰', () => {
  describe('짝이 다른 닫는 괄호와 다른 오류 (D-06 (나))', () => {
    test.each([
      ['CREATE TABLE t (a int DEFAULT f(1 +]);', ']'],
      ['CREATE TABLE t (a int DEFAULT ARRAY[1,)]);', ')'],
      ['CREATE TABLE t (a int DEFAULT ([));', ')'],
    ])('postgresql: %s is not read at the closer', (text, marker) => {
      expectUnparsed(text, pg, marker, unexpected(marker));
    });

    test('the place of f(1 +] is 1:36', () => {
      const result = importDdl('CREATE TABLE t (a int DEFAULT f(1 +]);', pg);
      expect(unparsedOf(result).map((i) => [i.line, i.column])).toEqual([
        [1, 36],
      ]);
    });

    test.each([
      ['ALTER TABLE t ADD b int DEFAULT f(1 +];', ']'],
      ['ALTER TABLE t ADD b int DEFAULT ARRAY[1,)];', ')'],
      ['ALTER TABLE t ADD b int DEFAULT ([);', ')'],
    ])('postgresql: %s gives the same answer', (alter, marker) => {
      const text = `${T}${alter}`;
      // The first ")" of the text closes the table of T.
      const nth = marker === ')' ? 2 : 1;
      expectUnparsed(text, pg, marker, unexpected(marker), 'ALTER TABLE', nth);
    });

    test('an error before the opener beats the mismatch', () => {
      expectUnparsed(
        'CREATE TABLE t ("" int, b int DEFAULT (1]);',
        pg,
        '""',
        'an empty quoted identifier',
      );
    });

    test('ALTER … SET DEFAULT ([) is not read at ) (surviving mutant 1)', () => {
      const text = `${T}ALTER TABLE t ALTER a SET DEFAULT ([);`;
      const result = expectUnparsed(
        text,
        pg,
        ')',
        unexpected(')'),
        'ALTER TABLE',
        2,
      );
      expect(result.issues[0]!.column).toBe(61);
    });
  });
});

describe('렉서와 문장: 수정분 재리뷰의 살아남은 변이', () => {
  test('mysql: ADD COLUMN text first is a column text of type first (mutant 2)', () => {
    const result = expectRead(
      'CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN text first;',
      my,
      { t: ['a', 'text'] },
    );
    expect(result.issues).toEqual([]);
    expect(
      result.model!.entities[0]!.data.attributes[1]!.physical?.types,
    ).toEqual({ mysql: 'first' });
  });
});
