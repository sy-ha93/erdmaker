import { compareCodeUnits } from '../../compare.js';
import { slugify } from '../../command/slug.js';
import type {
  AttributeData,
  EntityData,
  RelationshipData,
} from '../../model/types.js';
import type { ForeignKeyDef } from '../column.js';
import { giveNamedIds, IdNamespace, type Named } from '../ids.js';
import { quote } from '../issues.js';
import {
  foreignKeyLabel,
  labelOf,
  type Catalog,
  type Column,
  type Table,
} from '../tables.js';
import type { DdlImportDialect, DdlImportIssueCode } from '../types.js';
import type { ImportedKey } from './keys.js';

type Warn = (code: DdlImportIssueCode, at: number, message: string) => void;

/** An FK that is a relationship (FR-08): its pairs and the key it refers to. */
export interface Link {
  fk: ForeignKeyDef;
  child: Table;
  parent: Table;
  /** The pairs, as written: `children[k]` takes its value from `parents[k]`. */
  children: Column[];
  parents: Column[];
  /** The imported key of the parent whose columns are `parents` (step 6). */
  key: ImportedKey;
  identifying: boolean;
}

/** Steps of the structural tests (FR-15, stage 6 review); `importDdl` counts nothing. */
export interface ForeignKeyWork {
  steps: number;
}

/**
 * One text per set of columns, so that a key is found by its columns in a
 * map (FR-15, stage 6 review). The lists have no column twice (keys that do
 * are dropped, FKs that do are `foreign-key-invalid`).
 */
class ColumnSets {
  private readonly ids = new Map<Column, number>();

  of(columns: readonly Column[]): string {
    const ids = columns.map((column) => {
      let id = this.ids.get(column);
      if (id === undefined) {
        id = this.ids.size;
        this.ids.set(column, id);
      }
      return id;
    });
    return ids.sort((a, b) => a - b).join(',');
  }
}

/** A table's imported primary key, and per set of columns the key an FK refers to (PK first, then the first `alternate`). */
interface KeyIndex {
  primary?: ImportedKey;
  bySet: Map<string, ImportedKey>;
}

/**
 * Step 6 of FR-01: each FK of the remaining tables, in the order of the
 * input, becomes a relationship or is dropped for the first reason of
 * FR-08's table, with one issue. The keys are those of steps 2 and 3.
 */
export function resolveForeignKeys(
  remaining: readonly Table[],
  keyed: ReadonlyMap<Table, readonly ImportedKey[]>,
  catalog: Catalog,
  dialect: DdlImportDialect,
  warn: Warn,
  work: ForeignKeyWork = { steps: 0 },
): Link[] {
  const all = remaining.flatMap((child) =>
    child.foreignKeys.map((fk) => ({ fk, child })),
  );
  all.sort((a, b) => a.fk.order! - b.fk.order!);
  const links: Link[] = [];
  const column = (table: Table, name: string) =>
    table.columnIndex.get(catalog.columnKey(name));
  const sets = new ColumnSets();
  const indexes = new Map<Table, KeyIndex>();
  const indexOf = (table: Table): KeyIndex => {
    let index = indexes.get(table);
    if (index) return index;
    index = { bySet: new Map() };
    for (const key of keyed.get(table)!) {
      work.steps += 1;
      if (key.kind === 'primary') index.primary ??= key;
      if (key.kind === 'inversion') continue;
      const set = sets.of(key.columns);
      const before = index.bySet.get(set);
      if (!before || (before.kind !== 'primary' && key.kind === 'primary'))
        index.bySet.set(set, key);
    }
    indexes.set(table, index);
    return index;
  };
  const primaryOf = (table: Table) => indexOf(table).primary;

  for (const { fk, child } of all) {
    work.steps += 1;
    const at = fk.first.start;
    const label = foreignKeyLabel(fk, child);
    const parent = findParent(fk, child, catalog, dialect);
    if (!parent) {
      warn(
        'foreign-key-unknown-table',
        at,
        `${label}: table ${quote(labelOf(fk.parent))} is not defined in the input`,
      );
      continue;
    }
    const missing = (table: Table, name: string) =>
      warn(
        'unknown-column',
        at,
        `${label}: table ${quote(labelOf(table))} has no column ${quote(name)}`,
      );
    const children: Column[] = [];
    let lost = false;
    for (const name of fk.columns) {
      const found = column(child, name.value);
      if (!found) {
        missing(child, name.value);
        lost = true;
        break;
      }
      children.push(found);
    }
    if (lost) continue;
    let parents: Column[] = [];
    if (fk.parentColumns) {
      for (const name of fk.parentColumns) {
        const found = column(parent, name.value);
        if (!found) {
          missing(parent, name.value);
          lost = true;
          break;
        }
        parents.push(found);
      }
      if (lost) continue;
    } else {
      const primary = primaryOf(parent);
      if (!primary) {
        warn(
          'foreign-key-no-key',
          at,
          `${label}: table ${quote(labelOf(parent))} has no primary key`,
        );
        continue;
      }
      parents = [...primary.columns];
    }
    if (children.length !== parents.length) {
      warn(
        'foreign-key-invalid',
        at,
        `${label}: ${children.length} column(s) reference ${parents.length} column(s)`,
      );
      continue;
    }
    const twice = [children, parents]
      .map((list) => list.find((c, k) => list.indexOf(c) !== k))
      .find((c) => c !== undefined);
    if (twice) {
      warn(
        'foreign-key-invalid',
        at,
        `${label}: column ${quote(twice.name)} is listed twice`,
      );
      continue;
    }
    const key = indexOf(parent).bySet.get(sets.of(parents));
    if (!key) {
      warn(
        'foreign-key-no-key',
        at,
        `${label}: table ${quote(labelOf(parent))} has no primary key or unique key on (${parents.map((c) => c.name).join(', ')})`,
      );
      continue;
    }
    const itself = children.find((c, k) => c === parents[k]);
    if (itself) {
      warn(
        'foreign-key-not-representable',
        at,
        `${label}: column ${quote(itself.name)} references itself`,
      );
      continue;
    }
    const childPrimary = new Set(primaryOf(child)?.columns ?? []);
    const inPrimary = children.filter((c) => childPrimary.has(c)).length;
    if (
      inPrimary > 0 &&
      inPrimary < children.length &&
      childPrimary.size === 1
    ) {
      warn(
        'foreign-key-not-representable',
        at,
        `${label}: only part of it is in the primary key of table ${quote(labelOf(child))}, and that part is the whole primary key`,
      );
      continue;
    }
    links.push({
      fk,
      child,
      parent,
      children,
      parents,
      key,
      identifying: inPrimary === children.length,
    });
  }
  return links;
}

/** FR-03: the parent is looked for after the text; unqualified, as decision 40 says. */
function findParent(
  fk: ForeignKeyDef,
  child: Table,
  catalog: Catalog,
  dialect: DdlImportDialect,
): Table | undefined {
  if (fk.parent.schema !== undefined || dialect === 'postgresql') {
    return catalog.find(fk.parent, fk.searchPath ?? []);
  }
  // mysql: the schema of the child only.
  return catalog.find(
    child.schema === undefined
      ? { table: fk.parent.table }
      : { schema: child.schema, table: fk.parent.table },
    [],
  );
}

/**
 * Step 7 of FR-01 (decision 26, mysql only): an index named as the
 * constraint of an FK of its table that is a relationship, on the same
 * columns in the same order, is dropped silently.
 */
export function dropForeignKeyIndexes(
  links: readonly Link[],
  keyed: Map<Table, ImportedKey[]>,
  catalog: Catalog,
  work: ForeignKeyWork = { steps: 0 },
): void {
  // Per table, the columns of its named FKs by folded name (FR-15, stage 6 review).
  const named = new Map<Table, Map<string, Column[][]>>();
  for (const { fk, child, children } of links) {
    work.steps += 1;
    if (fk.name === undefined) continue;
    let names = named.get(child);
    if (!names) {
      names = new Map();
      named.set(child, names);
    }
    const name = catalog.columnKey(fk.name);
    const list = names.get(name);
    if (list) list.push(children);
    else names.set(name, [children]);
  }
  for (const [child, names] of named) {
    keyed.set(
      child,
      keyed.get(child)!.filter((key) => {
        work.steps += 1;
        if (key.kind !== 'inversion' || key.name === undefined) return true;
        const list = names.get(catalog.columnKey(key.name));
        return !list?.some(
          (children) =>
            key.columns.length === children.length &&
            key.columns.every((c, k) => c === children[k]),
        );
      }),
    );
  }
}

/**
 * Step 8 of FR-01 for relationships: FR-07's three groups in the namespace
 * of the model's relationships (files: decision 4), in the order of `links`
 * (the input's). The base of an unnamed one is `<parent>_<child>` (F03 FR-05).
 */
export function relationshipNames(
  links: readonly Link[],
  entityOf: (table: Table) => EntityData,
): { id: string; physicalName?: string }[] {
  const items = links.map(({ fk, child, parent }): Named => {
    const entity = entityOf(child);
    const named: Named = {
      order: fk.order!,
      table: child.name,
      unnamed: slugify(`${entityOf(parent).id}_${entity.id}`) || 'relationship',
      empty: 'relationship',
    };
    if (entity.physical?.schema !== undefined)
      named.schema = entity.physical.schema;
    if (fk.name !== undefined) named.name = fk.name;
    return named;
  });
  return giveNamedIds(items, new IdNamespace(true));
}

/** What step 12 needs of the model. */
export interface Migration {
  links: readonly Link[];
  ids: readonly { id: string; physicalName?: string }[];
  entityOf: (table: Table) => EntityData;
  attributeOf: (column: Column) => AttributeData;
  keyId: (key: ImportedKey) => string;
  keysOf: (table: Table) => readonly ImportedKey[];
}

/**
 * Step 12 of FR-01 for relationships (FR-08): the relationships, the
 * `migratedFrom` and `rolenamed` of their children, the cardinality, the
 * actions and `foreign-key-mixed-nullability`.
 */
export function buildRelationships(
  { links, ids, entityOf, attributeOf, keyId, keysOf }: Migration,
  warn: Warn,
  work: ForeignKeyWork = { steps: 0 },
): RelationshipData[] {
  // Per child, the column sets of its keys that are not `inversion` (FR-15, stage 6 review).
  const sets = new ColumnSets();
  const keySets = new Map<Table, Set<string>>();
  const keySetsOf = (table: Table): Set<string> => {
    let found = keySets.get(table);
    if (!found) {
      found = new Set();
      for (const other of keysOf(table)) {
        work.steps += 1;
        if (other.kind !== 'inversion') found.add(sets.of(other.columns));
      }
      keySets.set(table, found);
    }
    return found;
  };
  const relationships = links.map((link, k): RelationshipData => {
    work.steps += 1;
    const { fk, child, parent, children, key, identifying } = link;
    const data: RelationshipData = {
      id: ids[k]!.id,
      kind: identifying ? 'identifying' : 'non-identifying',
      parent: entityOf(parent).id,
      child: entityOf(child).id,
    };
    const cardinality: NonNullable<RelationshipData['cardinality']> = {};
    if (!identifying && children.some((c) => attributeOf(c).nullable !== false))
      cardinality.parent = 'zero-or-one';
    if (keySetsOf(child).has(sets.of(children)))
      cardinality.child = 'zero-or-one';
    if (cardinality.parent !== undefined || cardinality.child !== undefined)
      data.cardinality = cardinality;
    if (key.kind === 'alternate') data.parentKey = keyId(key);
    const actions: NonNullable<RelationshipData['referentialIntegrity']> = {};
    if (fk.onUpdate !== undefined)
      actions.parentUpdate = fk.onUpdate as NonNullable<
        typeof actions.parentUpdate
      >;
    if (fk.onDelete !== undefined)
      actions.parentDelete = fk.onDelete as NonNullable<
        typeof actions.parentDelete
      >;
    if (fk.onUpdate !== undefined || fk.onDelete !== undefined)
      data.referentialIntegrity = actions;
    const physicalName = ids[k]!.physicalName;
    if (physicalName !== undefined) data.physical = { name: physicalName };
    return data;
  });

  // migratedFrom, in relationship id order (one entry per relationship: FR-08 row 4).
  const sources = new Map<Column, { link: Link; k: number; pair: number }[]>();
  links.forEach((link, k) => {
    link.children.forEach((column, pair) => {
      const list = sources.get(column) ?? [];
      list.push({ link, k, pair });
      sources.set(column, list);
    });
  });
  for (const [column, list] of sources) {
    list.sort((a, b) => compareCodeUnits(ids[a.k]!.id, ids[b.k]!.id));
    const attribute = attributeOf(column);
    attribute.migratedFrom = list.map(({ link, k, pair }) => ({
      relationship: ids[k]!.id,
      attribute: attributeOf(link.parents[pair]!).id,
    }));
    const rolenamed = list.some(({ link, pair }) => {
      const source = attributeOf(link.parents[pair]!);
      return (
        link.parent === link.child ||
        source.name !== attribute.name ||
        source.physical?.name !== attribute.physical?.name
      );
    });
    if (rolenamed) attribute.rolenamed = true;
  }

  // FR-08: NOT NULL columns of zero-or-one relationships only, each column's sources seen once.
  const onlyZeroOrOne = new Map<Column, boolean>();
  links.forEach((link, k) => {
    if (relationships[k]!.cardinality?.parent !== 'zero-or-one') return;
    for (const column of link.children) {
      if (attributeOf(column).nullable !== false) continue;
      let all = onlyZeroOrOne.get(column);
      if (all === undefined) {
        all = sources.get(column)!.every(({ k: other }) => {
          work.steps += 1;
          return relationships[other]!.cardinality?.parent === 'zero-or-one';
        });
        onlyZeroOrOne.set(column, all);
      }
      if (!all) continue;
      warn(
        'foreign-key-mixed-nullability',
        link.fk.first.start,
        `${foreignKeyLabel(link.fk, link.child)}: column ${quote(column.name)} is NOT NULL but another column of the foreign key allows NULL; editing the relationship makes ${quote(column.name)} nullable`,
      );
    }
  });
  return relationships;
}
