import { indexOf } from '../command/dictionary/index-cache.js';
import { ddlDefault } from '../ddl/columns.js';
import { linkedSchemas } from '../ddl/read.js';
import { ddlTypes } from '../ddl/type-texts.js';
import type { DdlDialect } from '../ddl/types.js';
import type {
  AttributeData,
  EntityData,
  KeyData,
  ReadonlyModel,
  ReferentialAction,
  RelationshipData,
} from '../model/types.js';

type DomainEntry = Readonly<
  NonNullable<ReadonlyModel['dictionaries'][number]['data']['domains']>[number]
>;

/** What a merge compares of a model: its physical side, as its DDL has it. */

export interface Column {
  readonly table: Table;
  readonly data: AttributeData;
  readonly name: string;
  readonly type: string | undefined;
  /** Also when only the primary key makes it so. */
  readonly notNull: boolean;
  /** The default as text, compared and shown; `undefined` for none. */
  readonly default: string | undefined;
  readonly at: number;
}

export interface TableKey {
  readonly table: Table;
  readonly data: KeyData;
  readonly kind: KeyData['kind'];
  readonly name: string;
  readonly columns: readonly Column[];
}

export interface Table {
  readonly data: EntityData;
  readonly schema: string | undefined;
  readonly name: string;
  /** `schema.name`, or the name alone. */
  readonly label: string;
  readonly columns: Column[];
  readonly byId: Map<string, Column>;
  readonly keys: TableKey[];
}

/** A foreign key: a relationship's, or a subtype member's (`relationship` absent). */
export interface ForeignKey {
  readonly id: string;
  readonly relationship: RelationshipData | undefined;
  readonly name: string;
  readonly parent: Table;
  readonly child: Table;
  /** In the order of the parent's key: the parent's column, then the child's. */
  readonly pairs: readonly (readonly [Column, Column])[];
  /** The key of the parent it references. */
  readonly key: TableKey;
  readonly onDelete: string;
  readonly onUpdate: string;
}

export interface Side {
  readonly tables: Table[];
  readonly foreignKeys: ForeignKey[];
  domain(id: string): DomainEntry | undefined;
}

/** An action as text; no action written is what `NO ACTION` says, and in MySQL `RESTRICT` too. */
function actionText(
  dialect: DdlDialect,
  action: ReferentialAction | undefined,
  on: 'delete' | 'update',
): string {
  const text =
    action === undefined
      ? undefined
      : dialect.referentialAction(action, on, false)?.text;
  if (text === undefined) return 'NO ACTION';
  return dialect.id === 'mysql' && text === 'RESTRICT' ? 'NO ACTION' : text;
}

const primaryOf = (table: Table) =>
  table.keys.find((key) => key.kind === 'primary');

/**
 * The tables and foreign keys the DDL of `model` in `dialect` has. Logical
 * objects are left out, and so are the tables of the schemas `linked`
 * (another model's) with their foreign keys.
 */
export function sideOf(
  model: ReadonlyModel,
  dialect: DdlDialect,
  linked: ReadonlySet<string>,
): Side {
  const typeOf = ddlTypes(model, dialect);
  const domains = indexOf(model).domainSources;
  const tables: Table[] = [];
  const byId = new Map<string, Table>();
  for (const item of model.entities) {
    const data = item.data as EntityData;
    const scope = data.scope ?? 'both';
    const schema = data.physical?.schema;
    if (scope === 'logical') continue;
    if (schema !== undefined && linked.has(schema)) continue;
    const name = data.physical?.name ?? data.id;
    const table: Table = {
      data,
      schema,
      name,
      label: schema === undefined ? name : `${schema}.${name}`,
      columns: [],
      byId: new Map(),
      keys: [],
    };
    const keys = (data.keys ?? []).filter((key) => key.scope !== 'logical');
    const inPrimary = new Set(
      keys
        .filter((key) => key.kind === 'primary')
        .flatMap((key) => key.attributes),
    );
    data.attributes.forEach((attribute, at) => {
      if ((attribute.scope ?? scope) === 'logical') return;
      const value =
        attribute.default ??
        (attribute.domain === undefined
          ? undefined
          : domains.get(attribute.domain)?.default);
      const column: Column = {
        table,
        data: attribute,
        name: attribute.physical?.name ?? attribute.id,
        type: typeOf(attribute),
        notNull: attribute.nullable === false || inPrimary.has(attribute.id),
        default:
          value === undefined ? undefined : defaultText(ddlDefault(value)),
        at,
      };
      table.columns.push(column);
      table.byId.set(attribute.id, column);
    });
    for (const key of keys) {
      table.keys.push({
        table,
        data: key,
        kind: key.kind,
        name: key.physical?.name ?? `${name}_${key.id}`,
        columns: key.attributes.flatMap((id) => table.byId.get(id) ?? []),
      });
    }
    tables.push(table);
    byId.set(data.id, table);
  }

  const foreignKeys: ForeignKey[] = [];
  const link = (
    id: string,
    parentId: string,
    childId: string,
    relationship: RelationshipData | undefined,
  ) => {
    const parent = byId.get(parentId);
    const child = byId.get(childId);
    if (!parent || !child) return;
    const key =
      relationship?.parentKey === undefined
        ? primaryOf(parent)
        : parent.keys.find((one) => one.data.id === relationship.parentKey);
    if (!key) return;
    const pairs: (readonly [Column, Column])[] = [];
    for (const column of key.columns) {
      const target = child.columns.find((one) =>
        one.data.migratedFrom?.some(
          (from) =>
            from.relationship === id && from.attribute === column.data.id,
        ),
      );
      if (target) pairs.push([column, target]);
    }
    if (pairs.length === 0 || pairs.length !== key.data.attributes.length) {
      return;
    }
    const actions = relationship?.referentialIntegrity;
    foreignKeys.push({
      id,
      relationship,
      name: relationship?.physical?.name ?? `${child.name}_${id}`,
      parent,
      child,
      pairs,
      key,
      onDelete: actionText(dialect, actions?.parentDelete, 'delete'),
      onUpdate: actionText(dialect, actions?.parentUpdate, 'update'),
    });
  };
  for (const { data } of model.relationships) {
    if (data.kind === 'many-to-many' || data.scope === 'logical') continue;
    link(data.id, data.parent, data.child, data as RelationshipData);
  }
  for (const { data } of model.subtypes) {
    if (data.scope === 'logical') continue;
    for (const member of data.members) {
      link(member.id, data.supertype, member.entity, undefined);
    }
  }
  return {
    tables,
    foreignKeys,
    domain: (id) =>
      model.dictionaries
        .flatMap(({ data }) => data.domains ?? [])
        .find((domain) => domain.id === id),
  };
}

function defaultText(value: ReturnType<typeof ddlDefault>): string {
  switch (value.kind) {
    case 'string':
      return `'${value.value.replaceAll("'", "''")}'`;
    case 'boolean':
      return String(value.value);
    default:
      return value.text.trim();
  }
}

export const linkedSchemasOf = (model: ReadonlyModel): Set<string> =>
  linkedSchemas(model.manifest?.data);
