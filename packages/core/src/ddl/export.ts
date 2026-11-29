import { indexOf } from '../command/dictionary/index-cache.js';
import { readText } from '../command/dictionary/read.js';
import { noteWork } from '../command/work.js';
import { compareCodeUnits } from '../compare.js';
import { joinPath } from '../fs/path.js';
import type { ReadonlyModel } from '../model/types.js';
import { validateModel } from '../validate/index.js';
import type { FilePositions } from '../validate/issues.js';
import { field, indexed } from '../validate/plain.js';
import { columnType } from './column-type.js';
import {
  type CheckedDialect,
  checkDialect,
  DialectFault,
} from './dialect-check.js';
import { finishDdlIssues } from './issues.js';
import {
  itemsOf,
  linkedSchemas,
  physicalNameOf,
  scopeOf,
  schemaOf,
} from './read.js';
import { attributeObject, cite, entityObject, header } from './text.js';
import type {
  DdlColumn,
  DdlDialect,
  DdlExport,
  DdlIssue,
  DdlTable,
} from './types.js';

const zero = (): DdlExport['counts'] => ({
  tables: 0,
  columns: 0,
  primaryKeys: 0,
  uniqueKeys: 0,
  indexes: 0,
  foreignKeys: 0,
});

/** A table to create and what orders it (FR-03). */
interface TableBuild {
  table: DdlTable;
  entity: string;
}

/** FR-03: schema (none first), table name, entity id; by code unit. */
function compareTables(a: TableBuild, b: TableBuild): number {
  const sa = a.table.schema;
  const sb = b.table.schema;
  if (sa === undefined && sb !== undefined) return -1;
  if (sa !== undefined && sb === undefined) return 1;
  return (
    compareCodeUnits(sa ?? '', sb ?? '') ||
    compareCodeUnits(a.table.name, b.table.name) ||
    compareCodeUnits(a.entity, b.entity)
  );
}

/** The answer with only `issue`: no text, nothing counted. */
function only(issue: DdlIssue, positions?: FilePositions): DdlExport {
  return {
    text: '',
    issues: finishDdlIssues([issue], positions),
    counts: zero(),
  };
}

/** A count of work, reported only when there is some (plan decision 5). */
function note(kind: 'ddl-object' | 'ddl-issue' | 'ddl-text', cells: number) {
  if (cells > 0) noteWork(kind, cells);
}

/**
 * The model's physical side as `CREATE TABLE` statements for `dialect`
 * (F06 FR-01): checks the dialect, then the model (`invalid-model`), reads
 * the tables and their columns (FR-03, FR-04) with the issues of FR-08,
 * and when no issue is an error, writes the text of FR-09. Pure: the same
 * model and dialect give the same answer, a new object each time; never
 * throws, and a fault of the dialect is the one `internal` issue.
 */
export function exportDdl(
  model: ReadonlyModel,
  dialect: DdlDialect,
  positions?: FilePositions,
): DdlExport {
  const dir = field(model, 'dir');
  const manifestFile = joinPath(
    typeof dir === 'string' ? dir : '',
    'model.yaml',
  );
  const fault = (message: string): DdlExport =>
    only(
      {
        code: 'internal',
        severity: 'error',
        file: manifestFile,
        path: '',
        message,
      },
      positions,
    );
  const checked = checkDialect(dialect);
  if ('malformed' in checked) {
    return fault(
      `DDL export failed: the dialect is malformed (${checked.malformed})`,
    );
  }
  try {
    return exportChecked(model, checked.dialect, manifestFile, positions);
  } catch (error) {
    if (error instanceof DialectFault) return fault(error.message);
    throw error;
  }
}

function exportChecked(
  model: ReadonlyModel,
  dialect: CheckedDialect,
  manifestFile: string,
  positions: FilePositions | undefined,
): DdlExport {
  const invalid = (message: string) =>
    only(
      {
        code: 'invalid-model',
        severity: 'error',
        file: manifestFile,
        path: '',
        message,
      },
      positions,
    );
  const manifest = field(model, 'manifest');
  if (manifest === undefined) {
    return invalid('the model has no model.yaml; DDL is not exported');
  }
  let errors = 0;
  for (const issue of validateModel(model)) {
    if (issue.severity === 'error') errors += 1;
  }
  if (errors > 0) {
    return invalid(
      `the model has ${errors} validation error(s); DDL is not exported`,
    );
  }

  const index = indexOf(model);
  const manifestData = field(manifest, 'data');
  const linked = linkedSchemas(manifestData);
  const issues: DdlIssue[] = [];
  const tables: TableBuild[] = [];
  let objects = 0;
  let columns = 0;

  for (const { file, data } of itemsOf(model, 'entities')) {
    objects += 1;
    const entityScope = scopeOf(data, 'both');
    if (entityScope === 'logical') continue;
    const schema = schemaOf(data);
    // A table of a linked schema is someone else's: nothing of it is read here.
    if (schema !== undefined && linked.has(schema)) continue;
    const entity = readText(data, 'id') ?? '';
    let name = physicalNameOf(data);
    if (name === undefined) {
      name = entity;
      issues.push({
        code: 'physical-name-missing',
        severity: 'warning',
        file,
        path: '',
        message: `${entityObject(entity)}: no physical name; exported as "${cite(entity)}"`,
      });
    }
    const built: DdlColumn[] = [];
    for (const [i, attribute] of indexed(field(data, 'attributes'))) {
      objects += 1;
      if (scopeOf(attribute, entityScope) === 'logical') continue;
      const id = readText(attribute, 'id') ?? '';
      let columnName = physicalNameOf(attribute);
      if (columnName === undefined) {
        columnName = id;
        issues.push({
          code: 'physical-name-missing',
          severity: 'warning',
          file,
          path: `/attributes/${i}`,
          message: `${attributeObject(id, entity)}: no physical name; exported as "${cite(id)}"`,
        });
      }
      const type = columnType(
        dialect,
        index,
        attribute,
        { file, index: i, entity, attribute: id },
        issues,
      );
      const column: DdlColumn = {
        name: columnName,
        type: type?.text ?? '',
        notNull: field(attribute, 'nullable') === false,
        comment: readText(attribute, 'name') ?? '',
      };
      if (type?.mapped !== undefined) column.mapped = type.mapped;
      built.push(column);
    }
    if (built.length === 0) {
      issues.push({
        code: 'no-columns',
        severity: 'error',
        file,
        path: '',
        message: `${entityObject(entity)}: no physical attributes; the export does not write a table without columns`,
      });
    }
    columns += built.length;
    const table: DdlTable = {
      name,
      comment: readText(data, 'name') ?? '',
      columns: built,
      uniqueKeys: [],
      indexes: [],
    };
    if (schema !== undefined) table.schema = schema;
    tables.push({ table, entity });
  }
  note('ddl-object', objects);
  note('ddl-issue', issues.length);

  const finished = finishDdlIssues(issues, positions);
  if (finished.some((issue) => issue.severity === 'error')) {
    return { text: '', issues: finished, counts: zero() };
  }

  tables.sort(compareTables);
  const pieces = [header(readText(manifestData, 'id') ?? '', dialect.id)];
  for (const { table } of tables) {
    pieces.push('\n');
    for (const statement of dialect.createTable(table)) {
      pieces.push(statement, ';\n');
    }
  }
  let length = 0;
  for (const piece of pieces) length += piece.length;
  note('ddl-text', length);
  return {
    text: pieces.join(''),
    issues: finished,
    counts: { ...zero(), tables: tables.length, columns },
  };
}
