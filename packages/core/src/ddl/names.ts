import type { CheckedDialect } from './dialect-check.js';
import { attributeObject, cite, codePoints } from './text.js';
import type { DdlIssue, DdlNameKind } from './types.js';

/** Where a name is and what made it (FR-06, FR-08). */
export interface NamePlace {
  file: string;
  path: string;
  /** `<객체>` of FR-08. */
  object: string;
  /** A made name: of the table name and a key or relationship id, or of a member id. */
  made?: 'id' | 'member';
}

/** The tails of `identifier-too-long` for a made name (FR-08). */
const MADE: Readonly<Record<NonNullable<NamePlace['made']>, string>> = {
  id: '; it is made of the table name and the id: give it a physical name',
  member:
    '; it is made of the table name and the member id, and a member has no physical name',
};

/** The UTF-8 bytes of `text`; a lone surrogate counts as the 3 of U+FFFD. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (let at = 0; at < text.length; at += 1) {
    const unit = text.charCodeAt(at);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = text.charCodeAt(at + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        at += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

/**
 * FR-06 1 and 2 for one name: `identifier-too-long` over the dialect's
 * limit, `identifier-not-allowed` when the dialect gives a reason.
 */
export function checkIdentifier(
  dialect: CheckedDialect,
  name: string,
  kind: 'schema' | 'column' | DdlNameKind,
  place: NamePlace,
  issues: DdlIssue[],
): void {
  const { max, unit } = dialect.identifierLimit;
  const length = unit === 'bytes' ? utf8Length(name) : codePoints(name);
  if (length > max) {
    issues.push({
      code: 'identifier-too-long',
      severity: 'error',
      file: place.file,
      path: place.path,
      message: `${place.object}: name "${cite(name)}" is ${length} ${unit} long; ${dialect.id} allows ${max}${place.made === undefined ? '' : MADE[place.made]}`,
    });
  }
  const reason = dialect.identifierProblem(name, kind);
  if (reason !== undefined) {
    issues.push({
      code: 'identifier-not-allowed',
      severity: 'error',
      file: place.file,
      path: place.path,
      message: `${place.object}: ${dialect.id} does not allow the name "${cite(name)}": it ${reason}`,
    });
  }
}

/** A column of a table, for FR-06 3 (가). */
export interface NamedColumn {
  name: string;
  attribute: string;
  index: number;
}

/**
 * FR-06 3 (가): the column names of one table in attribute order; each
 * after the first of its `nameKey` is a `duplicate-name` naming the first.
 * Gives the look-ups made.
 */
export function checkColumns(
  dialect: CheckedDialect,
  columns: readonly NamedColumn[],
  place: { file: string; entity: string },
  issues: DdlIssue[],
): number {
  const first = new Map<string, string>();
  for (const column of columns) {
    const key = dialect.nameKey(column.name);
    const earlier = first.get(key);
    if (earlier === undefined) {
      first.set(key, column.attribute);
      continue;
    }
    issues.push({
      code: 'duplicate-name',
      severity: 'error',
      file: place.file,
      path: `/attributes/${column.index}`,
      message: `${attributeObject(column.attribute, place.entity)}: column name "${cite(column.name)}" is already used by attribute "${cite(earlier)}"`,
    });
  }
  return columns.length;
}

/** An object with a name in a name group: a table, a key or a foreign key. */
export interface NamedObject {
  kind: DdlNameKind;
  name: string;
  file: string;
  path: string;
  object: string;
}

/** A table as the name checks see it: its schema, then its objects in the order of the text. */
export interface NamedTable {
  entity: string;
  schema?: string;
  /** The table name, the primary key, the alternate keys, the inversion keys. */
  objects: readonly NamedObject[];
}

/** A foreign key, of the table of entity `entity`. */
export interface NamedForeignKey extends NamedObject {
  entity: string;
}

interface Walked {
  object: NamedObject;
  /** The place of the table in `tables`. */
  table: number;
}

/**
 * FR-06 3 (나) and 4: walks the objects in the order of the text (the
 * tables in their order, each with its keys, then the foreign keys in
 * their order) and pushes one `duplicate-name` for an object whose name a
 * group already holds, and one `ambiguous-schema` for an object of a table
 * without a schema whose name a table with one also holds in a schema
 * group. The one named is the first in the text. Gives the look-ups made.
 */
export function checkNameGroups(
  dialect: CheckedDialect,
  tables: readonly NamedTable[],
  foreignKeys: readonly NamedForeignKey[],
  issues: DdlIssue[],
): number {
  const groupsOf = new Map<DdlNameKind, number[]>();
  dialect.nameGroups.forEach((group, g) => {
    for (const kind of group.kinds) {
      let list = groupsOf.get(kind);
      if (list === undefined) groupsOf.set(kind, (list = []));
      if (!list.includes(g)) list.push(g);
    }
  });
  const tableOf = new Map<string, number>();
  const schemaKeys: (string | undefined)[] = [];
  const walked: Walked[] = [];
  tables.forEach((table, t) => {
    if (!tableOf.has(table.entity)) tableOf.set(table.entity, t);
    schemaKeys.push(
      table.schema === undefined ? undefined : dialect.nameKey(table.schema),
    );
    for (const object of table.objects) walked.push({ object, table: t });
  });
  for (const foreignKey of foreignKeys) {
    const t = tableOf.get(foreignKey.entity);
    if (t !== undefined) walked.push({ object: foreignKey, table: t });
  }

  let lookups = 0;
  const keys: string[] = [];
  for (const { object } of walked) {
    keys.push(groupsOf.has(object.kind) ? dialect.nameKey(object.name) : '');
  }
  const space = (g: number, t: number, key: string): string =>
    dialect.nameGroups[g]!.within === 'schema'
      ? JSON.stringify([g, 's', schemaKeys[t] ?? null, key])
      : JSON.stringify([g, 't', t, key]);

  const first = new Map<string, number>();
  walked.forEach(({ object, table }, at) => {
    const groups = groupsOf.get(object.kind);
    if (groups === undefined) return;
    let earliest: number | undefined;
    for (const g of groups) {
      const name = space(g, table, keys[at]!);
      lookups += 1;
      const found = first.get(name);
      if (found === undefined) first.set(name, at);
      else if (earliest === undefined || found < earliest) earliest = found;
    }
    if (earliest === undefined) return;
    issues.push({
      code: 'duplicate-name',
      severity: 'error',
      file: object.file,
      path: object.path,
      message: `${object.object}: name "${cite(object.name)}" is already used by ${walked[earliest]!.object.object}`,
    });
  });

  // Decision 38: against the first of each name in a table with a schema.
  const scoped = new Map<string, number>();
  walked.forEach(({ object, table }, at) => {
    if (tables[table]!.schema === undefined) return;
    for (const g of groupsOf.get(object.kind) ?? []) {
      if (dialect.nameGroups[g]!.within !== 'schema') continue;
      const name = JSON.stringify([g, keys[at]!]);
      lookups += 1;
      if (!scoped.has(name)) scoped.set(name, at);
    }
  });
  walked.forEach(({ object, table }, at) => {
    if (tables[table]!.schema !== undefined) return;
    let earliest: number | undefined;
    for (const g of groupsOf.get(object.kind) ?? []) {
      if (dialect.nameGroups[g]!.within !== 'schema') continue;
      lookups += 1;
      const found = scoped.get(JSON.stringify([g, keys[at]!]));
      if (found !== undefined && (earliest === undefined || found < earliest)) {
        earliest = found;
      }
    }
    if (earliest === undefined) return;
    const other = walked[earliest]!;
    const schema = cite(tables[other.table]!.schema!);
    issues.push({
      code: 'ambiguous-schema',
      severity: 'warning',
      file: object.file,
      path: object.path,
      message: `${object.object}: name "${cite(object.name)}" is also used by ${other.object.object} in schema "${schema}"; they clash if "${schema}" is the default schema of the connection`,
    });
  });
  return lookups;
}
