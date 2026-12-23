import { importDdl, slugify, type ReadonlyModel } from '@erdmaker/core';

/** The dialects of the DDL dialog (ddl-screen FR-01). */
export type Dialect = 'postgresql' | 'mysql';

const isDialect = (name: string): name is Dialect =>
  name === 'postgresql' || name === 'mysql';

/** The first of the model's targets that is one of the two; else PostgreSQL. */
export function dialectOf(model: ReadonlyModel | undefined): Dialect {
  for (const { dbms } of model?.manifest?.data.targets ?? []) {
    if (isDialect(dbms)) return dbms;
  }
  return 'postgresql';
}

/** MySQL's own marks in a DDL text: a quoting backtick or a table's engine. */
export const guessDialect = (text: string): Dialect =>
  /`|\bengine\s*=/i.test(text) ? 'mysql' : 'postgresql';

/** The name the exported text is saved under. */
export const ddlFileName = (model: ReadonlyModel, dialect: Dialect): string =>
  `${model.manifest?.data.id ?? 'model'}.${dialect}.sql`;

/** `importDdl` with the model named as the CLI names it (its FR-13). */
export function readDdl(text: string, dialect: Dialect, name: string) {
  const modelName = name.trim() || 'model';
  return importDdl(text, dialect, {
    modelName,
    modelId: slugify(modelName) || 'model',
  });
}
