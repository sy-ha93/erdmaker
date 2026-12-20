import type { HandlerResult } from './find.js';
import {
  createAttribute,
  deleteAttribute,
  moveAttribute,
  updateAttribute,
} from './handlers/attribute.js';
import {
  createDomain,
  createTerm,
  createWord,
  deleteEntry,
  updateEntry,
} from './handlers/dictionary.js';
import { createEntity, deleteEntity, updateEntity } from './handlers/entity.js';
import { createKey, deleteKey, moveKey, updateKey } from './handlers/key.js';
import { placeNodes, updateLayout } from './handlers/layout.js';
import {
  createRelationship,
  deleteRelationship,
  updateRelationship,
} from './handlers/relationship.js';
import {
  addMember,
  createSubtype,
  deleteSubtype,
  removeMember,
  updateMember,
  updateSubtype,
} from './handlers/subtype.js';
import {
  addEntities,
  createSubjectArea,
  deleteSubjectArea,
  removeEntities,
  updateSubjectArea,
} from './handlers/subject-area.js';
import type {
  AttributeCreateCommand,
  AttributeDeleteCommand,
  AttributeMoveCommand,
  AttributeUpdateCommand,
  DomainCreateCommand,
  DomainDeleteCommand,
  DomainUpdateCommand,
  EntityCreateCommand,
  EntityDeleteCommand,
  EntityUpdateCommand,
  KeyCreateCommand,
  KeyDeleteCommand,
  KeyMoveCommand,
  KeyUpdateCommand,
  LayoutPlaceNodesCommand,
  LayoutUpdateCommand,
  RelationshipCreateCommand,
  RelationshipDeleteCommand,
  RelationshipUpdateCommand,
  SubCommand,
  SubjectAreaAddEntitiesCommand,
  SubjectAreaCreateCommand,
  SubjectAreaDeleteCommand,
  SubjectAreaRemoveEntitiesCommand,
  SubjectAreaUpdateCommand,
  SubtypeAddMemberCommand,
  SubtypeCreateCommand,
  SubtypeDeleteCommand,
  SubtypeRemoveMemberCommand,
  SubtypeUpdateCommand,
  SubtypeUpdateMemberCommand,
  TermCreateCommand,
  TermDeleteCommand,
  TermUpdateCommand,
  WordCreateCommand,
  WordDeleteCommand,
  WordUpdateCommand,
} from './types.js';
import type { Working } from './working.js';

/**
 * What applies one kind of command to a working state. The command has
 * passed its kind's schema; the handler finds its targets, makes its ids
 * and changes the state through the working-state helpers.
 */
export type Handler = (command: SubCommand, working: Working) => HandlerResult;

// Each kind is a schema (`schemas.ts`) and a handler here (spec FR-01). The
// handlers are called through their modules, so a test can replace one.
const HANDLERS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ['entity.create', (c, w) => createEntity(c as EntityCreateCommand, w)],
  ['entity.update', (c, w) => updateEntity(c as EntityUpdateCommand, w)],
  ['entity.delete', (c, w) => deleteEntity(c as EntityDeleteCommand, w)],
  [
    'attribute.create',
    (c, w) => createAttribute(c as AttributeCreateCommand, w),
  ],
  [
    'attribute.update',
    (c, w) => updateAttribute(c as AttributeUpdateCommand, w),
  ],
  [
    'attribute.delete',
    (c, w) => deleteAttribute(c as AttributeDeleteCommand, w),
  ],
  ['attribute.move', (c, w) => moveAttribute(c as AttributeMoveCommand, w)],
  ['key.create', (c, w) => createKey(c as KeyCreateCommand, w)],
  ['key.update', (c, w) => updateKey(c as KeyUpdateCommand, w)],
  ['key.delete', (c, w) => deleteKey(c as KeyDeleteCommand, w)],
  ['key.move', (c, w) => moveKey(c as KeyMoveCommand, w)],
  [
    'subjectArea.create',
    (c, w) => createSubjectArea(c as SubjectAreaCreateCommand, w),
  ],
  [
    'subjectArea.update',
    (c, w) => updateSubjectArea(c as SubjectAreaUpdateCommand, w),
  ],
  [
    'subjectArea.delete',
    (c, w) => deleteSubjectArea(c as SubjectAreaDeleteCommand, w),
  ],
  [
    'subjectArea.addEntities',
    (c, w) => addEntities(c as SubjectAreaAddEntitiesCommand, w),
  ],
  [
    'subjectArea.removeEntities',
    (c, w) => removeEntities(c as SubjectAreaRemoveEntitiesCommand, w),
  ],
  [
    'relationship.create',
    (c, w) => createRelationship(c as RelationshipCreateCommand, w),
  ],
  [
    'relationship.update',
    (c, w) => updateRelationship(c as RelationshipUpdateCommand, w),
  ],
  [
    'relationship.delete',
    (c, w) => deleteRelationship(c as RelationshipDeleteCommand, w),
  ],
  ['subtype.create', (c, w) => createSubtype(c as SubtypeCreateCommand, w)],
  ['subtype.update', (c, w) => updateSubtype(c as SubtypeUpdateCommand, w)],
  ['subtype.delete', (c, w) => deleteSubtype(c as SubtypeDeleteCommand, w)],
  ['subtype.addMember', (c, w) => addMember(c as SubtypeAddMemberCommand, w)],
  [
    'subtype.updateMember',
    (c, w) => updateMember(c as SubtypeUpdateMemberCommand, w),
  ],
  [
    'subtype.removeMember',
    (c, w) => removeMember(c as SubtypeRemoveMemberCommand, w),
  ],
  ['word.create', (c, w) => createWord(c as WordCreateCommand, w)],
  ['word.update', (c, w) => updateEntry('word', c as WordUpdateCommand, w)],
  ['word.delete', (c, w) => deleteEntry('word', c as WordDeleteCommand, w)],
  ['term.create', (c, w) => createTerm(c as TermCreateCommand, w)],
  ['term.update', (c, w) => updateEntry('term', c as TermUpdateCommand, w)],
  ['term.delete', (c, w) => deleteEntry('term', c as TermDeleteCommand, w)],
  ['domain.create', (c, w) => createDomain(c as DomainCreateCommand, w)],
  [
    'domain.update',
    (c, w) => updateEntry('domain', c as DomainUpdateCommand, w),
  ],
  [
    'domain.delete',
    (c, w) => deleteEntry('domain', c as DomainDeleteCommand, w),
  ],
  ['layout.placeNodes', (c, w) => placeNodes(c as LayoutPlaceNodesCommand, w)],
  ['layout.update', (c, w) => updateLayout(c as LayoutUpdateCommand, w)],
]);

/** The handler of a kind, or `undefined` for a kind without one. */
export function handlerOf(type: string): Handler | undefined {
  return HANDLERS.get(type);
}
