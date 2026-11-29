import { indexOf } from '../command/dictionary/index-cache.js';
import { readText } from '../command/dictionary/read.js';
import { noteWork } from '../command/work.js';
import { compareCodeUnits } from '../compare.js';
import { joinPath } from '../fs/path.js';
import type { ReadonlyModel } from '../model/types.js';
import { validateModel } from '../validate/index.js';
import type { FilePositions } from '../validate/issues.js';
import { field, indexed, listed } from '../validate/plain.js';
import { buildColumn, checkComment, checkText, DomainUses } from './columns.js';
import {
  type CheckedDialect,
  checkDialect,
  DialectFault,
} from './dialect-check.js';
import { finishDdlIssues } from './issues.js';
import { type KeyAttribute, tableKeys } from './keys.js';
import { type LinkEntity, linkForeignKeys } from './links.js';
import {
  checkColumns,
  checkIdentifier,
  checkNameGroups,
  type NamedColumn,
  type NamedObject,
  type NamedTable,
} from './names.js';
import {
  itemsOf,
  linkedSchemas,
  physicalNameOf,
  scopeOf,
  schemaOf,
} from './read.js';
import { cite, entityObject, header } from './text.js';
import type {
  DdlColumn,
  DdlDialect,
  DdlExport,
  DdlForeignKey,
  DdlIssue,
  DdlKey,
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
  /** The table and its keys as the name checks see them (FR-06 3). */
  named: NamedTable;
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

/** `{ schema?, name }` as a new object. */
function placeCopy(place: { schema?: string; name: string }) {
  const copy: { schema?: string; name: string } = { name: place.name };
  if (place.schema !== undefined) copy.schema = place.schema;
  return copy;
}

const keyCopy = (key: DdlKey): DdlKey => ({
  name: key.name,
  columns: [...key.columns],
});

/**
 * `table` as new objects all the way down (D-05): a dialect that changes
 * what it gets changes no other statement.
 */
function tableCopy(table: DdlTable): DdlTable {
  const columns: DdlColumn[] = [];
  for (const column of table.columns) {
    const copy: DdlColumn = { ...column };
    if (column.mapped !== undefined) copy.mapped = { ...column.mapped };
    if (column.default !== undefined) copy.default = { ...column.default };
    columns.push(copy);
  }
  const uniqueKeys: DdlKey[] = [];
  for (const key of table.uniqueKeys) uniqueKeys.push(keyCopy(key));
  const indexes: DdlKey[] = [];
  for (const key of table.indexes) indexes.push(keyCopy(key));
  const copy: DdlTable = {
    name: table.name,
    comment: table.comment,
    columns,
    uniqueKeys,
    indexes,
  };
  if (table.schema !== undefined) copy.schema = table.schema;
  if (table.primaryKey !== undefined) {
    copy.primaryKey = keyCopy(table.primaryKey);
  }
  return copy;
}

/** `foreignKey` as new objects (D-05): its table and reference are shared between foreign keys. */
function foreignKeyCopy(foreignKey: DdlForeignKey): DdlForeignKey {
  const copy: DdlForeignKey = {
    table: placeCopy(foreignKey.table),
    name: foreignKey.name,
    columns: [...foreignKey.columns],
    references: placeCopy(foreignKey.references),
    referencedColumns: [...foreignKey.referencedColumns],
  };
  if (foreignKey.onDelete !== undefined) copy.onDelete = foreignKey.onDelete;
  if (foreignKey.onUpdate !== undefined) copy.onUpdate = foreignKey.onUpdate;
  return copy;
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
function note(
  kind: 'ddl-object' | 'ddl-name' | 'ddl-issue' | 'ddl-text',
  cells: number,
) {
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
  const uses = new DomainUses();
  const entities = new Map<string, LinkEntity>();
  let objects = 0;
  let columns = 0;
  let primaryKeys = 0;
  let uniqueKeys = 0;
  let indexes = 0;
  let lookups = 0;

  for (const { file, data } of itemsOf(model, 'entities')) {
    objects += 1;
    const entityScope = scopeOf(data, 'both');
    if (entityScope === 'logical') continue;
    const schema = schemaOf(data);
    const entity = readText(data, 'id') ?? '';
    // A table of a linked schema is someone else's: only its foreign keys read it.
    if (schema !== undefined && linked.has(schema)) {
      if (!entities.has(entity)) {
        entities.set(entity, {
          linked: true,
          file,
          id: entity,
          data,
          scope: entityScope,
        });
      }
      continue;
    }
    const object = entityObject(entity);
    const at = (path: string, name: string) => ({
      file,
      path,
      object,
      field: name,
    });
    let name = physicalNameOf(data);
    if (name === undefined) {
      name = entity;
      issues.push({
        code: 'physical-name-missing',
        severity: 'warning',
        file,
        path: '',
        message: `${object}: no physical name; exported as "${cite(entity)}"`,
      });
    } else {
      checkText(name, at('/physical/name', 'physical/name'), issues);
    }
    checkIdentifier(dialect, name, 'table', { file, path: '', object }, issues);
    if (schema !== undefined) {
      checkText(schema, at('/physical/schema', 'physical/schema'), issues);
      checkIdentifier(
        dialect,
        schema,
        'schema',
        { file, path: '/physical/schema', object },
        issues,
      );
    }
    const comment = readText(data, 'name') ?? '';
    checkText(comment, at('/name', 'name'), issues);
    checkComment(
      dialect,
      comment,
      dialect.commentLimit?.table,
      { file, path: '/name', object },
      issues,
    );
    const built: DdlColumn[] = [];
    const columnNames: NamedColumn[] = [];
    const byId = new Map<string, KeyAttribute>();
    const migrated = new Map<string, Map<string, string>>();
    for (const [i, attribute] of indexed(field(data, 'attributes'))) {
      objects += 1;
      const id = readText(attribute, 'id') ?? '';
      const nullable = field(attribute, 'nullable');
      for (const from of listed(field(attribute, 'migratedFrom'))) {
        objects += 1;
        const link = readText(from, 'relationship');
        const source = readText(from, 'attribute');
        if (link === undefined || source === undefined) continue;
        let targets = migrated.get(link);
        if (targets === undefined) migrated.set(link, (targets = new Map()));
        if (!targets.has(source)) targets.set(source, id);
      }
      if (scopeOf(attribute, entityScope) === 'logical') {
        if (!byId.has(id)) byId.set(id, { index: i, keyable: true, nullable });
        continue;
      }
      const { column, keyable, compared } = buildColumn(
        dialect,
        index,
        attribute,
        { file, index: i, entity, attribute: id },
        issues,
        uses,
      );
      built.push(column);
      columnNames.push({ name: column.name, attribute: id, index: i });
      if (!byId.has(id)) {
        const known: KeyAttribute = { index: i, column, keyable, nullable };
        if (compared !== undefined) known.compared = compared;
        byId.set(id, known);
      }
    }
    if (built.length === 0) {
      issues.push({
        code: 'no-columns',
        severity: 'error',
        file,
        path: '',
        message: `${object}: no physical attributes; the export does not write a table without columns`,
      });
    }
    columns += built.length;
    lookups += checkColumns(dialect, columnNames, { file, entity }, issues);
    const keys = tableKeys(
      dialect,
      data,
      { file, entity, table: name },
      byId,
      issues,
    );
    objects += keys.cells;
    const table: DdlTable = {
      name,
      comment,
      columns: built,
      uniqueKeys: keys.uniqueKeys,
      indexes: keys.indexes,
    };
    if (keys.primaryKey !== undefined) {
      table.primaryKey = keys.primaryKey;
      primaryKeys += 1;
    }
    uniqueKeys += keys.uniqueKeys.length;
    indexes += keys.indexes.length;
    if (schema !== undefined) table.schema = schema;
    const tableName: NamedObject = {
      kind: 'table',
      name,
      file,
      path: '',
      object,
    };
    const named: NamedTable = { entity, objects: [tableName, ...keys.named] };
    if (schema !== undefined) named.schema = schema;
    tables.push({ table, entity, named });
    const reference: { schema?: string; name: string } = { name };
    if (schema !== undefined) reference.schema = schema;
    if (!entities.has(entity)) {
      entities.set(entity, {
        linked: false,
        file,
        id: entity,
        data,
        table: reference,
        attributes: byId,
        migrated,
      });
    }
  }
  uses.check(dialect, index, issues);
  const links = linkForeignKeys(dialect, index, model, entities, issues);
  objects += links.cells;
  const foreignKeys: DdlForeignKey[] = links.foreignKeys;
  tables.sort(compareTables);
  const namedTables: NamedTable[] = [];
  for (const { named } of tables) namedTables.push(named);
  lookups += checkNameGroups(dialect, namedTables, links.named, issues);
  note('ddl-object', objects);
  note('ddl-name', lookups);
  note('ddl-issue', issues.length);

  const finished = finishDdlIssues(issues, positions);
  if (finished.some((issue) => issue.severity === 'error')) {
    return { text: '', issues: finished, counts: zero() };
  }

  const pieces = [header(readText(manifestData, 'id') ?? '', dialect.id)];
  for (const { table } of tables) {
    pieces.push('\n');
    for (const statement of dialect.createTable(tableCopy(table))) {
      pieces.push(statement, ';\n');
    }
  }
  for (const foreignKey of foreignKeys) {
    pieces.push('\n');
    for (const statement of dialect.addForeignKey(foreignKeyCopy(foreignKey))) {
      pieces.push(statement, ';\n');
    }
  }
  let length = 0;
  for (const piece of pieces) length += piece.length;
  note('ddl-text', length);
  return {
    text: pieces.join(''),
    issues: finished,
    counts: {
      ...zero(),
      tables: tables.length,
      columns,
      primaryKeys,
      uniqueKeys,
      indexes,
      foreignKeys: foreignKeys.length,
    },
  };
}
