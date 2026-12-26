import type { Command, ReadonlyModel, Scope } from '@erdmaker/core';
import type { Level, Names } from '../state/memory';
import { ALL_TAB } from '../state/tabs';
import type { Attribute, Entity } from './names';
import { parseTypeText, TYPE_TEXT_ERROR, typeEditText } from './type-text';
import {
  fitWidth,
  HEAD_HEIGHT,
  layoutHeight,
  layoutOf,
  MAX_BOX_WIDTH,
  MIN_BOX_WIDTH,
} from './boxes';
import { GRID_ORIGIN } from './grid';
import { newEntityCommand, newEntityPlace } from './new-entity';
import { relationshipOf } from './relationship-edit';
import { refusalText } from './refusal-text';
import type { Point } from './routes';
import { gridPlaces, tabEntities } from './view';

/**
 * The commands of the right panel's cells and forms (appendix C.2): plain
 * JSON read off the model, run by the edit session. A value equal to the
 * model's gives no command.
 */

/** The text under a name cell left blank (appendix E.4). */
export const NAME_EMPTY = '논리명은 비울 수 없습니다';

/** A text field's commit: a command, an error under the field, or nothing to do (`{}`). */
export type FieldEdit =
  /** `notice`: what the command does besides, to tell once it is done. */
  | { command: Command; notice?: string; error?: never }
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

type Types = Readonly<Record<string, string>>;

const sameTexts = (a: Types | undefined, b: Types) =>
  a !== undefined &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(b).every(([dbms, text]) => a[dbms] === text);

/** What goes with the old type, told: an `AUTO_INCREMENT` or a `COLLATE` may be in it. */
export function droppedTypes(
  old: Types | undefined,
  next: Types = {},
): { notice?: string } {
  const gone = Object.entries(old ?? {}).filter(
    ([dbms, text]) => next[dbms] !== text,
  );
  if (gone.length === 0) return {};
  const list = gone.map(([dbms, text]) => `${dbms} ${text}`).join(', ');
  return {
    notice: `전 타입에 적혀 있던 DBMS 타입(${list})은 뺐습니다. 필요한 옵션은 DBMS 타입 칸에 적으세요`,
  };
}

/** What `droppedTypes` tells of a command that takes an attribute's DBMS types away. */
export function droppedBy(
  model: ReadonlyModel,
  command: Command,
): string | undefined {
  if (command.type !== 'attribute.update') return undefined;
  const unset: readonly string[] = command.unset ?? [];
  if (!unset.includes('physical.types')) return undefined;
  const attribute = model.entities
    .find(({ data }) => data.id === command.entity)
    ?.data.attributes.find(({ id }) => id === command.id);
  return droppedTypes(attribute?.physical?.types).notice;
}

/** The DBMSs an attribute may have a type of its own for: the model's (both we know, with none), and those it has. */
export function attributeDbms(
  model: ReadonlyModel,
  attribute: Attribute,
): string[] {
  const targets = (model.manifest?.data.targets ?? []).map(({ dbms }) => dbms);
  return [
    ...new Set([
      ...(targets.length === 0 ? ['postgresql', 'mysql'] : targets),
      ...Object.keys(attribute.physical?.types ?? {}),
    ]),
  ];
}

/** A DBMS type field: the text goes into the DDL as it is; blank leaves it to the type. */
export function dbmsTypeCommand(
  entity: string,
  attribute: Attribute,
  dbms: string,
  text: string,
): FieldEdit {
  const now: Types = attribute.physical?.types ?? {};
  const next = text.trim();
  if (next === (now[dbms] ?? '')) return NOTHING;
  const types = Object.fromEntries(
    Object.entries({ ...now, [dbms]: next }).filter(([, type]) => type !== ''),
  );
  const update = {
    type: 'attribute.update',
    entity,
    id: attribute.id,
  } as const;
  return {
    command:
      Object.keys(types).length === 0
        ? { ...update, unset: ['physical.types'] }
        : { ...update, set: { physical: { types } } },
  };
}

type Default = NonNullable<Attribute['default']>;

/** The text of a default: `=` and an SQL expression, else a value, quoted where it would read as another. */
export function defaultText(value: Default | undefined): string {
  if (value === undefined) return '';
  if (typeof value === 'object') return `=${value.expression}`;
  if (typeof value !== 'string') return String(value);
  return value.trim() !== value || /^(?:$|[='])/.test(value)
    ? `'${value.replaceAll("'", "''")}'`
    : value;
}

/** The base of the attribute's type, or of its domain's. */
function baseOf(model: ReadonlyModel, attribute: Attribute) {
  if (attribute.domain === undefined) return attribute.type?.base;
  return model.dictionaries
    .flatMap(({ data }) => data.domains ?? [])
    .find(({ id }) => id === attribute.domain)?.type?.base;
}

const NUMERIC = new Set(['integer', 'decimal', 'float']);

/** A value as the attribute's type holds it: a number, a boolean, else the text. */
function valueOf(
  base: string | undefined,
  text: string,
): string | number | boolean {
  if (
    base !== undefined &&
    NUMERIC.has(base) &&
    /^-?\d+(?:\.\d+)?(?:e[-+]?\d+)?$/.test(text) &&
    // As written, but for zeros at the end (`1.00`): `0010` and digits a
    // number cannot hold stay a text.
    String(Number(text)) ===
      (/^[^e]*\.[^e]*$/.test(text) ? text.replace(/\.?0+$/, '') : text)
  ) {
    const number = Number(text);
    // The format holds no whole number past what is exact (`6e+23`).
    return Number.isInteger(number) && !Number.isSafeInteger(number)
      ? text
      : number;
  }
  if (base === 'boolean' && /^(?:true|false)$/i.test(text)) {
    return text.toLowerCase() === 'true';
  }
  return text;
}

/** A default as written: `=now()` an expression, `'…'` a text as it is, else a value of the type. */
export function readDefault(
  base: string | undefined,
  given: string,
): { value: Default } | { error: string } {
  if (given.startsWith('=')) {
    const expression = given.slice(1).trim();
    return expression === ''
      ? { error: '= 뒤에 SQL 식을 적어 주세요' }
      : { value: { expression } };
  }
  return {
    value: /^'(?:[^']|'')*'$/.test(given)
      ? given.slice(1, -1).replaceAll("''", "'")
      : valueOf(base, given),
  };
}

/** The default field: blank for none, `=now()` an expression, `'…'` a text as it is. */
export function defaultCommand(
  model: ReadonlyModel,
  entity: string,
  attribute: Attribute,
  text: string,
): FieldEdit {
  const given = text.trim();
  if (given === defaultText(attribute.default)) return NOTHING;
  const update = {
    type: 'attribute.update',
    entity,
    id: attribute.id,
  } as const;
  if (given === '') return { command: { ...update, unset: ['default'] } };
  const read = readDefault(baseOf(model, attribute), given);
  return 'error' in read
    ? read
    : { command: { ...update, set: { default: read.value } } };
}

type ValidValues = NonNullable<Attribute['validValues']>;

/** A value as its line has it: quoted when it has a colon, or another kind of value reads the same. */
const validValueText = (
  values: ValidValues,
  value: ValidValues[number]['value'],
): string =>
  typeof value === 'string' &&
  (value.includes(':') ||
    value.startsWith("'") ||
    values.some((one) => one.value !== value && String(one.value) === value))
    ? `'${value.replaceAll("'", "''")}'`
    : String(value);

/** The valid values, one a line: `값: 뜻`. */
export const validValuesText = (values: ValidValues | undefined): string =>
  (values ?? [])
    .map(({ value, meaning }) => {
      const text = validValueText(values ?? [], value);
      return meaning === undefined ? text : `${text}: ${meaning}`;
    })
    .join('\n');

/** Whether the text reads back as the values: not with a colon or a line break in one. */
export const validValuesEditable = (values: ValidValues | undefined): boolean =>
  (values ?? []).every(
    ({ value, meaning }) =>
      !/[:\n]|^\s|\s$|^$/.test(String(value)) &&
      !/\n|^\s|\s$|^$/.test(meaning ?? '뜻'),
  );

export function validValuesCommand(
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
  const lines = linesOf(text);
  if (lines.join('\n') === validValuesText(attribute.validValues)) {
    return NOTHING;
  }
  if (lines.length === 0) {
    return { command: { ...update, unset: ['validValues'] } };
  }
  const read = readValidValues(
    baseOf(model, attribute),
    lines,
    attribute.validValues,
  );
  return 'error' in read
    ? read
    : { command: { ...update, set: { validValues: read.values } } };
}

export const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

/** Lines of `값: 뜻` as values of the type; one `before` had keeps its kind. */
export function readValidValues(
  base: string | undefined,
  lines: readonly string[],
  before: ValidValues | undefined,
):
  | { values: { value: string | number | boolean; meaning?: string }[] }
  | { error: string } {
  const values: { value: string | number | boolean; meaning?: string }[] = [];
  for (const line of lines) {
    // `'09:00': 아침`: a value in quotes is a text, a colon in it too.
    const quoted = /^('(?:[^']|'')*')\s*(?::(.*))?$/s.exec(line);
    const colon = line.indexOf(':');
    const value = (
      quoted ? quoted[1]! : colon < 0 ? line : line.slice(0, colon)
    ).trim();
    const meaning = (
      quoted ? (quoted[2] ?? '') : colon < 0 ? '' : line.slice(colon + 1)
    ).trim();
    if (value === '') return { error: `값이 없는 줄입니다: ${line}` };
    // In a workbook one of several lines, or that starts with a quote, is in
    // quotes; one a person wrote in quotes (`'가'`) stays as it is.
    const meant = /^'(?=''|[^]*\n)(?:[^']|'')*'$/.test(meaning)
      ? meaning.slice(1, -1).replaceAll("''", "'")
      : meaning;
    // A value kept keeps its kind: a text of digits is not made a number.
    const kept = before?.find(
      (item) => validValueText(before, item.value) === value,
    );
    values.push({
      value:
        kept?.value ??
        (quoted
          ? value.slice(1, -1).replaceAll("''", "'")
          : valueOf(base, value)),
      ...(meant === '' ? {} : { meaning: meant }),
    });
  }
  return { values };
}

type Key = NonNullable<Entity['keys']>[number];

/** An alternate key's or an index's form: made with no `key`, else changed. */
export function keyCommand(
  entity: string,
  key: Key | undefined,
  fields: {
    kind: 'alternate' | 'inversion';
    attributes: readonly string[];
    physicalName: string;
  },
): Command | null {
  const { kind, attributes } = fields;
  const before = key?.physical?.name ?? '';
  // A name not typed in stays as it is, a space at its end too.
  const name =
    fields.physicalName === before ? before : fields.physicalName.trim();
  const physical = name === '' ? {} : { physical: { name } };
  if (key === undefined) {
    return { type: 'key.create', entity, kind, attributes, ...physical };
  }
  const sameAttributes =
    key.attributes.length === attributes.length &&
    key.attributes.every((id, at) => id === attributes[at]);
  if (key.kind === kind && sameAttributes && before === name) return null;
  return {
    type: 'key.update',
    entity,
    id: key.id,
    set: {
      ...(key.kind === kind ? {} : { kind }),
      ...(sameAttributes ? {} : { attributes }),
      ...(before === name ? {} : physical),
    },
    ...(name === '' && before !== '' ? { unset: ['physical.name'] } : {}),
  };
}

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
  // The DBMS types were written for the old type and win over the new one in
  // the DDL: they go with it.
  const old = attribute.physical?.types;
  const stale = old === undefined ? [] : (['physical.types'] as const);
  const edit = parseTypeText(model, text);
  switch (edit.kind) {
    case 'invalid':
      return { error: TYPE_TEXT_ERROR };
    case 'clear':
      return attribute.domain === undefined && attribute.type === undefined
        ? NOTHING
        : {
            command: { ...update, unset: ['domain', 'type', ...stale] },
            ...droppedTypes(old),
          };
    case 'domain':
      return attribute.domain === edit.domain && attribute.type === undefined
        ? NOTHING
        : {
            command: {
              ...update,
              set: { domain: edit.domain },
              unset: ['type', ...stale],
            },
            ...droppedTypes(old),
          };
    case 'type':
      return attribute.domain === undefined &&
        sameType(attribute.type, edit.type) &&
        // Typed anew over a DBMS type (`int` over `bigint`): that goes.
        (edit.types === undefined
          ? old === undefined
          : sameTexts(old, edit.types))
        ? NOTHING
        : {
            command: {
              ...update,
              set: {
                type: edit.type,
                ...(edit.types === undefined
                  ? {}
                  : { physical: { types: edit.types } }),
              },
              unset: ['domain', ...(edit.types === undefined ? stale : [])],
            },
            ...droppedTypes(old, edit.types),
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
  const nodes = layoutOf(model, tab)?.nodes ?? {};
  const taken = tabEntities(model, tab).flatMap((entity) => {
    const node = Object.hasOwn(nodes, entity.id) ? nodes[entity.id] : undefined;
    const at = node ?? pinned.get(entity.id);
    return at === undefined
      ? []
      : [
          {
            x: at.x,
            y: at.y,
            width: node?.width ?? MAX_BOX_WIDTH,
            height: layoutHeight(entity, level),
          },
        ];
  });
  const place = newEntityPlace(
    center ?? NO_CANVAS_CENTER,
    asIs,
    taken,
    Math.max(
      fitWidth(fields.name, undefined, []),
      fitWidth(fields.physicalName, undefined, []),
    ),
  );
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

type Area = ReadonlyModel['subjectAreas'][number]['data'];

/** A new, empty subject area; blank text gives none. */
export const newAreaCommand = (name: string): Command | null =>
  name.trim() === '' ? null : { type: 'subjectArea.create', name: name.trim() };

/** A subject area's name, or its group (`''` takes it out of one). */
export function areaFieldCommand(
  area: Area,
  field: 'name' | 'group',
  value: string,
): FieldEdit {
  const update = { type: 'subjectArea.update', id: area.id } as const;
  if (value === (area[field] ?? '')) return NOTHING;
  if (field === 'name') {
    return value.trim() === ''
      ? { error: '주제영역 이름은 비울 수 없습니다' }
      : { command: { ...update, set: { name: value } } };
  }
  return {
    command:
      value === ''
        ? { ...update, unset: ['group'] }
        : { ...update, set: { group: value } },
  };
}
