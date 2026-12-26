import { createEditor } from '../command/editor.js';
import type { BatchCommand, SubCommand } from '../command/types.js';
import type { DdlImportDialect } from '../ddl-import/types.js';
import type {
  AttributeData,
  ReadonlyModel,
  RelationshipData,
} from '../model/types.js';
import { findMerge, type MergeOptions, withNeeds } from './plan.js';
import type { Column, ForeignKey, Table, TableKey } from './sides.js';

export interface MergeCommandOptions extends MergeOptions {
  /** The ids of the items to take; what they need is taken too. */
  chosen: Iterable<string>;
  /** The subject area new tables join. */
  subjectArea?: string;
  /** Paths `createEditor` must not use, as there. */
  reservedFiles?: readonly string[];
}

/** Rounds of following names and keys that a foreign key moved. */
const ROUNDS = 4;

/** Free ids of one namespace, compared without case as files are. */
class Ids {
  private readonly used: Set<string>;

  constructor(ids: Iterable<string>) {
    this.used = new Set([...ids].map((id) => id.toLowerCase()));
  }

  take(wanted: string): string {
    let id = wanted;
    for (let n = 2; this.used.has(id.toLowerCase()); n += 1) {
      const end = `_${n}`;
      id = `${wanted.slice(0, 63 - end.length)}${end}`;
    }
    this.used.add(id.toLowerCase());
    return id;
  }
}

function without<T extends object, K extends keyof T>(
  value: T,
  names: readonly K[],
): Omit<T, K> {
  const out = { ...value };
  for (const name of names) delete out[name];
  return out;
}

/** `physical`, with the name written when the id it was made from is another now. */
function named<T extends { name?: string }>(
  physical: T | undefined,
  moved: boolean,
  name: string,
): { physical?: T | (T & { name: string }) } {
  if (physical?.name === undefined && moved) {
    return { physical: { ...(physical as T), name } };
  }
  return physical === undefined ? {} : { physical };
}

/** The fields that say the column's type, as `set` and `unset` of `attribute.update`. */
function typeChange(now: AttributeData, next: AttributeData) {
  const unset: ('domain' | 'type' | 'physical.types')[] = [];
  if (now.domain !== undefined) unset.push('domain');
  if (now.type !== undefined && next.type === undefined) unset.push('type');
  if (now.physical?.types !== undefined) unset.push('physical.types');
  return {
    unset,
    set: {
      ...(next.type === undefined ? {} : { type: next.type }),
      ...(next.physical?.types === undefined
        ? {}
        : { physical: { types: next.physical.types } }),
    },
  };
}

/**
 * The one `batch` that takes the chosen items of `planDdlMerge` (with the
 * same `renames`) into `model`; `undefined` when nothing is chosen. The
 * editor may still refuse it.
 */
export function ddlMergeCommand(
  model: ReadonlyModel,
  imported: ReadonlyModel,
  dialect: DdlImportDialect,
  options: MergeCommandOptions,
): BatchCommand | undefined {
  const found = findMerge(model, imported, dialect, options);
  const chosen = withNeeds(found.plan, options.chosen);
  if (chosen.size === 0) return undefined;
  const pick = <T>(map: ReadonlyMap<string, T>) =>
    [...map].filter(([id]) => chosen.has(id)).map(([, one]) => one);
  const entities = pick(found.entities);
  const attributes = pick(found.attributes);
  const keys = pick(found.keys);
  const links = pick(found.foreignKeys);

  const entityIds = new Ids(model.entities.map(({ data }) => data.id));
  const linkIds = new Ids([
    ...model.relationships.map(({ data }) => data.id),
    ...model.subtypes.flatMap(({ data }) => data.members.map(({ id }) => id)),
  ]);
  /** The ids in the model of the DDL's objects. */
  const entityId = new Map<Table, string>();
  const columnId = new Map<Column, string>();
  const keyId = new Map<TableKey, string>();
  for (const [next, now] of found.tablesBack) entityId.set(next, now.data.id);
  for (const [next, now] of found.columnsBack) columnId.set(next, now.data.id);
  for (const [next, now] of found.keysBack) keyId.set(next, now.data.id);
  const memberIds = new Map<Table, { attributes: Ids; keys: Ids }>();
  const idsOf = (table: Table) => {
    let ids = memberIds.get(table);
    if (!ids) {
      const data = found.tablesBack.get(table)?.data;
      ids = {
        attributes: new Ids((data?.attributes ?? []).map(({ id }) => id)),
        keys: new Ids((data?.keys ?? []).map(({ id }) => id)),
      };
      memberIds.set(table, ids);
    }
    return ids;
  };

  const commands: SubCommand[] = [];
  const addColumn = (column: Column, before?: string) => {
    const id = idsOf(column.table).attributes.take(column.data.id);
    columnId.set(column, id);
    const { type } = column.data;
    const rest = without(column.data, [
      'id',
      'type',
      'migratedFrom',
      'rolenamed',
    ]);
    commands.push({
      ...rest,
      type: 'attribute.create',
      entity: entityId.get(column.table)!,
      id,
      ...named(rest.physical, id !== column.data.id, column.name),
      ...(type === undefined ? {} : { dataType: type }),
      ...(before === undefined ? {} : { before }),
    } as SubCommand);
  };
  const columnIds = (key: TableKey) =>
    key.columns.flatMap((column) => columnId.get(column) ?? []);
  const addKey = (key: TableKey) => {
    const id = idsOf(key.table).keys.take(key.data.id);
    keyId.set(key, id);
    commands.push({
      type: 'key.create',
      entity: entityId.get(key.table)!,
      id,
      kind: key.kind,
      attributes: columnIds(key),
      ...named(key.data.physical, id !== key.data.id, key.name),
    });
  };

  // 1. The links that go or are made anew; their columns stay.
  for (const { now, next, rebuild } of links) {
    if (now && (!next || rebuild)) {
      commands.push({
        type: 'relationship.delete',
        id: now.id,
        keepAttributes: true,
      });
    }
  }
  // 2. New tables and columns.
  for (const { now, next } of entities) {
    if (now || !next) continue;
    const id = entityIds.take(next.data.id);
    entityId.set(next, id);
    const rest = without(next.data, ['id', 'attributes', 'keys']);
    commands.push({
      ...rest,
      type: 'entity.create',
      id,
      ...named(rest.physical, id !== next.data.id, next.name),
      ...(options.subjectArea === undefined
        ? {}
        : { subjectArea: options.subjectArea }),
    });
    for (const column of next.columns) addColumn(column);
  }
  for (const { now, next } of attributes) {
    if (now || !next) continue;
    const after = next.table.columns.find(
      (column) => column.at > next.at && found.columnsBack.has(column),
    );
    addColumn(next, after && columnId.get(after));
  }
  // 3. What changed of those that stay.
  for (const { item, now, next } of entities) {
    if (!now || !next) continue;
    const fields = new Set(item.fields.map(({ field }) => field));
    const schema = next.data.physical?.schema;
    commands.push({
      type: 'entity.update',
      id: now.data.id,
      set: {
        physical: {
          ...(fields.has('physical.name') ? { name: next.name } : {}),
          ...(fields.has('physical.schema') && schema !== undefined
            ? { schema }
            : {}),
        },
      },
    });
  }
  // The names a key or a foreign key has from its table's name stay as they
  // are: the database does not change them with the table.
  for (const { item, now, next } of entities) {
    if (!now || !next) continue;
    if (!item.fields.some(({ field }) => field === 'physical.name')) continue;
    for (const key of now.keys) {
      if (key.data.physical?.name !== undefined) continue;
      commands.push({
        type: 'key.update',
        entity: now.data.id,
        id: key.data.id,
        set: { physical: { name: key.name } },
      });
    }
    for (const fk of found.now.foreignKeys) {
      if (fk.child !== now || !fk.relationship) continue;
      if (fk.relationship.physical?.name !== undefined) continue;
      if (links.some((one) => one.now === fk)) continue;
      commands.push({
        type: 'relationship.update',
        id: fk.id,
        set: { physical: { name: fk.name } },
      });
    }
  }
  /** The physical name each attribute of the model must end with. */
  const wanted = new Map<Column, string | undefined>();
  for (const column of found.columns.keys()) {
    wanted.set(column, column.data.physical?.name);
  }
  for (const { item, now, next } of attributes) {
    if (!now || !next) continue;
    const fields = new Set(item.fields.map(({ field }) => field));
    // A default the domain gives goes, or stays, with the domain.
    const inherits =
      now.data.default === undefined && now.default !== undefined;
    if (inherits && fields.has('type') && next.data.default !== undefined) {
      fields.add('default');
    }
    const leaves = item.detaches !== undefined && !fields.has('type');
    const set: Record<string, unknown> = {};
    if (fields.has('physical.name')) {
      wanted.set(now, next.name);
      set.physical = { name: next.name };
    }
    const unset: string[] = [];
    if (leaves) {
      // Only the default goes: what else the domain gave stays, in every DBMS.
      const domain = found.now.domain(now.data.domain!)!;
      const types = {
        ...domain.physicalTypes,
        ...now.data.physical?.types,
      };
      if (now.data.type === undefined) set.type = domain.type;
      if (Object.keys(types).length > 0) {
        set.physical = { ...(set.physical as object), types };
      }
      if (now.data.validValues === undefined && domain.validValues) {
        set.validValues = domain.validValues;
      }
      unset.push('domain');
    } else if (fields.has('type')) {
      const change = typeChange(now.data, next.data);
      set.physical = { ...(set.physical as object), ...change.set.physical };
      if (Object.keys(set.physical as object).length === 0) delete set.physical;
      if (change.set.type !== undefined) set.type = change.set.type;
      unset.push(...change.unset);
    }
    if (fields.has('notNull')) {
      if (next.notNull) set.nullable = false;
      else unset.push('nullable');
    }
    if (fields.has('default')) {
      if (next.data.default === undefined) {
        if (now.data.default !== undefined) unset.push('default');
      } else set.default = next.data.default;
    }
    if (Object.keys(set).length === 0 && unset.length === 0) continue;
    commands.push({
      type: 'attribute.update',
      entity: now.table.data.id,
      id: now.data.id,
      ...(Object.keys(set).length === 0 ? {} : { set }),
      ...(unset.length === 0 ? {} : { unset }),
    } as SubCommand);
  }
  // A column that leaves the primary key had no need to say NOT NULL.
  const rekeyed = new Set(
    keys.flatMap(({ now }) => (now?.kind === 'primary' ? [now.table] : [])),
  );
  for (const [now, next] of found.columns) {
    if (!rekeyed.has(now.table) || !next.notNull) continue;
    if (now.data.nullable === false || now.data.migratedFrom) continue;
    const inPrimary = (column: Column) =>
      column.table.keys.some(
        (key) => key.kind === 'primary' && key.columns.includes(column),
      );
    if (!inPrimary(now) || inPrimary(next)) continue;
    commands.push({
      type: 'attribute.update',
      entity: now.table.data.id,
      id: now.data.id,
      set: { nullable: false },
    });
  }
  // 4. Keys, before the columns that go take themselves out of them.
  for (const { now, next } of keys) {
    if (now && !next) {
      commands.push({
        type: 'key.delete',
        entity: now.table.data.id,
        id: now.data.id,
      });
    }
  }
  for (const { item, now, next } of keys) {
    if (!now || !next) continue;
    const fields = new Set(item.fields.map(({ field }) => field));
    commands.push({
      type: 'key.update',
      entity: now.table.data.id,
      id: now.data.id,
      set: {
        ...(fields.has('kind') ? { kind: next.kind } : {}),
        ...(fields.has('columns') ? { attributes: columnIds(next) } : {}),
        ...(fields.has('physical.name')
          ? { physical: { name: next.name } }
          : {}),
      },
    });
  }
  for (const { now, next } of entities) {
    if (!now && next) for (const key of next.keys) addKey(key);
  }
  for (const { now, next } of keys) if (!now && next) addKey(next);
  // 5. What the database no longer has.
  for (const { now, next } of attributes) {
    if (now && !next) {
      commands.push({
        type: 'attribute.delete',
        entity: now.table.data.id,
        id: now.data.id,
      });
    }
  }
  for (const { now, next } of entities) {
    if (now && !next) {
      commands.push({ type: 'entity.delete', id: now.data.id });
    }
  }
  // 6. The links, on the columns that are there.
  for (const { now, next, rebuild } of links) {
    if (!next) continue;
    if (now && !rebuild) {
      commands.push(linkUpdate(now, next));
      continue;
    }
    const id = now ? now.id : linkIds.take(next.id);
    commands.push(
      linkCreate(id, now, next, {
        parent: entityId.get(next.parent)!,
        child: entityId.get(next.child)!,
        parentKey:
          next.key.kind === 'primary' ? undefined : keyId.get(next.key)!,
        adopt: Object.fromEntries(
          next.pairs.map(([a, b]) => [columnId.get(a)!, columnId.get(b)!]),
        ),
      }),
    );
  }

  // 7. A name goes down through links, and a link takes or leaves a place in
  // a primary key: what then differs from the database is put right.
  const primary = new Map<Table, string[]>();
  for (const { next } of keys) {
    if (next?.kind === 'primary') {
      primary.set(found.tablesBack.get(next.table)!, columnIds(next));
    }
  }
  const command = (): BatchCommand => ({ type: 'batch', commands });
  for (let round = 0; round < ROUNDS; round += 1) {
    if (commands.length === 0) return undefined;
    const editor = createEditor(
      model,
      options.reservedFiles ? { reservedFiles: options.reservedFiles } : {},
    );
    // Refused: the caller's editor says why.
    if (!editor.execute(command()).ok) break;
    const before = commands.length;
    for (const { data } of editor.model.entities) {
      const table = found.now.tables.find((one) => one.data.id === data.id);
      if (!table) continue;
      const want = primary.get(table);
      const has = data.keys?.find((key) => key.kind === 'primary');
      if (
        want &&
        has &&
        has.attributes.join('\u0000') !== want.join('\u0000')
      ) {
        commands.push({
          type: 'key.update',
          entity: data.id,
          id: has.id,
          set: { attributes: want },
        });
      }
      for (const attribute of data.attributes) {
        const column = table.byId.get(attribute.id);
        if (!column || !wanted.has(column)) continue;
        const name = wanted.get(column);
        if (attribute.physical?.name === name) continue;
        commands.push({
          type: 'attribute.update',
          entity: data.id,
          id: attribute.id,
          ...(name === undefined
            ? { unset: ['physical.name'] }
            : { set: { physical: { name } } }),
        });
      }
    }
    if (commands.length === before) break;
  }
  return command();
}

/** The cardinality with the parent optional or not, as the DDL's columns say. */
function cardinalityOf(
  now: RelationshipData['cardinality'],
  next: RelationshipData['cardinality'],
): RelationshipData['cardinality'] {
  const rest: RelationshipData['cardinality'] & object = now ?? {
    ...(next?.child === undefined ? {} : { child: next.child }),
  };
  const out = {
    ...(rest.child === undefined ? {} : { child: rest.child }),
    ...(rest.count === undefined ? {} : { count: rest.count }),
    ...(next?.parent === undefined ? {} : { parent: next.parent }),
  };
  return Object.keys(out).length === 0 ? undefined : out;
}

function integrityOf(now: ForeignKey | undefined, next: ForeignKey) {
  const out = { ...now?.relationship?.referentialIntegrity };
  const from = next.relationship!.referentialIntegrity;
  if (now?.onDelete !== next.onDelete) {
    delete out.parentDelete;
    if (from?.parentDelete) out.parentDelete = from.parentDelete;
  }
  if (now?.onUpdate !== next.onUpdate) {
    delete out.parentUpdate;
    if (from?.parentUpdate) out.parentUpdate = from.parentUpdate;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

function linkUpdate(now: ForeignKey, next: ForeignKey): SubCommand {
  const set: Record<string, unknown> = {};
  const unset: string[] = [];
  const put = (field: string, value: unknown, before: unknown) => {
    if (value !== undefined) set[field] = value;
    else if (before !== undefined) unset.push(field);
  };
  const data = now.relationship!;
  if (now.name !== next.name || now.child.name !== next.child.name) {
    set.physical = { name: next.name };
  }
  if (now.onDelete !== next.onDelete || now.onUpdate !== next.onUpdate) {
    put(
      'referentialIntegrity',
      integrityOf(now, next),
      data.referentialIntegrity,
    );
  }
  put(
    'cardinality',
    cardinalityOf(data.cardinality, next.relationship!.cardinality),
    data.cardinality,
  );
  return {
    type: 'relationship.update',
    id: now.id,
    ...(Object.keys(set).length === 0 ? {} : { set }),
    ...(unset.length === 0 ? {} : { unset }),
  } as SubCommand;
}

function linkCreate(
  id: string,
  now: ForeignKey | undefined,
  next: ForeignKey,
  ends: {
    parent: string;
    child: string;
    parentKey: string | undefined;
    adopt: Record<string, string>;
  },
): SubCommand {
  const data = next.relationship!;
  const kept = now?.relationship;
  const { parentKey, ...rest } = ends;
  const cardinality = cardinalityOf(kept?.cardinality, data.cardinality);
  const integrity = integrityOf(now, next);
  return {
    type: 'relationship.create',
    id,
    kind: data.kind,
    ...rest,
    ...(kept?.name === undefined ? {} : { name: kept.name }),
    ...(kept?.definition === undefined ? {} : { definition: kept.definition }),
    ...(kept?.verbPhrase === undefined ? {} : { verbPhrase: kept.verbPhrase }),
    ...(cardinality === undefined ? {} : { cardinality }),
    ...(parentKey === undefined ? {} : { parentKey }),
    ...(integrity === undefined ? {} : { referentialIntegrity: integrity }),
    ...(kept?.scope === undefined ? {} : { scope: kept.scope }),
    ...named(data.physical, id !== next.id, next.name),
    ...(kept?.ext === undefined ? {} : { ext: kept.ext }),
  };
}
