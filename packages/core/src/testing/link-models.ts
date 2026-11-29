import type {
  AttributeData,
  EntityData,
  KeyData,
  Model,
  ModelItem,
  RelationshipData,
  SubtypeData,
} from '../model/types.js';
import { entityItem, handModel } from './editing.js';

/**
 * Hand-made models with relationships and subtypes for the F04 tests
 * (plan 3.1). Every attribute's type is `{ base: integer }` unless given
 * (spec section 6). The models hold no migrated attribute unless a case
 * adds one: they are what a reconcile starts from.
 */

/** An attribute `{ id, name: id, type: integer }` with `extra`. */
export const attr = (
  id: string,
  extra: Partial<AttributeData> = {},
): AttributeData => ({
  id,
  name: id,
  type: { base: 'integer' },
  ...extra,
});

/** A key `[id, kind, attributes]` as data. */
export type KeySpec = [string, KeyData['kind'], string[]];

/** An entity with these attributes (ids or data) and keys. */
export function entity(
  id: string,
  attributes: (string | AttributeData)[],
  keys: KeySpec[] = [],
  extra: Partial<EntityData> = {},
): ModelItem<EntityData> {
  const data: Partial<EntityData> = {
    attributes: attributes.map((a) => (typeof a === 'string' ? attr(a) : a)),
    ...extra,
  };
  if (keys.length > 0) {
    data.keys = keys.map(([key, kind, held]) => ({
      id: key,
      kind,
      attributes: held,
    }));
  }
  return entityItem(id, data);
}

/** A relationship item at `relationships/<id>.yaml`. */
export const rel = (
  id: string,
  kind: RelationshipData['kind'],
  parent: string,
  child: string,
  extra: Partial<RelationshipData> = {},
): ModelItem<RelationshipData> => ({
  file: `relationships/${id}.yaml`,
  data: { id, kind, parent, child, ...extra },
});

/** A subtype item at `subtypes/<id>.yaml` with members `[member id, entity]`. */
export const sub = (
  id: string,
  supertype: string,
  members: [string, string][],
  extra: Partial<SubtypeData> = {},
): ModelItem<SubtypeData> => ({
  file: `subtypes/${id}.yaml`,
  data: {
    id,
    supertype,
    members: members.map(([member, entity]) => ({ id: member, entity })),
    ...extra,
  },
});

/** An origin `{ relationship, attribute }`. */
export const from = (relationship: string, attribute: string) => ({
  relationship,
  attribute,
});

/**
 * PC (spec section 6): `p` (`id`, `nm`, PK `[id]`) and `c` (`seq`, PK
 * `[seq]`), with the relationships given.
 */
export const pc = (
  relationships: ModelItem<RelationshipData>[] = [],
  partial: Partial<Model> = {},
): Model =>
  handModel({
    entities: [
      entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
      entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
    ],
    relationships,
    ...partial,
  });

/**
 * The chain of spec section 6 before anything migrated: `a` (`id`, PK
 * `[id]`), `b`, `c`, `d` without attributes, and `a_b` (identifying),
 * `b_c` (identifying), `b_d` (non-identifying).
 */
export const chainModel = (): Model =>
  handModel({
    entities: [
      entity('a', ['id'], [['pk', 'primary', ['id']]]),
      entity('b', []),
      entity('c', []),
      entity('d', []),
    ],
    relationships: [
      rel('a_b', 'identifying', 'a', 'b'),
      rel('b_c', 'identifying', 'b', 'c'),
      rel('b_d', 'non-identifying', 'b', 'd'),
    ],
  });

/**
 * The diamond of AC-03: identifying `z` (`p` → `c`, `scope: physical`),
 * `m` (`p` → `b`) and `a` (`b` → `c`), every migration made: `b.id` from
 * `m`, and `c.id` merged from `a` and `z`.
 */
export const diamondModel = (): Model =>
  handModel({
    entities: [
      entity(
        'b',
        [attr('id', { nullable: false, migratedFrom: [from('m', 'id')] })],
        [['pk', 'primary', ['id']]],
      ),
      entity(
        'c',
        [
          attr('id', {
            nullable: false,
            migratedFrom: [from('a', 'id'), from('z', 'id')],
          }),
        ],
        [['pk', 'primary', ['id']]],
      ),
      entity('p', ['id'], [['pk', 'primary', ['id']]]),
    ],
    relationships: [
      rel('a', 'identifying', 'b', 'c'),
      rel('m', 'identifying', 'p', 'b'),
      rel('z', 'identifying', 'p', 'c', { scope: 'physical' }),
    ],
  });

/**
 * Three entities `e1`, `e2`, `e3`, each with the attribute `id` named
 * `ID` as its whole primary key (AC-15, "모든 엔터티의 PK가 name이 같은
 * id"), and no relationship.
 */
export const sameIdModel = (): Model =>
  handModel({
    entities: ['e1', 'e2', 'e3'].map((id) =>
      entity(id, [attr('id', { name: 'ID' })], [['pk', 'primary', ['id']]]),
    ),
  });

const NAMES = ['id', 'x', 'y', 'nm'];
const KINDS: RelationshipData['kind'][] = [
  'identifying',
  'non-identifying',
  'non-identifying',
  'many-to-many',
];

/**
 * A small random model for comparing `reconcile` with the naive reference
 * (plan 3.4, 4.2): at most 6 entities and 8 links, with self-references,
 * composite and alternate keys, names that clash, members, links with a
 * missing end or a shared id, and migrated attributes whose sources may be
 * right, out of order, stale or of links that cannot be synced.
 */
export function randomLinkModel(random: {
  int(min: number, max: number): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
}): Model {
  const count = random.int(2, 6);
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) ids.push(`e${i}`);
  const links: { id: string; parent: string; child: string }[] = [];
  const relationships: ModelItem<RelationshipData>[] = [];
  const linkCount = random.int(1, 8);
  for (let i = 0; i < linkCount; i += 1) {
    const parent = random.chance(0.05) ? 'gone' : random.pick(ids);
    const child = random.chance(0.15) ? parent : random.pick(ids);
    const id = random.chance(0.05) && links.length > 0 ? links[0]!.id : `l${i}`;
    const kind = random.pick(KINDS);
    const extra: Partial<RelationshipData> = {};
    if (kind !== 'many-to-many') {
      if (random.chance(0.2)) extra.parentKey = 'ak';
      if (kind === 'non-identifying' && random.chance(0.3)) {
        extra.cardinality = { parent: 'zero-or-one' };
      }
    }
    if (random.chance(0.2))
      extra.scope = random.pick(['physical', 'logical'] as const);
    relationships.push(rel(id, kind, parent, child, extra));
    links.push({ id, parent, child });
  }
  const subtypes: ModelItem<SubtypeData>[] = [];
  if (random.chance(0.3)) {
    const supertype = random.pick(ids);
    const member = random.pick(ids);
    subtypes.push(sub('st', supertype, [['m0', member]]));
    links.push({ id: 'm0', parent: supertype, child: member });
  }
  const entities: ModelItem<EntityData>[] = [];
  for (const id of ids) {
    const attributes: AttributeData[] = [];
    const own = random.int(1, 3);
    for (let a = 0; a < own; a += 1) {
      const name = random.pick(NAMES);
      attributes.push(
        attr(`${name}${a}`, {
          name,
          ...(random.chance(0.2) ? { type: { base: 'string' } } : {}),
          ...(random.chance(0.2)
            ? { physical: { name: name.toUpperCase() } }
            : {}),
        }),
      );
    }
    const migrated = random.int(0, 2);
    for (let m = 0; m < migrated; m += 1) {
      const origins = [];
      const n = random.int(1, 2);
      for (let o = 0; o < n; o += 1) {
        const link = random.chance(0.1) ? { id: 'gone' } : random.pick(links);
        origins.push(from(link.id, `${random.pick(NAMES)}${random.int(0, 2)}`));
      }
      attributes.push(
        attr(`m${m}`, {
          name: random.pick(NAMES),
          migratedFrom: origins,
          ...(random.chance(0.2) ? { rolenamed: true } : {}),
          ...(random.chance(0.5) ? { nullable: false } : {}),
        }),
      );
    }
    const keys: KeySpec[] = [];
    const pick = () => {
      const held: string[] = [];
      for (const a of attributes) if (random.chance(0.5)) held.push(a.id);
      return held.length > 0 ? held : [attributes[0]!.id];
    };
    if (random.chance(0.8)) keys.push(['pk', 'primary', pick()]);
    if (random.chance(0.1)) keys.push(['pk2', 'primary', pick()]);
    if (random.chance(0.4)) keys.push(['ak', 'alternate', pick()]);
    entities.push(entity(id, attributes, keys));
  }
  return handModel({ entities, relationships, subtypes });
}

/**
 * The models of the work-count tests (AC-11, plan 9.3). Every one is clean
 * (no issue) and has its migrations made, so a command on it reconciles
 * only what the command changes. Ids are padded so that code unit order is
 * the order of the index.
 */

/** `prefix` and `index`, padded to four digits. */
export const padded = (prefix: string, index: number) =>
  `${prefix}${String(index).padStart(4, '0')}`;

/** An attribute `x`-like target of `origins`, NOT NULL. */
const target = (
  id: string,
  origins: { relationship: string; attribute: string }[],
) => attr(id, { nullable: false, migratedFrom: origins });

/**
 * An identifying chain of `n` links: the root has `id` (PK `[id]`), and
 * every entity below has `id` migrated, in its PK. The root is `c0000` and
 * the leaf `c<n>`; with `reversed`, the root is `c<n>` and the leaf
 * `c0000`, so a child's id comes before its parent's (each changed child
 * is then taken before its parent is done and reconciled again).
 */
export function identifyingChain(n: number, reversed = false): Model {
  const at = (depth: number) => padded('c', reversed ? n - depth : depth);
  const entities: ModelItem<EntityData>[] = [
    entity(at(0), ['id'], [['pk', 'primary', ['id']]]),
  ];
  const relationships: ModelItem<RelationshipData>[] = [];
  for (let depth = 1; depth <= n; depth += 1) {
    const link = padded('l', depth);
    relationships.push(rel(link, 'identifying', at(depth - 1), at(depth)));
    entities.push(
      entity(
        at(depth),
        [target('id', [from(link, 'id')])],
        [['pk', 'primary', ['id']]],
      ),
    );
  }
  return handModel({ entities, relationships });
}

/** The id of the root of `identifyingChain(n, reversed)`. */
export const chainRoot = (n: number, reversed = false) =>
  padded('c', reversed ? n : 0);

/** `p` (`id`, PK `[id]`) with `n` children `f…`, each by a non-identifying link `l…` with `id` migrated. */
export function fanModel(n: number): Model {
  const entities = [entity('p', ['id'], [['pk', 'primary', ['id']]])];
  const relationships: ModelItem<RelationshipData>[] = [];
  for (let i = 0; i < n; i += 1) {
    const link = padded('l', i);
    relationships.push(rel(link, 'non-identifying', 'p', padded('f', i)));
    entities.push(entity(padded('f', i), [target('id', [from(link, 'id')])]));
  }
  return handModel({ entities, relationships });
}

/**
 * The gathering of AC-11: `n` identifying links `g…` from `p` (`x`, PK
 * `[x]`) to `b`, merged into the one `b.x` (PK `[x]`), and `n`
 * non-identifying links `o…` from `b` to `d…`, each with `x` migrated.
 */
export function gatherModel(n: number): Model {
  const into: { relationship: string; attribute: string }[] = [];
  const relationships: ModelItem<RelationshipData>[] = [];
  const entities = [entity('p', ['x'], [['pk', 'primary', ['x']]])];
  for (let i = 0; i < n; i += 1) {
    relationships.push(rel(padded('g', i), 'identifying', 'p', 'b'));
    into.push(from(padded('g', i), 'x'));
  }
  entities.push(entity('b', [target('x', into)], [['pk', 'primary', ['x']]]));
  for (let i = 0; i < n; i += 1) {
    const link = padded('o', i);
    relationships.push(rel(link, 'non-identifying', 'b', padded('d', i)));
    entities.push(entity(padded('d', i), [target('x', [from(link, 'x')])]));
  }
  return handModel({ entities, relationships });
}

/**
 * `a` (`x`, PK `[x]`) → `b` identifying (`ab`), and `n` non-identifying
 * links `s…` from `b` to the one `c`, merged into `c.x`.
 */
export function sameChildModel(n: number): Model {
  const into: { relationship: string; attribute: string }[] = [];
  const relationships = [rel('ab', 'identifying', 'a', 'b')];
  for (let i = 0; i < n; i += 1) {
    relationships.push(rel(padded('s', i), 'non-identifying', 'b', 'c'));
    into.push(from(padded('s', i), 'x'));
  }
  return handModel({
    entities: [
      entity('a', ['x'], [['pk', 'primary', ['x']]]),
      entity('b', [target('x', [from('ab', 'x')])], [['pk', 'primary', ['x']]]),
      entity('c', [target('x', into)]),
    ],
    relationships,
  });
}

/** `p` with `n` attributes `a…`, all in its PK in that order, and `c` (`seq`). No relationship. */
export function wideKeyModel(n: number): Model {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) ids.push(padded('a', i));
  return handModel({
    entities: [
      entity('p', ids, [['pk', 'primary', ids]]),
      entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
    ],
  });
}

/**
 * The first walk of AC-11: `p.x` (PK `[x]`) goes down an identifying chain
 * `p` → `b0001` → … → `b<n>` (links `k…`), and `c` has `x` from `p`
 * directly (non-identifying `pc`). A link from `b<n>` to `c` merges into
 * `c.x`, whose root is found by walking the chain once.
 */
export function firstWalkModel(n: number): Model {
  const entities = [entity('p', ['x'], [['pk', 'primary', ['x']]])];
  const relationships: ModelItem<RelationshipData>[] = [];
  let parent = 'p';
  for (let i = 1; i <= n; i += 1) {
    const link = padded('k', i);
    const id = padded('b', i);
    relationships.push(rel(link, 'identifying', parent, id));
    entities.push(
      entity(id, [target('x', [from(link, 'x')])], [['pk', 'primary', ['x']]]),
    );
    parent = id;
  }
  relationships.push(rel('pc', 'non-identifying', 'p', 'c'));
  entities.push(entity('c', [target('x', [from('pc', 'x')])]));
  return handModel({ entities, relationships });
}

/**
 * `model` with `n` more entities `u…` (one attribute `k`, PK `[k]`) and `n`
 * many-to-many relationships `m…` among them (logical), none reached by a
 * command on the rest: their ids come after the rest's in no link.
 */
export function withUnrelated(model: Model, n: number): Model {
  const entities = [...model.entities];
  const relationships = [...model.relationships];
  for (let i = 0; i < n; i += 1) {
    entities.push(entity(padded('u', i), ['k'], [['pk', 'primary', ['k']]]));
    relationships.push(
      rel(
        padded('m', i),
        'many-to-many',
        padded('u', i),
        padded('u', (i + 1) % n),
        {
          scope: 'logical',
        },
      ),
    );
  }
  return { ...model, entities, relationships };
}

/**
 * The tree of F04 spec section 2 (AC-12): 1001 entities of 15 attributes
 * each and 1000 identifying relationships, every migration made. The root
 * `t0000` has `id` (its PK) and 14 more; each of its 100 children has `id`
 * from it and `k1` of its own as its PK, and 13 more; each child has 9
 * children of its own with `id` and `k1` from it and `k2` as their PK, and
 * 12 more.
 */
export function treeModel(): Model {
  const own = (count: number) => {
    const list: string[] = [];
    for (let i = 0; i < count; i += 1) list.push(padded('a', i));
    return list;
  };
  const entities: ModelItem<EntityData>[] = [
    entity('t0000', ['id', ...own(14)], [['pk', 'primary', ['id']]]),
  ];
  const relationships: ModelItem<RelationshipData>[] = [];
  let next = 1;
  for (let c = 0; c < 100; c += 1) {
    const child = padded('t', next);
    next += 1;
    const link = `r_${child}`;
    relationships.push(rel(link, 'identifying', 't0000', child));
    entities.push(
      entity(
        child,
        [target('id', [from(link, 'id')]), 'k1', ...own(13)],
        [['pk', 'primary', ['id', 'k1']]],
      ),
    );
    for (let g = 0; g < 9; g += 1) {
      const grandchild = padded('t', next);
      next += 1;
      const down = `r_${grandchild}`;
      relationships.push(rel(down, 'identifying', child, grandchild));
      entities.push(
        entity(
          grandchild,
          [
            target('id', [from(down, 'id')]),
            target('k1', [from(down, 'k1')]),
            'k2',
            ...own(12),
          ],
          [['pk', 'primary', ['id', 'k1', 'k2']]],
        ),
      );
    }
  }
  return handModel({ entities, relationships });
}
