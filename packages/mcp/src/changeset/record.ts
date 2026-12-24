import type { ReadonlyModel } from '@erdmaker/core';
import type {
  Changeset,
  ExpectedKey,
  GeneratedAttribute,
  GeneratedKey,
} from './types.js';
import { compareCodeUnits } from './util.js';

// The record of a changeset (FR-04): ids the core makes that no command can
// hold. It only reads the two models of a run and the command list; the
// server never works out a migration itself.

type Entity = ReadonlyModel['entities'][number]['data'];
type Attribute = NonNullable<Entity['attributes']>[number];

/** Each model's entities by id, made once per model (a run reads one model many times). */
const indexes = new WeakMap<ReadonlyModel, ReadonlyMap<string, Entity[]>>();

function entitiesWithId(model: ReadonlyModel, id: string): readonly Entity[] {
  let index = indexes.get(model);
  if (!index) {
    const made = new Map<string, Entity[]>();
    for (const { data } of model.entities) {
      const same = made.get(data.id);
      if (same) same.push(data);
      else made.set(data.id, [data]);
    }
    index = made;
    indexes.set(model, index);
  }
  return index.get(id) ?? [];
}

/** Whether some attribute `attribute` of some entity `entity` has the source. */
function hasSource(
  model: ReadonlyModel,
  entity: string,
  attribute: string,
  relationship: string,
  parentAttribute: string,
): boolean {
  return entitiesWithId(model, entity).some((data) =>
    (data.attributes ?? []).some(
      (item: Attribute) =>
        item.id === attribute &&
        (item.migratedFrom ?? []).some(
          (source) =>
            source.relationship === relationship &&
            source.attribute === parentAttribute,
        ),
    ),
  );
}

/** Whether some entity `entity` has the key `key` (of `kind`, when given). */
function hasKey(
  model: ReadonlyModel,
  entity: string,
  key: string,
  kind?: string,
): boolean {
  return entitiesWithId(model, entity).some((data) =>
    (data.keys ?? []).some(
      (item) => item.id === key && (kind === undefined || item.kind === kind),
    ),
  );
}

const byValues =
  <T>(...fields: (keyof T)[]) =>
  (a: T, b: T): number => {
    for (const field of fields) {
      const order = compareCodeUnits(String(a[field]), String(b[field]));
      if (order !== 0) return order;
    }
    return 0;
  };

/**
 * `generated`: every source (`migratedFrom` item) of `after` that the same
 * attribute of the same entity did not have in `before`, in code unit order
 * of its four values.
 */
export function recordGenerated(
  before: ReadonlyModel,
  after: ReadonlyModel,
): GeneratedAttribute[] {
  const found: GeneratedAttribute[] = [];
  for (const { data: entity } of after.entities) {
    for (const attribute of entity.attributes ?? []) {
      for (const source of attribute.migratedFrom ?? []) {
        const item = {
          entity: entity.id,
          attribute: attribute.id,
          relationship: source.relationship,
          parentAttribute: source.attribute,
        };
        if (
          !hasSource(
            before,
            item.entity,
            item.attribute,
            item.relationship,
            item.parentAttribute,
          )
        ) {
          found.push(item);
        }
      }
    }
  }
  return found.sort(
    byValues<GeneratedAttribute>(
      'entity',
      'attribute',
      'relationship',
      'parentAttribute',
    ),
  );
}

/**
 * `generatedKeys`: every key of `after` that (a) no entity of that id had in
 * `before` and (b) no `key.create` of `commands` names with that entity and
 * that id, in code unit order of entity and key.
 */
export function recordGeneratedKeys(
  before: ReadonlyModel,
  after: ReadonlyModel,
  commands: readonly Record<string, unknown>[],
): GeneratedKey[] {
  const created = new Set<string>();
  for (const command of commands) {
    if (
      command.type === 'key.create' &&
      typeof command.entity === 'string' &&
      typeof command.id === 'string'
    ) {
      created.add(`${command.entity}\0${command.id}`);
    }
  }
  const found: GeneratedKey[] = [];
  for (const { data: entity } of after.entities) {
    for (const key of entity.keys ?? []) {
      if (hasKey(before, entity.id, key.id)) continue;
      if (!created.has(`${entity.id}\0${key.id}`)) {
        found.push({ entity: entity.id, key: key.id, kind: key.kind });
      }
    }
  }
  return found.sort(byValues<GeneratedKey>('entity', 'key'));
}

const keyOf = (model: ReadonlyModel, entity: string, key: string) =>
  entitiesWithId(model, entity)
    .flatMap((data) => data.keys ?? [])
    .find((item) => item.id === key);

/**
 * `expectedKeys`: the keys of `before` whose attributes a command of
 * `commands` replaces as a whole (or deletes with the key), as they are
 * there, in the order the commands name them. A key with other attributes
 * at the time of applying would lose what was added to it meanwhile.
 */
export function recordExpectedKeys(
  before: ReadonlyModel,
  commands: readonly Record<string, unknown>[],
): ExpectedKey[] {
  const found = new Map<string, ExpectedKey>();
  for (const { type, entity, id, set } of commands) {
    const replaces =
      type === 'key.delete' ||
      (type === 'key.update' &&
        (set as { attributes?: unknown } | undefined)?.attributes !==
          undefined);
    if (!replaces || typeof entity !== 'string' || typeof id !== 'string') {
      continue;
    }
    const key = keyOf(before, entity, id);
    if (key === undefined) continue;
    found.set(`${entity}\0${id}`, {
      entity,
      key: id,
      kind: key.kind,
      attributes: [...key.attributes],
    });
  }
  return [...found.values()];
}

export type RecordCheck =
  | { ok: true }
  | {
      ok: false;
      message: string;
      generated?: GeneratedAttribute;
      generatedKey?: GeneratedKey;
    };

/**
 * The record check of FR-04 for a run of the changeset `id` that passed:
 * `before` is the model the run read, `after` the model it made. Each list
 * is checked only when the changeset has it, in the order written, one way
 * only (more in `after` is fine). The first item that does not hold fails.
 */
export function checkRecord(
  id: string,
  record: Pick<Changeset, 'generated' | 'generatedKeys' | 'expectedKeys'>,
  before: ReadonlyModel,
  after: ReadonlyModel,
): RecordCheck {
  for (const item of record.generated ?? []) {
    const { entity, attribute, relationship, parentAttribute } = item;
    if (!hasSource(after, entity, attribute, relationship, parentAttribute)) {
      return {
        ok: false,
        message: `Changeset ${id} no longer gives the same attribute ids: "${entity}.${attribute}" is not the attribute migrated from "${parentAttribute}" by "${relationship}"`,
        generated: item,
      };
    }
  }
  for (const item of record.generatedKeys ?? []) {
    const { entity, key, kind } = item;
    if (hasKey(before, entity, key) || !hasKey(after, entity, key, kind)) {
      return {
        ok: false,
        message: `Changeset ${id} no longer gives the same key ids: "${entity}.${key}" is not a ${kind} key made by this changeset`,
        generatedKey: item,
      };
    }
  }
  for (const { entity, key, kind, attributes } of record.expectedKeys ?? []) {
    const found = keyOf(before, entity, key);
    const now = found?.attributes ?? [];
    if (
      found?.kind !== kind ||
      now.length !== attributes.length ||
      now.some((item, at) => item !== attributes[at])
    ) {
      return {
        ok: false,
        message: `Changeset ${id} was made when the key "${entity}.${key}" was another: applying it would undo that change`,
      };
    }
  }
  return { ok: true };
}
