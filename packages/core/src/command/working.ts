import type {
  AttributeData,
  DeepReadonly,
  EntityData,
  KeyData,
  LayoutData,
  ModelItem,
  ReadonlyModel,
  SubjectAreaData,
} from '../model/types.js';
import { field as ownValue } from '../validate/plain.js';
import {
  type DictionaryKind,
  editableList,
  listKeyOf,
  readEntryId,
} from './dictionary/read.js';
import type { IdSpace, Physical, SuffixMemory } from './ids.js';
import {
  dictionaryFileProblem,
  dictionaryFolderOf,
  fileSpace,
  type InitialPaths,
  newDictionaryPath,
  newItemFile,
  newLayoutPath,
  type NewItemFolder,
  pathKey,
} from './paths.js';
import { type LinkView, memberLink, relationshipLink } from './sync/links.js';
import type { LinkRolenames } from './sync/reconcile.js';
import { noteWork } from './work.js';

/** The lists of a model, in the order of `Model`. */
export const LIST_NAMES = [
  'entities',
  'relationships',
  'subtypes',
  'subjectAreas',
  'layouts',
  'dictionaries',
] as const;

export type ListName = (typeof LIST_NAMES)[number];

/** One item of any list, as the model holds it. */
export type Item = DeepReadonly<ModelItem<unknown>>;

/** A list being worked on: a removed item leaves a hole, so positions stay. */
export type Cells = readonly (Item | undefined)[];

/** What stays the same while an editor lives (spec FR-01, FR-06). */
export interface EditorPlaces {
  readonly initial: InitialPaths;
  /** The comparison keys of the reserved paths. */
  readonly reservedKeys: ReadonlySet<string>;
  /** The dictionary folders of the model, as `dictionaryFolders` gives them. */
  readonly dictionaryFolders: readonly string[];
}

/** The `id` of an item's data, when it has one. */
function idOf(item: Item): string | undefined {
  const data = item.data;
  if (typeof data !== 'object' || data === null) return undefined;
  const id = (data as { id?: unknown }).id;
  return typeof id === 'string' ? id : undefined;
}

/** A plain array of the same entries, with its length noted as copied. */
function copyList<T>(list: readonly T[]): T[] {
  noteWork('copy', list.length);
  const out: T[] = [];
  for (const entry of list) out.push(entry);
  return out;
}

/** Whether `value` is an object that is not an array. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The layout data that belongs to no target: see `layoutArea`. */
const NO_AREA: unique symbol = Symbol('no area');

/**
 * The `subjectArea` of layout data as the validator reads it (an own data
 * property), `undefined` when it has none, or `NO_AREA` when the data is not
 * an object or the property is an accessor, so no getter is ever run.
 * Inherited properties are not own, so they count as none.
 */
function layoutArea(data: unknown): unknown {
  if (!isRecord(data)) return NO_AREA;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(data, 'subjectArea');
    if (descriptor === undefined) return undefined;
    return 'value' in descriptor ? descriptor.value : NO_AREA;
  } catch {
    return NO_AREA;
  }
}

/**
 * The own data property `key` of layout data, as the validator's `field`
 * reads it, or `undefined` when the data is not an object (an array
 * included: its keys other than the indexes are not written to the file),
 * so the cascades pass over such a layout as `layoutArea` does.
 */
function layoutField(data: unknown, key: string): unknown {
  return isRecord(data) ? ownValue(data, key) : undefined;
}

/**
 * Sets the own data property `key` of `record` to `value`, also when it is
 * an accessor (kept by `copyOwn`) or `__proto__`.
 */
export function setOwn(record: object, key: string, value: unknown): void {
  Object.defineProperty(record, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/**
 * A shallow copy of `record` that runs no getter and loses no own key: every
 * own key (string or symbol, enumerable or not, as the validator's `field`
 * reads a non-enumerable one too) keeps its enumerability; a data property
 * becomes writable and configurable, an accessor stays an accessor
 * (configurable, so the copy can drop or replace it). `{ ...record }` would
 * run an enumerable getter and drop every non-enumerable key.
 */
export function copyOwn(record: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Reflect.ownKeys(record)) {
    const descriptor = Reflect.getOwnPropertyDescriptor(record, key)!;
    Object.defineProperty(
      out,
      key,
      'value' in descriptor
        ? {
            value: descriptor.value,
            writable: true,
            enumerable: descriptor.enumerable,
            configurable: true,
          }
        : {
            get: descriptor.get,
            set: descriptor.set,
            enumerable: descriptor.enumerable,
            configurable: true,
          },
    );
  }
  return out;
}

/**
 * Whether `record` has no own string key: an enumerable one ends the look
 * at the first key; only a record with none looks for non-enumerable ones,
 * which `copyOwn` keeps and the validator reads.
 */
function isEmpty(record: object): boolean {
  for (const key in record) if (Object.hasOwn(record, key)) return false;
  return Object.getOwnPropertyNames(record).length === 0;
}

/** A copy of `value` when it is a record; anything else as it is. */
function copyRecord(value: unknown): unknown {
  return isRecord(value) ? { ...value } : value;
}

/**
 * The one copy of an item's data per list (Phase 5 review): the data object
 * and every object one level down that a handler changes in place. Entities:
 * `physical`, `attributes`, `keys` (an attribute or key a handler changes is
 * replaced by a new object, never changed in place); subject areas:
 * `entities`; layouts: `nodes` (the `edges` only when `removeEdges` first
 * writes them, so the F03 node changes copy as before); relationships:
 * `physical` and `cardinality`; subtypes: `members` and each member (F04
 * FR-06). A link record that is not an object is kept as it is: the editor
 * takes models whose items break the schema. Other lists: the data object.
 */
function copyData(list: ListName, data: unknown): unknown {
  switch (list) {
    case 'entities': {
      const entity = data as DeepReadonly<EntityData>;
      return {
        ...entity,
        ...(entity.physical === undefined
          ? {}
          : { physical: { ...entity.physical } }),
        attributes: copyList(entity.attributes),
        ...(entity.keys === undefined ? {} : { keys: copyList(entity.keys) }),
      };
    }
    case 'subjectAreas': {
      const area = data as DeepReadonly<SubjectAreaData>;
      return { ...area, entities: copyList(area.entities) };
    }
    case 'layouts': {
      // No getter of hand-made data runs and no own key is lost, also when
      // the data is an array: accessors are kept as they are.
      if (typeof data !== 'object' || data === null) {
        return { ...(data as object) };
      }
      const layout = copyOwn(data);
      const nodes = ownValue(data, 'nodes');
      if (!isRecord(nodes)) return layout;
      noteWork('copy', Object.keys(nodes).length);
      layout.nodes = copyOwn(nodes);
      return layout;
    }
    case 'relationships': {
      const made = { ...(data as object) } as Record<string, unknown>;
      if (Object.hasOwn(made, 'physical')) {
        made.physical = copyRecord(made.physical);
      }
      if (Object.hasOwn(made, 'cardinality')) {
        made.cardinality = copyRecord(made.cardinality);
      }
      return made;
    }
    case 'subtypes': {
      const made = { ...(data as object) } as Record<string, unknown>;
      const members = made.members;
      if (Array.isArray(members)) {
        noteWork('copy', members.length);
        const copied: unknown[] = [];
        for (const member of members) copied.push(copyRecord(member));
        made.members = copied;
      }
      return made;
    }
    default:
      return { ...(data as object) };
  }
}

/** Positions by id in one list. */
class IdIndex {
  private readonly positions = new Map<string, number[]>();

  constructor(cells: Cells) {
    noteWork('index-build', cells.length);
    for (let i = 0; i < cells.length; i += 1) {
      const item = cells[i];
      if (item) this.add(item, i);
    }
  }

  of(id: string): readonly number[] {
    return this.positions.get(id) ?? [];
  }

  add(item: Item, position: number): void {
    const id = idOf(item);
    if (id === undefined) return;
    const at = this.positions.get(id);
    if (at) at.push(position);
    else this.positions.set(id, [position]);
  }

  remove(item: Item, position: number): void {
    const id = idOf(item);
    const at = id === undefined ? undefined : this.positions.get(id);
    if (!at) return;
    // An id is shared by few items (more than one only in a model with R01).
    const kept: number[] = [];
    for (const p of at) if (p !== position) kept.push(p);
    if (kept.length > 0) this.positions.set(id!, kept);
    else this.positions.delete(id!);
  }
}

/** Where one dictionary entry is: its item's position and its index in the list of its kind. */
export interface DictionaryPlace {
  readonly item: number;
  readonly entry: number;
}

/** One indexed entry; its `entry` moves up when an earlier one leaves the list. */
interface DictionarySlot {
  readonly id: string;
  readonly item: number;
  entry: number;
}

/**
 * The targets of the dictionary commands of one kind (F05 FR-01, plan
 * decision 7): the entries that read (`readEntryId`) by id, across every
 * dictionary item, an item whose data or list is malformed holding none.
 * Built when first asked, its cells (every entry looked at) noted once as
 * `dictionary-target`; then kept up to date by the adds and removals,
 * which the list's own work (`copy`) already counts.
 */
class DictionaryTargets {
  private readonly byId = new Map<string, DictionarySlot[]>();
  /** By item position: one slot per index of the list, `undefined` for an entry that does not read. */
  private readonly slots = new Map<number, (DictionarySlot | undefined)[]>();

  constructor(
    private readonly kind: DictionaryKind,
    cells: Cells,
  ) {
    let looked = 0;
    for (let p = 0; p < cells.length; p += 1) {
      const item = cells[p];
      const list = item ? editableList(item.data, kind) : 'malformed';
      if (typeof list === 'string') continue;
      const slots = this.slotsOf(p);
      for (let e = 0; e < list.length; e += 1) {
        looked += 1;
        slots.push(this.put(p, e, list[e]));
      }
    }
    if (looked > 0) noteWork('dictionary-target', looked);
  }

  of(id: string): DictionaryPlace[] {
    const out: DictionaryPlace[] = [];
    for (const slot of this.byId.get(id) ?? []) {
      out.push({ item: slot.item, entry: slot.entry });
    }
    return out;
  }

  /** `entry`, just put at the end of the list of the item at `item`. */
  add(item: number, entry: unknown): void {
    const slots = this.slotsOf(item);
    slots.push(this.put(item, slots.length, entry));
  }

  /** The entry at `place` taken out: the later ones of its list move up. */
  remove(place: DictionaryPlace): void {
    const slots = this.slotsOf(place.item);
    const gone = slots[place.entry];
    for (let e = place.entry + 1; e < slots.length; e += 1) {
      const slot = slots[e];
      if (slot) slot.entry -= 1;
      slots[e - 1] = slot;
    }
    slots.length -= 1;
    if (!gone) return;
    const kept: DictionarySlot[] = [];
    // An id is shared by few entries (more than one only with R01).
    for (const slot of this.byId.get(gone.id)!)
      if (slot !== gone) kept.push(slot);
    if (kept.length > 0) this.byId.set(gone.id, kept);
    else this.byId.delete(gone.id);
  }

  private slotsOf(item: number): (DictionarySlot | undefined)[] {
    let slots = this.slots.get(item);
    if (!slots) {
      slots = [];
      this.slots.set(item, slots);
    }
    return slots;
  }

  private put(
    item: number,
    entry: number,
    value: unknown,
  ): DictionarySlot | undefined {
    const id = readEntryId(this.kind, value);
    if (id === undefined) return undefined;
    const slot: DictionarySlot = { id, item, entry };
    const at = this.byId.get(id);
    if (at) at.push(slot);
    else this.byId.set(id, [slot]);
    return slot;
  }
}

/** The new dictionary file of a model with none, or why it cannot be made (F05 FR-01). */
export type NewDictionaryFile =
  | { ok: true; file: string }
  | { ok: false; problem: 'no-folder' }
  | {
      ok: false;
      problem: 'other-kind' | 'model-folder';
      file: string;
      folder: string;
    };

/** The file of a new layout (F10 FR-02), or the dictionary folder that would hold it. */
export type NewLayoutFile =
  { ok: true; file: string } | { ok: false; file: string; folder: string };

/**
 * Where one link is: a relationship's position, or a subtype's position and
 * the member's index in its `members`; with the names it is indexed under.
 */
interface LinkEntry {
  readonly position: number;
  readonly member: number | undefined;
  readonly id: string;
  readonly parent: string | undefined;
  readonly child: string | undefined;
}

type LinkNames = Map<string, Map<string, LinkEntry>>;

/**
 * The links of the model by id, by parent and by child (F04 FR-10):
 * relationships and subtype members together, one entry per link. An entry
 * names where the link is, and the names it is indexed under. The fields
 * it reads otherwise (`kind`, `parentKey`, `scope`, `cardinality`) are read
 * as they are now, so those may be changed in place. The indexed fields
 * must never be changed in place: a relationship's `id`, `parent` and
 * `child`, a subtype's `supertype`, a member's `id` and `entity`. No command
 * changes them (F04 appendix A); a subtype or a member that gets other ones
 * goes through `replace`, `insertSubtypeMember` or `removeSubtypeMember`,
 * which index it again. A link is under its id, and under its parent
 * and its child where they are strings; a relationship or a member without
 * a string id is no link (nothing can name it), and a subtype whose
 * `members` is not a list has none.
 */
class LinkIndex {
  readonly byId: LinkNames = new Map();
  readonly byParent: LinkNames = new Map();
  readonly byChild: LinkNames = new Map();
  private readonly entries = new Map<string, LinkEntry>();
  /** By subtype position: the keys of its members' entries. */
  private readonly subtypes = new Map<number, string[]>();
  /** Off while the index is built, which reports its cells as `link-index`. */
  private updating = false;

  /** Builds the index from the cells of the two lists. */
  constructor(relationships: Cells, subtypes: Cells) {
    let cells = 0;
    for (let p = 0; p < relationships.length; p += 1) {
      cells += 1;
      const item = relationships[p];
      if (item) this.addRelationship(p, item.data);
    }
    for (let p = 0; p < subtypes.length; p += 1) {
      const item = subtypes[p];
      if (item) cells += this.addSubtype(p, item.data);
    }
    // Not with no cell: the F03 work-count tests count every call they get.
    if (cells > 0) noteWork('link-index', cells);
    this.updating = true;
  }

  addRelationship(position: number, data: unknown): void {
    this.note();
    const view = relationshipLink(data, position);
    if (view) this.put(`r${position}`, view);
  }

  removeRelationship(position: number): void {
    this.note();
    this.drop(`r${position}`);
  }

  /** Indexes the members of the subtype at `position`; gives the member cells looked at. */
  addSubtype(position: number, data: unknown): number {
    this.note();
    const members = field(data, 'members');
    if (!Array.isArray(members)) return 0;
    const keys: string[] = [];
    for (let i = 0; i < members.length; i += 1) {
      this.note();
      const view = memberLink(data, members[i], position, i);
      if (!view) continue;
      const key = `m${position}:${i}`;
      this.put(key, view);
      keys.push(key);
    }
    this.subtypes.set(position, keys);
    return members.length;
  }

  removeSubtype(position: number): void {
    this.note();
    for (const key of this.subtypes.get(position) ?? []) {
      this.note();
      this.drop(key);
    }
    this.subtypes.delete(position);
  }

  /** The number of links indexed. */
  get size(): number {
    return this.entries.size;
  }

  /** One cell of keeping the index up to date. */
  private note(): void {
    if (this.updating) noteWork('link-update', 1);
  }

  private put(key: string, view: LinkView): void {
    const entry: LinkEntry = {
      position: view.position,
      member: view.member,
      id: view.id,
      parent: view.parent,
      child: view.child,
    };
    this.entries.set(key, entry);
    putName(this.byId, view.id, key, entry);
    if (view.parent !== undefined) {
      putName(this.byParent, view.parent, key, entry);
    }
    if (view.child !== undefined) putName(this.byChild, view.child, key, entry);
  }

  private drop(key: string): void {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    dropName(this.byId, entry.id, key);
    if (entry.parent !== undefined) dropName(this.byParent, entry.parent, key);
    if (entry.child !== undefined) dropName(this.byChild, entry.child, key);
  }
}

function putName(
  names: LinkNames,
  name: string,
  key: string,
  entry: LinkEntry,
): void {
  let at = names.get(name);
  if (!at) {
    at = new Map();
    names.set(name, at);
  }
  at.set(key, entry);
}

function dropName(names: LinkNames, name: string, key: string): void {
  const at = names.get(name);
  if (!at) return;
  at.delete(key);
  if (at.size === 0) names.delete(name);
}

/** The lists inside an entity that commands change: its attributes and keys. */
export type Member = 'attributes' | 'keys';

/**
 * Whose lookup builds a member index: an F03 command (`index-build`), or
 * the F04 work of reconciling (`reconcile`) or of walking roots (`root`).
 */
export type MemberLookup = 'index-build' | 'reconcile' | 'root';

type MemberData = { readonly id: string };

/**
 * Positions by id among the attributes or keys of one entity. An entry that
 * is not a record with a string id is passed over: the editor takes models
 * whose items break the schema, and the links of F04 read entities that a
 * command does not name.
 */
function memberIndex(
  members: readonly MemberData[],
  kind: MemberLookup,
): Map<string, number[]> {
  // F04 lookups report under their own kind (plan decision 3), and a link
  // kind never with no cell; the F03 kind keeps reporting as it did.
  if (kind === 'index-build') noteWork('index-build', members.length);
  else if (members.length > 0) noteWork(kind, members.length);
  const positions = new Map<string, number[]>();
  for (let i = 0; i < members.length; i += 1) {
    const id = field(members[i], 'id');
    if (typeof id !== 'string') continue;
    const at = positions.get(id);
    if (at) at.push(i);
    else positions.set(id, [i]);
  }
  return positions;
}

/**
 * The attribute ids of a key entry; `undefined` when it is not a record
 * with an `attributes` list (the editor takes models whose keys break the
 * schema; such an entry is passed over and left in place).
 */
function keyIds(key: unknown): readonly string[] | undefined {
  const held = field(key, 'attributes');
  return Array.isArray(held) ? (held as readonly string[]) : undefined;
}

/** A new attribute or key object a handler may change in place. */
function copyMember(member: Member, data: MemberData): MemberData {
  if (member === 'attributes') {
    const attribute = data as DeepReadonly<AttributeData>;
    const made: DeepReadonly<AttributeData> =
      attribute.physical === undefined
        ? { ...attribute }
        : { ...attribute, physical: { ...attribute.physical } };
    return made;
  }
  const key = data as DeepReadonly<KeyData>;
  const made: DeepReadonly<KeyData> = {
    ...key,
    attributes: copyList(key.attributes),
    ...(key.physical === undefined ? {} : { physical: { ...key.physical } }),
  };
  return made;
}

/**
 * A relationship as at the start of the sub-command (F04 FR-03 "시작
 * 상태"): its id, kind and ends, as read (the item may break the schema).
 */
export interface RelationshipStart {
  readonly id: unknown;
  readonly kind: unknown;
  readonly parent: unknown;
  readonly child: unknown;
}

/** A subtype as at the start of the sub-command: its members are its links. */
export interface SubtypeStart {
  readonly id: unknown;
  readonly supertype: unknown;
  /** The member records, in order; members that are not records left out. */
  readonly members: readonly {
    readonly id: unknown;
    readonly entity: unknown;
  }[];
}

/**
 * An attribute as at the start of the sub-command (F04 FR-03): its sources,
 * its name fields (`name`, `term`, `physical.name`), its type fields
 * (`domain`, `type`, `physical.types`), and whether a primary key held it.
 * Values are as read; a field the attribute did not have is `undefined`.
 */
export interface AttributeStart {
  readonly migratedFrom: unknown;
  readonly name: unknown;
  readonly term: unknown;
  readonly physicalName: unknown;
  readonly domain: unknown;
  readonly type: unknown;
  readonly physicalTypes: unknown;
  readonly inPrimaryKey: boolean;
}

/** The start facts of one attribute, without its primary key membership. */
export type AttributeFields = Omit<AttributeStart, 'inPrimaryKey'>;

/** What one sub-command recorded of an entity before first changing it. */
interface EntityStart {
  /** Made by this sub-command: it was not there at the start. */
  added?: boolean;
  /** Removed by this sub-command: the item as it was then. */
  removed?: Item;
  /** By id: the attribute before its first change; `null`, added. */
  readonly attributes: Map<string, AttributeFields | null>;
  /**
   * By the key object now in (or taken out of) its keys: the key before
   * its first change; `null`, added.
   */
  readonly keys: Map<unknown, KeyStart | null>;
  /** The ids its primary keys held at the start, once asked. */
  primary?: ReadonlySet<string>;
}

/**
 * A key as at the start. Its `attributes` list is kept, not copied: the
 * working state replaces a key's list and never changes it in place.
 */
interface KeyStart {
  readonly kind: unknown;
  readonly attributes: unknown;
}

const field = (record: unknown, key: string): unknown =>
  isRecord(record) && Object.hasOwn(record, key) ? record[key] : undefined;

/** The start facts of a relationship's data. */
function relationshipStart(data: unknown): RelationshipStart {
  return {
    id: field(data, 'id'),
    kind: field(data, 'kind'),
    parent: field(data, 'parent'),
    child: field(data, 'child'),
  };
}

/**
 * The start facts of a subtype's data. Its members are copied, and the copy
 * reported: an owned subtype's members are changed in place.
 */
function subtypeStart(data: unknown): SubtypeStart {
  const members: { id: unknown; entity: unknown }[] = [];
  const list = field(data, 'members');
  if (Array.isArray(list)) {
    noteWork('copy', list.length);
    for (const member of list) {
      if (isRecord(member)) {
        members.push({
          id: field(member, 'id'),
          entity: field(member, 'entity'),
        });
      }
    }
  }
  return {
    id: field(data, 'id'),
    supertype: field(data, 'supertype'),
    members,
  };
}

/**
 * The start facts of an attribute, in a few cells whatever its size. The
 * values are kept, not copied: a handler replaces a field's value (the
 * sources list included) and never changes it in place. `physical.name` and
 * `physical.types` are read out, since `physical` of an owned attribute is
 * changed in place.
 */
function attributeFields(attribute: unknown): AttributeFields {
  const physical = field(attribute, 'physical');
  return {
    migratedFrom: field(attribute, 'migratedFrom'),
    name: field(attribute, 'name'),
    term: field(attribute, 'term'),
    physicalName: field(physical, 'name'),
    domain: field(attribute, 'domain'),
    type: field(attribute, 'type'),
    physicalTypes: field(physical, 'types'),
  };
}

const keyStart = (key: unknown): KeyStart => ({
  kind: field(key, 'kind'),
  attributes: field(key, 'attributes'),
});

/** Puts the ids of `key` in `ids` when it is a primary key. */
function addPrimary(ids: Set<string>, key: KeyStart): void {
  if (key.kind !== 'primary' || !Array.isArray(key.attributes)) return;
  noteWork('scan', key.attributes.length);
  for (const id of key.attributes) if (typeof id === 'string') ids.add(id);
}

const NO_IDS: ReadonlySet<string> = new Set();

/** A subject area's data being changed, with the ids it holds. */
interface OwnedArea {
  data: SubjectAreaData;
  members: Set<string>;
}

/**
 * The state one `execute` works on: the model it started from and the
 * changes made since, applied in place to copies this state owns. Every
 * change to a list or an index goes through here and reports its work to
 * `noteWork` (plan decision 9): a list is copied once, when first changed;
 * an index is built once, when first asked; then each change costs a few
 * cells. Nothing here is shared with the start model or kept after the call.
 */
export class Working {
  private readonly lists = new Map<ListName, (Item | undefined)[]>();
  /** Items made by this state, whose data may be changed in place. */
  private readonly owned = new Set<Item>();
  private readonly indexes = new Map<ListName, IdIndex>();
  private keyCounts: Map<string, number> | undefined;
  private readonly areas = new Map<Item, OwnedArea>();
  /** By entity position, then member: positions by id; dropped when stale. */
  private readonly memberIndexes = new Map<
    number,
    Map<Member, Map<string, number[]>>
  >();
  /** Attributes and keys made by this state, which it may change in place. */
  private readonly ownedMembers = new Set<object>();
  /** Layout `edges` records made by this state, which it may change in place. */
  private readonly ownedEdges = new Set<object>();
  /** By namespace: the suffix memory of generated ids (spec FR-05). */
  private readonly suffixMemories = new Map<string, SuffixMemory>();
  /**
   * The start facts of the sub-command (F04 FR-03), kept only for what it
   * changed: by position, a relationship or subtype before its first change
   * (`null`, added), and what each changed entity was before.
   */
  private readonly startLinks = new Map<
    'relationships' | 'subtypes',
    Map<number, RelationshipStart | SubtypeStart | null>
  >();
  private readonly startEntities = new Map<number, EntityStart>();
  /** The links by id, parent and child; built when first asked (F04 FR-10). */
  private links: LinkIndex | undefined;
  /** Moves with every change that may change a root answer (`generation`). */
  private version = 0;
  /** The entities the sub-command marked to reconcile (F04 FR-04), in order, once each. */
  private readonly marked: string[] = [];
  private readonly markedSet = new Set<string>();
  /** The rolenames the sub-command gave: inputs of its phase only (F04 FR-05). */
  private readonly given: LinkRolenames[] = [];
  /** By entity position: attributes added less those removed in the sub-command (the guard of FR-04). */
  private readonly attributeDeltas = new Map<number, number>();
  /** The targets of the dictionary commands by kind; each built when first asked (F05). */
  private readonly dictionaryTargets = new Map<
    DictionaryKind,
    DictionaryTargets
  >();
  /** The lists of dictionary data this state made, which it may change in place. */
  private readonly ownedDictionaryLists = new Set<unknown>();

  constructor(
    readonly start: ReadonlyModel,
    private readonly places: EditorPlaces,
  ) {}

  /**
   * Starts a sub-command: forgets the start facts of the one before. What
   * is not recorded is as it is now (F04 FR-03 "시작 상태"), so no copy of
   * the model is made.
   */
  beginSubCommand(): void {
    this.startLinks.clear();
    this.startEntities.clear();
    this.marked.length = 0;
    this.markedSet.clear();
    this.given.length = 0;
    this.attributeDeltas.clear();
  }

  /** Marks the entity `entity` (its id) to be reconciled by the phase of this sub-command. */
  mark(entity: string): void {
    if (this.markedSet.has(entity)) return;
    this.markedSet.add(entity);
    this.marked.push(entity);
  }

  /** The entities marked in this sub-command, in the order first marked. */
  marks(): readonly string[] {
    return this.marked;
  }

  /** Gives the phase of this sub-command the rolenames of one link (F04 FR-05). */
  giveRolenames(rolenames: LinkRolenames): void {
    this.given.push(rolenames);
  }

  /** The rolenames given in this sub-command. */
  rolenames(): readonly LinkRolenames[] {
    return this.given;
  }

  /**
   * The number of attributes the entity at `entity` had at the start of the
   * sub-command (the guard of F04 FR-04): those now less those the
   * sub-command added and plus those it removed; none for one it added.
   */
  attributesAtStartOf(entity: number): number {
    if (this.startEntities.get(entity)?.added) return 0;
    const list = field(this.cells('entities')[entity]?.data, 'attributes');
    const now = Array.isArray(list) ? list.length : 0;
    return now - (this.attributeDeltas.get(entity) ?? 0);
  }

  /** Counts `by` more attributes added than removed in the entity at `entity`. */
  private shiftAttributes(entity: number, by: number): void {
    if (by !== 0) {
      this.attributeDeltas.set(
        entity,
        (this.attributeDeltas.get(entity) ?? 0) + by,
      );
    }
  }

  /** The suffix memory of the attribute ids of the entity at `entity` in this `execute`. */
  attributeSuffixes(entity: number): SuffixMemory {
    return this.suffixes(`attributes ${entity}`);
  }

  /**
   * The start records of the links of `list` this sub-command changed, by
   * position: what each was before its first change; `null`, added.
   */
  linkStarts(
    list: 'relationships' | 'subtypes',
  ): ReadonlyMap<number, RelationshipStart | SubtypeStart | null> {
    return this.startLinksOf(list);
  }

  /**
   * Puts a reconcile's `attributes` and `keys` in the entity at `entity`
   * (F04 FR-03): records the start facts of every attribute and key it
   * replaces, adds or removes first, and drops the entity's member indexes.
   * The root answers move on (`generation`) only when `sourcesChanged`: a
   * root reads the sources and which attributes there are, not the values.
   * The new attributes and keys are not handed out to change in place: a
   * handler that changes one later copies it first.
   */
  putReconciled(
    entity: number,
    attributes: readonly unknown[],
    keys: unknown,
    sourcesChanged: boolean,
  ): void {
    const cells = this.writable('entities');
    const item = cells[entity]!;
    const record = this.entityStart(entity);
    const oldAttributes = field(item.data, 'attributes');
    const old: readonly unknown[] = Array.isArray(oldAttributes)
      ? oldAttributes
      : [];
    const oldKeys = field(item.data, 'keys');
    if (!record.added) {
      const kept = new Set<unknown>(attributes);
      const ids = new Set<unknown>();
      for (const one of old) {
        noteWork('reconcile', 1);
        ids.add(field(one, 'id'));
        if (!kept.has(one))
          this.noteMember(
            entity,
            'attributes',
            one as MemberData,
            one as MemberData,
          );
      }
      const was = new Set<unknown>(old);
      for (const one of attributes) {
        noteWork('reconcile', 1);
        const id = field(one, 'id');
        if (was.has(one) || typeof id !== 'string') continue;
        if (!record.attributes.has(id)) {
          record.attributes.set(
            id,
            ids.has(id) ? attributeFields(this.attributeWithId(old, id)) : null,
          );
        }
      }
      const keptKeys = new Set<unknown>(Array.isArray(keys) ? keys : []);
      const oldList: readonly unknown[] = Array.isArray(oldKeys) ? oldKeys : [];
      for (const key of oldList) {
        noteWork('reconcile', 1);
        if (!keptKeys.has(key) && !record.keys.has(key))
          record.keys.set(key, keyStart(key));
      }
      const wasKey = new Set<unknown>(oldList);
      for (const key of keptKeys) {
        noteWork('reconcile', 1);
        if (!wasKey.has(key) && !record.keys.has(key))
          record.keys.set(key, null);
      }
    }
    this.shiftAttributes(entity, attributes.length - old.length);
    let data: Record<string, unknown>;
    if (this.owned.has(item)) {
      data = item.data as Record<string, unknown>;
    } else {
      data = copyRecord(item.data) as Record<string, unknown>;
      const physical = field(data, 'physical');
      if (isRecord(physical)) data.physical = { ...physical };
      const made: Item = {
        file: item.file,
        data: data as DeepReadonly<unknown>,
      };
      noteWork('reconcile', 1);
      cells[entity] = made;
      this.owned.add(made);
    }
    const list: unknown[] = [];
    for (const one of attributes) list.push(one);
    data.attributes = list;
    if (keys === undefined) delete data.keys;
    else if (Array.isArray(keys)) {
      const copied: unknown[] = [];
      for (const key of keys) copied.push(key);
      data.keys = copied;
    } else data.keys = keys;
    this.staleMembers(entity, 'attributes');
    this.staleMembers(entity, 'keys');
    if (sourcesChanged) this.version += 1;
  }

  /** The first attribute of `list` with the id `id`. */
  private attributeWithId(list: readonly unknown[], id: string): unknown {
    for (const one of list) if (field(one, 'id') === id) return one;
    return undefined;
  }

  /** The relationship at `position` as at the start of the sub-command; `undefined`, none. */
  relationshipAtStart(position: number): RelationshipStart | undefined {
    const recorded = this.startLinks.get('relationships');
    if (recorded?.has(position)) {
      return (recorded.get(position) as RelationshipStart | null) ?? undefined;
    }
    const item = this.cells('relationships')[position];
    return item ? relationshipStart(item.data) : undefined;
  }

  /** The subtype at `position` as at the start of the sub-command; `undefined`, none. */
  subtypeAtStart(position: number): SubtypeStart | undefined {
    const recorded = this.startLinks.get('subtypes');
    if (recorded?.has(position)) {
      return (recorded.get(position) as SubtypeStart | null) ?? undefined;
    }
    const item = this.cells('subtypes')[position];
    return item ? subtypeStart(item.data) : undefined;
  }

  /**
   * The attribute `id` of the entity at `entity` as at the start of the
   * sub-command; `undefined` when the entity or the attribute was not there.
   * With several attributes of that id, the first one changed, else the
   * first in the list.
   */
  attributeAtStart(entity: number, id: string): AttributeStart | undefined {
    const fields = this.attributeFieldsAtStart(entity, id);
    if (!fields) return undefined;
    return { ...fields, inPrimaryKey: this.primaryAtStart(entity).has(id) };
  }

  /** `attributeAtStart` without the primary key membership, which takes a scan of the keys. */
  attributeFieldsAtStart(
    entity: number,
    id: string,
  ): AttributeFields | undefined {
    const record = this.startEntities.get(entity);
    if (record?.added) return undefined;
    let fields: AttributeFields | undefined;
    if (record?.attributes.has(id)) {
      fields = record.attributes.get(id) ?? undefined;
    } else if (record?.removed) {
      const list = field(record.removed.data, 'attributes');
      if (Array.isArray(list)) {
        noteWork('scan', list.length);
        for (let p = 0; p < list.length && !fields; p += 1) {
          if (field(list[p], 'id') === id) fields = attributeFields(list[p]);
        }
      }
    } else if (this.cells('entities')[entity]) {
      const at = this.lookup(entity, 'attributes', id, 'reconcile')[0];
      if (at !== undefined) {
        fields = attributeFields(this.members(entity, 'attributes')[at]);
      }
    }
    return fields;
  }

  /** The ids the primary keys of the entity at `entity` held at the start of the sub-command. */
  primaryAtStart(entity: number): ReadonlySet<string> {
    const record = this.startEntities.get(entity);
    if (record?.added) return NO_IDS;
    if (record?.primary) return record.primary;
    const item = record?.removed ?? this.cells('entities')[entity];
    if (!item) return NO_IDS;
    const ids = new Set<string>();
    const seen = new Set<unknown>();
    const keys = field(item.data, 'keys');
    if (Array.isArray(keys)) {
      noteWork('scan', keys.length);
      for (const key of keys) {
        seen.add(key);
        const before = record?.keys.get(key);
        if (before !== null) addPrimary(ids, before ?? keyStart(key));
      }
    }
    // Keys changed and then taken out, in the order they were first changed.
    if (record) {
      noteWork('scan', record.keys.size);
      for (const [key, before] of record.keys) {
        if (before && !seen.has(key)) addPrimary(ids, before);
      }
    }
    this.entityStart(entity).primary = ids;
    return ids;
  }

  /**
   * A number that moves whenever an entity, a relationship or a subtype is
   * added, removed, replaced or handed out to change in place (attributes,
   * keys and sources are changed through their entity): what the root walk
   * reads (Phase 2 review N2). `Roots` drops its answers when it moved.
   */
  generation(): number {
    return this.version;
  }

  /** The items of `list` now; holes where items were removed. */
  cells(list: ListName): Cells {
    return this.lists.get(list) ?? (this.start[list] as Cells);
  }

  /** The lists this state changed. */
  changedLists(): ReadonlyMap<ListName, Cells> {
    return this.lists;
  }

  /** Whether this state made `item` (it is not one of the start model's). */
  isOwned(item: Item): boolean {
    return this.owned.has(item);
  }

  item<T>(list: ListName, position: number): DeepReadonly<ModelItem<T>> {
    return this.cells(list)[position] as DeepReadonly<ModelItem<T>>;
  }

  /** The positions of the items of `list` with this id. */
  positions(
    list: 'entities' | 'subjectAreas' | 'relationships' | 'subtypes',
    id: string,
  ): readonly number[] {
    let index = this.indexes.get(list);
    if (!index) {
      index = new IdIndex(this.cells(list));
      this.indexes.set(list, index);
    }
    return index.of(id);
  }

  /** The links with this id: relationships and subtype members together, in no set order. */
  linksWithId(id: string): readonly LinkView[] {
    return this.linkViews(this.linkIndex().byId.get(id));
  }

  /** The links whose parent is `entity` (the entity's id), in no set order. */
  linksFrom(entity: string): readonly LinkView[] {
    return this.linkViews(this.linkIndex().byParent.get(entity));
  }

  /** The links whose child is `entity` (the entity's id), in no set order. */
  linksInto(entity: string): readonly LinkView[] {
    return this.linkViews(this.linkIndex().byChild.get(entity));
  }

  /**
   * The one attribute with this id of the entity at `entity`, as it is now;
   * `undefined` when it has none or more than one, or there is no entity.
   */
  onlyAttribute(
    entity: number,
    id: string,
    kind: 'reconcile' | 'root' = 'reconcile',
  ): unknown {
    if (!this.cells('entities')[entity]) return undefined;
    const at = this.lookup(entity, 'attributes', id, kind);
    return at.length === 1
      ? this.members(entity, 'attributes')[at[0]!]
      : undefined;
  }

  /**
   * Puts `item` (a new item this state now owns) in place of the link item
   * at `position` of `list`, keeping the id index, the path counts and the
   * link index in step.
   */
  replace(
    list: 'relationships' | 'subtypes',
    position: number,
    item: Item,
  ): void {
    this.changes(list);
    const cells = this.writable(list);
    const old = cells[position]!;
    this.noteItem(list, position);
    noteWork('copy', 1);
    cells[position] = item;
    this.owned.add(item);
    const ids = this.indexes.get(list);
    ids?.remove(old, position);
    ids?.add(item, position);
    this.countPath(old.file, -1);
    this.countPath(item.file, 1);
    if (this.links) {
      if (list === 'relationships') {
        this.links.removeRelationship(position);
        this.links.addRelationship(position, item.data);
      } else {
        this.links.removeSubtype(position);
        this.links.addSubtype(position, item.data);
      }
    }
  }

  /**
   * Puts `member` (a new record this state now owns) among the members of
   * the subtype at `position`: before the one at `before`, or at the end.
   * Makes the list when the subtype has none.
   */
  insertSubtypeMember(position: number, member: object, before?: number): void {
    const members = this.ownSubtypeMembers(position);
    if (before === undefined) {
      noteWork('copy', 1);
      members.push(member);
    } else {
      noteWork('copy', members.length - before + 1);
      members.splice(before, 0, member);
    }
    this.reindexSubtype(position);
  }

  /** Takes the member at `index` out of the subtype at `position`. */
  removeSubtypeMember(position: number, index: number): void {
    const members = this.ownSubtypeMembers(position);
    noteWork('copy', members.length - index);
    members.splice(index, 1);
    this.reindexSubtype(position);
  }

  /** The id namespace of entities, with the files new entities get. */
  entitySpace(): Extract<IdSpace, { kind: 'entity' }> {
    return {
      kind: 'entity',
      hasId: (id) => this.positions('entities', id).length > 0,
      physicalsOf: (id) => {
        const physicals: (Physical | undefined)[] = [];
        for (const p of this.positions('entities', id)) {
          physicals.push(this.item<EntityData>('entities', p).data.physical);
        }
        return physicals;
      },
      files: this.files('entities'),
      suffixes: this.suffixes('entities'),
    };
  }

  /** The id namespace of subject areas, with the files new ones get. */
  subjectAreaSpace(): Extract<IdSpace, { kind: 'subject area' }> {
    return {
      kind: 'subject area',
      hasId: (id) => this.positions('subjectAreas', id).length > 0,
      files: this.files('subject-areas'),
      suffixes: this.suffixes('subjectAreas'),
    };
  }

  /**
   * The id namespace of relationships and subtype members (F04 FR-01), with
   * the files new relationships get: what `relationshipId` asks about.
   */
  relationshipSpace(): Extract<IdSpace, { kind: 'relationship' }> {
    return {
      kind: 'relationship',
      hasId: (id) => this.linksWithId(id).length > 0,
      files: this.files('relationships'),
      suffixes: this.suffixes('links'),
    };
  }

  /** The same namespace for a member id: no file, so reason 1 only (F04 FR-01). */
  memberIdSpace(): Extract<IdSpace, { kind: 'member' }> {
    return {
      kind: 'member',
      hasId: (id) => this.linksWithId(id).length > 0,
      suffixes: this.suffixes('links'),
    };
  }

  /** The id namespace of subtypes, with the files new ones get (F04 FR-01). */
  subtypeSpace(): Extract<IdSpace, { kind: 'subtype' }> {
    return {
      kind: 'subtype',
      hasId: (id) => this.positions('subtypes', id).length > 0,
      files: this.files('subtypes'),
      suffixes: this.suffixes('subtypes'),
    };
  }

  /**
   * The id namespace of one kind of dictionary entry, across every
   * dictionary item (F05 FR-01): no file, so reason 1 only.
   */
  dictionarySpace(
    kind: DictionaryKind,
  ): Extract<IdSpace, { kind: DictionaryKind }> {
    return {
      kind,
      hasId: (id) => this.dictionaryPositions(kind, id).length > 0,
      suffixes: this.suffixes(`dictionary ${kind}`),
    };
  }

  /** Where the entries of `kind` with this id are, among those that read (F05 FR-03). */
  dictionaryPositions(kind: DictionaryKind, id: string): DictionaryPlace[] {
    return this.targetsOf(kind).of(id);
  }

  /** The entry of `kind` at `place`, as it is now. */
  dictionaryEntry(kind: DictionaryKind, place: DictionaryPlace): unknown {
    const data = this.cells('dictionaries')[place.item]!.data;
    return (editableList(data, kind) as readonly unknown[])[place.entry];
  }

  /** The number of dictionary items now. */
  dictionaryCount(): number {
    let count = 0;
    for (const item of this.cells('dictionaries')) if (item) count += 1;
    return count;
  }

  /** The position of the dictionary item whose `file` is exactly `file`. */
  dictionaryWithFile(file: string): number | undefined {
    const cells = this.cells('dictionaries');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      if (cells[p]?.file === file) return p;
    }
    return undefined;
  }

  /**
   * The position of the first dictionary item, in model order, whose data
   * has the list of `kind` as an own key holding an array (empty or not).
   */
  firstDictionaryWith(kind: DictionaryKind): number | undefined {
    const cells = this.cells('dictionaries');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      const item = cells[p];
      if (item && Array.isArray(editableList(item.data, kind))) return p;
    }
    return undefined;
  }

  /**
   * Whether a command can put an entry of `kind` in the dictionary item at
   * `item`: its data is an object and its list of that kind is an array or
   * absent (F05 FR-09). Owns nothing: a malformed item is refused before it
   * is copied, so the model stays the very same.
   */
  isEditableDictionary(item: number, kind: DictionaryKind): boolean {
    const cell = this.cells('dictionaries')[item];
    return cell !== undefined && editableList(cell.data, kind) !== 'malformed';
  }

  /**
   * The file of a new dictionary item, asked only when the model has none
   * (F05 FR-01): in the first dictionary folder, `standard.yaml` or the
   * first free `standard_<n>.yaml` (a path in use or reserved, or one an
   * initial path differs from only by key, is not free); or why there is
   * none: no dictionary folder, or a file that would not load back as a
   * dictionary.
   */
  newDictionaryFile(): NewDictionaryFile {
    const folder = this.places.dictionaryFolders[0];
    if (folder === undefined) return { ok: false, problem: 'no-folder' };
    const file = newDictionaryPath(
      folder,
      (path) =>
        this.isUsedKey(pathKey(path)) ||
        this.places.initial.otherCase(path) !== undefined,
    );
    const problem = dictionaryFileProblem(this.start.dir, folder, file);
    return problem ? { ok: false, file, ...problem } : { ok: true, file };
  }

  /** A new dictionary item at `file` with no entry (`{}`), at the end of the list. */
  addDictionaryItem(file: string): void {
    this.append('dictionaries', { file, data: {} });
  }

  /** `entry`, a new object this state now holds, at the end of the list of `kind` of the item at `item`. */
  addDictionaryEntry(item: number, kind: DictionaryKind, entry: object): void {
    const list = this.ownDictionaryList(item, kind);
    noteWork('copy', 1);
    list.push(entry);
    this.dictionaryTargets.get(kind)?.add(item, entry);
  }

  /** `entry`, a new object with the same id, in place of the entry of `kind` at `place`. */
  replaceDictionaryEntry(
    kind: DictionaryKind,
    place: DictionaryPlace,
    entry: object,
  ): void {
    const list = this.ownDictionaryList(place.item, kind);
    noteWork('copy', 1);
    list[place.entry] = entry;
  }

  /**
   * Takes the entry of `kind` at `place` out of its list; the list key goes
   * with its last entry (F05 FR-01). The dictionary item stays, `{}` or not.
   */
  removeDictionaryEntry(kind: DictionaryKind, place: DictionaryPlace): void {
    // Built before the list changes, should it not be yet.
    const targets = this.targetsOf(kind);
    const list = this.ownDictionaryList(place.item, kind);
    noteWork('copy', list.length - place.entry);
    list.splice(place.entry, 1);
    targets.remove(place);
    if (list.length === 0) {
      const data = this.own<Record<string, unknown>>(
        'dictionaries',
        place.item,
      );
      delete data[listKeyOf(kind)];
      this.ownedDictionaryLists.delete(list);
    }
  }

  /** The id namespace of the attributes or keys of the entity at `entity`. */
  memberSpace(
    entity: number,
    member: Member,
    entityId: string,
  ): Extract<IdSpace, { kind: 'attribute' | 'key' }> {
    return {
      kind: member === 'attributes' ? 'attribute' : 'key',
      entity: entityId,
      hasId: (id) => this.memberPositions(entity, member, id).length > 0,
      // By position: an entity made again in the batch is another namespace.
      suffixes: this.suffixes(`${member} ${entity}`),
    };
  }

  /** The positions of the attributes or keys with this id in the entity at `entity`. */
  memberPositions(
    entity: number,
    member: Member,
    id: string,
  ): readonly number[] {
    return this.lookup(entity, member, id, 'index-build');
  }

  /** `memberPositions`, the index built (when it must be) reported as `kind`. */
  private lookup(
    entity: number,
    member: Member,
    id: string,
    kind: MemberLookup,
  ): readonly number[] {
    let byMember = this.memberIndexes.get(entity);
    if (!byMember) {
      byMember = new Map();
      this.memberIndexes.set(entity, byMember);
    }
    let index = byMember.get(member);
    if (!index) {
      index = memberIndex(this.members(entity, member), kind);
      byMember.set(member, index);
    }
    return index.get(id) ?? [];
  }

  /**
   * Puts `value` (a new object this state now owns) among the members of the
   * entity at `entity`: before the one at `before`, or at the end. Makes
   * `keys` when the entity has none.
   */
  insertMember(
    entity: number,
    member: Member,
    value: MemberData,
    before?: number,
  ): void {
    const list = this.ownMembers(entity, member);
    if (member === 'attributes') {
      this.noteAddedAttribute(entity, value.id);
      this.shiftAttributes(entity, 1);
    } else this.noteAddedKey(entity, value);
    this.ownedMembers.add(value);
    if (before === undefined) {
      noteWork('copy', 1);
      list.push(value);
      const index = this.memberIndexes.get(entity)?.get(member);
      const at = index?.get(value.id);
      if (at) at.push(list.length - 1);
      else index?.set(value.id, [list.length - 1]);
      return;
    }
    noteWork('copy', list.length - before + 1);
    list.splice(before, 0, value);
    this.staleMembers(entity, member);
  }

  /** Takes the member at `position` out of the entity at `entity`. */
  removeMember(entity: number, member: Member, position: number): void {
    const list = this.ownMembers(entity, member);
    this.noteMember(entity, member, list[position]!, list[position]!);
    if (member === 'attributes') this.shiftAttributes(entity, -1);
    noteWork('copy', list.length - position);
    list.splice(position, 1);
    this.staleMembers(entity, member);
  }

  /** Moves the member at `from` before the one at `before`, or to the end. */
  moveMember(
    entity: number,
    member: Member,
    from: number,
    before?: number,
  ): void {
    const list = this.ownMembers(entity, member);
    noteWork('copy', list.length);
    const [moved] = list.splice(from, 1);
    let to = before ?? list.length + 1;
    if (to > from) to -= 1;
    list.splice(to, 0, moved!);
    this.staleMembers(entity, member);
  }

  /**
   * The member at `position` of the entity at `entity`, to change in place:
   * the first time replaced by a new object this state owns.
   */
  ownMember<T>(entity: number, member: Member, position: number): T {
    const list = this.ownMembers(entity, member);
    const value = list[position]!;
    if (this.ownedMembers.has(value)) {
      this.noteMember(entity, member, value, value);
      return value as T;
    }
    const made = copyMember(member, value);
    noteWork('copy', 1);
    list[position] = made;
    this.ownedMembers.add(made);
    this.noteMember(entity, member, made, value);
    return made as T;
  }

  /**
   * Takes the attribute `attribute` out of the keys of the entity at
   * `entity`; a key it leaves with no attribute goes, and `keys` with the
   * last one (spec FR-07).
   */
  removeFromKeys(entity: number, attribute: string): void {
    const keys = this.members(
      entity,
      'keys',
    ) as readonly DeepReadonly<KeyData>[];
    noteWork('scan', keys.length);
    // The first key that holds it; with none, nothing is owned or changed.
    let first = -1;
    for (let p = 0; p < keys.length && first < 0; p += 1) {
      const held = keyIds(keys[p]);
      if (!held) continue;
      noteWork('scan', held.length);
      if (held.includes(attribute)) first = p;
    }
    if (first < 0) return;
    // One pass from there: each key that holds it loses it, and the keys
    // left with an attribute close up behind, so the list is moved once
    // however many keys go (Codex review: one splice per key was n²).
    const list = this.ownMembers(entity, 'keys') as KeyData[];
    let kept = first;
    for (let p = first; p < list.length; p += 1) {
      const held = keyIds(list[p]);
      if (held && p > first) noteWork('scan', held.length);
      // A key entry that is not a record with a list stays where it is.
      if (!held || !held.includes(attribute)) {
        list[kept++] = list[p]!;
        continue;
      }
      const key = this.ownMember<KeyData>(entity, 'keys', p);
      // A new list, not the old one closed up: the start facts keep a
      // key's list as it was (`KeyStart`).
      const left: string[] = [];
      for (const id of key.attributes) if (id !== attribute) left.push(id);
      key.attributes = left;
      if (left.length > 0) list[kept++] = key;
    }
    if (kept === list.length) return;
    noteWork('copy', list.length - first);
    list.length = kept;
    this.staleMembers(entity, 'keys');
    this.dropEmptyKeys(entity);
  }

  /** Removes `keys` from the entity at `entity` when a command emptied it. */
  dropEmptyKeys(entity: number): void {
    const data = this.own<EntityData>('entities', entity);
    if (data.keys && data.keys.length === 0) delete data.keys;
  }

  /** The data of the subject area at `position`, to change in place. */
  ownSubjectArea(position: number): SubjectAreaData {
    return this.ownArea(position).data;
  }

  /** Takes `ids` out of the subject area at `position`; ids it lacks are ignored. */
  removeFromArea(position: number, ids: readonly string[]): void {
    const area = this.ownArea(position);
    const gone = new Set<string>();
    for (const id of ids) if (area.members.delete(id)) gone.add(id);
    if (gone.size === 0) return;
    const list = area.data.entities;
    noteWork('scan', list.length);
    let kept = 0;
    for (const id of list) if (!gone.has(id)) list[kept++] = id;
    list.length = kept;
  }

  /**
   * Takes the nodes of `ids` out of every layout of the subject area `area`:
   * one own-property probe per id and layout of the area, so the work is
   * the ids times those layouts, whatever their node counts (Codex
   * re-check: walking each layout's nodes cost 4000 for one id).
   */
  removeAreaNodes(area: string, ids: readonly string[]): void {
    const cells = this.cells('layouts');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      const data = cells[p]?.data;
      if (layoutArea(data) !== area) continue;
      const nodes = layoutField(data, 'nodes');
      // A layout whose nodes break the schema is kept as it is (as removeNodes does).
      if (!isRecord(nodes)) continue;
      noteWork('scan', ids.length);
      let holds = false;
      for (const id of ids) if (Object.hasOwn(nodes, id)) holds = true;
      if (!holds) continue;
      const owned = this.own<LayoutData>('layouts', p);
      for (const id of ids) delete owned.nodes[id];
    }
  }

  /**
   * Takes the edges of `ids` out of every layout (F04 FR-06): one
   * own-property probe per id and layout with edges, so the work is the ids
   * times those layouts, whatever their edge counts. A layout's `edges` is
   * copied the first time this state writes it, and goes when emptied, as
   * the F03 cascade leaves no empty list behind. Edges that are not an
   * object are left alone.
   */
  removeEdges(ids: readonly string[]): void {
    const cells = this.cells('layouts');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      const edges = layoutField(cells[p]?.data, 'edges');
      if (!isRecord(edges)) continue;
      noteWork('scan', ids.length);
      let holds = false;
      for (const id of ids) if (Object.hasOwn(edges, id)) holds = true;
      if (!holds) continue;
      const data = this.own<LayoutData>('layouts', p);
      let owned = data.edges!;
      if (!this.ownedEdges.has(owned)) {
        noteWork('copy', Object.keys(owned).length);
        owned = copyOwn(owned) as typeof owned;
        data.edges = owned;
        this.ownedEdges.add(owned);
      }
      for (const id of ids) delete owned[id];
      if (isEmpty(owned)) delete data.edges;
    }
  }

  /** Removes every layout of the subject area `area`. */
  removeLayoutsOf(area: string): void {
    const cells = this.cells('layouts');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      if (layoutArea(cells[p]?.data) === area) {
        this.remove('layouts', p);
      }
    }
  }

  /**
   * The positions of the layouts whose `subjectArea` is `area`, or that
   * have none when `area` is `undefined` (F10 FR-01). A layout whose data
   * is not an object, or whose `subjectArea` is not an own data property
   * (a getter, an inherited one), belongs to nothing.
   */
  layoutPositions(area: string | undefined): number[] {
    const cells = this.cells('layouts');
    noteWork('scan', cells.length);
    const at: number[] = [];
    for (let p = 0; p < cells.length; p += 1) {
      const data = cells[p]?.data;
      if (layoutArea(data) === area) at.push(p);
    }
    return at;
  }

  /**
   * The file of a new layout of the subject area `area`, or of the whole
   * model (F10 FR-02, appendix B): `layouts/<area>.json` or
   * `layouts/_model.json` under the model folder, else the first free
   * `_<n>`, whose suffix only grows within this `execute`; or the
   * dictionary folder holding it, as the message names it.
   */
  newLayoutFile(area: string | undefined): NewLayoutFile {
    const file = newLayoutPath(
      this.start.dir,
      area ?? '_model',
      (path) =>
        this.isUsedKey(pathKey(path)) ||
        this.places.initial.otherCase(path) !== undefined,
      this.suffixes('layouts'),
    );
    const folder = dictionaryFolderOf(file, this.places.dictionaryFolders);
    return folder === undefined
      ? { ok: true, file }
      : { ok: false, file, folder };
  }

  /** The file of a new item with this id. */
  newFile(folder: NewItemFolder, id: string): string {
    return newItemFile(this.start.dir, folder, id);
  }

  /** Adds `item` at the end of `list`. */
  append(list: ListName, item: Item): void {
    this.changes(list);
    const cells = this.writable(list);
    noteWork('copy', 1);
    cells.push(item);
    this.noteAdded(list, cells.length - 1);
    if (list === 'entities') {
      this.shiftAttributes(cells.length - 1, this.attributeCount(item));
    }
    this.owned.add(item);
    this.indexes.get(list)?.add(item, cells.length - 1);
    this.countPath(item.file, 1);
    if (list === 'relationships') {
      this.links?.addRelationship(cells.length - 1, item.data);
    } else if (list === 'subtypes') {
      this.links?.addSubtype(cells.length - 1, item.data);
    }
  }

  /** Removes the item at `position` of `list`. */
  remove(list: ListName, position: number): void {
    this.changes(list);
    const cells = this.writable(list);
    const item = cells[position]!;
    this.noteItem(list, position);
    if (list === 'entities') {
      const record = this.entityStart(position);
      if (!record.added) record.removed ??= item;
      this.shiftAttributes(position, -this.attributeCount(item));
    }
    noteWork('copy', 1);
    cells[position] = undefined;
    this.indexes.get(list)?.remove(item, position);
    this.countPath(item.file, -1);
    if (list === 'relationships') this.links?.removeRelationship(position);
    else if (list === 'subtypes') this.links?.removeSubtype(position);
  }

  /**
   * The data of the item at `position` of `list`, to change in place: the
   * first time copied into a new item this state owns, then that same
   * object. The copy is the list's one copy (`copyData`), whoever asks first,
   * so it holds new objects for everything any handler changes in place.
   */
  own<T>(list: ListName, position: number): T {
    this.changes(list);
    const cells = this.writable(list);
    const item = cells[position]!;
    this.noteItem(list, position);
    if (this.owned.has(item)) return item.data as T;
    const made: Item = {
      file: item.file,
      data: copyData(list, item.data) as DeepReadonly<unknown>,
    };
    noteWork('copy', 1);
    cells[position] = made;
    this.owned.add(made);
    return made.data as T;
  }

  /** Puts `entity` in the subject area at `position`, unless it is there. */
  addToArea(position: number, entity: string): void {
    const area = this.ownArea(position);
    if (area.members.has(entity)) return;
    noteWork('copy', 1);
    area.data.entities.push(entity);
    area.members.add(entity);
  }

  /** Takes `entity` out of every subject area that holds it. */
  removeFromAreas(entity: string): void {
    const cells = this.cells('subjectAreas');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      const item = cells[p];
      if (!item) continue;
      const owned = this.areas.get(item);
      const holds = owned
        ? owned.members.has(entity)
        : this.listed((item.data as SubjectAreaData).entities, entity);
      if (!holds) continue;
      const area = this.ownArea(p);
      const ids = area.data.entities;
      noteWork('scan', ids.length);
      let kept = 0;
      for (const id of ids) if (id !== entity) ids[kept++] = id;
      ids.length = kept;
      area.members.delete(entity);
    }
  }

  /** Takes the node of `entity` out of every layout that has one. */
  removeNodes(entity: string): void {
    const cells = this.cells('layouts');
    noteWork('scan', cells.length);
    for (let p = 0; p < cells.length; p += 1) {
      const nodes = layoutField(cells[p]?.data, 'nodes');
      // A layout whose nodes break the schema is kept as it is (as D-09 keeps an odd attribute).
      if (!isRecord(nodes) || !Object.hasOwn(nodes, entity)) continue;
      const data = this.own<LayoutData>('layouts', p);
      delete data.nodes[entity];
    }
  }

  /** Moves the generation when `list` is one the root walk reads. */
  private changes(list: ListName): void {
    if (
      list === 'entities' ||
      list === 'relationships' ||
      list === 'subtypes'
    ) {
      this.version += 1;
    }
  }

  /** The path counts, when made, with one more or one less item at `file`. */
  private countPath(file: string, by: 1 | -1): void {
    const counts = this.keyCounts;
    if (!counts) return;
    const key = pathKey(file);
    const left = (counts.get(key) ?? (by < 0 ? 1 : 0)) + by;
    if (left > 0) counts.set(key, left);
    else counts.delete(key);
  }

  /** The dictionary targets of `kind`, built the first time they are asked. */
  private targetsOf(kind: DictionaryKind): DictionaryTargets {
    let targets = this.dictionaryTargets.get(kind);
    if (!targets) {
      targets = new DictionaryTargets(kind, this.cells('dictionaries'));
      this.dictionaryTargets.set(kind, targets);
    }
    return targets;
  }

  /**
   * The list of `kind` of the dictionary item at `item` as an array this
   * state owns: the item's data copied once (the data object only, the
   * default of `copyData`), then each list the first time it is changed,
   * so the lists not touched stay the start's arrays. A list the item did
   * not have is made. The item must be editable (`isEditableDictionary`).
   */
  private ownDictionaryList(item: number, kind: DictionaryKind): unknown[] {
    const data = this.own<Record<string, unknown>>('dictionaries', item);
    const key = listKeyOf(kind);
    const list = data[key];
    if (this.ownedDictionaryLists.has(list)) return list as unknown[];
    const made = list === undefined ? [] : copyList(list as readonly unknown[]);
    data[key] = made;
    this.ownedDictionaryLists.add(made);
    return made;
  }

  /** The link index, built the first time it is asked. */
  private linkIndex(): LinkIndex {
    this.links ??= new LinkIndex(
      this.cells('relationships'),
      this.cells('subtypes'),
    );
    return this.links;
  }

  /** The views of the links of one name of the index, read from the items now. */
  private linkViews(
    entries: ReadonlyMap<string, LinkEntry> | undefined,
  ): LinkView[] {
    const out: LinkView[] = [];
    if (!entries) return out;
    for (const entry of entries.values()) {
      const view = this.linkView(entry);
      if (view) out.push(view);
    }
    return out;
  }

  private linkView(entry: LinkEntry): LinkView | undefined {
    if (entry.member === undefined) {
      const item = this.cells('relationships')[entry.position];
      return item && relationshipLink(item.data, entry.position);
    }
    const item = this.cells('subtypes')[entry.position];
    const members = item && field(item.data, 'members');
    return Array.isArray(members)
      ? memberLink(
          item!.data,
          members[entry.member],
          entry.position,
          entry.member,
        )
      : undefined;
  }

  /** The members of the subtype at `position` as a list this state owns. */
  private ownSubtypeMembers(position: number): object[] {
    const data = this.own<{ members?: unknown }>('subtypes', position);
    if (!Array.isArray(data.members)) data.members = [];
    return data.members as object[];
  }

  /** The members of the subtype at `position` indexed again, when the index is made. */
  private reindexSubtype(position: number): void {
    if (!this.links) return;
    this.links.removeSubtype(position);
    this.links.addSubtype(position, this.cells('subtypes')[position]!.data);
  }

  /** The number of attributes of an entity item; none when they are not a list. */
  private attributeCount(item: Item): number {
    const list = field(item.data, 'attributes');
    return Array.isArray(list) ? list.length : 0;
  }

  /** The start record of the entity at `entity`, made on first use. */
  private entityStart(entity: number): EntityStart {
    let record = this.startEntities.get(entity);
    if (!record) {
      record = { attributes: new Map(), keys: new Map() };
      this.startEntities.set(entity, record);
    }
    return record;
  }

  /** The start records of `list`, made on first use. */
  private startLinksOf(
    list: 'relationships' | 'subtypes',
  ): Map<number, RelationshipStart | SubtypeStart | null> {
    let recorded = this.startLinks.get(list);
    if (!recorded) {
      recorded = new Map();
      this.startLinks.set(list, recorded);
    }
    return recorded;
  }

  /** Before the first change of a link item in the sub-command: what it was. */
  private noteItem(list: ListName, position: number): void {
    if (list !== 'relationships' && list !== 'subtypes') return;
    const recorded = this.startLinksOf(list);
    if (recorded.has(position)) return;
    const data = this.cells(list)[position]?.data;
    recorded.set(
      position,
      list === 'relationships' ? relationshipStart(data) : subtypeStart(data),
    );
  }

  /** An item added at `position` of `list`: it was not there at the start. */
  private noteAdded(list: ListName, position: number): void {
    if (list === 'relationships' || list === 'subtypes') {
      this.startLinksOf(list).set(position, null);
    } else if (list === 'entities') {
      this.entityStart(position).added = true;
    }
  }

  /**
   * Before the first change of an attribute or key of the entity at
   * `entity` in the sub-command: what `was` was. `target` is the key object
   * that is changed, now in the keys or about to leave them.
   */
  private noteMember(
    entity: number,
    member: Member,
    target: MemberData,
    was: MemberData,
  ): void {
    const record = this.entityStart(entity);
    if (record.added) return;
    if (member === 'keys') {
      if (!record.keys.has(target)) record.keys.set(target, keyStart(was));
      return;
    }
    const id = field(was, 'id');
    if (typeof id === 'string' && !record.attributes.has(id)) {
      record.attributes.set(id, attributeFields(was));
    }
  }

  /** A key added to the entity at `entity` in the sub-command. */
  private noteAddedKey(entity: number, key: MemberData): void {
    const record = this.entityStart(entity);
    if (!record.added && !record.keys.has(key)) record.keys.set(key, null);
  }

  /**
   * An attribute `id` about to be added to the entity at `entity`: not there
   * at the start, unless an attribute of that id was. Asked through the
   * member index, built when needed, so the answer does not depend on what
   * was asked before.
   */
  private noteAddedAttribute(entity: number, id: string): void {
    const record = this.entityStart(entity);
    if (record.added || record.attributes.has(id)) return;
    const at = this.memberPositions(entity, 'attributes', id)[0];
    record.attributes.set(
      id,
      at === undefined
        ? null
        : attributeFields(this.members(entity, 'attributes')[at]),
    );
  }

  /** The suffix memory of the namespace `name`, made on first use. */
  private suffixes(name: string): SuffixMemory {
    let memory = this.suffixMemories.get(name);
    if (!memory) {
      memory = new Map();
      this.suffixMemories.set(name, memory);
    }
    return memory;
  }

  /** The attributes or keys of the entity at `entity` now. */
  private members(entity: number, member: Member): readonly MemberData[] {
    const data = this.item<EntityData>('entities', entity).data;
    return (data[member] ?? []) as readonly MemberData[];
  }

  /** The members of the entity at `entity` as an array this state owns. */
  private ownMembers(entity: number, member: Member): MemberData[] {
    const data = this.own<EntityData>('entities', entity);
    if (member === 'keys') data.keys ??= [];
    return data[member] as MemberData[];
  }

  private staleMembers(entity: number, member: Member): void {
    this.memberIndexes.get(entity)?.delete(member);
  }

  private listed(ids: readonly string[], entity: string): boolean {
    noteWork('scan', ids.length);
    return ids.includes(entity);
  }

  private ownArea(position: number): OwnedArea {
    const data = this.own<SubjectAreaData>('subjectAreas', position);
    const item = this.cells('subjectAreas')[position]!;
    let area = this.areas.get(item);
    if (!area) {
      noteWork('index-build', data.entities.length);
      area = { data, members: new Set(data.entities) };
      this.areas.set(item, area);
    }
    return area;
  }

  private writable(list: ListName): (Item | undefined)[] {
    let cells = this.lists.get(list);
    if (!cells) {
      const from = this.cells(list);
      noteWork('copy', from.length);
      cells = [];
      for (const item of from) cells.push(item);
      this.lists.set(list, cells);
    }
    return cells;
  }

  /** The file questions of new entities, subject areas, relationships or subtypes (spec FR-06, F04 FR-01). */
  private files(folder: NewItemFolder) {
    return fileSpace({
      dir: this.start.dir,
      folder,
      used: { has: (key) => this.isUsedKey(key) },
      initial: this.places.initial,
      dictionaryFolders: this.places.dictionaryFolders,
    });
  }

  /** Whether an item now, or a reserved path, has a path with this key. */
  private isUsedKey(key: string): boolean {
    if (this.places.reservedKeys.has(key)) return true;
    let counts = this.keyCounts;
    if (!counts) {
      counts = new Map();
      const manifest = this.start.manifest;
      let entries = 0;
      const count = (file: string) => {
        entries += 1;
        const at = pathKey(file);
        counts!.set(at, (counts!.get(at) ?? 0) + 1);
      };
      if (manifest) count(manifest.file);
      for (const list of LIST_NAMES) {
        for (const item of this.cells(list)) if (item) count(item.file);
      }
      noteWork('index-build', entries);
      this.keyCounts = counts;
    }
    return counts.has(key);
  }
}
