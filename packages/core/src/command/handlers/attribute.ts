import { field } from '../../validate/plain.js';
import type { HandlerResult } from '../find.js';
import type { LinkView } from '../sync/links.js';
import { markChild, markKeyAttribute, markKeys } from '../sync/marks.js';
import {
  NAME_FIELDS,
  sameValue,
  TYPE_FIELDS,
  type ValueField,
  valueOf,
} from '../sync/values.js';
import type {
  AttributeCreateCommand,
  AttributeDeleteCommand,
  AttributeMoveCommand,
  AttributeUpdateCommand,
} from '../types.js';
import type { Working } from '../working.js';
import { childEditLink, setOptionalParent } from './links.js';
import {
  beforeOf,
  copyFields,
  entityOf,
  keysNow,
  keySnapshot,
  memberId,
  memberOf,
  memberNow,
  moveMember,
} from './members.js';
import { applyUpdate, type Fields } from './update.js';

/** The fields of `attribute.create` before its type, in the format's order. */
const LEADING = ['definition', 'note', 'scope', 'term', 'domain'] as const;

/** The fields after its type. */
const TRAILING = [
  'nullable',
  'default',
  'validValues',
  'physical',
  'nameSource',
  'ext',
] as const;

/** `set.domain` drops `type` and `set.type` drops `domain` (spec FR-07). */
const DROPS: ReadonlyMap<string, string> = new Map([
  ['domain', 'type'],
  ['type', 'domain'],
]);

/** `attribute.create`: at `before`, or at the end (spec appendix A, FR-05). */
export function createAttribute(
  command: AttributeCreateCommand,
  working: Working,
): HandlerResult {
  const owner = entityOf(working, command.entity);
  if (!owner.ok) return owner;
  const before = beforeOf(
    working,
    owner.entity,
    command.entity,
    'attributes',
    command.before,
  );
  if (!before.ok) return before;
  const id = memberId(
    working,
    owner.entity,
    command.entity,
    'attributes',
    command.id,
    {
      kind: 'attribute',
      name: command.name,
      physicalName: command.physical?.name,
    },
  );
  if (!id.ok) return id;
  const data: Fields = { id: id.id, name: command.name };
  copyFields(data, command, LEADING);
  // The command's `type` is its kind, so the attribute's type comes as `dataType`.
  if (command.dataType !== undefined) data.type = command.dataType;
  copyFields(data, command, TRAILING);
  working.insertMember(
    owner.entity,
    'attributes',
    data as { id: string },
    before.position,
  );
  // An attribute a key names already, now there (F04 FR-04).
  const keys = keysNow(working, owner.entity);
  markKeyAttribute(working, command.entity, [keys], undefined, data);
  return { ok: true, id: id.id };
}

const TYPE_MESSAGE = (attribute: string, entity: string) =>
  `The command would break the model: attribute "${attribute}" of entity "${entity}" is migrated: its type follows the parent attribute and its scope follows its relationship`;

/** An attribute's record, copied one level and its `physical` too, to change on the side. */
function sideCopy(attribute: unknown): Fields {
  const made: Fields = { ...(attribute as Fields) }; // work-ok: the fields of one attribute record
  const physical = made.physical;
  if (typeof physical === 'object' && physical !== null) {
    made.physical = { ...(physical as Fields) }; // work-ok: the physical record of one attribute
  }
  return made;
}

/** Whether `before` and `after` differ in one of `fields`. */
function differs(
  before: Fields,
  after: Fields,
  fields: readonly ValueField[],
): boolean {
  for (const name of fields) {
    if (!sameValue(name, valueOf(before, name), valueOf(after, name))) {
      return true;
    }
  }
  return false;
}

/** `nullable` as a value: absent and `true` are the same (F04 FR-07). */
const notNull = (attribute: Fields) => field(attribute, 'nullable') === false;

/** `set` and `unset` without `nullable`, which a migrated attribute takes from its link. */
function withoutNullable(command: AttributeUpdateCommand): {
  set: object | undefined;
  unset: readonly string[] | undefined;
} {
  let set: Fields | undefined;
  if (command.set !== undefined) {
    set = {};
    const given = command.set as Fields;
    // work-ok: the set record of one command
    for (const key of Object.keys(given)) {
      if (key !== 'nullable') set[key] = given[key];
    }
  }
  let unset: string[] | undefined;
  if (command.unset !== undefined) {
    unset = [];
    for (const name of command.unset) if (name !== 'nullable') unset.push(name);
  }
  return { set, unset };
}

/**
 * `attribute.update`. Of a migrated attribute (one with `migratedFrom`,
 * F04 FR-07), in this order: its type fields and `scope` are refused; a
 * change of a name field makes it rolenamed, under the conditions of
 * FR-07; a change of `nullable` goes to its relationship's cardinality
 * instead. Every condition is seen before anything changes. A key
 * attribute whose name or type fields changed marks the children of the
 * entity (FR-04).
 */
export function updateAttribute(
  command: AttributeUpdateCommand,
  working: Working,
): HandlerResult {
  const target = memberOf(working, 'attributes', command.entity, command.id);
  if (!target.ok) return target;
  const current = memberNow(
    working,
    target.entity,
    'attributes',
    target.position,
  );
  const before = sideCopy(current);
  const origins = field(current, 'migratedFrom');
  let set: object | undefined = command.set;
  let unset: readonly string[] | undefined = command.unset;
  let rename = false;
  let optional: { to: boolean; link: LinkView } | undefined;
  if (Array.isArray(origins) && origins.length > 0) {
    const after = sideCopy(current);
    applyUpdate(after, command.set, command.unset, DROPS);
    if (
      differs(before, after, TYPE_FIELDS) ||
      field(before, 'scope') !== field(after, 'scope')
    ) {
      return {
        ok: false,
        code: 'validation',
        message: TYPE_MESSAGE(command.id, command.entity),
      };
    }
    rename = differs(before, after, NAME_FIELDS);
    if (rename) {
      const found = childEditLink(
        working,
        target.entity,
        command.entity,
        target.position,
        'names',
      );
      if (!found.ok) return found;
    }
    if (notNull(before) !== notNull(after)) {
      const found = childEditLink(
        working,
        target.entity,
        command.entity,
        target.position,
        'nullable',
      );
      if (!found.ok) return found;
      optional = { to: !notNull(after), link: found.link };
    }
    ({ set, unset } = withoutNullable(command));
  }
  const data = working.ownMember<Fields>(
    target.entity,
    'attributes',
    target.position,
  );
  applyUpdate(data, set, unset, DROPS);
  // The one write on a migrated attribute a handler makes (F04 FR-03, FR-07).
  if (rename) data.rolenamed = true;
  if (optional) {
    setOptionalParent(working, optional.link.position, optional.to);
    markChild(working, optional.link);
  }
  const keys = keysNow(working, target.entity);
  markKeyAttribute(working, command.entity, [keys], before, data);
  return { ok: true };
}

/** `attribute.delete`, out of the keys of its entity too (spec FR-07). */
export function deleteAttribute(
  command: AttributeDeleteCommand,
  working: Working,
): HandlerResult {
  const target = memberOf(working, 'attributes', command.entity, command.id);
  if (!target.ok) return target;
  const attribute = memberNow(
    working,
    target.entity,
    'attributes',
    target.position,
  );
  const keys = keySnapshot(keysNow(working, target.entity));
  working.removeMember(target.entity, 'attributes', target.position);
  working.removeFromKeys(target.entity, command.id);
  // A key attribute gone, and the keys it leaves (F04 FR-04).
  markKeys(working, command.entity, keys, keysNow(working, target.entity));
  markKeyAttribute(working, command.entity, [keys], attribute, undefined);
  return { ok: true };
}

/** `attribute.move`. */
export const moveAttribute = (
  command: AttributeMoveCommand,
  working: Working,
): HandlerResult => moveMember(working, 'attributes', command);
