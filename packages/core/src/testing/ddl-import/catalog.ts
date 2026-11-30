import type mysql from 'mysql2/promise';
import type pg from 'pg';
import type { DdlExport } from '../../ddl/types.js';
import type { DdlImport } from '../../ddl-import/types.js';

/**
 * What the DB tests of F07 ask a database's catalog (FR-14): the five
 * counts that `importDdl` and `exportDdl` also give, whether a column is
 * NOT NULL, a foreign key's `DELETE_RULE`, and the lines that compare two
 * loads column by column and key by key. PostgreSQL counts every
 * schema of the connected database but the system ones; MySQL counts the
 * one database it is given.
 */
export interface CatalogCounts {
  tables: number;
  columns: number;
  primaryKeys: number;
  uniqueKeys: number;
  foreignKeys: number;
}

/** The counts of an import, named as the catalog's. */
export const importedCounts = (result: DdlImport): CatalogCounts => ({
  tables: result.counts.entities,
  columns: result.counts.attributes,
  primaryKeys: result.counts.primaryKeys,
  uniqueKeys: result.counts.alternateKeys,
  foreignKeys: result.counts.relationships,
});

/** The counts of an export, without the indexes the catalog does not count. */
export const exportedCounts = (result: DdlExport): CatalogCounts => ({
  tables: result.counts.tables,
  columns: result.counts.columns,
  primaryKeys: result.counts.primaryKeys,
  uniqueKeys: result.counts.uniqueKeys,
  foreignKeys: result.counts.foreignKeys,
});

const USER_SCHEMAS = `n.nspname NOT IN ('pg_catalog', 'information_schema')
  AND n.nspname NOT LIKE 'pg\\_toast%' AND n.nspname NOT LIKE 'pg\\_temp\\_%'`;

/** The five counts of the connected PostgreSQL database. */
export async function postgresCounts(
  client: pg.Client,
): Promise<CatalogCounts> {
  const { rows } = await client.query<{
    tables: number;
    columns: number;
    primary_keys: number;
    unique_keys: number;
    foreign_keys: number;
  }>(
    `WITH t AS (
       SELECT r.oid FROM pg_class r
       JOIN pg_namespace n ON n.oid = r.relnamespace
       WHERE r.relkind IN ('r', 'p') AND ${USER_SCHEMAS}
     )
     SELECT
       (SELECT count(*) FROM t)::int AS tables,
       (SELECT count(*) FROM pg_attribute a JOIN t ON t.oid = a.attrelid
        WHERE a.attnum > 0 AND NOT a.attisdropped)::int AS columns,
       (SELECT count(*) FROM pg_constraint c JOIN t ON t.oid = c.conrelid
        WHERE c.contype = 'p')::int AS primary_keys,
       (SELECT count(*) FROM pg_constraint c JOIN t ON t.oid = c.conrelid
        WHERE c.contype = 'u')::int AS unique_keys,
       (SELECT count(*) FROM pg_constraint c JOIN t ON t.oid = c.conrelid
        WHERE c.contype = 'f')::int AS foreign_keys`,
  );
  const row = rows[0]!;
  return {
    tables: row.tables,
    columns: row.columns,
    primaryKeys: row.primary_keys,
    uniqueKeys: row.unique_keys,
    foreignKeys: row.foreign_keys,
  };
}

/** The tables of `schema` in the connected PostgreSQL database. */
export async function postgresTables(
  client: pg.Client,
  schema: string,
): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM pg_class r
     JOIN pg_namespace n ON n.oid = r.relnamespace
     WHERE r.relkind IN ('r', 'p') AND n.nspname = $1`,
    [schema],
  );
  return rows[0]!.n;
}

/** Whether `schema.table.column` is NOT NULL; throws when it is not there. */
export async function postgresNotNull(
  client: pg.Client,
  schema: string,
  table: string,
  column: string,
): Promise<boolean> {
  const { rows } = await client.query<{ not_null: boolean }>(
    `SELECT a.attnotnull AS not_null FROM pg_attribute a
     JOIN pg_class r ON r.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = r.relnamespace
     WHERE n.nspname = $1 AND r.relname = $2 AND a.attname = $3
       AND a.attnum > 0 AND NOT a.attisdropped`,
    [schema, table, column],
  );
  if (rows.length !== 1) throw new Error(`No column ${table}.${column}`);
  return rows[0]!.not_null;
}

/**
 * What a load leaves in a database's catalog, in lines without the
 * constraint names: each column with its type, nullability, default and
 * identity or generation, and each primary, unique and foreign key with its
 * columns, the referenced ones and the actions. Sorted, so that two loads
 * compare with `toEqual` and a difference shows as lines.
 */
export interface CatalogLines {
  columns: string[];
  constraints: string[];
}

const sorted = (lines: string[]): string[] =>
  lines.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The catalog lines of the connected PostgreSQL database (every schema but
 * the system ones). Types and constraint definitions are written for the
 * session's `search_path`; both loads read them under the same one.
 */
export async function postgresCatalog(
  client: pg.Client,
): Promise<CatalogLines> {
  const columns = await client.query<{ line: string }>(
    `SELECT concat_ws(' | ', format('%I.%I.%I', n.nspname, r.relname, a.attname),
       format_type(a.atttypid, a.atttypmod),
       CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END,
       'default ' || coalesce(pg_get_expr(d.adbin, d.adrelid), '-'),
       'identity ' || a.attidentity::text,
       'generated ' || a.attgenerated::text) AS line
     FROM pg_attribute a
     JOIN pg_class r ON r.oid = a.attrelid
     JOIN pg_namespace n ON n.oid = r.relnamespace
     LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE r.relkind IN ('r', 'p') AND ${USER_SCHEMAS}
       AND a.attnum > 0 AND NOT a.attisdropped`,
  );
  const constraints = await client.query<{ line: string }>(
    `SELECT format('%I.%I', n.nspname, r.relname) || ' | '
       || pg_get_constraintdef(c.oid) AS line
     FROM pg_constraint c
     JOIN pg_class r ON r.oid = c.conrelid
     JOIN pg_namespace n ON n.oid = r.relnamespace
     WHERE c.contype IN ('p', 'u', 'f') AND r.relkind IN ('r', 'p')
       AND ${USER_SCHEMAS}`,
  );
  return {
    columns: sorted(columns.rows.map((row) => row.line)),
    constraints: sorted(constraints.rows.map((row) => row.line)),
  };
}

/**
 * Drops every schema of the connected PostgreSQL database but the system
 * ones and makes `public` again: an empty database for the next step. A
 * `pg_dump` text empties `search_path`; `RESET ALL` gives it back.
 */
export async function resetPostgres(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT n.nspname AS name FROM pg_namespace n WHERE ${USER_SCHEMAS}`,
  );
  const drops = rows.map(
    (row) => `DROP SCHEMA "${row.name.replaceAll('"', '""')}" CASCADE;`,
  );
  await client.query(`RESET ALL;\n${drops.join('\n')}\nCREATE SCHEMA public;`);
}

const one = async (
  client: mysql.Connection,
  text: string,
  values: unknown[],
): Promise<number> => {
  const [rows] = await client.query<mysql.RowDataPacket[]>(text, values);
  return Number(rows[0]!.n);
};

/** The five counts of the MySQL database `database`. */
export async function mysqlCounts(
  client: mysql.Connection,
  database: string,
): Promise<CatalogCounts> {
  const constraints = (type: string): Promise<number> =>
    one(
      client,
      `SELECT count(*) AS n FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = ? AND CONSTRAINT_TYPE = ?`,
      [database, type],
    );
  return {
    tables: await one(
      client,
      `SELECT count(*) AS n FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'`,
      [database],
    ),
    columns: await one(
      client,
      `SELECT count(*) AS n FROM information_schema.COLUMNS c
       JOIN information_schema.TABLES t
         ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
       WHERE c.TABLE_SCHEMA = ? AND t.TABLE_TYPE = 'BASE TABLE'`,
      [database],
    ),
    primaryKeys: await constraints('PRIMARY KEY'),
    uniqueKeys: await constraints('UNIQUE'),
    foreignKeys: await constraints('FOREIGN KEY'),
  };
}

/** Whether `database.table.column` is NOT NULL; throws when it is not there. */
export async function mysqlNotNull(
  client: mysql.Connection,
  database: string,
  table: string,
  column: string,
): Promise<boolean> {
  const [rows] = await client.query<mysql.RowDataPacket[]>(
    `SELECT IS_NULLABLE AS nullable FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [database, table, column],
  );
  if (rows.length !== 1) throw new Error(`No column ${table}.${column}`);
  return rows[0]!.nullable === 'NO';
}

/** The `DELETE_RULE` of each foreign key of `database.table`, by name. */
export async function mysqlDeleteRules(
  client: mysql.Connection,
  database: string,
  table: string,
): Promise<Record<string, string>> {
  const [rows] = await client.query<mysql.RowDataPacket[]>(
    `SELECT CONSTRAINT_NAME AS name, DELETE_RULE AS rule
     FROM information_schema.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME = ?`,
    [database, table],
  );
  return Object.fromEntries(
    rows.map((row) => [String(row.name), String(row.rule)]),
  );
}

/** The catalog lines of the MySQL database `database`. */
export async function mysqlCatalog(
  client: mysql.Connection,
  database: string,
): Promise<CatalogLines> {
  const [columns] = await client.query<mysql.RowDataPacket[]>(
    `SELECT concat_ws(' | ', concat(c.TABLE_NAME, '.', c.COLUMN_NAME),
       c.COLUMN_TYPE,
       IF(c.IS_NULLABLE = 'NO', 'NOT NULL', 'NULL'),
       concat('default ', coalesce(c.COLUMN_DEFAULT, '-')),
       concat('extra ', c.EXTRA)) AS line
     FROM information_schema.COLUMNS c
     JOIN information_schema.TABLES t
       ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
     WHERE c.TABLE_SCHEMA = ? AND t.TABLE_TYPE = 'BASE TABLE'`,
    [database],
  );
  const [constraints] = await client.query<mysql.RowDataPacket[]>(
    `SELECT concat_ws(' | ', tc.TABLE_NAME, tc.CONSTRAINT_TYPE,
       (SELECT group_concat(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION)
        FROM information_schema.KEY_COLUMN_USAGE k
        WHERE k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
          AND k.TABLE_NAME = tc.TABLE_NAME
          AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME),
       (SELECT concat('references ', k.REFERENCED_TABLE_NAME, ' (',
          group_concat(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION), ')')
        FROM information_schema.KEY_COLUMN_USAGE k
        WHERE k.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
          AND k.TABLE_NAME = tc.TABLE_NAME
          AND k.CONSTRAINT_NAME = tc.CONSTRAINT_NAME
          AND k.REFERENCED_TABLE_NAME IS NOT NULL
        GROUP BY k.REFERENCED_TABLE_NAME),
       (SELECT concat('on update ', rc.UPDATE_RULE, ' on delete ', rc.DELETE_RULE)
        FROM information_schema.REFERENTIAL_CONSTRAINTS rc
        WHERE rc.CONSTRAINT_SCHEMA = tc.CONSTRAINT_SCHEMA
          AND rc.TABLE_NAME = tc.TABLE_NAME
          AND rc.CONSTRAINT_NAME = tc.CONSTRAINT_NAME)) AS line
     FROM information_schema.TABLE_CONSTRAINTS tc
     WHERE tc.CONSTRAINT_SCHEMA = ?
       AND tc.CONSTRAINT_TYPE IN ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')`,
    [database],
  );
  return {
    columns: sorted(columns.map((row) => String(row.line))),
    constraints: sorted(constraints.map((row) => String(row.line))),
  };
}

/**
 * Drops and creates `database` again and makes it the connection's: an
 * empty database for the next step. The test's ledger already drops it at
 * the end.
 */
export async function resetMysql(
  client: mysql.Connection,
  database: string,
): Promise<void> {
  await client.query(
    `DROP DATABASE \`${database}\`; CREATE DATABASE \`${database}\`; USE \`${database}\``,
  );
}
