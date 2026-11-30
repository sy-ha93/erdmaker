import type mysql from 'mysql2/promise';
import type pg from 'pg';
import type { DdlExport } from '../../ddl/types.js';
import type { DdlImport } from '../../ddl-import/types.js';

/**
 * What the DB tests of F07 ask a database's catalog (FR-14): the five
 * counts that `importDdl` and `exportDdl` also give, whether a column is
 * NOT NULL, and a foreign key's `DELETE_RULE`. PostgreSQL counts every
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
 * Drops every schema of the connected PostgreSQL database but the system
 * ones and makes `public` again: an empty database for the next step.
 */
export async function resetPostgres(client: pg.Client): Promise<void> {
  const { rows } = await client.query<{ name: string }>(
    `SELECT n.nspname AS name FROM pg_namespace n WHERE ${USER_SCHEMAS}`,
  );
  const drops = rows.map(
    (row) => `DROP SCHEMA "${row.name.replaceAll('"', '""')}" CASCADE;`,
  );
  await client.query(`${drops.join('\n')}\nCREATE SCHEMA public;`);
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
