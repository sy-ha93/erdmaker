import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AttributeData,
  EntityData,
  Model,
  ModelItem,
  RelationshipData,
} from '../../model/types.js';
import { entityItem, handModel } from '../../testing/editing.js';
import { InitialPaths } from '../paths.js';
import { noteWork } from '../work.js';
import { Working } from '../working.js';
import { type Bundles, Roots } from './roots.js';
import { zeroLinkWork } from '../../testing/link-work.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));

const working = (model: Model) =>
  new Working(model, {
    initial: new InitialPaths([]),
    reservedKeys: new Set(),
    dictionaryFolders: [],
  });

/** The cells reported as `kind` since the last call. */
function take(kind: string): number {
  let cells = 0;
  for (const [k, entries] of vi.mocked(noteWork).mock.calls) {
    if (k === kind) cells += entries;
  }
  vi.mocked(noteWork).mockClear();
  return cells;
}

type Origins = [string, string][];

/** An attribute, migrated through these `[link, parent attribute]` origins when given. */
const attribute = (id: string, origins?: Origins | unknown): AttributeData =>
  ({
    id,
    name: id,
    ...(origins === undefined
      ? {}
      : {
          migratedFrom: Array.isArray(origins)
            ? origins.map((origin) =>
                Array.isArray(origin)
                  ? { relationship: origin[0], attribute: origin[1] }
                  : origin,
              )
            : origins,
        }),
  }) as AttributeData;

const entity = (
  id: string,
  attributes: AttributeData[],
): ModelItem<EntityData> => entityItem(id, { attributes });

const relationship = (
  id: string,
  parent: string,
  child: string,
): ModelItem<RelationshipData> => ({
  file: `relationships/${id}.yaml`,
  data: { id, kind: 'identifying', parent, child },
});

/** The root as `<entity id>.<attribute id>`, or `none`. */
function rootName(state: Working, root: ReturnType<Roots['of']>): string {
  if (!root) return 'none';
  const data = state.item<EntityData>('entities', root.entity).data;
  return `${data.id}.${root.attribute}`;
}

/** `a.id` ← `b.id` ← … along `n` identifying links: entities `e0` … `en`. */
function chain(n: number): Model {
  const entities = [entity('e0', [attribute('id')])];
  const relationships: ModelItem<RelationshipData>[] = [];
  for (let i = 1; i <= n; i += 1) {
    relationships.push(relationship(`l${i}`, `e${i - 1}`, `e${i}`));
    entities.push(entity(`e${i}`, [attribute('id', [[`l${i}`, 'id']])]));
  }
  return handModel({ entities, relationships });
}

/** The root of the attribute `attribute` of the entity `entity`, by name. */
function rootOf(
  state: Working,
  roots: Roots,
  entity: string,
  attribute: string,
  bundles?: Bundles,
): string {
  const position = state.positions('entities', entity)[0]!;
  return rootName(state, roots.of(position, attribute, bundles));
}

let zero = zeroLinkWork();

beforeEach(() => {
  vi.mocked(noteWork).mockClear();
  zero = zeroLinkWork();
  vi.mocked(noteWork).mockImplementation(zero.note);
});

// Plan decision 3: a link work kind is never reported with no cell.
afterEach(() => {
  expect(zero.seen).toEqual([]);
});

describe('뿌리', () => {
  test('an attribute without origins is its own root; a chain leads to its first attribute', () => {
    const state = working(chain(3));
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'e0', 'id')).toBe('e0.id');
    expect(rootOf(state, roots, 'e3', 'id')).toBe('e0.id');
    expect(rootOf(state, roots, 'e1', 'id')).toBe('e0.id');
    expect(roots.of(0, 'nope')).toBeUndefined();
  });

  test('two paths to one root have that root (a unified attribute), however deep the shared part', () => {
    // r.x → m.x; m.x → e.x and m.x → s.x → e.x… k.x from e and from s.
    const state = working(
      handModel({
        entities: [
          entity('r', [attribute('x')]),
          entity('m', [attribute('x', [['r_m', 'x']])]),
          entity('e', [attribute('x', [['m_e', 'x']])]),
          entity('s', [attribute('x', [['e_s', 'x']])]),
          entity('k', [
            attribute('x', [
              ['e_k', 'x'],
              ['s_k', 'x'],
              ['m_k', 'x'],
            ]),
          ]),
        ],
        relationships: [
          relationship('r_m', 'r', 'm'),
          relationship('m_e', 'm', 'e'),
          relationship('e_s', 'e', 's'),
          relationship('e_k', 'e', 'k'),
          relationship('s_k', 's', 'k'),
          relationship('m_k', 'm', 'k'),
        ],
      }),
    );
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'k', 'x')).toBe('r.x');
    // Asked first from the bottom, and again on a new walker from the middle.
    const fresh = new Roots(state);
    expect(rootOf(state, fresh, 's', 'x')).toBe('r.x');
    expect(rootOf(state, fresh, 'k', 'x')).toBe('r.x');
  });

  test('different roots on different paths: none', () => {
    const state = working(
      handModel({
        entities: [
          entity('p', [attribute('x')]),
          entity('q', [attribute('x')]),
          entity('c', [
            attribute('x', [
              ['p_c', 'x'],
              ['q_c', 'x'],
            ]),
          ]),
          entity('d', [attribute('x', [['c_d', 'x']])]),
        ],
        relationships: [
          relationship('p_c', 'p', 'c'),
          relationship('q_c', 'q', 'c'),
          relationship('c_d', 'c', 'd'),
        ],
      }),
    );
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'c', 'x')).toBe('none');
    expect(rootOf(state, roots, 'd', 'x')).toBe('none');
    expect(rootOf(state, roots, 'p', 'x')).toBe('p.x');
  });

  test('two attributes written as migrated from each other: none, without throwing', () => {
    const state = working(
      handModel({
        entities: [
          entity('a', [attribute('x', [['b_a', 'y']])]),
          entity('b', [attribute('y', [['a_b', 'x']])]),
          entity('c', [attribute('z', [['b_c', 'y']])]),
        ],
        relationships: [
          relationship('a_b', 'a', 'b'),
          relationship('b_a', 'b', 'a'),
          relationship('b_c', 'b', 'c'),
        ],
      }),
    );
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'c', 'z')).toBe('none');
    expect(rootOf(state, roots, 'a', 'x')).toBe('none');
    expect(rootOf(state, roots, 'b', 'y')).toBe('none');
    // A self-reference that names its own attribute.
    const self = working(
      handModel({
        entities: [entity('a', [attribute('x', [['a_a', 'x']])])],
        relationships: [relationship('a_a', 'a', 'a')],
      }),
    );
    expect(rootOf(self, new Roots(self), 'a', 'x')).toBe('none');
  });

  const unfound: [string, Partial<Model>][] = [
    ['the link does not exist', { relationships: [] }],
    [
      'two links have the id',
      {
        relationships: [
          relationship('p_c', 'p', 'c'),
          relationship('p_c', 'p', 'c'),
        ],
      },
    ],
    [
      'the parent entity does not exist',
      { relationships: [relationship('p_c', 'gone', 'c')] },
    ],
    [
      'two entities have the parent id',
      {
        entities: [
          entity('p', [attribute('x')]),
          entity('p', [attribute('x')]),
          entity('c', [attribute('x', [['p_c', 'x']])]),
        ],
      },
    ],
    [
      'the parent has no such attribute',
      {
        entities: [
          entity('p', [attribute('y')]),
          entity('c', [attribute('x', [['p_c', 'x']])]),
        ],
      },
    ],
    [
      'the parent has two attributes of the id',
      {
        entities: [
          entity('p', [attribute('x'), attribute('x')]),
          entity('c', [attribute('x', [['p_c', 'x']])]),
        ],
      },
    ],
    [
      'the parent of the link is not an id',
      {
        relationships: [
          {
            file: 'relationships/p_c.yaml',
            data: { id: 'p_c', kind: 'identifying', parent: 5, child: 'c' },
          } as unknown as ModelItem<RelationshipData>,
        ],
      },
    ],
    [
      'migratedFrom is not a list',
      {
        entities: [
          entity('p', [attribute('x')]),
          entity('c', [
            attribute('x', { relationship: 'p_c', attribute: 'x' }),
          ]),
        ],
      },
    ],
    [
      'migratedFrom is empty',
      {
        entities: [
          entity('p', [attribute('x')]),
          entity('c', [attribute('x', [])]),
        ],
      },
    ],
    [
      'an origin that is not a record',
      {
        entities: [
          entity('p', [attribute('x')]),
          entity('c', [attribute('x', [['p_c', 'x'], null])]),
        ],
      },
    ],
    [
      'an origin whose attribute is not a string',
      {
        entities: [
          entity('p', [attribute('x')]),
          entity('c', [
            attribute('x', [{ relationship: 'p_c', attribute: 3 }]),
          ]),
        ],
      },
    ],
  ];

  test.each(unfound)(
    'a link or a source not found as exactly one: none, without throwing: %s',
    (_name, partial) => {
      const state = working(
        handModel({
          entities: [
            entity('p', [attribute('x')]),
            entity('c', [attribute('x', [['p_c', 'x']])]),
          ],
          relationships: [relationship('p_c', 'p', 'c')],
          ...partial,
        }),
      );
      const roots = new Roots(state);
      const c = state.positions('entities', 'c');
      expect(rootName(state, roots.of(c[c.length - 1]!, 'x'))).toBe('none');
    },
  );

  test('attributes of the parent that are not records are passed over, without throwing', () => {
    const state = working(
      handModel({
        entities: [
          entityItem('p', {
            attributes: [null, 'x', attribute('x')] as AttributeData[],
          }),
          entity('c', [attribute('x', [['p_c', 'x']])]),
        ],
        relationships: [relationship('p_c', 'p', 'c')],
      }),
    );
    expect(rootOf(state, new Roots(state), 'c', 'x')).toBe('p.x');
  });

  test('a chain of 2000 does not overflow the stack', () => {
    const state = working(chain(2000));
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'e2000', 'id')).toBe('e0.id');
  });

  test('the bundles of the entity being reconciled are read instead of its sources, and the two answers keep apart', () => {
    // `e.x` names a link that is gone; its bundle names `p_e`. `f.x` comes from `e.x`.
    const state = working(
      handModel({
        entities: [
          entity('p', [attribute('x')]),
          entity('e', [attribute('x', [['gone', 'x']]), attribute('own')]),
          entity('f', [attribute('x', [['e_f', 'x']])]),
        ],
        relationships: [
          relationship('p_e', 'p', 'e'),
          relationship('e_f', 'e', 'f'),
        ],
      }),
    );
    const roots = new Roots(state);
    const bundles: Bundles = {
      entity: 1,
      origins: (attribute) =>
        attribute === 'x'
          ? [{ relationship: 'p_e', attribute: 'x' }]
          : undefined,
    };
    expect(rootOf(state, roots, 'e', 'x')).toBe('none');
    expect(rootOf(state, roots, 'e', 'x', bundles)).toBe('p.x');
    expect(rootOf(state, roots, 'f', 'x')).toBe('none');
    expect(rootOf(state, roots, 'f', 'x', bundles)).toBe('p.x');
    expect(rootOf(state, roots, 'e', 'x')).toBe('none');
    expect(rootOf(state, roots, 'f', 'x')).toBe('none');
    // An attribute the bundles do not give is read from its list.
    expect(rootOf(state, roots, 'e', 'own', bundles)).toBe('e.own');
    // The other way round: asked with the bundles first.
    const other = new Roots(state);
    expect(rootOf(state, other, 'f', 'x', bundles)).toBe('p.x');
    expect(rootOf(state, other, 'f', 'x')).toBe('none');
    // The root of a list of origins: a new target's bundle.
    expect(
      rootName(
        state,
        roots.ofOrigins([{ relationship: 'p_e', attribute: 'x' }]),
      ),
    ).toBe('p.x');
    expect(
      rootName(
        state,
        roots.ofOrigins([
          { relationship: 'p_e', attribute: 'x' },
          { relationship: 'e_f', attribute: 'x' },
        ]),
      ),
    ).toBe('none');
    expect(
      rootName(
        state,
        roots.ofOrigins([{ relationship: 'e_f', attribute: 'x' }], bundles),
      ),
    ).toBe('p.x');
    expect(roots.ofOrigins([])).toBeUndefined();
  });

  test('a second question walks nothing; a new generation forgets, so a changed upper source gives a new answer below', () => {
    const state = working(chain(3));
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'e3', 'id')).toBe('e0.id');
    expect(take('root')).toBeGreaterThan(0);
    expect(rootOf(state, roots, 'e3', 'id')).toBe('e0.id');
    expect(rootOf(state, roots, 'e2', 'id')).toBe('e0.id');
    expect(take('root')).toBe(0);

    // `e1.id` loses its origin: it is its own root, and so the root below.
    const e1 = state.positions('entities', 'e1')[0]!;
    const changed = state.ownMember<AttributeData>(e1, 'attributes', 0);
    delete changed.migratedFrom;
    roots.newGeneration();
    expect(rootOf(state, roots, 'e3', 'id')).toBe('e1.id');
    expect(take('root')).toBeGreaterThan(0);

    // And back through a link that is gone: none below.
    changed.migratedFrom = [{ relationship: 'gone', attribute: 'id' }];
    roots.newGeneration();
    expect(rootOf(state, roots, 'e3', 'id')).toBe('none');
  });

  test('a new generation forgets the answers given with bundles too: the same bundles then give the new answer', () => {
    const state = working(
      handModel({
        entities: [
          entity('p', [attribute('x')]),
          entity('q', [attribute('x')]),
          entity('e', [attribute('x', [['p_e', 'x']])]),
        ],
        relationships: [
          relationship('p_e', 'p', 'e'),
          relationship('q_e', 'q', 'e'),
        ],
      }),
    );
    const roots = new Roots(state);
    let link = 'p_e';
    const bundles: Bundles = {
      entity: 2,
      origins: (id) =>
        id === 'x' ? [{ relationship: link, attribute: 'x' }] : undefined,
    };
    expect(rootOf(state, roots, 'e', 'x', bundles)).toBe('p.x');
    link = 'q_e';
    // Kept: nothing told the walk the sources changed.
    expect(rootOf(state, roots, 'e', 'x', bundles)).toBe('p.x');
    roots.newGeneration();
    expect(rootOf(state, roots, 'e', 'x', bundles)).toBe('q.x');
  });

  test('the root is read from the sources alone: a rolenamed attribute on the way is not a root', () => {
    const model = chain(2);
    const e1 = model.entities[1]!.data;
    const renamed = handModel({
      ...model,
      entities: [
        model.entities[0]!,
        {
          ...model.entities[1]!,
          data: {
            ...e1,
            attributes: [
              { ...e1.attributes[0]!, name: 'other', rolenamed: true },
            ],
          },
        },
        model.entities[2]!,
      ],
    });
    const state = working(renamed);
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'e1', 'id')).toBe('e0.id');
    expect(rootOf(state, roots, 'e2', 'id')).toBe('e0.id');
  });

  /** `x.id` beside the chain `e0` → `e1` → `e2`, for the changes below. */
  const withX = () => {
    const model = chain(2);
    return working(
      handModel({
        ...model,
        entities: [...model.entities, entity('x', [attribute('id')])],
      }),
    );
  };
  const changes: [string, (state: Working) => void, string][] = [
    [
      'a relationship removed',
      (state) => state.remove('relationships', 0),
      'none',
    ],
    [
      'a relationship replaced by one with another parent',
      (state) =>
        state.replace('relationships', 0, relationship('l1', 'x', 'e1')),
      'x.id',
    ],
    [
      'a relationship added under a taken id',
      (state) => state.append('relationships', relationship('l1', 'x', 'e1')),
      'none',
    ],
    ['an entity removed', (state) => state.remove('entities', 0), 'none'],
    [
      'an attribute added under a taken id',
      (state) => state.insertMember(0, 'attributes', attribute('id')),
      'none',
    ],
    [
      'a sources list changed',
      (state) => {
        const owned = state.ownMember<AttributeData>(1, 'attributes', 0);
        owned.migratedFrom = [{ relationship: 'gone', attribute: 'id' }];
      },
      'none',
    ],
    [
      'an attribute removed',
      (state) => state.removeMember(1, 'attributes', 0),
      'none',
    ],
  ];
  test.each(changes)(
    'the answers kept are dropped by themselves after a change of the working state: %s',
    (_name, change, after) => {
      const state = withX();
      const roots = new Roots(state);
      expect(rootOf(state, roots, 'e2', 'id')).toBe('e0.id');
      change(state);
      expect(rootOf(state, roots, 'e2', 'id')).toBe(after);
    },
  );

  test('the walk reports its attribute lookups as root work, never as F03 work (plan decision 3)', () => {
    const state = working(chain(3));
    for (const id of ['e0', 'e1', 'e2', 'e3']) state.positions('entities', id);
    state.linksWithId('l1');
    vi.mocked(noteWork).mockClear();
    const roots = new Roots(state);
    expect(rootOf(state, roots, 'e3', 'id')).toBe('e0.id');
    const kinds = new Set<string>(
      vi.mocked(noteWork).mock.calls.map(([kind]) => kind),
    );
    expect([...kinds]).toEqual(['root']);
  });

  test('the first walk is linear in the chain length', () => {
    const work = (n: number) => {
      const state = working(chain(n));
      const roots = new Roots(state);
      take('root');
      expect(rootOf(state, roots, `e${n}`, 'id')).toBe('e0.id');
      return take('root');
    };
    const n = 200;
    const one = work(n);
    const two = work(2 * n);
    expect(one).toBeGreaterThanOrEqual(n);
    expect(two / one).toBeLessThanOrEqual(2.2);
  });
});
