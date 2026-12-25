import type { CommandType } from './types.js';

/** A JSON Schema as written here: plain data, frozen when the module loads. */
export type CommandSchema = { readonly [keyword: string]: unknown };

const COMMON = 'urn:erdmaker:format:0.1:common#/$defs/';

/** One of the common definitions a command may point at (spec FR-03). */
type Common =
  | 'id'
  | 'scope'
  | 'dataType'
  | 'defaultValue'
  | 'validValues'
  | 'physicalTypes'
  | 'ext';

const ref = (name: Common): CommandSchema => ({ $ref: `${COMMON}${name}` });

/** A list of distinct IDs, as the schema preparation takes it (no keyword beside the `$ref`). */
const idList = (nonEmpty: boolean): CommandSchema => ({
  type: 'array',
  items: ref('id'),
  uniqueItems: true,
  ...(nonEmpty ? { minItems: 1 } : {}),
});

const ID = ref('id');
const SCOPE = ref('scope');
const EXT = ref('ext');

// The rules below are copied from the format schemas, word for word; a test
// compares each with the place it came from (`schemaAt`).

const TEXT: CommandSchema = { type: 'string' };

const NAME_SOURCE_VALUES = ['manual', 'comment', 'dictionary', 'inferred'];

/** `entity` `/properties/name`. */
const ENTITY_NAME: CommandSchema = {
  type: 'string',
  minLength: 1,
  description: 'Logical name.',
};

/** `entity` `/properties/nameSource`. */
const ENTITY_NAME_SOURCE: CommandSchema = { enum: NAME_SOURCE_VALUES };

/** `entity` `/properties/physical`. */
const ENTITY_PHYSICAL: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    name: { type: 'string', minLength: 1 },
    schema: { type: 'string' },
  },
};

/** `entity` `/$defs/attribute/properties/name`. */
const ATTRIBUTE_NAME: CommandSchema = {
  type: 'string',
  minLength: 1,
  description:
    'Logical name. For a migrated attribute with rolenamed=true this is the rolename.',
};

/** `entity` `/$defs/attribute/properties/scope`: no default, unlike the common one. */
const ATTRIBUTE_SCOPE: CommandSchema = {
  description:
    'both = exists in the logical and the physical model; logical = logical only; physical = physical only. Absent: inherits the scope of the entity.',
  enum: ['both', 'logical', 'physical'],
};

/** `entity` `/$defs/attribute/properties/nullable`. */
const ATTRIBUTE_NULLABLE: CommandSchema = { type: 'boolean', default: true };

/** `entity` `/$defs/attribute/properties/physical`. */
const ATTRIBUTE_PHYSICAL: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    name: { type: 'string', minLength: 1 },
    types: ref('physicalTypes'),
  },
};

/** `entity` `/$defs/attribute/properties/nameSource`. */
const ATTRIBUTE_NAME_SOURCE: CommandSchema = {
  enum: NAME_SOURCE_VALUES,
  description: 'Where the logical name came from.',
};

/** `entity` `/$defs/key/properties/kind`. */
const KEY_KIND: CommandSchema = {
  enum: ['primary', 'alternate', 'inversion'],
  description:
    'primary = PK, alternate = AK (unique), inversion = IE (non-unique index).',
};

/** `entity` `/$defs/key/properties/name`. */
const KEY_NAME: CommandSchema = { type: 'string' };

/** `entity` `/$defs/key/properties/physical`. */
const KEY_PHYSICAL: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    name: { type: 'string', minLength: 1 },
  },
};

/** `subject-area` `/properties/name`. */
const AREA_NAME: CommandSchema = { type: 'string', minLength: 1 };

/** `subject-area` `/properties/order`. */
const AREA_ORDER: CommandSchema = {
  type: 'integer',
  minimum: 0,
  description:
    'Display order within the group (or among ungrouped areas). Ties and missing values sort by id.',
};

const RI_ACTIONS = ['cascade', 'restrict', 'set-null', 'set-default', 'none'];

/** `relationship` `/properties/kind`. */
const RELATIONSHIP_KIND: CommandSchema = {
  enum: ['identifying', 'non-identifying', 'many-to-many'],
};

/** `relationship` `/properties/verbPhrase`. */
const RELATIONSHIP_VERB_PHRASE: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    parentToChild: { type: 'string' },
    childToParent: { type: 'string' },
  },
};

/** `relationship` `/properties/cardinality`. */
const RELATIONSHIP_CARDINALITY: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    parent: { enum: ['one', 'zero-or-one'], default: 'one' },
    child: {
      enum: ['zero-or-more', 'one-or-more', 'zero-or-one', 'exactly'],
      default: 'zero-or-more',
    },
    count: { type: 'integer', minimum: 1 },
  },
  if: { properties: { child: { const: 'exactly' } }, required: ['child'] },
  then: { required: ['count'] },
  else: { not: { required: ['count'] } },
};

/** `relationship` `/properties/referentialIntegrity`. */
const RELATIONSHIP_RI: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    parentInsert: { enum: RI_ACTIONS },
    parentUpdate: { enum: RI_ACTIONS },
    parentDelete: { enum: RI_ACTIONS },
    childInsert: { enum: RI_ACTIONS },
    childUpdate: { enum: RI_ACTIONS },
    childDelete: { enum: RI_ACTIONS },
  },
};

/** `relationship` `/properties/physical`. */
const RELATIONSHIP_PHYSICAL: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    name: { type: 'string', minLength: 1, description: 'FK constraint name.' },
  },
};

/** `relationship` `/allOf[0]`: an identifying relationship's parent is one. */
const IDENTIFYING_RULE: CommandSchema = {
  if: { properties: { kind: { const: 'identifying' } } },
  then: {
    properties: { cardinality: { properties: { parent: { const: 'one' } } } },
  },
};

/** The fields many-to-many has none of, by `relationship` `/allOf[1]`. */
const NOT_MANY_TO_MANY = {
  cardinality: false,
  parentKey: false,
  referentialIntegrity: false,
  physical: false,
};

/** `relationship` `/allOf[1]`, with the fields `more` names among those many-to-many lacks. */
const manyToManyRule = (
  more: Readonly<Record<string, false>> = {},
): CommandSchema => ({
  if: { properties: { kind: { const: 'many-to-many' } } },
  then: { properties: { ...NOT_MANY_TO_MANY, ...more } },
  else: { properties: { resolvedBy: false } },
});

/** A rolename (F04 appendix A): the attribute name and physical name of the entity schema. */
const rolename = (withId: boolean): CommandSchema => ({
  type: 'object',
  additionalProperties: false,
  required: ['name'],
  properties: {
    name: ATTRIBUTE_NAME,
    ...(withId ? { id: ID } : {}),
    physical: {
      type: 'object',
      additionalProperties: false,
      required: [],
      properties: { name: { type: 'string', minLength: 1 } },
    },
  },
});

/** `rolenames`: parent attribute ids to rolenames (F04 FR-05). */
const rolenames = (withId: boolean): CommandSchema => ({
  type: 'object',
  propertyNames: ID,
  additionalProperties: rolename(withId),
});

/** `subtype` `/properties/completeness`. */
const SUBTYPE_COMPLETENESS: CommandSchema = {
  enum: ['complete', 'incomplete'],
  default: 'incomplete',
};

/** `subtype` `/properties/exclusivity`. */
const SUBTYPE_EXCLUSIVITY: CommandSchema = {
  enum: ['exclusive', 'inclusive'],
  default: 'exclusive',
};

/** `subtype` `/properties/members/items/properties/discriminatorValue`. */
const DISCRIMINATOR_VALUE: CommandSchema = {
  type: ['string', 'number', 'boolean'],
};

/**
 * `subtype.create`'s members (F04 appendix A): the format's members, one
 * or more, each `id` left to be made when not given.
 */
const SUBTYPE_MEMBERS: CommandSchema = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['entity'],
    properties: {
      entity: ID,
      id: ID,
      discriminatorValue: DISCRIMINATOR_VALUE,
    },
  },
};

const SUBTYPE_FIELDS = {
  discriminator: ID,
  completeness: SUBTYPE_COMPLETENESS,
  exclusivity: SUBTYPE_EXCLUSIVITY,
  definition: TEXT,
  scope: SCOPE,
  ext: EXT,
};

const SUBTYPE_UNSET = [
  'discriminator',
  'completeness',
  'exclusivity',
  'definition',
  'scope',
  'ext',
];

const RELATIONSHIP_FIELDS = {
  name: TEXT,
  definition: TEXT,
  verbPhrase: RELATIONSHIP_VERB_PHRASE,
  cardinality: RELATIONSHIP_CARDINALITY,
  parentKey: ID,
  referentialIntegrity: RELATIONSHIP_RI,
  resolvedBy: ID,
  scope: SCOPE,
  physical: RELATIONSHIP_PHYSICAL,
  ext: EXT,
};

/** `dictionary` `/properties/{words,terms,domains}/items/properties/name`. */
const DICTIONARY_NAME: CommandSchema = { type: 'string', minLength: 1 };

/** `dictionary` `/properties/words/items/properties/classifier`. */
const WORD_CLASSIFIER: CommandSchema = {
  type: 'boolean',
  default: false,
  description:
    'true for class words that end a term and imply a domain category (번호, 금액, 일자 ...).',
};

/** `dictionary` `synonyms` and `forbiddenWords`: texts, not IDs, each once. */
const TEXT_LIST: CommandSchema = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  uniqueItems: true,
};

/**
 * A term's `words` (F05 FR-01): word IDs in order, one or more, as the
 * format has them; one may come twice, so no `uniqueItems`.
 */
const TERM_WORDS: CommandSchema = { type: 'array', items: ID, minItems: 1 };

/** A create's dictionary file: one the model has; no place in the format (F05 appendix A). */
const DICTIONARY_FILE: CommandSchema = { type: 'string', minLength: 1 };

const WORD_FIELDS = {
  englishName: TEXT,
  abbreviation: TEXT,
  definition: TEXT,
  classifier: WORD_CLASSIFIER,
  synonyms: TEXT_LIST,
  forbiddenWords: TEXT_LIST,
  ext: EXT,
};

const TERM_FIELDS = {
  words: TERM_WORDS,
  physicalName: TEXT,
  domain: ID,
  definition: TEXT,
  synonyms: TEXT_LIST,
  ext: EXT,
};

const DOMAIN_FIELDS = {
  category: TEXT,
  physicalTypes: ref('physicalTypes'),
  validValues: ref('validValues'),
  default: ref('defaultValue'),
  definition: TEXT,
  ext: EXT,
};

/** The most commands of a `batch`: a dictionary read from a workbook is one. */
export const MAX_BATCH = 20_000;

/** A command record: `type` first, then the fields of spec appendix A. */
function command(
  type: CommandType,
  required: readonly string[],
  properties: Readonly<Record<string, CommandSchema>>,
  rest: Readonly<Record<string, unknown>> = {},
): CommandSchema {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['type', ...required],
    properties: { type: { const: type }, ...properties },
    ...rest,
  };
}

/** A `set` record: every field optional. */
const set = (
  properties: Readonly<Record<string, CommandSchema>>,
  rest: Readonly<Record<string, unknown>> = {},
): CommandSchema => ({
  type: 'object',
  additionalProperties: false,
  properties,
  ...rest,
});

/** An `unset` list: distinct names from the list. */
const unset = (names: readonly string[]): CommandSchema => ({
  type: 'array',
  items: { enum: names },
  uniqueItems: true,
});

const ENTITY_FIELDS = {
  definition: TEXT,
  note: TEXT,
  scope: SCOPE,
  nameSource: ENTITY_NAME_SOURCE,
  physical: ENTITY_PHYSICAL,
  ext: EXT,
};

const ATTRIBUTE_FIELDS = {
  definition: TEXT,
  note: TEXT,
  scope: ATTRIBUTE_SCOPE,
  term: ID,
  domain: ID,
};

const ATTRIBUTE_MORE = {
  nullable: ATTRIBUTE_NULLABLE,
  default: ref('defaultValue'),
  validValues: ref('validValues'),
  physical: ATTRIBUTE_PHYSICAL,
  nameSource: ATTRIBUTE_NAME_SOURCE,
  ext: EXT,
};

const AREA_FIELDS = {
  definition: TEXT,
  group: ID,
  order: AREA_ORDER,
};

/** `layout` `/properties/nodes/additionalProperties/properties/x` and `y`. */
const LAYOUT_COORDINATE: CommandSchema = { type: 'integer' };

/** `layout` `/properties/display`. */
const LAYOUT_DISPLAY: CommandSchema = {
  type: 'object',
  additionalProperties: false,
  required: [],
  properties: {
    level: { enum: ['entity', 'key', 'attribute'] },
    names: { enum: ['logical', 'physical', 'both'] },
  },
};

/**
 * `nodes` of `layout.placeNodes` (F10 appendix A.1): the format's map, one
 * node or more, each with the format's `x` and `y` only.
 */
const LAYOUT_NODES: CommandSchema = {
  type: 'object',
  minProperties: 1,
  propertyNames: ID,
  additionalProperties: {
    type: 'object',
    additionalProperties: false,
    required: ['x', 'y'],
    properties: { x: LAYOUT_COORDINATE, y: LAYOUT_COORDINATE },
  },
};

/** Deep-freezes `value`, walking with a stack. */
function freeze<T>(value: T): T {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const next = pending.pop();
    if (typeof next !== 'object' || next === null || Object.isFrozen(next)) {
      continue;
    }
    Object.freeze(next);
    pending.push(...Object.values(next));
  }
  return value;
}

/**
 * The JSON Schema of each command (spec FR-03, appendix A), before the schema
 * preparation. Model values point at the format's common definitions or copy
 * the format's rules. Frozen all the way down: they are compiled on first
 * use, so a change before that would change the check.
 */
export const commandSchemas: { readonly [T in CommandType]: CommandSchema } =
  freeze({
    'entity.create': command('entity.create', ['name'], {
      name: ENTITY_NAME,
      id: ID,
      ...ENTITY_FIELDS,
      subjectArea: ID,
    }),
    'entity.update': command('entity.update', ['id'], {
      id: ID,
      set: set({ name: ENTITY_NAME, ...ENTITY_FIELDS }),
      unset: unset([
        'definition',
        'note',
        'scope',
        'nameSource',
        'physical',
        'physical.name',
        'physical.schema',
        'ext',
      ]),
    }),
    'entity.delete': command('entity.delete', ['id'], { id: ID }),
    'attribute.create': command(
      'attribute.create',
      ['entity', 'name'],
      {
        entity: ID,
        name: ATTRIBUTE_NAME,
        id: ID,
        ...ATTRIBUTE_FIELDS,
        dataType: ref('dataType'),
        ...ATTRIBUTE_MORE,
        before: ID,
      },
      { not: { required: ['domain', 'dataType'] } },
    ),
    'attribute.update': command('attribute.update', ['entity', 'id'], {
      entity: ID,
      id: ID,
      set: set(
        {
          name: ATTRIBUTE_NAME,
          ...ATTRIBUTE_FIELDS,
          type: ref('dataType'),
          ...ATTRIBUTE_MORE,
        },
        { not: { required: ['domain', 'type'] } },
      ),
      unset: unset([
        'definition',
        'note',
        'scope',
        'term',
        'domain',
        'type',
        'nullable',
        'default',
        'validValues',
        'physical',
        'physical.name',
        'physical.types',
        'nameSource',
        'ext',
      ]),
    }),
    'attribute.delete': command('attribute.delete', ['entity', 'id'], {
      entity: ID,
      id: ID,
    }),
    'attribute.move': command('attribute.move', ['entity', 'id'], {
      entity: ID,
      id: ID,
      before: ID,
    }),
    'key.create': command('key.create', ['entity', 'kind', 'attributes'], {
      entity: ID,
      kind: KEY_KIND,
      attributes: idList(true),
      id: ID,
      name: KEY_NAME,
      scope: SCOPE,
      physical: KEY_PHYSICAL,
      ext: EXT,
      before: ID,
    }),
    'key.update': command('key.update', ['entity', 'id'], {
      entity: ID,
      id: ID,
      set: set({
        kind: KEY_KIND,
        name: KEY_NAME,
        attributes: idList(true),
        scope: SCOPE,
        physical: KEY_PHYSICAL,
        ext: EXT,
      }),
      unset: unset(['name', 'scope', 'physical', 'physical.name', 'ext']),
    }),
    'key.delete': command('key.delete', ['entity', 'id'], {
      entity: ID,
      id: ID,
    }),
    'key.move': command('key.move', ['entity', 'id'], {
      entity: ID,
      id: ID,
      before: ID,
    }),
    'subjectArea.create': command('subjectArea.create', ['name'], {
      name: AREA_NAME,
      id: ID,
      ...AREA_FIELDS,
      entities: idList(false),
      ext: EXT,
    }),
    'subjectArea.update': command('subjectArea.update', ['id'], {
      id: ID,
      set: set({ name: AREA_NAME, ...AREA_FIELDS, ext: EXT }),
      unset: unset(['definition', 'group', 'order', 'ext']),
    }),
    'subjectArea.delete': command('subjectArea.delete', ['id'], { id: ID }),
    'subjectArea.addEntities': command(
      'subjectArea.addEntities',
      ['id', 'entities'],
      { id: ID, entities: idList(true) },
    ),
    'subjectArea.removeEntities': command(
      'subjectArea.removeEntities',
      ['id', 'entities'],
      { id: ID, entities: idList(true) },
    ),
    'relationship.create': command(
      'relationship.create',
      ['kind', 'parent', 'child'],
      {
        kind: RELATIONSHIP_KIND,
        parent: ID,
        child: ID,
        id: ID,
        ...RELATIONSHIP_FIELDS,
        rolenames: rolenames(true),
        adopt: { type: 'object', propertyNames: ID, additionalProperties: ID },
      },
      {
        allOf: [
          IDENTIFYING_RULE,
          manyToManyRule({ rolenames: false, adopt: false }),
        ],
      },
    ),
    'relationship.update': command('relationship.update', ['id'], {
      id: ID,
      // The format's conditions hold for the set once it gives a kind (F04
      // FR-01); the rest, which needs the kind now, is checked at the end.
      set: set(
        { kind: RELATIONSHIP_KIND, ...RELATIONSHIP_FIELDS },
        {
          allOf: [
            {
              if: { required: ['kind'] },
              then: { allOf: [IDENTIFYING_RULE, manyToManyRule()] },
            },
          ],
        },
      ),
      unset: unset([
        'name',
        'definition',
        'verbPhrase',
        'cardinality',
        'parentKey',
        'referentialIntegrity',
        'resolvedBy',
        'scope',
        'physical',
        'physical.name',
        'ext',
      ]),
      clearRolenames: idList(true),
      rolenames: rolenames(false),
      resync: { const: true },
    }),
    'relationship.delete': command('relationship.delete', ['id'], {
      id: ID,
      keepAttributes: { const: true },
    }),
    'subtype.create': command('subtype.create', ['supertype', 'members'], {
      supertype: ID,
      members: SUBTYPE_MEMBERS,
      id: ID,
      ...SUBTYPE_FIELDS,
    }),
    'subtype.update': command('subtype.update', ['id'], {
      id: ID,
      set: set(SUBTYPE_FIELDS),
      unset: unset(SUBTYPE_UNSET),
    }),
    'subtype.delete': command('subtype.delete', ['id'], { id: ID }),
    'subtype.addMember': command('subtype.addMember', ['subtype', 'entity'], {
      subtype: ID,
      entity: ID,
      id: ID,
      discriminatorValue: DISCRIMINATOR_VALUE,
      before: ID,
    }),
    'subtype.updateMember': command('subtype.updateMember', ['subtype', 'id'], {
      subtype: ID,
      id: ID,
      set: set({ discriminatorValue: DISCRIMINATOR_VALUE }),
      unset: unset(['discriminatorValue']),
      resync: { const: true },
    }),
    'subtype.removeMember': command('subtype.removeMember', ['subtype', 'id'], {
      subtype: ID,
      id: ID,
    }),
    'word.create': command('word.create', ['name'], {
      name: DICTIONARY_NAME,
      id: ID,
      ...WORD_FIELDS,
      file: DICTIONARY_FILE,
    }),
    'word.update': command('word.update', ['id'], {
      id: ID,
      set: set({ name: DICTIONARY_NAME, ...WORD_FIELDS }),
      unset: unset([
        'englishName',
        'abbreviation',
        'definition',
        'classifier',
        'synonyms',
        'forbiddenWords',
        'ext',
      ]),
    }),
    'word.delete': command('word.delete', ['id'], { id: ID }),
    'term.create': command('term.create', ['name'], {
      name: DICTIONARY_NAME,
      id: ID,
      ...TERM_FIELDS,
      file: DICTIONARY_FILE,
    }),
    'term.update': command('term.update', ['id'], {
      id: ID,
      set: set({ name: DICTIONARY_NAME, ...TERM_FIELDS }),
      unset: unset([
        'words',
        'physicalName',
        'domain',
        'definition',
        'synonyms',
        'ext',
      ]),
    }),
    'term.delete': command('term.delete', ['id'], { id: ID }),
    'domain.create': command('domain.create', ['name', 'dataType'], {
      name: DICTIONARY_NAME,
      dataType: ref('dataType'),
      id: ID,
      ...DOMAIN_FIELDS,
      file: DICTIONARY_FILE,
    }),
    'domain.update': command('domain.update', ['id'], {
      id: ID,
      set: set({
        name: DICTIONARY_NAME,
        category: TEXT,
        type: ref('dataType'),
        physicalTypes: ref('physicalTypes'),
        validValues: ref('validValues'),
        default: ref('defaultValue'),
        definition: TEXT,
        ext: EXT,
      }),
      unset: unset([
        'category',
        'physicalTypes',
        'validValues',
        'default',
        'definition',
        'ext',
      ]),
    }),
    'domain.delete': command('domain.delete', ['id'], { id: ID }),
    'layout.placeNodes': command('layout.placeNodes', ['nodes'], {
      subjectArea: ID,
      nodes: LAYOUT_NODES,
      resetEdges: { const: true },
    }),
    'layout.update': command('layout.update', [], {
      subjectArea: ID,
      set: set({ display: LAYOUT_DISPLAY }),
      unset: unset(['display', 'display.level', 'display.names']),
    }),
    // The envelope only: each sub-command is checked against its own schema (spec FR-08).
    batch: command('batch', ['commands'], {
      commands: {
        type: 'array',
        items: { type: 'object' },
        minItems: 1,
        maxItems: MAX_BATCH,
      },
    }),
  });
