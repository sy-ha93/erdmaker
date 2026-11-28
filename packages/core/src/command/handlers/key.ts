import type { HandlerResult } from '../find.js';
import { markKeys } from '../sync/marks.js';
import type {
  KeyCreateCommand,
  KeyDeleteCommand,
  KeyMoveCommand,
  KeyUpdateCommand,
} from '../types.js';
import type { Working } from '../working.js';
import {
  beforeOf,
  copyFields,
  entityOf,
  keysNow,
  keySnapshot,
  memberId,
  memberOf,
  moveMember,
} from './members.js';
import { applyUpdate, type Fields } from './update.js';

/** The fields of `key.create` after `kind`, in the format's order. */
const FIELDS = ['name', 'attributes', 'scope', 'physical', 'ext'] as const;

/** `key.create`: at `before`, or at the end; makes `keys` when there is none. */
export function createKey(
  command: KeyCreateCommand,
  working: Working,
): HandlerResult {
  const owner = entityOf(working, command.entity);
  if (!owner.ok) return owner;
  const before = beforeOf(
    working,
    owner.entity,
    command.entity,
    'keys',
    command.before,
  );
  if (!before.ok) return before;
  const id = memberId(
    working,
    owner.entity,
    command.entity,
    'keys',
    command.id,
    {
      kind: 'key',
      keyKind: command.kind,
      name: command.name,
      physicalName: command.physical?.name,
    },
  );
  if (!id.ok) return id;
  const data: Fields = { id: id.id, kind: command.kind };
  copyFields(data, command, FIELDS);
  const keys = keySnapshot(keysNow(working, owner.entity));
  working.insertMember(
    owner.entity,
    'keys',
    data as { id: string },
    before.position,
  );
  markKeys(working, command.entity, keys, keysNow(working, owner.entity));
  return { ok: true, id: id.id };
}

/** `key.update`; a change of its kind or attributes marks the children (F04 FR-04). */
export function updateKey(
  command: KeyUpdateCommand,
  working: Working,
): HandlerResult {
  const target = memberOf(working, 'keys', command.entity, command.id);
  if (!target.ok) return target;
  const keys = keySnapshot(keysNow(working, target.entity));
  const data = working.ownMember<Fields>(
    target.entity,
    'keys',
    target.position,
  );
  applyUpdate(data, command.set, command.unset);
  markKeys(working, command.entity, keys, keysNow(working, target.entity));
  return { ok: true };
}

/** `key.delete`; `keys` goes with the last key (spec FR-07). */
export function deleteKey(
  command: KeyDeleteCommand,
  working: Working,
): HandlerResult {
  const target = memberOf(working, 'keys', command.entity, command.id);
  if (!target.ok) return target;
  const keys = keySnapshot(keysNow(working, target.entity));
  working.removeMember(target.entity, 'keys', target.position);
  working.dropEmptyKeys(target.entity);
  markKeys(working, command.entity, keys, keysNow(working, target.entity));
  return { ok: true };
}

/** `key.move`. */
export const moveKey = (
  command: KeyMoveCommand,
  working: Working,
): HandlerResult => moveMember(working, 'keys', command);
