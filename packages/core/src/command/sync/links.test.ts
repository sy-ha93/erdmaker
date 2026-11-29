import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AttributeData,
  EntityData,
  KeyData,
  Model,
  ModelItem,
  RelationshipData,
  SubtypeData,
} from '../../model/types.js';
import { entityItem, handModel } from '../../testing/editing.js';
import { InitialPaths } from '../paths.js';
import { noteWork } from '../work.js';
import { Working } from '../working.js';
import { zeroLinkWork } from '../../testing/link-work.js';
import { type LinkView, linkSync, originState } from './links.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));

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

const working = (model: Model) =>
  new Working(model, {
    initial: new InitialPaths([]),
    reservedKeys: new Set(),
    dictionaryFolders: [],
  });

const attribute = (id: string): AttributeData => ({ id, name: id });

/** An entity with these attributes and keys (`[id, kind, attributes]`). */
const entity = (
  id: string,
  attributes: string[],
  keys: [string, KeyData['kind'], string[]][] = [],
): ModelItem<EntityData> =>
  entityItem(id, {
    attributes: attributes.map(attribute),
    ...(keys.length === 0
      ? {}
      : {
          keys: keys.map(([key, kind, held]) => ({
            id: key,
            kind,
            attributes: held,
          })),
        }),
  });

const relationship = (
  id: string,
  extra: Partial<RelationshipData> = {},
): ModelItem<RelationshipData> => ({
  file: `relationships/${id}.yaml`,
  data: { id, kind: 'non-identifying', parent: 'p', child: 'c', ...extra },
});

const subtype = (
  id: string,
  supertype: string,
  members: SubtypeData['members'],
  extra: Partial<SubtypeData> = {},
): ModelItem<SubtypeData> => ({
  file: `subtypes/${id}.yaml`,
  data: { id, supertype, members, ...extra },
});

/** `p` (`id`, `nm`, `x`; PK `[id]`, AK `ak` `[nm]`, IE `ie` `[x]`), `c` (`seq`; PK `[seq]`). */
const P = () =>
  entity(
    'p',
    ['id', 'nm', 'x'],
    [
      ['pk', 'primary', ['id']],
      ['ak', 'alternate', ['nm']],
      ['ie', 'inversion', ['x']],
    ],
  );
const C = () => entity('c', ['seq'], [['pk', 'primary', ['seq']]]);

/** The base model with `r` (`p` → `c`) and anything given. */
const model = (partial: Partial<Model> = {}): Model =>
  handModel({
    entities: [P(), C()],
    relationships: [relationship('r')],
    ...partial,
  });

/** The view of the one link with this id. */
function only(state: Working, id: string): LinkView {
  const links = state.linksWithId(id);
  expect(links).toHaveLength(1);
  return links[0]!;
}

const SYNCABLE_PK = {
  syncable: true,
  parent: 0,
  child: 1,
  key: { id: 'pk', attributes: ['id'] },
};

describe('링크와 맞출 수 있음', () => {
  test('a relationship and a member are links of one shape; a member is identifying and has its group scope', () => {
    const state = working(
      model({
        entities: [
          P(),
          C(),
          entity('s', ['sid'], [['pk', 'primary', ['sid']]]),
        ],
        relationships: [
          relationship('r', {
            kind: 'non-identifying',
            parentKey: 'ak',
            scope: 'physical',
            cardinality: { parent: 'zero-or-one' },
          }),
        ],
        subtypes: [
          subtype(
            'st',
            's',
            [
              { id: 'm1', entity: 'p' },
              { id: 'm2', entity: 'c' },
            ],
            { scope: 'logical' },
          ),
        ],
      }),
    );
    expect(only(state, 'r')).toEqual({
      id: 'r',
      from: 'relationship',
      position: 0,
      member: undefined,
      parent: 'p',
      child: 'c',
      kind: 'non-identifying',
      identifying: false,
      manyToMany: false,
      optional: true,
      scope: 'physical',
      parentKey: 'ak',
      wellFormed: true,
    });
    expect(only(state, 'm2')).toEqual({
      id: 'm2',
      from: 'member',
      position: 0,
      member: 1,
      parent: 's',
      child: 'c',
      kind: 'subtype',
      identifying: true,
      manyToMany: false,
      optional: false,
      scope: 'logical',
      parentKey: undefined,
      wellFormed: true,
    });
  });

  test.each([
    [
      'non-identifying, parent zero-or-one',
      'non-identifying',
      'zero-or-one',
      true,
    ],
    ['non-identifying, parent one', 'non-identifying', 'one', false],
    ['non-identifying, no cardinality', 'non-identifying', undefined, false],
    [
      'identifying, parent zero-or-one (breaks the schema)',
      'identifying',
      'zero-or-one',
      false,
    ],
  ] as const)(
    'an optional relationship is a non-identifying one whose parent is zero-or-one: %s',
    (_name, kind, parent, optional) => {
      const state = working(
        model({
          relationships: [
            relationship('r', {
              kind,
              ...(parent === undefined ? {} : { cardinality: { parent } }),
            }),
          ],
        }),
      );
      const link = only(state, 'r');
      expect(link.optional).toBe(optional);
      expect(link.identifying).toBe(kind === 'identifying');
    },
  );

  test('a link without a scope has both; a member has its subtype scope, not its own', () => {
    const state = working(
      model({
        entities: [P(), C()],
        relationships: [relationship('r')],
        subtypes: [
          subtype('st', 'p', [
            {
              id: 'm',
              entity: 'c',
              scope: 'physical',
            } as SubtypeData['members'][number],
          ]),
        ],
      }),
    );
    expect(only(state, 'r').scope).toBe('both');
    expect(only(state, 'm').scope).toBe('both');
  });

  // FR-02 (1)–(4), broken one at a time, and FR-08 rows 1, 2 and 4.
  const rows: [string, Partial<Model>, unknown][] = [
    ['the base model', {}, SYNCABLE_PK],
    [
      '(1) two relationships have the id (FR-08 row 4)',
      { relationships: [relationship('r'), relationship('r')] },
      { syncable: false, why: 'shared-id' },
    ],
    [
      '(1) a relationship and a member have the id (FR-08 row 4)',
      {
        relationships: [relationship('r')],
        subtypes: [subtype('st', 'p', [{ id: 'r', entity: 'c' }])],
      },
      { syncable: false, why: 'shared-id' },
    ],
    [
      '(2) the parent does not exist',
      { relationships: [relationship('r', { parent: 'gone' })] },
      { syncable: false, why: 'ends' },
    ],
    [
      '(2) the child does not exist',
      { relationships: [relationship('r', { child: 'gone' })] },
      { syncable: false, why: 'ends' },
    ],
    [
      '(2) two entities have the parent id (FR-08 row 4)',
      { entities: [P(), C(), P()] },
      { syncable: false, why: 'ends' },
    ],
    [
      '(2) two entities have the child id (FR-08 row 4)',
      { entities: [P(), C(), C()] },
      { syncable: false, why: 'ends' },
    ],
    [
      '(3) the parent has no primary key (FR-08 row 1)',
      { entities: [entity('p', ['id']), C()] },
      { syncable: false, why: 'key' },
    ],
    [
      '(3) the parent has two primary keys (FR-08 row 1)',
      {
        entities: [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['pk', 'primary', ['id']],
              ['pk2', 'primary', ['nm']],
            ],
          ),
          C(),
        ],
      },
      { syncable: false, why: 'key' },
    ],
    [
      '(3) parentKey names no key (FR-08 row 1)',
      { relationships: [relationship('r', { parentKey: 'nope' })] },
      { syncable: false, why: 'key' },
    ],
    [
      '(3) parentKey names two keys (FR-08 row 1)',
      {
        entities: [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['pk', 'primary', ['id']],
              ['ak', 'alternate', ['nm']],
              ['ak', 'alternate', ['id']],
            ],
          ),
          C(),
        ],
        relationships: [relationship('r', { parentKey: 'ak' })],
      },
      { syncable: false, why: 'key' },
    ],
    [
      '(3) the key names an attribute the parent lacks (FR-08 row 1)',
      {
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id', 'gone']]]),
          C(),
        ],
      },
      { syncable: false, why: 'key' },
    ],
    [
      '(3) the key names an attribute the parent has twice',
      {
        entities: [entity('p', ['id', 'id'], [['pk', 'primary', ['id']]]), C()],
      },
      { syncable: false, why: 'key' },
    ],
    [
      '(4) an identifying link whose child has two primary keys (FR-08 row 1)',
      {
        entities: [
          P(),
          entity(
            'c',
            ['seq', 'no'],
            [
              ['pk', 'primary', ['seq']],
              ['pk2', 'primary', ['no']],
            ],
          ),
        ],
        relationships: [relationship('r', { kind: 'identifying' })],
      },
      { syncable: false, why: 'child-keys' },
    ],
    [
      '(4) holds only for identifying links: non-identifying with two child primary keys',
      {
        entities: [
          P(),
          entity(
            'c',
            ['seq', 'no'],
            [
              ['pk', 'primary', ['seq']],
              ['pk2', 'primary', ['no']],
            ],
          ),
        ],
      },
      SYNCABLE_PK,
    ],
    [
      '(4) a member is identifying: its entity with two primary keys',
      {
        entities: [
          P(),
          entity(
            'c',
            ['seq', 'no'],
            [
              ['pk', 'primary', ['seq']],
              ['pk2', 'primary', ['no']],
            ],
          ),
        ],
        relationships: [],
        subtypes: [subtype('st', 'p', [{ id: 'r', entity: 'c' }])],
      },
      { syncable: false, why: 'child-keys' },
    ],
    [
      '(4) an identifying link whose child has no primary key',
      {
        entities: [P(), entity('c', [])],
        relationships: [relationship('r', { kind: 'identifying' })],
      },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: 'pk', attributes: ['id'] },
      },
    ],
    [
      'parentKey selects an alternate key',
      { relationships: [relationship('r', { parentKey: 'ak' })] },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: 'ak', attributes: ['nm'] },
      },
    ],
    [
      'parentKey selects a key that is not alternate (FR-08 row 2): an inversion entry',
      { relationships: [relationship('r', { parentKey: 'ie' })] },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: 'ie', attributes: ['x'] },
      },
    ],
    [
      'parentKey selects a key that is not alternate (FR-08 row 2): the primary key by id',
      { relationships: [relationship('r', { parentKey: 'pk' })] },
      SYNCABLE_PK,
    ],
    [
      'parentKey selects its key when the parent has two primary keys',
      {
        entities: [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['pk', 'primary', ['id']],
              ['pk2', 'primary', ['id']],
              ['ak', 'alternate', ['nm']],
            ],
          ),
          C(),
        ],
        relationships: [relationship('r', { parentKey: 'ak' })],
      },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: 'ak', attributes: ['nm'] },
      },
    ],
    [
      'a composite key, in the order the key lists it',
      {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['nm', 'id']]]),
          C(),
        ],
      },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: 'pk', attributes: ['nm', 'id'] },
      },
    ],
    [
      'many-to-many selects the empty key, whatever the parent keys',
      {
        entities: [entity('p', ['id']), C()],
        relationships: [relationship('r', { kind: 'many-to-many' })],
      },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: undefined, attributes: [] },
      },
    ],
    [
      'many-to-many with a forbidden parentKey that names no key',
      {
        relationships: [
          relationship('r', { kind: 'many-to-many', parentKey: 'nope' }),
        ],
      },
      {
        syncable: true,
        parent: 0,
        child: 1,
        key: { id: undefined, attributes: [] },
      },
    ],
    [
      'many-to-many still needs its ends',
      {
        relationships: [
          relationship('r', { kind: 'many-to-many', child: 'gone' }),
        ],
      },
      { syncable: false, why: 'ends' },
    ],
    [
      'a self-reference',
      { relationships: [relationship('r', { child: 'p' })] },
      {
        syncable: true,
        parent: 0,
        child: 0,
        key: { id: 'pk', attributes: ['id'] },
      },
    ],
  ];

  test.each(rows)('syncable or not: %s', (_name, partial, expected) => {
    const state = working(model(partial));
    expect(linkSync(state, state.linksWithId('r')[0]!)).toEqual(expected);
  });

  // Items that break the schema: `createEditor` takes them.
  const malformed: [string, Partial<Model>][] = [
    [
      'a kind that is not one of the three',
      {
        relationships: [
          relationship('r', { kind: 'foo' as RelationshipData['kind'] }),
        ],
      },
    ],
    [
      'a parent that is not a string',
      {
        relationships: [relationship('r', { parent: 5 as unknown as string })],
      },
    ],
    [
      'a parentKey that is not a string',
      {
        relationships: [
          relationship('r', { parentKey: ['ak'] as unknown as string }),
        ],
      },
    ],
    [
      'a scope that is not one of the three',
      {
        relationships: [
          relationship('r', { scope: 'all' as RelationshipData['scope'] }),
        ],
      },
    ],
    [
      'a cardinality that is not a record',
      {
        relationships: [
          relationship('r', {
            cardinality: 'one' as unknown as RelationshipData['cardinality'],
          }),
        ],
      },
    ],
    [
      'a member whose entity is not a string',
      {
        relationships: [],
        subtypes: [
          subtype('st', 'p', [{ id: 'r', entity: null as unknown as string }]),
        ],
      },
    ],
    [
      'a member of a subtype whose supertype is not a string',
      {
        relationships: [],
        subtypes: [
          subtype('st', 7 as unknown as string, [{ id: 'r', entity: 'c' }]),
        ],
      },
    ],
    [
      'a key whose attributes are not a list',
      {
        entities: [
          entityItem('p', {
            attributes: [attribute('id')],
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: 'id' as unknown as string[],
              },
            ],
          }),
          C(),
        ],
      },
    ],
    [
      'a key that names an attribute twice',
      {
        entities: [entity('p', ['id'], [['pk', 'primary', ['id', 'id']]]), C()],
      },
    ],
    [
      'a key whose attributes are empty',
      { entities: [entity('p', ['id'], [['pk', 'primary', []]]), C()] },
    ],
    [
      'keys that are not a list',
      {
        entities: [
          entityItem('p', {
            attributes: [attribute('id')],
            keys: { pk: ['id'] } as unknown as KeyData[],
          }),
          C(),
        ],
      },
    ],
  ];

  test.each(malformed)(
    'a link whose fields break the schema is not syncable, and nothing throws: %s',
    (_name, partial) => {
      const state = working(model(partial));
      const links = state.linksWithId('r');
      expect(links).toHaveLength(1);
      const sync = linkSync(state, links[0]!);
      expect(sync.syncable).toBe(false);
    },
  );

  test('a malformed link names why: its own fields, else the parent key', () => {
    const own = working(
      model({
        relationships: [relationship('r', { parent: 5 as unknown as string })],
      }),
    );
    expect(own.linksWithId('r')[0]!.wellFormed).toBe(false);
    expect(linkSync(own, own.linksWithId('r')[0]!)).toEqual({
      syncable: false,
      why: 'malformed',
    });
    const key = working(
      model({
        entities: [entity('p', ['id'], [['pk', 'primary', ['id', 'id']]]), C()],
      }),
    );
    expect(key.linksWithId('r')[0]!.wellFormed).toBe(true);
    expect(linkSync(key, key.linksWithId('r')[0]!)).toEqual({
      syncable: false,
      why: 'key',
    });
  });

  test('a member link: syncable with the supertype primary key', () => {
    const state = working(
      model({
        relationships: [],
        subtypes: [subtype('st', 'p', [{ id: 'm', entity: 'c' }])],
      }),
    );
    expect(linkSync(state, only(state, 'm'))).toEqual(SYNCABLE_PK);
  });

  test('a member carrying a stray parentKey still selects the supertype primary key', () => {
    const state = working(
      model({
        relationships: [],
        subtypes: [
          subtype('st', 'p', [
            { id: 'm', entity: 'c', parentKey: 'ak' } as never,
          ]),
        ],
      }),
    );
    expect(only(state, 'm').parentKey).toBeUndefined();
    expect(linkSync(state, only(state, 'm'))).toEqual(SYNCABLE_PK);
  });

  test('selecting a key reports its attribute lookups as link work, never as F03 work (plan decision 3)', () => {
    const state = working(model());
    // The entity id index is the one every F03 command builds; warm it.
    state.positions('entities', 'p');
    state.linksWithId('r');
    vi.mocked(noteWork).mockClear();
    expect(linkSync(state, only(state, 'r'))).toEqual(SYNCABLE_PK);
    const kinds = new Set<string>(
      vi.mocked(noteWork).mock.calls.map(([kind]) => kind),
    );
    expect(kinds.has('index-build')).toBe(false);
    expect(kinds.has('reconcile')).toBe(true);
  });

  // FR-07: a live pair, and the stale origins.
  const origins: [string, Partial<Model>, string, unknown][] = [
    ['an origin of a syncable link in its key', {}, 'id', { live: true }],
    [
      'the link does not exist',
      { relationships: [] },
      'id',
      { live: false, why: 'missing' },
    ],
    [
      'two links have the id',
      { relationships: [relationship('r'), relationship('r')] },
      'id',
      { live: false, why: 'shared-id' },
    ],
    [
      'the link is not syncable',
      { entities: [entity('p', ['id']), C()] },
      'id',
      { live: false, why: 'unsyncable' },
    ],
    [
      'the link is many-to-many',
      { relationships: [relationship('r', { kind: 'many-to-many' })] },
      'id',
      { live: false, why: 'many-to-many' },
    ],
    [
      'the link is many-to-many with a forbidden parentKey naming a key that holds the origin',
      {
        relationships: [
          relationship('r', { kind: 'many-to-many', parentKey: 'ak' }),
        ],
      },
      'nm',
      { live: false, why: 'many-to-many' },
    ],
    [
      'the origin is not in the key the link selects',
      {},
      'nm',
      { live: false, why: 'not-in-key' },
    ],
    [
      'the origin is in another key of the parent',
      { relationships: [relationship('r', { parentKey: 'ak' })] },
      'id',
      { live: false, why: 'not-in-key' },
    ],
    [
      'the origin is in the key parentKey selects',
      { relationships: [relationship('r', { parentKey: 'ak' })] },
      'nm',
      { live: true },
    ],
    [
      'a member origin',
      {
        relationships: [],
        subtypes: [subtype('st', 'p', [{ id: 'r', entity: 'c' }])],
      },
      'id',
      { live: true },
    ],
  ];

  test.each(origins)(
    'a live pair or a stale origin: %s',
    (_name, partial, a, expected) => {
      const state = working(model(partial));
      const found = originState(state, { relationship: 'r', attribute: a });
      if ((expected as { live: boolean }).live) {
        expect(found).toEqual({ live: true, link: only(state, 'r') });
      } else {
        expect(found).toEqual(expected);
      }
    },
  );
});
