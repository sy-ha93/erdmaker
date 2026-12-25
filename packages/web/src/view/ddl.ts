import {
  ddlDialects,
  ddlPrerequisites,
  exportDbml,
  exportDdl,
  exportMermaid,
  importDbml,
  importDdl,
  slugify,
  type DbmlImportIssue,
  type DdlExport,
  type DdlImport,
  type DdlPrerequisites,
  type DdlImportIssue,
  type ReadonlyModel,
} from '@erdmaker/core';

/** The dialects of the DDL dialog (ddl-screen FR-01). */
export type Dialect = 'postgresql' | 'mysql';

const isDialect = (name: string): name is Dialect =>
  name === 'postgresql' || name === 'mysql';

/** What the dialog exports (F15); the first two it imports too. */
export type Format = TextFormat | 'excel' | 'image' | 'html';
/** Those shown as a text first. */
export type TextFormat = 'ddl' | 'dbml' | 'mermaid';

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

/** Whether the text is DBML: an element that opens a block. */
export const isDbml = (text: string): boolean =>
  /^\s*(?:table|project|enum|ref|tablegroup)\b[^;(]*\{/im.test(text);

/** The DBMS a DBML text names, PostgreSQL when it names none: the core's own reading of it. */
export const dbmlDialect = (text: string): Dialect =>
  importDbml(text, { subjectAreas: false }).dialect;

const EXTENSION = {
  dbml: 'dbml',
  mermaid: 'mmd',
  excel: 'xlsx',
  html: 'html',
  svg: 'svg',
  png: 'png',
  pdf: 'pdf',
};

/** The name the exported file is saved under; `area` for a picture of one subject area. */
export function exportFileName(
  model: ReadonlyModel,
  kind: 'ddl' | keyof typeof EXTENSION,
  dialect?: Dialect,
  area?: string,
): string {
  const id = model.manifest?.data.id ?? 'model';
  const extension = kind === 'ddl' ? `${dialect}.sql` : EXTENSION[kind];
  return `${id}${area === undefined ? '' : `.${area}`}.${extension}`;
}

export interface ExportedText {
  text: string;
  issues: DdlExport['issues'];
  /** What the database must have before the DDL runs. */
  prerequisites?: DdlPrerequisites;
  /** Of the DDL and the DBML. */
  counts?: DdlExport['counts'];
}

/** The open model as a text in `format`. */
export function exportText(
  model: ReadonlyModel,
  format: TextFormat,
  dialect: Dialect,
  names: 'logical' | 'physical',
): ExportedText {
  if (format === 'ddl') {
    return {
      ...exportDdl(model, ddlDialects[dialect]),
      prerequisites: ddlPrerequisites(model, ddlDialects[dialect]),
    };
  }
  if (format === 'dbml') return exportDbml(model, dialect);
  return { text: exportMermaid(model, { names, dialect }), issues: [] };
}

export interface ReadText {
  model?: DdlImport['model'];
  issues: readonly (DdlImportIssue | DbmlImportIssue)[];
  counts: Omit<DdlImport['counts'], 'statements'>;
  /** Statements of a DDL that were not read. */
  skipped: number;
}

/** The core's import with the model named as the CLI names it (its FR-13). */
export function readText(
  text: string,
  format: 'ddl' | 'dbml',
  dialect: Dialect,
  name: string,
): ReadText {
  const modelName = name.trim() || 'model';
  const options = { modelName, modelId: slugify(modelName) || 'model' };
  if (format === 'dbml') {
    return { ...importDbml(text, { ...options, dialect }), skipped: 0 };
  }
  const result = importDdl(text, dialect, options);
  const { unparsed, unsupported } = result.counts.statements;
  return { ...result, skipped: unparsed + unsupported };
}
