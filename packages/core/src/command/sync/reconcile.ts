import { compareCodeUnits } from '../../compare.js';
import { field } from '../../validate/plain.js';
import {
  chooseId,
  idBase,
  idProblem,
  type IdSpace,
  type SuffixMemory,
} from '../ids.js';
import { noteWork } from '../work.js';
import {
  type LinkView,
  type LinkWorld,
  linkSync,
  type Origin,
  type Sync,
} from './links.js';
import { type Bundles, type Root, type RootWorld, Roots } from './roots.js';
import {
  attributeOrder,
  copyValue,
  sameValue,
  TYPE_FIELDS,
  VALUE_FIELDS,
  type ValueField,
  valueOf,
} from './values.js';

/**
 * `맞추기(E)` (F04 FR-03) as a pure function: from a snapshot of the model
 * (the world), the start facts of the sub-command and the rolenames the
 * command gave, the attributes and keys entity E must have. It changes
 * nothing it is given: every value it writes is new, and an item it does
 * not change is given back as the same object. It reads E, the links into
 * E and the keys they select, once each; the work is reported as
 * `reconcile` where each cell is looked at (plan decision 3).
 */

/** What a reconcile reads of the model: the working state answers it. */
export interface ReconcileWorld extends LinkWorld, RootWorld {
  /** The links whose child is `entity` (the entity's id), in no set order. */
  linksInto(entity: string): readonly LinkView[];
}

/** The start facts a reconcile needs (FR-03 "시작 상태", FR-03 5). */
export interface ReconcileStart {
  /** The `migratedFrom` of the attribute `id` of the entity at `entity` at the start; `undefined`, none. */
  originsAtStart(entity: number, id: string): unknown;
  /** Whether the link `id` was there at the start, as the one link of that id, and identifying. */
  identifyingAtStart(link: string): boolean;
}

/** A rolename a command gives one pair (FR-05). */
export interface Rolename {
  readonly name: string;
  readonly id?: string;
  readonly physical?: { readonly name?: string };
}

/** What one command gives the pairs of one link: rolenames, and rolenames to clear. */
export interface LinkRolenames {
  readonly link: string;
  /** By parent attribute id. */
  readonly rolenames: ReadonlyMap<string, Rolename>;
  readonly clear: ReadonlySet<string>;
}

export interface ReconcileInput {
  readonly world: ReconcileWorld;
  readonly start: ReconcileStart;
  /** The root answers of the phase (FR-05); the caller starts a new generation when sources change. */
  readonly roots: Roots;
  /** The position of E among the entities. */
  readonly entity: number;
  readonly rolenames?: readonly LinkRolenames[];
  /** The suffix memory of E's attribute ids for this `execute` (F03 FR-05). */
  readonly suffixes?: SuffixMemory;
}

/** A pair of FR-02: a link into E and one attribute of the key it selects. */
export interface Pair {
  readonly link: LinkView;
  /** The parent attribute's id. */
  readonly attribute: string;
  /** The parent attribute (the source). */
  readonly source: unknown;
  /** The position of the parent entity. */
  readonly parent: number;
  /** Its place in pair order (FR-03 1). */
  readonly index: number;
}

export type UnmadeReason = 'self-reference' | 'name-clash';

/** A pair the reconcile did not make, and why (FR-05, plan decision 7). */
export interface Unmade {
  readonly link: string;
  readonly attribute: string;
  /** The position of the parent entity. */
  readonly parent: number;
  readonly reason: UnmadeReason;
  /** For `name-clash`: the first attribute of E, in its order, with the source's name. */
  readonly clash?: string;
}

/** A target whose sources differ (FR-03 6): the first origin, and the first after it with other values. */
export interface Diverged {
  readonly attribute: string;
  readonly first: Origin;
  readonly other: Origin;
}

export interface ReconcileChange {
  /** E's new `attributes`; an attribute not changed is the same object. */
  readonly attributes: readonly unknown[];
  /** E's new `keys`: `undefined` when it has none; the same list when not changed. */
  readonly keys: unknown;
  /** E's keys changed: a key came or went, or its kind or attributes changed (FR-04). */
  readonly keysChanged: boolean;
  /**
   * An attribute a key of E names (before or after) came or went, or
   * changed in its name fields, its type fields or its sources (FR-04: E's
   * children are queued then, with `keysChanged`).
   */
  readonly keyAttributesChanged: boolean;
  /** E had two primary keys or more and now has one or none (FR-04). */
  readonly primaryDropped: boolean;
  /** A `migratedFrom` list changed (FR-05: the root answers are then stale). */
  readonly originsChanged: boolean;
}

export type ReconcileResult =
  | { readonly ok: false; readonly code: 'id-taken'; readonly message: string }
  | {
      readonly ok: true;
      /** `undefined`: nothing changes. */
      readonly change: ReconcileChange | undefined;
      /** In pair order. */
      readonly unmade: readonly Unmade[];
      /** In attribute order. */
      readonly diverged: readonly Diverged[];
      /** The ids of E's frozen attributes (FR-02), in attribute order. */
      readonly frozen: readonly string[];
    };

/** One attribute of E as the reconcile decides it, or a new one. */
interface Slot {
  /** The attribute as it was; `undefined` for a new one. */
  readonly old: unknown;
  readonly id: string | undefined;
  /** Left as it is: not a migrated attribute, or frozen. */
  readonly kept: boolean;
  readonly frozen: boolean;
  /** A target: its pairs, in pair order. */
  pairs?: Pair[];
  deleted?: boolean;
  rolenamed: boolean;
  /** The name fields a rolename gives it now. */
  names?: { name: unknown; term: unknown; physicalName: unknown };
  /** The pairs merged into it by this reconcile. */
  merged: Pair[];
  /** The root of its pairs, once found with the bundles of now (FR-05). */
  root?: { readonly value: Root | undefined };
  /** Whether its sources agree on every name and type field, once found. */
  agrees?: boolean;
  /** Pairs were put before its last one: sorted once, when its order is read. */
  unsorted?: boolean;
}

type Rec = Record<string, unknown>;

const isRecord = (value: unknown): value is Rec =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The key of the pair (`link`, `attribute`) in maps. */
export const pairKey = (link: string, attribute: string) =>
  `${link}\u0000${attribute}`;

/** A key defined, not assigned: a key from user data (`__proto__`) stays an own key. */
function put(record: object, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/** The origins of an attribute, when they are a non-empty list of records with two strings. */
function originsOf(value: unknown): Origin[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: Origin[] = [];
  for (let i = 0; i < value.length; i += 1) {
    noteWork('reconcile', 1);
    const relationship = field(value[i], 'relationship');
    const attribute = field(value[i], 'attribute');
    if (typeof relationship !== 'string' || typeof attribute !== 'string') {
      return undefined;
    }
    out.push({ relationship, attribute });
  }
  return out;
}

/** The well-formed origins of a list that may hold others. */
function someOrigins(value: unknown): Origin[] {
  const out: Origin[] = [];
  if (!Array.isArray(value)) return out;
  for (let i = 0; i < value.length; i += 1) {
    noteWork('reconcile', 1);
    const relationship = field(value[i], 'relationship');
    const attribute = field(value[i], 'attribute');
    if (typeof relationship === 'string' && typeof attribute === 'string') {
      out.push({ relationship, attribute });
    }
  }
  return out;
}

const byIndex = (a: Pair, b: Pair) => a.index - b.index;

/** `nullable` as compared: `true` is the default, the same as none. */
const nullableValue = (value: unknown) => (value === true ? undefined : value);

/** `rolenamed` as compared: `false` is the default, the same as none. */
const rolenamedValue = (value: unknown) =>
  value === false ? undefined : value;

export function reconcile(input: ReconcileInput): ReconcileResult {
  const { world, entity } = input;
  const data = world.item('entities', entity).data;
  const entityId = field(data, 'id');
  const list = field(data, 'attributes');
  const none: ReconcileResult = {
    ok: true,
    change: undefined,
    unmade: [],
    diverged: [],
    frozen: [],
  };
  if (typeof entityId !== 'string' || !Array.isArray(list)) return none;

  // 1. The wanted pairs: the syncable links into E in id order, each with
  // the attributes of the key it selects in that key's order.
  const incoming: { link: LinkView; parent: number; key: readonly string[] }[] =
    [];
  // Each link into E synced once: the frozen check below reads these (FR-10).
  const syncs = new Map<string, Sync>();
  for (const link of world.linksInto(entityId)) {
    noteWork('reconcile', 1);
    const sync = linkSync(world, link);
    syncs.set(linkKey(link), sync);
    if (!sync.syncable || sync.child !== entity) continue;
    incoming.push({ link, parent: sync.parent, key: sync.key.attributes });
  }
  // work-ok: the links into one entity
  incoming.sort((a, b) => compareCodeUnits(a.link.id, b.link.id));
  const pairs: Pair[] = [];
  const wanted = new Map<string, Pair>();
  for (const { link, parent, key } of incoming) {
    if (link.manyToMany) continue;
    for (const attribute of key) {
      noteWork('reconcile', 1);
      const pair: Pair = {
        link,
        attribute,
        source: world.onlyAttribute(parent, attribute),
        parent,
        index: pairs.length,
      };
      pairs.push(pair);
      wanted.set(pairKey(link.id, attribute), pair);
    }
  }

  // FR-02: the frozen attributes. A pair held by two attributes freezes both.
  const holders = new Map<string, number>();
  const origins: (Origin[] | undefined)[] = [];
  for (let i = 0; i < list.length; i += 1) {
    noteWork('reconcile', 1);
    const read = someOrigins(field(list[i], 'migratedFrom'));
    origins.push(read);
    const seen = new Set<string>();
    for (const origin of read) {
      const key = pairKey(origin.relationship, origin.attribute);
      if (!wanted.has(key) || seen.has(key)) continue;
      seen.add(key);
      holders.set(key, (holders.get(key) ?? 0) + 1);
    }
  }
  const slots: Slot[] = [];
  const filled = new Map<string, Slot | 'frozen'>();
  for (let i = 0; i < list.length; i += 1) {
    const old: unknown = list[i];
    const id = field(old, 'id');
    const migrated = field(old, 'migratedFrom');
    const frozen =
      migrated !== undefined &&
      isRecord(old) &&
      isFrozen(world, entityId, entity, migrated, id, holders, syncs);
    const slot: Slot = {
      old,
      id: typeof id === 'string' ? id : undefined,
      kept: migrated === undefined || !isRecord(old) || frozen,
      frozen,
      rolenamed: field(old, 'rolenamed') === true,
      merged: [],
    };
    slots.push(slot);
    if (frozen) {
      for (const origin of origins[i]!) {
        filled.set(pairKey(origin.relationship, origin.attribute), 'frozen');
      }
    }
  }

  // 2. The targets: each keeps the wanted pairs among its sources, in pair
  // order, a pair written twice once; one with none is removed.
  for (let i = 0; i < slots.length; i += 1) {
    const slot = slots[i]!;
    if (slot.kept) continue;
    const kept: Pair[] = [];
    const seen = new Set<string>();
    for (const origin of origins[i]!) {
      const key = pairKey(origin.relationship, origin.attribute);
      const pair = wanted.get(key);
      if (pair && !seen.has(key)) {
        seen.add(key);
        kept.push(pair);
      }
    }
    if (kept.length === 0) {
      slot.deleted = true;
      continue;
    }
    // work-ok: the sources of one attribute
    kept.sort(byIndex);
    slot.pairs = kept;
    for (const pair of kept)
      filled.set(pairKey(pair.link.id, pair.attribute), slot);
  }

  // 3. Rolenames: clearing first, then giving; a pair with both keeps the rolename.
  const given = new Map<string, Rolename>();
  const cleared = new Set<string>();
  for (const one of input.rolenames ?? []) {
    for (const attribute of one.clear)
      cleared.add(pairKey(one.link, attribute));
    for (const [attribute, rolename] of one.rolenames) {
      given.set(pairKey(one.link, attribute), rolename);
    }
  }
  for (const key of cleared) {
    if (given.has(key)) continue;
    const slot = filled.get(key);
    if (slot !== undefined && slot !== 'frozen') slot.rolenamed = false;
  }
  /** The rolenamed pairs that get a new target in step 4. */
  const detached = new Map<string, Rolename>();
  for (const pair of pairs) {
    const key = pairKey(pair.link.id, pair.attribute);
    const rolename = given.get(key);
    if (!rolename) continue;
    const slot = filled.get(key);
    if (slot === 'frozen') continue;
    if (slot === undefined) {
      detached.set(key, rolename);
      continue;
    }
    if (slot.pairs!.length === 1) {
      if (rolename.id !== undefined && rolename.id !== slot.id) {
        return {
          ok: false,
          code: 'id-taken',
          message: `attribute "${slot.id}" of entity "${entityId}" keeps its id: a rolename id is only for a new attribute`,
        };
      }
      slot.rolenamed = true;
      slot.names = {
        name: rolename.name,
        term: undefined,
        physicalName: rolename.physical?.name,
      };
      continue;
    }
    const left: Pair[] = [];
    for (const other of slot.pairs!) if (other !== pair) left.push(other);
    slot.pairs = left;
    filled.delete(key);
    detached.set(key, rolename);
  }

  // The sources this reconcile has decided for E, for the root walks
  // (FR-05): by id, those of the last target of that id, else none for a
  // removed attribute. A walk can come back through E (a cycle of links),
  // so every change in step 4 (a merge, a new target, which may take the id
  // of a removed one) gives new bundles, whose answers start afresh.
  const decided = new Map<string, readonly Origin[]>();
  const owner = new Map<string, Slot>();
  const decide = (slot: Slot) => {
    const made: Origin[] = [];
    for (const pair of slot.pairs!) {
      made.push({ relationship: pair.link.id, attribute: pair.attribute });
    }
    decided.set(slot.id!, made);
    owner.set(slot.id!, slot);
  };
  for (const slot of slots) {
    if (slot.id === undefined || slot.kept) continue;
    if (slot.deleted) {
      if (!decided.has(slot.id)) decided.set(slot.id, []);
      continue;
    }
    decide(slot);
  }
  /** Ids whose owner's pairs are not in order yet: decided when a walk reads them. */
  const stale = new Set<string>();
  const settle = (slot: Slot) => {
    if (!slot.unsorted) return;
    // work-ok: the sources of one attribute, sorted once
    slot.pairs!.sort(byIndex);
    slot.unsorted = false;
  };
  const bundlesNow = (): Bundles => ({
    entity,
    origins: (attribute) => {
      if (stale.has(attribute)) {
        stale.delete(attribute);
        const slot = owner.get(attribute)!;
        settle(slot);
        decide(slot);
      }
      return decided.get(attribute);
    },
  });
  let bundles = bundlesNow();
  // The answers found with these bundles hold while no walk has gone
  // through E: a change of E's bundles (a merge, a new target) makes new
  // bundles, whose answers start afresh, only when one has (Phase 3 review
  // W2: n merges into one target would otherwise walk n² origins).
  let walked = input.roots.throughBundles;
  /** Moves when the roots of the targets are dropped: the indexes by root start again. */
  let rootsFound = 0;
  /** By name: the candidates of that name looked at so far, by root (FR-10). */
  const byRoot = new Map<unknown, CandidateIndex>();
  const rootIndexOf = (name: unknown): CandidateIndex => {
    let index = byRoot.get(name);
    if (!index || index.found !== rootsFound) {
      index = { found: rootsFound, seen: 0, slots: new Map() };
      byRoot.set(name, index);
    }
    return index;
  };
  const changedBundles = () => {
    if (input.roots.throughBundles === walked) return;
    bundles = bundlesNow();
    for (const slot of slots) slot.root = undefined;
    rootsFound += 1;
    walked = input.roots.throughBundles;
  };

  // The names E will have: a target whose sources agree takes their name.
  const names = new Map<unknown, Slot>();
  const live = new Set<string>();
  const nameOf = (slot: Slot): unknown => {
    if (slot.names) return slot.names.name;
    if (slot.pairs && !slot.rolenamed && agreeing(slot) === undefined) {
      return field(slot.pairs[0]!.source, 'name');
    }
    return field(slot.old, 'name');
  };
  const hold = (slot: Slot) => {
    const name = nameOf(slot);
    if (!names.has(name)) names.set(name, slot);
    if (slot.id !== undefined) live.add(slot.id);
  };
  /** By name: the targets that are not rolenamed, which a pair may be merged into. */
  const candidates = new Map<unknown, Slot[]>();
  const offer = (slot: Slot) => {
    if (!slot.pairs || slot.rolenamed) return;
    const name = nameOf(slot);
    const at = candidates.get(name);
    if (at) at.push(slot);
    else candidates.set(name, [slot]);
  };
  for (const slot of slots) {
    if (slot.deleted) continue;
    hold(slot);
    offer(slot);
  }
  const space: IdSpace = {
    kind: 'attribute',
    entity: entityId,
    hasId: (id) => live.has(id),
    suffixes: input.suffixes,
  };

  // 4. The new pairs, in pair order.
  const unmade: Unmade[] = [];
  const roots = input.roots;
  const make = (pair: Pair, id: string, rolename?: Rolename): Slot => {
    noteWork('reconcile', 1);
    const slot: Slot = {
      old: undefined,
      id,
      kept: false,
      frozen: false,
      pairs: [pair],
      rolenamed: rolename !== undefined,
      merged: [],
    };
    if (rolename) {
      slot.names = {
        name: rolename.name,
        term: undefined,
        physicalName: rolename.physical?.name,
      };
    }
    slots.push(slot);
    filled.set(pairKey(pair.link.id, pair.attribute), slot);
    hold(slot);
    offer(slot);
    decide(slot);
    changedBundles();
    return slot;
  };
  for (const pair of pairs) {
    const key = pairKey(pair.link.id, pair.attribute);
    if (filled.has(key)) continue;
    const rolename = detached.get(key);
    if (rolename) {
      let id: string;
      if (rolename.id !== undefined) {
        const problem = idProblem(space, rolename.id);
        if (problem !== undefined) {
          return { ok: false, code: 'id-taken', message: problem };
        }
        id = rolename.id;
      } else {
        const base = idBase({
          kind: 'attribute',
          name: rolename.name,
          physicalName: rolename.physical?.name,
        });
        const chosen = chooseId(space, base);
        // An attribute namespace has no file reasons: a candidate is always found.
        id = chosen.ok ? chosen.id : base;
      }
      make(pair, id, rolename);
      continue;
    }
    if (pair.parent === entity) {
      unmade.push(unmadeOf(pair, 'self-reference'));
      continue;
    }
    const name = field(pair.source, 'name');
    const merged = mergeInto(
      pair,
      candidates.get(name),
      () => rootIndexOf(name),
      roots,
      bundles,
    );
    if (merged) {
      const list = merged.pairs!;
      const last = list[list.length - 1];
      const atEnd =
        !merged.unsorted && (last === undefined || last.index < pair.index);
      list.push(pair);
      // Sorted once, when the order is read: a walk, or step 5 (FR-10).
      if (!atEnd) merged.unsorted = true;
      merged.merged.push(pair);
      filled.set(key, merged);
      if (owner.get(merged.id!) === merged) {
        const made = decided.get(merged.id!);
        if (atEnd && made && !stale.has(merged.id!)) {
          (made as Origin[]).push({
            relationship: pair.link.id,
            attribute: pair.attribute,
          });
        } else if (atEnd) decide(merged);
        else stale.add(merged.id!);
      }
      changedBundles();
      continue;
    }
    const clash = names.get(name);
    if (clash === undefined) {
      const chosen = chooseId(space, pair.attribute);
      make(pair, chosen.ok ? chosen.id : pair.attribute);
    } else {
      unmade.push(unmadeOf(pair, 'name-clash', clash.id));
    }
  }

  for (const slot of slots) settle(slot);
  for (const id of stale) decide(owner.get(id)!);
  stale.clear();

  // 5. The primary key, with the one check of the merges against R05.
  const oldKeys = field(data, 'keys');
  let keys = planKeys(input, entityId, oldKeys, slots);
  const whole = primaryAttributes(keys);
  let withdrew = false;
  if (whole && whole.length === 1) {
    for (const slot of slots) {
      if (slot.merged.length === 0 || slot.id !== whole[0]) continue;
      let plain = false;
      for (const pair of slot.pairs!) {
        if (pair.link.kind === 'non-identifying') plain = true;
      }
      if (!plain) continue;
      const left: Pair[] = [];
      const gone = new Set(slot.merged);
      for (const pair of slot.pairs!) if (!gone.has(pair)) left.push(pair);
      slot.pairs = left;
      for (const pair of slot.merged) {
        unmade.push(
          unmadeOf(
            pair,
            'name-clash',
            names.get(field(pair.source, 'name'))?.id,
          ),
        );
      }
      slot.merged = [];
      withdrew = true;
    }
  }
  if (withdrew) {
    // work-ok: the pairs of one entity
    unmade.sort((a, b) => indexOf(wanted, a) - indexOf(wanted, b));
    keys = planKeys(input, entityId, oldKeys, slots);
  }

  // 6 and 7. The values, and the lists.
  const diverged: Diverged[] = [];
  const keyIds = new Set<unknown>();
  addKeyIds(keyIds, oldKeys);
  addKeyIds(keyIds, keys.value);
  const scope = field(data, 'scope');
  const entityScope = scope === undefined ? 'both' : scope;
  const attributes: unknown[] = [];
  let changed = keys.changed;
  let keyAttributesChanged = false;
  let originsChanged = false;
  const frozen: string[] = [];
  for (const slot of slots) {
    noteWork('reconcile', 1);
    if (slot.frozen && slot.id !== undefined) frozen.push(slot.id);
    if (slot.deleted) {
      changed = true;
      originsChanged = true;
      if (keyIds.has(slot.id)) keyAttributesChanged = true;
      continue;
    }
    if (!slot.pairs) {
      attributes.push(slot.old);
      continue;
    }
    const written = writeTarget(slot, entityScope);
    if (written.diverged) {
      const { first, other } = written.diverged;
      diverged.push({ attribute: slot.id!, first, other });
    }
    if (written.origins) originsChanged = true;
    if (written.value === slot.old) {
      attributes.push(slot.old);
      continue;
    }
    changed = true;
    const moved = slot.old === undefined || written.fields || written.origins;
    if (keyIds.has(slot.id) && moved) keyAttributesChanged = true;
    attributes.push(written.value);
  }
  return {
    ok: true,
    change: changed
      ? {
          attributes,
          keys: keys.value,
          keysChanged: keys.changed,
          keyAttributesChanged,
          primaryDropped:
            primaryCount(oldKeys) >= 2 && primaryCount(keys.value) <= 1,
          originsChanged,
        }
      : undefined,
    unmade,
    diverged,
    frozen,
  };
}

/** Whether a migrated attribute of E is frozen (FR-02); see `frozenBy`. */
function isFrozen(
  world: ReconcileWorld,
  entityId: string,
  entity: number,
  migrated: unknown,
  id: unknown,
  holders: ReadonlyMap<string, number>,
  syncs: ReadonlyMap<string, Sync>,
): boolean {
  return (
    frozenBy(world, entityId, entity, migrated, id, holders, syncs) !==
    undefined
  );
}

/**
 * What freezes a migrated attribute of E (FR-02), its `migratedFrom` being
 * `migrated`: the link of the first origin that is of a link that cannot be
 * synced or does not come into E, or names a pair another attribute holds
 * too (`holders`: the attributes of E holding each wanted pair); `null` when
 * its sources are not a list of origins or it has no string id (no guess is
 * made); `undefined` when it is not frozen. An origin of a link the model
 * does not have does not freeze: it is cut off. `syncs` holds the syncs of
 * the links into E already made, by `linkKey`: a key of n attributes is then
 * not walked again for each of its n targets.
 */
export function frozenBy(
  world: LinkWorld,
  entityId: string,
  entity: number,
  migrated: unknown,
  id: unknown,
  holders: ReadonlyMap<string, number>,
  syncs?: ReadonlyMap<string, Sync>,
): string | null | undefined {
  if (typeof id !== 'string') return null;
  const read = originsOf(migrated);
  if (!read) return null;
  for (const origin of read) {
    const links = world.linksWithId(origin.relationship);
    if (links.length === 0) continue;
    if (links.length > 1) return origin.relationship;
    const link = links[0]!;
    // Every way an origin freezes names its link: the order of the checks does not matter.
    if (link.child !== entityId) return origin.relationship;
    const sync = syncs?.get(linkKey(link)) ?? linkSync(world, link);
    if (!sync.syncable || sync.child !== entity) return origin.relationship;
    if (
      (holders.get(pairKey(origin.relationship, origin.attribute)) ?? 0) > 1
    ) {
      return origin.relationship;
    }
  }
  return undefined;
}

/**
 * The first source of `slot`'s pairs and the first after it with other
 * values in the fields the target takes (FR-03 6), or `undefined` when they
 * all agree.
 */
function agreeing(slot: Slot): { first: Origin; other: Origin } | undefined {
  const fields = slot.rolenamed ? TYPE_FIELDS : VALUE_FIELDS;
  const first = slot.pairs![0]!;
  for (let p = 1; p < slot.pairs!.length; p += 1) {
    const pair = slot.pairs![p]!;
    for (const one of fields) {
      if (
        !sameValue(one, valueOf(pair.source, one), valueOf(first.source, one))
      ) {
        return {
          first: { relationship: first.link.id, attribute: first.attribute },
          other: { relationship: pair.link.id, attribute: pair.attribute },
        };
      }
    }
  }
  return undefined;
}

/**
 * The one target `pair` merges into (FR-03 4), or `undefined`: among the
 * targets that are not rolenamed and have the source's name, exactly one
 * with the source's root, whose sources all have the source's name fields
 * and type fields.
 */
function mergeInto(
  pair: Pair,
  named: readonly Slot[] | undefined,
  index: () => CandidateIndex,
  roots: Roots,
  bundles: Bundles,
): Slot | undefined {
  if (!named) return undefined;
  const root = roots.of(pair.parent, pair.attribute, bundles);
  if (!root) return undefined;
  // The candidates not looked at yet get their root, in their order, once:
  // a pair then looks only at the targets of its root, not at every one of
  // its name (n same-named columns would be n² looks).
  const at = index();
  for (; at.seen < named.length; at.seen += 1) {
    noteWork('reconcile', 1);
    const slot = named[at.seen]!;
    if (slot.rolenamed || slot.deleted) continue;
    if (!slot.root) {
      const origins: Origin[] = [];
      for (const one of slot.pairs!) {
        origins.push({ relationship: one.link.id, attribute: one.attribute });
      }
      slot.root = { value: roots.ofOrigins(origins, bundles) };
    }
    // A merged pair has the target's root: the root stays.
    const other = slot.root.value;
    if (!other) continue;
    const key = rootKey(other);
    const list = at.slots.get(key);
    if (list) list.push(slot);
    else at.slots.set(key, [slot]);
  }
  let found: Slot | undefined;
  let count = 0;
  for (const slot of at.slots.get(rootKey(root)) ?? []) {
    noteWork('reconcile', 1);
    if (slot.rolenamed || slot.deleted) continue;
    found = slot;
    count += 1;
  }
  if (count !== 1) return undefined;
  const target = found!;
  // Sources that agree with each other agree with the pair when the first does.
  target.agrees ??= agreeOn(target.pairs!, VALUE_FIELDS);
  const upto = target.agrees ? 1 : target.pairs!.length;
  for (let p = 0; p < upto; p += 1) {
    const one = target.pairs![p]!;
    for (const name of VALUE_FIELDS) {
      if (
        !sameValue(name, valueOf(one.source, name), valueOf(pair.source, name))
      ) {
        return undefined;
      }
    }
  }
  return target;
}

/** Whether the sources of `pairs` agree on `fields`. */
function agreeOn(
  pairs: readonly Pair[],
  fields: readonly ValueField[],
): boolean {
  const first = pairs[0]!;
  for (let p = 1; p < pairs.length; p += 1) {
    noteWork('reconcile', 1);
    for (const name of fields) {
      const a = valueOf(pairs[p]!.source, name);
      if (!sameValue(name, a, valueOf(first.source, name))) return false;
    }
  }
  return true;
}

function unmadeOf(pair: Pair, reason: UnmadeReason, clash?: string): Unmade {
  const made: Unmade = {
    link: pair.link.id,
    attribute: pair.attribute,
    parent: pair.parent,
    reason,
  };
  return clash === undefined
    ? made
    : {
        link: made.link,
        attribute: made.attribute,
        parent: made.parent,
        reason,
        clash,
      };
}

const indexOf = (wanted: ReadonlyMap<string, Pair>, unmade: Unmade) =>
  wanted.get(pairKey(unmade.link, unmade.attribute))!.index;

/** The attribute ids every key of `keys` names, when it is a list. */
function addKeyIds(ids: Set<unknown>, keys: unknown): void {
  if (!Array.isArray(keys)) return;
  for (const key of keys) {
    noteWork('reconcile', 1);
    const held = field(key, 'attributes');
    if (!Array.isArray(held)) continue;
    for (const id of held) {
      noteWork('reconcile', 1);
      ids.add(id);
    }
  }
}

function primaryCount(keys: unknown): number {
  if (!Array.isArray(keys)) return 0;
  let count = 0;
  for (const key of keys) if (field(key, 'kind') === 'primary') count += 1;
  return count;
}

/** The attributes of the first primary key, as the validator reads it (`R05`). */
function primaryAttributes(keys: {
  value: unknown;
}): readonly unknown[] | undefined {
  if (!Array.isArray(keys.value)) return undefined;
  for (const key of keys.value) {
    if (field(key, 'kind') !== 'primary') continue;
    const held = field(key, 'attributes');
    return Array.isArray(held) ? held : undefined;
  }
  return undefined;
}

/**
 * E's keys as step 5 makes them (FR-03 5 and 2): a removed target leaves
 * every key; a target with an identifying source is in the primary key (at
 * its end, in pair order; a primary key is made when E has none); a target
 * without one leaves the primary keys only when it had an identifying
 * source at the start. A key left with no attribute goes, and `keys` with
 * the last one. Keys that are not a list are left as they are.
 */
function planKeys(
  input: ReconcileInput,
  entityId: string,
  oldKeys: unknown,
  slots: readonly Slot[],
): { value: unknown; changed: boolean } {
  if (oldKeys !== undefined && !Array.isArray(oldKeys)) {
    return { value: oldKeys, changed: false };
  }
  const removed = new Set<string>();
  const out = new Set<string>();
  const into: Slot[] = [];
  for (const slot of slots) {
    if (slot.id === undefined) continue;
    if (slot.deleted) {
      removed.add(slot.id);
      continue;
    }
    if (!slot.pairs || slot.pairs.length === 0) continue;
    let identifying = false;
    for (const pair of slot.pairs)
      if (pair.link.identifying) identifying = true;
    if (identifying) into.push(slot);
    else if (slot.old !== undefined && hadIdentifying(input, slot.id)) {
      out.add(slot.id);
    }
  }
  // work-ok: the targets of one entity
  into.sort((a, b) => a.pairs![0]!.index - b.pairs![0]!.index);
  const keys: unknown[] = [];
  let changed = false;
  const list = (oldKeys ?? []) as readonly unknown[];
  for (const key of list) {
    noteWork('reconcile', 1);
    const held = field(key, 'attributes');
    if (!isRecord(key) || !Array.isArray(held)) {
      keys.push(key);
      continue;
    }
    const primary = field(key, 'kind') === 'primary';
    const left: unknown[] = [];
    let dropped = false;
    for (const id of held) {
      noteWork('reconcile', 1);
      const gone =
        typeof id === 'string' && (removed.has(id) || (primary && out.has(id)));
      if (gone) dropped = true;
      else left.push(id);
    }
    if (!dropped) {
      keys.push(key);
      continue;
    }
    changed = true;
    if (left.length > 0) keys.push(withAttributes(key, left));
  }
  if (into.length > 0) {
    let at = -1;
    for (let p = 0; p < keys.length && at < 0; p += 1) {
      if (field(keys[p], 'kind') === 'primary') at = p;
    }
    if (at < 0) {
      const ids = new Set<unknown>();
      for (const key of keys) ids.add(field(key, 'id'));
      const chosen = chooseId(
        { kind: 'key', entity: entityId, hasId: (id) => ids.has(id) },
        idBase({ kind: 'key', keyKind: 'primary' }),
      );
      const made = {};
      put(made, 'id', chosen.ok ? chosen.id : 'pk');
      put(made, 'kind', 'primary');
      put(made, 'attributes', []);
      keys.push(made);
      at = keys.length - 1;
      changed = true;
    }
    const key = keys[at];
    const held = field(key, 'attributes');
    if (Array.isArray(held)) {
      const there = new Set<unknown>();
      const next: unknown[] = [];
      for (const id of held) {
        noteWork('reconcile', 1);
        there.add(id);
        next.push(id);
      }
      let grew = false;
      for (const slot of into) {
        if (there.has(slot.id)) continue;
        there.add(slot.id);
        next.push(slot.id);
        grew = true;
      }
      if (grew) {
        keys[at] = withAttributes(key, next);
        changed = true;
      }
    }
  }
  // A target removed and made again under its id can leave the keys as they were.
  if (!changed || sameKeys(list, keys))
    return { value: oldKeys, changed: false };
  return { value: keys.length > 0 ? keys : undefined, changed: true };
}

/** Whether `made` holds the keys of `old` with the same attributes, in order. */
function sameKeys(old: readonly unknown[], made: readonly unknown[]): boolean {
  if (old.length !== made.length) return false;
  for (let p = 0; p < old.length; p += 1) {
    noteWork('reconcile', 1);
    if (old[p] === made[p]) continue;
    if (!isRecord(old[p]) || !isRecord(made[p])) return false;
    // work-ok: the keys of two key records
    const names = Object.keys(old[p] as object);
    // work-ok: the keys of two key records
    if (names.length !== Object.keys(made[p] as object).length) return false;
    for (const name of names) {
      if (name === 'attributes') continue;
      if (field(old[p], name) !== field(made[p], name)) return false;
    }
    const before = field(old[p], 'attributes');
    const after = field(made[p], 'attributes');
    if (!Array.isArray(before) || !Array.isArray(after)) return false;
    if (before.length !== after.length) return false;
    for (let i = 0; i < before.length; i += 1) {
      if (before[i] !== after[i]) return false;
    }
  }
  return true;
}

/** Whether the attribute `id` of E had a source of an identifying link at the start. */
function hadIdentifying(input: ReconcileInput, id: string): boolean {
  for (const origin of someOrigins(
    input.start.originsAtStart(input.entity, id),
  )) {
    if (input.start.identifyingAtStart(origin.relationship)) return true;
  }
  return false;
}

/** A new key record like `key` with `attributes`. */
function withAttributes(key: unknown, attributes: unknown[]): object {
  const made = {};
  // work-ok: the keys of one key record
  for (const name of Object.keys(key as object)) {
    put(made, name, name === 'attributes' ? attributes : (key as Rec)[name]);
  }
  return made;
}

interface Written {
  /** The target to put in the list: the old object when nothing changed. */
  value: unknown;
  /** Its name or type fields changed. */
  fields: boolean;
  /** Its sources changed. */
  origins: boolean;
  diverged?: { first: Origin; other: Origin };
}

/**
 * The values of one target (FR-03 6, 7). A target whose sources disagree
 * gets only its sources and the rolename step this time. A changed target
 * is a new record with its keys in schema order (others after, in theirs).
 */
function writeTarget(slot: Slot, entityScope: unknown): Written {
  const old = slot.old;
  const next = new Map<string, unknown>();
  if (isRecord(old)) {
    // work-ok: the keys of one attribute
    for (const key of Object.keys(old)) next.set(key, old[key]);
  }
  next.set('id', slot.id);
  const physical = new Map<string, unknown>();
  const oldPhysical = field(old, 'physical');
  if (isRecord(oldPhysical)) {
    // work-ok: the keys of one attribute's physical record
    for (const key of Object.keys(oldPhysical))
      physical.set(key, oldPhysical[key]);
  }
  const set = (name: ValueField, value: unknown) => {
    const copied = value === undefined ? undefined : copyValue(name, value);
    if (name === 'physical.name' || name === 'physical.types') {
      const key = name === 'physical.name' ? 'name' : 'types';
      if (copied === undefined) physical.delete(key);
      else physical.set(key, copied);
    } else if (copied === undefined) next.delete(name);
    else next.set(name, copied);
  };
  if (slot.names) {
    set('name', slot.names.name);
    set('term', slot.names.term);
    set('physical.name', slot.names.physicalName);
  }
  if (slot.rolenamed) next.set('rolenamed', true);
  else if (field(old, 'rolenamed') === true) next.delete('rolenamed');
  const pairs = slot.pairs!;
  const diverged = agreeing(slot);
  if (!diverged) {
    const source = pairs[0]!.source;
    for (const name of slot.rolenamed ? TYPE_FIELDS : VALUE_FIELDS) {
      set(name, valueOf(source, name));
    }
    let required = false;
    let scope: string | undefined;
    let mixed = false;
    for (const pair of pairs) {
      const link = pair.link;
      if (
        link.identifying ||
        (link.kind === 'non-identifying' && !link.optional)
      ) {
        required = true;
      }
      if (scope === undefined) scope = link.scope;
      else if (scope !== link.scope) mixed = true;
    }
    if (required) next.set('nullable', false);
    else next.delete('nullable');
    const narrow = !mixed && (scope === 'physical' || scope === 'logical');
    if (narrow && entityScope === 'both') next.set('scope', scope);
    else next.delete('scope');
  }
  const origins: object[] = [];
  for (const pair of pairs) {
    const origin = {};
    put(origin, 'relationship', pair.link.id);
    put(origin, 'attribute', pair.attribute);
    origins.push(origin);
  }
  next.set('migratedFrom', origins);

  const oldOrigins = field(old, 'migratedFrom');
  const was: readonly unknown[] = Array.isArray(oldOrigins) ? oldOrigins : [];
  let sameOrigins = Array.isArray(oldOrigins) && was.length === pairs.length;
  for (let p = 0; sameOrigins && p < pairs.length; p += 1) {
    sameOrigins =
      field(was[p], 'relationship') === pairs[p]!.link.id &&
      field(was[p], 'attribute') === pairs[p]!.attribute;
  }
  let fields = false;
  for (const name of VALUE_FIELDS) {
    const before = valueOf(old, name);
    const after =
      name === 'physical.name'
        ? physical.get('name')
        : name === 'physical.types'
          ? physical.get('types')
          : next.get(name);
    if (!sameValue(name, before, after)) fields = true;
  }
  const same =
    old !== undefined &&
    sameOrigins &&
    !fields &&
    nullableValue(field(old, 'nullable')) ===
      nullableValue(next.get('nullable')) &&
    field(old, 'scope') === next.get('scope') &&
    rolenamedValue(field(old, 'rolenamed')) ===
      rolenamedValue(next.get('rolenamed'));
  const result: Written = { value: old, fields, origins: !sameOrigins };
  if (diverged) result.diverged = diverged;
  if (same) return result;

  if (physical.size > 0) {
    const made = {};
    if (physical.has('name')) put(made, 'name', physical.get('name'));
    if (physical.has('types')) put(made, 'types', physical.get('types'));
    for (const [key, value] of physical) {
      if (key !== 'name' && key !== 'types') put(made, key, value);
    }
    next.set('physical', made);
  } else next.delete('physical');
  const made = {};
  for (const key of attributeOrder()) {
    if (next.has(key)) put(made, key, next.get(key));
  }
  const known = new Set(attributeOrder());
  for (const [key, value] of next) if (!known.has(key)) put(made, key, value);
  result.value = made;
  return result;
}

/** The candidates of one name looked at so far (`seen` of them), by the key of their root. */
interface CandidateIndex {
  /** The `rootsFound` the roots were found in. */
  readonly found: number;
  seen: number;
  readonly slots: Map<string, Slot[]>;
}

const rootKey = (root: Root): string => `${root.entity}\u0000${root.attribute}`;

/** A link's place in the model, the same for every view of it. */
const linkKey = (link: LinkView): string =>
  `${link.from} ${link.position} ${link.member ?? ''}`;
