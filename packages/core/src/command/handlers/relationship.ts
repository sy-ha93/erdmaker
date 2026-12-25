import type { RelationshipData } from '../../model/types.js';
import {
  findEntity,
  findRelationship,
  type HandlerResult,
  type Refusal,
  sharedLinkId,
} from '../find.js';
import { idProblem, relationshipId } from '../ids.js';
import type { Rolename } from '../sync/reconcile.js';
import { markChild } from '../sync/marks.js';
import type {
  RelationshipCreateCommand,
  RelationshipDeleteCommand,
  RelationshipUpdateCommand,
} from '../types.js';
import type { Working } from '../working.js';
import {
  adoptTargets,
  frozenTarget,
  relationshipView,
  releaseTargets,
  rolenameRefusal,
  syncChanged,
} from './links.js';
import { applyUpdate, type Fields } from './update.js';

/** The fields of `relationship.create` a relationship keeps, after `child`, in the format's order. */
const CREATE_FIELDS = [
  'name',
  'definition',
  'verbPhrase',
  'cardinality',
  'parentKey',
  'referentialIntegrity',
  'resolvedBy',
  'scope',
  'physical',
  'ext',
] as const;

const idTaken = (message: string): Refusal => ({
  ok: false,
  code: 'id-taken',
  message,
});

/** The parent attribute ids of a `rolenames` map, in the order of its own keys (FR-05). */
function rolenameIds(
  rolenames: Readonly<Record<string, unknown>> | undefined,
): string[] {
  const ids: string[] = [];
  if (rolenames === undefined) return ids;
  // work-ok: the rolenames record of one command
  for (const id of Object.keys(rolenames)) ids.push(id);
  return ids;
}

/**
 * Gives the phase of this sub-command the rolenames and the rolenames to
 * clear of the link `link` (FR-05): a `Map`, so an attribute id is never a
 * key of a plain object.
 */
function giveRolenames(
  working: Working,
  link: string,
  rolenames: Readonly<Record<string, Rolename>> | undefined,
  ids: readonly string[],
  clear: readonly string[],
): void {
  if (ids.length === 0 && clear.length === 0) return;
  const given = new Map<string, Rolename>();
  for (const id of ids) given.set(id, rolenames![id]!);
  working.giveRolenames({ link, rolenames: given, clear: new Set(clear) });
}

/** `relationship.create` (F04 appendix A, FR-01, FR-05). */
export function createRelationship(
  command: RelationshipCreateCommand,
  working: Working,
): HandlerResult {
  for (const end of [command.parent, command.child]) {
    const found = findEntity(working, end);
    if (!found.ok) return found;
  }
  const space = working.relationshipSpace();
  let id: string;
  if (command.id !== undefined) {
    const problem = idProblem(space, command.id);
    if (problem !== undefined) return idTaken(problem);
    id = command.id;
  } else {
    const choice = relationshipId(space, {
      kind: 'relationship',
      name: command.name,
      physicalName: command.physical?.name,
      parent: command.parent,
      child: command.child,
    });
    if (!choice.ok) return idTaken(choice.message);
    id = choice.id;
  }
  const data: Fields = {
    id,
    kind: command.kind,
    parent: command.parent,
    child: command.child,
  };
  for (const name of CREATE_FIELDS) {
    if (command[name] !== undefined) data[name] = command[name];
  }
  working.append('relationships', {
    file: working.newFile('relationships', id),
    data: data as unknown as RelationshipData,
  });
  const adopt = new Map<string, string>();
  for (const one of rolenameIds(command.adopt)) {
    adopt.set(one, command.adopt![one]!);
  }
  if (adopt.size > 0) {
    const wrong =
      rolenameRefusal(working, id, [], [...adopt.keys()]) ?? // work-ok: the adopt record of one command
      adoptTargets(working, id, command.parent, command.child, adopt);
    if (wrong) return wrong;
  }
  const ids = rolenameIds(command.rolenames);
  const refused = rolenameRefusal(working, id, [], ids);
  if (refused) return refused;
  giveRolenames(working, id, command.rolenames, ids, []);
  const link = working.linksWithId(id)[0];
  if (link) markChild(working, link);
  return { ok: true, id };
}

/** `relationship.update`: `unset`, then `set`, then the rolenames of the phase (F04 FR-07, appendix A). */
export function updateRelationship(
  command: RelationshipUpdateCommand,
  working: Working,
): HandlerResult {
  const found = findRelationship(working, command.id);
  if (!found.ok) return found;
  const shared = sharedLinkId(working, [command.id]);
  if (shared) return shared;
  const before = relationshipView(working, found.position);
  const kind = command.set?.kind;
  // A frozen target would keep its primary key place for good (FR-07 (1)).
  if (before?.identifying && kind !== undefined && kind !== 'identifying') {
    const stuck = frozenTarget(working, command.id, before.child);
    if (stuck) return stuck;
  }
  if (command.set !== undefined || command.unset !== undefined) {
    const data = working.own<Fields>('relationships', found.position);
    applyUpdate(data, command.set, command.unset);
  }
  const after = relationshipView(working, found.position);
  const clear = command.clearRolenames ?? [];
  const ids = rolenameIds(command.rolenames);
  const refused = rolenameRefusal(working, command.id, clear, ids);
  if (refused) return refused;
  giveRolenames(working, command.id, command.rolenames, ids, clear);
  if (
    syncChanged(before, after) ||
    ids.length > 0 ||
    clear.length > 0 ||
    command.resync === true
  ) {
    if (after) markChild(working, after);
  }
  return { ok: true };
}

/** `relationship.delete`, its edges out of every layout too (F04 FR-06). */
export function deleteRelationship(
  command: RelationshipDeleteCommand,
  working: Working,
): HandlerResult {
  const found = findRelationship(working, command.id);
  if (!found.ok) return found;
  const shared = sharedLinkId(working, [command.id]);
  if (shared) return shared;
  const link = relationshipView(working, found.position);
  working.remove('relationships', found.position);
  // A target another origin freezes would keep its primary key place (FR-07 (2)).
  if (link?.identifying) {
    const stuck = frozenTarget(working, command.id, link.child);
    if (stuck) return stuck;
  }
  working.removeEdges([command.id]);
  if (command.keepAttributes) {
    releaseTargets(working, command.id, link?.child);
    // The phase takes a target out of the primary key when an identifying
    // origin it started with is gone; these start without it.
    working.beginSubCommand();
  }
  if (link) markChild(working, link);
  return { ok: true };
}
