import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { importDdl } from '../ddl-import/import.js';
import { loadModel } from '../model/load.js';
import type { ReadonlyModel } from '../model/types.js';
import { DDL_SAMPLES } from '../testing/ddl-import/samples.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { exampleFileSystem } from '../testing/example.js';
import { validateModel } from '../validate/index.js';
import { exportDbml } from './export.js';
import { importDbml } from './import.js';

type Dialect = 'mysql' | 'postgresql';
const both: Dialect[] = ['postgresql', 'mysql'];

const ddlOf = (model: ReadonlyModel, dialect: Dialect) =>
  exportDdl(model, ddlDialects[dialect]).text;

/** The physical structure is the DDL: the same bytes before and after the DBML. */
function goesRound(model: ReadonlyModel, dialect: Dialect) {
  const before = ddlOf(model, dialect);
  expect(before).not.toBe('');
  const dbml = exportDbml(model, dialect);
  const back = importDbml(dbml.text, {
    modelId: model.manifest!.data.id,
  });
  expect(back.issues.filter(({ severity }) => severity === 'error')).toEqual(
    [],
  );
  expect(back.dialect).toBe(dialect);
  expect(ddlOf(back.model!, dialect)).toBe(before);
  return { dbml, back };
}

const read = (text: string, dialect: Dialect = 'postgresql') => {
  const result = importDbml(text, { dialect, modelId: 'm' });
  return {
    ...result,
    ddl: result.model === undefined ? '' : ddlOf(result.model, dialect),
    codes: result.issues.map(({ code }) => code),
  };
};

describe('DBML 왕복 (F15)', () => {
  test.each(both)('the example in %s: the same DDL, no issue', async (d) => {
    const { model } = await loadModel(exampleFileSystem(), '');
    const { dbml, back } = goesRound(model, d);
    expect(dbml.issues).toEqual([]);
    expect(back.issues).toEqual([]);
    expect(validateModel(back.model!)).toEqual([]);
  });

  test.each(both)('363 tables in %s', (dialect) => {
    const schema = syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES);
    const { model } = importDdl(syntheticDdl(schema, dialect), dialect);
    expect(goesRound(model!, dialect).back.counts.entities).toBe(363);
  });

  test('every sample of the DDL import that exports', () => {
    let gone = 0;
    for (const { dialect, text } of DDL_SAMPLES) {
      const { model } = importDdl(text, dialect);
      if (model === undefined || ddlOf(model, dialect) === '') continue;
      goesRound(model, dialect);
      gone += 1;
    }
    expect(gone).toBe(DDL_SAMPLES.length);
  });

  test('names and texts DBML must quote', () => {
    const sql = `CREATE TABLE "my s"."한 글" (id bigserial PRIMARY KEY, "a""b\\c" double precision DEFAULT 1.5,
      t text DEFAULT 'it''s \\ "x" // no', e timestamptz DEFAULT now(), b boolean DEFAULT true, n int DEFAULT -3);
      COMMENT ON COLUMN "my s"."한 글".t IS 'line1
line2 ''q''';
      CREATE TABLE c (a int, b bigint, PRIMARY KEY (a, b));
      CREATE TABLE d (x int, y bigint, FOREIGN KEY (x, y) REFERENCES c (a, b) ON DELETE SET NULL);`;
    const { dbml } = goesRound(
      importDdl(sql, 'postgresql').model!,
      'postgresql',
    );
    expect(dbml.text).toContain(
      'Ref d_c_d: d.(x, y) > c.(a, b) [delete: set null]',
    );
  });

  test('a foreign key to a linked schema is a comment: DBML has no table for it', () => {
    const { model } = importDdl(
      'CREATE TABLE o.p (id int PRIMARY KEY); CREATE TABLE s.c (id int PRIMARY KEY, p int REFERENCES o.p (id));',
      'postgresql',
    );
    model!.manifest!.data.schemas = [
      { name: 'o', role: 'linked' },
      { name: 's' },
    ];
    const { text } = exportDbml(model!, 'postgresql');
    expect(text).not.toContain('Table o.p');
    expect(text).toMatch(/^\/\/ Ref .* > o\.p\.id/m);
    // It cannot come back, and the import says so.
    expect(importDbml(text).issues).toEqual([
      expect.objectContaining({
        code: 'unsupported-dbml',
        line: text.split('\n').findIndex((l) => l.startsWith('// Ref')) + 1,
      }),
    ]);
  });
});

describe('DBML 가져오기 (F15)', () => {
  test('what people write: aliases, short settings, inline and turned references, enums', () => {
    const { model, issues, dialect } = importDbml(
      `Project p { database_type: 'MySQL'\n Note: 'x' }
Table users as U [headercolor: #3498db] {
  id int [pk, increment]
  email varchar(100) [unique, not null, note: '이메일']
  status job_status [default: 'new']
  Note { '''
    회원
  ''' }
}
/* posts */
Table posts {
  id int pk
  user_id int [ref: > U.id]
  editor int
  indexes { (user_id, editor) [name: 'ix_p'] }
}
Table profiles { id int [pk, ref: - users.id] }
Enum job_status { new [note: 'n']
  "in progress" }
Ref: users.id < posts.editor [delete: cascade]
`,
      { modelId: 'm' },
    );
    expect(dialect).toBe('mysql');
    expect(issues).toEqual([]);
    expect(model!.entities.map(({ data }) => data.name)).toEqual([
      'posts',
      'profiles',
      '회원',
    ]);
    expect(model!.relationships).toHaveLength(3);
  });

  test('the DDL of what people write', () => {
    const { ddl, codes } = read(
      `Table users as U {
  id int [pk, increment]
  status job_status [default: 'new']
}
Table posts {
  id int pk
  user_id int [ref: > U.id]
}
Table profiles { id int [pk, ref: - users.id] }
Enum job_status { new
  "it's" }
Ref: U.id < posts.id [delete: cascade]`,
      'mysql',
    );
    expect(codes).toEqual([]);
    expect(ddl).toContain('`id` int AUTO_INCREMENT NOT NULL');
    expect(ddl).toContain("enum('new','it''s')");
    expect(ddl).toMatch(
      /ALTER TABLE `profiles`\n.*FOREIGN KEY \(`id`\)\n {2}REFERENCES `users`/,
    );
    expect(ddl).toMatch(
      /ALTER TABLE `posts`\n.*FOREIGN KEY \(`user_id`\)\n {2}REFERENCES `users`/,
    );
    expect(ddl).toContain('ON DELETE CASCADE');
  });

  test('a line it cannot read is told at its place and the rest is read', () => {
    const { model, issues } = read(
      'Table a {\n  id int [pk]\n  ???\n  b int\n}\nTableGroup g {\n  a\n}\nwhat is this\nTable c { id int }\n',
    );
    expect(model!.entities.map(({ data }) => data.attributes.length)).toEqual([
      2, 1,
    ]);
    expect(issues.map(({ code, line }) => [code, line])).toEqual([
      ['unparsed-dbml', 3],
      ['unsupported-dbml', 6],
      ['unparsed-dbml', 9],
    ]);
  });

  test("what the DDL import says is told at the DBML's place", () => {
    const { issues } = read(
      "Table a {\n  id int [pk]\n  x int [note: 'two\\nlines']\n}\n\nRef r: a.x > nowhere.id\n",
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'foreign-key-unknown-table',
        line: 6,
        column: 1,
      }),
    ]);
  });

  test('many to many, an expression index, an unknown setting and action are told', () => {
    const { codes, issues } = read(
      'Table a {\n id int [pk, check: `id > 0`]\n indexes {\n `lower(id)`\n }\n}\nTable b { id int [pk] }\nRef: a.id <> b.id\nRef: a.id > b.id [delete: explode]\n',
    );
    expect(codes).toEqual(Array(4).fill('unsupported-dbml'));
    expect(issues.map(({ line }) => line)).toEqual([2, 4, 8, 9]);
  });

  test('no DBMS said: read as PostgreSQL, and told; an enum has no type there', () => {
    const { issues, dialect } = importDbml(
      'Table a { id int [pk]\n s e }\nEnum e { x }',
    );
    expect(dialect).toBe('postgresql');
    expect(issues.map(({ code }) => code)).toEqual([
      'dialect-assumed',
      'enum-not-imported',
    ]);
  });

  test.each([
    '',
    'Table',
    'Table a {',
    "Table a { x 'open",
    'Table a { x int [',
    'Ref: a > b',
    '}}}}',
    'Table a { indexes { ( } }',
    'Table a [note: { x int }',
    '\\',
    '[[[[{{{{((((',
  ])('%j gives an error and no model, and does not throw', (text) => {
    const { model, issues } = read(text);
    expect(model).toBeUndefined();
    expect(issues.some(({ severity }) => severity === 'error')).toBe(true);
  });

  test('a quote that does not close costs its line, not the text', () => {
    const { model, issues } = read(
      "Table a { id int [pk] }\nTable b {\n  id int [pk]\n  x int [note: 'open]\n  y int\n}\nTable c { id int [note: 'open] }\nTable d { id int }\n",
    );
    expect(
      model!.entities.map(({ data }) => [data.id, data.attributes.length]),
    ).toEqual([
      ['a', 1],
      ['b', 2],
      ['d', 1],
    ]);
    expect(
      issues
        .filter(({ code }) => code === 'unparsed-dbml')
        .map(({ line, column }) => [line, column]),
    ).toEqual([
      [4, 16],
      [7, 25],
    ]);
  });

  test('`public.a` and `a` are one table, and `public.e` and `e` one enum', () => {
    const { model, codes, ddl } = read(
      'Table public.a { id int [pk]\n s public.e }\nTable b { id int [pk]\n a_id int [ref: > a.id] }\nTable c { id int [pk, ref: > public.b.id] }\nEnum e { x }',
      'mysql',
    );
    expect(codes).toEqual([]);
    expect(model!.relationships).toHaveLength(2);
    expect(ddl).toContain("enum('x')");
  });

  test('an index setting a model has no place for is told', () => {
    const { issues } = read(
      "Table a {\n id int [pk]\n x int\n indexes {\n x [type: hash]\n (id, x) [type: btree, name: 'ix']\n }\n}",
    );
    expect(issues.map(({ code, line }) => [code, line])).toEqual([
      ['unsupported-dbml', 5],
    ]);
  });

  test('the block ends though its last line has the quote left open', () => {
    const { model } = read(
      "Table a {\n id int [pk]\n x int [note: 'open] }\nTable b { id int [pk] }",
    );
    expect(model!.entities.map(({ data }) => data.id)).toEqual(['a', 'b']);
  });

  test('`a` and `public.a` both declared: one is told and left out', () => {
    const { model, codes } = read(
      'Table a { id int [pk] }\nTable public.a { other int [pk] }',
    );
    expect(model!.entities).toHaveLength(1);
    expect(codes).toEqual(['unparsed-dbml']);
  });

  test('a great many problems are told, not thrown', () => {
    const { issues } = importDbml(
      `Table a { id int [pk] }\n${"'\n".repeat(150_000)}`,
      { dialect: 'mysql' },
    );
    expect(issues.length).toBeGreaterThan(100_000);
  });

  test('a text cut anywhere never throws and gives a model that is valid', async () => {
    const { model } = await loadModel(exampleFileSystem(), '');
    const { text } = exportDbml(model, 'mysql');
    for (let end = 0; end < text.length; end += 97) {
      const cut = importDbml(text.slice(0, end), { dialect: 'mysql' });
      if (cut.model !== undefined) expect(validateModel(cut.model)).toEqual([]);
    }
  });
});
