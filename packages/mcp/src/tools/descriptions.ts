import type { ToolName } from '../schemas/tools.js';

// The tools' descriptions (FR-01): what each does, whether it writes model
// files, and what to call next, in one English paragraph.

export const DESCRIPTIONS: Readonly<Record<ToolName, string>> = Object.freeze({
  list_entities:
    'Lists the entities of a model in id order: id, logical name, physical (table) name, schema, scope and the number of attributes. Give subjectArea to list only that subject area. Pages with limit and cursor. Writes nothing. Call get_entity for the whole of one entity.',
  get_entity:
    'Gives one entity as its file holds it (attributes, keys, physical names), with its file, the relationships it is parent or child of, the subtypes it is supertype or member of, and the subject areas it is in. Writes nothing. Find ids with list_entities or search_model.',
  search_model:
    'Finds entities, attributes, relationships, subject areas and dictionary words, terms and domains whose id, name, physical name or definition holds the query (after NFKC and lower case). Exact matches of id or name come first. Pages with limit and cursor. Writes nothing. Call get_entity or lookup_term next.',
  get_subject_area:
    'Without subjectArea, lists the area groups and every subject area (the tabs of the diagram). With subjectArea, gives that subject area, whether it has a layout, and rows of its entities (paged), with ids it names that the model lacks. Writes nothing.',
  lookup_term:
    'Looks a logical name up in the standard dictionary: whether it is a term, or how it splits into dictionary words, with candidate physical names and domains (and the data of those domains). Writes nothing. Use the answer for the physical name and domain of add_attribute or create_entity.',
  create_entity:
    'Makes an entity, with attributes (mark primaryKey on those of the primary key). With auto-apply off it does not change the model files: it adds core commands to the open pending changeset of the model (or a new one) and returns it. Call apply_changeset to write it, then validate_model.',
  add_attribute:
    'Adds an attribute to an entity, at the end or before another; primaryKey also puts it in the primary key. With auto-apply off it does not change the model files: it adds core commands to the open pending changeset. Call apply_changeset to write it, then validate_model.',
  create_relationship:
    'Relates a parent entity to a child entity (identifying, non-identifying or many-to-many); the key of the parent migrates to the child. A refusal that needs rolenames says which. With auto-apply off it does not change the model files: it adds a core command to the open pending changeset. Call apply_changeset to write it.',
  rename:
    'Changes the logical name, the physical name, or both, of an entity, attribute, key, relationship or subject area (a subject area has no physical name). Ids and file names never change. With auto-apply off it does not change the model files: it adds a core command to the open pending changeset. Call apply_changeset to write it.',
  apply_changeset:
    'Writes a pending changeset to the model files: runs its commands on the files as they are now and, when they still apply, writes the files that change and removes the changeset file. Without changeset it applies the open changeset of the model. Call validate_model next.',
  validate_model:
    'Checks the models in the opened folder (or the one given, or one with a pending changeset on it) against the rules of the file format, and gives the errors and warnings with their rule ids, paged. Errors here are a result, not a failure. Writes nothing.',
  check_naming:
    'Checks the attributes of a model against the standard dictionary (words, terms, domains) and gives the rate of those that comply and the violations, paged. Needs a model without validation errors. Writes nothing. Call lookup_term for a name that does not comply.',
  generate_ddl:
    'Generates the DDL (CREATE TABLE, keys, foreign keys) of a model for MySQL or PostgreSQL, in pages of lines (startLine, maxLines). Needs a model without validation errors. Writes no file: the text is in the result. Join the pages in order for the whole text.',
});
