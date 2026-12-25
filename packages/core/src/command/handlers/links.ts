import { field } from '../../validate/plain.js';
import { findEntity, findMember, type Refusal } from '../find.js';
import {
  type LinkView,
  linkSync,
  originState,
  relationshipLink,
  type Sync,
} from '../sync/links.js';
import { frozenBy, pairKey } from '../sync/reconcile.js';
import { NAME_FIELDS, sameValue, valueOf } from '../sync/values.js';
import { noteWork } from '../work.js';
import type { Working } from '../working.js';

/**
 * What the link handlers share (F04 FR-05, FR-07): the views of a link
 * before and after a change, its targets in the child, and the refusals a
 * handler gives before the phase runs. They read the working state only.
 */

type RefusalCode = 'not-found' | 'ambiguous-target' | 'validation';

const BROKEN = 'The command would break the model: ';

const refusal = (code: RefusalCode, message: string): Refusal => ({
  ok: false,
  code,
  message,
});

/** The view of the relationship at `position` now; none when it is no link. */
export function relationshipView(
  working: Working,
  position: number,
): LinkView | undefined {
  const item = working.cells('relationships')[position];
  return item && relationshipLink(item.data, position);
}

/**
 * Whether a link changed in what marks its child (FR-04): its kind, its
 * `parentKey`, its scope or whether it is an optional relationship.
 */
export function syncChanged(
  before: LinkView | undefined,
  after: LinkView | undefined,
): boolean {
  if (!before || !after) return before !== after;
  return (
    before.kind !== after.kind ||
    before.parentKey !== after.parentKey ||
    before.scope !== after.scope ||
    before.optional !== after.optional ||
    before.wellFormed !== after.wellFormed
  );
}

/**
 * The pairs of the entity at `entity` (id `entityId`) and who holds them
 * (FR-02, FR-03 1–2): for each pair of a syncable link into it, the
 * positions of its attributes whose sources name it, each attribute once.
 */
class Holders {
  private readonly held = new Map<string, number[]>();
  readonly attributes: readonly unknown[];

  constructor(
    private readonly working: Working,
    readonly entity: number,
    readonly entityId: string,
  ) {
    const wanted = new Set<string>();
    for (const link of working.linksInto(entityId)) {
      noteWork('reconcile', 1);
      const sync = linkSync(working, link);
      if (!sync.syncable || sync.child !== entity || link.manyToMany) continue;
      for (const attribute of sync.key.attributes) {
        noteWork('reconcile', 1);
        wanted.add(pairKey(link.id, attribute));
      }
    }
    const list = field(working.item('entities', entity).data, 'attributes');
    this.attributes = Array.isArray(list) ? list : [];
    for (let p = 0; p < this.attributes.length; p += 1) {
      noteWork('reconcile', 1);
      const seen = new Set<string>();
      for (const origin of originsOf(this.attributes[p])) {
        const key = pairKey(origin.relationship, origin.attribute);
        if (!wanted.has(key) || seen.has(key)) continue;
        seen.add(key);
        const at = this.held.get(key);
        if (at) at.push(p);
        else this.held.set(key, [p]);
      }
    }
  }

  /** The positions of the attributes holding the pair (`link`, `attribute`). */
  of(link: string, attribute: string): readonly number[] {
    return this.held.get(pairKey(link, attribute)) ?? [];
  }

  /**
   * The link to name when the attribute at `position` is frozen (FR-02):
   * the first origin's that freezes it, else its first origin's; `undefined`
   * when it is not frozen.
   */
  freezer(position: number): string | undefined {
    const counts = new Map<string, number>();
    const attribute = this.attributes[position];
    for (const origin of originsOf(attribute)) {
      const key = pairKey(origin.relationship, origin.attribute);
      counts.set(key, this.of(origin.relationship, origin.attribute).length);
    }
    const by = frozenBy(
      this.working,
      this.entityId,
      this.entity,
      field(attribute, 'migratedFrom'),
      field(attribute, 'id'),
      counts,
    );
    if (by === undefined) return undefined;
    return by ?? originsOf(attribute)[0]?.relationship ?? '';
  }
}

/** The well-formed origins of an attribute. */
function originsOf(
  attribute: unknown,
): { relationship: string; attribute: string }[] {
  const out: { relationship: string; attribute: string }[] = [];
  const list = field(attribute, 'migratedFrom');
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    noteWork('reconcile', 1);
    const relationship = field(item, 'relationship');
    const attribute = field(item, 'attribute');
    if (typeof relationship === 'string' && typeof attribute === 'string') {
      out.push({ relationship, attribute });
    }
  }
  return out;
}

/** The refusal for a frozen attribute (appendix B "고칠 수 없는 언 속성"). */
const frozenRefusal = (attribute: unknown, entity: string, link: string) =>
  refusal(
    'validation',
    `${BROKEN}attribute "${String(field(attribute, 'id'))}" of entity "${entity}" cannot be changed while relationship "${link}" is broken: repair or remove it first`,
  );

/**
 * The first target of the link `id` (an attribute with an origin of it) in
 * the entities of the id `child`, in their order, that is frozen (FR-02),
 * as the refusal of FR-07 (1) and (2); `undefined` when none is.
 */
export function frozenTarget(
  working: Working,
  id: string,
  child: string | undefined,
): Refusal | undefined {
  if (child === undefined) return undefined;
  for (const entity of working.positions('entities', child)) {
    noteWork('reconcile', 1);
    let holders: Holders | undefined;
    const list = field(working.item('entities', entity).data, 'attributes');
    if (!Array.isArray(list)) continue;
    for (let p = 0; p < list.length; p += 1) {
      noteWork('reconcile', 1);
      let target = false;
      for (const origin of originsOf(list[p])) {
        if (origin.relationship === id) target = true;
      }
      if (!target) continue;
      holders ??= new Holders(working, entity, child);
      const link = holders.freezer(p);
      if (link !== undefined) return frozenRefusal(list[p], child, link);
    }
  }
  return undefined;
}

/**
 * The conditions of FR-05 on the rolenames one command gives the link `id`
 * (appendix A): the attributes of `clear` in their order, then those of
 * `given`; for each in turn, the link must be syncable and select a key
 * holding it (`not-found`), its pair must have one target or none
 * (`ambiguous-target`), and that one target must not be frozen
 * (`validation`). The first met decides.
 */
export function rolenameRefusal(
  working: Working,
  id: string,
  clear: readonly string[],
  given: readonly string[],
): Refusal | undefined {
  if (clear.length === 0 && given.length === 0) return undefined;
  const links = working.linksWithId(id);
  const sync: Sync =
    links.length === 1
      ? linkSync(working, links[0]!)
      : { syncable: false, why: 'shared-id' };
  const key = new Set<string>();
  if (sync.syncable && !links[0]!.manyToMany) {
    for (const attribute of sync.key.attributes) {
      noteWork('reconcile', 1);
      key.add(attribute);
    }
  }
  let holders: Holders | undefined;
  for (const list of [clear, given]) {
    for (const attribute of list) {
      if (!sync.syncable || !key.has(attribute)) {
        return refusal(
          'not-found',
          `attribute "${attribute}" is not in the key that "${id}" migrates`,
        );
      }
      const child = links[0]!.child!;
      holders ??= new Holders(working, sync.child, child);
      const targets = holders.of(id, attribute);
      if (targets.length > 1) {
        return refusal(
          'ambiguous-target',
          `attribute "${attribute}" migrates through "${id}" to more than one attribute of entity "${child}"`,
        );
      }
      if (targets.length === 1) {
        const link = holders.freezer(targets[0]!);
        if (link !== undefined) {
          return frozenRefusal(holders.attributes[targets[0]!], child, link);
        }
      }
    }
  }
  return undefined;
}

/**
 * Makes attributes the child has already the targets of the new link `link`
 * (`adopt`, by parent attribute id): writes the origin on each, and
 * `rolenamed` where its names are not the source's, so the phase finds the
 * pair held. The parent attributes were checked by `rolenameRefusal`.
 */
export function adoptTargets(
  working: Working,
  link: string,
  parent: string,
  child: string,
  adopt: ReadonlyMap<string, string>,
): Refusal | undefined {
  const used = new Set<string>();
  const from = findEntity(working, parent);
  const to = findEntity(working, child);
  if (!from.ok) return from;
  if (!to.ok) return to;
  for (const [attribute, target] of adopt) {
    if (used.has(target)) {
      return refusal(
        'validation',
        `${BROKEN}attribute "${target}" of entity "${child}" is adopted twice by relationship "${link}"`,
      );
    }
    used.add(target);
    const found = findMember(working, to.position, child, 'attributes', target);
    if (!found.ok) return found;
    const source = working.onlyAttribute(from.position, attribute);
    const data = working.ownMember<Record<string, unknown>>(
      to.position,
      'attributes',
      found.position,
    );
    const origins: unknown[] = [];
    const before = data.migratedFrom;
    if (Array.isArray(before)) {
      for (const one of before) {
        noteWork('reconcile', 1);
        origins.push(one);
      }
    }
    origins.push({ relationship: link, attribute });
    data.migratedFrom = origins;
    for (const name of NAME_FIELDS) {
      if (!sameValue(name, valueOf(source, name), valueOf(data, name))) {
        data.rolenamed = true;
      }
    }
  }
  return undefined;
}

/**
 * Takes the origins of the link `id`, which is gone, from the attributes of
 * `child` (`keepAttributes`). One without another becomes the child's own;
 * the others stay targets of theirs. All keep their places in the keys.
 */
export function releaseTargets(
  working: Working,
  id: string,
  child: string | undefined,
): void {
  if (child === undefined) return;
  for (const entity of working.positions('entities', child)) {
    const list = field(working.item('entities', entity).data, 'attributes');
    if (!Array.isArray(list)) continue;
    for (let p = 0; p < list.length; p += 1) {
      noteWork('reconcile', 1);
      const origins = originsOf(list[p]);
      const left = origins.filter((one) => one.relationship !== id); // work-ok: the origins of one attribute
      if (left.length === origins.length) continue;
      const data = working.ownMember<Record<string, unknown>>(
        entity,
        'attributes',
        p,
      );
      if (left.length > 0) {
        data.migratedFrom = left;
        continue;
      }
      delete data.migratedFrom;
      delete data.rolenamed;
    }
  }
}

/**
 * The link whose cardinality a child-side edit of the attribute at
 * `position` of the entity at `entity` (id `entityId`) changes, or the
 * refusal of FR-07 (appendix B), in its order: one origin, not frozen, a
 * live pair, and for its names a relationship (a member takes no
 * rolename), for its `nullable` a non-identifying one.
 */
export function childEditLink(
  working: Working,
  entity: number,
  entityId: string,
  position: number,
  edit: 'names' | 'nullable',
): { ok: true; link: LinkView } | Refusal {
  const list = field(working.item('entities', entity).data, 'attributes');
  const attribute = Array.isArray(list) ? list[position] : undefined;
  const id = String(field(attribute, 'id'));
  const origins = field(attribute, 'migratedFrom');
  const entries: readonly unknown[] = Array.isArray(origins) ? origins : [];
  if (entries.length !== 1) {
    const links: string[] = [];
    for (const origin of entries) {
      noteWork('reconcile', 1);
      links.push(`"${String(field(origin, 'relationship'))}"`);
    }
    return refusal(
      'validation',
      // work-ok: the origins of one attribute
      `${BROKEN}attribute "${id}" of entity "${entityId}" is shared by relationships ${links.join(', ')}: ${
        edit === 'names'
          ? 'set its names with rolenames on the relationship'
          : 'set the cardinality on the relationship'
      }`,
    );
  }
  const link = new Holders(working, entity, entityId).freezer(position);
  if (link !== undefined) return frozenRefusal(attribute, entityId, link);
  const relationship = field(entries[0], 'relationship');
  const parentAttribute = field(entries[0], 'attribute');
  const state =
    typeof relationship === 'string' && typeof parentAttribute === 'string'
      ? originState(working, { relationship, attribute: parentAttribute })
      : undefined;
  if (!state?.live) {
    return refusal(
      'validation',
      `${BROKEN}attribute "${id}" of entity "${entityId}" has a stale origin "${String(relationship)}" (${String(parentAttribute)}): resync or remove the relationship first`,
    );
  }
  if (edit === 'names' && state.link.from === 'member') {
    return refusal(
      'validation',
      `${BROKEN}attribute "${id}" of entity "${entityId}" comes from subtype member "${state.link.id}", which takes no rolename`,
    );
  }
  if (edit === 'nullable' && state.link.identifying) {
    return refusal(
      'validation',
      `${BROKEN}attribute "${id}" of entity "${entityId}" is always NOT NULL: "${state.link.id}" is identifying`,
    );
  }
  return { ok: true, link: state.link };
}

/**
 * Writes on the relationship at `position` whether its parent is optional
 * (FR-07): `cardinality.parent` `zero-or-one`, or no `parent` (`one` is the
 * format's default). The other keys of `cardinality` stay; an emptied
 * `cardinality` goes. Nothing is owned when the value is there already.
 */
export function setOptionalParent(
  working: Working,
  position: number,
  optional: boolean,
): void {
  const now = field(
    field(working.item('relationships', position).data, 'cardinality'),
    'parent',
  );
  if (optional ? now === 'zero-or-one' : now === undefined) return;
  const data = working.own<Record<string, unknown>>('relationships', position);
  // The item's own copy (FR-06): `own` copied `cardinality` with it. A
  // syncable link has a record there or none (`wellFormed`).
  const cardinality = data.cardinality as Record<string, unknown> | undefined;
  if (optional) {
    data.cardinality = { ...cardinality, parent: 'zero-or-one' }; // work-ok: the cardinality record of one relationship
    return;
  }
  if (!cardinality) return;
  delete cardinality.parent;
  // work-ok: the cardinality record of one relationship
  if (Object.keys(cardinality).length === 0) delete data.cardinality;
}
