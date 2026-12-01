import type { ReadonlyModel } from '@erdmaker/core';
import type { Changeset, GeneratedAttribute, GeneratedKey } from './types.js';
import { compareCodeUnits } from './util.js';

// The record of a changeset (FR-04): ids the core makes that no command can
// hold. It only reads the two models of a run and the command list; the
// server never works out a migration itself.

type Entity = ReadonlyModel['entities'][number]['data'];
type Attribute = NonNullable<Entity['attributes']>[number];

const entitiesWithId = (model: ReadonlyModel, id: string): Entity[] =>
  model.entities.map((item) => item.data).filter((entity) => entity.id === id);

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
  const found: GeneratedKey[] = [];
  for (const { data: entity } of after.entities) {
    for (const key of entity.keys ?? []) {
      if (hasKey(before, entity.id, key.id)) continue;
      const created = commands.some(
        (command) =>
          command.type === 'key.create' &&
          command.entity === entity.id &&
          command.id === key.id,
      );
      if (!created)
        found.push({ entity: entity.id, key: key.id, kind: key.kind });
    }
  }
  return found.sort(byValues<GeneratedKey>('entity', 'key'));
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
  record: Pick<Changeset, 'generated' | 'generatedKeys'>,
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
  return { ok: true };
}
