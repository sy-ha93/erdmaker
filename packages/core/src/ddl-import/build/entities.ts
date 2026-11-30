import { compareCodeUnits } from '../../compare.js';
import { fitId, slugify } from '../../command/slug.js';
import { asciiLower } from '../../ddl/dialects/raw-type.js';
import type { AttributeData, EntityData } from '../../model/types.js';
import { IdNamespace } from '../ids.js';
import type { Column, Table } from '../tables.js';
import type { DdlImportDialect } from '../types.js';
import { logicalName } from './names.js';

/** A remaining table and its entity. */
export interface Built {
  table: Table;
  entity: EntityData;
}

/**
 * Steps 1, 8 and 12 of FR-01 for entities and attributes: the remaining
 * tables in the order of FR-04, MySQL's spelling of a schema (decision 54),
 * the ids of entities and attributes, the logical names and the
 * `nullable: false` of step 4.
 */
export function buildEntities(
  remaining: readonly Table[],
  dialect: DdlImportDialect,
  required: (column: Column) => boolean,
): Built[] {
  const spelling = new Map<string, string>();
  const schemaOf = (table: Table): string | undefined => {
    if (table.schema === undefined) return undefined;
    if (dialect === 'postgresql') return table.schema;
    const key = asciiLower(table.schema);
    // `remaining` is in creation order: the first table gives the spelling.
    if (!spelling.has(key)) spelling.set(key, table.schema);
    return spelling.get(key);
  };
  const tables = remaining.map((table) => ({ table, schema: schemaOf(table) }));
  tables.sort(
    (a, b) =>
      Number(a.schema !== undefined) - Number(b.schema !== undefined) ||
      compareCodeUnits(a.schema ?? '', b.schema ?? '') ||
      compareCodeUnits(a.table.name, b.table.name),
  );

  const schemasByName = new Map<string, Set<string | undefined>>();
  for (const { table, schema } of tables) {
    const set = schemasByName.get(table.name) ?? new Set();
    set.add(schema);
    schemasByName.set(table.name, set);
  }

  const entityIds = new IdNamespace(true);
  return tables.map(({ table, schema }) => {
    let base = slugify(table.name) || 'entity';
    const schemaSlug = schema === undefined ? '' : slugify(schema);
    if (schemasByName.get(table.name)!.size > 1 && schemaSlug !== '') {
      base = fitId(`${schemaSlug}_${base}`);
    }
    const attributeIds = new IdNamespace(false);
    const attributes = table.columns.map((column): AttributeData => {
      const attribute: AttributeData = {
        id: attributeIds.give(slugify(column.name) || 'attribute'),
        ...logicalName(column.comment, column.name),
      };
      if (required(column)) attribute.nullable = false;
      attribute.physical = { name: column.name };
      return attribute;
    });
    const physical: EntityData['physical'] = { name: table.name };
    if (schema !== undefined) physical.schema = schema;
    const entity: EntityData = {
      id: entityIds.give(base),
      ...logicalName(table.comment, table.name),
      physical,
      attributes,
    };
    return { table, entity };
  });
}
