import { dictionaryFolders } from '../command/paths.js';
import { isPlain, OPENED, type Plain, same } from '../diff/diff.js';
import { joinPath } from '../fs/path.js';
import type {
  Issue,
  JsonValue,
  Model,
  ModelItem,
  ReadonlyModel,
} from '../model/types.js';
import { validateModel } from '../validate/index.js';
import { followParents } from './follow.js';

export type MergeSide = 'ours' | 'theirs';

export type MergeKind =
  | 'model'
  | 'entity'
  | 'relationship'
  | 'subtype'
  | 'subject-area'
  | 'word'
  | 'term'
  | 'domain'
  | 'dictionary';

/** One thing both versions changed, each in its own way. */
export interface MergeConflict {
  /**
   * Names it in `take`: `entity:order/attribute:qty/type`. Of a dictionary
   * with its file: `dictionary/standard.yaml::word:cust/abbreviation`.
   */
  key: string;
  kind: MergeKind;
  /** The object's id and name. */
  id: string;
  name: string;
  /** The part of it the conflict is in, when it is in one. */
  part?: { kind: 'attribute' | 'key'; id: string; name: string };
  /** The dictionary file a word, a term or a domain is in. */
  file?: string;
  /**
   * Absent: one version removed the object or the part, and the other changed
   * it or, with `used`, has something new that needs it.
   */
  field?: string;
  used?: true;
  /** The values; an absent one is not there in that version. */
  base?: JsonValue;
  ours?: JsonValue;
  theirs?: JsonValue;
  /** What `take` says. Until it says so the model has ours. */
  taken?: MergeSide;
}

export interface MergeResult {
  /** The merged model, in the folder ours is in. */
  model: Model;
  conflicts: MergeConflict[];
  /** What `validateModel` says of it: each version can be right and both together wrong. */
  issues: Issue[];
  /** Keys of `take` that name nothing the versions have. */
  unknown: string[];
}

export interface ModelMergeOptions {
  /**
   * Whose version of something to take, by its key: of a conflict, or of any
   * object, part or field (`entity:order=theirs` brings back what ours
   * removed, with its relationships).
   */
  take?: ReadonlyMap<string, MergeSide>;
  /** For the conflicts `take` does not name. */
  prefer?: MergeSide;
}

const EMPTY: Model = {
  dir: '',
  entities: [],
  relationships: [],
  subtypes: [],
  subjectAreas: [],
  layouts: [],
  dictionaries: [],
};

/** What tells the items of a list apart, by the list's field. Any other list is one value. */
const LISTS: Readonly<Record<string, (item: unknown) => string>> = {
  ...Object.fromEntries(
    ['attributes', 'keys', 'members', 'areaGroups'].map((name) => [name, idOf]),
  ),
  targets: (item) => text(item, 'dbms'),
  schemas: (item) => text(item, 'name'),
  validValues: (item) =>
    JSON.stringify(isPlain(item) ? (item.value ?? null) : null),
  migratedFrom: (item) =>
    `${text(item, 'relationship')}.${text(item, 'attribute')}`,
  entities: String,
  dictionaries: String,
  synonyms: String,
  forbiddenWords: String,
};

function text(item: unknown, name: string): string {
  const value = isPlain(item) ? item[name] : undefined;
  return typeof value === 'string' ? value : '';
}
function idOf(item: unknown): string {
  // A key's attributes are ids themselves.
  return typeof item === 'string' ? item : text(item, 'id');
}

/** The parts with a name of their own in a key and in what is shown. */
const PARTS: Readonly<Record<string, 'attribute' | 'key'>> = {
  attributes: 'attribute',
  keys: 'key',
};
const partName = (list: string): string =>
  PARTS[list] ?? (list === 'entities' ? 'entity' : list);
/** The fields a migrated attribute has from its parent; of a rolenamed one the types only. */
const FROM_PARENT = new Set([
  'name',
  'term',
  'physical.name',
  'domain',
  'type',
  'physical.types',
]);
const TYPES = new Set(['domain', 'type', 'physical.types']);
/** Fields that are one value together: a type by its domain or by itself, a place. */
const PAIRS = [
  ['domain', 'type'],
  ['x', 'y'],
] as const;
/** Told by the tool, not by a person: not worth a question. */
const QUIET = new Set(['nameSource']);

/** The three versions of one thing; `undefined` where it is not there. */
interface Three<T = unknown> {
  base: T | undefined;
  ours: T | undefined;
  theirs: T | undefined;
}
const each = <T, U>(three: Three<T>, read: (value: T | undefined) => U) => ({
  base: read(three.base),
  ours: read(three.ours),
  theirs: read(three.theirs),
});

/** Where the merge is: what a conflict there is told as. */
interface Place {
  /** The key so far. */
  key: string;
  about: Pick<MergeConflict, 'kind' | 'id' | 'name' | 'part' | 'file'>;
  /** What of it, when in an item of a list that is no part: `members:a`. */
  within?: string;
  /** Fields whose conflict is no question. */
  quiet?: (field: string) => boolean;
}

class Merger {
  readonly conflicts: MergeConflict[] = [];
  readonly used = new Set<string>();

  /** What has something `take` names in it: `entity:a`, `entity:a/attribute:`. */
  private readonly around = new Set<string>();

  constructor(
    private readonly take: ReadonlyMap<string, MergeSide>,
    /** The links that identify, in each version. */
    private readonly identifying: Record<MergeSide, ReadonlySet<string>> = {
      ours: new Set(),
      theirs: new Set(),
    },
  ) {
    for (const key of take.keys()) {
      for (let at = key.indexOf('/'); at >= 0; at = key.indexOf('/', at + 1)) {
        this.around.add(key.slice(0, at));
        const colon = key.indexOf(':', at);
        if (colon >= 0) this.around.add(key.slice(0, colon + 1));
      }
      const last = key.lastIndexOf('/');
      for (
        let at = key.indexOf('.', last);
        at >= 0;
        at = key.indexOf('.', at + 1)
      ) {
        this.around.add(key.slice(0, at));
      }
    }
  }

  private taken(key: string): MergeSide | undefined {
    const side = this.take.get(key);
    if (side !== undefined) this.used.add(key);
    return side;
  }

  /** One of the versions where there is no question, or what `ask` makes of them. */
  private settle<T>(
    key: string,
    three: Three<T>,
    ask: () => T | undefined,
    around = key,
  ): T | undefined {
    const { base, ours, theirs } = three;
    const side = this.taken(key);
    if (side !== undefined) {
      return three[side];
    }
    if (this.around.has(key) || this.around.has(around)) return ask();
    if (same(ours, theirs) || same(theirs, base)) return ours;
    if (same(ours, base)) return theirs;
    return ask();
  }

  private conflict<T>(
    place: Place,
    key: string,
    three: Three<T>,
    field?: string,
  ): T | undefined {
    if (field !== undefined && (QUIET.has(field) || place.quiet?.(field))) {
      return three.ours;
    }
    const shown = [place.within, field].filter((one) => one !== undefined);
    const taken = this.take.get(key);
    this.conflicts.push({
      key,
      ...place.about,
      ...(shown.length === 0 ? {} : { field: shown.join('/') }),
      ...(three.base === undefined ? {} : { base: three.base as JsonValue }),
      ...(three.ours === undefined ? {} : { ours: three.ours as JsonValue }),
      ...(three.theirs === undefined
        ? {}
        : { theirs: three.theirs as JsonValue }),
      ...(taken === undefined ? {} : { taken }),
    });
    return three[taken ?? 'ours'];
  }

  /** Both changed it and not alike: what `take` settles is a conflict still. */
  private contested<T>({ base, ours, theirs }: Three<T>): boolean {
    return !same(ours, theirs) && !same(ours, base) && !same(theirs, base);
  }

  /** The value of the field `name` (its full name in `place`: `physical.name`). */
  field(place: Place, name: string, three: Three): unknown {
    const key = `${place.key}/${name}`;
    const last = name.slice(name.lastIndexOf('.') + 1);
    const opened =
      OPENED.has(name) ||
      name === 'ext' ||
      // A layout's: a box is moved here and coloured there.
      name === 'display' ||
      name === 'nodes' ||
      name === 'edges' ||
      (/^(?:nodes|edges)\../.test(name) &&
        three.ours !== undefined &&
        three.theirs !== undefined);
    const listed = Object.hasOwn(LISTS, name) ? LISTS[name] : undefined;
    const isIn = (test: (value: unknown) => boolean) =>
      [three.base, three.ours, three.theirs].every(
        (value) => value === undefined || test(value),
      );
    if (!opened && !listed && this.take.has(key) && this.contested(three)) {
      this.used.add(key);
      return this.conflict(place, key, three, name);
    }
    return this.settle(
      key,
      three,
      () => {
        if (opened && isIn(isPlain)) {
          const inside = this.fields(
            place,
            each(three as Three<Plain>, (value) => value),
            `${name}.`,
          );
          // A layout has its boxes, if none.
          return Object.keys(inside).length > 0 || name === 'nodes'
            ? inside
            : undefined;
        }
        if (listed && isIn(Array.isArray)) {
          const lists = three as Three<readonly unknown[]>;
          const unique = Object.values(lists).every(
            (list) =>
              new Set((list ?? []).map(listed)).size === (list ?? []).length,
          );
          if (unique) {
            const merged = this.list(place, last, lists, listed);
            // Each took away others, and nothing is left where one is needed.
            if (
              merged.length === 0 &&
              (last === 'members' ||
                (last === 'attributes' && place.about.part?.kind === 'key')) &&
              lists.ours?.length &&
              lists.theirs?.length
            ) {
              return this.conflict(place, key, three, name);
            }
            return merged.length > 0 || three.ours !== undefined
              ? merged
              : undefined;
          }
        }
        return this.conflict(place, key, three, name);
      },
      `${place.key}/${partName(last)}:`,
    );
  }

  /** An object, field by field, in the order ours has them and then theirs. */
  private fields(place: Place, three: Three<Plain>, prefix = ''): Plain {
    const { base, ours, theirs } = three;
    const names = [
      ...new Set([...Object.keys(ours ?? {}), ...Object.keys(theirs ?? {})]),
    ];
    const merged: Record<string, unknown> = {};
    const read = (from: Plain | undefined, name: string) =>
      from !== undefined && Object.hasOwn(from, name) ? from[name] : undefined;
    const paired = new Map<string, unknown>();
    for (const pair of PAIRS) {
      const held = each(three, (from) => {
        const both = pair.flatMap((name) => {
          const value = read(from, name);
          return value === undefined ? [] : [[name, value] as const];
        });
        return both.length === 0 ? undefined : Object.fromEntries(both);
      });
      const has = (name: string) =>
        Object.values(held).some((one) => one && Object.hasOwn(one, name));
      if (!pair.every(has)) continue;
      const chosen = this.pair(place, prefix, pair, held);
      for (const name of pair) paired.set(name, chosen?.[name]);
    }
    for (const name of names) {
      const value = paired.has(name)
        ? paired.get(name)
        : this.field(place, `${prefix}${name}`, {
            base: read(base, name),
            ours: read(ours, name),
            theirs: read(theirs, name),
          });
      if (value === undefined) continue;
      Object.defineProperty(merged, name, {
        value,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return merged;
  }

  /** Two fields that are one value: of one version both, never one of each. */
  private pair(
    place: Place,
    prefix: string,
    pair: readonly [string, string],
    three: Three<Plain>,
  ): Plain | undefined {
    const keys = pair.map((name) => `${place.key}/${prefix}${name}`);
    const key = keys.find((one) => this.take.has(one)) ?? keys[1]!;
    if (!this.contested(three))
      return this.settle(key, three, () => three.ours);
    if (this.take.has(key)) this.used.add(key);
    const before = this.conflicts.length;
    const chosen = this.conflict(place, key, three, `${prefix}${pair[1]}`);
    // A type alone is shown as one.
    const told = this.conflicts[before];
    if (told) {
      for (const side of ['base', 'ours', 'theirs'] as const) {
        const value = told[side];
        if (isPlain(value) && !Object.hasOwn(value, pair[0])) {
          told[side] = value[pair[1]] as JsonValue;
        }
      }
    }
    return chosen;
  }

  /** The part or the entry `item` of three lists, `undefined` when it goes. */
  private item(place: Place, name: string, id: string, three: Three): unknown {
    const isPart =
      PARTS[name] !== undefined && isPlain(three.ours ?? three.theirs);
    const key = `${place.key}/${partName(name)}:${id}`;
    const { ours, theirs } = three;
    const inside: Place = { ...place, key };
    if (isPart) {
      const shown = (ours ?? theirs) as Plain;
      inside.about = {
        ...place.about,
        part: { kind: PARTS[name]!, id, name: text(shown, 'name') },
      };
      if (name === 'attributes') inside.quiet = fromParent(three);
    } else {
      const own = `${partName(name)}:${id}`;
      inside.within =
        place.within === undefined ? own : `${place.within}/${own}`;
    }
    return this.object(inside, three);
  }

  /** An object that may be gone in a version. */
  object(place: Place, three: Three): unknown {
    const { ours, theirs } = three;
    const gone = ours === undefined || theirs === undefined;
    if (gone && this.take.has(place.key) && this.contested(three)) {
      this.used.add(place.key);
      return this.conflict(place, place.key, three);
    }
    return this.settle(place.key, three, () => {
      if (gone) {
        // Changed by its parent alone: the removal is all anyone did to it.
        const links = this.identifying[ours === undefined ? 'theirs' : 'ours'];
        if (onlyFollowed(place, three.base, ours ?? theirs, links)) {
          return undefined;
        }
        return this.contested(three)
          ? this.conflict(place, place.key, three)
          : same(theirs, three.base)
            ? ours
            : theirs;
      }
      if (!isPlain(ours) || !isPlain(theirs)) {
        return this.conflict(place, place.key, three);
      }
      return this.fields(place, three as Three<Plain>);
    });
  }

  private list(
    place: Place,
    name: string,
    three: Three<readonly unknown[]>,
    idOfItem: (item: unknown) => string,
  ): unknown[] {
    const maps = each(
      three,
      (list) => new Map((list ?? []).map((item) => [idOfItem(item), item])),
    );
    const ids = each(maps, (map) => [...map!.keys()]);
    const kept = new Map<string, unknown>();
    for (const id of new Set([...ids.ours, ...ids.theirs])) {
      const item = this.item(
        place,
        name,
        id,
        each(maps, (map) => map!.get(id)),
      );
      if (item !== undefined) kept.set(id, item);
    }
    const common = ids.base.filter(
      (id) => maps.ours!.has(id) && maps.theirs!.has(id),
    );
    const orderIn = (side: MergeSide) =>
      ids[side].filter((id) => common.includes(id));
    const orders = {
      base: common,
      ours: orderIn('ours'),
      theirs: orderIn('theirs'),
    };
    // The order is a value of its own: the backbone is the version that changed it.
    const key = `${place.key}/${name}.order`;
    let backbone: MergeSide = same(orders.ours, orders.base)
      ? 'theirs'
      : 'ours';
    if (this.take.has(key) || this.contested(orders)) {
      this.used.add(key);
      if (this.contested(orders)) {
        this.conflict(place, key, orders, `${name}.order`);
      }
      backbone = this.take.get(key) ?? 'ours';
    }
    const other: MergeSide = backbone === 'ours' ? 'theirs' : 'ours';
    const order = [...ids[backbone]];
    // What only the other has goes after what it follows there.
    let after = -1;
    for (const id of ids[other]) {
      const at = order.indexOf(id);
      if (at >= 0) after = at;
      else order.splice((after += 1), 0, id);
    }
    return order.filter((id) => kept.has(id)).map((id) => kept.get(id));
  }
}

/** Whether both versions have the attribute from a parent: then it follows the parent. */
function fromParent(three: Three): ((field: string) => boolean) | undefined {
  const { ours, theirs } = three;
  if (!isPlain(ours) || !isPlain(theirs)) return undefined;
  const migrated = [ours, theirs].every(
    ({ migratedFrom }) =>
      Array.isArray(migratedFrom) && migratedFrom.length > 0,
  );
  if (!migrated) return undefined;
  const named = ours.rolenamed === true || theirs.rolenamed === true;
  return (field) =>
    (named ? TYPES : FROM_PARENT).has(field) ||
    field.startsWith('physical.types.');
}

const isMigrated = (one: unknown): one is Plain =>
  isPlain(one) &&
  Array.isArray(one.migratedFrom) &&
  one.migratedFrom.length > 0;

/** A migrated attribute without what it has from its parent. */
function ownOf(one: unknown): unknown {
  if (!isMigrated(one)) return one;
  const theirs = one.rolenamed === true ? TYPES : FROM_PARENT;
  const left = (from: Plain, prefix: string): Plain =>
    Object.fromEntries(
      Object.entries(from).filter(
        ([name]) => !theirs.has(`${prefix}${name}`) && name !== 'nameSource',
      ),
    );
  const { physical, ...rest } = left(one, '');
  const own = isPlain(physical) ? left(physical, 'physical.') : {};
  return { ...rest, ...(Object.keys(own).length > 0 && { physical: own }) };
}

/** Whether an entity or an attribute differs from `base` only as its parents made it. */
function onlyFollowed(
  place: Place,
  base: unknown,
  now: unknown,
  identifying: ReadonlySet<string>,
): boolean {
  if (!isPlain(base) || !isPlain(now)) return false;
  const { kind, part } = place.about;
  if (kind !== 'entity' || place.within !== undefined) return false;
  if (part) return part.kind === 'attribute' && same(ownOf(base), ownOf(now));
  const listOf = (one: Plain, name: string) =>
    Array.isArray(one[name]) ? (one[name] as readonly unknown[]) : [];
  const ids = (one: Plain) => new Set(listOf(one, 'attributes').map(idOf));
  const [before, after] = [ids(base), ids(now)];
  const only = (one: Plain): Plain => {
    // Came or went with a parent's key, and nothing was done to it.
    const dropped = new Set(
      listOf(one, 'attributes')
        .filter(
          (item) =>
            isMigrated(item) &&
            item.rolenamed !== true &&
            Object.keys(item).every((name) => MADE.has(name)) &&
            !(before.has(idOf(item)) && after.has(idOf(item))),
        )
        .map(idOf),
    );
    // Of these the relationship put in the key; any other a person did. One
    // that went is in no key now, whoever put it there.
    const placed = new Set(
      listOf(one, 'attributes')
        .filter(
          (item) =>
            isMigrated(item) &&
            (item.migratedFrom as readonly unknown[]).some((from) =>
              identifying.has(text(from, 'relationship')),
            ),
        )
        .map(idOf),
    );
    return {
      ...one,
      attributes: listOf(one, 'attributes')
        .filter((item) => !dropped.has(idOf(item)))
        .map(ownOf),
      keys: listOf(one, 'keys').map((key) =>
        isPlain(key) && key.kind === 'primary'
          ? {
              ...key,
              attributes: listOf(key, 'attributes').filter(
                (id) =>
                  !dropped.has(String(id)) ||
                  !(one === base || placed.has(String(id))),
              ),
            }
          : key,
      ),
    };
  };
  return same(only(base), only(now));
}

type ListName =
  'entities' | 'relationships' | 'subtypes' | 'subjectAreas' | 'layouts';
const OBJECTS: readonly (readonly [ListName, MergeKind])[] = [
  ['entities', 'entity'],
  ['relationships', 'relationship'],
  ['subtypes', 'subtype'],
  ['subjectAreas', 'subject-area'],
];

type Item = ModelItem<unknown>;

/** `file` as seen from the model's folder; a shared dictionary outside it as it is. */
const inModel = (model: ReadonlyModel, file: string) =>
  model.dir !== '' && file.startsWith(`${model.dir}/`)
    ? { inside: true, path: file.slice(model.dir.length + 1) }
    : { inside: model.dir === '', path: file };

/** The dictionary file `file` of `model`, as a model in `dir` has it. */
function dictionaryFile(
  model: ReadonlyModel,
  file: string,
  dir: string,
): string {
  const { inside, path } = inModel(model, file);
  return inside ? joinPath(dir, path) : path;
}

/** The folder a manifest without a list of dictionaries has. */
const DEFAULT_LIST: readonly string[] = ['dictionary'];

/** With the default folder written out where another version has a list: a list is merged by its entries. */
function withLists(versions: Three<ReadonlyModel>): Three<ReadonlyModel> {
  const lists = (model: ReadonlyModel | undefined) =>
    model?.manifest?.data.dictionaries;
  if (!Object.values(versions).some((one) => lists(one))) return versions;
  return each(versions, (model) =>
    model?.manifest && !lists(model)
      ? {
          ...model,
          manifest: {
            ...model.manifest,
            data: { ...model.manifest.data, dictionaries: [...DEFAULT_LIST] },
          },
        }
      : model,
  );
}

const isWithin = (folders: readonly string[], path: string): boolean =>
  folders.some((folder) => folder === '' || path.startsWith(`${folder}/`));

/**
 * The versions with every entry of a dictionary in one file: where one moved
 * it, or the file it is in, the others have it there too. Else a move looks
 * like a removal here and something new there. The file is in one of
 * `folders`, those the merged model lists, when any version has it there; a
 * new entry goes along when what was beside it moved.
 */
function rehomed(
  base: ReadonlyModel,
  ours: ReadonlyModel,
  theirs: ReadonlyModel,
  folders: readonly string[],
): { base: ReadonlyModel; ours: ReadonlyModel; theirs: ReadonlyModel } {
  const versions = { base, ours, theirs };
  const names = ['base', 'ours', 'theirs'] as const;
  type Files = Map<string, Item>;
  const files = {} as Record<(typeof names)[number], Files>;
  const listed = {} as Record<(typeof names)[number], Map<string, string>>;
  const entriesOf = (item: Item | undefined, list: string): unknown[] => {
    const found = isPlain(item?.data) ? item.data[list] : undefined;
    return Array.isArray(found) ? found : [];
  };
  for (const name of names) {
    const model = versions[name];
    const path = (file: string) => dictionaryFile(model, file, ours.dir);
    files[name] = new Map(
      (model.dictionaries as readonly Item[]).map((one) => [
        path(one.file),
        one,
      ]),
    );
    listed[name] = new Map(
      listedDictionaries(model).flatMap((one) =>
        ENTRIES.flatMap(([list]) =>
          entriesOf(one, list).map((entry) => [
            `${list}:${idOf(entry)}`,
            path(one.file),
          ]),
        ),
      ),
    );
  }
  const changed = new Set<(typeof names)[number]>();
  const keys = new Set(names.flatMap((name) => [...listed[name].keys()]));
  const split = (key: string) => {
    const at = key.indexOf(':');
    return { list: key.slice(0, at), id: key.slice(at + 1) };
  };
  const held = {} as Record<(typeof names)[number], Set<string>>;
  for (const name of names) {
    held[name] = new Set(
      [...files[name]].flatMap(([path, item]) =>
        ENTRIES.flatMap(([list]) =>
          entriesOf(item, list).map((one) => `${path}\n${list}:${idOf(one)}`),
        ),
      ),
    );
  }
  const homesOf = (key: string) => {
    const was = listed.base.get(key);
    // A file no longer listed still has what it had.
    const homeOf = (name: 'ours' | 'theirs') =>
      was !== undefined && held[name].has(`${was}\n${key}`)
        ? was
        : listed[name].get(key);
    return { base: was, ours: homeOf('ours'), theirs: homeOf('theirs') };
  };
  const all = [...keys].map((key) => {
    const homes = homesOf(key);
    const first =
      homes.ours === undefined || homes.ours === homes.base
        ? (homes.theirs ?? homes.ours)
        : homes.ours;
    const target = [first, homes.ours, homes.theirs].find(
      (path) => path !== undefined && isWithin(folders, path),
    );
    return { key, homes, first, target };
  });
  // Where the files and the folders of the entries went, by how many went there.
  const went = new Map<string, Map<string, number>>();
  const vote = (from: string, to: string) => {
    const votes = went.get(from) ?? new Map<string, number>();
    votes.set(to, (votes.get(to) ?? 0) + 1);
    went.set(from, votes);
  };
  for (const { homes, target } of all) {
    if (target === undefined) continue;
    for (const home of new Set(Object.values(homes))) {
      if (home === undefined || isWithin(folders, home)) continue;
      vote(home, target);
      // `old/x/a.yaml` to `new/x/a.yaml`: `old/x` to `new/x`, `old` to `new`.
      const from = home.split('/');
      const to = target.split('/');
      while (from.length > 1 && to.length > 1 && from.at(-1) === to.at(-1)) {
        from.pop();
        to.pop();
        vote(`${from.join('/')}/`, `${to.join('/')}/`);
      }
    }
  }
  const most = (from: string) =>
    [...(went.get(from) ?? [])].sort(([, a], [, b]) => b - a)[0]?.[0];
  const along = (path: string): string | undefined => {
    const file = most(path);
    if (file !== undefined) return file;
    for (let at = path.lastIndexOf('/'); at > 0;) {
      const folder = most(path.slice(0, at + 1));
      const to = folder && `${folder}${path.slice(at + 1)}`;
      if (to && isWithin(folders, to)) return to;
      at = path.lastIndexOf('/', at - 1);
    }
    return undefined;
  };
  for (const { key, homes, first, target: found } of all) {
    const { list, id } = split(key);
    const holds = (name: (typeof names)[number], path: string) =>
      entriesOf(files[name].get(path), list).some((one) => idOf(one) === id);
    // One that both still have where it was is no longer listed on purpose.
    const still = homes.ours === homes.base && homes.theirs === homes.base;
    const target =
      first === undefined || isWithin(folders, first)
        ? first
        : ((still ? undefined : along(first)) ?? found ?? first);
    if (target === undefined) continue;
    for (const name of names) {
      const home = homes[name];
      if (home === undefined || home === target || holds(name, target)) {
        continue;
      }
      changed.add(name);
      const from = files[name].get(home)!;
      const entry = entriesOf(from, list).find((one) => idOf(one) === id);
      const rest = entriesOf(from, list).filter((one) => idOf(one) !== id);
      const others = Object.fromEntries(
        Object.entries(from.data as Plain).filter(([name]) => name !== list),
      );
      files[name].set(home, {
        ...from,
        data: rest.length > 0 ? { ...others, [list]: rest } : others,
      });
      const to = files[name].get(target);
      const inside = inModel(ours, target);
      files[name].set(target, {
        file:
          to?.file ??
          (inside.inside ? joinPath(versions[name].dir, inside.path) : target),
        data: {
          ...(isPlain(to?.data) ? to.data : {}),
          [list]: [...entriesOf(to, list), entry],
        },
      });
    }
  }
  // What else a file says goes with it, when the file itself went in a version.
  for (const name of names) {
    for (const [path, item] of [...files[name]]) {
      if (isWithin(folders, path) || !isPlain(item.data)) continue;
      const { ext, ...others } = item.data;
      const went =
        !(ours.dictionaries as readonly Item[]).some(
          (one) => dictionaryFile(ours, one.file, ours.dir) === path,
        ) ||
        !(theirs.dictionaries as readonly Item[]).some(
          (one) => dictionaryFile(theirs, one.file, ours.dir) === path,
        );
      const to = ext === undefined || !went ? undefined : along(path);
      if (to === undefined) continue;
      const there = files[name].get(to);
      if (isPlain(there?.data) && there.data.ext !== undefined) continue;
      changed.add(name);
      const inside = inModel(ours, to);
      files[name].set(path, { ...item, data: others });
      files[name].set(to, {
        file:
          there?.file ??
          (inside.inside ? joinPath(versions[name].dir, inside.path) : to),
        data: { ...(isPlain(there?.data) ? there.data : {}), ext },
      });
    }
  }
  // A file all of whose entries are elsewhere now is not one.
  for (const name of changed) {
    for (const [path, { data }] of files[name]) {
      const original = versions[name].dictionaries.some(
        (one) => (one.data as unknown) === data,
      );
      if (!original && isPlain(data) && Object.keys(data).length === 0) {
        files[name].delete(path);
      }
    }
  }
  const model = (name: (typeof names)[number]): ReadonlyModel =>
    changed.has(name)
      ? {
          ...versions[name],
          dictionaries: [
            ...files[name].values(),
          ] as unknown as ReadonlyModel['dictionaries'],
        }
      : versions[name];
  return { base: model('base'), ours: model('ours'), theirs: model('theirs') };
}

/** The ids of the relationships and the subtype members. */
const linkIds = (model: ReadonlyModel): Set<string> =>
  new Set([
    ...model.relationships.map(({ data }) => data.id),
    ...model.subtypes.flatMap(({ data }) => data.members.map(({ id }) => id)),
  ]);

/** Brings back the attributes the relationships `links` made, and their places in the keys. */
function madeBy(
  links: ReadonlySet<string>,
  here: ReadonlyModel,
  there: ReadonlyModel,
  side: MergeSide,
  add: (key: string, side: MergeSide) => void,
): void {
  for (const { data } of here.entities) {
    const other = there.entities.find((one) => one.data.id === data.id)?.data;
    for (const { id: attribute, migratedFrom = [] } of data.attributes) {
      if (!migratedFrom.some((from) => links.has(from.relationship))) continue;
      add(`entity:${data.id}/attribute:${attribute}`, side);
      for (const one of data.keys ?? []) {
        if (!one.attributes.includes(attribute)) continue;
        // A key goes when its last attribute does.
        const whole = !other?.keys?.some((held) => held.id === one.id);
        const at = `entity:${data.id}/key:${one.id}`;
        add(whole ? at : `${at}/attribute:${attribute}`, side);
      }
    }
  }
}

/**
 * What goes with an entity one version removed and `take` brings back: its
 * relationships, the attributes they made, and its places in the areas.
 */
function withRestored(
  take: ReadonlyMap<string, MergeSide>,
  versions: Record<MergeSide, ReadonlyModel>,
): Map<string, MergeSide> {
  const all = new Map(take);
  const add = (key: string, side: MergeSide) => {
    if (!all.has(key)) all.set(key, side);
  };
  for (const [key, side] of take) {
    const [, kind, id] =
      /^(entity:|relationship:|subtype:(?:[^/]+\/members:)?)([^/]+)$/.exec(
        key,
      ) ?? [];
    if (id === undefined) continue;
    if (kind !== 'entity:' && kind !== 'relationship:') {
      const there = versions[side === 'ours' ? 'theirs' : 'ours'];
      const subtype = kind === 'subtype:' ? id : key.slice(8, key.indexOf('/'));
      const find = (model: ReadonlyModel) =>
        model.subtypes.find(({ data }) => data.id === subtype)?.data;
      const here = find(versions[side]);
      if (here && !find(there)) {
        // A member is nothing without its subtype.
        add(`subtype:${subtype}`, side);
        const links = new Set(here.members.map((member) => member.id));
        madeBy(links, versions[side], there, side, add);
        continue;
      }
      if (kind === 'subtype:') continue;
    }
    if (kind !== 'entity:') {
      const has = (model: ReadonlyModel) => linkIds(model).has(id);
      const there = versions[side === 'ours' ? 'theirs' : 'ours'];
      if (has(versions[side]) && !has(there)) {
        madeBy(new Set([id]), versions[side], there, side, add);
      }
      continue;
    }
    const here = versions[side];
    const there = versions[side === 'ours' ? 'theirs' : 'ours'];
    const has = (model: ReadonlyModel) =>
      model.entities.some(({ data }) => data.id === id);
    if (!has(here) || has(there)) continue;
    const links = new Set<string>();
    const gone = new Set(there.relationships.map(({ data }) => data.id));
    for (const { data } of here.relationships) {
      if ((data.parent !== id && data.child !== id) || gone.has(data.id))
        continue;
      links.add(data.id);
      add(`relationship:${data.id}`, side);
    }
    for (const { data } of here.subtypes) {
      const members = data.members.filter(({ entity }) => entity === id);
      if (data.supertype === id) {
        add(`subtype:${data.id}`, side);
        for (const member of data.members) links.add(member.id);
      }
      for (const member of members) {
        links.add(member.id);
        add(`subtype:${data.id}/members:${member.id}`, side);
      }
    }
    madeBy(links, here, there, side, add);
    for (const { data } of here.subjectAreas) {
      if (data.entities.includes(id)) {
        add(`subject-area:${data.id}/entity:${id}`, side);
      }
    }
  }
  return all;
}

/** What names something neither version has any more goes: an entity's removal takes its places along. */
function pruned(model: Model, versions: readonly ReadonlyModel[]): void {
  const known = (list: 'entities' | 'relationships') =>
    new Set(versions.flatMap((one) => one[list].map(({ data }) => data.id)));
  const left = (list: 'entities' | 'relationships') => {
    const now = new Set(model[list].map(({ data }) => data.id));
    const was = known(list);
    // One that no version had is an error of the files, told as such.
    return (id: string) => now.has(id) || !was.has(id);
  };
  const entity = left('entities');
  const relationship = left('relationships');
  for (const item of model.subjectAreas) {
    if (!item.data.entities.every(entity)) {
      item.data = { ...item.data, entities: item.data.entities.filter(entity) };
    }
  }
  const areas = new Map(
    model.subjectAreas.map(({ data }) => [data.id, new Set(data.entities)]),
  );
  const hadArea = new Set(
    versions.flatMap((one) => one.subjectAreas.map(({ data }) => data.id)),
  );
  model.layouts = model.layouts.filter(
    ({ data: { subjectArea: id } }) =>
      id === undefined || areas.has(id) || !hadArea.has(id),
  );
  for (const item of model.layouts) {
    const members =
      item.data.subjectArea === undefined
        ? undefined
        : areas.get(item.data.subjectArea);
    const keep = <T>(of: Record<string, T>, test: (id: string) => boolean) =>
      Object.keys(of).every(test)
        ? of
        : Object.fromEntries(Object.entries(of).filter(([id]) => test(id)));
    const nodes = keep(
      item.data.nodes,
      (id) => entity(id) && (members === undefined || members.has(id)),
    );
    const { edges } = item.data;
    const links = edges && keep(edges, relationship);
    if (nodes !== item.data.nodes || links !== edges) {
      item.data = { ...item.data, nodes, ...(links && { edges: links }) };
    }
  }
}

/**
 * Merges what `ours` and `theirs` each changed since `base`: object by
 * object, attribute by attribute, field by field, by id. Only what both
 * changed in different ways is a conflict, and the model has ours there until
 * `take` or `prefer` says otherwise. Of layouts ours wins without a question.
 * Attributes made by a relationship follow the merged parent. The versions
 * are of one folder: a dictionary file one of them does not list, but still
 * has, must be given with it, or it is taken for removed. No `base`: the
 * versions have nothing in common. Pure; it changes none of the models.
 */
export function mergeModels(
  base: ReadonlyModel | undefined,
  ours: ReadonlyModel,
  theirs: ReadonlyModel,
  options: ModelMergeOptions = {},
): MergeResult {
  const bare = ours.manifest?.data.dictionaries === undefined;
  const full = withLists({ base: base ?? EMPTY, ours, theirs });
  const from = full.base!;
  ours = full.ours!;
  theirs = full.theirs!;
  const take = new Map(options.take);
  let run = mergeOnce(from, ours, theirs, take);
  // What was asked for a removed object goes with the answer: it is told on.
  const answered = (
    take.size > 0 ? mergeOnce(from, ours, theirs, new Map()) : run
  ).conflicts.filter(({ used }) => used);
  while (options.prefer) {
    const open = run.conflicts.filter(({ key }) => !take.has(key));
    if (open.length === 0) break;
    for (const one of open) {
      take.set(one.key, options.prefer);
      if (one.used && !answered.some(({ key }) => key === one.key)) {
        answered.push(one);
      }
    }
    run = mergeOnce(from, ours, theirs, take);
  }
  const conflicts = [...run.conflicts];
  for (const one of answered) {
    const taken = take.get(one.key);
    if (taken && !conflicts.some(({ key }) => key === one.key)) {
      conflicts.push({ ...one, taken });
    }
  }
  // One that came up with another answer goes with its own, and its answer
  // does what it did: it is told as long as it would be asked without that.
  for (const [key, taken] of take) {
    // One the merge never looked at does nothing.
    if (!run.used.has(key)) continue;
    if (conflicts.some((one) => one.key === key)) continue;
    const others = new Map(take);
    others.delete(key);
    const asked = mergeOnce(from, ours, theirs, others).conflicts.find(
      (one) => one.key === key,
    );
    if (asked) conflicts.push({ ...asked, taken });
  }
  /**
   * A part of a whole that was answered for: with the same side, or with the
   * one that removed the whole and so the part.
   */
  const settledWithin = (key: string) => {
    const sides = {
      ours: named(ours, ours.dir),
      theirs: named(theirs, ours.dir),
    };
    return (
      (sides.ours.has(key) || sides.theirs.has(key)) &&
      [...take].some(
        ([whole, side]) =>
          key.startsWith(`${whole}/`) &&
          (side === take.get(key) || !sides[side].has(whole)),
      )
    );
  };
  const { model } = run;
  const listed = model.manifest?.data.dictionaries;
  if (bare && model.manifest && listed && same(listed, DEFAULT_LIST)) {
    const data = { ...model.manifest.data };
    delete data.dictionaries;
    model.manifest = { ...model.manifest, data };
  }
  return {
    model,
    conflicts,
    // As it is read again: without the files it does not list.
    issues: validateModel({
      ...model,
      dictionaries: listedDictionaries(model),
    }),
    unknown: [...(options.take ?? new Map<string, MergeSide>()).keys()].filter(
      (key) =>
        !run.used.has(key) &&
        !conflicts.some((conflict) => conflict.key === key) &&
        !settledWithin(key),
    ),
  };
}

function mergeOnce(
  from: ReadonlyModel,
  ours: ReadonlyModel,
  theirs: ReadonlyModel,
  given: ReadonlyMap<string, MergeSide>,
): { model: Model; conflicts: MergeConflict[]; used: ReadonlySet<string> } {
  let versions: Three<ReadonlyModel> = { base: from, ours, theirs };
  const take = withRestored(given, { ours, theirs });
  const identifying = (one: ReadonlyModel) =>
    new Set(
      [...linkKinds(one)].flatMap(([id, kind]) =>
        kind === 'identifying' ? [id] : [],
      ),
    );
  const merger = new Merger(take, {
    ours: identifying(ours),
    theirs: identifying(theirs),
  });
  const model: Model = { ...EMPTY, dir: ours.dir };

  const taken = new Set<string>();
  /** The file of what was merged: the one ours has, unless only theirs moved it. */
  const place = (three: Three<Item>): string => {
    const paths = {
      base: three.base && inModel(from, three.base.file).path,
      ours: three.ours && inModel(ours, three.ours.file),
      theirs: three.theirs && inModel(theirs, three.theirs.file),
    };
    const moved = paths.ours?.path === paths.base ? paths.theirs : undefined;
    const { path, inside } = (moved ?? paths.ours ?? paths.theirs)!;
    const file = inside ? joinPath(ours.dir, path) : path;
    const [, stem = file, end = ''] = /^(.*?)(\.[^./]*)?$/s.exec(file) ?? [];
    let free = file;
    for (let n = 2; taken.has(free.toLowerCase()); n += 1) {
      free = `${stem}_${n}${end}`;
    }
    taken.add(free.toLowerCase());
    return free;
  };
  /** The items of the versions with one id, merged by `merge`. */
  const merged = (
    lists: Three<readonly Item[]>,
    idOfItem: (item: Item, side: ReadonlyModel) => string,
    merge: (id: string, three: Three) => unknown,
  ): Item[] => {
    const maps = {
      base: new Map(lists.base!.map((one) => [idOfItem(one, from), one])),
      ours: new Map(lists.ours!.map((one) => [idOfItem(one, ours), one])),
      theirs: new Map(lists.theirs!.map((one) => [idOfItem(one, theirs), one])),
    };
    const found: Item[] = [];
    for (const id of new Set([...maps.ours.keys(), ...maps.theirs.keys()])) {
      const three = each<Map<string, Item>, Item | undefined>(maps, (map) =>
        map!.get(id),
      );
      const data = merge(
        id,
        each(three, (item) => item?.data),
      );
      if (data !== undefined) found.push({ file: place(three), data });
    }
    return found;
  };

  const manifest = each(versions, (one) => one!.manifest as Item | undefined);
  if (manifest.ours ?? manifest.theirs) {
    const shown = (manifest.ours ?? manifest.theirs)!.data;
    const data = merger.object(
      {
        key: 'model',
        about: {
          kind: 'model',
          id: text(shown, 'id'),
          name: text(shown, 'name'),
        },
      },
      each(manifest, (item) => item?.data),
    );
    if (data !== undefined) {
      model.manifest = {
        file: place(manifest),
        data,
      } as Model['manifest'] & {};
    }
  }
  const [mine, other] = [ours, theirs].map((one) => named(one, ours.dir, true));
  const inBoth = new Set([...mine!.keys()].filter((key) => other!.has(key)));
  versions = rehomed(
    from,
    ours,
    theirs,
    dictionaryFolders(ours.dir, model.manifest),
  );
  from = versions.base!;
  ours = versions.ours!;
  theirs = versions.theirs!;
  const lists = model as unknown as Record<string, Item[]>;
  for (const [list, kind] of OBJECTS) {
    lists[list] = merged(
      each(versions, (one) => one![list] as readonly Item[]),
      ({ data }) => idOf(data),
      (id, three) =>
        merger.object(
          {
            key: `${kind}:${id}`,
            about: {
              kind,
              id,
              name: text(three.ours ?? three.theirs, 'name'),
            },
          },
          three,
        ),
    );
  }
  // The entries of a dictionary file are objects of their own; the file is not.
  lists.dictionaries = merged(
    each(versions, (one) => one!.dictionaries as readonly Item[]),
    // The full path: a model's own `dictionary/a.yaml` is not the shared one.
    ({ file }, side) => dictionaryFile(side, file, ours.dir),
    (path, three) => mergeEntries(merger, path, three),
  );
  // Where a box stands is not worth a question: ours, and theirs where ours left it.
  const quiet = new Merger(new Map());
  lists.layouts = merged(
    each(versions, (one) => one!.layouts as readonly Item[]),
    ({ data }) => text(data, 'subjectArea'),
    (id, three) => {
      const both = three.ours !== undefined && three.theirs !== undefined;
      return both
        ? quiet.object(
            { key: id, about: { kind: 'model', id, name: '' } },
            three,
          )
        : three.base !== undefined && same(three.base, three.ours)
          ? undefined
          : (three.ours ??
            (three.base === undefined ? three.theirs : undefined));
    },
  );
  pruned(model, [from, ours, theirs]);
  const settled = offKeys(model, [ours, theirs], take);

  const conflicts = merger.conflicts.filter((one) => !settled(one));
  for (const one of missing(model, from, { ours, theirs }, inBoth)) {
    if (conflicts.some(({ key }) => key === one.key)) continue;
    const taken = take.get(one.key);
    conflicts.push({ ...one, ...(taken && { taken }) });
  }
  return {
    model: withKept(
      followParents(
        withPlain(
          withoutDead(model, [from, ours, theirs], conflicts, given),
          conflicts,
          lostWork(model, from, [ours, theirs]),
        ),
        [ours, theirs],
      ),
      conflicts,
    ),
    conflicts,
    used: merger.used,
  };
}

/**
 * An attribute goes with the relationship or the subtype member that made it:
 * one side removed that, the other had it make more. One asked about stays.
 */
function withoutDead(
  model: Model,
  versions: readonly ReadonlyModel[],
  conflicts: readonly MergeConflict[],
  take: ReadonlyMap<string, MergeSide>,
): Model {
  const now = linkIds(model);
  const dead = new Set(
    versions.flatMap((one) => [...linkIds(one)].filter((id) => !now.has(id))),
  );
  if (dead.size === 0) return model;
  const asked = new Set([...conflicts.map(({ key }) => key), ...take.keys()]);
  const entities = model.entities.map((item) => {
    const gone = new Set<string>();
    const attributes = item.data.attributes.flatMap((one) => {
      const from = one.migratedFrom ?? [];
      const live = from.filter(({ relationship }) => !dead.has(relationship));
      if (
        live.length === from.length ||
        asked.has(`entity:${item.data.id}/attribute:${one.id}`)
      ) {
        return [one];
      }
      if (live.length > 0) return [{ ...one, migratedFrom: live }];
      gone.add(one.id);
      return [];
    });
    if (attributes.every((one, n) => one === item.data.attributes[n])) {
      if (attributes.length === item.data.attributes.length) return item;
    }
    const { keys, ...rest } = item.data;
    const left = keys?.flatMap((key) => {
      const ids = key.attributes.filter((id) => !gone.has(id));
      return ids.length === 0 ? [] : [{ ...key, attributes: ids }];
    });
    return {
      ...item,
      data: { ...rest, attributes, ...(left?.length && { keys: left }) },
    };
  });
  return { ...model, entities };
}

/**
 * A column the parent's key no longer makes, and that is to stay: a plain one
 * before the keys follow the parents, so that they keep it.
 */
function withPlain(
  model: Model,
  conflicts: readonly MergeConflict[],
  lost: ReturnType<typeof lostWork>,
): Model {
  const going = new Set(
    lost.flatMap(({ entity, attribute, roots }) =>
      roots.has(ITSELF) ? [`${entity}/${attribute}`] : [],
    ),
  );
  const stay = new Set(
    conflicts.flatMap(({ part, id, field, used, taken, ...one }) =>
      part?.kind === 'attribute' &&
      field === undefined &&
      !used &&
      going.has(`${id}/${part.id}`) &&
      one[taken ?? 'ours'] !== undefined &&
      (one.ours === undefined || one.theirs === undefined)
        ? [`${id}/${part.id}`]
        : [],
    ),
  );
  if (stay.size === 0) return model;
  const entities = model.entities.map((item) => ({
    ...item,
    data: {
      ...item.data,
      attributes: item.data.attributes.map((one) => {
        if (!stay.has(`${item.data.id}/${one.id}`)) return one;
        const plain = { ...one };
        delete plain.migratedFrom;
        delete plain.rolenamed;
        return plain;
      }),
    },
  }));
  return { ...model, entities };
}

/**
 * An attribute a conflict keeps is there, even when the parent key it came
 * from is not: then as a plain one. A rolename without an origin says nothing
 * and is no valid file.
 */
function withKept(model: Model, conflicts: readonly MergeConflict[]): Model {
  const kept = new Map<string, Plain[]>();
  for (const { part, id, field, taken = 'ours', used, ...one } of conflicts) {
    const data = one[taken];
    if (part?.kind !== 'attribute' || field !== undefined || used) continue;
    if (isPlain(data)) kept.set(id, [...(kept.get(id) ?? []), data]);
  }
  const links = linkIds(model);
  const without = (one: Plain, name: string): Plain =>
    Object.fromEntries(Object.entries(one).filter(([key]) => key !== name));
  const plain = (one: Plain): Plain =>
    one.rolenamed !== undefined && one.migratedFrom === undefined
      ? without(one, 'rolenamed')
      : one;
  const entities = model.entities.map((item) => {
    const mine = kept.get(item.data.id) ?? [];
    const list = item.data.attributes as unknown as Plain[];
    const added = mine.filter((one) => !list.some(({ id }) => id === one.id));
    const attributes = [
      ...list.map((one) => {
        const from = one.migratedFrom as { relationship: string }[] | undefined;
        if (!from || !mine.some(({ id }) => id === one.id)) return plain(one);
        // It stays, the relationship that made it does not.
        const live = from.filter(({ relationship }) => links.has(relationship));
        if (live.length === from.length) return one;
        return live.length > 0
          ? { ...one, migratedFrom: live }
          : plain(without(one, 'migratedFrom'));
      }),
      ...added.map((one) => plain(without(one, 'migratedFrom'))),
    ];
    if (
      attributes.length === list.length &&
      attributes.every((one, n) => one === list[n])
    ) {
      return item;
    }
    return {
      ...item,
      data: { ...item.data, attributes } as unknown as typeof item.data,
    };
  });
  return { ...model, entities };
}

/** The kind of each relationship; a subtype member identifies. */
const linkKinds = (one: ReadonlyModel) =>
  new Map<string, string>([
    ...one.relationships.map(({ data }) => [data.id, data.kind] as const),
    ...one.subtypes.flatMap(({ data }) =>
      data.members.map(({ id }) => [id, 'identifying'] as const),
    ),
  ]);

/**
 * A column is in the child's primary key because its relationship identifies.
 * Where the merged one does not, a column goes from that key that only the
 * version still identifying by it has there. Returns whether that settles a
 * conflict: what is left of the two keys is the same.
 */
function offKeys(
  model: Model,
  versions: readonly ReadonlyModel[],
  take: ReadonlyMap<string, MergeSide>,
): (conflict: MergeConflict) => boolean {
  const now = linkKinds(model);
  const sides = versions.map((one) => ({
    kinds: linkKinds(one),
    entities: new Map(one.entities.map(({ data }) => [data.id, data])),
  }));
  if (
    ![...now].some(
      ([id, kind]) =>
        kind !== 'identifying' &&
        sides.some((one) => one.kinds.get(id) === 'identifying'),
    )
  ) {
    return () => false;
  }
  const made = new Map(
    [
      ...sides.flatMap((one) => [...one.entities.values()]),
      ...model.entities.map(({ data }) => data),
    ].flatMap((data) =>
      data.attributes.map(
        (one) => [`${data.id}/${one.id}`, one.migratedFrom ?? []] as const,
      ),
    ),
  );
  const stays = (entity: string, key: string, id: string) => {
    const from = made.get(`${entity}/${id}`) ?? [];
    if (
      from.length === 0 ||
      from.some((one) => now.get(one.relationship) === 'identifying') ||
      take.has(`entity:${entity}/key:${key}`) ||
      take.has(`entity:${entity}/key:${key}/attribute:${id}`)
    ) {
      return true;
    }
    const having = sides.filter((one) =>
      one.entities
        .get(entity)
        ?.keys?.find((held) => held.id === key)
        ?.attributes.includes(id),
    );
    return !(
      having.length > 0 &&
      having.every((one) =>
        from.some(
          ({ relationship }) => one.kinds.get(relationship) === 'identifying',
        ),
      )
    );
  };
  for (const item of model.entities) {
    const { id: entity, keys = [] } = item.data;
    const left = keys.flatMap((key) => {
      if (key.kind !== 'primary') return [key];
      const held = key.attributes.filter((id) => stays(entity, key.id, id));
      if (held.length === key.attributes.length) return [key];
      return held.length === 0 ? [] : [{ ...key, attributes: held }];
    });
    if (
      left.every((key, n) => key === keys[n]) &&
      left.length === keys.length
    ) {
      continue;
    }
    const data = { ...item.data, keys: left };
    if (left.length === 0) delete (data as { keys?: unknown }).keys;
    item.data = data;
  }
  return ({ id: entity, part, field, ours, theirs }) => {
    if (part?.kind !== 'key' || field !== 'attributes') return false;
    const primary = sides.every(
      (one) =>
        one.entities.get(entity)?.keys?.find(({ id }) => id === part.id)
          ?.kind === 'primary',
    );
    if (!primary) return false;
    const left = (list: JsonValue | undefined) =>
      Array.isArray(list)
        ? list.filter((id) => stays(entity, part.id, String(id)))
        : list;
    return same(left(ours), left(theirs));
  };
}

/**
 * What one version removed, unchanged in the other, that the merged model
 * still names: a new relationship to a removed entity, a key with a removed
 * attribute, a use of a removed domain.
 */
function missing(
  model: ReadonlyModel,
  base: ReadonlyModel,
  versions: Record<MergeSide, ReadonlyModel>,
  /** What both versions listed, each in its own way. */
  inBoth: ReadonlySet<string>,
): MergeConflict[] {
  const dir = model.dir;
  const now = named(model, dir, true);
  const was = named(base, dir);
  const sides = {
    ours: named(versions.ours, dir),
    theirs: named(versions.theirs, dir),
  };
  /** The file of each entry the merged model has, listed or not. */
  const kept = new Map<string, string>(
    model.dictionaries.flatMap(({ file, data }) =>
      ENTRIES.flatMap(([list, kind]) =>
        (data[list] ?? []).map(({ id }) => [`${kind}:${id}`, file] as const),
      ),
    ),
  );
  const found = new Map<string, MergeConflict>();
  /** Asks for the entry of the list that has the file. */
  const needFile = (unlisted: string): void => {
    // It is there, in a file the model does not list any more.
    // The whole manifest: one that is not valid lists the default folder.
    const entry = [versions.ours, versions.theirs]
      .flatMap(({ manifest }) =>
        (manifest?.data.dictionaries ?? []).map((one) => ({
          one,
          data: { ...manifest!.data, dictionaries: [one] },
        })),
      )
      .find(({ data }) =>
        isWithin(dictionaryFolders(dir, { data }), unlisted),
      )?.one;
    if (entry !== undefined) return need(`model/dictionaries:${entry}`);
  };
  const need = (key: string | undefined): void => {
    if (key === undefined || now.has(key)) return;
    // The whole is asked for first; its parts come with it.
    const whole = /^entity:[^/]+(?=\/)/.exec(key)?.[0];
    if (whole !== undefined && !now.has(whole)) return need(whole);
    const unlisted = kept.get(key);
    if (unlisted !== undefined) return needFile(unlisted);
    const before = was.get(key);
    const ours = sides.ours.get(key);
    const theirs = sides.theirs.get(key);
    // What a relationship made is the relationship's.
    if (!before || (ours && theirs) || !(ours ?? theirs)) return;
    if (before.madeBy) {
      for (const id of before.madeBy) need(`link:${id}`);
      return;
    }
    if (before.within !== undefined && !now.has(before.within)) {
      return need(before.within);
    }
    const full = before.key ?? key;
    if (found.has(full)) return;
    found.set(full, {
      key: full,
      ...before.about,
      used: true,
      base: before.data as JsonValue,
      ...(ours && { ours: ours.data as JsonValue }),
      ...(theirs && { theirs: theirs.data as JsonValue }),
    });
  };
  const of = (kind: MergeKind, id: string | undefined) =>
    id === undefined ? undefined : `${kind}:${id}`;
  for (const { data } of model.relationships) {
    need(of('entity', data.parent));
    need(of('entity', data.child));
    if (data.parentKey) need(`entity:${data.parent}/key:${data.parentKey}`);
  }
  for (const { data } of model.subtypes) {
    need(of('entity', data.supertype));
    for (const { entity } of data.members) need(of('entity', entity));
    if (data.discriminator) {
      need(`entity:${data.supertype}/attribute:${data.discriminator}`);
    }
  }
  for (const { data } of model.entities) {
    for (const { attributes } of data.keys ?? []) {
      for (const id of attributes) need(`entity:${data.id}/attribute:${id}`);
    }
    for (const { domain, term } of data.attributes) {
      need(of('domain', domain));
      need(of('term', term));
    }
  }
  for (const { data } of model.entities) {
    const { schema } = data.physical ?? {};
    if (schema !== undefined && now.has('model/schemas')) {
      need(`model/schemas:${schema}`);
    }
  }
  for (const { data } of model.subjectAreas) {
    if (data.group !== undefined) need(`model/areaGroups:${data.group}`);
  }
  for (const { data } of listedDictionaries(model)) {
    for (const { words = [], domain } of data.terms ?? []) {
      need(of('domain', domain));
      for (const word of words) need(of('word', word));
    }
  }
  // What one side added or changed in a file the model does not list any more.
  const before = named(base, dir, true);
  const folders = dictionaryFolders(dir, model.manifest);
  for (const version of [versions.ours, versions.theirs]) {
    const has = named(version, dir, true);
    // Changed in a file no longer listed, while a copy that is listed was not.
    for (const { file, data } of model.dictionaries) {
      if (isWithin(folders, file)) continue;
      for (const [list, kind] of ENTRIES) {
        for (const one of data[list] ?? []) {
          const key = `${kind}:${one.id}`;
          const mine = has.get(key);
          if (
            now.has(key) &&
            mine?.about.file === file &&
            same(mine.data, one) &&
            !same(one, before.get(key)?.data) &&
            !same(one, now.get(key)!.data)
          ) {
            needFile(file);
          }
        }
      }
    }
    for (const key of kept.keys()) {
      const one = has.get(key);
      if (inBoth.has(key) || (one && !same(one.data, before.get(key)?.data))) {
        need(key);
      }
    }
  }
  for (const { entity, attribute, roots } of lostWork(model, base, [
    versions.ours,
    versions.theirs,
  ])) {
    for (const root of roots) {
      if (root !== ITSELF) need(root);
    }
    // Its place in the parent's key is gone, not the column there: asked as it is.
    const key = `entity:${entity}/attribute:${attribute}`;
    const [ours, theirs] = [sides.ours.get(key), sides.theirs.get(key)];
    const has = ours ?? theirs;
    if (!roots.has(ITSELF) || !has || found.has(key)) continue;
    found.set(key, {
      key,
      ...has.about,
      ...(ours && { ours: ours.data as JsonValue }),
      ...(theirs && { theirs: theirs.data as JsonValue }),
    });
  }
  return [...found.values()];
}

/** What an attribute has that a relationship did not give it. */
const MADE = new Set([
  'id',
  'name',
  'nameSource',
  'term',
  'domain',
  'type',
  'physical',
  'nullable',
  'scope',
  'migratedFrom',
  'rolenamed',
]);

/** A root of its own: nothing that can be brought back made the column go. */
const ITSELF = '';

/**
 * The attributes a relationship made that go although a version uses them: in a key made by hand, as a discriminator, with a
 * definition. With why they go (`roots`, as `missing` names them): the
 * relationship is gone, or the parent's column is, or it is in the parent's
 * key no more. An attribute made from such an attribute goes with it.
 */
function lostWork(
  model: ReadonlyModel,
  base: ReadonlyModel,
  versions: readonly ReadonlyModel[],
): { entity: string; attribute: string; roots: ReadonlySet<string> }[] {
  const now = linkIds(model);
  /** Of each link the parent, the key it takes, and whether it is in the child's key. */
  const links = new Map<
    string,
    { parent: string; key?: string; placed: boolean }
  >();
  for (const one of [base, ...versions, model]) {
    for (const { data } of one.relationships) {
      links.set(data.id, {
        parent: data.parent,
        placed: data.kind === 'identifying',
        ...(data.parentKey && { key: data.parentKey }),
      });
    }
    for (const { data } of one.subtypes) {
      for (const { id } of data.members) {
        links.set(id, { parent: data.supertype, placed: true });
      }
    }
  }
  const entities = new Map(model.entities.map(({ data }) => [data.id, data]));
  const were = new Map<
    string,
    (typeof base.entities)[number]['data']['attributes'][number]
  >(
    base.entities.flatMap(({ data }) =>
      data.attributes.map((one) => [`${data.id}/${one.id}`, one] as const),
    ),
  );
  const doomed = new Map<string, ReadonlySet<string>>();
  const whyGone = (relationship: string, attribute: string): string[] => {
    if (!now.has(relationship)) return [`link:${relationship}`];
    const link = links.get(relationship)!;
    const at = `${link.parent}/${attribute}`;
    const parent = entities.get(link.parent);
    if (!parent) return [];
    if (!parent.attributes.some(({ id }) => id === attribute)) {
      const made = were.get(at)?.migratedFrom ?? [];
      if (were.has(at) && made.length === 0) {
        return [`entity:${link.parent}/attribute:${attribute}`];
      }
      const dead = made.filter((from) => !now.has(from.relationship));
      return dead.length > 0
        ? dead.map((from) => `link:${from.relationship}`)
        : [ITSELF];
    }
    const roots = doomed.get(at);
    if (roots) return [...roots];
    const key = parent.keys?.find(({ id, kind }) =>
      link.key === undefined ? kind === 'primary' : id === link.key,
    );
    return key && !key.attributes.includes(attribute) ? [ITSELF] : [];
  };
  for (let before = -1; before !== doomed.size;) {
    before = doomed.size;
    for (const { id: entity, attributes } of entities.values()) {
      for (const { id, migratedFrom = [] } of attributes) {
        const at = `${entity}/${id}`;
        if (migratedFrom.length === 0 || doomed.has(at)) continue;
        const roots = migratedFrom.map((from) =>
          whyGone(from.relationship, from.attribute),
        );
        if (roots.every((one) => one.length > 0)) {
          doomed.set(at, new Set(roots.flat()));
        }
      }
    }
  }
  const lost = [];
  for (const { id: entity, attributes, keys = [] } of entities.values()) {
    for (const one of attributes) {
      const roots = doomed.get(`${entity}/${one.id}`);
      if (!roots) continue;
      // One that was there before went with its own relationship: asked by itself.
      if (
        were.has(`${entity}/${one.id}`) &&
        (one.migratedFrom ?? []).some((from) => !now.has(from.relationship))
      ) {
        continue;
      }
      const placed = (one.migratedFrom ?? []).some(
        ({ relationship }) => links.get(relationship)?.placed,
      );
      const worked =
        Object.keys(one).some((name) => !MADE.has(name)) ||
        Object.keys(one.physical ?? {}).some(
          (name) => name !== 'name' && name !== 'types',
        ) ||
        keys.some(
          ({ kind, attributes: held }) =>
            held.includes(one.id) && !(kind === 'primary' && placed),
        ) ||
        model.subtypes.some(
          ({ data: { supertype, discriminator } }) =>
            supertype === entity && discriminator === one.id,
        );
      if (worked) lost.push({ entity, attribute: one.id, roots });
    }
  }
  return lost;
}

/** The dictionary files the model lists; it may have been given others. */
function listedDictionaries(model: ReadonlyModel) {
  const folders = dictionaryFolders(model.dir, model.manifest);
  return model.dictionaries.filter(({ file }) => isWithin(folders, file));
}

/**
 * The objects and parts of a model that others name: by key, and by a name
 * without its place where that is all a reference has (`domain:a`, `link:a`),
 * then with its `key`. The model's files as one in `dir` has them; of what
 * is in a file it does not list only without `listed`.
 */
function named(model: ReadonlyModel, dir: string, listed = false) {
  const all = new Map<
    string,
    {
      data: unknown;
      key?: string;
      about: Place['about'] & { field?: string };
      madeBy?: readonly string[];
      /** What it is a part of and nothing without. */
      within?: string;
    }
  >();
  for (const { data } of model.relationships) {
    all.set(`link:${data.id}`, {
      key: `relationship:${data.id}`,
      data,
      about: { kind: 'relationship', id: data.id, name: data.name ?? '' },
    });
  }
  for (const { data } of model.subtypes) {
    all.set(`subtype:${data.id}`, {
      data,
      about: { kind: 'subtype', id: data.id, name: '' },
    });
    for (const member of data.members) {
      all.set(`link:${member.id}`, {
        within: `subtype:${data.id}`,
        key: `subtype:${data.id}/members:${member.id}`,
        data: member,
        about: {
          kind: 'subtype',
          id: data.id,
          name: '',
          field: `members:${member.id}`,
        },
      });
    }
  }
  if (model.manifest) {
    const { data } = model.manifest;
    const about = { kind: 'model' as const, id: data.id, name: data.name };
    const add = (name: string, of: unknown) =>
      all.set(`model/${name}`, { data: of, about: { ...about, field: name } });
    if (data.schemas?.length) add('schemas', data.schemas);
    for (const one of data.schemas ?? []) add(`schemas:${one.name}`, one);
    for (const one of data.areaGroups ?? []) add(`areaGroups:${one.id}`, one);
    for (const one of data.dictionaries ?? []) add(`dictionaries:${one}`, one);
  }
  for (const { data } of model.entities) {
    const about = { kind: 'entity' as const, id: data.id, name: data.name };
    all.set(`entity:${data.id}`, { data, about });
    for (const one of data.attributes) {
      all.set(`entity:${data.id}/attribute:${one.id}`, {
        data: one,
        about: {
          ...about,
          part: { kind: 'attribute', id: one.id, name: one.name },
        },
        ...(one.migratedFrom?.length && {
          madeBy: one.migratedFrom.map(({ relationship }) => relationship),
        }),
      });
    }
    for (const one of data.keys ?? []) {
      all.set(`entity:${data.id}/key:${one.id}`, {
        data: one,
        about: {
          ...about,
          part: { kind: 'key', id: one.id, name: one.name ?? '' },
        },
      });
    }
  }
  const own = listedDictionaries(model);
  const others = listed
    ? []
    : model.dictionaries.filter((one) => !own.includes(one));
  for (const { file, data } of [...others, ...own]) {
    const path = dictionaryFile(model, file, dir);
    for (const [list, kind] of ENTRIES) {
      for (const one of data[list] ?? []) {
        all.set(`${kind}:${one.id}`, {
          key: `${path}::${kind}:${one.id}`,
          data: one,
          about: {
            kind,
            id: one.id,
            name: one.name,
            file: path,
          },
        });
      }
    }
  }
  return all;
}

const ENTRIES = [
  ['words', 'word'],
  ['terms', 'term'],
  ['domains', 'domain'],
] as const;

function mergeEntries(merger: Merger, path: string, three: Three): unknown {
  const files = each(three, (data) => (isPlain(data) ? data : {}));
  const out: Record<string, unknown> = {};
  let left = 0;
  for (const [list, kind] of ENTRIES) {
    const entries = each(files, (file) =>
      Array.isArray(file![list]) ? (file![list] as readonly unknown[]) : [],
    );
    const maps = each(
      entries,
      (one) => new Map(one!.map((entry) => [idOf(entry), entry])),
    );
    const found: unknown[] = [];
    for (const id of new Set([...maps.ours.keys(), ...maps.theirs.keys()])) {
      const versions = each(maps, (map) => map!.get(id));
      const entry = merger.object(
        {
          key: `${path}::${kind}:${id}`,
          about: {
            kind,
            id,
            name: text(versions.ours ?? versions.theirs, 'name'),
            file: path,
          },
        },
        versions,
      );
      if (entry !== undefined) found.push(entry);
    }
    left += found.length;
    if (found.length > 0 || files.ours[list] !== undefined) out[list] = found;
  }
  const ext = merger.field(
    {
      key: `${path}::dictionary`,
      about: { kind: 'dictionary', id: path, name: '', file: path },
    },
    'ext',
    each(files, (file) => file!.ext),
  );
  if (ext !== undefined) out.ext = ext;
  // A file one version removed stays only for what stays of it.
  const gone = three.ours === undefined || three.theirs === undefined;
  return gone && three.base !== undefined && left === 0 && ext === undefined
    ? undefined
    : out;
}
