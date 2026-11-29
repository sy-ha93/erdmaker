import type { DictionaryIndex } from '../command/dictionary/dictionary-index.js';
import { readText } from '../command/dictionary/read.js';
import { resolveWith } from '../command/dictionary/resolve.js';
import { compareCodeUnits } from '../compare.js';
import type { DataType, ReferentialAction, Scope } from '../model/types.js';
import { field, indexed } from '../validate/plain.js';
import { keptParameters } from './column-type.js';
import { checkText, type ComparedType } from './columns.js';
import type { CheckedDialect } from './dialect-check.js';
import { asciiLower, trimSpaces } from './dialects/raw-type.js';
import type { KeyAttribute } from './keys.js';
import { checkIdentifier, type NamedForeignKey } from './names.js';
import { itemsOf, physicalNameOf, scopeOf, schemaOf } from './read.js';
import { attributeObject, cite, entityObject } from './text.js';
import type { DdlForeignKey, DdlIssue } from './types.js';

/** A table the export creates, as its foreign keys see it. */
export interface CreatedEntity {
  linked: false;
  file: string;
  id: string;
  data: unknown;
  table: { schema?: string; name: string };
  /** By attribute id: the first attribute of that id. */
  attributes: ReadonlyMap<string, KeyAttribute>;
  /** Link id → parent attribute id → the id of the attribute it migrates to. */
  migrated: ReadonlyMap<string, ReadonlyMap<string, string>>;
}

/** An entity of a linked schema: read only as far as a foreign key references it (FR-03). */
export interface LinkedEntity {
  linked: true;
  file: string;
  id: string;
  data: unknown;
  scope: Scope;
}

export type LinkEntity = CreatedEntity | LinkedEntity;

/** The keys of an entity a link may reference: by id, and its primary key. */
interface EntityKeys {
  byId: Map<string, ReferencedKey>;
  primary?: ReferencedKey;
}

interface ReferencedKey {
  id: string;
  scope: Scope;
  attributes: string[];
}

/** A referenced attribute: logical only, or its column's name and how its type is compared. */
type ParentColumn =
  | { logical: true }
  | {
      logical: false;
      name: string;
      /** `known`: whether a known type is wanted (else only a raw one is). */
      compared: (known: boolean) => ComparedType | undefined;
    };

/** A foreign key and what orders it (FR-07); `foreignKey` is absent when a pair has no column. */
interface BuiltForeignKey {
  table: { schema?: string; name: string };
  name: string;
  link: string;
  named: NamedForeignKey;
  foreignKey?: DdlForeignKey;
}

/** FR-07: the four keys of `referentialIntegrity` no DDL writes, in the order of the format. */
const NOT_EXPRESSED = [
  'parentInsert',
  'childInsert',
  'childUpdate',
  'childDelete',
] as const;

/** FR-07: the two keys that are written, and the `on` of each. */
const EXPRESSED = [
  ['parentDelete', 'delete'],
  ['parentUpdate', 'update'],
] as const;

const SPACES = /[ \t\n\r\f\v]+/g;

/** FR-07: runs of the white space of appendix B as one space, trimmed, ASCII letters lower case. */
const comparable = (text: string): string =>
  asciiLower(trimSpaces(text).replace(SPACES, ' '));

/** FR-07: child schema (none first), child table name, foreign key name, link id. */
function compareForeignKeys(a: BuiltForeignKey, b: BuiltForeignKey): number {
  const sa = a.table.schema;
  const sb = b.table.schema;
  if (sa === undefined && sb !== undefined) return -1;
  if (sa !== undefined && sb === undefined) return 1;
  return (
    compareCodeUnits(sa ?? '', sb ?? '') ||
    compareCodeUnits(a.table.name, b.table.name) ||
    compareCodeUnits(a.name, b.name) ||
    compareCodeUnits(a.link, b.link)
  );
}

/** A link of FR-07: a relationship that is not many-to-many, or a subtype member. */
interface Link {
  file: string;
  path: string;
  id: string;
  object: string;
  parent: string;
  child: string;
  parentKey?: string;
  /** The relationship's data; absent for a member, which has no actions. */
  relationship?: unknown;
}

/**
 * The foreign keys of FR-07 in their order, with the issues of the links
 * (FR-07, FR-08) and of many-to-many relationships pushed on `issues`,
 * and the cells read. A link whose child is a linked table is skipped;
 * a linked parent is read only as far as its foreign keys need it.
 */
export function linkForeignKeys(
  dialect: CheckedDialect,
  index: DictionaryIndex,
  model: unknown,
  entities: ReadonlyMap<string, LinkEntity>,
  issues: DdlIssue[],
): {
  foreignKeys: DdlForeignKey[];
  /** Every foreign key of a key that is not logical, in their order, for the name checks. */
  named: NamedForeignKey[];
  cells: number;
} {
  let cells = 0;
  const links: Link[] = [];
  const manyToMany: { file: string; id: string; data: unknown }[] = [];
  // Association entity → parent → the physical relationships, for FR-07 "다대다".
  const into = new Map<string, Map<string, number>>();
  for (const { file, data } of itemsOf(model, 'relationships')) {
    cells += 1;
    if (scopeOf(data, 'both') === 'logical') continue;
    const id = readText(data, 'id') ?? '';
    if (field(data, 'kind') === 'many-to-many') {
      manyToMany.push({ file, id, data });
      continue;
    }
    const parent = readText(data, 'parent') ?? '';
    const child = readText(data, 'child') ?? '';
    let parents = into.get(child);
    if (parents === undefined) into.set(child, (parents = new Map()));
    parents.set(parent, (parents.get(parent) ?? 0) + 1);
    const link: Link = {
      file,
      path: '',
      id,
      object: `relationship "${cite(id)}"`,
      parent,
      child,
      relationship: data,
    };
    const parentKey = readText(data, 'parentKey');
    if (parentKey !== undefined) link.parentKey = parentKey;
    links.push(link);
  }
  for (const { file, data } of itemsOf(model, 'subtypes')) {
    cells += 1;
    if (scopeOf(data, 'both') === 'logical') continue;
    const parent = readText(data, 'supertype') ?? '';
    for (const [i, member] of indexed(field(data, 'members'))) {
      cells += 1;
      const id = readText(member, 'id') ?? '';
      links.push({
        file,
        path: `/members/${i}`,
        id,
        object: `subtype member "${cite(id)}"`,
        parent,
        child: readText(member, 'entity') ?? '',
      });
    }
  }

  for (const { file, id, data } of manyToMany) {
    const problem = unresolved(data, entities, into);
    if (problem === undefined) continue;
    issues.push({
      code: 'many-to-many-unresolved',
      severity: 'error',
      file,
      path: problem.path,
      message: `relationship "${cite(id)}": ${problem.message}`,
    });
  }

  const reader = new ParentReader(dialect, index, issues);
  const writesForeignKeyNames = dialect.nameGroups.some((group) =>
    group.kinds.includes('foreignKey'),
  );
  const built: BuiltForeignKey[] = [];
  for (const link of links) {
    const child = entities.get(link.child);
    // A linked child is someone else's table: no foreign key, no check (decision 18).
    if (child === undefined || child.linked) continue;
    const parent = entities.get(link.parent);
    if (parent === undefined) continue;
    const key = reader.key(parent, link.parentKey);
    if (key === undefined) continue;
    const at = { file: link.file, path: link.path };
    if (key.scope === 'logical') {
      issues.push({
        code: 'foreign-key-not-physical',
        severity: 'error',
        ...at,
        message: `${link.object}: key "${cite(key.id)}" of entity "${cite(parent.id)}" is logical only, so there is nothing to reference`,
      });
      // No foreign key, so none of its checks (D-03, D-05): the actions are not looked at either.
      continue;
    }
    const table = reader.table(parent);
    const columns: string[] = [];
    const referenced: string[] = [];
    const notNull: string[] = [];
    let complete = true;
    const targets = child.migrated.get(link.id);
    for (const attribute of key.attributes) {
      cells += 1;
      const parentColumn = reader.column(parent, attribute);
      if (parentColumn.logical) {
        complete = false;
        issues.push({
          code: 'foreign-key-not-physical',
          severity: 'error',
          ...at,
          message: `${link.object}: attribute "${cite(`${parent.id}.${attribute}`)}" is logical only, so there is no column to reference`,
        });
        continue;
      }
      const targetId = targets?.get(attribute);
      const target =
        targetId === undefined ? undefined : child.attributes.get(targetId);
      if (targetId === undefined || target === undefined) continue;
      const column = target.column;
      if (column === undefined) {
        complete = false;
        issues.push({
          code: 'foreign-key-not-physical',
          severity: 'error',
          ...at,
          message: `${link.object}: attribute "${cite(`${child.id}.${targetId}`)}" is logical only, so the foreign key has no column for "${cite(`${parent.id}.${attribute}`)}"`,
        });
        continue;
      }
      columns.push(column.name);
      referenced.push(parentColumn.name);
      if (column.notNull) notNull.push(column.name);
      const mismatch = compareTypes(
        dialect,
        target.compared,
        parentColumn.compared,
      );
      if (mismatch !== undefined) {
        issues.push({
          code: 'foreign-key-type',
          severity: 'warning',
          file: child.file,
          path: `/attributes/${target.index}`,
          message: `${link.object}: column "${cite(column.name)}" of entity "${cite(child.id)}" has the type "${cite(mismatch.child)}", but the referenced column "${cite(parentColumn.name)}" of entity "${cite(parent.id)}" has "${cite(mismatch.parent)}"; the export cannot tell whether ${dialect.id} accepts this`,
        });
      }
    }
    const written = actions(dialect, link, issues);
    if (link.relationship !== undefined) {
      const integrity = field(link.relationship, 'referentialIntegrity');
      for (const [name] of EXPRESSED) {
        if (field(integrity, name) !== 'set-null') continue;
        for (const one of notNull) {
          issues.push({
            code: 'set-null-not-null',
            severity: 'error',
            file: link.file,
            path: `/referentialIntegrity/${name}`,
            message: `relationship "${cite(link.id)}": ${name} is set-null, but column "${cite(one)}" of entity "${cite(child.id)}" is NOT NULL`,
          });
        }
      }
    }
    const name =
      link.relationship === undefined
        ? undefined
        : physicalNameOf(link.relationship);
    if (name !== undefined && writesForeignKeyNames) {
      checkText(
        name,
        {
          file: link.file,
          path: '/physical/name',
          object: link.object,
          field: 'physical/name',
        },
        issues,
      );
    }
    const foreignKeyName = name ?? `${child.table.name}_${link.id}`;
    const place = { file: link.file, path: link.path, object: link.object };
    if (writesForeignKeyNames) {
      // A member has no physical name, so its name is always made.
      const made =
        name !== undefined
          ? undefined
          : link.relationship === undefined
            ? ('member' as const)
            : ('id' as const);
      checkIdentifier(
        dialect,
        foreignKeyName,
        'foreignKey',
        made === undefined ? place : { ...place, made },
        issues,
      );
    }
    const entry: BuiltForeignKey = {
      table: child.table,
      name: foreignKeyName,
      link: link.id,
      // D-05: a foreign key a logical pair keeps from the text still holds its name.
      named: {
        kind: 'foreignKey',
        name: foreignKeyName,
        ...place,
        entity: child.id,
      },
    };
    built.push(entry);
    if (!complete) continue;
    const foreignKey: DdlForeignKey = {
      table: child.table,
      name: foreignKeyName,
      columns,
      references: table,
      referencedColumns: referenced,
    };
    if (written.onDelete !== undefined) foreignKey.onDelete = written.onDelete;
    if (written.onUpdate !== undefined) foreignKey.onUpdate = written.onUpdate;
    entry.foreignKey = foreignKey;
  }
  built.sort(compareForeignKeys);
  const foreignKeys: DdlForeignKey[] = [];
  const named: NamedForeignKey[] = [];
  for (const one of built) {
    named.push(one.named);
    if (one.foreignKey !== undefined) foreignKeys.push(one.foreignKey);
  }
  return { foreignKeys, named, cells: cells + reader.cells };
}

/**
 * The referential actions of a relationship (FR-07): the text of
 * `parentDelete` and `parentUpdate`, `unsupported-action` and
 * `referential-action-limited` for each, and one
 * `referential-action-not-expressed` for the other keys written. A
 * member has none.
 */
function actions(
  dialect: CheckedDialect,
  link: Link,
  issues: DdlIssue[],
): { onDelete?: string; onUpdate?: string } {
  const out: { onDelete?: string; onUpdate?: string } = {};
  if (link.relationship === undefined) return out;
  const integrity = field(link.relationship, 'referentialIntegrity');
  const object = `relationship "${cite(link.id)}"`;
  for (const [name, on] of EXPRESSED) {
    const value = field(integrity, name);
    if (typeof value !== 'string') continue;
    const path = `/referentialIntegrity/${name}`;
    const action = dialect.referentialAction(
      value as ReferentialAction,
      on,
      link.parent === link.child,
    );
    if (action === undefined) {
      issues.push({
        code: 'unsupported-action',
        severity: 'error',
        file: link.file,
        path,
        message: `${object}: ${dialect.id} has no ${value} action for ${name}`,
      });
      continue;
    }
    if (action.note !== undefined) {
      issues.push({
        code: 'referential-action-limited',
        severity: 'warning',
        file: link.file,
        path,
        message: `${object}: ${action.note}`,
      });
    }
    if (on === 'delete') out.onDelete = action.text;
    else out.onUpdate = action.text;
  }
  const others: string[] = [];
  for (const name of NOT_EXPRESSED) {
    if (field(integrity, name) !== undefined) others.push(name);
  }
  if (others.length > 0) {
    issues.push({
      code: 'referential-action-not-expressed',
      severity: 'warning',
      file: link.file,
      path: '/referentialIntegrity',
      message: `${object}: ${others.join(', ')} cannot be expressed in DDL`,
    });
  }
  return out;
}

/**
 * FR-07: the compared forms of the two sides when they differ; `undefined`
 * when they are the same, both are known, or a side has no type.
 * `comparableType` is called for each raw side, the child's first.
 */
function compareTypes(
  dialect: CheckedDialect,
  child: ComparedType | undefined,
  parentOf: (known: boolean) => ComparedType | undefined,
): { child: string; parent: string } | undefined {
  if (child === undefined) return undefined;
  // Two known types are not compared, so a linked parent is mapped only for a raw child.
  const parent = parentOf('raw' in child);
  if (parent === undefined) return undefined;
  if ('known' in child && 'known' in parent) return undefined;
  const childForm = comparable(
    'raw' in child ? dialect.comparableType(child.raw) : child.known,
  );
  const parentForm = comparable(
    'raw' in parent ? dialect.comparableType(parent.raw) : parent.known,
  );
  return childForm === parentForm
    ? undefined
    : { child: childForm, parent: parentForm };
}

/**
 * FR-07 "다대다": why the many-to-many relationship `data` is not resolved,
 * the first of the three checks that fails; `undefined` when it is.
 */
function unresolved(
  data: unknown,
  entities: ReadonlyMap<string, LinkEntity>,
  into: ReadonlyMap<string, ReadonlyMap<string, number>>,
): { path: string; message: string } | undefined {
  const association = readText(data, 'resolvedBy');
  if (association === undefined) {
    return {
      path: '',
      message:
        'a many-to-many relationship has no table of its own; name an association entity in resolvedBy or set scope: logical',
    };
  }
  const named = `association entity "${cite(association)}"`;
  if (!entities.has(association)) {
    return { path: '/resolvedBy', message: `${named} is logical only` };
  }
  const parent = readText(data, 'parent') ?? '';
  const child = readText(data, 'child') ?? '';
  const from = into.get(association);
  const count = (end: string) => from?.get(end) ?? 0;
  for (const end of [parent, child]) {
    const needed = parent === child ? 2 : 1;
    if (count(end) < needed) {
      return {
        path: '/resolvedBy',
        message: `${named} has no physical relationship from entity "${cite(end)}"`,
      };
    }
  }
  return undefined;
}

/**
 * Reads what a link needs of its parent, once per entity: its keys, and for
 * a linked table its name and its referenced columns (FR-03), with the
 * name issues of what it reads.
 */
class ParentReader {
  cells = 0;
  private readonly keys = new Map<string, EntityKeys>();
  private readonly tables = new Map<
    string,
    { schema?: string; name: string }
  >();
  private readonly linkedAttributes = new Map<
    string,
    Map<string, { index: number; data: unknown }>
  >();
  private readonly columns = new Map<string, ParentColumn>();

  constructor(
    private readonly dialect: CheckedDialect,
    private readonly index: DictionaryIndex,
    private readonly issues: DdlIssue[],
  ) {}

  /** The key a link references: `parentKey`, else the primary key (R04). */
  key(entity: LinkEntity, parentKey: string | undefined) {
    let keys = this.keys.get(entity.id);
    if (keys === undefined) {
      keys = { byId: new Map() };
      for (const [, key] of indexed(field(entity.data, 'keys'))) {
        this.cells += 1;
        const id = readText(key, 'id') ?? '';
        const attributes: string[] = [];
        for (const [, attribute] of indexed(field(key, 'attributes'))) {
          if (typeof attribute === 'string') attributes.push(attribute);
        }
        const read = { id, scope: scopeOf(key, 'both'), attributes };
        if (!keys.byId.has(id)) keys.byId.set(id, read);
        if (keys.primary === undefined && field(key, 'kind') === 'primary') {
          keys.primary = read;
        }
      }
      this.keys.set(entity.id, keys);
    }
    return parentKey === undefined ? keys.primary : keys.byId.get(parentKey);
  }

  /** The referenced table: a created one's, or a linked one's name read once. */
  table(entity: LinkEntity): { schema?: string; name: string } {
    if (!entity.linked) return entity.table;
    let table = this.tables.get(entity.id);
    if (table !== undefined) return table;
    const object = entityObject(entity.id);
    const at = (path: string, name: string) => ({
      file: entity.file,
      path,
      object,
      field: name,
    });
    let name = physicalNameOf(entity.data);
    if (name === undefined) {
      name = entity.id;
      this.issues.push({
        code: 'physical-name-missing',
        severity: 'warning',
        file: entity.file,
        path: '',
        message: `${object}: no physical name; exported as "${cite(entity.id)}"`,
      });
    } else {
      checkText(name, at('/physical/name', 'physical/name'), this.issues);
    }
    checkIdentifier(
      this.dialect,
      name,
      'table',
      { file: entity.file, path: '', object },
      this.issues,
    );
    table = { name };
    const schema = schemaOf(entity.data);
    if (schema !== undefined) {
      checkText(schema, at('/physical/schema', 'physical/schema'), this.issues);
      checkIdentifier(
        this.dialect,
        schema,
        'schema',
        { file: entity.file, path: '/physical/schema', object },
        this.issues,
      );
      table.schema = schema;
    }
    this.tables.set(entity.id, table);
    return table;
  }

  /** A referenced attribute of the parent, as a column. */
  column(entity: LinkEntity, attribute: string): ParentColumn {
    if (!entity.linked) {
      const known = entity.attributes.get(attribute);
      const column = known?.column;
      if (known === undefined || column === undefined) return { logical: true };
      return {
        logical: false,
        name: column.name,
        compared: () => known.compared,
      };
    }
    const cached = this.columns.get(`${entity.id}\u0000${attribute}`);
    if (cached !== undefined) return cached;
    const read = this.linkedColumn(entity, attribute);
    this.columns.set(`${entity.id}\u0000${attribute}`, read);
    return read;
  }

  private linkedColumn(entity: LinkedEntity, attribute: string): ParentColumn {
    let attributes = this.linkedAttributes.get(entity.id);
    if (attributes === undefined) {
      attributes = new Map();
      for (const [i, one] of indexed(field(entity.data, 'attributes'))) {
        this.cells += 1;
        const id = readText(one, 'id');
        if (id !== undefined && !attributes.has(id)) {
          attributes.set(id, { index: i, data: one });
        }
      }
      this.linkedAttributes.set(entity.id, attributes);
    }
    const found = attributes.get(attribute);
    if (found === undefined) return { logical: true };
    if (scopeOf(found.data, entity.scope) === 'logical')
      return { logical: true };
    const at = `/attributes/${found.index}`;
    const object = attributeObject(attribute, entity.id);
    let name = physicalNameOf(found.data);
    if (name === undefined) {
      name = attribute;
      this.issues.push({
        code: 'physical-name-missing',
        severity: 'warning',
        file: entity.file,
        path: at,
        message: `${object}: no physical name; exported as "${cite(attribute)}"`,
      });
    } else {
      checkText(
        name,
        {
          file: entity.file,
          path: `${at}/physical/name`,
          object,
          field: 'physical/name',
        },
        this.issues,
      );
    }
    checkIdentifier(
      this.dialect,
      name,
      'column',
      { file: entity.file, path: at, object },
      this.issues,
    );
    let compared: { value: ComparedType | undefined } | undefined;
    return {
      logical: false,
      name,
      compared: (known) => {
        const resolved = resolveWith(this.index, found.data, this.dialect.id);
        if (resolved.kind === 'none') return undefined;
        if (resolved.kind === 'physical') return { raw: resolved.text };
        if (!known) return undefined;
        compared ??= { value: this.mapped(resolved.type) };
        return compared.value;
      },
    };
  }

  /**
   * FR-03: the type of a column of a linked table, for comparing only. A
   * logical type goes to `mapType` after its parameters are sorted out,
   * with no issue; `unsupported` is no type.
   */
  private mapped(type: DataType): ComparedType | undefined {
    const mapping = this.dialect.mapType(keptParameters(type, () => {}));
    return 'unsupported' in mapping ? undefined : { known: mapping.text };
  }
}
