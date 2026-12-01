import { commandSchemas, ddlDialects } from '@erdmaker/core';
import { COMMON_DEFS, deepFreeze } from './common.js';
import { expandRefs } from './expand.js';

/** The thirteen tools of appendix A, in its order. */
export const TOOL_NAMES = Object.freeze([
  'list_entities',
  'get_entity',
  'search_model',
  'get_subject_area',
  'lookup_term',
  'create_entity',
  'add_attribute',
  'create_relationship',
  'rename',
  'apply_changeset',
  'validate_model',
  'check_naming',
  'generate_ddl',
] as const);

export type ToolName = (typeof TOOL_NAMES)[number];

/** The kinds `search_model` looks through, in the order of its results (appendix A.1). */
export const SEARCH_KINDS = Object.freeze([
  'entity',
  'attribute',
  'relationship',
  'subjectArea',
  'word',
  'term',
  'domain',
] as const);

/** The kinds of naming violation `check_naming` can keep (appendix A.4). */
export const NAMING_KINDS = Object.freeze([
  'unknown-word',
  'term',
  'abbreviation',
  'domain',
  'unassessable',
] as const);

/** The page sizes of the tools that page (appendix A.1, A.4). */
export const PAGE_SIZES = Object.freeze({
  list_entities: { max: 500, default: 100 },
  search_model: { max: 200, default: 50 },
  get_subject_area: { max: 500, default: 100 },
  validate_model: { max: 500, default: 100 },
  check_naming: { max: 500, default: 100 },
} as const);

/** The most lines and the default of one `generate_ddl` call (appendix A.4). */
export const DDL_LINES = Object.freeze({ max: 2000, default: 500 });

type Json = Record<string, unknown>;
type Fields = Record<string, Json>;

/** A copy of `field` with the server's own `description` (FR-01: field texts are the implementation's). */
const described = (field: unknown, description: string): Json => ({
  ...(field as Json),
  description,
});

/** The format's ID: the common definition, with a text of its own. */
const idField = (description: string): Json =>
  described(expandRefs(COMMON_DEFS.id), description);

const MODEL: Json = {
  type: 'string',
  minLength: 1,
  maxLength: 4096,
  description:
    'Model folder, relative to the opened folder ("." for the opened folder itself). Leave it out when the folder has one model.',
};

/** `model` and `changeset` (appendix A.0); what `changeset` does depends on the tool. */
const envelope = (changeset: string): Fields => ({
  model: MODEL,
  changeset: idField(changeset),
});

const READ_CHANGESET =
  'A pending changeset to look through: the result is the model with its commands run in memory. The files stay as they are.';

/** The envelope of the four edit tools (appendix A.0). */
const EDIT_ENVELOPE: Fields = {
  ...envelope(
    'The pending changeset to add the change to. Leave it out to add to the changeset this session has open, or to start one.',
  ),
  newChangeset: {
    type: 'boolean',
    description:
      'true to start a new changeset for this change. Cannot be given with changeset.',
  },
  title: {
    type: 'string',
    minLength: 1,
    maxLength: 200,
    description: 'Sets the title of the changeset.',
  },
  description: {
    type: 'string',
    minLength: 1,
    maxLength: 2000,
    description: 'Sets the description of the changeset.',
  },
};

/** `limit` and `cursor` of a tool that pages (FR-10). */
const page = (tool: keyof typeof PAGE_SIZES, items: string): Fields => {
  const size = PAGE_SIZES[tool];
  return {
    limit: {
      type: 'integer',
      minimum: 1,
      maximum: size.max,
      default: size.default,
      description: `How many ${items} one page has (1 to ${size.max}, default ${size.default}).`,
    },
    cursor: {
      type: 'string',
      description: `The nextCursor of the previous page. Leave it out for the first page.`,
    },
  };
};

/** A tool's input schema: an object of the named fields and no others. */
const tool = (properties: Fields, required: readonly string[] = []): Json => ({
  type: 'object',
  additionalProperties: false,
  ...(required.length > 0 ? { required: [...required] } : {}),
  properties,
});

/**
 * A command's schema with every `$ref` expanded, without `type` and the
 * fields `drop` names (in `properties` and `required`), and with the
 * server's texts on the fields left (decision 2, FR-13 4).
 */
function fromCommand(
  type: keyof typeof commandSchemas,
  drop: readonly string[],
  texts: Readonly<Record<string, string>>,
): Json {
  const schema = expandRefs(commandSchemas[type]) as Json;
  const gone = new Set(['type', ...drop]);
  const properties: Fields = {};
  for (const [name, field] of Object.entries(schema.properties as Fields)) {
    if (gone.has(name)) continue;
    const text = texts[name];
    if (text === undefined) throw new Error(`No text for ${type} ${name}`);
    properties[name] = described(field, text);
  }
  return {
    ...schema,
    required: (schema.required as string[]).filter((name) => !gone.has(name)),
    properties,
  };
}

/** `schema` with `more` after its own fields. */
const withFields = (schema: Json, more: Fields): Json => ({
  ...schema,
  properties: { ...(schema.properties as Fields), ...more },
});

const ENTITY_TEXTS: Readonly<Record<string, string>> = {
  name: 'Logical name of the entity.',
  id: 'Entity id. Made from the name when left out; never changes afterwards.',
  definition: 'What the entity is.',
  note: 'A free note.',
  scope:
    'both (logical and physical, the default), logical (logical model only) or physical (physical model only).',
  nameSource: 'Where the logical name came from.',
  physical: 'Physical side: the table name and the database schema.',
  ext: 'Free-form data kept as it is.',
  subjectArea: 'A subject area to put the new entity in.',
};

const ATTRIBUTE_TEXTS: Readonly<Record<string, string>> = {
  entity: 'Id of the entity the attribute goes in.',
  name: 'Logical name of the attribute.',
  id: 'Attribute id. Made from the name when left out; never changes afterwards.',
  definition: 'What the attribute is.',
  note: 'A free note.',
  scope:
    'both, logical or physical. Left out, the attribute takes the scope of its entity.',
  term: 'Id of the dictionary term the name follows (see lookup_term).',
  domain: 'Id of the dictionary domain that gives the type. Not with dataType.',
  dataType:
    'DBMS-neutral logical type, such as { "base": "string", "length": 20 }. Not with domain.',
  nullable: 'Whether the column takes NULL (default true).',
  default: 'Default value; { "expression": "..." } for an SQL expression.',
  validValues: 'The values the attribute may take, each with a meaning.',
  physical:
    'Physical side: the column name, and types per DBMS written as they go into DDL.',
  nameSource: 'Where the logical name came from.',
  ext: 'Free-form data kept as it is.',
  before: 'Id of the attribute to put the new one before. Left out: last.',
};

const RELATIONSHIP_TEXTS: Readonly<Record<string, string>> = {
  kind: 'identifying (the parent key becomes part of the child key), non-identifying, or many-to-many.',
  parent: 'Id of the parent entity.',
  child: 'Id of the child entity.',
  id: 'Relationship id. Made from the entities when left out; never changes afterwards.',
  name: 'Logical name of the relationship.',
  definition: 'What the relationship is.',
  verbPhrase: 'How to read the relationship in each direction.',
  cardinality:
    'How many children a parent has, and whether a child needs its parent.',
  parentKey:
    'Id of the parent key the child refers to. Left out: the primary key.',
  referentialIntegrity: 'What happens on insert, update and delete.',
  resolvedBy: 'Id of the entity that resolves a many-to-many relationship.',
  scope:
    'both (logical and physical, the default), logical (logical model only) or physical (physical model only).',
  physical: 'Physical side: the name of the foreign key constraint.',
  ext: 'Free-form data kept as it is.',
  rolenames:
    'Rolenames by parent attribute id: the name the migrated attribute takes in the child.',
};

const PRIMARY_KEY: Json = {
  type: 'boolean',
  description: 'true to make the attribute part of the primary key.',
};

/** `create_entity`'s `attributes` item: `attribute.create` without `entity` and `before` (appendix A.2). */
const attributeItem = (): Json =>
  withFields(
    fromCommand('attribute.create', ['entity', 'before'], ATTRIBUTE_TEXTS),
    {
      primaryKey: PRIMARY_KEY,
    },
  );

/** Every tool's input schema, made from the core's command schemas (decision 2, appendix A). */
function makeSchemas(): Record<ToolName, Json> {
  const readEnvelope = envelope(READ_CHANGESET);
  return {
    list_entities: tool({
      subjectArea: idField(
        'Id of a subject area: only its entities. Left out: every entity.',
      ),
      ...page('list_entities', 'entities'),
      ...readEnvelope,
    }),
    get_entity: tool(
      {
        entity: idField('Id of the entity.'),
        ...readEnvelope,
      },
      ['entity'],
    ),
    search_model: tool(
      {
        query: {
          type: 'string',
          minLength: 1,
          maxLength: 200,
          description:
            'Text to find in ids, names, physical names and definitions (case and width do not matter).',
        },
        kinds: {
          type: 'array',
          minItems: 1,
          uniqueItems: true,
          // Typed items let Ajv check uniqueness by hashing; untyped, it compares
          // every pair (2단계 리뷰, appendix A per the lead).
          items: { type: 'string', enum: [...SEARCH_KINDS] },
          description: 'The kinds of object to look through. Left out: all.',
        },
        ...page('search_model', 'matches'),
        ...readEnvelope,
      },
      ['query'],
    ),
    get_subject_area: tool({
      subjectArea: idField(
        'Id of the subject area to show with its entities. Left out: the list of subject areas.',
      ),
      ...page('get_subject_area', 'entities'),
      ...readEnvelope,
    }),
    lookup_term: tool(
      {
        name: {
          type: 'string',
          maxLength: 1000,
          description:
            'A logical name, such as an attribute name, to look up in the dictionary.',
        },
        term: idField('Id of the term an attribute names, if any.'),
        ...readEnvelope,
      },
      ['name'],
    ),
    create_entity: withFields(fromCommand('entity.create', [], ENTITY_TEXTS), {
      attributes: {
        type: 'array',
        minItems: 1,
        maxItems: 200,
        items: attributeItem(),
        description:
          'Attributes of the new entity, in order. primaryKey: true puts one in the primary key.',
      },
      ...EDIT_ENVELOPE,
    }),
    add_attribute: withFields(
      fromCommand('attribute.create', [], ATTRIBUTE_TEXTS),
      { primaryKey: PRIMARY_KEY, ...EDIT_ENVELOPE },
    ),
    create_relationship: withFields(
      fromCommand('relationship.create', [], RELATIONSHIP_TEXTS),
      EDIT_ENVELOPE,
    ),
    rename: tool(
      {
        kind: {
          enum: ['entity', 'attribute', 'key', 'relationship', 'subjectArea'],
          description: 'What to rename.',
        },
        id: idField(
          'Id of the object to rename. The id itself does not change.',
        ),
        entity: idField(
          'Id of the entity that has the attribute or key. Only for an attribute or a key.',
        ),
        name: { type: 'string', description: 'The new logical name.' },
        physicalName: {
          type: 'string',
          minLength: 1,
          description:
            'The new physical name (table, column, index or foreign key constraint). Not for a subject area.',
        },
        ...EDIT_ENVELOPE,
      },
      ['kind', 'id'],
    ),
    apply_changeset: tool(
      envelope(
        'The pending changeset to apply. Left out: the changeset this session has open.',
      ),
    ),
    validate_model: tool({
      ...page('validate_model', 'issues'),
      ...envelope(READ_CHANGESET),
    }),
    check_naming: tool({
      kinds: {
        type: 'array',
        minItems: 1,
        uniqueItems: true,
        items: { type: 'string', enum: [...NAMING_KINDS] },
        description: 'The kinds of violation to list. Left out: all.',
      },
      ...page('check_naming', 'violations'),
      ...readEnvelope,
    }),
    generate_ddl: tool(
      {
        dialect: {
          enum: Object.keys(ddlDialects),
          description: 'The database to write the DDL for.',
        },
        startLine: {
          type: 'integer',
          minimum: 1,
          default: 1,
          description: 'Number of the first line to return (default 1).',
        },
        maxLines: {
          type: 'integer',
          minimum: 1,
          maximum: DDL_LINES.max,
          default: DDL_LINES.default,
          description: `How many lines to return (1 to ${DDL_LINES.max}, default ${DDL_LINES.default}).`,
        },
        ...readEnvelope,
      },
      ['dialect'],
    ),
  };
}

let schemas: Readonly<Record<ToolName, Readonly<Json>>> | undefined;

/**
 * Every tool's input schema with no `$ref` and no `$defs` (decision 2),
 * made on first use and frozen all the way down: the same object is
 * published in `tools/list` and checked by `checkInput`.
 */
export function toolInputSchemas(): Readonly<Record<ToolName, Readonly<Json>>> {
  schemas ??= deepFreeze(makeSchemas());
  return schemas;
}
