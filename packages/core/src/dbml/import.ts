import { importDdl } from '../ddl-import/import.js';
import { compareImportIssues, LineIndex } from '../ddl-import/issues.js';
import type {
  DdlImport,
  DdlImportCounts,
  DdlImportDialect,
  DdlImportIssue,
  DdlImportIssueCode,
  DdlImportOptions,
} from '../ddl-import/types.js';
import { EXPORT_HEADER } from './export.js';
import { lowerDbml } from './lower.js';
import { parseDbml } from './parser.js';

export interface DbmlImportOptions extends DdlImportOptions {
  /** The DBMS of the types. The text's `database_type` when not given, else PostgreSQL. */
  dialect?: DdlImportDialect;
}

/** A problem of the import: `importDdl`'s, at its place in the DBML, or one of the DBML. */
export interface DbmlImportIssue extends Omit<DdlImportIssue, 'code'> {
  code:
    | DdlImportIssueCode
    | 'unparsed-dbml'
    | 'unsupported-dbml'
    | 'dialect-assumed'
    | 'enum-not-imported';
}

export interface DbmlImport {
  /** Only when there is no error. */
  model?: DdlImport['model'];
  /** The DBMS the types were read as. */
  dialect: DdlImportDialect;
  issues: DbmlImportIssue[];
  counts: Omit<DdlImportCounts, 'statements'>;
}

const INPUT_LIMIT = 67_108_864;

function dialectOf(databaseType: string): DdlImportDialect | undefined {
  if (/postgres/i.test(databaseType)) return 'postgresql';
  return /mysql|mariadb/i.test(databaseType) ? 'mysql' : undefined;
}

/**
 * Reads DBML into a new model (F15), as `importDdl` reads the DDL that
 * says the same. What a model has no place for is told and left out. Throws
 * only the `TypeError`s of `importDdl`.
 */
export function importDbml(
  text: string,
  { dialect: given, ...options }: DbmlImportOptions = {},
): DbmlImport {
  if (typeof text !== 'string') {
    throw new TypeError('Cannot import: text is not a string');
  }
  const large = text.length > INPUT_LIMIT;
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const read = parseDbml(large ? '' : body);
  const lines = new LineIndex(body);
  const issues: DbmlImportIssue[] = read.problems.map(
    ({ kind, at, message }) => ({
      code: `${kind}-dbml`,
      severity: 'warning',
      ...lines.at(at),
      message,
    }),
  );
  if (body.startsWith(EXPORT_HEADER)) {
    for (const { index } of body.matchAll(/^\/\/ Ref /gm)) {
      issues.push({
        code: 'unsupported-dbml',
        severity: 'warning',
        ...lines.at(index),
        message:
          'a foreign key to a table of another schema that the export left out is not imported',
      });
    }
  }
  let dialect = given ?? dialectOf(read.databaseType ?? '');
  if (dialect === undefined) {
    dialect = 'postgresql';
    if (!large) {
      issues.push({
        code: 'dialect-assumed',
        severity: 'warning',
        message:
          'the text does not say MySQL or PostgreSQL (database_type); its types are read as PostgreSQL',
      });
    }
  }
  if (dialect === 'postgresql' && read.enums.length > 0) {
    issues.push({
      code: 'enum-not-imported',
      severity: 'warning',
      message: `${read.enums.length} enum(s) are not imported; columns keep the name as their type, and the exported DDL needs the type to exist`,
    });
  }
  const lowered = lowerDbml(read, dialect);
  const result = importDdl(lowered.text, dialect, options);
  for (const issue of result.issues) {
    const { code, severity, line } = issue;
    const at = line === undefined ? undefined : lowered.origins[line - 1];
    issues.push({
      code,
      severity,
      message: issue.message,
      ...(at === undefined ? {} : lines.at(at)),
      ...(issue.code === 'no-tables'
        ? {
            message:
              'no table was imported: the input has no Table the import could read',
          }
        : {}),
    });
  }
  if (large) {
    issues.splice(0, issues.length, {
      code: 'input-too-large',
      severity: 'error',
      message: `the input has ${text.length} UTF-16 code units; the import reads at most ${INPUT_LIMIT}`,
    });
  }
  return {
    ...(result.model === undefined ? {} : { model: result.model }),
    dialect,
    issues: issues.sort((a, b) =>
      compareImportIssues(a as DdlImportIssue, b as DdlImportIssue),
    ),
    counts: countsOf(result.counts),
  };
}

/** The counts without those of DDL statements the DBML never had. */
function countsOf(counts: DdlImportCounts): DbmlImport['counts'] {
  const kept: Partial<DdlImportCounts> = { ...counts };
  delete kept.statements;
  return kept as DbmlImport['counts'];
}
