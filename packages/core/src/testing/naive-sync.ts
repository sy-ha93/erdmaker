import { slugify } from '../command/slug.js';
import { compareCodeUnits } from '../compare.js';
import type { ReadonlyModel } from '../model/types.js';

/**
 * A naive reference of `맞추기(E)` (F04 FR-02, FR-03, FR-05), written from
 * the spec apart from `command/sync/` and sharing none of its code (plan
 * 3.4). Ported from the analysis's `engine.mjs` and brought to the spec as
 * it is now: a cycle only on the walked path, the one-pass `R05` check and
 * value equality of a merge, sources sorted into pair order, values compared
 * in their canonical form, ids chosen after the removals, and the start
 * facts read from a start model. It scans the whole model for every
 * question and recurses over sources: for small test models only.
 */

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const own = (v: unknown, k: string): unknown =>
  isRec(v) && Object.hasOwn(v, k) ? v[k] : undefined;

const str = (v: unknown, k: string): string | undefined => {
  const x = own(v, k);
  return typeof x === 'string' ? x : undefined;
};

/** A link of the reference: a relationship, or a subtype member. */
export interface NaiveLink {
  id: string;
  parent: string | undefined;
  child: string | undefined;
  kind: string | undefined;
  identifying: boolean;
  m2m: boolean;
  optional: boolean;
  scope: string;
  parentKey: string | undefined;
  ok: boolean;
}

const KINDS = new Set(['identifying', 'non-identifying', 'many-to-many']);
const SCOPES = new Set(['both', 'logical', 'physical']);

const absentOr = (v: unknown, k: string, allowed?: Set<string>): boolean => {
  const x = own(v, k);
  if (x === undefined) return true;
  return typeof x === 'string' && (!allowed || allowed.has(x));
};

/** Every link of the model with a string id, relationships first. */
export function naiveLinks(model: ReadonlyModel): NaiveLink[] {
  const out: NaiveLink[] = [];
  for (const item of model.relationships) {
    const d: unknown = item?.data;
    const id = str(d, 'id');
    if (id === undefined) continue;
    const kind = own(d, 'kind');
    const card = own(d, 'cardinality');
    out.push({
      id,
      parent: str(d, 'parent'),
      child: str(d, 'child'),
      kind: typeof kind === 'string' && KINDS.has(kind) ? kind : undefined,
      identifying: kind === 'identifying',
      m2m: kind === 'many-to-many',
      optional:
        kind === 'non-identifying' && own(card, 'parent') === 'zero-or-one',
      scope: str(d, 'scope') ?? 'both',
      parentKey: str(d, 'parentKey'),
      ok:
        typeof kind === 'string' &&
        KINDS.has(kind) &&
        str(d, 'parent') !== undefined &&
        str(d, 'child') !== undefined &&
        absentOr(d, 'parentKey') &&
        absentOr(d, 'scope', SCOPES) &&
        (card === undefined ||
          (isRec(card) &&
            absentOr(card, 'parent', new Set(['one', 'zero-or-one'])))),
    });
  }
  for (const item of model.subtypes) {
    const d: unknown = item?.data;
    const members = own(d, 'members');
    if (!Array.isArray(members)) continue;
    for (const m of members) {
      if (!isRec(m)) continue;
      const id = str(m, 'id');
      if (id === undefined) continue;
      out.push({
        id,
        parent: str(d, 'supertype'),
        child: str(m, 'entity'),
        kind: 'subtype',
        identifying: true,
        m2m: false,
        optional: false,
        scope: str(d, 'scope') ?? 'both',
        parentKey: undefined,
        ok:
          str(d, 'supertype') !== undefined &&
          str(m, 'entity') !== undefined &&
          absentOr(d, 'scope', SCOPES),
      });
    }
  }
  return out;
}

const entitiesWith = (model: ReadonlyModel, id: string): Rec[] => {
  const out: Rec[] = [];
  for (const item of model.entities) {
    if (item && own(item.data, 'id') === id) out.push(item.data as Rec);
  }
  return out;
};

const keysOf = (e: Rec): unknown[] | undefined => {
  const k = own(e, 'keys');
  if (k === undefined) return [];
  return Array.isArray(k) ? k : undefined;
};

const attrsOf = (e: Rec): unknown[] => {
  const a = own(e, 'attributes');
  return Array.isArray(a) ? a : [];
};

const attrsWith = (e: Rec, id: string): Rec[] => {
  const out: Rec[] = [];
  for (const a of attrsOf(e)) if (isRec(a) && own(a, 'id') === id) out.push(a);
  return out;
};

/** The key ids a link selects, or `undefined` when it cannot be synced (FR-02). */
export function naiveSync(
  model: ReadonlyModel,
  link: NaiveLink,
): { parent: Rec; child: Rec; key: string[] } | undefined {
  const all = naiveLinks(model);
  let same = 0;
  for (const l of all) if (l.id === link.id) same += 1;
  if (same !== 1 || !link.ok) return undefined;
  const parents = entitiesWith(model, link.parent!);
  const children = entitiesWith(model, link.child!);
  if (parents.length !== 1 || children.length !== 1) return undefined;
  const parent = parents[0]!;
  const child = children[0]!;
  let key: string[] = [];
  if (!link.m2m) {
    const keys = keysOf(parent);
    if (!keys) return undefined;
    const found = keys.filter((k) =>
      link.parentKey === undefined
        ? own(k, 'kind') === 'primary'
        : own(k, 'id') === link.parentKey,
    );
    if (found.length !== 1) return undefined;
    const ids = own(found[0], 'attributes');
    if (str(found[0], 'id') === undefined || !Array.isArray(ids)) {
      return undefined;
    }
    if (ids.length === 0) return undefined;
    if (new Set(ids).size !== ids.length) return undefined;
    for (const a of ids) {
      if (typeof a !== 'string' || attrsWith(parent, a).length !== 1) {
        return undefined;
      }
    }
    key = ids as string[];
  }
  if (link.identifying) {
    const keys = keysOf(child);
    if (!keys) return undefined;
    if (keys.filter((k) => own(k, 'kind') === 'primary').length > 1) {
      return undefined;
    }
  }
  return { parent, child, key };
}

/** A name field or type field, read from an attribute. */
type Field =
  'name' | 'term' | 'physical.name' | 'domain' | 'type' | 'physical.types';
const NAME_FIELDS: Field[] = ['name', 'term', 'physical.name'];
const TYPE_FIELDS: Field[] = ['domain', 'type', 'physical.types'];

function getF(a: unknown, f: Field): unknown {
  if (f === 'physical.name') return own(own(a, 'physical'), 'name');
  if (f === 'physical.types') return own(own(a, 'physical'), 'types');
  return own(a, f);
}

/** The text of a value for comparing: `type` without key order, the rest with it. */
function sortedJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortedJson);
  if (!isRec(v)) return v;
  const out: Rec = {};
  for (const k of Object.keys(v).sort(compareCodeUnits)) {
    out[k] = sortedJson(v[k]);
  }
  return out;
}

const TYPE_ORDER = ['base', 'length', 'precision', 'scale'];

/** The canonical copy of a value of field `f`: `type` in schema order. */
function copyF(f: Field, v: unknown): unknown {
  if (v === undefined) return undefined;
  if (f === 'type' && isRec(v)) {
    const out: Rec = {};
    for (const k of TYPE_ORDER) if (Object.hasOwn(v, k)) out[k] = v[k];
    for (const k of Object.keys(v)) if (!TYPE_ORDER.includes(k)) out[k] = v[k];
    return JSON.parse(JSON.stringify(out));
  }
  return JSON.parse(JSON.stringify(v));
}

function sameF(f: Field, a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return a === b;
  const x = f === 'type' ? sortedJson(a) : a;
  const y = f === 'type' ? sortedJson(b) : b;
  return JSON.stringify(x) === JSON.stringify(y);
}

const ATTRIBUTE_ORDER = [
  'id',
  'name',
  'definition',
  'note',
  'scope',
  'term',
  'domain',
  'type',
  'nullable',
  'default',
  'validValues',
  'physical',
  'migratedFrom',
  'rolenamed',
  'nameSource',
  'ext',
];

/** `a` with its keys in schema order, the others after in their order. */
function ordered(a: Rec): Rec {
  const out: Rec = {};
  for (const k of ATTRIBUTE_ORDER) if (Object.hasOwn(a, k)) out[k] = a[k];
  for (const k of Object.keys(a))
    if (!ATTRIBUTE_ORDER.includes(k)) out[k] = a[k];
  return out;
}

/** A rolename given by a command (FR-05). */
export interface NaiveRolename {
  name: string;
  id?: string;
  physical?: { name?: string };
}

export interface NaiveRolenames {
  link: string;
  rolenames: ReadonlyMap<string, NaiveRolename>;
  clear: ReadonlySet<string>;
}

export interface NaiveUnmade {
  link: string;
  attribute: string;
  reason: 'self-reference' | 'name-clash';
  clash?: string;
}

export interface NaiveDiverged {
  attribute: string;
  first: { relationship: string; attribute: string };
  other: { relationship: string; attribute: string };
}

export type NaiveResult =
  | { ok: false; code: 'id-taken'; message: string }
  | {
      ok: true;
      /** The new entity data; the same object when nothing changed. */
      entity: Rec;
      changed: boolean;
      keysChanged: boolean;
      keyAttributesChanged: boolean;
      primaryDropped: boolean;
      originsChanged: boolean;
      unmade: NaiveUnmade[];
      diverged: NaiveDiverged[];
      frozen: string[];
    };

interface Pair {
  link: NaiveLink;
  a: string;
  src: Rec;
  parent: Rec;
  index: number;
}

const pk = (l: string, a: string) => `${l}\u0000${a}`;

/** Whether `origins` is a non-empty list of origin records with two strings. */
function goodOrigins(
  origins: unknown,
): origins is { relationship: string; attribute: string }[] {
  if (!Array.isArray(origins) || origins.length === 0) return false;
  return origins.every(
    (o) =>
      isRec(o) &&
      typeof o.relationship === 'string' &&
      typeof o.attribute === 'string',
  );
}

/** The well-formed origins in `origins`. */
function someOrigins(
  origins: unknown,
): { relationship: string; attribute: string }[] {
  if (!Array.isArray(origins)) return [];
  return origins.filter(
    (o): o is { relationship: string; attribute: string } =>
      isRec(o) &&
      typeof o.relationship === 'string' &&
      typeof o.attribute === 'string',
  );
}

/**
 * `맞추기(E)` of the entity `entityId` in `model`, the start facts read from
 * `start` (the model at the start of the sub-command).
 */
export function naiveReconcile(
  model: ReadonlyModel,
  start: ReadonlyModel,
  entityId: string,
  rolenameInput: readonly NaiveRolenames[] = [],
  suffixes?: Map<string, number>,
): NaiveResult {
  const found = entitiesWith(model, entityId);
  const unchanged = (e: Rec): Extract<NaiveResult, { ok: true }> => ({
    ok: true,
    entity: e,
    changed: false,
    keysChanged: false,
    keyAttributesChanged: false,
    primaryDropped: false,
    originsChanged: false,
    unmade: [],
    diverged: [],
    frozen: [],
  });
  if (found.length !== 1) return unchanged({});
  const E = found[0]!;
  if (!Array.isArray(own(E, 'attributes'))) return unchanged(E);
  const all = naiveLinks(model);
  const startLinks = naiveLinks(start);

  // 1. The wanted pairs, in link id order then key order.
  const incoming = all
    .filter((l) => l.child === entityId && naiveSync(model, l) !== undefined)
    .sort((x, y) => compareCodeUnits(x.id, y.id));
  const pairs: Pair[] = [];
  for (const l of incoming) {
    if (l.m2m) continue;
    const s = naiveSync(model, l)!;
    for (const a of s.key) {
      pairs.push({
        link: l,
        a,
        src: attrsWith(s.parent, a)[0]!,
        parent: s.parent,
        index: pairs.length,
      });
    }
  }
  const wanted = new Map(pairs.map((p) => [pk(p.link.id, p.a), p]));

  // Frozen attributes (FR-02).
  const attrs = attrsOf(E);
  const holders = new Map<string, Set<number>>();
  attrs.forEach((x, i) => {
    for (const o of someOrigins(own(x, 'migratedFrom'))) {
      const k = pk(o.relationship, o.attribute);
      if (!wanted.has(k)) continue;
      if (!holders.has(k)) holders.set(k, new Set());
      holders.get(k)!.add(i);
    }
  });
  const frozen = new Set<number>();
  attrs.forEach((x, i) => {
    const m = own(x, 'migratedFrom');
    if (m === undefined || !isRec(x)) return;
    if (!goodOrigins(m) || typeof own(x, 'id') !== 'string') {
      frozen.add(i);
      return;
    }
    for (const o of m) {
      const ls = all.filter((l) => l.id === o.relationship);
      if (ls.length === 0) continue;
      if (ls.length > 1) frozen.add(i);
      else if (!naiveSync(model, ls[0]!)) frozen.add(i);
      else if (ls[0]!.child !== entityId) frozen.add(i);
      const k = pk(o.relationship, o.attribute);
      if ((holders.get(k)?.size ?? 0) > 1) frozen.add(i);
    }
  });
  const filled = new Map<string, number | 'frozen'>();
  for (const i of frozen) {
    for (const o of someOrigins(own(attrs[i], 'migratedFrom'))) {
      filled.set(pk(o.relationship, o.attribute), 'frozen');
    }
  }

  // Work list: one entry per attribute of E, in order; new targets appended.
  interface Slot {
    old: unknown;
    id: string | undefined;
    /** A target: its pairs in pair order. */
    pairs?: Pair[];
    deleted?: boolean;
    rolenamed: boolean;
    names?: { name: unknown; term: unknown; pname: unknown };
    merged: Pair[];
    isNew?: boolean;
  }
  const slots: Slot[] = attrs.map((x, i) => {
    const slot: Slot = {
      old: x,
      id: str(x, 'id'),
      rolenamed: own(x, 'rolenamed') === true,
      merged: [],
    };
    if (frozen.has(i) || own(x, 'migratedFrom') === undefined) return slot;
    const kept: Pair[] = [];
    const seen = new Set<string>();
    for (const o of own(x, 'migratedFrom') as {
      relationship: string;
      attribute: string;
    }[]) {
      const k = pk(o.relationship, o.attribute);
      const p = wanted.get(k);
      if (p && !seen.has(k)) {
        seen.add(k);
        kept.push(p);
      }
    }
    kept.sort((p, q) => p.index - q.index);
    if (kept.length === 0) slot.deleted = true;
    else {
      slot.pairs = kept;
      for (const p of kept) filled.set(pk(p.link.id, p.a), i);
    }
    return slot;
  });

  // 3. Rolenames: clear, then give (a pair with both keeps the rolename).
  const given = new Map<string, NaiveRolename>();
  const clear = new Set<string>();
  for (const r of rolenameInput) {
    for (const a of r.clear) clear.add(pk(r.link, a));
    for (const [a, rn] of r.rolenames) given.set(pk(r.link, a), rn);
  }
  for (const k of clear) {
    if (given.has(k)) continue;
    const at = filled.get(k);
    if (typeof at !== 'number') continue;
    const s = slots[at]!;
    if (s.rolenamed) s.rolenamed = false;
  }
  const detached = new Map<string, NaiveRolename>();
  for (const p of pairs) {
    const k = pk(p.link.id, p.a);
    const rn = given.get(k);
    if (!rn) continue;
    const at = filled.get(k);
    if (at === 'frozen') continue;
    if (at === undefined) {
      detached.set(k, rn);
      continue;
    }
    const s = slots[at]!;
    if (s.pairs!.length === 1) {
      if (rn.id !== undefined && rn.id !== s.id) {
        return {
          ok: false,
          code: 'id-taken',
          message: `attribute "${s.id}" of entity "${entityId}" keeps its id: a rolename id is only for a new attribute`,
        };
      }
      s.rolenamed = true;
      s.names = {
        name: rn.name,
        term: undefined,
        pname: rn.physical?.name,
      };
    } else {
      s.pairs = s.pairs!.filter((q) => q !== p);
      filled.delete(k);
      detached.set(k, rn);
    }
  }

  // Roots, with this reconcile's decided sources for E.
  const decided = (): Map<
    string,
    { relationship: string; attribute: string }[]
  > => {
    const m = new Map<string, { relationship: string; attribute: string }[]>();
    for (const s of slots) {
      if (s.id === undefined) continue;
      if (s.deleted && !m.has(s.id)) m.set(s.id, []);
      if (s.pairs) {
        m.set(
          s.id,
          s.pairs.map((p) => ({ relationship: p.link.id, attribute: p.a })),
        );
      }
    }
    return m;
  };
  type Root = string | null;
  const rootOfOrigins = (
    origins: { relationship: string; attribute: string }[],
    bundles: Map<string, { relationship: string; attribute: string }[]>,
    path: Set<string>,
  ): Root => {
    if (origins.length === 0) return null;
    let root: Root | undefined;
    for (const o of origins) {
      const ls = all.filter((l) => l.id === o.relationship);
      if (ls.length !== 1 || ls[0]!.parent === undefined) return null;
      const ps = entitiesWith(model, ls[0]!.parent);
      if (ps.length !== 1) return null;
      const r = rootOfAttr(ls[0]!.parent, o.attribute, bundles, path);
      if (r === null || (root !== undefined && r !== root)) return null;
      root = r;
    }
    return root ?? null;
  };
  const rootOfAttr = (
    entity: string,
    id: string,
    bundles: Map<string, { relationship: string; attribute: string }[]>,
    path: Set<string>,
  ): Root => {
    const key = `${entity}\u0000${id}`;
    if (path.has(key)) return null;
    let origins: unknown;
    if (entity === entityId && bundles.has(id)) origins = bundles.get(id);
    else {
      const es = entitiesWith(model, entity);
      if (es.length !== 1) return null;
      const xs = attrsWith(es[0]!, id);
      if (xs.length !== 1) return null;
      origins = own(xs[0], 'migratedFrom');
      if (origins === undefined) return key;
    }
    if (!Array.isArray(origins) || origins.length === 0) return null;
    path.add(key);
    let root: Root | undefined;
    for (const o of origins) {
      const rel = own(o, 'relationship');
      const att = own(o, 'attribute');
      if (typeof rel !== 'string' || typeof att !== 'string') {
        root = null;
        break;
      }
      const ls = all.filter((l) => l.id === rel);
      if (ls.length !== 1 || ls[0]!.parent === undefined) {
        root = null;
        break;
      }
      const ps = entitiesWith(model, ls[0]!.parent);
      // FR-05: through E, an attribute this reconcile has decided is there,
      // a target it makes included, with its bundle's sources.
      const decidedHere = ls[0]!.parent === entityId && bundles.has(att);
      if (
        ps.length !== 1 ||
        (!decidedHere && attrsWith(ps[0]!, att).length !== 1)
      ) {
        root = null;
        break;
      }
      const r = rootOfAttr(ls[0]!.parent, att, bundles, path);
      if (r === null || (root !== undefined && r !== root)) {
        root = null;
        break;
      }
      root = r;
    }
    path.delete(key);
    return root ?? null;
  };

  // The names E will have: what step 6 writes for a target whose sources agree.
  const sourcesAgree = (s: Slot): boolean => {
    const fields = s.rolenamed ? TYPE_FIELDS : [...NAME_FIELDS, ...TYPE_FIELDS];
    return s.pairs!.every((p) =>
      fields.every((f) => sameF(f, getF(p.src, f), getF(s.pairs![0]!.src, f))),
    );
  };
  const willName = (s: Slot): unknown => {
    if (s.deleted) return undefined;
    if (s.names) return s.names.name;
    if (s.pairs && !s.rolenamed && sourcesAgree(s)) {
      return own(s.pairs[0]!.src, 'name');
    }
    return own(s.old, 'name');
  };
  const takenId = (id: string) => slots.some((s) => !s.deleted && s.id === id);
  // F03 FR-05: within one execute the suffix of a base only grows.
  const freeId = (base: string) => {
    if (!takenId(base)) return base;
    for (let n = suffixes?.get(base) ?? 2; ; n += 1)
      if (!takenId(`${base}_${n}`)) {
        suffixes?.set(base, n + 1);
        return `${base}_${n}`;
      }
  };

  // 4. The new pairs, in pair order.
  const unmade: NaiveUnmade[] = [];
  const firstNamed = (name: unknown): string | undefined => {
    for (const s of slots) if (!s.deleted && willName(s) === name) return s.id;
    return undefined;
  };
  for (const p of pairs) {
    const k = pk(p.link.id, p.a);
    if (filled.has(k)) continue;
    const rn = detached.get(k);
    if (rn) {
      let id: string;
      if (rn.id !== undefined) {
        if (takenId(rn.id)) {
          return {
            ok: false,
            code: 'id-taken',
            message: `attribute id "${rn.id}" is already used in entity "${entityId}"`,
          };
        }
        id = rn.id;
      } else {
        let base = '';
        if (rn.physical?.name !== undefined) base = slugify(rn.physical.name);
        if (base === '') base = slugify(rn.name);
        if (base === '') base = 'attribute';
        id = freeId(base);
      }
      slots.push({
        old: undefined,
        id,
        pairs: [p],
        rolenamed: true,
        names: { name: rn.name, term: undefined, pname: rn.physical?.name },
        merged: [],
        isNew: true,
      });
      filled.set(k, slots.length - 1);
      continue;
    }
    if (p.link.parent === entityId) {
      unmade.push({
        link: p.link.id,
        attribute: p.a,
        reason: 'self-reference',
      });
      continue;
    }
    const bundles = decided();
    const srcRoot = rootOfAttr(str(p.parent, 'id')!, p.a, bundles, new Set());
    const candidates = slots.filter(
      (s) =>
        s.pairs &&
        !s.rolenamed &&
        srcRoot !== null &&
        willName(s) === own(p.src, 'name') &&
        rootOfOrigins(
          s.pairs.map((q) => ({ relationship: q.link.id, attribute: q.a })),
          bundles,
          new Set(),
        ) === srcRoot,
    );
    if (candidates.length === 1) {
      const c = candidates[0]!;
      const same = c.pairs!.every((q) =>
        [...NAME_FIELDS, ...TYPE_FIELDS].every((f) =>
          sameF(f, getF(q.src, f), getF(p.src, f)),
        ),
      );
      if (same) {
        c.pairs = [...c.pairs!, p].sort((x, y) => x.index - y.index);
        c.merged.push(p);
        filled.set(k, slots.indexOf(c));
        continue;
      }
    }
    const clash = firstNamed(own(p.src, 'name'));
    if (clash === undefined) {
      slots.push({
        old: undefined,
        id: freeId(p.a),
        pairs: [p],
        rolenamed: false,
        merged: [],
        isNew: true,
      });
      filled.set(k, slots.length - 1);
    } else {
      unmade.push({
        link: p.link.id,
        attribute: p.a,
        reason: 'name-clash',
        clash,
      });
    }
  }

  // 5. The primary key.
  const startEntity = entitiesWith(start, entityId);
  const identifyingAtStart = (id: string): boolean => {
    const ls = startLinks.filter((l) => l.id === id);
    return ls.length === 1 && ls[0]!.identifying;
  };
  const hadIdentifying = (id: string): boolean => {
    if (startEntity.length !== 1) return false;
    const xs = attrsWith(startEntity[0]!, id);
    if (xs.length === 0) return false;
    return someOrigins(own(xs[0], 'migratedFrom')).some((o) =>
      identifyingAtStart(o.relationship),
    );
  };
  const oldKeys = keysOf(E);
  const deletedIds = new Set(
    slots.filter((s) => s.deleted && s.id !== undefined).map((s) => s.id!),
  );
  const planKeys = (): unknown[] | undefined => {
    if (!oldKeys) return undefined;
    const targets = slots
      .filter((s) => s.pairs && s.pairs.length > 0)
      .sort((x, y) => x.pairs![0]!.index - y.pairs![0]!.index);
    const into: string[] = [];
    const outOf = new Set<string>();
    for (const t of targets) {
      if (t.pairs!.some((q) => q.link.identifying)) into.push(t.id!);
      else if (!t.isNew && hadIdentifying(t.id!)) outOf.add(t.id!);
    }
    let keys = oldKeys.map((k) => {
      if (!isRec(k) || !Array.isArray(k.attributes)) return k;
      const drop = (a: unknown) =>
        typeof a === 'string' &&
        (deletedIds.has(a) || (k.kind === 'primary' && outOf.has(a)));
      if (!k.attributes.some(drop)) return k;
      return { ...k, attributes: k.attributes.filter((a) => !drop(a)) };
    });
    keys = keys.filter(
      (k) =>
        !(isRec(k) && Array.isArray(k.attributes) && k.attributes.length === 0),
    );
    if (into.length > 0) {
      let at = keys.findIndex((k) => own(k, 'kind') === 'primary');
      if (at < 0) {
        const ids = new Set(keys.map((k) => own(k, 'id')));
        let id = 'pk';
        for (let n = 2; ids.has(id); n += 1) id = `pk_${n}`;
        keys.push({ id, kind: 'primary', attributes: [] });
        at = keys.length - 1;
      }
      const key = keys[at] as Rec;
      const held = key.attributes as unknown[];
      const add = into.filter((a) => !held.includes(a));
      if (add.length > 0) keys[at] = { ...key, attributes: [...held, ...add] };
    }
    return keys;
  };
  let keys = planKeys();
  // The one-pass check of the merges against R05.
  const primaryIds = (ks: unknown[] | undefined): unknown[] | undefined => {
    const first = ks?.find((k) => own(k, 'kind') === 'primary');
    const ids = own(first, 'attributes');
    return Array.isArray(ids) ? ids : undefined;
  };
  const whole = primaryIds(keys);
  let withdrew = false;
  for (const s of slots) {
    if (s.merged.length === 0) continue;
    if (!whole || whole.length !== 1 || whole[0] !== s.id) continue;
    if (!s.pairs!.some((q) => q.link.kind === 'non-identifying')) continue;
    for (const q of s.merged) {
      s.pairs = s.pairs!.filter((x) => x !== q);
      unmade.push({
        link: q.link.id,
        attribute: q.a,
        reason: 'name-clash',
        clash: firstNamed(own(q.src, 'name')),
      });
    }
    s.merged = [];
    withdrew = true;
  }
  if (withdrew) {
    unmade.sort(
      (x, y) =>
        wanted.get(pk(x.link, x.attribute))!.index -
        wanted.get(pk(y.link, y.attribute))!.index,
    );
    keys = planKeys();
  }

  // 6. Values.
  const diverged: NaiveDiverged[] = [];
  const entityScope = str(E, 'scope') ?? 'both';
  const outAttrs: unknown[] = [];
  let changed = false;
  let originsChanged = false;
  const keyIds = new Set<unknown>();
  for (const k of [...(oldKeys ?? []), ...(keys ?? [])]) {
    const ids = own(k, 'attributes');
    if (Array.isArray(ids)) for (const a of ids) keyIds.add(a);
  }
  let keyAttrChanged = false;
  for (const s of slots) {
    if (s.deleted) {
      changed = true;
      originsChanged = true;
      if (keyIds.has(s.id)) keyAttrChanged = true;
      continue;
    }
    if (!s.pairs) {
      outAttrs.push(s.old);
      continue;
    }
    const old = (s.old ?? {}) as Rec;
    const next: Rec = { ...old };
    next.id = s.id;
    const write = (f: Field, v: unknown) => {
      if (f === 'physical.name' || f === 'physical.types') {
        const phys: Rec = isRec(next.physical) ? { ...next.physical } : {};
        const k = f === 'physical.name' ? 'name' : 'types';
        if (v === undefined) delete phys[k];
        else phys[k] = copyF(f, v);
        if (Object.keys(phys).length === 0) delete next.physical;
        else
          next.physical = {
            ...(phys.name !== undefined ? { name: phys.name } : {}),
            ...(phys.types !== undefined ? { types: phys.types } : {}),
            ...Object.fromEntries(
              Object.entries(phys).filter(
                ([key]) => key !== 'name' && key !== 'types',
              ),
            ),
          };
      } else if (v === undefined) delete next[f];
      else next[f] = copyF(f, v);
    };
    if (s.names) {
      write('name', s.names.name);
      write('term', s.names.term);
      write('physical.name', s.names.pname);
    }
    if (s.rolenamed) next.rolenamed = true;
    else if (own(old, 'rolenamed') === true) delete next.rolenamed;
    const src = s.pairs[0]!.src;
    const fields = s.rolenamed ? TYPE_FIELDS : [...NAME_FIELDS, ...TYPE_FIELDS];
    let other: Pair | undefined;
    for (const q of s.pairs) {
      if (fields.some((f) => !sameF(f, getF(q.src, f), getF(src, f)))) {
        other = q;
        break;
      }
    }
    if (other) {
      diverged.push({
        attribute: s.id!,
        first: { relationship: s.pairs[0]!.link.id, attribute: s.pairs[0]!.a },
        other: { relationship: other.link.id, attribute: other.a },
      });
    } else {
      for (const f of fields) write(f, getF(src, f));
      const required = s.pairs.some(
        (q) =>
          q.link.identifying ||
          (q.link.kind === 'non-identifying' && !q.link.optional),
      );
      if (required) next.nullable = false;
      else delete next.nullable;
      const scopes = new Set(s.pairs.map((q) => q.link.scope));
      const scope =
        scopes.size === 1 && (scopes.has('physical') || scopes.has('logical'))
          ? [...scopes][0]
          : undefined;
      if (scope !== undefined && entityScope === 'both') next.scope = scope;
      else delete next.scope;
    }
    next.migratedFrom = s.pairs.map((q) => ({
      relationship: q.link.id,
      attribute: q.a,
    }));
    const oldOrigins = own(old, 'migratedFrom');
    const sameOrigins =
      Array.isArray(oldOrigins) &&
      oldOrigins.length === s.pairs.length &&
      s.pairs.every(
        (q, i) =>
          own(oldOrigins[i], 'relationship') === q.link.id &&
          own(oldOrigins[i], 'attribute') === q.a,
      );
    if (!sameOrigins) originsChanged = true;
    const managed: Field[] = [...NAME_FIELDS, ...TYPE_FIELDS];
    const fieldChanged = managed.some(
      (f) => !sameF(f, getF(old, f), getF(next, f)),
    );
    const nullableOld = own(old, 'nullable') === false;
    const nullableNew = own(next, 'nullable') === false;
    const same =
      !s.isNew &&
      sameOrigins &&
      !fieldChanged &&
      nullableOld === nullableNew &&
      own(old, 'scope') === own(next, 'scope') &&
      (own(old, 'rolenamed') === true) === s.rolenamed;
    if (same) {
      outAttrs.push(s.old);
      continue;
    }
    changed = true;
    if (keyIds.has(s.id) && (s.isNew || fieldChanged || !sameOrigins)) {
      keyAttrChanged = true;
    }
    outAttrs.push(ordered(next));
  }
  const keysSame = JSON.stringify(oldKeys ?? []) === JSON.stringify(keys ?? []);
  if (!keysSame) changed = true;
  const primaries = (ks: unknown[] | undefined) =>
    (ks ?? []).filter((k) => own(k, 'kind') === 'primary').length;
  const frozenIds = [...frozen]
    .sort((x, y) => x - y)
    .map((i) => str(attrs[i], 'id')!)
    .filter((x) => x !== undefined);
  if (!changed) {
    return { ...unchanged(E), unmade, diverged, frozen: frozenIds };
  }
  const entity: Rec = { ...E, attributes: outAttrs };
  // Keys that are not a list are left as they are.
  if (oldKeys && !keysSame) {
    if (keys && keys.length > 0) entity.keys = keys;
    else delete entity.keys;
  }
  return {
    ok: true,
    entity,
    changed: true,
    keysChanged: !keysSame,
    keyAttributesChanged: keyAttrChanged,
    primaryDropped: primaries(oldKeys) >= 2 && primaries(keys) <= 1,
    originsChanged,
    unmade,
    diverged,
    frozen: frozenIds,
  };
}

export type NaivePhaseResult =
  | { ok: false; code: 'id-taken' | 'validation'; message: string }
  | { ok: 'endless' }
  | {
      ok: true;
      model: ReadonlyModel;
      /** The entities reconciled, in id order. */
      reached: string[];
    };

const BROKE = 'The command would break the model: ';

/**
 * The reconcile phase of one sub-command (F04 FR-04), naively and to the
 * letter: a plain set of queued ids, the first in code unit order taken
 * each time (sorting the set), reconciled from the model as it is then. One
 * that changes goes back in; one whose keys or key attributes changed brings
 * the children of its outgoing links in. When the set is empty, every
 * entity reached whose last reconcile came before the last change of any
 * source list goes back in (the closing of FR-04, Phase 4 review C1); the
 * phase ends when none does. After `bound` changes the phase is `endless`. Then the two end checks: a diverged
 * bundle, then a frozen attribute that no longer follows a source it agreed
 * with at the start (`start`, the model at the start of the sub-command).
 */
export function naivePhase(
  model: ReadonlyModel,
  start: ReadonlyModel,
  marks: readonly string[],
  rolenames: readonly NaiveRolenames[] = [],
  bound = 100,
): NaivePhaseResult {
  let current = model;
  /** The entities queued, as a plain set: the first id is found by sorting it. */
  const pending = new Set<string>(marks);
  const reached = new Set<string>();
  const suffixes = new Map<string, Map<string, number>>();
  const memoryOf = (id: string) => {
    let m = suffixes.get(id);
    if (!m) suffixes.set(id, (m = new Map()));
    return m;
  };
  const put = (id: string, data: Rec) => {
    const entities = current.entities.map((item) =>
      item && own(item.data, 'id') === id
        ? { file: item.file, data: data as never }
        : item,
    );
    current = { ...current, entities };
  };
  /** Source lists changed so far, and the count at each entity's last reconcile (FR-04 닫기). */
  let origins = 0;
  const lastAt = new Map<string, number>();
  let changes = 0;
  for (;;) {
    if (pending.size === 0) {
      // Closing: an entity reconciled before the last change of a source list goes again.
      for (const id of reached) {
        if ((lastAt.get(id) ?? -1) < origins) pending.add(id);
      }
      if (pending.size === 0) break;
    }
    const id = [...pending].sort(compareCodeUnits)[0]!;
    pending.delete(id);
    if (entitiesWith(current, id).length !== 1) continue;
    reached.add(id);
    const result = naiveReconcile(current, start, id, rolenames, memoryOf(id));
    if (!result.ok) return result;
    if (!result.changed) {
      lastAt.set(id, origins);
      continue;
    }
    put(id, result.entity);
    if (result.originsChanged) origins += 1;
    lastAt.set(id, origins);
    pending.add(id);
    if (result.keysChanged || result.keyAttributesChanged) {
      for (const link of naiveLinks(current)) {
        if (link.parent !== id || link.child === undefined) continue;
        pending.add(link.child);
      }
    }
    changes += 1;
    if (changes > bound) return { ok: 'endless' };
  }
  const order = [...reached].sort(compareCodeUnits);
  const links = naiveLinks(current);
  const parentOf = (link: string) => links.find((l) => l.id === link)?.parent;
  const last = new Map<string, Extract<NaiveResult, { ok: true }>>();
  for (const id of order) {
    const result = naiveReconcile(current, start, id, rolenames, new Map());
    if (result.ok) last.set(id, result);
  }
  for (const id of order) {
    const d = last.get(id)?.diverged[0];
    if (!d) continue;
    return {
      ok: false,
      code: 'validation',
      message: `${BROKE}attribute "${d.attribute}" of entity "${id}" would get different values from "${d.first.relationship}" (${parentOf(d.first.relationship)}.${d.first.attribute}) and "${d.other.relationship}" (${parentOf(d.other.relationship)}.${d.other.attribute}): give one of them a rolename`,
    };
  }
  for (const id of order) {
    const frozen = new Set(last.get(id)?.frozen ?? []);
    if (frozen.size === 0) continue;
    const E = entitiesWith(current, id)[0]!;
    const then = entitiesWith(start, id);
    for (const x of attrsOf(E)) {
      if (!isRec(x) || !frozen.has(own(x, 'id') as string)) continue;
      const fields =
        own(x, 'rolenamed') === true
          ? TYPE_FIELDS
          : [...NAME_FIELDS, ...TYPE_FIELDS];
      for (const o of someOrigins(own(x, 'migratedFrom'))) {
        const same = links.filter((l) => l.id === o.relationship);
        if (same.length !== 1 || !naiveSync(current, same[0]!)) continue;
        const parent = same[0]!.parent!;
        const source = attrsWith(
          entitiesWith(current, parent)[0]!,
          o.attribute,
        );
        const now =
          source.length === 1 &&
          fields.every((f) => sameF(f, getF(x, f), getF(source[0], f)));
        if (now) continue;
        const xs =
          then.length === 1
            ? attrsWith(then[0]!, own(x, 'id') as string)[0]
            : undefined;
        const ps = entitiesWith(start, parent);
        const ss =
          ps.length === 1 ? attrsWith(ps[0]!, o.attribute)[0] : undefined;
        if (!xs || !ss) continue;
        if (!fields.every((f) => sameF(f, getF(xs, f), getF(ss, f)))) continue;
        return {
          ok: false,
          code: 'validation',
          message: `${BROKE}attribute "${String(own(x, 'id'))}" of entity "${id}" cannot follow "${o.relationship}" (${parent}.${o.attribute}) because another relationship it comes from is broken: repair or remove that relationship first`,
        };
      }
    }
  }
  return { ok: true, model: current, reached: order };
}
