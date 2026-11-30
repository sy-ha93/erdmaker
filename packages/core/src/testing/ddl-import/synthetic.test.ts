import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { importDdl } from '../../ddl-import/import.js';
import type { DdlImport, DdlImportDialect } from '../../ddl-import/types.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { exportDdl } from '../../ddl/export.js';
import { validateModel } from '../../validate/index.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  sequenceName,
  syntheticDdl,
  syntheticSchema,
  type SyntheticForeignKey,
  type SyntheticSchema,
  type SyntheticTable,
} from './synthetic.js';

/**
 * AC-14 (FR-14, appendix E): the conditions of appendix E, counted in the
 * schema's data (not in an import), the shape of the dump texts, and the
 * import of the four texts (two dialects, one and two schemas) pinned by
 * the SHA-256 of the text and the counts (plan decision 9).
 */

const both: DdlImportDialect[] = ['postgresql', 'mysql'];
const one = syntheticSchema(SYNTHETIC_SEED);
const two = syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES, 2);
const schemaOf = (schemas: 1 | 2): SyntheticSchema =>
  schemas === 1 ? one : two;

const texts = new Map<string, string>();
const textOf = (dialect: DdlImportDialect, schemas: 1 | 2): string => {
  const key = `${dialect}${schemas}`;
  let text = texts.get(key);
  if (text === undefined) {
    text = syntheticDdl(schemaOf(schemas), dialect);
    texts.set(key, text);
  }
  return text;
};

interface Reference {
  table: SyntheticTable;
  index: number;
  key: SyntheticForeignKey;
  parent: SyntheticTable;
}

const referencesOf = (schema: SyntheticSchema): Reference[] =>
  schema.tables.flatMap((table, index) =>
    table.foreignKeys.map((key) => ({
      table,
      index,
      key,
      parent: schema.tables[key.parent]!,
    })),
  );
const references = referencesOf(one);
const columnOf = (table: SyntheticTable, name: string) =>
  table.columns.find((c) => c.name === name)!;
const isIdentifying = ({ table, key }: Reference): boolean =>
  key.columns.every((c) => table.primaryKey.columns.includes(c));
const isNullable = ({ table, key }: Reference): boolean =>
  key.columns.some((c) => !columnOf(table, c).notNull);

/** How often `part` is in `text`. */
const occurrences = (text: string, part: string): number =>
  text.split(part).length - 1;

/** The lines of `text` that match `pattern`. */
const lines = (text: string, pattern: RegExp): string[] =>
  text.split('\n').filter((line) => pattern.test(line));

describe('대체 스키마', () => {
  describe('the schema (appendix E)', () => {
    test('has 363 tables of distinct names of two to four tokens', () => {
      expect(one.tables).toHaveLength(363);
      const names = one.tables.map((t) => t.name);
      expect(new Set(names).size).toBe(363);
      for (const name of names) {
        expect(name).toMatch(/^[a-z0-9]+(_[a-z0-9]+){1,3}$/);
      }
    });

    test('has ten prefixes or more, one of 60 tables or more and one of fewer than three', () => {
      const counts = new Map<string, number>();
      for (const { name } of one.tables) {
        const prefix = name.split('_')[0]!;
        counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
      }
      expect(counts.size).toBeGreaterThanOrEqual(10);
      expect(Math.max(...counts.values())).toBeGreaterThanOrEqual(60);
      expect(Math.min(...counts.values())).toBeLessThan(3);
    });

    test('has 3,000 columns or more', () => {
      const columns = one.tables.reduce((n, t) => n + t.columns.length, 0);
      expect(columns).toBeGreaterThanOrEqual(3000);
    });

    test('has 4 to 15 columns in 80% of the tables or more and 25 or more in three tables or more', () => {
      const sizes = one.tables.map((t) => t.columns.length);
      const usual = sizes.filter((n) => n >= 4 && n <= 15).length;
      expect(usual / sizes.length).toBeGreaterThanOrEqual(0.8);
      expect(sizes.filter((n) => n >= 25).length).toBeGreaterThanOrEqual(3);
    });

    test('gives every table a primary key, of one column or of the parent key and a number of its own', () => {
      let single = 0;
      let composite = 0;
      for (const table of one.tables) {
        const key = table.primaryKey.columns;
        expect(key.length).toBeGreaterThan(0);
        for (const name of key)
          expect(columnOf(table, name).notNull).toBe(true);
        if (key.length === 1) {
          single += 1;
          continue;
        }
        const parent = references.find(
          (r) => r.table === table && isIdentifying(r),
        );
        expect(parent, table.name).toBeDefined();
        expect(key).toEqual([
          ...parent!.parent.primaryKey.columns,
          `${table.name}_sn`,
        ]);
        expect(columnOf(table, key.at(-1)!).type).toEqual({ name: 'integer' });
        composite += 1;
      }
      expect(single).toBeGreaterThan(0);
      expect(composite).toBeGreaterThan(0);
    });

    test('has an identifying chain three levels deep', () => {
      const chain = references.find(
        (r) =>
          isIdentifying(r) &&
          references.some((up) => up.table === r.parent && isIdentifying(up)),
      );
      expect(chain).toBeDefined();
      expect(chain!.table.primaryKey.columns.length).toBeGreaterThanOrEqual(3);
    });

    test("has 400 foreign keys or more, each to the parent's primary key with the same types", () => {
      expect(references.length).toBeGreaterThanOrEqual(400);
      for (const { table, key, parent } of references) {
        expect(key.parentColumns).toEqual(parent.primaryKey.columns);
        expect(key.columns).toHaveLength(key.parentColumns.length);
        key.columns.forEach((name, n) => {
          expect(columnOf(table, name).type).toEqual(
            columnOf(parent, key.parentColumns[n]!).type,
          );
          expect(columnOf(table, name).autoIncrement).toBe(false);
        });
      }
    });

    test('puts no column in two foreign keys and mixes no nullability in one', () => {
      for (const table of one.tables) {
        const columns = table.foreignKeys.flatMap((k) => k.columns);
        expect(new Set(columns).size).toBe(columns.length);
      }
      for (const r of references) {
        const nullable = r.key.columns.map(
          (c) => !columnOf(r.table, c).notNull,
        );
        expect(new Set(nullable).size).toBe(1);
      }
    });

    const shapes: [string, (r: Reference) => boolean][] = [
      [
        'a NOT NULL non-identifying',
        (r) => !isIdentifying(r) && !isNullable(r),
      ],
      ['a nullable non-identifying', (r) => !isIdentifying(r) && isNullable(r)],
      [
        "one with the parent's column names",
        (r) =>
          r.table !== r.parent &&
          r.key.columns.join() === r.key.parentColumns.join(),
      ],
      [
        'one with other column names (a role name)',
        (r) =>
          r.table !== r.parent &&
          r.key.columns.every((c, n) => c !== r.key.parentColumns[n]),
      ],
      ['a self reference', (r) => r.table === r.parent],
      ['one of two columns or more', (r) => r.key.columns.length >= 2],
      [
        'one of a table with two to the same parent',
        (r) =>
          r.table.foreignKeys.filter((k) => k.parent === r.key.parent).length >=
          2,
      ],
    ];
    test.each(shapes)('has a foreign key: %s', (_, shape) => {
      expect(references.some(shape)).toBe(true);
    });

    const actions: [string, (k: SyntheticForeignKey) => boolean][] = [
      [
        'no clause',
        (k) => k.onDelete === undefined && k.onUpdate === undefined,
      ],
      ['ON DELETE CASCADE', (k) => k.onDelete === 'CASCADE'],
      ['ON DELETE RESTRICT', (k) => k.onDelete === 'RESTRICT'],
      ['ON DELETE SET NULL', (k) => k.onDelete === 'SET NULL'],
      ['ON DELETE NO ACTION', (k) => k.onDelete === 'NO ACTION'],
      ['ON UPDATE CASCADE', (k) => k.onUpdate === 'CASCADE'],
    ];
    test.each(actions)('has the referential action: %s', (_, action) => {
      expect(references.some((r) => action(r.key))).toBe(true);
    });

    test('sets null only on nullable columns', () => {
      for (const r of references) {
        if (r.key.onDelete === 'SET NULL') expect(isNullable(r)).toBe(true);
      }
    });

    test('has 30 unique keys or more and 100 indexes or more, of one and two columns', () => {
      const uniques = one.tables.flatMap((t) => t.uniques);
      const indexes = one.tables.flatMap((t) => t.indexes);
      expect(uniques.length).toBeGreaterThanOrEqual(30);
      expect(indexes.length).toBeGreaterThanOrEqual(100);
      for (const list of [uniques, indexes]) {
        const widths = new Set(list.map((k) => k.columns.length));
        expect([...widths].sort()).toEqual([1, 2]);
      }
    });

    test('has every column type of appendix E', () => {
      const types = new Set(
        one.tables.flatMap((t) => t.columns.map((c) => JSON.stringify(c.type))),
      );
      for (const type of [
        { name: 'bigint' },
        { name: 'integer' },
        { name: 'varchar', length: 20 },
        { name: 'char' },
        { name: 'numeric', precision: 15, scale: 2 },
        { name: 'numeric', precision: 5, scale: 2 },
        { name: 'date' },
        { name: 'timestamp' },
        { name: 'text' },
      ]) {
        expect(types.has(JSON.stringify(type)), JSON.stringify(type)).toBe(
          true,
        );
      }
    });

    test('has a default of text, of an integer, of a decimal and of the current time', () => {
      const kinds = new Set(
        one.tables.flatMap((t) => t.columns.map((c) => c.default?.kind)),
      );
      for (const kind of ['text', 'integer', 'decimal', 'now']) {
        expect(kinds.has(kind as never), kind).toBe(true);
      }
    });

    test('has 100 auto-increment primary keys of one column or more', () => {
      const auto = one.tables.filter((t) => {
        const key = t.primaryKey.columns;
        return key.length === 1 && columnOf(t, key[0]!).autoIncrement;
      });
      expect(auto.length).toBeGreaterThanOrEqual(100);
      const all = one.tables.flatMap((t) =>
        t.columns.filter((c) => c.autoIncrement),
      );
      expect(all).toHaveLength(auto.length);
      for (const column of all) expect(column.type).toEqual({ name: 'bigint' });
    });

    test('has a Korean comment on every table and column', () => {
      const korean = /[가-힣]/;
      for (const table of one.tables) {
        expect(table.comment).toMatch(korean);
        for (const column of table.columns)
          expect(column.comment).toMatch(korean);
      }
    });

    test.each([1, 2] as const)(
      'with %i schema(s), names every constraint within both limits and foreign keys distinctly in a schema',
      (schemas) => {
        const schema = schemaOf(schemas);
        const names: string[] = [];
        const foreignKeys = new Set<string>();
        for (const table of schema.tables) {
          names.push(table.name, ...table.columns.map((c) => c.name));
          for (const key of [
            table.primaryKey,
            ...table.uniques,
            ...table.indexes,
            ...table.foreignKeys,
          ]) {
            expect(key.name).not.toBe('');
            names.push(key.name);
          }
          for (const column of table.columns) {
            if (column.autoIncrement) names.push(sequenceName(table, column));
          }
          for (const key of table.foreignKeys) {
            const id = `${table.schema ?? ''}.${key.name}`;
            expect(foreignKeys.has(id), id).toBe(false);
            foreignKeys.add(id);
          }
        }
        // PostgreSQL's limit is 63 bytes, MySQL's 64 characters; the names are ASCII.
        for (const name of names) {
          expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
          expect(name.length, name).toBeLessThanOrEqual(63);
        }
      },
    );
  });

  describe('the variant of two schemas', () => {
    test('puts the 363 tables in app and ref', () => {
      expect(two.tables).toHaveLength(363);
      const schemas = new Set(two.tables.map((t) => t.schema));
      expect([...schemas].sort()).toEqual(['app', 'ref']);
      const keys = two.tables.map((t) => `${t.schema}.${t.name}`);
      expect(new Set(keys).size).toBe(363);
    });

    test('has three pairs of tables of the same name or more', () => {
      const app = new Set(
        two.tables.filter((t) => t.schema === 'app').map((t) => t.name),
      );
      const pairs = two.tables.filter(
        (t) => t.schema === 'ref' && app.has(t.name),
      );
      expect(pairs.length).toBeGreaterThanOrEqual(3);
    });

    test('has a foreign key across the schemas', () => {
      const across = referencesOf(two).filter(
        (r) => r.table.schema !== r.parent.schema,
      );
      expect(across.length).toBeGreaterThanOrEqual(1);
    });

    test('is the schema of one schema apart from the schemas and names', () => {
      expect(two.tables.map((t) => t.columns)).toEqual(
        one.tables.map((t) => t.columns),
      );
      expect(two.tables.map((t) => t.foreignKeys.map((k) => k.parent))).toEqual(
        one.tables.map((t) => t.foreignKeys.map((k) => k.parent)),
      );
    });
  });

  describe('the text (appendix E)', () => {
    test.each(both)(
      '%s: LF line ends and one line feed at the end',
      (dialect) => {
        for (const schemas of [1, 2] as const) {
          const text = textOf(dialect, schemas);
          expect(text).not.toContain('\r');
          expect(text.endsWith('\n')).toBe(true);
          expect(text.endsWith('\n\n')).toBe(false);
        }
      },
    );

    test.each(both)('%s: the same arguments give the same text', (dialect) => {
      const again = syntheticDdl(syntheticSchema(SYNTHETIC_SEED), dialect);
      expect(again).toBe(textOf(dialect, 1));
    });

    test.each(both)('%s: another seed gives another text', (dialect) => {
      const other = syntheticDdl(syntheticSchema(SYNTHETIC_SEED + 1), dialect);
      expect(other).not.toBe(textOf(dialect, 1));
    });

    test('postgresql: the head, with search_path and the schemas only with two', () => {
      const head = (schemas: 1 | 2) =>
        textOf('postgresql', schemas).split('\nCREATE TABLE ')[0]!.split('\n');
      const comments = (h: string[]) => h.filter((l) => l.startsWith('--'));
      const statements = (h: string[]) =>
        h.filter((l) => l !== '' && !l.startsWith('--'));
      expect(comments(head(1)).length).toBeGreaterThan(0);
      expect(statements(head(1))).toEqual(["SET client_encoding = 'UTF8';"]);
      expect(textOf('postgresql', 1)).not.toContain('search_path');
      expect(statements(head(2))).toEqual([
        "SET client_encoding = 'UTF8';",
        "SELECT pg_catalog.set_config('search_path', '', false);",
        'CREATE SCHEMA app;',
        'CREATE SCHEMA ref;',
      ]);
    });

    test('mysql: the head and the end', () => {
      for (const schemas of [1, 2] as const) {
        const text = textOf('mysql', schemas);
        const head = text.split('\n--\n-- Table structure')[0]!.split('\n');
        expect(head[0]).toMatch(/^-- /);
        expect(head.filter((l) => l !== '' && !l.startsWith('--'))).toEqual([
          '/*!40101 SET NAMES utf8mb4 */;',
          '/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;',
        ]);
        expect(
          lines(text, /FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS/),
        ).toEqual([
          '/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;',
        ]);
        expect(text.lastIndexOf('FOREIGN_KEY_CHECKS=@OLD')).toBeGreaterThan(
          text.lastIndexOf('CREATE TABLE'),
        );
      }
    });

    test('postgresql: names unquoted, unqualified with one schema and qualified with two', () => {
      const text1 = textOf('postgresql', 1);
      const text2 = textOf('postgresql', 2);
      expect(text1).not.toContain('"');
      expect(text2).not.toContain('"');
      expect(lines(text1, /^CREATE TABLE /)).toEqual(
        one.tables.map((t) => `CREATE TABLE ${t.name} (`),
      );
      expect(lines(text2, /^CREATE TABLE /)).toEqual(
        two.tables.map((t) => `CREATE TABLE ${t.schema}.${t.name} (`),
      );
      for (const line of lines(text2, /REFERENCES/)) {
        expect(line).toMatch(/REFERENCES (app|ref)\.[a-z0-9_]+\(/);
      }
    });

    test('mysql: names in backquotes, qualified with two schemas', () => {
      expect(lines(textOf('mysql', 1), /^CREATE TABLE /)).toEqual(
        one.tables.map((t) => `CREATE TABLE \`${t.name}\` (`),
      );
      expect(lines(textOf('mysql', 2), /^CREATE TABLE /)).toEqual(
        two.tables.map((t) => `CREATE TABLE \`${t.schema}\`.\`${t.name}\` (`),
      );
      for (const line of lines(textOf('mysql', 2), /REFERENCES/)) {
        expect(line).toMatch(/REFERENCES `(app|ref)`\.`[a-z0-9_]+` \(/);
      }
    });

    test('postgresql: tables of columns only, of the types of appendix E', () => {
      const text = textOf('postgresql', 1);
      const blocks = text.split('\nCREATE TABLE ').slice(1);
      expect(blocks).toHaveLength(363);
      blocks.forEach((block, n) => {
        const body = block.slice(0, block.indexOf('\n);'));
        const columns = body.split('\n').slice(1);
        expect(columns).toHaveLength(one.tables[n]!.columns.length);
        for (const line of columns) {
          expect(line).toMatch(
            /^ {4}[a-z0-9_]+ (bigint|integer|character varying\(\d+\)|character\(1\)|numeric\((15|5),2\)|date|timestamp without time zone|text)( DEFAULT [^,]+)?( NOT NULL)?,?$/,
          );
        }
      });
    });

    test('mysql: DROP TABLE IF EXISTS before each table, columns, keys, the options', () => {
      const text = textOf('mysql', 1);
      one.tables.forEach((table) => {
        const at = text.indexOf(`CREATE TABLE \`${table.name}\` (`);
        expect(text.slice(0, at)).toMatch(
          new RegExp(`DROP TABLE IF EXISTS \`${table.name}\`;\\n$`),
        );
        const body = text.slice(at, text.indexOf('\n) ENGINE', at));
        const parts = body.split(',\n').map((p) => p.replace(/^.*\(\n/, ''));
        const columns = parts.slice(0, table.columns.length);
        for (const line of columns) {
          expect(line).toMatch(
            /^ {2}`[a-z0-9_]+` (bigint|int|varchar\(\d+\)|char\(1\)|decimal\((15|5),2\)|date|datetime|text)( NOT NULL| DEFAULT NULL)?( AUTO_INCREMENT)?( DEFAULT ('[^']*'|CURRENT_TIMESTAMP))? COMMENT '[^']+'$/,
          );
        }
        expect(parts[table.columns.length]).toMatch(/^ {2}PRIMARY KEY \(/);
      });
      expect(lines(text, /^\) ENGINE=/)).toEqual(
        one.tables.map(
          (t) =>
            `) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='${t.comment}';`,
        ),
      );
      // Numbers as defaults are in quotes.
      expect(lines(text, / DEFAULT \d/)).toEqual([]);
      expect(lines(text, / DEFAULT '\d+(\.\d+)?'/).length).toBeGreaterThan(0);
    });

    test('postgresql: COMMENT ON TABLE and COMMENT ON COLUMN for each', () => {
      const text = textOf('postgresql', 1);
      expect(lines(text, /^COMMENT ON TABLE /)).toEqual(
        one.tables.map((t) => `COMMENT ON TABLE ${t.name} IS '${t.comment}';`),
      );
      expect(lines(text, /^COMMENT ON COLUMN /)).toEqual(
        one.tables.flatMap((t) =>
          t.columns.map(
            (c) => `COMMENT ON COLUMN ${t.name}.${c.name} IS '${c.comment}';`,
          ),
        ),
      );
    });

    test("mysql: a column's COMMENT for each column", () => {
      const text = textOf('mysql', 1);
      const columns = one.tables.reduce((n, t) => n + t.columns.length, 0);
      expect(lines(text, /^ {2}`.* COMMENT '[^']+',?$/)).toHaveLength(columns);
    });

    test('postgresql: auto increment as a sequence owned by the column and a nextval default', () => {
      for (const schemas of [1, 2] as const) {
        const schema = schemaOf(schemas);
        const text = textOf('postgresql', schemas);
        const want = {
          sequences: [] as string[],
          owned: [] as string[],
          defaults: [] as string[],
        };
        for (const table of schema.tables) {
          const q = (name: string) =>
            table.schema ? `${table.schema}.${name}` : name;
          for (const column of table.columns) {
            if (!column.autoIncrement) continue;
            const sequence = q(sequenceName(table, column));
            want.sequences.push(`CREATE SEQUENCE ${sequence}`);
            want.owned.push(
              `ALTER SEQUENCE ${sequence} OWNED BY ${q(table.name)}.${column.name};`,
            );
            want.defaults.push(
              `ALTER TABLE ONLY ${q(table.name)} ALTER COLUMN ${column.name} SET DEFAULT nextval('${sequence}'::regclass);`,
            );
            expect(
              lines(text, new RegExp(`^ {4}${column.name} `)).some(
                (l) => l === `    ${column.name} bigint NOT NULL,`,
              ),
            ).toBe(true);
          }
        }
        expect(want.sequences.length).toBeGreaterThanOrEqual(100);
        expect(lines(text, /^CREATE SEQUENCE /)).toEqual(want.sequences);
        expect(lines(text, /^ALTER SEQUENCE /)).toEqual(want.owned);
        expect(lines(text, /SET DEFAULT nextval/)).toEqual(want.defaults);
      }
    });

    test('mysql: auto increment on the column', () => {
      const text = textOf('mysql', 1);
      const auto = one.tables.flatMap((t) =>
        t.columns.filter((c) => c.autoIncrement),
      );
      expect(lines(text, / AUTO_INCREMENT /)).toEqual(
        auto.map(
          (c) =>
            `  \`${c.name}\` bigint NOT NULL AUTO_INCREMENT COMMENT '${c.comment}',`,
        ),
      );
    });

    test('postgresql: keys as ALTER TABLE ONLY … ADD CONSTRAINT and CREATE INDEX … USING btree', () => {
      const text = textOf('postgresql', 1);
      const added = lines(text, /^ {4}ADD CONSTRAINT /);
      expect(added.filter((l) => / PRIMARY KEY /.test(l))).toEqual(
        one.tables.map(
          (t) =>
            `    ADD CONSTRAINT ${t.name}_pkey PRIMARY KEY (${t.primaryKey.columns.join(', ')});`,
        ),
      );
      expect(added.filter((l) => / UNIQUE /.test(l))).toEqual(
        one.tables.flatMap((t) =>
          t.uniques.map(
            (k) =>
              `    ADD CONSTRAINT ${k.name} UNIQUE (${k.columns.join(', ')});`,
          ),
        ),
      );
      expect(lines(text, /^CREATE INDEX /)).toEqual(
        one.tables.flatMap((t) =>
          t.indexes.map(
            (k) =>
              `CREATE INDEX ${k.name} ON ${t.name} USING btree (${k.columns.join(', ')});`,
          ),
        ),
      );
      expect(occurrences(text, 'ALTER TABLE ONLY ')).toBe(
        added.length + lines(text, /SET DEFAULT nextval/).length,
      );
    });

    test('mysql: keys in the table', () => {
      const text = textOf('mysql', 1);
      const tick = (list: string[]) => list.map((c) => `\`${c}\``).join(',');
      expect(
        lines(text, /^ {2}PRIMARY KEY /).map((l) => l.replace(/,$/, '')),
      ).toEqual(
        one.tables.map((t) => `  PRIMARY KEY (${tick(t.primaryKey.columns)})`),
      );
      expect(lines(text, /^ {2}UNIQUE KEY /)).toHaveLength(
        one.tables.reduce((n, t) => n + t.uniques.length, 0),
      );
      expect(lines(text, /^ {2}KEY /)).toHaveLength(
        one.tables.reduce(
          (n, t) => n + t.indexes.length + t.foreignKeys.length,
          0,
        ),
      );
    });

    test('postgresql: foreign keys at the end, as ALTER TABLE ONLY … ADD CONSTRAINT … FOREIGN KEY', () => {
      const text = textOf('postgresql', 1);
      const all = text.split('\n');
      const foreign = all.flatMap((l, n) =>
        / FOREIGN KEY /.test(l) ? [n] : [],
      );
      expect(foreign).toHaveLength(references.length);
      const lastOther = Math.max(
        ...all.flatMap((l, n) =>
          /^(CREATE|COMMENT|ALTER SEQUENCE)|PRIMARY KEY|UNIQUE/.test(l)
            ? [n]
            : [],
        ),
      );
      expect(Math.min(...foreign)).toBeGreaterThan(lastOther);
      expect(foreign.map((n) => all[n])).toEqual(
        references.map(
          ({ key, parent }) =>
            `    ADD CONSTRAINT ${key.name} FOREIGN KEY (${key.columns.join(', ')}) REFERENCES ${parent.name}(${key.parentColumns.join(', ')})${key.onUpdate ? ` ON UPDATE ${key.onUpdate}` : ''}${key.onDelete ? ` ON DELETE ${key.onDelete}` : ''};`,
        ),
      );
      for (const n of foreign)
        expect(all[n - 1]).toMatch(/^ALTER TABLE ONLY [a-z0-9_]+$/);
    });

    test('mysql: foreign keys in the table, each with a KEY of its name', () => {
      const text = textOf('mysql', 1);
      const tick = (list: string[]) => list.map((c) => `\`${c}\``).join(',');
      const constraints = lines(text, /^ {2}CONSTRAINT /).map((l) =>
        l.replace(/,$/, ''),
      );
      expect(constraints).toEqual(
        references.map(
          ({ key, parent }) =>
            `  CONSTRAINT \`${key.name}\` FOREIGN KEY (${tick(key.columns)}) REFERENCES \`${parent.name}\` (${tick(key.parentColumns)})${key.onDelete ? ` ON DELETE ${key.onDelete}` : ''}${key.onUpdate ? ` ON UPDATE ${key.onUpdate}` : ''}`,
        ),
      );
      const keys = new Set(
        lines(text, /^ {2}KEY /).map((l) => l.replace(/,$/, '')),
      );
      for (const { key } of references) {
        expect(
          keys.has(`  KEY \`${key.name}\` (${tick(key.columns)})`),
          key.name,
        ).toBe(true);
      }
    });

    test('the generator file has no word of the untracked folder and no Math.random', () => {
      const source = readFileSync(
        new URL('./synthetic.ts', import.meta.url),
        'utf8',
      );
      expect(source).not.toContain('spi' + 'kes');
      expect(source).not.toContain('Math.random');
    });
  });

  describe('the import (plan decision 9)', () => {
    const results = new Map<string, DdlImport>();
    const importOf = (dialect: DdlImportDialect, schemas: 1 | 2): DdlImport => {
      const key = `${dialect}${schemas}`;
      let result = results.get(key);
      if (result === undefined) {
        result = importDdl(textOf(dialect, schemas), dialect);
        results.set(key, result);
      }
      return result;
    };
    const cases = both.flatMap((dialect) =>
      ([1, 2] as const).map((schemas) => [dialect, schemas] as const),
    );

    test.each(cases)(
      '%s, %i schema(s): no issue, 363 entities, valid, exported without error',
      (dialect, schemas) => {
        const result = importOf(dialect, schemas);
        expect(result.issues).toEqual([]);
        expect(result.counts.entities).toBe(363);
        expect(
          validateModel(result.model!).filter((i) => i.severity === 'error'),
        ).toEqual([]);
        const exported = exportDdl(result.model!, ddlDialects[dialect]);
        expect(exported.issues.filter((i) => i.severity === 'error')).toEqual(
          [],
        );
        expect(exported.text).not.toBe('');
      },
    );

    // Pinned from the generator's output after the tests above passed (plan
    // step 8.3). Change them only with the generator.
    const SHA256: Record<string, string> = {
      postgresql1:
        '2a5eb857a5f3787dad8ea6ff667492c8f24fce4ee5dcd775feb8da0d6dd2902c',
      postgresql2:
        '1b7ebcb5ccea1a58928b4b72560c044d3316e2cfe8c507f4df8c6adb47dbc21a',
      mysql1:
        '20f4a58f43c2e29e93e131df7e8cc39a9c0797b795dddd6437703525d667f1e8',
      mysql2:
        '44f7e041475d66ac1e7a5ac47eb72c499e8a0ed550e557417bd9db0c97a72551',
    };
    const model = {
      entities: 363,
      attributes: 4041,
      primaryKeys: 363,
      alternateKeys: 42,
      inversionKeys: 152,
      relationships: 478,
      subjectAreas: 13,
    };
    const statements = (imported: number, ignored: number) => ({
      imported,
      ignored,
      unsupported: 0,
      unparsed: 0,
    });
    const COUNTS: Record<string, DdlImport['counts']> = {
      postgresql1: { statements: statements(6172, 186), ...model },
      postgresql2: { statements: statements(6172, 189), ...model },
      mysql1: { statements: statements(726, 3), ...model },
      mysql2: { statements: statements(726, 3), ...model },
    };

    test.each(cases)(
      '%s, %i schema(s): the SHA-256 of the text is the constant',
      (dialect, schemas) => {
        const sha = createHash('sha256')
          .update(textOf(dialect, schemas), 'utf8')
          .digest('hex');
        expect(sha).toBe(SHA256[`${dialect}${schemas}`]);
      },
    );

    test.each(cases)(
      '%s, %i schema(s): the counts are the constants',
      (dialect, schemas) => {
        expect(importOf(dialect, schemas).counts).toEqual(
          COUNTS[`${dialect}${schemas}`],
        );
      },
    );
  });
});

describe('대체 스키마: 단계 8 리뷰', () => {
  // D-06 (stage 8 review): the dump shape is what the dump tools write.
  /** The column lines of each table's CREATE TABLE in `text`, by table. */
  const columnLines = (text: string, dialect: DdlImportDialect) =>
    one.tables.map((table) => {
      const head =
        dialect === 'mysql'
          ? `CREATE TABLE \`${table.name}\` (\n`
          : `CREATE TABLE ${table.name} (\n`;
      const at = text.indexOf(head) + head.length;
      const body = text.slice(at, text.indexOf('\n)', at)).split('\n');
      return table.columns.map((column) => {
        const start =
          dialect === 'mysql' ? `  \`${column.name}\` ` : `    ${column.name} `;
        const line = body.find((l) => l.startsWith(start));
        expect(line, `${table.name}.${column.name}`).toBeDefined();
        return { column, line: line! };
      });
    });

  test('mysql: a column is NOT NULL or has a DEFAULT, DEFAULT NULL when nullable without one (G1)', () => {
    const tables = columnLines(textOf('mysql', 1), 'mysql');
    let nulls = 0;
    for (const { column, line } of tables.flat()) {
      expect(line).toMatch(/ NOT NULL| DEFAULT /);
      if (!column.notNull && column.default === undefined) {
        expect(line).toContain(' DEFAULT NULL ');
        nulls += 1;
      }
    }
    expect(nulls).toBeGreaterThan(0);
  });

  test("postgresql: a text default carries its cast, 'x'::bpchar or 'x'::character varying (G3)", () => {
    const tables = columnLines(textOf('postgresql', 1), 'postgresql');
    const kinds = new Set<string>();
    for (const { column, line } of tables.flat()) {
      if (column.default?.kind !== 'text') continue;
      expect(['char', 'varchar']).toContain(column.type.name);
      const cast = column.type.name === 'char' ? 'bpchar' : 'character varying';
      expect(line).toContain(` DEFAULT '${column.default.value}'::${cast}`);
      kinds.add(cast);
    }
    expect([...kinds].sort()).toEqual(['bpchar', 'character varying']);
  });
});
