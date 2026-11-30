import { afterEach, describe, expect, test, vi } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { serializeModel } from '../model/serialize.js';
import type { Issue, Model } from '../model/types.js';
import { importDdl } from './import.js';
import type {
  DdlImport,
  DdlImportDialect,
  DdlImportIssue,
  DdlImportIssueCode,
} from './types.js';

/**
 * AC-10 (FR-10, FR-12): every row of the issue table with its code,
 * severity, count, place and whole message, every row of the odd input
 * table, and the rest of AC-10. Rows an earlier file already sees name that
 * file's test in a comment and are seen again here in one line.
 */

const fake = vi.hoisted(() => ({ issues: undefined as Issue[] | undefined }));

vi.mock('../validate/index.js', async (actual) => {
  const real = await actual<typeof import('../validate/index.js')>();
  return {
    ...real,
    validateModel: (model: Model) => fake.issues ?? real.validateModel(model),
  };
});

const { validateModel } = await import('../validate/index.js');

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
  code: DdlImportIssueCode,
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

const NO_TABLES: DdlImportIssue = {
  code: 'no-tables',
  severity: 'error',
  message:
    'no table was imported: the input has no CREATE TABLE statement the import could read',
};

const ZERO_MODEL = {
  entities: 0,
  attributes: 0,
  primaryKeys: 0,
  alternateKeys: 0,
  inversionKeys: 0,
  relationships: 0,
  subjectAreas: 0,
};

const ids = (result: DdlImport): string[] => {
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  return result.model!.entities.map((e) => e.data.id);
};

const codes = (result: DdlImport) => result.issues.map((i) => i.code);

/** The one warning `text` gives, in full. */
const one = (text: string, dialect: DdlImportDialect) => {
  const result = importDdl(text, dialect);
  expect(result.issues).toHaveLength(1);
  return result.issues[0];
};

/** Every code of FR-10, in the order of the table. */
const TABLE: DdlImportIssueCode[] = [
  'input-too-large',
  'no-tables',
  'internal',
  'unparsed-statement',
  'unsupported-statement',
  'unsupported-alter',
  'constraint-ignored',
  'option-ignored',
  'index-skipped',
  'duplicate-table',
  'duplicate-column',
  'duplicate-primary-key',
  'unknown-table',
  'unknown-column',
  'foreign-key-unknown-table',
  'foreign-key-no-key',
  'foreign-key-invalid',
  'foreign-key-not-representable',
  'foreign-key-type',
  'foreign-key-mixed-nullability',
  'auto-increment-removed',
  'sequence-not-imported',
];

/** The codes the row tests below have produced; checked at the end. */
const seen = new Set<DdlImportIssueCode>();
const saw = (result: DdlImport): DdlImport => {
  for (const issue of result.issues) seen.add(issue.code);
  return result;
};
const run = (text: string, dialect: DdlImportDialect, options?: object) =>
  saw(importDdl(text, dialect, options));

afterEach(() => {
  fake.issues = undefined;
});

describe('문제와 낯선 입력', () => {
  describe('FR-10의 표', () => {
    test('input-too-large: one error without a place, no model, every count 0', () => {
      const result = run('x'.repeat(67_108_865), pg);
      expect(result).toEqual({
        issues: [
          {
            code: 'input-too-large',
            severity: 'error',
            message:
              'the input has 67108865 UTF-16 code units; the import reads at most 67108864',
          },
        ],
        counts: {
          statements: { imported: 0, ignored: 0, unsupported: 0, unparsed: 0 },
          ...ZERO_MODEL,
        },
      });
    });

    test.each(both)(
      '%s: no-tables is one error without a place, after the warnings so far',
      (dialect) => {
        const text = 'SET x = 1; CREATE VIEW v AS SELECT 1;';
        const result = run(text, dialect);
        expect(result.model).toBeUndefined();
        expect(result.issues).toEqual([
          NO_TABLES,
          warning(
            'unsupported-statement',
            text,
            'CREATE',
            'CREATE VIEW is not imported',
          ),
        ]);
        expect(result.counts).toEqual({
          statements: { imported: 0, ignored: 1, unsupported: 1, unparsed: 0 },
          ...ZERO_MODEL,
        });
      },
    );

    test('internal: n counts the validation errors only, without a place, no model', () => {
      const error = (message: string): Issue => ({
        rule: 'R01',
        severity: 'error',
        file: 'entities/t.yaml',
        path: '',
        message,
      });
      fake.issues = [
        error('a'),
        { ...error('b'), severity: 'warning' },
        error('c'),
      ];
      const text = 'CREATE TABLE t (a int); hello;';
      const result = run(text, pg);
      expect(result.model).toBeUndefined();
      expect(result.issues).toEqual([
        {
          code: 'internal',
          severity: 'error',
          message: 'DDL import failed: the result has 2 validation error(s)',
        },
        warning(
          'unparsed-statement',
          text,
          'hello',
          'statement: not a statement the import reads',
        ),
      ]);
      expect(result.counts).toEqual({
        statements: { imported: 1, ignored: 0, unsupported: 0, unparsed: 1 },
        ...ZERO_MODEL,
      });
    });

    test('internal: no-tables does not call validateModel', () => {
      fake.issues = [
        {
          rule: 'R01',
          severity: 'error',
          file: 'model.yaml',
          path: '',
          message: 'x',
        },
      ];
      expect(run('SET x = 1;', pg).issues).toEqual([NO_TABLES]);
    });

    describe('unparsed-statement', () => {
      test.each(both)('%s: the first token the grammar does not take', (d) => {
        const text = 'CREATE TABLE t (a int,, b int); CREATE TABLE u (b int);';
        const result = run(text, d);
        expect(result.issues).toEqual([
          warning(
            'unparsed-statement',
            text,
            ',',
            'CREATE TABLE: unexpected ","',
            2,
          ),
        ]);
        expect(ids(result)).toEqual(['u']);
      });

      test('an unterminated string is a statement at its quote', () => {
        const text =
          "CREATE TABLE a (x int); CREATE TABLE b (y text DEFAULT 'oops);";
        expect(run(text, pg).issues).toEqual([
          warning(
            'unparsed-statement',
            text,
            "'",
            'statement: unterminated string',
          ),
        ]);
      });

      test('an unknown statement is at its first token', () => {
        const text = 'CREATE TABLE t (a int); hello world;';
        expect(one(text, my)).toEqual(
          warning(
            'unparsed-statement',
            text,
            'hello',
            'statement: not a statement the import reads',
          ),
        );
      });

      test('a statement that runs out is at its last token', () => {
        const text = 'CREATE TABLE u (b int); CREATE TABLE t (a int';
        expect(one(text, pg)).toEqual(
          warning(
            'unparsed-statement',
            text,
            'int',
            'CREATE TABLE: unexpected end of statement',
            2,
          ),
        );
      });

      test('the raw token is cut at 50 code points', () => {
        const long = `${'é'.repeat(30)}${'b'.repeat(30)}`;
        const text = `CREATE TABLE u (b int); CREATE TABLE t (a int NOT NULL ${long});`;
        expect(one(text, pg)).toEqual(
          warning(
            'unparsed-statement',
            text,
            long,
            `CREATE TABLE: unexpected "${'é'.repeat(30)}${'b'.repeat(20)}…"`,
          ),
        );
      });

      test('a raw token of exactly 50 code points is not cut', () => {
        const long = '😀'.repeat(50);
        const text = `CREATE TABLE u (b int); CREATE TABLE t (a int NOT NULL ${long});`;
        expect(one(text, pg).message).toBe(
          `CREATE TABLE: unexpected "${long}"`,
        );
      });
    });

    test.each(both)(
      '%s: unsupported-statement is at the first token',
      (dialect) => {
        const text = 'CREATE TABLE t (a int);\n  CREATE VIEW v AS SELECT 1;';
        expect(run(text, dialect).issues).toEqual([
          {
            code: 'unsupported-statement',
            severity: 'warning',
            line: 2,
            column: 3,
            message: 'CREATE VIEW is not imported',
          },
        ]);
      },
    );

    describe('unsupported-alter', () => {
      test.each(both)('%s: one per action, at its first token', (d) => {
        const text =
          'CREATE TABLE t (a int, b int); ALTER TABLE t DROP COLUMN a, ADD COLUMN c int, RENAME TO u;';
        const result = run(text, d);
        expect(result.issues).toEqual([
          warning(
            'unsupported-alter',
            text,
            'DROP',
            'ALTER TABLE "t": DROP COLUMN is not imported',
          ),
          warning(
            'unsupported-alter',
            text,
            'RENAME',
            'ALTER TABLE "t": RENAME TO is not imported',
          ),
        ]);
        expect(
          result.model!.entities[0]!.data.attributes.map((a) => a.id),
        ).toEqual(['a', 'b', 'c']);
      });

      test('postgresql: <t> has its schema', () => {
        const text = 'CREATE TABLE s.t (a int); ALTER TABLE s.t RENAME TO u;';
        expect(one(text, pg)).toEqual(
          warning(
            'unsupported-alter',
            text,
            'RENAME',
            'ALTER TABLE "s.t": RENAME TO is not imported',
          ),
        );
      });
    });

    describe('constraint-ignored', () => {
      test.each(both)('%s: a column CHECK is at CHECK', (d) => {
        const text = 'CREATE TABLE t (a int CHECK (a > 0));';
        expect(one(text, d)).toEqual(
          warning(
            'constraint-ignored',
            text,
            'CHECK',
            'table "t": a CHECK constraint is not imported',
          ),
        );
        seen.add('constraint-ignored');
      });

      test.each(both)('%s: a named table CHECK is at CONSTRAINT', (d) => {
        const text = 'CREATE TABLE t (a int, CONSTRAINT c CHECK (a > 0));';
        expect(one(text, d)).toEqual(
          warning(
            'constraint-ignored',
            text,
            'CONSTRAINT',
            'table "t": a CHECK constraint is not imported',
          ),
        );
      });

      test('postgresql: EXCLUDE, and <t> with its schema', () => {
        const text =
          'CREATE TABLE s.t (a int); ALTER TABLE s.t ADD EXCLUDE USING gist (a WITH =);';
        expect(one(text, pg)).toEqual(
          warning(
            'constraint-ignored',
            text,
            'EXCLUDE',
            'table "s.t": a EXCLUDE constraint is not imported',
          ),
        );
      });
    });

    describe('option-ignored: the four <키>, the two <FK>, table and column', () => {
      test.each([
        [
          'a named index',
          'CREATE TABLE t (a int); CREATE INDEX i ON t (a DESC);',
          'CREATE INDEX',
          'key "i" of table "t": DESC is not imported',
        ],
        [
          'an unnamed index',
          'CREATE TABLE t (a int); CREATE INDEX ON t (a DESC);',
          'CREATE INDEX',
          'an index of table "t": DESC is not imported',
        ],
        [
          'an unnamed primary key',
          'CREATE TABLE t (a int, PRIMARY KEY (a DESC));',
          'PRIMARY',
          'a primary key of table "t": DESC is not imported',
        ],
        [
          'an unnamed unique key',
          'CREATE TABLE t (a int, UNIQUE (a DESC));',
          'UNIQUE',
          'a unique key of table "t": DESC is not imported',
        ],
        [
          'a named unique key',
          'CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a DESC));',
          'CONSTRAINT',
          'key "u" of table "t": DESC is not imported',
        ],
      ])('postgresql: %s', (_name, text, marker, message) => {
        expect(run(text, pg).issues).toEqual([
          warning('option-ignored', text, marker, message),
        ]);
      });

      test('mysql: a named primary key is always "a primary key"', () => {
        const text =
          'CREATE TABLE t (a int, CONSTRAINT pk PRIMARY KEY (a DESC));';
        expect(one(text, my)).toEqual(
          warning(
            'option-ignored',
            text,
            'CONSTRAINT',
            'a primary key of table "t": DESC is not imported',
          ),
        );
      });

      test.each([
        [
          'an unnamed foreign key',
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int, FOREIGN KEY (x) REFERENCES p (id) DEFERRABLE);',
          'FOREIGN',
          'a foreign key of table "c": DEFERRABLE is not imported',
        ],
        [
          'a named foreign key',
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int, CONSTRAINT f FOREIGN KEY (x) REFERENCES p (id) MATCH FULL);',
          'CONSTRAINT',
          'foreign key "f" of table "c": MATCH FULL is not imported',
        ],
        [
          'a column REFERENCES',
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int REFERENCES p (id) NOT VALID);',
          'REFERENCES',
          'a foreign key of table "c": NOT VALID is not imported',
        ],
        [
          'a table INHERITS',
          'CREATE TABLE p (id int); CREATE TABLE c (x int) INHERITS (p);',
          'INHERITS',
          'table "c": INHERITS is not imported',
        ],
      ])('postgresql: %s', (_name, text, marker, message) => {
        expect(run(text, pg).issues).toEqual([
          warning('option-ignored', text, marker, message),
        ]);
      });

      test('mysql: a column FIRST', () => {
        const text =
          'CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN b int FIRST;';
        expect(one(text, my)).toEqual(
          warning(
            'option-ignored',
            text,
            'FIRST',
            'column "t"."b": FIRST is not imported',
          ),
        );
      });

      test('mysql: a column REFERENCES is not a foreign key', () => {
        const text =
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int REFERENCES p (id));';
        const result = run(text, my);
        expect(result.issues).toEqual([
          warning(
            'option-ignored',
            text,
            'REFERENCES',
            'column "c"."x": REFERENCES in a column definition is not a foreign key in mysql and is not imported',
          ),
        ]);
        expect(result.counts.relationships).toBe(0);
      });
    });

    describe('index-skipped', () => {
      test.each([
        [pg, 'CREATE INDEX i ON t ((a + 1));', 'it has an expression'],
        [pg, 'CREATE INDEX i ON t (a) WHERE a > 0;', 'it has a WHERE clause'],
        [pg, 'CREATE INDEX i ON t (a, b, a);', 'it lists a column twice'],
        [my, 'CREATE INDEX i ON t (b(5));', 'it has a prefix length'],
        [my, 'CREATE FULLTEXT INDEX i ON t (b);', 'it is a FULLTEXT index'],
        [my, 'CREATE SPATIAL INDEX i ON t (b);', 'it is a SPATIAL index'],
      ] as const)('%s: %s', (dialect, index, reason) => {
        const text = `CREATE TABLE t (a int, b text); ${index}`;
        expect(run(text, dialect).issues).toEqual([
          warning(
            'index-skipped',
            text,
            'CREATE',
            `key "i" of table "t": not imported: ${reason}`,
            2,
          ),
        ]);
      });
    });

    test.each(both)('%s: duplicate-table is at the table name', (d) => {
      const text = 'CREATE TABLE t (a int); CREATE TABLE t (b int);';
      const result = run(text, d);
      expect(result.issues).toEqual([
        warning(
          'duplicate-table',
          text,
          't (b',
          'table "t" is defined twice; the first definition is kept',
        ),
      ]);
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.id),
      ).toEqual(['a']);
    });

    test.each(both)('%s: duplicate-column is at the later column', (d) => {
      const text = 'CREATE TABLE t (a int, a text);';
      expect(run(text, d).issues).toEqual([
        warning(
          'duplicate-column',
          text,
          'a text',
          'column "a" of table "t" is defined twice; the first definition is kept',
        ),
      ]);
    });

    test.each(both)('%s: duplicate-primary-key is at the later key', (d) => {
      const text =
        'CREATE TABLE t (a int PRIMARY KEY, b int); ALTER TABLE t ADD CONSTRAINT k PRIMARY KEY (b);';
      expect(run(text, d).issues).toEqual([
        warning(
          'duplicate-primary-key',
          text,
          'CONSTRAINT',
          'table "t" already has a primary key; this one is not imported',
        ),
      ]);
    });

    describe('unknown-table', () => {
      test.each([
        ['ALTER TABLE u ADD COLUMN b int;', 'u ADD', 'ALTER TABLE', 'u'],
        ['CREATE INDEX i ON u (a);', 'u (a', 'CREATE INDEX', 'u'],
        ["COMMENT ON TABLE u IS 'x';", 'u IS', 'COMMENT ON', 'u'],
        ['ALTER TABLE s.u ADD COLUMN b int;', 's.u', 'ALTER TABLE', 's.u'],
        ['ALTER TABLE U ADD COLUMN b int;', 'U ADD', 'ALTER TABLE', 'u'],
      ])('postgresql: %s', (statement, marker, kind, name) => {
        const text = `CREATE TABLE t (a int); ${statement}`;
        expect(run(text, pg).issues).toEqual([
          warning(
            'unknown-table',
            text,
            marker,
            `${kind}: table "${name}" is not defined before this statement`,
          ),
        ]);
      });

      test('postgresql: the current schema is not added to a name not found', () => {
        const text =
          'SET search_path = s; CREATE TABLE t (a int); CREATE INDEX i ON u (a);';
        expect(one(text, pg).message).toBe(
          'CREATE INDEX: table "u" is not defined before this statement',
        );
      });

      test('mysql: after USE, a name not found has no schema', () => {
        const text =
          'USE s; CREATE TABLE t (a int); ALTER TABLE u ADD COLUMN b int;';
        expect(one(text, my)).toEqual(
          warning(
            'unknown-table',
            text,
            'u ADD',
            'ALTER TABLE: table "u" is not defined before this statement',
          ),
        );
      });

      test('an ALTER TABLE of only silent actions gives none', () => {
        expect(
          run('CREATE TABLE t (a int); ALTER TABLE u OWNER TO x;', pg).issues,
        ).toEqual([]);
      });
    });

    describe('unknown-column', () => {
      test.each([
        [
          'a key',
          'CREATE TABLE t (a int, PRIMARY KEY (b));',
          'PRIMARY',
          'a primary key of table "t": table "t" has no column "b"',
        ],
        [
          'a parent column of a foreign key',
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int, CONSTRAINT f FOREIGN KEY (x) REFERENCES p (nope));',
          'CONSTRAINT',
          'foreign key "f" of table "c": table "p" has no column "nope"',
        ],
        [
          'a child column of a foreign key',
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int, FOREIGN KEY (y) REFERENCES p (id));',
          'FOREIGN',
          'a foreign key of table "c": table "c" has no column "y"',
        ],
        [
          'COMMENT ON COLUMN',
          "CREATE TABLE t (a int); COMMENT ON COLUMN t.z IS 'x';",
          'z IS',
          'COMMENT ON: table "t" has no column "z"',
        ],
        [
          'ALTER COLUMN',
          'CREATE TABLE t (a int); ALTER TABLE t ALTER COLUMN z SET NOT NULL;',
          'z SET',
          'ALTER TABLE: table "t" has no column "z"',
        ],
      ])('postgresql: %s', (_name, text, marker, message) => {
        expect(run(text, pg).issues).toEqual([
          warning('unknown-column', text, marker, message),
        ]);
      });

      test('mysql: MODIFY', () => {
        const text = 'CREATE TABLE t (a int); ALTER TABLE t MODIFY z int;';
        expect(one(text, my)).toEqual(
          warning(
            'unknown-column',
            text,
            'z int',
            'ALTER TABLE: table "t" has no column "z"',
          ),
        );
      });
    });

    describe('foreign-key-unknown-table', () => {
      test.each([
        [
          'CREATE TABLE c (x int, FOREIGN KEY (x) REFERENCES nope (id));',
          'FOREIGN',
          'a foreign key of table "c": table "nope" is not defined in the input',
        ],
        [
          'CREATE TABLE c (x int REFERENCES nope (id));',
          'REFERENCES',
          'a foreign key of table "c": table "nope" is not defined in the input',
        ],
        [
          'CREATE TABLE c (x int, CONSTRAINT f FOREIGN KEY (x) REFERENCES s.Nope (id));',
          'CONSTRAINT',
          'foreign key "f" of table "c": table "s.nope" is not defined in the input',
        ],
        [
          'SET search_path = s; CREATE TABLE c (x int REFERENCES nope (id));',
          'REFERENCES',
          'a foreign key of table "s.c": table "nope" is not defined in the input',
        ],
      ])('postgresql: %s', (text, marker, message) => {
        expect(run(text, pg).issues).toEqual([
          warning('foreign-key-unknown-table', text, marker, message),
        ]);
      });
    });

    test.each([
      [
        'no primary key (3)',
        'CREATE TABLE p (id int); CREATE TABLE c (x int, FOREIGN KEY (x) REFERENCES p);',
        'a foreign key of table "c": table "p" has no primary key',
      ],
      [
        'no key on the columns (5)',
        'CREATE TABLE p (id int, n int); CREATE TABLE c (x int, y int, FOREIGN KEY (x, y) REFERENCES p (id, n));',
        'a foreign key of table "c": table "p" has no primary key or unique key on (id, n)',
      ],
    ])('foreign-key-no-key: %s', (_name, text, message) => {
      for (const d of both) {
        expect(run(text, d).issues).toEqual([
          warning('foreign-key-no-key', text, 'FOREIGN', message),
        ]);
      }
    });

    test.each([
      [
        'counts that differ',
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (x int, y int, FOREIGN KEY (x, y) REFERENCES p (id));',
        'a foreign key of table "c": 2 column(s) reference 1 column(s)',
      ],
      [
        'a column twice',
        'CREATE TABLE p (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE c (x int, FOREIGN KEY (x, x) REFERENCES p (a, b));',
        'a foreign key of table "c": column "x" is listed twice',
      ],
    ])('foreign-key-invalid: %s', (_name, text, message) => {
      for (const d of both) {
        expect(run(text, d).issues).toEqual([
          warning('foreign-key-invalid', text, 'FOREIGN', message),
        ]);
      }
    });

    test.each([
      [
        'a column that references itself (6)',
        'CREATE TABLE n (id int PRIMARY KEY, FOREIGN KEY (id) REFERENCES n (id));',
        'a foreign key of table "n": column "id" references itself',
      ],
      [
        'part in a primary key of one column (7)',
        'CREATE TABLE p (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE c (a int PRIMARY KEY, b int, FOREIGN KEY (a, b) REFERENCES p (a, b));',
        'a foreign key of table "c": only part of it is in the primary key of table "c", and that part is the whole primary key',
      ],
    ])('foreign-key-not-representable: %s', (_name, text, message) => {
      for (const d of both) {
        expect(run(text, d).issues).toEqual([
          warning('foreign-key-not-representable', text, 'FOREIGN', message),
        ]);
      }
    });

    describe('foreign-key-type', () => {
      test('(가) at the column name in its definition', () => {
        const text =
          'CREATE TABLE p (id varchar(10) PRIMARY KEY); CREATE TABLE c (id int PRIMARY KEY, pid varchar(20) REFERENCES p (id));';
        expect(one(text, pg)).toEqual(
          warning(
            'foreign-key-type',
            text,
            'pid',
            'column "c"."pid" has the type "varchar(20)", but the referenced column "p"."id" gives "varchar(10)"; the column keeps its type until the relationship is edited',
          ),
        );
        seen.add('foreign-key-type');
      });

      test('(나) two parents written differently', () => {
        const text =
          'CREATE TABLE a (id bigserial PRIMARY KEY); CREATE TABLE b (id bigint PRIMARY KEY); CREATE TABLE c (x bigint, FOREIGN KEY (x) REFERENCES a (id), FOREIGN KEY (x) REFERENCES b (id));';
        expect(one(text, pg)).toEqual(
          warning(
            'foreign-key-type',
            text,
            'x bigint',
            'column "c"."x" references "a"."id" and "b"."id", whose types are written differently ("bigserial" and "bigint"); the relationships cannot be edited until one of them gets a rolename',
          ),
        );
      });
    });

    test.each(both)(
      '%s: foreign-key-mixed-nullability is at the foreign key, per column',
      (d) => {
        const text =
          'CREATE TABLE p (a int, b int, PRIMARY KEY (a, b)); CREATE TABLE c (x int NOT NULL, y int, FOREIGN KEY (x, y) REFERENCES p (a, b));';
        expect(run(text, d).issues).toEqual([
          warning(
            'foreign-key-mixed-nullability',
            text,
            'FOREIGN',
            'a foreign key of table "c": column "x" is NOT NULL but another column of the foreign key allows NULL; editing the relationship makes "x" nullable',
          ),
        ]);
      },
    );

    test('mysql: auto-increment-removed is at the column name', () => {
      const text =
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (pid int AUTO_INCREMENT UNIQUE, FOREIGN KEY (pid) REFERENCES p (id));';
      expect(run(text, my).issues).toEqual([
        warning(
          'auto-increment-removed',
          text,
          'pid int',
          'column "c"."pid": the type "int AUTO_INCREMENT" generates values, but the column takes its value from a foreign key; imported as "int"',
        ),
      ]);
    });

    test.each([
      ["CREATE TABLE t (n integer DEFAULT nextval('sq'));", 't'],
      ["CREATE TABLE s.t (n integer DEFAULT nextval('sq'));", 's.t'],
    ])('sequence-not-imported: %s', (text, table) => {
      expect(run(text, pg).issues).toEqual([
        warning(
          'sequence-not-imported',
          text,
          'n integer',
          `column "${table}"."n": the default "nextval('sq')" uses a sequence, and sequences are not imported; the exported DDL needs that sequence to exist`,
        ),
      ]);
    });

    test('every row of the table is here', () => {
      expect(TABLE).toHaveLength(22);
      expect(new Set(TABLE).size).toBe(22);
      expect([...seen].sort()).toEqual([...TABLE].sort());
    });
  });

  describe('AC-10의 나머지', () => {
    test.each(both)(
      '%s: with an error there is no model and the model counts are 0',
      (d) => {
        const result = importDdl('hello;', d);
        expect(result.model).toBeUndefined();
        expect(result.counts).toEqual({
          statements: { imported: 0, ignored: 0, unsupported: 0, unparsed: 1 },
          ...ZERO_MODEL,
        });
      },
    );

    test.each(both)(
      '%s: 1,001 statements not read are 1,001 issues, each at its statement',
      (d) => {
        const lines = ['CREATE TABLE t (a int);'];
        for (let k = 0; k < 1001; k += 1)
          lines.push(`${' '.repeat(k % 7)}x${k};`);
        const result = importDdl(lines.join('\n'), d);
        expect(ids(result)).toEqual(['t']);
        expect(result.issues).toHaveLength(1001);
        result.issues.forEach((issue, k) => {
          expect(issue).toEqual({
            code: 'unparsed-statement',
            severity: 'warning',
            line: k + 2,
            column: (k % 7) + 1,
            message: 'statement: not a statement the import reads',
          });
        });
        expect(result.counts.statements.unparsed).toBe(1001);
      },
    );

    test('postgresql: only one statement is refused', () => {
      const text =
        'CREATE TABLE a (x int); CREATE TABLE b (y int DEFAULT ()); CREATE TABLE "" (z int); CREATE TABLE c (z int);';
      const result = importDdl(text, pg);
      expect(ids(result)).toEqual(['a', 'c']);
      expect(result.issues).toEqual([
        warning(
          'unparsed-statement',
          text,
          '(^)',
          'CREATE TABLE: unexpected ")"',
        ),
        warning(
          'unparsed-statement',
          text,
          '""',
          'CREATE TABLE: an empty quoted identifier',
        ),
      ]);
    });

    test('mysql: a column named by an empty backquote pair refuses only its statement', () => {
      const text =
        'CREATE TABLE a (x int); CREATE TABLE b (`` int); CREATE TABLE c (z int);';
      const result = importDdl(text, my);
      expect(ids(result)).toEqual(['a', 'c']);
      expect(result.issues).toEqual([
        warning(
          'unparsed-statement',
          text,
          '``',
          'CREATE TABLE: an empty quoted identifier',
        ),
      ]);
    });

    test.each(both)(
      '%s: issues are in the order of FR-01: no place first, then line, column, code, message',
      (d) => {
        const text = [
          'CREATE TABLE t (a int, a int, CHECK (a > 0));',
          'hello;',
          'CREATE TABLE t (b int);',
        ].join('\n');
        expect(importDdl(text, d).issues).toEqual([
          {
            code: 'duplicate-column',
            severity: 'warning',
            line: 1,
            column: 24,
            message:
              'column "a" of table "t" is defined twice; the first definition is kept',
          },
          {
            code: 'constraint-ignored',
            severity: 'warning',
            line: 1,
            column: 31,
            message: 'table "t": a CHECK constraint is not imported',
          },
          {
            code: 'unparsed-statement',
            severity: 'warning',
            line: 2,
            column: 1,
            message: 'statement: not a statement the import reads',
          },
          {
            code: 'duplicate-table',
            severity: 'warning',
            line: 3,
            column: 14,
            message: 'table "t" is defined twice; the first definition is kept',
          },
        ]);
      },
    );

    test('two issues at one place are ordered by code, then message', () => {
      const text =
        'CREATE TABLE t (a int, b int); CREATE INDEX i ON t (a DESC NULLS FIRST, b COLLATE "C");';
      expect(importDdl(text, pg).issues.map((i) => i.message)).toEqual([
        'key "i" of table "t": COLLATE is not imported',
        'key "i" of table "t": DESC is not imported',
        'key "i" of table "t": NULLS is not imported',
      ]);
    });

    test('an ALTER TABLE not read applies none of its actions', () => {
      const text =
        'CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN b int, ADD PRIMARY KEY (a), ADD COLUMN c int NOT NULL foo;';
      const result = importDdl(text, pg);
      expect(codes(result)).toEqual(['unparsed-statement']);
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.id),
      ).toEqual(['a']);
      expect(result.model!.entities[0]!.data.keys).toBeUndefined();
    });

    test.each([
      [pg, 'CREATE TABLE t (a) AS SELECT 1;'],
      [my, 'CREATE TABLE t (b int) SELECT 2 AS a;'],
    ] as const)('%s: %s is CREATE TABLE … AS', (dialect, statement) => {
      const text = `CREATE TABLE u (x int); ${statement}`;
      const result = importDdl(text, dialect);
      expect(result.issues).toEqual([
        warning(
          'unsupported-statement',
          text,
          'CREATE',
          'CREATE TABLE … AS is not imported',
          2,
        ),
      ]);
      expect(ids(result)).toEqual(['u']);
    });

    test('postgresql: statements on missing tables and a second CREATE TABLE count as imported', () => {
      const text =
        "CREATE TABLE t (a int); ALTER TABLE u ADD COLUMN b int; CREATE INDEX i ON u (a); COMMENT ON TABLE u IS 'x'; CREATE TABLE t (b int);";
      const result = importDdl(text, pg);
      expect(result.counts.statements).toEqual({
        imported: 5,
        ignored: 0,
        unsupported: 0,
        unparsed: 0,
      });
      expect(codes(result)).toEqual([
        'unknown-table',
        'unknown-table',
        'unknown-table',
        'duplicate-table',
      ]);
    });

    test.each(both)(
      '%s: a second CREATE TABLE not read is one unparsed-statement, without duplicate-table',
      (d) => {
        const text = 'CREATE TABLE t (a int); CREATE TABLE t (a int,, b int);';
        const result = importDdl(text, d);
        expect(codes(result)).toEqual(['unparsed-statement']);
        expect(result.counts.statements.unparsed).toBe(1);
      },
    );

    test('postgresql: a second CREATE TABLE with CHECK and INHERITS is one duplicate-table', () => {
      const text =
        'CREATE TABLE p (z int); CREATE TABLE t (a int); CREATE TABLE t (a int CHECK (a > 0)) INHERITS (p);';
      expect(codes(importDdl(text, pg))).toEqual(['duplicate-table']);
    });

    test('postgresql: statements on names not imported are silent and imported', () => {
      const text = [
        'CREATE TABLE t (c int);',
        'CREATE VIEW v AS SELECT 1 AS c;',
        'CREATE MATERIALIZED VIEW mv AS SELECT 1 AS c;',
        'CREATE TYPE comp AS (a int);',
        'CREATE TABLE p1 PARTITION OF t FOR VALUES IN (1);',
        "COMMENT ON COLUMN v.c IS 'x';",
        "COMMENT ON COLUMN comp.a IS 'x';",
        'CREATE INDEX i ON mv (c);',
        'ALTER TABLE p1 ADD CONSTRAINT k UNIQUE (c);',
        "COMMENT ON COLUMN nope.c IS 'x';",
      ].join('\n');
      const result = importDdl(text, pg);
      expect(result.issues).toEqual([
        {
          code: 'unsupported-statement',
          severity: 'warning',
          line: 2,
          column: 1,
          message: 'CREATE VIEW is not imported',
        },
        {
          code: 'unsupported-statement',
          severity: 'warning',
          line: 3,
          column: 1,
          message: 'CREATE MATERIALIZED VIEW is not imported',
        },
        {
          code: 'unsupported-statement',
          severity: 'warning',
          line: 4,
          column: 1,
          message: 'CREATE TYPE is not imported',
        },
        {
          code: 'unsupported-statement',
          severity: 'warning',
          line: 5,
          column: 1,
          message: 'CREATE TABLE … PARTITION OF is not imported',
        },
        {
          code: 'unknown-table',
          severity: 'warning',
          line: 10,
          column: 19,
          message:
            'COMMENT ON: table "nope" is not defined before this statement',
        },
      ]);
      expect(result.counts.statements).toEqual({
        imported: 6,
        ignored: 0,
        unsupported: 4,
        unparsed: 0,
      });
    });

    test('postgresql: a table of a name not imported takes the statement', () => {
      const text =
        "CREATE VIEW v AS SELECT 1 AS c; CREATE TABLE v (c int); COMMENT ON COLUMN v.c IS '이름';";
      const result = importDdl(text, pg);
      expect(codes(result)).toEqual(['unsupported-statement']);
      expect(result.model!.entities[0]!.data.attributes[0]!.name).toBe('이름');
    });

    test('postgresql: the notices say CREATE MATERIALIZED VIEW and CREATE FOREIGN TABLE', () => {
      const text =
        'CREATE TABLE t (a int); CREATE MATERIALIZED VIEW m AS SELECT 1; CREATE FOREIGN TABLE f (a int) SERVER s;';
      expect(importDdl(text, pg).issues.map((i) => i.message)).toEqual([
        'CREATE MATERIALIZED VIEW is not imported',
        'CREATE FOREIGN TABLE is not imported',
      ]);
    });

    test('mysql: CREATE TABLE t2 (LIKE t1) is CREATE TABLE … LIKE', () => {
      const text = 'CREATE TABLE t1 (a int); CREATE TABLE t2 (LIKE t1);';
      const result = importDdl(text, my);
      expect(result.issues).toEqual([
        warning(
          'unsupported-statement',
          text,
          'CREATE',
          'CREATE TABLE … LIKE is not imported',
          2,
        ),
      ]);
      expect(ids(result)).toEqual(['t1']);
    });

    describe('쓸 수 없는 글자의 범위', () => {
      test("mysql: INSERT … _binary '\\0A' is ignored without an issue", () => {
        const result = importDdl(
          "CREATE TABLE t (a int, b blob); INSERT INTO t VALUES (1,_binary '\\0A');",
          my,
        );
        expect(result.issues).toEqual([]);
        expect(result.counts.statements.ignored).toBe(1);
      });

      test("mysql: CHECK (a <> '\\0') keeps the table with constraint-ignored only", () => {
        const result = importDdl(
          "CREATE TABLE t (a int, CHECK (a <> '\\0'));",
          my,
        );
        expect(codes(result)).toEqual(['constraint-ignored']);
        expect(ids(result)).toEqual(['t']);
      });

      test.each([
        "CREATE TABLE t (a varchar(3) DEFAULT 'a\\0b');",
        "CREATE TABLE t (a varchar(3) COMMENT 'a\\0b');",
      ])('mysql: %s refuses only that statement, at the literal', (bad) => {
        const text = `CREATE TABLE u (x int); ${bad}`;
        const result = importDdl(text, my);
        expect(result.issues).toEqual([
          warning(
            'unparsed-statement',
            text,
            "'a",
            'CREATE TABLE: a character that cannot be stored',
          ),
        ]);
        expect(ids(result)).toEqual(['u']);
      });

      test('postgresql: U+0000 in a quoted name refuses the statement', () => {
        const text = 'CREATE TABLE u (x int); CREATE TABLE "a\u0000b" (x int);';
        expect(importDdl(text, pg).issues).toEqual([
          warning(
            'unparsed-statement',
            text,
            '"a',
            'CREATE TABLE: a character that cannot be stored',
          ),
        ]);
      });

      test.each(both)('%s: the exported model has no unencodable-text', (d) => {
        const result = importDdl(
          d === my
            ? "CREATE TABLE t (a int, CHECK (a <> '\\0')); INSERT INTO t VALUES (_binary '\\0');"
            : "CREATE TABLE t (a int, CHECK (a <> E'\\\\0'));",
          d,
        );
        const exported = exportDdl(result.model!, ddlDialects[d]);
        expect(exported.issues.map((i) => i.code)).not.toContain(
          'unencodable-text',
        );
        expect(exported.text).not.toBe('');
      });
    });

    test.each(both)('%s: the five marks of unsupported-alter', (d) => {
      const text =
        'CREATE TABLE t (a int, c int); ALTER TABLE t DROP COLUMN c, RENAME TO u, CHANGE a b int, DROP c, ALTER COLUMN a TYPE int;';
      expect(importDdl(text, d).issues.map((i) => i.message)).toEqual([
        'ALTER TABLE "t": DROP COLUMN is not imported',
        'ALTER TABLE "t": RENAME TO is not imported',
        'ALTER TABLE "t": CHANGE is not imported',
        'ALTER TABLE "t": DROP is not imported',
        'ALTER TABLE "t": ALTER COLUMN is not imported',
      ]);
    });

    test.each(both)(
      '%s: 1,000 texts of random bytes do not throw, and a model passes validateModel',
      (d) => {
        let state = 20261201;
        const random = () => {
          state = (state + 0x6d2b79f5) | 0;
          let t = Math.imul(state ^ (state >>> 15), 1 | state);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const decoder = new TextDecoder();
        const head = new TextEncoder().encode('CREATE TABLE t (a int, ');
        let models = 0;
        for (let k = 0; k < 1000; k += 1) {
          const bytes = new Uint8Array(1 + Math.floor(random() * 120));
          for (let i = 0; i < bytes.length; i += 1) {
            bytes[i] = Math.floor(random() * 256);
          }
          // Half start like a table, so some reach the model.
          const text =
            k % 2 === 0
              ? decoder.decode(bytes)
              : decoder.decode(head) + decoder.decode(bytes);
          const result = importDdl(text, d);
          if (result.model) {
            models += 1;
            expect(
              validateModel(result.model).filter((i) => i.severity === 'error'),
            ).toEqual([]);
          }
        }
        expect(models).toBeGreaterThan(0);
      },
    );

    test.each(both)(
      '%s: 100,000 nested brackets and 100,000 CASEs do not throw',
      (d) => {
        const n = 100_000;
        const deep = `CREATE TABLE t (a int DEFAULT ${'('.repeat(n)}1${')'.repeat(n)});`;
        expect(() => importDdl(deep, d)).not.toThrow();
        expect(() =>
          importDdl(`CREATE TABLE t (a int DEFAULT ${'('.repeat(n)});`, d),
        ).not.toThrow();
        const cases = `CREATE TABLE t (a int DEFAULT ${'CASE WHEN 1 THEN '.repeat(n)}1${' END'.repeat(n)});`;
        expect(() => importDdl(cases, d)).not.toThrow();
        const open = `CREATE TABLE t (a int DEFAULT ${'CASE WHEN 1 THEN '.repeat(n)}1);`;
        expect(codes(importDdl(open, d))).toEqual(
          ['unparsed-statement', 'no-tables'].sort(),
        );
      },
    );
  });

  describe('FR-12의 표', () => {
    test.each(both)(
      '%s: an empty text and one of spaces and comments: no-tables, statements 0',
      (d) => {
        for (const text of ['', ' \n\t-- c\n/* x */ ']) {
          const result = importDdl(text, d);
          expect(result.issues).toEqual([NO_TABLES]);
          expect(result.counts.statements).toEqual({
            imported: 0,
            ignored: 0,
            unsupported: 0,
            unparsed: 0,
          });
        }
      },
    );

    test.each(both)('%s: a text that is not SQL', (d) => {
      const text = 'hello world; 1 2 3;';
      expect(importDdl(text, d).issues).toEqual([
        NO_TABLES,
        warning(
          'unparsed-statement',
          text,
          'hello',
          'statement: not a statement the import reads',
        ),
        warning(
          'unparsed-statement',
          text,
          '1',
          'statement: not a statement the import reads',
        ),
      ]);
    });

    test('200,000 statements not read are 200,000 issues', () => {
      const result = importDdl(
        `CREATE TABLE t (a int);${'x;'.repeat(200_000)}`,
        my,
      );
      expect(result.issues).toHaveLength(200_000);
      expect(result.issues.at(-1)).toEqual({
        code: 'unparsed-statement',
        severity: 'warning',
        line: 1,
        column: 23 + 2 * 199_999 + 1,
        message: 'statement: not a statement the import reads',
      });
    });

    test.each(both)('%s: a byte order mark and CRLF', (d) => {
      // Also: statements.test.ts, "%s: the byte order mark is removed before places are counted".
      const result = importDdl(
        '﻿hello;\r\nCREATE TABLE t (a int);\r\n  bad;',
        d,
      );
      expect(result.issues.map((i) => [i.line, i.column])).toEqual([
        [1, 1],
        [3, 3],
      ]);
    });

    test.each(both)('%s: a last statement without ;', (d) => {
      expect(ids(importDdl('CREATE TABLE t (a int)', d))).toEqual(['t']);
    });

    test.each(both)(
      '%s: an unclosed quote or comment ends the text, the tables before stay',
      (d) => {
        for (const tail of ["'oops", '/* oops']) {
          const result = importDdl(
            `CREATE TABLE a (x int); CREATE TABLE b (y int) ${tail}; CREATE TABLE c (z int);`,
            d,
          );
          expect(ids(result)).toEqual(['a']);
          expect(codes(result)).toEqual(['unparsed-statement']);
        }
        expect(codes(importDdl("CREATE TABLE b (y int) 'oops", d))).toEqual([
          'no-tables',
          'unparsed-statement',
        ]);
      },
    );

    test.each([
      [pg, 'CREATE TABLE;', 'CREATE TABLE: unexpected end of statement'],
      [pg, 'CREATE TABLE y ();', 'CREATE TABLE: unexpected ")"'],
      [
        my,
        'CREATE TABLE y (a int DEFAULT ());',
        'CREATE TABLE: unexpected ")"',
      ],
      [
        pg,
        'CREATE TABLE y ("" int);',
        'CREATE TABLE: an empty quoted identifier',
      ],
    ] as const)(
      '%s: %s is unparsed-statement, the rest stays',
      (d, bad, message) => {
        const result = importDdl(
          `CREATE TABLE a (x int); ${bad} CREATE TABLE c (z int);`,
          d,
        );
        expect(ids(result)).toEqual(['a', 'c']);
        expect(result.issues.map((i) => [i.code, i.message])).toEqual([
          ['unparsed-statement', message],
        ]);
      },
    );

    test.each([
      [pg, 'CREATE TABLE x;', 'CREATE TABLE without a column list'],
      [pg, 'CREATE TABLE x AS SELECT 1;', 'CREATE TABLE … AS'],
      [pg, 'CREATE TABLE x LIKE y;', 'CREATE TABLE … LIKE'],
      [
        pg,
        'CREATE TABLE x PARTITION OF y FOR VALUES IN (1);',
        'CREATE TABLE … PARTITION OF',
      ],
      [pg, 'CREATE TEMPORARY TABLE x (a int);', 'CREATE TEMPORARY TABLE'],
      [my, 'CREATE TEMPORARY TABLE x (a int);', 'CREATE TEMPORARY TABLE'],
    ] as const)(
      '%s: %s is unsupported-statement and no entity',
      (d, statement, mark) => {
        const result = importDdl(`CREATE TABLE a (z int); ${statement}`, d);
        expect(result.issues.map((i) => [i.code, i.message])).toEqual([
          ['unsupported-statement', `${mark} is not imported`],
        ]);
        expect(ids(result)).toEqual(['a']);
      },
    );

    test('postgresql: views, triggers, functions, types and domains are one notice each; ; inside a body does not split', () => {
      const text = [
        'CREATE TABLE t (a int);',
        'CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; SELECT 2; $$ LANGUAGE sql;',
        "CREATE FUNCTION g() RETURNS int AS $body$ SELECT ';'; $body$ LANGUAGE sql;",
        'CREATE VIEW v AS SELECT 1;',
        'CREATE TRIGGER tr AFTER INSERT ON t FOR EACH ROW EXECUTE FUNCTION f();',
        "CREATE TYPE e AS ENUM ('a', 'b');",
        'CREATE DOMAIN d AS int;',
      ].join('\n');
      const result = importDdl(text, pg);
      expect(codes(result)).toEqual(Array(6).fill('unsupported-statement'));
      expect(result.counts.statements.unsupported).toBe(6);
    });

    // Also: statements.test.ts, "mysql: ; inside a DELIMITER block does not split the statement".
    test('mysql: a procedure inside DELIMITER ;; is one notice', () => {
      const text = [
        'CREATE TABLE t (a int);',
        'DELIMITER ;;',
        'CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END ;;',
        'DELIMITER ;',
        'CREATE TABLE u (b int);',
      ].join('\n');
      const result = importDdl(text, my);
      expect(codes(result)).toEqual(['unsupported-statement']);
      expect(ids(result)).toEqual(['t', 'u']);
    });

    test('postgresql: INSERT, COPY data, SET, GRANT and psql meta commands are skipped silently', () => {
      const text = [
        "INSERT INTO t VALUES (1, 'a;b''c');",
        'COPY t (a) FROM stdin;',
        'x;y',
        '\\.',
        'SET x = 1;',
        'GRANT ALL ON t TO u;',
        '\\connect db',
        'CREATE TABLE t (a int);',
      ].join('\n');
      const result = importDdl(text, pg);
      expect(result.issues).toEqual([]);
      expect(ids(result)).toEqual(['t']);
    });

    test('postgresql: the same table twice; Customer and "Customer" are two', () => {
      // Also: tables.test.ts, "postgresql: Customer folds and \"Customer\" stays; ordered by table name".
      const result = importDdl(
        'CREATE TABLE Customer (a int); CREATE TABLE "Customer" (a int); CREATE TABLE customer (b int);',
        pg,
      );
      expect(codes(result)).toEqual(['duplicate-table']);
      expect(
        result.model!.entities.map((e) => [e.data.id, e.data.physical!.name]),
      ).toEqual([
        ['customer', 'Customer'],
        ['customer_2', 'customer'],
      ]);
    });

    // Also: tables.test.ts, "mysql: con and CON are the same table; the message has the first spelling (D-06)".
    test('mysql: con and CON are one table', () => {
      expect(
        codes(
          importDdl('CREATE TABLE con (a int); CREATE TABLE CON (a int);', my),
        ),
      ).toEqual(['duplicate-table']);
    });

    test.each(both)(
      '%s: DROP TABLE then CREATE again keeps the later one',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int); DROP TABLE t; CREATE TABLE t (b int);',
          d,
        );
        expect(result.issues).toEqual([]);
        expect(
          result.model!.entities[0]!.data.attributes.map((a) => a.id),
        ).toEqual(['b']);
      },
    );

    test.each(both)(
      '%s: foreign keys to missing tables, columns or non-keys make no relationship and keep the columns',
      (d) => {
        const result = importDdl(
          'CREATE TABLE p (id int PRIMARY KEY, n int); CREATE TABLE c (x int, y int, FOREIGN KEY (x) REFERENCES nope (id), FOREIGN KEY (y) REFERENCES p (n), FOREIGN KEY (x, y) REFERENCES p (id));',
          d,
        );
        expect(codes(result)).toEqual([
          'foreign-key-unknown-table',
          'foreign-key-no-key',
          'foreign-key-invalid',
        ]);
        expect(result.counts.relationships).toBe(0);
        expect(
          result.model!.entities[0]!.data.attributes.map((a) => a.id),
        ).toEqual(['x', 'y']);
      },
    );

    test.each(both)('%s: a self-referencing foreign key is rolenamed', (d) => {
      const result = importDdl(
        'CREATE TABLE n (id int PRIMARY KEY, up int, FOREIGN KEY (up) REFERENCES n (id));',
        d,
      );
      expect(result.counts.relationships).toBe(1);
      expect(result.model!.entities[0]!.data.attributes[1]!.rolenamed).toBe(
        true,
      );
    });

    test.each(both)(
      '%s: two tables that reference each other: two identifying relationships',
      (d) => {
        const result = importDdl(
          'CREATE TABLE a (id int PRIMARY KEY); CREATE TABLE b (id int PRIMARY KEY); ALTER TABLE a ADD FOREIGN KEY (id) REFERENCES b (id); ALTER TABLE b ADD FOREIGN KEY (id) REFERENCES a (id);',
          d,
        );
        expect(result.model!.relationships.map((r) => r.data.kind)).toEqual([
          'identifying',
          'identifying',
        ]);
        expect(validateModel(result.model!)).toEqual([]);
      },
    );

    test.each(both)(
      '%s: a column in two foreign keys has two migratedFrom',
      (d) => {
        const result = importDdl(
          'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE q (id int PRIMARY KEY); CREATE TABLE c (x int, FOREIGN KEY (x) REFERENCES p (id), FOREIGN KEY (x) REFERENCES q (id));',
          d,
        );
        const c = result.model!.entities.find((e) => e.data.id === 'c')!;
        expect(c.data.attributes[0]!.migratedFrom).toHaveLength(2);
      },
    );

    test('postgresql: a foreign key of another type', () => {
      const result = importDdl(
        'CREATE TABLE p (id varchar(10) PRIMARY KEY); CREATE TABLE c (pid varchar(20) REFERENCES p (id));',
        pg,
      );
      expect(codes(result)).toEqual(['foreign-key-type']);
      const p = result.model!.entities.find((e) => e.data.id === 'p')!;
      const c = result.model!.entities.find((e) => e.data.id === 'c')!;
      expect(c.data.attributes[0]!.type).toEqual(p.data.attributes[0]!.type);
      expect(c.data.attributes[0]!.physical!.types).toEqual({
        postgresql: 'varchar(20)',
      });
    });

    test.each(both)(
      '%s: other ALTER TABLE forms warn per action and the read actions apply',
      (d) => {
        const result = importDdl(
          d === pg
            ? 'CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN b int, DROP COLUMN a, RENAME TO u; ALTER TABLE t ATTACH PARTITION p FOR VALUES IN (1);'
            : 'CREATE TABLE t (a int); ALTER TABLE t ADD COLUMN b int, DROP COLUMN a, CHANGE a c int, RENAME TO u;',
          d,
        );
        expect(new Set(codes(result))).toEqual(new Set(['unsupported-alter']));
        expect(result.issues).toHaveLength(d === pg ? 3 : 3);
        expect(
          result.model!.entities[0]!.data.attributes.map((a) => a.id),
        ).toEqual(['a', 'b']);
      },
    );

    test.each([
      [pg, 'ALTER TABLE t OWNER TO x;'],
      [my, 'ALTER TABLE t ENGINE=InnoDB;'],
      [my, '/*!40000 ALTER TABLE t DISABLE KEYS */;'],
    ] as const)('%s: %s is silent', (d, statement) => {
      expect(
        importDdl(`CREATE TABLE t (a int); ${statement}`, d).issues,
      ).toEqual([]);
    });

    test('mysql: ADD PRIMARY KEY, ADD KEY and MODIFY … AUTO_INCREMENT', () => {
      const result = importDdl(
        'CREATE TABLE t (id int NOT NULL, x int); ALTER TABLE t ADD PRIMARY KEY (id), ADD KEY k (x); ALTER TABLE t MODIFY id bigint NOT NULL AUTO_INCREMENT;',
        my,
      );
      expect(result.issues).toEqual([]);
      const t = result.model!.entities[0]!.data;
      expect(t.keys!.map((k) => k.kind)).toEqual(['primary', 'inversion']);
      expect(t.attributes[0]!.physical!.types).toEqual({
        mysql: 'bigint AUTO_INCREMENT',
      });
    });

    test.each(both)(
      '%s: quoted names with Hangul, spaces and symbols, and reserved words',
      (d) => {
        const q = d === pg ? '"' : '`';
        const result = importDdl(
          `CREATE TABLE ${q}주문 목록${q} (${q}a b${q} int, ${q}A-B${q} int, ${q}___${q} int, ${q}default${q} int, ${q}order${q} int);`,
          d,
        );
        const t = result.model!.entities[0]!.data;
        expect(t.physical!.name).toBe('주문 목록');
        expect(t.attributes.map((a) => [a.id, a.physical!.name])).toEqual([
          ['a_b', 'a b'],
          ['a_b_2', 'A-B'],
          ['attribute', '___'],
          ['default', 'default'],
          ['order', 'order'],
        ]);
      },
    );

    // Also: tables.test.ts, "%s: con is con_2, its column con is con (FR-12)".
    test.each(both)('%s: a table con is con_2, a column con is con', (d) => {
      const result = importDdl('CREATE TABLE con (con int);', d);
      expect(ids(result)).toEqual(['con_2']);
      expect(result.model!.entities[0]!.data.attributes[0]!.id).toBe('con');
    });

    test('postgresql: unknown types are raw and export as written', () => {
      const types = [
        'geometry(Point,4326)',
        'interval year to month',
        '"char"',
        'int[]',
      ];
      const result = importDdl(
        `CREATE TABLE t (${types.map((t, k) => `c${k} ${t}`).join(', ')});`,
        pg,
      );
      const attributes = result.model!.entities[0]!.data.attributes;
      for (const [k, type] of types.entries()) {
        expect(attributes[k]!.type).toBeUndefined();
        expect(attributes[k]!.physical!.types).toEqual({ postgresql: type });
      }
      const text = exportDdl(result.model!, ddlDialects.postgresql).text;
      for (const type of types) expect(text).toContain(type);
    });

    test("postgresql: E'\\x41', E'\\101', E'\\u0041' are A; what cannot be read is an expression or refuses the comment", () => {
      const ok = importDdl(
        "CREATE TABLE t (a text DEFAULT E'\\x41', b text DEFAULT E'\\101', c text DEFAULT E'\\u0041', d text DEFAULT E'\\xEA');",
        pg,
      );
      expect(ok.issues).toEqual([]);
      expect(
        ok.model!.entities[0]!.data.attributes.map((a) => a.default),
      ).toEqual(['A', 'A', 'A', { expression: "E'\\xEA'" }]);
      const text = "CREATE TABLE t (a int); COMMENT ON TABLE t IS E'\\u00';";
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unparsed-statement',
          text,
          "E'",
          'COMMENT ON: an escape that cannot be read',
        ),
      ]);
    });

    test.each(["SET search_path = E'\\xEA';", "SET search_path = 'a' 'b';"])(
      // Also: statements.test.ts, "postgresql: SET search_path = E'\\xEA' is not read; the table goes to the schema before".
      'postgresql: %s is not read and the schema list stays',
      (set) => {
        const result = importDdl(
          `SET search_path = s1; ${set} CREATE TABLE t (a int);`,
          pg,
        );
        expect(codes(result)).toEqual(['unparsed-statement']);
        expect(result.model!.entities[0]!.data.physical!.schema).toBe('s1');
      },
    );

    test.each([
      [my, "CREATE TABLE t (a int COMMENT 'a' 'b');"],
      [pg, "CREATE TABLE t (a int); COMMENT ON TABLE t IS 'a'\n'b';"],
    ] as const)('%s: a comment of joined literals is not read', (d, text) => {
      expect(codes(importDdl(`CREATE TABLE u (x int); ${text}`, d))).toEqual([
        'unparsed-statement',
      ]);
    });

    test('postgresql: COMMENT ON TABLE t IS $$text$$', () => {
      const result = importDdl(
        "CREATE TABLE t (a int); COMMENT ON TABLE t IS $$it's$$;",
        pg,
      );
      expect(result.model!.entities[0]!.data.name).toBe("it's");
    });

    // Also: types.test.ts, "n integer DEFAULT nextval('sq') keeps its type and warns".
    test('postgresql: a nullable nextval default without OWNED BY stays an expression with a warning', () => {
      const result = importDdl(
        "CREATE TABLE t (n integer DEFAULT nextval('sq'));",
        pg,
      );
      expect(codes(result)).toEqual(['sequence-not-imported']);
      const n = result.model!.entities[0]!.data.attributes[0]!;
      expect(n.default).toEqual({ expression: "nextval('sq')" });
      expect(n.physical?.types).toBeUndefined();
    });

    test.each([
      [pg, 'id serial'],
      [pg, 'id int GENERATED ALWAYS AS IDENTITY'],
      [my, 'id int AUTO_INCREMENT UNIQUE'],
    ] as const)('%s: %s not in a primary key is NOT NULL', (d, column) => {
      const result = importDdl(`CREATE TABLE t (${column});`, d);
      expect(result.model!.entities[0]!.data.attributes[0]!.nullable).toBe(
        false,
      );
    });

    test.each([
      ['CREATE TABLE t (x int NOT NULL foo);', 'foo'],
      ['CREATE TABLE t (x int DEFAULT CASE WHEN 1 THEN 2);', 'CASE'],
      ['CREATE TABLE t (x int DEFAULT 0 IS NOT NULL);', 'IS'],
      ['CREATE TABLE t (x int DEFAULT 1 + NOT NULL);', '+'],
    ])('postgresql: %s is not read, at %s', (bad, marker) => {
      const text = `CREATE TABLE u (y int); ${bad}`;
      const issue = importDdl(text, pg).issues[0]!;
      expect([issue.code, issue.line, issue.column]).toEqual([
        'unparsed-statement',
        ...Object.values(at(text, marker)),
      ]);
    });

    // Also: types.test.ts, "mysql: an FK to the key a SERIAL holds is a relationship to that key".
    test('mysql: id SERIAL and a foreign key to it', () => {
      const result = importDdl(
        'CREATE TABLE p (id SERIAL); CREATE TABLE c (pid bigint unsigned, FOREIGN KEY (pid) REFERENCES p (id));',
        my,
      );
      expect(result.issues).toEqual([]);
      const p = result.model!.entities.find((e) => e.data.id === 'p')!.data;
      expect(p.attributes[0]!.physical!.types).toEqual({
        mysql: 'bigint unsigned AUTO_INCREMENT',
      });
      expect(p.attributes[0]!.nullable).toBe(false);
      expect(p.keys).toEqual([
        {
          id: 'id',
          kind: 'alternate',
          attributes: ['id'],
          physical: { name: 'id' },
        },
      ]);
      expect(result.counts.relationships).toBe(1);
    });

    test.each([
      'CREATE TABLE t (id SERIAL PRIMARY KEY);',
      'CREATE TABLE t (id SERIAL); ALTER TABLE t MODIFY id SERIAL; ALTER TABLE t MODIFY id SERIAL;',
    ])('mysql: %s gives the column one key and exports', (text) => {
      const result = importDdl(text, my);
      expect(result.model!.entities[0]!.data.keys).toHaveLength(1);
      expect(exportDdl(result.model!, ddlDialects.mysql).text).not.toBe('');
    });

    test('mysql: FOREIGN KEY idx (a) is an unnamed relationship and idx is dropped', () => {
      const result = importDdl(
        'CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c (a int, FOREIGN KEY idx (a) REFERENCES p (id));',
        my,
      );
      expect(result.issues).toEqual([]);
      expect(result.model!.relationships[0]!.data.physical).toBeUndefined();
      const c = result.model!.entities.find((e) => e.data.id === 'c')!.data;
      expect(c.keys).toBeUndefined();
    });

    test('a text over the limit is input-too-large', () => {
      expect(codes(importDdl('x'.repeat(67_108_865), my))).toEqual([
        'input-too-large',
      ]);
    });

    test.each([
      [pg, 'id int GENERATED BY DEFAULT AS IDENTITY (START WITH 5)'],
      [pg, 's text STORAGE DEFAULT'],
      [my, 'c int COLUMN_FORMAT DEFAULT'],
    ] as const)('%s: %s is in the type text, no default', (d, column) => {
      const result = importDdl(`CREATE TABLE t (${column});`, d);
      const attribute = result.model!.entities[0]!.data.attributes[0]!;
      expect(attribute.default).toBeUndefined();
      expect(attribute.physical!.types![d]).toBe(
        column.slice(column.indexOf(' ') + 1),
      );
    });

    test.each([
      [pg, 'CREATE TABLE t (id int GENERATED BY DEFAULT);'],
      [my, 'CREATE TABLE t (id int SERIAL DEFAULT VALUE);'],
    ] as const)('%s: %s is not read', (d, text) => {
      expect(codes(importDdl(`CREATE TABLE u (x int); ${text}`, d))).toEqual([
        'unparsed-statement',
      ]);
    });

    test.each([
      [pg, 'exclude integer', 'EXCLUDE USING gist (a WITH =)'],
      [pg, 'exclude integer', 'EXCLUDE (a WITH =)'],
      [my, 'exclude int', undefined],
    ] as const)('%s: a column %s is a column', (d, column, constraint) => {
      const result = importDdl(
        `CREATE TABLE t (a int, ${column}${constraint ? `, ${constraint}` : ''});`,
        d,
      );
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.id),
      ).toEqual(['a', 'exclude']);
      expect(codes(result)).toEqual(constraint ? ['constraint-ignored'] : []);
    });

    test('mysql: CONSTRAINT c UNIQUE KEY i (a) is named i, CONSTRAINT c UNIQUE (a) is c', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, CONSTRAINT c UNIQUE KEY i (a), CONSTRAINT d UNIQUE (b));',
        my,
      );
      expect(
        result.model!.entities[0]!.data.keys!.map((k) => k.physical?.name),
      ).toEqual(['i', 'd']);
    });

    test.each(['public.t.id', 'db.public.t.id'])(
      'postgresql: OWNED BY %s is the column id of public.t',
      (owner) => {
        const result = importDdl(
          `CREATE TABLE public.t (id integer NOT NULL DEFAULT nextval('public.s'::regclass)); ALTER SEQUENCE public.s OWNED BY ${owner};`,
          pg,
        );
        expect(result.issues).toEqual([]);
        expect(
          result.model!.entities[0]!.data.attributes[0]!.physical!.types,
        ).toEqual({ postgresql: 'serial' });
      },
    );

    test.each(both)("%s: defaults -0, '0' and 00000001.50", (d) => {
      const result = importDdl(
        "CREATE TABLE t (a numeric DEFAULT -0, b int DEFAULT '0', c numeric(12,4) DEFAULT 00000001.50);",
        d,
      );
      expect(
        result.model!.entities[0]!.data.attributes.map((a) => a.default),
      ).toEqual([0, 0, 1.5]);
      expect(
        Object.is(result.model!.entities[0]!.data.attributes[0]!.default, 0),
      ).toBe(true);
      const boolean = importDdl(
        "CREATE TABLE t (b tinyint(1) DEFAULT '0');",
        my,
      );
      expect(boolean.model!.entities[0]!.data.attributes[0]!.default).toBe(
        false,
      );
    });

    test('mysql: a text dumped with ANSI_QUOTES is not read', () => {
      expect(codes(importDdl('CREATE TABLE "t" (a int);', my))).toEqual([
        'no-tables',
        'unparsed-statement',
      ]);
    });

    test('a file not in UTF-8 is still a text to importDdl', () => {
      const text = new TextDecoder('latin1').decode(
        new Uint8Array([
          ...new TextEncoder().encode('CREATE TABLE t (a int);'),
          0xff,
        ]),
      );
      expect(() => importDdl(text, my)).not.toThrow();
    });

    test('the same text gives the same files', () => {
      const text = 'CREATE TABLE t (a int PRIMARY KEY);';
      expect(serializeModel(importDdl(text, pg).model!)).toEqual(
        serializeModel(importDdl(text, pg).model!),
      );
    });
  });
});

describe('문제와 낯선 입력: 최종 리뷰', () => {
  const STORED = 'a character that cannot be stored';

  test.each(both)(
    '%s: an unquoted table name with a lone surrogate refuses the statement at 1:14 (FR-02, decision 50)',
    (d) => {
      const text = 'CREATE TABLE \uD800 (id int);';
      const result = importDdl(text, d);
      expect(result.model).toBeUndefined();
      expect(result.issues).toEqual([
        NO_TABLES,
        {
          code: 'unparsed-statement',
          severity: 'warning',
          line: 1,
          column: 14,
          message: `CREATE TABLE: ${STORED}`,
        },
      ]);
    },
  );

  test.each(
    both.flatMap((d) =>
      [
        ['CREATE TABLE t (\uDC00 int);', '\uDC00', 'CREATE TABLE'],
        ['CREATE TABLE s\uDBFF.t (a int);', 's\uDBFF', 'CREATE TABLE'],
        [
          'CREATE TABLE t (a int, UNIQUE (a\uD800));',
          'a\uD800',
          'CREATE TABLE',
        ],
        ['ALTER TABLE u ADD a\uD800b int;', 'a\uD800b', 'ALTER TABLE'],
      ].map(([bad, marker, kind]) => [d, bad!, marker!, kind!] as const),
    ),
  )(
    '%s: an unquoted name with a lone surrogate in %j refuses only that statement',
    (d, bad, marker, kind) => {
      const text = `CREATE TABLE u (x int); ${bad}`;
      const result = importDdl(text, d);
      expect(result.issues).toEqual([
        warning('unparsed-statement', text, marker, `${kind}: ${STORED}`),
      ]);
      expect(ids(result)).toEqual(['u']);
    },
  );

  test.each(both)(
    '%s: a name with a whole surrogate pair is stored (decision 50)',
    (d) => {
      const result = importDdl('CREATE TABLE t\u{1F600} (a int);', d);
      expect(result.issues).toEqual([]);
      expect(result.model!.entities).toHaveLength(1);
    },
  );

  test.each(both)(
    '%s: a column with 130,000 UNIQUE does not throw (FR-01)',
    (d) => {
      const n = 130_000;
      const result = importDdl(
        `CREATE TABLE t (a int${' UNIQUE'.repeat(n)});`,
        d,
        { subjectAreas: false },
      );
      expect(result.model).toBeDefined();
      expect(result.counts.entities).toBe(1);
    },
  );
});
