import type { Command, ReadonlyModel, Scope } from '@erdmaker/core';
import type { Level, Names } from '../state/memory';
import { ALL_TAB } from '../state/tabs';
import type { Attribute, Entity } from './names';
import { parseTypeText, TYPE_TEXT_ERROR, typeEditText } from './type-text';
import { HEAD_HEIGHT, layoutOf, MIN_BOX_WIDTH } from './boxes';
import { GRID_ORIGIN } from './grid';
import { newEntityCommand, newEntityPlace } from './new-entity';
import { relationshipOf } from './relationship-edit';
import { refusalText } from './refusal-text';
import type { Point } from './routes';
import { gridPlaces } from './view';

/**
 * The commands of the right panel's cells and forms (appendix C.2): plain
 * JSON read off the model, run by the edit session. A value equal to the
 * model's gives no command.
 */

/** The text under a name cell left blank (appendix E.4). */
export const NAME_EMPTY = '논리명은 비울 수 없습니다';

/** A text field's commit: a command, an error under the field, or nothing to do (`{}`). */
export type FieldEdit =
  | { command: Command; error?: never }
  | { error: string; command?: never }
  | { command?: never; error?: never };

const NOTHING: FieldEdit = {};

const primaryOf = (entity: Entity) =>
  entity.keys?.find((key) => key.kind === 'primary');

/**
 * The PK check (decision 10): `key.create` with no primary key, else
 * `key.update` of its attributes, and `key.delete` for its last one. On, an
 * attribute that may be null becomes NOT NULL in the same batch.
 */
export function pkCommand(
  entity: Entity,
  attribute: string,
  on: boolean,
): Command | null {
  const primary = primaryOf(entity);
  const held = primary?.attributes.includes(attribute) === true;
  if (held === on) return null;
  if (!on) {
    const rest = primary!.attributes.filter((id) => id !== attribute);
    return rest.length === 0
      ? { type: 'key.delete', entity: entity.id, id: primary!.id }
      : {
          type: 'key.update',
          entity: entity.id,
          id: primary!.id,
          set: { attributes: rest },
        };
  }
  const key: Command =
    primary === undefined
      ? {
          type: 'key.create',
          entity: entity.id,
          kind: 'primary',
          attributes: [attribute],
        }
      : {
          type: 'key.update',
          entity: entity.id,
          id: primary.id,
          set: { attributes: [...primary.attributes, attribute] },
        };
  const found = entity.attributes.find((each) => each.id === attribute);
  if (found?.nullable === false) return key;
  return {
    type: 'batch',
    commands: [
      key,
      {
        type: 'attribute.update',
        entity: entity.id,
        id: attribute,
        set: { nullable: false },
      },
    ],
  };
}

/** The NOT NULL check: `nullable: false` on, `nullable` unset off. */
export function notNullCommand(
  entity: string,
  attribute: Attribute,
  on: boolean,
): Command | null {
  if ((attribute.nullable === false) === on) return null;
  return on
    ? {
        type: 'attribute.update',
        entity,
        id: attribute.id,
        set: { nullable: false },
      }
    : {
        type: 'attribute.update',
        entity,
        id: attribute.id,
        unset: ['nullable'],
      };
}

/**
 * Up goes before the attribute above; down before the one two below, or
 * to the end (FR-15). The first row's up and the last row's down give none.
 */
export function moveCommand(
  entity: Entity,
  attribute: string,
  direction: 'up' | 'down',
): Command | null {
  const ids = entity.attributes.map((each) => each.id);
  const at = ids.indexOf(attribute);
  if (at < 0) return null;
  const move = {
    type: 'attribute.move',
    entity: entity.id,
    id: attribute,
  } as const;
  if (direction === 'up') {
    return at === 0 ? null : { ...move, before: ids[at - 1]! };
  }
  if (at === ids.length - 1) return null;
  const before = ids[at + 2];
  return before === undefined ? move : { ...move, before };
}

/**
 * What the delete dialog offers (FR-10, appendix E.3): an area tab's own
 * entity may leave the area or the model; an outside box and the whole
 * tab's entity only the model. With what deleting it from the model takes
 * along: the relationships it is the parent or child of, the subtypes it
 * is the supertype of, and the subject areas it is a member of (its place
 * in each goes too).
 */
export type DeleteChoice = (
  { kind: 'area'; area: string } | { kind: 'outside' | 'all' }
) & { relationships: number; subtypes: number; areas: number };

export function deleteChoice(
  model: ReadonlyModel,
  tab: string,
  entity: string,
): DeleteChoice {
  const relationships = model.relationships.filter(
    ({ data }) => data.parent === entity || data.child === entity,
  ).length;
  const subtypes = model.subtypes.filter(
    ({ data }) => data.supertype === entity,
  ).length;
  const areas = model.subjectAreas.filter(({ data }) =>
    data.entities.includes(entity),
  ).length;
  const counts = { relationships, subtypes, areas };
  if (tab === ALL_TAB) return { kind: 'all', ...counts };
  const area = model.subjectAreas.find(({ data }) => data.id === tab)?.data;
  return area?.entities.includes(entity) === true
    ? { kind: 'area', area: tab, ...counts }
    : { kind: 'outside', ...counts };
}

/** The delete dialog's command: from the model, or from the tab's area. */
export function deleteCommand(
  entity: string,
  from: 'model' | 'area',
  area?: string,
): Command {
  return from === 'area' && area !== undefined
    ? { type: 'subjectArea.removeEntities', id: area, entities: [entity] }
    : { type: 'entity.delete', id: entity };
}

/**
 * The "속성 추가" row (FR-15): `attribute.create` with the text as the name,
 * and as the physical name too in the physical view. Blank text (spaces
 * only too) gives none; the core makes the ID.
 */
export function addAttributeCommand(
  entity: string,
  names: Names,
  text: string,
): Command | null {
  if (text.trim() === '') return null;
  const create = { type: 'attribute.create', entity, name: text } as const;
  return names === 'logical' ? create : { ...create, physical: { name: text } };
}

/** Deleting an attribute (FR-15): no question; undo brings it back. */
export const deleteAttributeCommand = (
  entity: string,
  id: string,
): Command => ({ type: 'attribute.delete', entity, id });

/**
 * The attribute name cell (FR-13): the logical name (not blank), or the
 * physical name (blank unsets it; no physical name opens blank).
 */
export function attributeNameCommand(
  entity: string,
  attribute: Attribute,
  names: Names,
  text: string,
): FieldEdit {
  const update = {
    type: 'attribute.update',
    entity,
    id: attribute.id,
  } as const;
  if (names === 'logical') {
    if (text.trim() === '') return { error: NAME_EMPTY };
    if (text === attribute.name) return NOTHING;
    return { command: { ...update, set: { name: text } } };
  }
  if (text === (attribute.physical?.name ?? '')) return NOTHING;
  return {
    command:
      text === ''
        ? { ...update, unset: ['physical.name'] }
        : { ...update, set: { physical: { name: text } } },
  };
}

const sameType = (a: Attribute['type'], b: Attribute['type']) =>
  a?.base === b?.base &&
  a?.length === b?.length &&
  a?.precision === b?.precision &&
  a?.scale === b?.scale;

/**
 * The type cell (decision 11, appendix C.3): a domain or a logical type,
 * each unsetting the other (the format holds one of them), or neither. The
 * text the cell opened with gives none before it is read at all: read again,
 * it could name another domain of the same name, a domain named like a base,
 * drop a scale with no precision, or fail for a domain missing from the
 * dictionary. Else the same domain or type gives none; unreadable text an
 * error.
 */
export function typeCommand(
  model: ReadonlyModel,
  entity: string,
  attribute: Attribute,
  text: string,
): FieldEdit {
  const update = {
    type: 'attribute.update',
    entity,
    id: attribute.id,
  } as const;
  if (text.trim() === typeEditText(model, attribute).trim()) return NOTHING;
  const edit = parseTypeText(model, text);
  switch (edit.kind) {
    case 'invalid':
      return { error: TYPE_TEXT_ERROR };
    case 'clear':
      return attribute.domain === undefined && attribute.type === undefined
        ? NOTHING
        : { command: { ...update, unset: ['domain', 'type'] } };
    case 'domain':
      return attribute.domain === edit.domain && attribute.type === undefined
        ? NOTHING
        : {
            command: {
              ...update,
              set: { domain: edit.domain },
              unset: ['type'],
            },
          };
    case 'type':
      return attribute.domain === undefined &&
        sameType(attribute.type, edit.type)
        ? NOTHING
        : {
            command: { ...update, set: { type: edit.type }, unset: ['domain'] },
          };
  }
}

/** The entity form's fields (appendix D `entity-field-<필드>`). */
export type EntityField =
  'name' | 'physical-name' | 'schema' | 'scope' | 'definition' | 'note';

/**
 * An entity form field (FR-14, appendix C.2): `set` the value, `unset`
 * an emptied optional field; `scope` `both` unsets it (the default).
 */
export function entityFieldCommand(
  entity: Entity,
  field: EntityField,
  value: string,
): FieldEdit {
  const update = { type: 'entity.update', id: entity.id } as const;
  switch (field) {
    case 'name':
      if (value.trim() === '') return { error: NAME_EMPTY };
      return value === entity.name
        ? NOTHING
        : { command: { ...update, set: { name: value } } };
    case 'physical-name':
    case 'schema': {
      const key = field === 'schema' ? 'schema' : 'name';
      if (value === (entity.physical?.[key] ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: [`physical.${key}`] }
            : { ...update, set: { physical: { [key]: value } } },
      };
    }
    case 'scope': {
      const scope = value as Scope;
      if (scope === (entity.scope ?? 'both')) return NOTHING;
      return {
        command:
          scope === 'both'
            ? { ...update, unset: ['scope'] }
            : { ...update, set: { scope } },
      };
    }
    case 'definition':
    case 'note':
      if (value === (entity[field] ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: [field] }
            : { ...update, set: { [field]: value } },
      };
  }
}

/** The attribute form's text and choice fields (appendix D `attr-field-<필드>`). */
export type AttributeField =
  'name' | 'physical-name' | 'scope' | 'definition' | 'note';

/**
 * An attribute form field (FR-14, appendix C.2). `scope` `''` follows the
 * entity (unset); `both` is set, as an attribute's scope has no default.
 */
export function attributeFieldCommand(
  entity: string,
  attribute: Attribute,
  field: AttributeField,
  value: string,
): FieldEdit {
  const update = {
    type: 'attribute.update',
    entity,
    id: attribute.id,
  } as const;
  switch (field) {
    case 'name':
      return attributeNameCommand(entity, attribute, 'logical', value);
    case 'physical-name':
      return attributeNameCommand(entity, attribute, 'physical', value);
    case 'scope':
      if (value === (attribute.scope ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: ['scope'] }
            : { ...update, set: { scope: value as Scope } },
      };
    case 'definition':
    case 'note':
      if (value === (attribute[field] ?? '')) return NOTHING;
      return {
        command:
          value === ''
            ? { ...update, unset: [field] }
            : { ...update, set: { [field]: value } },
      };
  }
}

/** A subject area check of the entity form (FR-10): add to or remove from the area. */
export function areaCommand(
  model: ReadonlyModel,
  entity: string,
  area: string,
  on: boolean,
): Command | null {
  const found = model.subjectAreas.find(({ data }) => data.id === area)?.data;
  if (found === undefined || found.entities.includes(entity) === on) {
    return null;
  }
  return {
    type: on ? 'subjectArea.addEntities' : 'subjectArea.removeEntities',
    id: area,
    entities: [entity],
  };
}

/**
 * A drop on the canvas (FR-11, appendix C.2): `layout.placeNodes` of the
 * tab (no `subjectArea` on the whole model tab) with the moved boxes and
 * the tab's grid boxes pinned. `level` is the tab's level as drawn.
 */
export function placeNodesCommand(
  model: ReadonlyModel,
  tab: string,
  level: Level,
  moved: Readonly<Record<string, Point>>,
): Command {
  // Decision 6: pin the grid boxes so writing a layout moves none of them.
  const nodes: Record<string, Point> = Object.fromEntries(
    gridPlaces(model, tab, level),
  );
  Object.assign(nodes, moved);
  return {
    type: 'layout.placeNodes',
    ...(tab === ALL_TAB ? {} : { subjectArea: tab }),
    nodes,
  };
}

/** Where a new box goes with no canvas to ask: its top left at the grid's origin. */
const NO_CANVAS_CENTER: Point = {
  x: GRID_ORIGIN + MIN_BOX_WIDTH / 2,
  y: GRID_ORIGIN + HEAD_HEIGHT / 2,
};

const asIs = (point: Point): Point => point;

/**
 * The new entity form's create command (FR-09, decision 7, appendix C.1):
 * one batch of `entity.create` in the tab's area and `layout.placeNodes`
 * of the new box with the tab's grid pinned (decision 6). The box's top
 * left is `center` (the canvas center in flow coordinates; `null` with no
 * canvas) less half a box and half a head, moved off the layout's and the
 * grid's boxes.
 */
export function newEntityBatch(
  model: ReadonlyModel,
  tab: string,
  level: Level,
  center: Point | null,
  fields: { id: string; name: string; physicalName: string },
): Command {
  const pinned = gridPlaces(model, tab, level);
  const placed = Object.values(layoutOf(model, tab)?.nodes ?? {});
  const place = newEntityPlace(center ?? NO_CANVAS_CENTER, asIs, [
    ...placed,
    ...pinned.values(),
  ]);
  return newEntityCommand({ ...fields, tab, place, pinned });
}

/** What a cell or field edits: an entity, an attribute of one, or a relationship. */
export type EditTarget =
  | { entity: string; attribute?: string; relationship?: never }
  | { relationship: string; entity?: never; attribute?: never };

/** How much of a lost draft its toast quotes (appendix E.4). */
export const LOST_TEXT_LIMIT = 30;

/**
 * The toast's message for a draft whose target is gone from `model` (FR-04
 * "편집 중인 칸"), or `null` while it is there: the core's `not-found`
 * message for the command the draft would have given, and the typed text
 * on one line, cut after `LOST_TEXT_LIMIT` characters.
 */
export function lostDraftMessage(
  model: ReadonlyModel | undefined,
  target: EditTarget,
  text: string,
): string | null {
  if (model === undefined) return null;
  const entity = model.entities.find(
    (item) => item.data.id === target.entity,
  )?.data;
  let missing: string;
  if (target.relationship !== undefined) {
    if (relationshipOf(model, target.relationship) !== undefined) return null;
    missing = `relationship "${target.relationship}" does not exist`;
  } else if (entity === undefined) {
    missing = `entity "${target.entity}" does not exist`;
  } else if (
    target.attribute !== undefined &&
    !entity.attributes.some((item) => item.id === target.attribute)
  ) {
    missing = `attribute "${target.attribute}" does not exist in entity "${target.entity}"`;
  } else {
    return null;
  }
  const line = text.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  const quoted =
    chars.length > LOST_TEXT_LIMIT
      ? `${chars.slice(0, LOST_TEXT_LIMIT).join('')}…`
      : line;
  return `${refusalText(missing)} — 적은 글 "${quoted}"은 저장하지 않았습니다`;
}
