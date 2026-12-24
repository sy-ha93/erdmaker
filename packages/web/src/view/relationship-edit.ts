import {
  rolenameNeeds,
  type Command,
  type ReadonlyModel,
} from '@erdmaker/core';
import type { Names } from '../state/memory';
import type { FieldEdit } from './edit-commands';
import { attributeName, type Attribute } from './names';

/** The commands of drawing and editing relationships (F11): plain JSON read off the model. */

export type Relationship = ReadonlyModel['relationships'][number]['data'];
export type RelationshipKind = Relationship['kind'];
type Writable<T> = { -readonly [K in keyof T]: T[K] };
type Cardinality = Writable<NonNullable<Relationship['cardinality']>>;
type ReferentialIntegrity = Writable<
  NonNullable<Relationship['referentialIntegrity']>
>;

const NOTHING: FieldEdit = {};

export const relationshipOf = (
  model: ReadonlyModel | undefined,
  id: string | null,
): Relationship | undefined =>
  id === null
    ? undefined
    : model?.relationships.find((item) => item.data.id === id)?.data;

const entityOf = (model: ReadonlyModel, id: string) =>
  model.entities.find((item) => item.data.id === id)?.data;

/** Whether `entity` has a primary key to migrate. */
export const hasPrimaryKey = (model: ReadonlyModel, entity: string): boolean =>
  entityOf(model, entity)?.keys?.some((key) => key.kind === 'primary') === true;

export interface RolenameInput {
  name: string;
  physical?: { name: string };
}

/** A parent key attribute that needs another name in the child, and one offered for it. */
export interface RolenameAsk {
  attribute: string;
  /** Its logical name in the parent. */
  from: string;
  offer: { name: string; physicalName: string };
}

/**
 * The rolenames the core would refuse the relationship without: the parent's
 * key attributes whose name the child already has, or of a relationship to
 * itself. The core offers names for the first; "상위" is ours for the second.
 */
export function rolenameAsks(
  model: ReadonlyModel,
  link: {
    parent: string;
    child: string;
    kind: RelationshipKind;
    parentKey?: string;
    /** The relationship that is to become this one: it is not counted twice. */
    id?: string;
  },
): RolenameAsk[] {
  const attributes = entityOf(model, link.parent)?.attributes ?? [];
  const { id, ...query } = link;
  const without =
    id === undefined
      ? model
      : {
          ...model,
          relationships: model.relationships.filter(
            ({ data }) => data.id !== id,
          ),
        };
  return rolenameNeeds(without, query)
    .filter((need) => need.needed)
    .map((need) => {
      const found = attributes.find((item) => item.id === need.attribute);
      const from = found?.name ?? need.attribute;
      const physical = found?.physical?.name;
      return {
        attribute: need.attribute,
        from,
        offer:
          need.suggestion === undefined
            ? {
                name: `상위${from}`,
                physicalName:
                  physical === undefined ? '' : `PARENT_${physical}`,
              }
            : {
                name: need.suggestion.name,
                physicalName: need.suggestion.physical?.name ?? '',
              },
      };
    });
}

/**
 * The names asked for to split a merged child attribute: relationships that
 * bring the same parent attribute share one until a rolename parts them.
 * None when `relationship` shares it no longer.
 */
export function splitAsks(
  model: ReadonlyModel,
  relationship: string,
  attribute: string,
): RolenameAsk[] {
  const { parent, child } = relationshipOf(model, relationship) ?? {};
  if (parent === undefined || child === undefined) return [];
  const shared = entityOf(model, child)?.attributes.some(
    ({ migratedFrom = [] }) =>
      migratedFrom.length > 1 &&
      migratedFrom.some(
        (source) =>
          source.relationship === relationship &&
          source.attribute === attribute,
      ),
  );
  if (shared !== true) return [];
  const found = entityOf(model, parent)?.attributes.find(
    (item) => item.id === attribute,
  );
  if (found === undefined) return [];
  const physical = found.physical?.name;
  return [
    {
      attribute,
      from: found.name,
      offer: {
        name: `${found.name}2`,
        physicalName: physical === undefined ? '' : `${physical}_2`,
      },
    },
  ];
}

export const splitCommand = (id: string, rolenames: Rolenames): Command => ({
  type: 'relationship.update',
  id,
  rolenames,
});

export type Rolenames = Record<string, RolenameInput>;

const withRolenames = (rolenames: Rolenames | undefined) =>
  rolenames === undefined || Object.keys(rolenames).length === 0
    ? {}
    : { rolenames };

/**
 * Where a relationship of the two can be: `'both'`, the one side an end is
 * only on, or `null` when one is only logical and the other only physical.
 */
export function commonScope(
  model: ReadonlyModel,
  parent: string,
  child: string,
): 'both' | 'logical' | 'physical' | null {
  const scopes = [parent, child].map(
    (id) => entityOf(model, id)?.scope ?? 'both',
  );
  const [only = 'both', other = only] = scopes.filter(
    (scope) => scope !== 'both',
  );
  return only === other ? only : null;
}

export function createRelationshipCommand(
  parent: string,
  child: string,
  rolenames?: Rolenames,
  scope: 'both' | 'logical' | 'physical' = 'both',
): Command {
  return {
    type: 'relationship.create',
    kind: 'non-identifying',
    parent,
    child,
    ...(scope === 'both' ? {} : { scope }),
    ...withRolenames(rolenames),
  };
}

export const deleteRelationshipCommand = (id: string): Command => ({
  type: 'relationship.delete',
  id,
});

/** `cardinality` as an update's `set` or `unset`: the defaults are not written. */
function cardinalityChange(next: Cardinality): {
  set?: { cardinality: Cardinality };
  unset?: 'cardinality'[];
} {
  const kept: Cardinality = {};
  if (next.parent !== undefined && next.parent !== 'one') {
    kept.parent = next.parent;
  }
  if (next.child !== undefined && next.child !== 'zero-or-more') {
    kept.child = next.child;
    if (next.child === 'exactly') kept.count = next.count ?? 1;
  }
  return Object.keys(kept).length === 0
    ? { unset: ['cardinality'] }
    : { set: { cardinality: kept } };
}

/** What a many-to-many relationship cannot hold (format v0). */
const NOT_IN_MANY = [
  'cardinality',
  'parentKey',
  'referentialIntegrity',
  'physical',
] as const;

/**
 * Another kind, in one command with what the format makes of it: an
 * identifying one's parent is required, a many-to-many one holds no
 * cardinality, key, actions or constraint name, and only it `resolvedBy`.
 */
export function kindCommand(
  relationship: Relationship,
  kind: RelationshipKind,
  rolenames?: Rolenames,
): Command | null {
  if (relationship.kind === kind) return null;
  const update = { type: 'relationship.update', id: relationship.id } as const;
  if (kind === 'many-to-many') {
    const unset = NOT_IN_MANY.filter((key) => relationship[key] !== undefined);
    return {
      ...update,
      set: { kind },
      ...(unset.length > 0 ? { unset } : {}),
    };
  }
  const { cardinality } = relationship;
  const change =
    kind === 'identifying' && cardinality?.parent === 'zero-or-one'
      ? cardinalityChange({ ...cardinality, parent: 'one' })
      : {};
  const unset = [
    ...(change.unset ?? []),
    ...(relationship.resolvedBy === undefined ? [] : (['resolvedBy'] as const)),
  ];
  return {
    ...update,
    set: { kind, ...change.set },
    ...(unset.length > 0 ? { unset } : {}),
    ...withRolenames(rolenames),
  };
}

export type RelationshipField =
  | 'name'
  | 'verb-down'
  | 'verb-up'
  | 'physical-name'
  | 'definition'
  | 'parent-cardinality'
  | 'child-cardinality'
  | 'count'
  | 'parent-key'
  | 'on-delete'
  | 'on-update';

export const COUNT_ERROR = '1 이상의 정수를 적습니다';

/** One form field's edit; the value the model holds gives none. */
export function relationshipFieldCommand(
  relationship: Relationship,
  field: RelationshipField,
  value: string,
): FieldEdit {
  const update = { type: 'relationship.update', id: relationship.id } as const;
  const cardinality = relationship.cardinality ?? {};
  switch (field) {
    case 'name':
    case 'definition':
      if (value === (relationship[field] ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: [field] }
            : { ...update, set: { [field]: value } },
      };
    case 'physical-name':
      if (value === (relationship.physical?.name ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: ['physical.name'] }
            : { ...update, set: { physical: { name: value } } },
      };
    case 'verb-down':
    case 'verb-up': {
      const key = field === 'verb-down' ? 'parentToChild' : 'childToParent';
      if (value === (relationship.verbPhrase?.[key] ?? '')) return NOTHING;
      const next = { ...relationship.verbPhrase, [key]: value };
      if (value === '') delete next[key];
      return {
        command:
          Object.keys(next).length === 0
            ? { ...update, unset: ['verbPhrase'] }
            : { ...update, set: { verbPhrase: next } },
      };
    }
    case 'parent-cardinality':
      if (value === (cardinality.parent ?? 'one')) return NOTHING;
      return {
        command: {
          ...update,
          ...cardinalityChange({
            ...cardinality,
            parent: value as Cardinality['parent'],
          }),
        },
      };
    case 'child-cardinality':
      if (value === (cardinality.child ?? 'zero-or-more')) return NOTHING;
      return {
        command: {
          ...update,
          ...cardinalityChange({
            ...cardinality,
            child: value as Cardinality['child'],
          }),
        },
      };
    case 'count': {
      const text = value.trim();
      const count = Number(text);
      if (!/^[1-9][0-9]*$/.test(text) || !Number.isSafeInteger(count)) {
        return { error: COUNT_ERROR };
      }
      if (count === cardinality.count) return NOTHING;
      return {
        command: {
          ...update,
          ...cardinalityChange({ ...cardinality, child: 'exactly', count }),
        },
      };
    }
    case 'parent-key':
      if (value === (relationship.parentKey ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: ['parentKey'] }
            : { ...update, set: { parentKey: value } },
      };
    case 'on-delete':
    case 'on-update': {
      const key = field === 'on-delete' ? 'parentDelete' : 'parentUpdate';
      const before = relationship.referentialIntegrity;
      if (value === (before?.[key] ?? '')) return NOTHING;
      const next: ReferentialIntegrity = { ...before };
      if (value === '') delete next[key];
      else next[key] = value as ReferentialIntegrity[typeof key];
      return {
        command:
          Object.keys(next).length === 0
            ? { ...update, unset: ['referentialIntegrity'] }
            : { ...update, set: { referentialIntegrity: next } },
      };
    }
  }
}

/** The choices of the parent's key: its primary key (`''`) and its alternate ones. */
export function parentKeyOptions(
  model: ReadonlyModel,
  relationship: Relationship,
  names: Names,
): (readonly [string, string])[] {
  const parent = entityOf(model, relationship.parent);
  const text = (ids: readonly string[]) =>
    ids
      .map((id) => {
        const found = parent?.attributes.find((item) => item.id === id);
        return found === undefined ? id : attributeName(found, names);
      })
      .join(', ');
  const options: (readonly [string, string])[] = [['', 'PK']];
  for (const key of parent?.keys ?? []) {
    if (key.kind === 'primary') {
      options[0] = ['', `PK (${text(key.attributes)})`];
      // The primary key named outright is another value of the file.
      if (relationship.parentKey === key.id) options.push([key.id, key.id]);
    } else if (key.kind === 'alternate') {
      options.push([key.id, `AK (${text(key.attributes)})`]);
    }
  }
  const { parentKey } = relationship;
  if (
    parentKey !== undefined &&
    !options.some(([value]) => value === parentKey)
  ) {
    options.push([parentKey, parentKey]);
  }
  return options;
}

/** The child's attributes a relationship migrated, with the parent's they come from. */
export function migratedPairs(
  model: ReadonlyModel,
  relationship: Relationship,
): { from: string; fromAttribute?: Attribute; attribute: Attribute }[] {
  const parent = entityOf(model, relationship.parent);
  return (entityOf(model, relationship.child)?.attributes ?? []).flatMap(
    (attribute) =>
      (attribute.migratedFrom ?? [])
        .filter((source) => source.relationship === relationship.id)
        .map((source) => ({
          from: source.attribute,
          fromAttribute: parent?.attributes.find(
            (item) => item.id === source.attribute,
          ),
          attribute,
        })),
  );
}

/** Back to the parent's names: the attribute of that pair loses its rolename. */
export const clearRolenameCommand = (id: string, from: string): Command => ({
  type: 'relationship.update',
  id,
  clearRolenames: [from],
});

/**
 * What of an attribute the child may edit (F04 FR-07): all of its own one;
 * of a migrated one the names, when it comes from one relationship (they
 * become its rolename), and NOT NULL, when that one is non-identifying (it
 * is that relationship's cardinality). Its type, scope and place in the PK
 * follow the parent.
 */
export function attributeEdits(
  model: ReadonlyModel,
  attribute: Attribute,
): { names: boolean; notNull: boolean; rest: boolean } {
  const sources = attribute.migratedFrom ?? [];
  if (sources.length === 0) return { names: true, notNull: true, rest: true };
  const only =
    sources.length === 1
      ? relationshipOf(model, sources[0].relationship)
      : undefined;
  return {
    names: only !== undefined && only.kind !== 'many-to-many',
    notNull: only?.kind === 'non-identifying',
    rest: false,
  };
}
