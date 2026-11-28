import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  EntityData,
  Model,
  ModelItem,
  ReadonlyModel,
  RelationshipData,
} from '../model/types.js';
import { deepFreeze, exampleModel, handModel } from '../testing/editing.js';
import {
  attr,
  entity,
  from,
  rel,
  sameIdModel,
} from '../testing/link-models.js';
import { zeroLinkWork } from '../testing/link-work.js';
import { runReconcile } from '../testing/reconcile-harness.js';
import { rolenameNeeds } from './sync/needs.js';
import { noteWork } from './work.js';

vi.mock('./work.js', () => ({ noteWork: vi.fn() }));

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

type Query = Parameters<typeof rolenameNeeds>[1];

/**
 * Whether each pair of the link `link` (put in `model` as data) gets a
 * target when its child is reconciled: the reference the answers are held
 * against (plan 3.6). In the key's order.
 */
function madeByReconcile(model: Model, link: ModelItem<RelationshipData>) {
  const withLink = handModel({
    ...model,
    relationships: [...model.relationships, link],
  });
  const parent = withLink.entities.find((e) => e.data.id === link.data.parent)!;
  const key = link.data.parentKey
    ? parent.data.keys!.find((k) => k.id === link.data.parentKey)!
    : parent.data.keys!.find((k) => k.kind === 'primary')!;
  const after = runReconcile(withLink, link.data.child).model;
  const child = after.entities.find((e) => e.data.id === link.data.child)!;
  return key.attributes.map((attribute) => ({
    attribute,
    needed: !child.data.attributes.some((a) =>
      (a.migratedFrom ?? []).some(
        (o) => o.relationship === link.data.id && o.attribute === attribute,
      ),
    ),
  }));
}

const needed = (model: ReadonlyModel, query: Query) =>
  rolenameNeeds(model, query).map(({ attribute, needed: is }) => ({
    attribute,
    needed: is,
  }));

/** `p` named `P` with the key attributes given, and `c` with `own`. */
const named = (
  key: AttributeData[],
  own: AttributeData[],
  p: Partial<EntityData> = {},
) =>
  deepFreeze(
    handModel({
      entities: [
        entity('p', key, [['pk', 'primary', key.map((a) => a.id)]], {
          name: 'P',
          ...p,
        }),
        entity('c', own),
      ],
    }),
  );

type AttributeData = ReturnType<typeof attr>;

describe('롤네임 안내', () => {
  test('an answer per attribute of the selected key, in its order, with the two reasons', () => {
    const model = named(
      [attr('b', { name: 'B' }), attr('a', { name: 'A' })],
      [attr('x', { name: 'B' })],
    );
    expect(
      rolenameNeeds(model, {
        parent: 'p',
        child: 'c',
        kind: 'non-identifying',
      }),
    ).toEqual([
      {
        attribute: 'b',
        needed: true,
        reason: 'name-clash',
        suggestion: { name: 'P B' },
      },
      { attribute: 'a', needed: false },
    ]);
    expect(
      rolenameNeeds(model, {
        parent: 'p',
        child: 'p',
        kind: 'non-identifying',
      }),
    ).toEqual([
      { attribute: 'b', needed: true, reason: 'self-reference' },
      { attribute: 'a', needed: true, reason: 'self-reference' },
    ]);
  });

  test('nothing it cannot answer throws: an empty list', () => {
    const model = named([attr('id')], []);
    const none: [string, unknown, unknown][] = [
      [
        'a missing entity',
        model,
        { parent: 'p', child: 'nope', kind: 'non-identifying' },
      ],
      [
        'a parent without a primary key',
        deepFreeze(
          handModel({ entities: [entity('p', ['id']), entity('c', [])] }),
        ),
        { parent: 'p', child: 'c', kind: 'identifying' },
      ],
      [
        'many-to-many',
        model,
        { parent: 'p', child: 'c', kind: 'many-to-many' },
      ],
      [
        'a null model',
        null,
        { parent: 'p', child: 'c', kind: 'non-identifying' },
      ],
      ['a null query', model, null],
      ['an unknown kind', model, { parent: 'p', child: 'c', kind: 'subtype' }],
      [
        'a parentKey that names no key',
        model,
        { parent: 'p', child: 'c', kind: 'non-identifying', parentKey: 'nope' },
      ],
      [
        'items that break the schema',
        deepFreeze(
          handModel({
            entities: [
              entity('p', ['id'], [['pk', 'primary', ['id']]]),
              entity('c', [null as never]),
            ],
            subtypes: [
              {
                file: 'subtypes/s.yaml',
                data: { id: 's', supertype: 'p', members: null } as never,
              },
            ],
            relationships: [
              {
                file: 'relationships/x.yaml',
                data: { id: 'x', parent: 5 } as never,
              },
            ],
          }),
        ),
        { parent: 'p', child: 'c', kind: 'non-identifying' },
      ],
    ];
    for (const [name, m, q] of none) {
      const got = rolenameNeeds(m as never, q as never);
      // Items that break the schema elsewhere are passed over: the answer stands.
      const want =
        name === 'items that break the schema'
          ? [{ attribute: 'id', needed: false }]
          : [];
      expect(got, name).toEqual(want);
    }
  });

  /** `m` (`q` → `c`) without its target; `q.x` and `p.x` share the name, not the root. */
  const idModel = () =>
    deepFreeze(
      handModel({
        entities: [
          entity('c', []),
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('q', ['x'], [['pk', 'primary', ['x']]]),
        ],
        relationships: [rel('m', 'non-identifying', 'q', 'c')],
      }),
    );

  test('the pair order hangs on the link id: id a goes before m and is made, id z after it and is not', () => {
    const query = { parent: 'p', child: 'c', kind: 'non-identifying' } as const;
    expect(needed(idModel(), { ...query, id: 'a' })).toEqual([
      { attribute: 'x', needed: false },
    ]);
    expect(needed(idModel(), { ...query, id: 'z' })).toEqual([
      { attribute: 'x', needed: true },
    ]);
    expect(needed(idModel(), { ...query, id: 'a' })).toEqual(
      madeByReconcile(idModel(), rel('a', 'non-identifying', 'p', 'c')),
    );
    expect(needed(idModel(), { ...query, id: 'z' })).toEqual(
      madeByReconcile(idModel(), rel('z', 'non-identifying', 'p', 'c')),
    );
  });

  test('without an id it answers for the id relationshipId makes from the model, as if given', () => {
    const base = idModel();
    const query = { parent: 'p', child: 'c', kind: 'non-identifying' } as const;
    expect(rolenameNeeds(base, query)).toEqual(
      rolenameNeeds(base, { ...query, id: 'p_c' }),
    );
    // `p_c` taken by a member's id: `p_c_2`, which sorts after `m` too.
    const taken = deepFreeze(
      handModel({
        ...base,
        entities: [
          ...base.entities,
          entity('s', ['k'], [['pk', 'primary', ['k']]]),
          entity('t', []),
        ],
        subtypes: [
          {
            file: 'subtypes/st.yaml',
            data: {
              id: 'st',
              supertype: 's',
              members: [{ id: 'p_c', entity: 't' }],
            },
          },
        ],
      }),
    );
    expect(rolenameNeeds(taken, query)).toEqual(
      rolenameNeeds(taken, { ...query, id: 'p_c_2' }),
    );
    // An id that sorts before `m` changes the answer, so the made id matters.
    const early = deepFreeze(
      handModel({
        ...base,
        relationships: [rel('m', 'non-identifying', 'q', 'c')],
      }),
    );
    expect(needed(early, { ...query, id: 'b' })).not.toEqual(
      needed(early, query),
    );
  });

  test('only the link’s own pairs: a need it makes for the existing b → a is not answered', () => {
    // a → b identifying widens b's key to [bid, aid]; b → a would then bring
    // `aid` into `a`, which has its own `aid`. That is not this link's pair.
    const model = deepFreeze(
      handModel({
        entities: [
          entity(
            'a',
            [
              'aid',
              attr('bid', {
                migratedFrom: [from('b_a', 'bid')],
                nullable: false,
              }),
            ],
            [['pk', 'primary', ['aid']]],
          ),
          entity('b', ['bid'], [['pk', 'primary', ['bid']]]),
        ],
        relationships: [rel('b_a', 'non-identifying', 'b', 'a')],
      }),
    );
    expect(
      rolenameNeeds(model, { parent: 'a', child: 'b', kind: 'identifying' }),
    ).toEqual([{ attribute: 'aid', needed: false }]);
  });

  test('a real merge (AC-07 합성) is not needed; the same name of another root is', () => {
    const model = deepFreeze(
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity(
            'k',
            [
              'kid',
              attr('emp', {
                migratedFrom: [from('e_k', 'emp')],
                nullable: false,
              }),
            ],
            [['pk', 'primary', ['kid']]],
          ),
          entity(
            's',
            [
              'sno',
              attr('emp', {
                migratedFrom: [from('e_s', 'emp')],
                nullable: false,
              }),
            ],
            [['pk', 'primary', ['emp', 'sno']]],
          ),
          entity('x', ['emp'], [['pk', 'primary', ['emp']]]),
        ],
        relationships: [
          rel('e_k', 'non-identifying', 'e', 'k'),
          rel('e_s', 'identifying', 'e', 's'),
        ],
      }),
    );
    expect(
      needed(model, {
        parent: 's',
        child: 'k',
        kind: 'identifying',
        id: 's_k',
      }),
    ).toEqual([
      { attribute: 'emp', needed: false },
      { attribute: 'sno', needed: false },
    ]);
    expect(
      needed(model, { parent: 'x', child: 'k', kind: 'non-identifying' }),
    ).toEqual([{ attribute: 'emp', needed: true }]);
  });

  test('suggestions: the names the child will have are held first, and each suggestion as it is given', () => {
    // `P ID` migrates without a rolename, so the first pair's suggestion is `P ID 2`.
    const model = named(
      [attr('a', { name: 'ID' }), attr('b', { name: 'P ID' })],
      [attr('cid', { name: 'ID' })],
    );
    expect(
      rolenameNeeds(model, {
        parent: 'p',
        child: 'c',
        kind: 'non-identifying',
      }),
    ).toEqual([
      {
        attribute: 'a',
        needed: true,
        reason: 'name-clash',
        suggestion: { name: 'P ID 2' },
      },
      { attribute: 'b', needed: false },
    ]);
    // Two sources of one name: two suggestions that differ.
    const two = named(
      [attr('a', { name: 'ID' }), attr('b', { name: 'ID' })],
      [attr('cid', { name: 'ID' })],
    );
    expect(
      rolenameNeeds(two, {
        parent: 'p',
        child: 'c',
        kind: 'non-identifying',
      }).map((n) => n.suggestion),
    ).toEqual([{ name: 'P ID' }, { name: 'P ID 2' }]);
    // The child's attribute order does not change them.
    const own = [
      attr('c1', { name: 'P ID' }),
      attr('cid', { name: 'ID' }),
      attr('c2', { name: 'P ID 2' }),
    ];
    const one = named([attr('a', { name: 'ID' })], own);
    const other = named(
      [attr('a', { name: 'ID' })],
      [own[2]!, own[0]!, own[1]!],
    );
    const ask = { parent: 'p', child: 'c', kind: 'non-identifying' } as const;
    expect(rolenameNeeds(one, ask)).toEqual(rolenameNeeds(other, ask));
    expect(rolenameNeeds(one, ask)[0]!.suggestion).toEqual({ name: 'P ID 3' });
  });

  test('a physical suggestion only for a source with a physical name: the parent’s, else its id in capitals', () => {
    const ask = { parent: 'p', child: 'c', kind: 'non-identifying' } as const;
    const bare = named(
      [attr('id', { name: 'ID', physical: { name: 'ID' } })],
      [attr('cid', { name: 'ID' })],
    );
    expect(rolenameNeeds(bare, ask)[0]!.suggestion).toEqual({
      name: 'P ID',
      physical: { name: 'P_ID' },
    });
    const table = named(
      [attr('id', { name: 'ID', physical: { name: 'ID' } })],
      [attr('cid', { name: 'ID' })],
      { physical: { name: 'PARENT' } },
    );
    expect(rolenameNeeds(table, ask)[0]!.suggestion).toEqual({
      name: 'P ID',
      physical: { name: 'PARENT_ID' },
    });
  });

  test('the suggestions given back as rolenames make those pairs', () => {
    const model = named(
      [attr('a', { name: 'ID' }), attr('b', { name: 'ID' })],
      [attr('cid', { name: 'ID' })],
    );
    const answer = rolenameNeeds(model, {
      parent: 'p',
      child: 'c',
      kind: 'non-identifying',
      id: 'r',
    });
    const run = runReconcile(
      handModel({
        ...model,
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      }),
      'c',
      {
        rolenames: [
          {
            link: 'r',
            rolenames: new Map(
              answer
                .filter((n) => n.suggestion)
                .map((n) => [n.attribute, n.suggestion!]),
            ),
            clear: new Set(),
          },
        ],
      },
    );
    expect(run.result.ok && run.result.unmade).toEqual([]);
  });

  test('on the example without each relationship and its migrated attributes, and on the model of three id keys, the answer is what reconcile makes', async () => {
    const example = await exampleModel();
    const cases: [Model, ModelItem<RelationshipData>][] = [];
    for (const link of example.relationships) {
      if (link.data.kind === 'many-to-many') continue;
      const entities = example.entities.map((item) => {
        const gone = new Set(
          item.data.attributes
            .filter((a) =>
              (a.migratedFrom ?? []).some(
                (o) => o.relationship === link.data.id,
              ),
            )
            .map((a) => a.id),
        );
        if (gone.size === 0) return item;
        const keys = (item.data.keys ?? [])
          .map((k) => ({
            ...k,
            attributes: k.attributes.filter((a) => !gone.has(a)),
          }))
          .filter((k) => k.attributes.length > 0);
        const data: EntityData = {
          ...item.data,
          attributes: item.data.attributes.filter((a) => !gone.has(a.id)),
        };
        if (keys.length > 0) data.keys = keys;
        else delete data.keys;
        return { file: item.file, data };
      });
      const without = handModel({
        ...example,
        entities,
        relationships: example.relationships.filter((r) => r !== link),
      });
      cases.push([without, link]);
    }
    const ids = sameIdModel();
    for (const parent of ['e1', 'e2', 'e3']) {
      for (const child of ['e1', 'e2', 'e3']) {
        for (const kind of ['identifying', 'non-identifying'] as const) {
          cases.push([ids, rel(`${parent}_${child}`, kind, parent, child)]);
        }
      }
    }
    expect(cases).toHaveLength(10 + 18);
    for (const [model, link] of cases) {
      const { id, kind, parent, child, parentKey } = link.data;
      const query = {
        id,
        kind: kind as Query['kind'],
        parent,
        child,
        ...(parentKey ? { parentKey } : {}),
      };
      expect(needed(deepFreeze(model), query), id).toEqual(
        madeByReconcile(model, link),
      );
    }
  });
});
