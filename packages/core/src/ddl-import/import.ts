import { compareCodeUnits } from '../compare.js';
import type { Model } from '../model/types.js';
import { validateModel } from '../validate/index.js';
import { defaultOf } from './build/defaults.js';
import {
  addSerialKeys,
  buildKeys,
  resolveKeys,
  warnKeyOptions,
  type ImportedKey,
} from './build/keys.js';
import { buildEntities } from './build/entities.js';
import { declaresAutoIncrement } from './build/nullability.js';
import {
  nextvalCalls,
  restoreSerials,
  unfoldSerial,
  type Typing,
} from './build/serial.js';
import { applyType, inputTypeOf } from './build/types.js';
import { Unparsed } from './cursor.js';
import { compareImportIssues, LineIndex, quote } from './issues.js';
import { parseStatement, STATEMENT_LABELS } from './parser.js';
import { splitStatements } from './statements.js';
import { Catalog, labelOf, type Column, type Table } from './tables.js';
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
  const settings = settingsOf(text, dialect, options);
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

  const catalog = new Catalog(dialect, warn);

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
        if (statement.remember) catalog.remember(statement.remember);
        break;
      case 'unparsed':
        counts.statements.unparsed += 1;
        warn(
          'unparsed-statement',
          statement.at,
          `statement: ${statement.reason}`,
        );
        break;
      case 'read': {
        const parsed = parseStatement(
          statement.read,
          statement.tokens,
          dialect,
        );
        if (parsed instanceof Unparsed) {
          counts.statements.unparsed += 1;
          warn(
            'unparsed-statement',
            parsed.at,
            `${STATEMENT_LABELS[statement.read]}: ${parsed.reason}`,
          );
        } else {
          counts.statements.imported += 1;
          catalog.apply(parsed);
        }
        break;
      }
    }
  }

  const remaining = catalog.remaining();
  if (remaining.length === 0) {
    issues.push({
      code: 'no-tables',
      severity: 'error',
      message:
        'no table was imported: the input has no CREATE TABLE statement the import could read',
    });
    return { issues: issues.sort(compareImportIssues), counts };
  }

  // Step 2: the keys, with the columns at the end of the text.
  const keyed = new Map<Table, ImportedKey[]>();
  const inPrimaryKey = new Set<Column>();
  for (const table of remaining) {
    const imported = resolveKeys(
      table,
      (name) => table.columnIndex.get(catalog.columnKey(name)),
      warn,
    );
    for (const key of imported) {
      if (key.kind === 'primary') {
        for (const column of key.columns) inPrimaryKey.add(column);
      }
    }
    keyed.set(table, imported);
  }
  // Steps 3 to 5, then 7 and 8, then 10, then 11.
  const typings = new Map<Column, Typing>();
  for (const table of remaining) {
    for (const column of table.columns) {
      const input = inputTypeOf(column);
      const unfolded =
        dialect === 'mysql'
          ? unfoldSerial(input)
          : { pieces: input, serial: false };
      const notNull = column.notNull || inPrimaryKey.has(column);
      typings.set(column, {
        table,
        column,
        pieces: unfolded.pieces,
        serial: unfolded.serial,
        notNull,
        required: notNull || declaresAutoIncrement(input, dialect),
        restored: false,
      });
    }
    addSerialKeys(
      table,
      keyed.get(table)!,
      (column) => typings.get(column)!.serial,
      (a, b) => catalog.columnKey(a) === catalog.columnKey(b),
    );
  }
  if (dialect === 'postgresql') restoreSerials([...typings.values()], catalog);
  for (const table of remaining) warnKeyOptions(table, keyed.get(table)!, warn);
  const built = buildEntities(
    remaining,
    dialect,
    (column) => typings.get(column)!.required,
  );
  for (const { table, entity } of built) {
    const attributeIds = new Map<Column, string>();
    table.columns.forEach((column, k) => {
      attributeIds.set(column, entity.attributes[k]!.id);
    });
    const keys = buildKeys(table, keyed.get(table)!, (column) =>
      attributeIds.get(column)!,
    );
    if (keys.length > 0) entity.keys = keys;
  }
  for (const { table, entity } of built) {
    table.columns.forEach((column, k) => {
      applyType(entity.attributes[k]!, typings.get(column)!.pieces, dialect);
    });
  }
  // Step 11.
  for (const { table, entity } of built) {
    table.columns.forEach((column, k) => {
      if (!column.default || typings.get(column)!.restored) return;
      const attribute = entity.attributes[k]!;
      const value = defaultOf(column.default, attribute, dialect);
      if (value === undefined) return;
      attribute.default = value;
      // D-06 (stage 4 review): a call of nextval anywhere in the expression.
      if (
        dialect === 'postgresql' &&
        typeof value === 'object' &&
        nextvalCalls(column.default).length > 0
      ) {
        warn(
          'sequence-not-imported',
          column.definition.name.token.start,
          `column ${quote(labelOf(table))}.${quote(column.name)}: the default ${quote(value.expression)} uses a sequence, and sequences are not imported; the exported DDL needs that sequence to exist`,
        );
      }
    });
  }
  const model: Model = {
    dir: '',
    manifest: {
      file: 'model.yaml',
      data: {
        formatVersion: '0.1',
        id: settings.modelId,
        name: settings.modelName,
        targets: [{ dbms: dialect }],
      },
    },
    entities: built
      .map(({ entity }) => ({
        file: `entities/${entity.id}.yaml`,
        data: entity,
      }))
      .sort((a, b) => compareCodeUnits(a.data.id, b.data.id)),
    relationships: [],
    subtypes: [],
    subjectAreas: [],
    layouts: [],
    dictionaries: [],
  };
  const invalid = validateModel(model).filter(
    (issue) => issue.severity === 'error',
  ).length;
  if (invalid > 0) {
    issues.push({
      code: 'internal',
      severity: 'error',
      message: `DDL import failed: the result has ${invalid} validation error(s)`,
    });
    return { issues: issues.sort(compareImportIssues), counts };
  }
  counts.entities = model.entities.length;
  for (const { data } of model.entities) {
    counts.attributes += data.attributes.length;
    for (const key of data.keys ?? []) {
      if (key.kind === 'primary') counts.primaryKeys += 1;
      else if (key.kind === 'alternate') counts.alternateKeys += 1;
      else counts.inversionKeys += 1;
    }
  }
  return { model, issues: issues.sort(compareImportIssues), counts };
}
