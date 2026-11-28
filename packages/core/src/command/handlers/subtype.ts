import { field } from '../../validate/plain.js';
import {
  findEntity,
  findSubtype,
  findSubtypeMember,
  type HandlerResult,
  type Refusal,
  sharedLinkId,
} from '../find.js';
import { chooseId, idBase, idProblem, type IdSpace } from '../ids.js';
import { type LinkView, memberLink } from '../sync/links.js';
import { markChild, markEntity } from '../sync/marks.js';
import type {
  SubtypeAddMemberCommand,
  SubtypeCreateCommand,
  SubtypeDeleteCommand,
  SubtypeRemoveMemberCommand,
  SubtypeUpdateCommand,
  SubtypeUpdateMemberCommand,
} from '../types.js';
import type { Working } from '../working.js';
import { frozenTarget, syncChanged } from './links.js';
import { applyUpdate, type Fields } from './update.js';

/** The fields of `subtype.create` a subtype keeps before `members`, then after, in the format's order. */
const BEFORE_MEMBERS = [
  'discriminator',
  'completeness',
  'exclusivity',
] as const;
const AFTER_MEMBERS = ['definition', 'scope', 'ext'] as const;

const idTaken = (message: string): Refusal => ({
  ok: false,
  code: 'id-taken',
  message,
});

/** A member as the format writes it: `id`, `entity`, then `discriminatorValue` when given. */
function memberRecord(
  id: string,
  entity: string,
  value: unknown,
): Record<string, unknown> {
  const record: Record<string, unknown> = { id, entity };
  if (value !== undefined) record.discriminatorValue = value;
  return record;
}

/** The links of the members of the subtype at `position`, in their order. */
function membersOf(working: Working, position: number): LinkView[] {
  const data = working.item('subtypes', position).data;
  const members = field(data, 'members');
  const out: LinkView[] = [];
  if (!Array.isArray(members)) return out;
  for (let index = 0; index < members.length; index += 1) {
    const view = memberLink(data, members[index], position, index);
    if (view) out.push(view);
  }
  return out;
}

/** The link of the member at `index` of the subtype at `position`. */
function memberAt(
  working: Working,
  position: number,
  index: number,
): LinkView | undefined {
  const data = working.item('subtypes', position).data;
  const members = field(data, 'members');
  return Array.isArray(members)
    ? memberLink(data, members[index], position, index)
    : undefined;
}

/** The supertype of the subtype at `position`, as id material. */
function supertypeOf(working: Working, position: number): string {
  const supertype = field(working.item('subtypes', position).data, 'supertype');
  return typeof supertype === 'string' ? supertype : '';
}

/**
 * The FR-07 (2) refusal once the member links `links` are gone: a target
 * another origin keeps frozen would keep its primary key place.
 */
function frozenAfter(
  working: Working,
  links: readonly LinkView[],
): Refusal | undefined {
  for (const link of links) {
    const stuck = frozenTarget(working, link.id, link.child);
    if (stuck) return stuck;
  }
  return undefined;
}

/**
 * `subtype.create` (F04 appendix A, FR-01): the supertype and the members'
 * entities are found in that order; the subtype id, then the member ids
 * given, in member order, are checked; then the others are made, in member
 * order, never one a later member gave. Each member's entity is marked.
 */
export function createSubtype(
  command: SubtypeCreateCommand,
  working: Working,
): HandlerResult {
  const supertype = findEntity(working, command.supertype);
  if (!supertype.ok) return supertype;
  const members = command.members;
  for (const member of members) {
    const found = findEntity(working, member.entity);
    if (!found.ok) return found;
  }
  const subtypes = working.subtypeSpace();
  let id: string;
  if (command.id !== undefined) {
    const problem = idProblem(subtypes, command.id);
    if (problem !== undefined) return idTaken(problem);
    id = command.id;
  } else {
    const choice = chooseId(
      subtypes,
      idBase({ kind: 'subtype', supertype: command.supertype }),
    );
    if (!choice.ok) return idTaken(choice.message);
    id = choice.id;
  }
  const links = working.memberIdSpace();
  const claimed = new Set<string>();
  const space: Extract<IdSpace, { kind: 'member' }> = {
    kind: 'member',
    hasId: (one) => claimed.has(one) || links.hasId(one),
    suffixes: links.suffixes,
  };
  for (const member of members) {
    if (member.id === undefined) continue;
    const problem = idProblem(space, member.id);
    if (problem !== undefined) return idTaken(problem);
    claimed.add(member.id);
  }
  const records: Record<string, unknown>[] = [];
  for (const member of members) {
    let memberId = member.id;
    if (memberId === undefined) {
      const choice = chooseId(
        space,
        idBase({
          kind: 'member',
          supertype: command.supertype,
          entity: member.entity,
        }),
      );
      if (!choice.ok) return idTaken(choice.message);
      memberId = choice.id;
      claimed.add(memberId);
    }
    records.push(
      memberRecord(memberId, member.entity, member.discriminatorValue),
    );
  }
  const data: Fields = { id, supertype: command.supertype };
  for (const name of BEFORE_MEMBERS) {
    if (command[name] !== undefined) data[name] = command[name];
  }
  data.members = records;
  for (const name of AFTER_MEMBERS) {
    if (command[name] !== undefined) data[name] = command[name];
  }
  working.append('subtypes', {
    file: working.newFile('subtypes', id),
    data,
  });
  for (const member of members) markEntity(working, member.entity);
  return { ok: true, id };
}

/**
 * `subtype.update`: `unset`, then `set`. A member link whose scope (the
 * subtype's) changed marks its entity (FR-04); nothing else marks.
 */
export function updateSubtype(
  command: SubtypeUpdateCommand,
  working: Working,
): HandlerResult {
  const found = findSubtype(working, command.id);
  if (!found.ok) return found;
  if (command.set === undefined && command.unset === undefined) {
    return { ok: true };
  }
  const before = membersOf(working, found.position);
  const data = working.own<Fields>('subtypes', found.position);
  applyUpdate(data, command.set, command.unset);
  const after = membersOf(working, found.position);
  for (let i = 0; i < after.length; i += 1) {
    if (syncChanged(before[i], after[i])) markChild(working, after[i]!);
  }
  return { ok: true };
}

/** `subtype.delete`: each member as `subtype.removeMember` takes it out (F04 FR-06). */
export function deleteSubtype(
  command: SubtypeDeleteCommand,
  working: Working,
): HandlerResult {
  const found = findSubtype(working, command.id);
  if (!found.ok) return found;
  const links = membersOf(working, found.position);
  const ids: string[] = [];
  for (const link of links) ids.push(link.id);
  const shared = sharedLinkId(working, ids);
  if (shared) return shared;
  working.remove('subtypes', found.position);
  const stuck = frozenAfter(working, links);
  if (stuck) return stuck;
  if (ids.length > 0) working.removeEdges(ids);
  for (const link of links) markChild(working, link);
  return { ok: true };
}

/**
 * `subtype.addMember`: found in the order `subtype`, `entity`, `before`;
 * then the shared link id of `before`, then the member id (F04 appendix A).
 */
export function addMember(
  command: SubtypeAddMemberCommand,
  working: Working,
): HandlerResult {
  const found = findSubtype(working, command.subtype);
  if (!found.ok) return found;
  const entity = findEntity(working, command.entity);
  if (!entity.ok) return entity;
  let before: number | undefined;
  if (command.before !== undefined) {
    const at = findSubtypeMember(
      working,
      found.position,
      command.subtype,
      command.before,
    );
    if (!at.ok) return at;
    const shared = sharedLinkId(working, [command.before]);
    if (shared) return shared;
    before = at.position;
  }
  const space = working.memberIdSpace();
  let id: string;
  if (command.id !== undefined) {
    const problem = idProblem(space, command.id);
    if (problem !== undefined) return idTaken(problem);
    id = command.id;
  } else {
    const choice = chooseId(
      space,
      idBase({
        kind: 'member',
        supertype: supertypeOf(working, found.position),
        entity: command.entity,
      }),
    );
    if (!choice.ok) return idTaken(choice.message);
    id = choice.id;
  }
  working.insertSubtypeMember(
    found.position,
    memberRecord(id, command.entity, command.discriminatorValue),
    before,
  );
  markEntity(working, command.entity);
  return { ok: true, id };
}

/** `subtype.updateMember`: `unset`, then `set`; `resync: true` marks the member's entity (F04 FR-07). */
export function updateMember(
  command: SubtypeUpdateMemberCommand,
  working: Working,
): HandlerResult {
  const found = findSubtype(working, command.subtype);
  if (!found.ok) return found;
  const at = findSubtypeMember(
    working,
    found.position,
    command.subtype,
    command.id,
  );
  if (!at.ok) return at;
  const shared = sharedLinkId(working, [command.id]);
  if (shared) return shared;
  if (command.set !== undefined || command.unset !== undefined) {
    const data = working.own<{ members: Fields[] }>('subtypes', found.position);
    applyUpdate(data.members[at.position]!, command.set, command.unset);
  }
  if (command.resync === true) {
    const link = memberAt(working, found.position, at.position);
    if (link) markChild(working, link);
  }
  return { ok: true };
}

/**
 * `subtype.removeMember`, its edges out of every layout too; the last
 * member takes the subtype with it, as the format needs one or more
 * (F04 FR-06).
 */
export function removeMember(
  command: SubtypeRemoveMemberCommand,
  working: Working,
): HandlerResult {
  const found = findSubtype(working, command.subtype);
  if (!found.ok) return found;
  const at = findSubtypeMember(
    working,
    found.position,
    command.subtype,
    command.id,
  );
  if (!at.ok) return at;
  const shared = sharedLinkId(working, [command.id]);
  if (shared) return shared;
  const link = memberAt(working, found.position, at.position);
  const members = field(
    working.item('subtypes', found.position).data,
    'members',
  );
  if (Array.isArray(members) && members.length === 1) {
    working.remove('subtypes', found.position);
  } else {
    working.removeSubtypeMember(found.position, at.position);
  }
  if (link) {
    const stuck = frozenAfter(working, [link]);
    if (stuck) return stuck;
  }
  working.removeEdges([command.id]);
  if (link) markChild(working, link);
  return { ok: true };
}
