import { compareCodeUnits } from '../compare.js';
import type { DictionaryKind } from './dictionary/read.js';
import type { DictionaryPlace, Member, Working } from './working.js';

/**
 * The failure of a lookup or of a handler (spec FR-07, appendix B). A
 * handler refuses with `validation` what the relationship rules forbid
 * (F04 FR-07); the editor gives it with no issues.
 */
export interface Refusal {
  ok: false;
  code: 'not-found' | 'ambiguous-target' | 'id-taken' | 'validation';
  message: string;
}

export type Found = { ok: true; position: number } | Refusal;

/** What a handler gives back: the id a create made, or its refusal. */
export type HandlerResult = { ok: true; id?: string } | Refusal;

/** The one position of `positions`, or why there is not one. */
function only(
  positions: readonly number[],
  missing: string,
  shared: string,
): Found {
  if (positions.length === 0) {
    return { ok: false, code: 'not-found', message: missing };
  }
  if (positions.length > 1) {
    return { ok: false, code: 'ambiguous-target', message: shared };
  }
  return { ok: true, position: positions[0]! };
}

/** The entity with this id (spec FR-07, "대상 찾기"). */
export function findEntity(working: Working, id: string): Found {
  return only(
    working.positions('entities', id),
    `entity "${id}" does not exist`,
    `entity "${id}" is not unique in the model`,
  );
}

/** The subject area with this id. */
export function findSubjectArea(working: Working, id: string): Found {
  return only(
    working.positions('subjectAreas', id),
    `subject area "${id}" does not exist`,
    `subject area "${id}" is not unique in the model`,
  );
}

/** How a layout command's refusals name its layout (F10 appendix A.3). */
export const layoutTarget = (area: string | undefined): string =>
  area === undefined ? 'the whole model' : `subject area "${area}"`;

/** The one layout of a subject area or of the whole model, if any. */
export type FoundLayout = { ok: true; position: number | undefined } | Refusal;

/**
 * The layout of the subject area `area`, or of the whole model when
 * `undefined` (F10 FR-01, decision 2): none is no refusal, two or more are
 * `ambiguous-target`. The subject area itself is looked up before.
 */
export function findLayout(
  working: Working,
  area: string | undefined,
): FoundLayout {
  const positions = working.layoutPositions(area);
  if (positions.length > 1) {
    return {
      ok: false,
      code: 'ambiguous-target',
      message: `layout of ${layoutTarget(area)} is not unique in the model`,
    };
  }
  return { ok: true, position: positions[0] };
}

/** The attribute or key with this id in the entity at `entity` (id `entityId`). */
export function findMember(
  working: Working,
  entity: number,
  entityId: string,
  member: Member,
  id: string,
): Found {
  const kind = member === 'attributes' ? 'attribute' : 'key';
  return only(
    working.memberPositions(entity, member, id),
    `${kind} "${id}" does not exist in entity "${entityId}"`,
    `${kind} "${id}" is not unique in entity "${entityId}"`,
  );
}

/** The relationship with this id (F04 FR-01, appendix B). */
export function findRelationship(working: Working, id: string): Found {
  return only(
    working.positions('relationships', id),
    `relationship "${id}" does not exist`,
    `relationship "${id}" is not unique in the model`,
  );
}

/** The subtype with this id. */
export function findSubtype(working: Working, id: string): Found {
  return only(
    working.positions('subtypes', id),
    `subtype "${id}" does not exist`,
    `subtype "${id}" is not unique in the model`,
  );
}

/**
 * The member with this id in the subtype at `subtype` (id `subtypeId`):
 * its index in `members`. Found through the link index, so the work is the
 * links of that id, whatever the subtype's size.
 */
export function findSubtypeMember(
  working: Working,
  subtype: number,
  subtypeId: string,
  id: string,
): Found {
  const at: number[] = [];
  for (const link of working.linksWithId(id)) {
    if (link.from === 'member' && link.position === subtype) {
      at.push(link.member!);
    }
  }
  return only(
    at,
    `member "${id}" does not exist in subtype "${subtypeId}"`,
    `member "${id}" is not unique in subtype "${subtypeId}"`,
  );
}

/**
 * The word, term or domain with this id among the entries that read, in
 * every dictionary item (F05 FR-01, FR-09): `not-found` before
 * `ambiguous-target` (F05 appendix B).
 */
export function findDictionaryEntry(
  working: Working,
  kind: DictionaryKind,
  id: string,
): { ok: true; place: DictionaryPlace } | Refusal {
  const places = working.dictionaryPositions(kind, id);
  if (places.length === 0) {
    return {
      ok: false,
      code: 'not-found',
      message: `${kind} "${id}" does not exist`,
    };
  }
  if (places.length > 1) {
    return {
      ok: false,
      code: 'ambiguous-target',
      message: `${kind} "${id}" is not unique in the dictionary`,
    };
  }
  return { ok: true, place: places[0]! };
}

/**
 * The refusal when one of `ids` is the id of more than one link,
 * relationships and members together (F04 FR-01): an origin or an edge
 * names a link by id only, so whose it is cannot be told. Of several, the
 * first in code unit order. `undefined` when every id is one link's or none.
 */
export function sharedLinkId(
  working: Working,
  ids: Iterable<string>,
): Refusal | undefined {
  let first: string | undefined;
  for (const id of ids) {
    if (working.linksWithId(id).length < 2) continue;
    if (first === undefined || compareCodeUnits(id, first) < 0) first = id;
  }
  return first === undefined
    ? undefined
    : {
        ok: false,
        code: 'ambiguous-target',
        message: `relationship "${first}" is not unique in the model`,
      };
}
