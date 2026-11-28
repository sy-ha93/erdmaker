import type { EntityData } from '../../model/types.js';
import { field } from '../../validate/plain.js';
import {
  findEntity,
  findSubjectArea,
  type HandlerResult,
  sharedLinkId,
} from '../find.js';
import { chooseId, idBase, idProblem } from '../ids.js';
import type { LinkView } from '../sync/links.js';
import { markChild, markChildren, markEntity } from '../sync/marks.js';
import { noteWork } from '../work.js';
import type {
  EntityCreateCommand,
  EntityDeleteCommand,
  EntityUpdateCommand,
} from '../types.js';
import type { Working } from '../working.js';
import { frozenTarget } from './links.js';
import { applyUpdate, type Fields } from './update.js';

/** The fields of `entity.create` an entity keeps, in the format's order. */
const CREATE_FIELDS = [
  'definition',
  'note',
  'scope',
  'nameSource',
  'physical',
] as const;

const idTaken = (message: string): HandlerResult => ({
  ok: false,
  code: 'id-taken',
  message,
});

/** `entity.create` (spec appendix A, FR-05, FR-07). */
export function createEntity(
  command: EntityCreateCommand,
  working: Working,
): HandlerResult {
  let area: number | undefined;
  if (command.subjectArea !== undefined) {
    const found = findSubjectArea(working, command.subjectArea);
    if (!found.ok) return found;
    area = found.position;
  }
  const space = working.entitySpace();
  let id: string;
  if (command.id !== undefined) {
    const problem = idProblem(space, command.id);
    if (problem !== undefined) return idTaken(problem);
    id = command.id;
  } else {
    const base = idBase({
      kind: 'entity',
      name: command.name,
      physicalName: command.physical?.name,
    });
    const choice = chooseId(space, base, command.physical);
    if (!choice.ok) return idTaken(choice.message);
    id = choice.id;
  }
  const data: Fields = { id, name: command.name };
  for (const field of CREATE_FIELDS) {
    if (command[field] !== undefined) data[field] = command[field];
  }
  data.attributes = [];
  if (command.ext !== undefined) data.ext = command.ext;
  working.append('entities', {
    file: working.newFile('entities', id),
    data: data as unknown as EntityData,
  });
  if (area !== undefined) working.addToArea(area, id);
  // The new entity, and the children of the links that named it as parent
  // (F04 FR-04). With no link into it, a reconcile of an entity with no
  // attribute changes nothing: it is not marked, and its phase does no work.
  if (working.linksInto(id).length > 0) markEntity(working, id);
  markChildren(working, id);
  return { ok: true, id };
}

/** `entity.update`: `unset` first, then `set` (spec FR-07). */
export function updateEntity(
  command: EntityUpdateCommand,
  working: Working,
): HandlerResult {
  const found = findEntity(working, command.id);
  if (!found.ok) return found;
  const data = working.own<EntityData>('entities', found.position);
  const scope = field(data, 'scope');
  applyUpdate(data as unknown as Fields, command.set, command.unset);
  // Its migrated attributes take their scope from it (F04 FR-03 6, FR-04).
  if (field(data, 'scope') !== scope) markEntity(working, command.id);
  return { ok: true };
}

/**
 * The links an `entity.delete` of `id` takes with it (F04 FR-06): the
 * relationships it is a parent or child of, by position; the subtypes it
 * is the supertype of, by position; and the members it is the entity of,
 * in subtypes that stay, as subtype position → member indexes.
 */
function linksOf(working: Working, id: string) {
  const relationships = new Map<number, LinkView>();
  const subtypes = new Map<number, LinkView[]>();
  const members = new Map<number, LinkView[]>();
  for (const link of working.linksFrom(id)) {
    noteWork('reconcile', 1);
    if (link.from === 'relationship') relationships.set(link.position, link);
    else {
      const all = subtypes.get(link.position);
      if (all) all.push(link);
      else subtypes.set(link.position, [link]);
    }
  }
  for (const link of working.linksInto(id)) {
    noteWork('reconcile', 1);
    if (link.from === 'relationship') relationships.set(link.position, link);
    else if (!subtypes.has(link.position)) {
      const all = members.get(link.position);
      if (all) all.push(link);
      else members.set(link.position, [link]);
    }
  }
  return { relationships, subtypes, members };
}

/** Positions in their order. The links of one entity. */
const sorted = (positions: Iterable<number>): number[] =>
  [...positions].sort((a, b) => a - b); // work-ok: the links of one entity

/** The many-to-many relationships whose `resolvedBy` is `id`, by position. */
function resolvedBy(working: Working, id: string): number[] {
  const cells = working.cells('relationships');
  const found: number[] = [];
  for (let p = 0; p < cells.length; p += 1) {
    noteWork('reconcile', 1);
    if (field(cells[p]?.data, 'resolvedBy') === id) found.push(p);
  }
  return found;
}

/**
 * `entity.delete`, out of its subject areas and layouts too (spec FR-07),
 * and with it (F04 FR-06) the relationships it is an end of, the subtypes
 * it is the supertype of, its membership in the others, and the
 * `resolvedBy` that names it. A link id it would take that is not unique
 * is refused before anything changes; a target another origin keeps
 * frozen after the links are gone is refused before the edges go.
 */
export function deleteEntity(
  command: EntityDeleteCommand,
  working: Working,
): HandlerResult {
  const found = findEntity(working, command.id);
  if (!found.ok) return found;
  const { relationships, subtypes, members } = linksOf(working, command.id);
  // In the order of the lists: relationships, then subtypes and their members.
  const gone: LinkView[] = [];
  // work-ok: the links of one entity
  for (const position of sorted(relationships.keys())) {
    gone.push(relationships.get(position)!);
  }
  // work-ok: the links of one entity
  for (const position of sorted([...subtypes.keys(), ...members.keys()])) {
    const links = subtypes.get(position) ?? members.get(position)!;
    // work-ok: the members of one subtype the entity is in
    for (const link of links.sort((a, b) => a.member! - b.member!)) {
      gone.push(link);
    }
  }
  const ids: string[] = [];
  for (const link of gone) ids.push(link.id);
  const shared = sharedLinkId(working, ids);
  if (shared) return shared;
  working.remove('entities', found.position);
  working.removeFromAreas(command.id);
  working.removeNodes(command.id);
  // work-ok: the links of one entity
  for (const position of relationships.keys()) {
    working.remove('relationships', position);
  }
  // work-ok: the links of one entity
  for (const position of subtypes.keys()) working.remove('subtypes', position);
  for (const [position, links] of members) {
    const list = field(working.item('subtypes', position).data, 'members');
    if (Array.isArray(list) && list.length === links.length) {
      working.remove('subtypes', position);
      continue;
    }
    // From the last index, so the ones before it stay where they are.
    const indexes: number[] = [];
    for (const link of links) indexes.push(link.member!);
    indexes.sort((a, b) => b - a); // work-ok: the members of one subtype the entity is in
    for (const index of indexes) working.removeSubtypeMember(position, index);
  }
  for (const position of resolvedBy(working, command.id)) {
    const data = working.own<Fields>('relationships', position);
    delete data.resolvedBy;
  }
  // A target another origin freezes would keep its primary key place (FR-07 (2)).
  for (const link of gone) {
    if (!link.identifying) continue;
    const stuck = frozenTarget(working, link.id, link.child);
    if (stuck) return stuck;
  }
  if (ids.length > 0) working.removeEdges(ids);
  for (const link of gone)
    if (link.child !== command.id) markChild(working, link);
  return { ok: true };
}
