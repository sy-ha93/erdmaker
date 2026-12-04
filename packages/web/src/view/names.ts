import type { ReadonlyModel } from '@erdmaker/core';
import type { Names } from '../state/memory';

export type Entity = ReadonlyModel['entities'][number]['data'];
export type Attribute = Entity['attributes'][number];
type Scope = 'both' | 'logical' | 'physical';

/** An object's physical name: `physical.name`, else its ID (FR-12 "머리"). */
const physicalName = (item: {
  readonly id: string;
  readonly physical?: { readonly name?: string };
}) => item.physical?.name ?? item.id;

/** The name an entity shows under the names setting (FR-11, FR-12). */
export function entityName(entity: Entity, names: Names): string {
  return names === 'logical' ? entity.name : physicalName(entity);
}

/** The name an attribute shows under the names setting. */
export function attributeName(attribute: Attribute, names: Names): string {
  return names === 'logical' ? attribute.name : physicalName(attribute);
}

/**
 * The entity's name on the other side, beside its shown name in the list
 * (FR-11), or `undefined` for a logical-only entity with no physical name.
 */
export function otherEntityName(
  entity: Entity,
  names: Names,
): string | undefined {
  if (names === 'physical') return entity.name;
  if (entity.scope === 'logical' && entity.physical?.name === undefined) {
    return undefined;
  }
  return physicalName(entity);
}

/** The mark of a one-sided object: `논리` or `물리` (FR-11), else `undefined`. */
export function scopeMark(scope: Scope | undefined): string | undefined {
  if (scope === 'logical') return '논리';
  if (scope === 'physical') return '물리';
  return undefined;
}

/** Whether an object of `scope` shows under the names setting (FR-12). */
export function fitsNames(scope: Scope | undefined, names: Names): boolean {
  return names === 'logical' ? scope !== 'physical' : scope !== 'logical';
}
