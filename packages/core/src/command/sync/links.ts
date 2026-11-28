import { field } from '../../validate/plain.js';
import { noteWork } from '../work.js';

/**
 * Links as F04 FR-02 sees them: a relationship, or one member of a subtype
 * (from the supertype to the member's entity). Read only. The editor takes
 * models whose items break the schema, so every field is read as an own
 * data property and checked before use; nothing here throws.
 */

export type LinkKind =
  'identifying' | 'non-identifying' | 'many-to-many' | 'subtype';

const RELATIONSHIP_KINDS: ReadonlySet<unknown> = new Set([
  'identifying',
  'non-identifying',
  'many-to-many',
]);
const SCOPES: ReadonlySet<unknown> = new Set(['both', 'logical', 'physical']);
const PARENT_CARDINALITIES: ReadonlySet<unknown> = new Set([
  'one',
  'zero-or-one',
]);

/** One link, in one shape for relationships and members. */
export interface LinkView {
  readonly id: string;
  readonly from: 'relationship' | 'member';
  /** In `relationships`, or in `subtypes` for a member. */
  readonly position: number;
  /** The member's index in its subtype's `members`; none for a relationship. */
  readonly member: number | undefined;
  /** `undefined` when the item holds no string there. */
  readonly parent: string | undefined;
  readonly child: string | undefined;
  /** `subtype` for a member, as the validator names it; `undefined` when not a known kind. */
  readonly kind: LinkKind | undefined;
  /** An identifying relationship, or a member. */
  readonly identifying: boolean;
  readonly manyToMany: boolean;
  /** A non-identifying relationship whose `cardinality.parent` is `zero-or-one`. */
  readonly optional: boolean;
  /** The relationship's, or the subtype's for a member; `both` when none is given. */
  readonly scope: string;
  readonly parentKey: string | undefined;
  /** Every field read has the type the schema gives it. */
  readonly wellFormed: boolean;
}

const text = (value: unknown, key: string): string | undefined => {
  const found = field(value, key);
  return typeof found === 'string' ? found : undefined;
};

const isRecord = (value: unknown): boolean =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether `key` is absent from `value` or holds a string of `allowed` (any string without it). */
function absentOr(
  value: unknown,
  key: string,
  allowed?: ReadonlySet<unknown>,
): boolean {
  const found = field(value, key);
  if (found === undefined) return true;
  return allowed ? allowed.has(found) : typeof found === 'string';
}

/** The view of the relationship `data` at `position`; none when it has no string id. */
export function relationshipLink(
  data: unknown,
  position: number,
): LinkView | undefined {
  const id = text(data, 'id');
  if (id === undefined) return undefined;
  const kind = field(data, 'kind');
  const parent = text(data, 'parent');
  const child = text(data, 'child');
  const cardinality = field(data, 'cardinality');
  const known = RELATIONSHIP_KINDS.has(kind);
  return {
    id,
    from: 'relationship',
    position,
    member: undefined,
    parent,
    child,
    kind: known ? (kind as LinkKind) : undefined,
    identifying: kind === 'identifying',
    manyToMany: kind === 'many-to-many',
    optional:
      kind === 'non-identifying' &&
      field(cardinality, 'parent') === 'zero-or-one',
    scope: text(data, 'scope') ?? 'both',
    parentKey: text(data, 'parentKey'),
    // A many-to-many link selects the empty key whatever its parentKey and
    // cardinality hold (FR-02): they are not read for it.
    wellFormed:
      known &&
      parent !== undefined &&
      child !== undefined &&
      absentOr(data, 'scope', SCOPES) &&
      (kind === 'many-to-many' ||
        (absentOr(data, 'parentKey') &&
          (cardinality === undefined ||
            (isRecord(cardinality) &&
              absentOr(cardinality, 'parent', PARENT_CARDINALITIES))))),
  };
}

/**
 * The view of `member`, at `index` of the subtype `subtype` at `position`;
 * none when it is not a record with a string id.
 */
export function memberLink(
  subtype: unknown,
  member: unknown,
  position: number,
  index: number,
): LinkView | undefined {
  if (!isRecord(member)) return undefined;
  const id = text(member, 'id');
  if (id === undefined) return undefined;
  const parent = text(subtype, 'supertype');
  const child = text(member, 'entity');
  return {
    id,
    from: 'member',
    position,
    member: index,
    parent,
    child,
    kind: 'subtype',
    identifying: true,
    manyToMany: false,
    optional: false,
    scope: text(subtype, 'scope') ?? 'both',
    parentKey: undefined,
    wellFormed:
      parent !== undefined &&
      child !== undefined &&
      absentOr(subtype, 'scope', SCOPES),
  };
}

/** What the views read of a model: the working state answers it. */
export interface LinkWorld {
  /** The links with this id, relationships and members together. */
  linksWithId(id: string): readonly LinkView[];
  /** The positions of the entities with this id. */
  positions(list: 'entities', id: string): readonly number[];
  item(list: 'entities', position: number): { readonly data: unknown };
  /**
   * The one attribute of the entity at `entity` with this id; none when
   * there are none or more. A lookup it builds is reported as `kind`
   * (`reconcile` when not given), never as F03 work (plan decision 3).
   */
  onlyAttribute(
    entity: number,
    id: string,
    kind?: 'reconcile' | 'root',
  ): unknown;
}

/** The key a link selects: the attribute ids it lists, in its order. */
export interface SelectedKey {
  /** The key's id; none for many-to-many, which selects the empty key. */
  readonly id: string | undefined;
  readonly attributes: readonly string[];
}

export type Sync =
  | {
      readonly syncable: true;
      /** The positions of the parent and the child entity. */
      readonly parent: number;
      readonly child: number;
      readonly key: SelectedKey;
    }
  | {
      readonly syncable: false;
      /** Which condition of FR-02 it breaks, in the order they are seen. */
      readonly why: 'shared-id' | 'malformed' | 'ends' | 'key' | 'child-keys';
    };

const NONE: readonly string[] = [];

/** The keys of an entity's data, or `undefined` when it has a `keys` that is not a list. */
function keysOf(entity: unknown): readonly unknown[] | undefined {
  const keys = field(entity, 'keys');
  if (keys === undefined) return NONE;
  return Array.isArray(keys) ? keys : undefined;
}

/**
 * The key `link` selects in the entity at `parent` (FR-02): the key
 * `parentKey` names, of any kind, else the primary key; exactly one, whose
 * attributes are distinct strings each held by exactly one attribute of
 * the parent. Many-to-many selects the empty key. `undefined` when there is
 * no such key, or it breaks the schema (no guess is made).
 */
export function selectedKey(
  world: LinkWorld,
  link: LinkView,
  parent: number,
): SelectedKey | undefined {
  if (link.manyToMany) return { id: undefined, attributes: NONE };
  const keys = keysOf(world.item('entities', parent).data);
  if (!keys) return undefined;
  let found: unknown;
  let count = 0;
  for (let p = 0; p < keys.length; p += 1) {
    noteWork('reconcile', 1);
    const key = keys[p];
    const matches =
      link.parentKey === undefined
        ? field(key, 'kind') === 'primary'
        : field(key, 'id') === link.parentKey;
    if (matches) {
      found = key;
      count += 1;
    }
  }
  if (count !== 1) return undefined;
  const id = text(found, 'id');
  const attributes = field(found, 'attributes');
  if (id === undefined || !Array.isArray(attributes)) return undefined;
  if (attributes.length === 0) return undefined;
  const seen = new Set<string>();
  for (let p = 0; p < attributes.length; p += 1) {
    noteWork('reconcile', 1);
    const attribute: unknown = attributes[p];
    if (typeof attribute !== 'string' || seen.has(attribute)) return undefined;
    seen.add(attribute);
    if (world.onlyAttribute(parent, attribute) === undefined) return undefined;
  }
  return { id, attributes: attributes as readonly string[] };
}

/** The number of primary keys of an entity's data; `undefined` when its keys are not a list. */
function primaryCount(entity: unknown): number | undefined {
  const keys = keysOf(entity);
  if (!keys) return undefined;
  let count = 0;
  for (let p = 0; p < keys.length; p += 1) {
    noteWork('reconcile', 1);
    if (field(keys[p], 'kind') === 'primary') count += 1;
  }
  return count;
}

/**
 * Whether `link` can be synced (FR-02 (1)–(4)), and if so its ends and the
 * key it selects. An item that breaks the schema in a field read here is
 * not syncable: its targets stay as they are.
 */
export function linkSync(world: LinkWorld, link: LinkView): Sync {
  if (world.linksWithId(link.id).length !== 1) {
    return { syncable: false, why: 'shared-id' };
  }
  if (!link.wellFormed) return { syncable: false, why: 'malformed' };
  const parents = world.positions('entities', link.parent!);
  const children = world.positions('entities', link.child!);
  if (parents.length !== 1 || children.length !== 1) {
    return { syncable: false, why: 'ends' };
  }
  const parent = parents[0]!;
  const child = children[0]!;
  const key = selectedKey(world, link, parent);
  if (!key) return { syncable: false, why: 'key' };
  if (link.identifying) {
    const primaries = primaryCount(world.item('entities', child).data);
    if (primaries === undefined || primaries > 1) {
      return { syncable: false, why: 'child-keys' };
    }
  }
  return { syncable: true, parent, child, key };
}

/** One entry of `migratedFrom`. */
export interface Origin {
  readonly relationship: string;
  readonly attribute: string;
}

export type OriginState =
  | { readonly live: true; readonly link: LinkView }
  | {
      readonly live: false;
      readonly why:
        'missing' | 'shared-id' | 'unsyncable' | 'many-to-many' | 'not-in-key';
    };

/**
 * Whether an origin is a live pair (FR-07): the one link of its id, which
 * can be synced, is not many-to-many, and selects a key that holds the
 * origin's attribute. Otherwise it is a stale origin, and why.
 */
export function originState(world: LinkWorld, origin: Origin): OriginState {
  const links = world.linksWithId(origin.relationship);
  if (links.length === 0) return { live: false, why: 'missing' };
  if (links.length > 1) return { live: false, why: 'shared-id' };
  const link = links[0]!;
  const sync = linkSync(world, link);
  if (!sync.syncable) return { live: false, why: 'unsyncable' };
  if (link.manyToMany) return { live: false, why: 'many-to-many' };
  const held = sync.key.attributes;
  for (let p = 0; p < held.length; p += 1) {
    noteWork('reconcile', 1);
    if (held[p] === origin.attribute) return { live: true, link };
  }
  return { live: false, why: 'not-in-key' };
}
