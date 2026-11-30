import { compareImportIssues, LineIndex } from './issues.js';
import { splitStatements, type SplitStatement } from './statements.js';
import type {
  DdlImport,
  DdlImportCounts,
  DdlImportDialect,
  DdlImportIssue,
  DdlImportOptions,
} from './types.js';

/** Decision 37: the most UTF-16 code units the import reads. */
const INPUT_LIMIT = 67_108_864;

const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,62}$/;

const fail = (message: string): never => {
  throw new TypeError(`Cannot import: ${message}`);
};

interface Settings {
  modelId: string;
  modelName: string;
  subjectAreas: boolean;
}

/** The checks of FR-01's table, top to bottom. Each option is read once, in order. */
function settingsOf(
  text: unknown,
  dialect: unknown,
  options: unknown,
): Settings {
  if (typeof text !== 'string') fail('text is not a string');
  if (dialect !== 'mysql' && dialect !== 'postgresql') fail('unknown dialect');
  if (
    options !== undefined &&
    (typeof options !== 'object' || options === null || Array.isArray(options))
  ) {
    fail('options is not an object');
  }
  const given = (options ?? {}) as Record<string, unknown>;
  const modelId = given.modelId;
  const modelName = given.modelName;
  const subjectAreas = given.subjectAreas;
  if (
    modelId !== undefined &&
    (typeof modelId !== 'string' || !ID_PATTERN.test(modelId))
  ) {
    fail('modelId is not an id');
  }
  if (
    modelName !== undefined &&
    (typeof modelName !== 'string' || modelName === '')
  ) {
    fail('modelName is not a non-empty string');
  }
  if (subjectAreas !== undefined && typeof subjectAreas !== 'boolean') {
    fail('subjectAreas is not a boolean');
  }
  const id = (modelId as string | undefined) ?? 'imported';
  return {
    modelId: id,
    modelName: (modelName as string | undefined) ?? id,
    subjectAreas: (subjectAreas as boolean | undefined) ?? true,
  };
}

const emptyCounts = (): DdlImportCounts => ({
  statements: { imported: 0, ignored: 0, unsupported: 0, unparsed: 0 },
  entities: 0,
  attributes: 0,
  primaryKeys: 0,
  alternateKeys: 0,
  inversionKeys: 0,
  relationships: 0,
  subjectAreas: 0,
});

/**
 * Reads the DDL `text` of `dialect` into a model (FR-01). Pure: the result
 * is new on every call. Throws only the `TypeError`s of FR-01.
 */
export function importDdl(
  text: string,
  dialect: DdlImportDialect,
  options?: DdlImportOptions,
): DdlImport {
  settingsOf(text, dialect, options);
  const counts = emptyCounts();
  if (text.length > INPUT_LIMIT) {
    return {
      issues: [
        {
          code: 'input-too-large',
          severity: 'error',
          message: `the input has ${text.length} UTF-16 code units; the import reads at most ${INPUT_LIMIT}`,
        },
      ],
      counts,
    };
  }
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = new LineIndex(body);
  const issues: DdlImportIssue[] = [];
  const warn = (
    code: DdlImportIssue['code'],
    offset: number,
    message: string,
  ) => {
    issues.push({ code, severity: 'warning', ...lines.at(offset), message });
  };

  for (const statement of splitStatements(body, dialect)) {
    switch (statement.type) {
      case 'ignored':
        counts.statements.ignored += 1;
        break;
      case 'unsupported':
        counts.statements.unsupported += 1;
        warn(
          'unsupported-statement',
          statement.at,
          `${statement.label} is not imported`,
        );
        break;
      case 'unparsed':
        counts.statements.unparsed += 1;
        warn(
          'unparsed-statement',
          statement.at,
          `statement: ${statement.reason}`,
        );
        break;
      case 'read':
        readStatement(statement, counts);
        break;
    }
  }

  issues.push({
    code: 'no-tables',
    severity: 'error',
    message:
      'no table was imported: the input has no CREATE TABLE statement the import could read',
  });
  return { issues: issues.sort(compareImportIssues), counts };
}

/**
 * The one place the parser of the statements the import reads will take
 * (stage 2). Until then a read statement is counted and changes nothing.
 */
function readStatement(
  _statement: Extract<SplitStatement, { type: 'read' }>,
  counts: DdlImportCounts,
): void {
  counts.statements.imported += 1;
}
