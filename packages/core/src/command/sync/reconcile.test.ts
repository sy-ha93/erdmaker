import { writeFileSync } from 'node:fs';
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vitest';
import type {
  AttributeData,
  EntityData,
  Model,
  ModelItem,
} from '../../model/types.js';
import { exampleModel, handModel, snapshotOf } from '../../testing/editing.js';
import { strippedExample } from '../../testing/stripped-example.js';
import { Random } from '../../testing/generate.js';
import {
  attr,
  entity,
  from,
  pc,
  randomLinkModel,
  rel,
  sub,
} from '../../testing/link-models.js';
import { zeroLinkWork } from '../../testing/link-work.js';
import {
  naiveReconcile,
  type NaiveRolenames,
} from '../../testing/naive-sync.js';
import { runReconcile } from '../../testing/reconcile-harness.js';
import { noteWork } from '../work.js';
import type { LinkRolenames, Rolename } from './reconcile.js';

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

/** Rolenames of one link: `{ attribute: rolename }`, and attributes to clear. */
const names = (
  link: string,
  given: Record<string, Rolename> = {},
  clear: string[] = [],
): LinkRolenames => ({
  link,
  rolenames: new Map(Object.entries(given)),
  clear: new Set(clear),
});

const isObject = (value: unknown): value is object =>
  typeof value === 'object' && value !== null;

/** E's data in `model`. */
const dataOf = (model: Model, id: string): EntityData =>
  model.entities.find((item) => item.data.id === id)!.data;

/**
 * `reconcile` of `entityId`, checked against the naive reference on the
 * same input (plan 3.4): the same refusal, or the same attributes (with
 * their key order), keys, flags, unmade pairs, diverged targets and frozen
 * attributes. The input is deep-frozen and must be the same afterwards.
 */
function once(
  model: Model,
  entityId: string,
  options: { start?: Model; rolenames?: LinkRolenames[] } = {},
) {
  const before = snapshotOf(model);
  const run = runReconcile(model, entityId, options);
  expect(snapshotOf(model)).toEqual(before);
  const naive = naiveReconcile(
    model,
    options.start ?? model,
    entityId,
    (options.rolenames ?? []) as NaiveRolenames[],
  );
  const { result } = run;
  if (!naive.ok) {
    expect(result).toEqual(naive);
  } else {
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('refused');
    const unmade = result.unmade.map((one) => {
      const rest: Record<string, unknown> = { ...one };
      delete rest.parent;
      return rest;
    });
    expect(unmade).toEqual(naive.unmade);
    expect(result.diverged).toEqual(naive.diverged);
    expect(result.frozen).toEqual(naive.frozen);
    expect(result.change !== undefined).toBe(naive.changed);
    if (result.change) {
      const got = dataOf(run.model, entityId);
      const want = naive.entity as unknown as EntityData;
      expect(got.attributes).toEqual(want.attributes);
      expect(
        got.attributes.map((a) => (isObject(a) ? Object.keys(a) : a)),
      ).toEqual(want.attributes.map((a) => (isObject(a) ? Object.keys(a) : a)));
      expect(got.keys).toEqual(want.keys);
      expect({
        keysChanged: result.change.keysChanged,
        keyAttributesChanged: result.change.keyAttributesChanged,
        primaryDropped: result.change.primaryDropped,
        originsChanged: result.change.originsChanged,
      }).toEqual({
        keysChanged: naive.keysChanged,
        keyAttributesChanged: naive.keyAttributesChanged,
        primaryDropped: naive.primaryDropped,
        originsChanged: naive.originsChanged,
      });
    }
  }
  return {
    ...run,
    entity: dataOf(run.model, entityId),
    ok: result.ok ? result : undefined,
  };
}

/** The end guard of FR-04: the attributes of the start model, its links, and one. */
function guardOf(start: Model): number {
  let count = 1 + start.relationships.length;
  for (const item of start.entities) count += item.data.attributes.length;
  for (const item of start.subtypes) count += item.data.members.length;
  return count;
}

/** Passes needed by the rows and steps, for the distribution of section 7. */
const passesSeen = new Map<number | 'endless' | 'over', number>();
const overSeen: string[] = [];

// `RECONCILE_PASSES=<file>` writes the distribution there, by hand.
afterAll(() => {
  const out = process.env.RECONCILE_PASSES;
  if (out)
    writeFileSync(
      out,
      JSON.stringify({ passes: [...passesSeen], over: overSeen }),
    );
});

/**
 * `once`, then E reconciled again from each result (D-10: one reconcile is
 * not the end, the fixpoint is), with the same rolenames and the start
 * facts of the sub-command (FR-03 "시작 상태": every reconcile of a phase
 * compares with the sub-command's start), each pass checked against the
 * reference, until a pass changes nothing or is refused. `passes` counts
 * the reconciles, the last one that changes nothing included; `endless`
 * when it still changes after the guard's number of passes (the reference
 * agreeing at every pass).
 */
function both(
  model: Model,
  entityId: string,
  options: { start?: Model; rolenames?: LinkRolenames[] } = {},
  fixpoint: 'must' | 'may-not' = 'must',
) {
  const first = once(model, entityId, options);
  const start = options.start ?? model;
  const guard = guardOf(start);
  let current = first;
  let passes = 1;
  // Past the guard too, to see whether a finite case would need more.
  while (current.ok?.change && passes <= 4 * guard) {
    current = once(current.model, entityId, { ...options, start });
    passes += 1;
  }
  const endless = current.ok?.change !== undefined;
  const key = endless ? 'endless' : passes > guard ? 'over' : passes;
  passesSeen.set(key, (passesSeen.get(key) ?? 0) + 1);
  if (key === 'over') overSeen.push(`${entityId} ${passes}/${guard}`);
  if (fixpoint === 'must') {
    expect(endless, `${entityId} reaches a fixpoint`).toBe(false);
  }
  if (!endless) {
    expect(passes, 'within the end guard').toBeLessThanOrEqual(guard);
  }
  return {
    ...first,
    passes: endless ? Infinity : passes,
    fixpoint: current.model,
  };
}

/** A migrated attribute, as the reconcile writes one: keys in schema order. */
const migrated = (
  id: string,
  origins: [string, string][],
  extra: Partial<AttributeData> = {},
  base: Partial<AttributeData> = {},
): AttributeData => {
  const made = {
    id,
    name: id,
    ...base,
    type: { base: 'integer' },
    ...extra,
    migratedFrom: origins.map(([l, a]) => from(l, a)),
  } as AttributeData;
  return made;
};

const keyIds = (data: EntityData, key: string) =>
  data.keys?.find((k) => k.id === key)?.attributes;

describe('맞추기(E)', () => {
  describe('이주의 모양 (AC-02을 함수로)', () => {
    test('identifying: the attribute is appended with nullable false and is put at the end of the primary key', () => {
      const { entity: c, ok } = both(
        pc([rel('r', 'identifying', 'p', 'c')]),
        'c',
      );
      expect(c.attributes).toEqual([
        attr('seq'),
        {
          id: 'id',
          name: 'id',
          type: { base: 'integer' },
          nullable: false,
          migratedFrom: [from('r', 'id')],
        },
      ]);
      expect(Object.keys(c.attributes[1]!)).toEqual([
        'id',
        'name',
        'type',
        'nullable',
        'migratedFrom',
      ]);
      expect(c.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['seq', 'id'] },
      ]);
      expect(ok?.change).toMatchObject({
        keysChanged: true,
        originsChanged: true,
        primaryDropped: false,
      });
    });

    test('non-identifying: the same attribute, and the keys stay the same list', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')]);
      const { entity: c, ok } = both(model, 'c');
      expect(c.attributes[1]).toEqual(
        migrated('id', [['r', 'id']], { nullable: false }),
      );
      expect(c.keys).toBe(dataOf(model, 'c').keys);
      expect(ok?.change?.keysChanged).toBe(false);
    });

    test('optional (cardinality.parent zero-or-one): no nullable key', () => {
      const { entity: c } = both(
        pc([
          rel('r', 'non-identifying', 'p', 'c', {
            cardinality: { parent: 'zero-or-one' },
          }),
        ]),
        'c',
      );
      expect(c.attributes[1]).toEqual(migrated('id', [['r', 'id']]));
      expect(c.attributes[1]).not.toHaveProperty('nullable');
    });

    test('a self-reference without a rolename makes nothing: its pair is unmade, self-reference', () => {
      const { ok } = both(pc([rel('p_p', 'non-identifying', 'p', 'p')]), 'p');
      expect(ok).toEqual({
        ok: true,
        change: undefined,
        unmade: [
          { link: 'p_p', attribute: 'id', parent: 0, reason: 'self-reference' },
        ],
        diverged: [],
        frozen: [],
      });
    });

    test('a self-reference with a rolename makes a rolenamed attribute outside the primary key', () => {
      const { entity: p } = both(
        pc([rel('p_p', 'non-identifying', 'p', 'p')]),
        'p',
        {
          rolenames: [names('p_p', { id: { name: '상위' } })],
        },
      );
      expect(p.attributes[2]).toEqual({
        id: 'sangwi',
        name: '상위',
        type: { base: 'integer' },
        nullable: false,
        migratedFrom: [from('p_p', 'id')],
        rolenamed: true,
      });
      expect(Object.keys(p.attributes[2]!)).toEqual([
        'id',
        'name',
        'type',
        'nullable',
        'migratedFrom',
        'rolenamed',
      ]);
      expect(p.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id'] },
      ]);
    });

    test('a composite key migrates in its order and, identifying, goes to the end of the primary key in that order', () => {
      const model = pc([rel('r', 'identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['nm', 'id']]]),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'nm', 'id']);
      expect(keyIds(c, 'pk')).toEqual(['seq', 'nm', 'id']);
    });

    test('a child without a primary key gets one, pk, for an identifying link', () => {
      const model = pc([rel('r', 'identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity('c', []),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id'] },
      ]);
      expect(Object.keys(c.keys![0]!)).toEqual(['id', 'kind', 'attributes']);
    });

    test('a parentKey selects that key: only its attributes migrate (an alternate, and an inversion key too)', () => {
      for (const kind of ['alternate', 'inversion'] as const) {
        const model = pc(
          [rel('r', 'non-identifying', 'p', 'c', { parentKey: 'ak' })],
          {
            entities: [
              entity(
                'p',
                ['id', 'nm'],
                [
                  ['pk', 'primary', ['id']],
                  ['ak', kind, ['nm']],
                ],
              ),
              entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
            ],
          },
        );
        const { entity: c } = both(model, 'c');
        expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'nm']);
      }
    });

    test('values: every name and type field is copied as new data; type in schema order, physical.types in its own', () => {
      const source = {
        id: 'id',
        name: 'ID',
        term: 'id_t',
        type: { precision: 10, base: 'decimal' },
        physical: {
          types: { postgresql: 'numeric(10)', mysql: 'decimal(10)' },
          name: 'ID_COL',
        },
      } as AttributeData;
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', [source, 'nm'], [['pk', 'primary', ['id']]]),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
        ],
      });
      const { entity: c } = both(model, 'c');
      const target = c.attributes[1]!;
      expect(target).toEqual({
        id: 'id',
        name: 'ID',
        term: 'id_t',
        type: { base: 'decimal', precision: 10 },
        nullable: false,
        physical: {
          name: 'ID_COL',
          types: { postgresql: 'numeric(10)', mysql: 'decimal(10)' },
        },
        migratedFrom: [from('r', 'id')],
      });
      expect(Object.keys(target)).toEqual([
        'id',
        'name',
        'term',
        'type',
        'nullable',
        'physical',
        'migratedFrom',
      ]);
      expect(Object.keys(target.type!)).toEqual(['base', 'precision']);
      expect(Object.keys(target.physical!)).toEqual(['name', 'types']);
      expect(Object.keys(target.physical!.types!)).toEqual([
        'postgresql',
        'mysql',
      ]);
      expect(target.type).not.toBe(source.type);
      expect(target.physical!.types).not.toBe(source.physical!.types);
    });

    test('a domain is copied and a type the source lacks is removed', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity(
            'p',
            [{ id: 'id', name: 'id', domain: 'number' }],
            [['pk', 'primary', ['id']]],
          ),
          entity(
            'c',
            [attr('seq'), migrated('id', [['r', 'id']], { nullable: false })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.attributes[1]).toEqual({
        id: 'id',
        name: 'id',
        domain: 'number',
        nullable: false,
        migratedFrom: [from('r', 'id')],
      });
    });

    test('a child attribute with the source’s name: the pair is unmade, name-clash, naming that attribute', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', attr('cid', { name: 'id' })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
      const { ok } = both(model, 'c');
      expect(ok?.change).toBeUndefined();
      expect(ok?.unmade).toEqual([
        {
          link: 'r',
          attribute: 'id',
          parent: 0,
          reason: 'name-clash',
          clash: 'cid',
        },
      ]);
    });
  });

  describe('순서', () => {
    test('the links in any order in the model give the same result', () => {
      const links = [
        rel('z', 'non-identifying', 'q', 'c'),
        rel('a', 'non-identifying', 'p', 'c'),
      ];
      const make = (relationships: ModelItem<never>[]) =>
        handModel({
          entities: [
            entity('p', ['x'], [['pk', 'primary', ['x']]]),
            entity('q', ['y'], [['pk', 'primary', ['y']]]),
            entity('c', []),
          ],
          relationships,
        });
      const one = both(make(links as never), 'c').entity;
      const two = both(make([links[1], links[0]] as never), 'c').entity;
      expect(one).toEqual(two);
      expect(one.attributes.map((a) => a.id)).toEqual(['x', 'y']);
    });

    test('a key in reverse lexical order with a new rolename in the middle: the new targets stand in pair order', () => {
      const model = handModel({
        entities: [
          entity(
            'p',
            ['id', 'nm', 'x'],
            [['pk', 'primary', ['x', 'nm', 'id']]],
          ),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
        ],
        relationships: [rel('r', 'identifying', 'p', 'c')],
      });
      const { entity: c } = both(model, 'c', {
        rolenames: [names('r', { nm: { name: 'Role', id: 'role' } })],
      });
      expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'x', 'role', 'id']);
      expect(keyIds(c, 'pk')).toEqual(['seq', 'x', 'role', 'id']);
    });

    test('a link of a smaller id merged into an existing bundle: the sources are sorted again (AC-07 출처의 순서)', () => {
      const model = handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('c', [migrated('x', [['z', 'x']], { nullable: false })]),
        ],
        relationships: [
          rel('z', 'non-identifying', 'p', 'c'),
          rel('a', 'non-identifying', 'p', 'c'),
        ],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(c.attributes).toEqual([
        migrated(
          'x',
          [
            ['a', 'x'],
            ['z', 'x'],
          ],
          { nullable: false },
        ),
      ]);
      expect(ok?.change?.originsChanged).toBe(true);
      expect(ok?.change?.keysChanged).toBe(false);
    });

    test('sources written out of pair order are sorted: by link id, then by place in the key', () => {
      // p.x and p.y both come from g.k and are named K: one root, one name.
      const model = handModel({
        entities: [
          entity('g', ['k'], [['pk', 'primary', ['k']]]),
          entity(
            'p',
            [
              migrated('x', [['l1', 'k']], { name: 'K', nullable: false }),
              migrated('y', [['l2', 'k']], { name: 'K', nullable: false }),
            ],
            [['pk', 'primary', ['y', 'x']]],
          ),
          entity('c', [
            migrated(
              'x',
              [
                ['r', 'x'],
                ['r', 'y'],
              ],
              { name: 'K', nullable: false },
            ),
          ]),
        ],
        relationships: [
          rel('l1', 'non-identifying', 'g', 'p'),
          rel('l2', 'non-identifying', 'g', 'p'),
          rel('r', 'non-identifying', 'p', 'c'),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.attributes[0]!.migratedFrom).toEqual([
        from('r', 'y'),
        from('r', 'x'),
      ]);
    });
  });

  describe('언 속성', () => {
    /**
     * `c.x` from `p_c` (identifying) and `q_c`, out of order, its name not
     * the source's and not in the primary key: thawed, all three would change.
     */
    const frozenBy = (
      q: ModelItem<EntityData>,
      extra: ModelItem<never>[] = [],
      qc = rel('q_c', 'non-identifying', 'q', 'c'),
    ) =>
      handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          q,
          entity(
            'c',
            [
              'seq',
              migrated(
                'x',
                [
                  ['q_c', 'x'],
                  ['p_c', 'x'],
                ],
                { name: 'other' },
              ),
            ],
            [['pk', 'primary', ['seq']]],
          ),
          ...(extra as never[]),
        ],
        relationships: [rel('p_c', 'identifying', 'p', 'c'), qc],
      });

    test.each([
      [
        '(가) a source of a link that cannot be synced (its parent has no primary key)',
        frozenBy(entity('q', ['x'])),
      ],
      [
        '(가) a source of a link whose id two links have',
        handModel({
          ...frozenBy(entity('q', ['x'], [['pk', 'primary', ['x']]])),
          relationships: [
            rel('p_c', 'identifying', 'p', 'c'),
            rel('q_c', 'non-identifying', 'q', 'c'),
            rel('q_c', 'non-identifying', 'q', 'c'),
          ],
        }),
      ],
      [
        '(나) a source of a link that does not come into the entity',
        frozenBy(
          entity('q', ['x'], [['pk', 'primary', ['x']]]),
          [entity('d', [])] as never,
          rel('q_c', 'non-identifying', 'q', 'd'),
        ),
      ],
    ])('%s: values, sources and key membership all stay', (_name, model) => {
      const { ok } = both(model, 'c');
      expect(ok?.change).toBeUndefined();
      expect(ok?.frozen).toEqual(['x']);
    });

    test('(다) two attributes holding one pair are both frozen, and no new target is made for it', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              'seq',
              migrated('a', [['r', 'id']], { name: 'wrong' }),
              migrated('b', [['r', 'id']]),
            ],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
      const { ok } = both(model, 'c');
      expect(ok?.change).toBeUndefined();
      expect(ok?.frozen).toEqual(['a', 'b']);
    });

    test('the source of a link the model lacks is cut off; an attribute left with none goes from the attributes and every key', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              'seq',
              migrated(
                'id',
                [
                  ['gone', 'id'],
                  ['r', 'id'],
                ],
                { nullable: false },
              ),
              migrated('y', [['gone', 'y']]),
            ],
            [
              ['pk', 'primary', ['seq']],
              ['ak', 'alternate', ['y', 'seq']],
              ['ie', 'inversion', ['y']],
            ],
          ),
        ],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(c.attributes).toEqual([
        attr('seq'),
        migrated('id', [['r', 'id']], { nullable: false }),
      ]);
      expect(c.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['seq'] },
        { id: 'ak', kind: 'alternate', attributes: ['seq'] },
      ]);
      expect(ok?.frozen).toEqual([]);
    });

    test('a pair written twice by a target that is not frozen counts once; a frozen one keeps its list', () => {
      const model = handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('q', ['y']),
          entity('c', [
            migrated(
              'x',
              [
                ['r', 'x'],
                ['r', 'x'],
              ],
              { nullable: false },
            ),
            migrated('y', [
              ['q_c', 'y'],
              ['q_c', 'y'],
            ]),
          ]),
        ],
        relationships: [
          rel('r', 'non-identifying', 'p', 'c'),
          rel('q_c', 'non-identifying', 'q', 'c'),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.attributes[0]!.migratedFrom).toEqual([from('r', 'x')]);
      expect(c.attributes[1]).toBe(dataOf(model, 'c').attributes[1]);
    });
  });

  describe('있는 대상과 롤네임', () => {
    test('the removals come before the new ids: a new target takes the id just freed (x, not x_2)', () => {
      // `c.x` came from `p.x`, which `p`'s key no longer holds; `q.x` comes in new.
      const model = handModel({
        entities: [
          entity('p', ['x', 'y'], [['pk', 'primary', ['y']]]),
          entity('q', ['x'], [['pk', 'primary', ['x']]]),
          entity('c', [migrated('x', [['p_c', 'x']], { nullable: false })]),
        ],
        relationships: [
          rel('p_c', 'non-identifying', 'p', 'c'),
          rel('q_c', 'non-identifying', 'q', 'c'),
        ],
      });
      const { entity: c } = both(model, 'c');
      expect(c.attributes).toEqual([
        migrated('y', [['p_c', 'y']], { nullable: false }),
        migrated('x', [['q_c', 'x']], { nullable: false }),
      ]);
    });

    /** AC-07 합성: `k.emp` merged from `e_k` and `s_k`. */
    const merged = () =>
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity(
            'k',
            [
              migrated(
                'emp',
                [
                  ['e_k', 'emp'],
                  ['s_k', 'emp'],
                ],
                { nullable: false },
              ),
              migrated('sno', [['s_k', 'sno']], { nullable: false }),
            ],
            [['pk', 'primary', ['emp', 'sno']]],
          ),
          entity(
            's',
            ['sno', migrated('emp', [['e_s', 'emp']], { nullable: false })],
            [['pk', 'primary', ['emp', 'sno']]],
          ),
        ],
        relationships: [
          rel('e_k', 'non-identifying', 'e', 'k'),
          rel('e_s', 'identifying', 'e', 's'),
          rel('s_k', 'identifying', 's', 'k'),
        ],
      });

    test('the merged model is a fixpoint', () => {
      expect(both(merged(), 'k').ok?.change).toBeUndefined();
      expect(both(merged(), 's').ok?.change).toBeUndefined();
    });

    test('a rolename takes its pair out of a bundle: a new rolenamed target, in the primary key; the other keeps its one source and leaves it', () => {
      const { entity: k } = both(merged(), 'k', {
        start: merged(),
        rolenames: [names('s_k', { emp: { name: '배우자사번' } })],
      });
      expect(k.attributes).toEqual([
        migrated('emp', [['e_k', 'emp']], { nullable: false }),
        migrated('sno', [['s_k', 'sno']], { nullable: false }),
        {
          id: 'baeujasabeon',
          name: '배우자사번',
          type: { base: 'integer' },
          nullable: false,
          migratedFrom: [from('s_k', 'emp')],
          rolenamed: true,
        },
      ]);
      expect(keyIds(k, 'pk')).toEqual(['sno', 'baeujasabeon']);
    });

    test('a rolename with another id for an existing target is refused: it keeps its id', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', migrated('id', [['r', 'id']], { nullable: false })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
      const { result } = both(model, 'c', {
        rolenames: [names('r', { id: { name: 'X', id: 'other' } })],
      });
      expect(result).toEqual({
        ok: false,
        code: 'id-taken',
        message:
          'attribute "id" of entity "c" keeps its id: a rolename id is only for a new attribute',
      });
    });

    test('a rolename id taken in the entity is refused with the F03 message; one freed by a removal is not', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', migrated('old', [['gone', 'x']])],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
      expect(
        both(model, 'c', {
          rolenames: [names('r', { id: { name: 'X', id: 'seq' } })],
        }).result,
      ).toEqual({
        ok: false,
        code: 'id-taken',
        message: 'attribute id "seq" is already used in entity "c"',
      });
      const { entity: c } = both(model, 'c', {
        rolenames: [names('r', { id: { name: 'X', id: 'old' } })],
      });
      expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'old']);
    });

    test('a rolename without an id takes the attribute id rule: its physical name, else its name, with a suffix', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity('c', ['seq', 'mgr_id'], [['pk', 'primary', ['seq']]]),
        ],
      });
      const { entity: c } = both(model, 'c', {
        rolenames: [
          names('r', { id: { name: '담당', physical: { name: 'MGR_ID' } } }),
        ],
      });
      expect(c.attributes[2]).toEqual({
        id: 'mgr_id_2',
        name: '담당',
        type: { base: 'integer' },
        nullable: false,
        physical: { name: 'MGR_ID' },
        migratedFrom: [from('r', 'id')],
        rolenamed: true,
      });
    });

    /** PC with `r` and `c.id` an ordinary target; `p.id` has a term and a physical name. */
    const named = (target: Partial<AttributeData> = {}) =>
      pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity(
            'p',
            [
              attr('id', {
                term: 'id_t',
                physical: { name: 'ID', types: { mysql: 'int' } },
              }),
              'nm',
            ],
            [['pk', 'primary', ['id']]],
          ),
          entity(
            'c',
            [
              'seq',
              migrated(
                'id',
                [['r', 'id']],
                {
                  nullable: false,
                  physical: { name: 'ID', types: { mysql: 'int' } },
                  ...target,
                },
                { term: 'id_t' },
              ),
            ],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });

    test('a relationship rolename replaces the name fields: the name given, the term gone, the physical name given or gone', () => {
      const { entity: c } = both(named(), 'c', {
        rolenames: [names('r', { id: { name: '담당' } })],
      });
      expect(c.attributes[1]).toEqual({
        id: 'id',
        name: '담당',
        type: { base: 'integer' },
        nullable: false,
        physical: { types: { mysql: 'int' } },
        migratedFrom: [from('r', 'id')],
        rolenamed: true,
      });
    });

    test('clearing a rolename gives the target the source’s name fields back and keeps its id; with a rolename for the pair too, the rolename stays', () => {
      const role = named({
        name: '담당',
        rolenamed: true,
        physical: { types: { mysql: 'int' } },
      });
      const { entity: c } = both(role, 'c', {
        rolenames: [names('r', {}, ['id'])],
      });
      expect(c.attributes[1]).toEqual({
        id: 'id',
        name: 'id',
        term: 'id_t',
        type: { base: 'integer' },
        nullable: false,
        physical: { name: 'ID', types: { mysql: 'int' } },
        migratedFrom: [from('r', 'id')],
      });
      const kept = both(role, 'c', {
        rolenames: [names('r', { id: { name: '새' } }, ['id'])],
      }).entity;
      expect(kept.attributes[1]).toMatchObject({ name: '새', rolenamed: true });
    });

    test('a rolenamed target keeps its name fields and follows the type fields, nullable and scope', () => {
      const model = pc(
        [
          rel('r', 'non-identifying', 'p', 'c', {
            scope: 'physical',
            cardinality: { parent: 'zero-or-one' },
          }),
        ],
        {
          entities: [
            entity(
              'p',
              [
                attr('id', {
                  type: { base: 'string', length: 9 },
                  physical: { name: 'ID' },
                }),
                'nm',
              ],
              [['pk', 'primary', ['id']]],
            ),
            entity(
              'c',
              [
                'seq',
                migrated('mine', [['r', 'id']], {
                  name: '담당',
                  nullable: false,
                  physical: { name: 'MINE' },
                  rolenamed: true,
                }),
              ],
              [['pk', 'primary', ['seq']]],
            ),
          ],
        },
      );
      const { entity: c } = both(model, 'c');
      expect(c.attributes[1]).toEqual({
        id: 'mine',
        name: '담당',
        scope: 'physical',
        type: { base: 'string', length: 9 },
        physical: { name: 'MINE' },
        migratedFrom: [from('r', 'id')],
        rolenamed: true,
      });
    });

    describe('식별인 자기 참조', () => {
      const selfRef = (parentKey?: string) =>
        handModel({
          entities: [
            entity(
              'p',
              ['x'],
              [
                ['pk', 'primary', ['x']],
                ['ak', 'alternate', ['x']],
              ],
            ),
          ],
          relationships: [
            rel('p_p', 'identifying', 'p', 'p', parentKey ? { parentKey } : {}),
          ],
        });

      test('choosing the primary key, the rolenamed target joins it and so becomes a pair again: unmade, self-reference', () => {
        const first = both(selfRef(), 'p', {
          rolenames: [names('p_p', { x: { name: 'up' } })],
        });
        expect(keyIds(first.entity, 'pk')).toEqual(['x', 'up']);
        const second = both(first.model, 'p', { start: first.model });
        expect(second.ok?.change).toBeUndefined();
        expect(second.ok?.unmade).toEqual([
          { link: 'p_p', attribute: 'up', parent: 0, reason: 'self-reference' },
        ]);
      });

      test('choosing an alternate key without that column, it reaches “nothing changes”', () => {
        const first = both(selfRef('ak'), 'p', {
          rolenames: [names('p_p', { x: { name: 'up' } })],
        });
        expect(keyIds(first.entity, 'pk')).toEqual(['x', 'up']);
        const second = both(first.model, 'p', { start: first.model });
        expect(second.ok).toEqual({
          ok: true,
          change: undefined,
          unmade: [],
          diverged: [],
          frozen: [],
        });
      });
    });
  });

  describe('합치기', () => {
    /** `k.emp` from `e_k`; `s` gets `emp` from `e_s`; `s_k` new into `k`. */
    const merging = (
      sPk: string[],
      k: (string | AttributeData)[] = [],
      extra: Partial<AttributeData> = {},
      eS: 'identifying' | 'non-identifying' = 'identifying',
    ) =>
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('k', [
            migrated('emp', [['e_k', 'emp']], { nullable: false }),
            ...k.map((a) => (typeof a === 'string' ? attr(a) : a)),
          ]),
          entity(
            's',
            [
              'sno',
              migrated('emp', [['e_s', 'emp']], { nullable: false, ...extra }),
            ],
            [['pk', 'primary', sPk]],
          ),
        ],
        relationships: [
          rel('e_k', 'non-identifying', 'e', 'k'),
          rel('e_s', eS, 'e', 's'),
          rel('s_k', 'identifying', 's', 'k'),
        ],
      });

    test('same root, same name, same fields: merged, the sources in pair order; the primary key is made in pair order', () => {
      const { entity: k } = both(merging(['emp', 'sno']), 'k');
      expect(k.attributes).toEqual([
        migrated(
          'emp',
          [
            ['e_k', 'emp'],
            ['s_k', 'emp'],
          ],
          { nullable: false },
        ),
        migrated('sno', [['s_k', 'sno']], { nullable: false }),
      ]);
      expect(k.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['emp', 'sno'] },
      ]);
      // In the other key order the merged target is still one.
      expect(
        both(merging(['sno', 'emp']), 'k').entity.attributes.map((a) => a.id),
      ).toEqual(['emp', 'sno']);
    });

    test('a rolenamed bundle is no candidate: a pair of another name gets its own target (AC-07 boss)', () => {
      const model = merging(['emp', 'sno'], [], {
        name: 'boss',
        rolenamed: true,
      });
      const { entity: k } = both(model, 'k');
      // The id is the source's, with a suffix (FR-03 7); the name is the rolename's.
      expect(k.attributes.map((a) => [a.id, a.name])).toEqual([
        ['emp', 'emp'],
        ['emp_2', 'boss'],
        ['sno', 'sno'],
      ]);
    });

    test('a rolenamed target is never merged into, even with the source’s name and root: a clash', () => {
      const model = merging(['emp', 'sno'], []);
      const k = dataOf(model, 'k');
      const rolenamed = handModel({
        ...model,
        entities: model.entities.map((item) =>
          item.data.id === 'k'
            ? {
                ...item,
                data: {
                  ...k,
                  attributes: [{ ...k.attributes[0]!, rolenamed: true }],
                },
              }
            : item,
        ),
      });
      const { ok } = both(rolenamed, 'k');
      expect(ok?.unmade).toEqual([
        {
          link: 's_k',
          attribute: 'emp',
          parent: 2,
          reason: 'name-clash',
          clash: 'emp',
        },
      ]);
    });

    test('roots are found again after each merge: a walk that comes back through the merged target sees its new sources (FR-05)', () => {
      // `e0.b` comes from `e1.t` through `l2`. Merging `(l0, b)` into `t`
      // closes a cycle, so after it `t` has no root and `l1` merges nothing.
      const model = handModel({
        entities: [
          entity(
            'e0',
            [
              attr('a', { name: 'k' }),
              attr('b', { name: 'k', migratedFrom: [from('l2', 't')] }),
            ],
            [['pk', 'primary', ['a', 'b']]],
          ),
          entity(
            'e1',
            [
              attr('s0'),
              attr('t', {
                name: 'k',
                nullable: false,
                migratedFrom: [from('l0', 'a')],
              }),
            ],
            [['pk', 'primary', ['s0']]],
          ),
        ],
        relationships: [
          rel('l0', 'non-identifying', 'e0', 'e1'),
          rel('l1', 'non-identifying', 'e0', 'e1'),
          rel('l2', 'non-identifying', 'e1', 'e0'),
        ],
      });
      const { entity: e1, ok } = both(model, 'e1');
      expect(e1.attributes[1]!.migratedFrom).toEqual([
        from('l0', 'a'),
        from('l0', 'b'),
      ]);
      expect(ok?.unmade).toEqual([
        {
          link: 'l1',
          attribute: 'a',
          parent: 0,
          reason: 'name-clash',
          clash: 't',
        },
        {
          link: 'l1',
          attribute: 'b',
          parent: 0,
          reason: 'name-clash',
          clash: 't',
        },
      ]);
    });

    test('the names compared are those E will have (D-08): a target drifted to the new source’s name takes its own source’s, so no clash', () => {
      const model = handModel({
        entities: [
          entity('c', [
            attr('id', {
              name: 'Old',
              nullable: false,
              migratedFrom: [from('r', 'id')],
            }),
          ]),
          entity('p', [attr('id', { name: 'S' })], [['pk', 'primary', ['id']]]),
          entity('q', [attr('k', { name: 'Old' })], [['pk', 'primary', ['k']]]),
        ],
        relationships: [
          rel('r', 'non-identifying', 'p', 'c'),
          rel('q_c', 'non-identifying', 'q', 'c'),
        ],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(c.attributes).toEqual([
        migrated('id', [['r', 'id']], { name: 'S', nullable: false }),
        migrated('k', [['q_c', 'k']], { name: 'Old', nullable: false }),
      ]);
      expect(ok?.unmade).toEqual([]);
    });

    test('the same name with another root is a clash (AC-07 뿌리가 다른 같은 이름)', () => {
      const model = handModel({
        entities: [
          entity('x', ['id'], [['pk', 'primary', ['id']]]),
          entity('y', ['id'], [['pk', 'primary', ['id']]]),
          entity('k', [migrated('id', [['x_k', 'id']], { nullable: false })]),
        ],
        relationships: [
          rel('x_k', 'non-identifying', 'x', 'k'),
          rel('y_k', 'non-identifying', 'y', 'k'),
        ],
      });
      const { ok } = both(model, 'k');
      expect(ok?.unmade).toEqual([
        {
          link: 'y_k',
          attribute: 'id',
          parent: 1,
          reason: 'name-clash',
          clash: 'id',
        },
      ]);
      expect(ok?.change).toBeUndefined();
    });

    test('the same root and name with another type field is a clash', () => {
      const model = merging(['emp', 'sno'], [], {
        physical: { types: { mysql: 'bigint' } },
      });
      const { ok } = both(model, 'k');
      expect(ok?.unmade).toEqual([
        {
          link: 's_k',
          attribute: 'emp',
          parent: 2,
          reason: 'name-clash',
          clash: 'emp',
        },
      ]);
    });

    test('two candidates of that root and name: a clash naming the first', () => {
      const model = merging(
        ['emp', 'sno'],
        [migrated('emp2', [['e_k2', 'emp']], { name: 'emp', nullable: false })],
      );
      const two = handModel({
        ...model,
        relationships: [
          ...model.relationships,
          rel('e_k2', 'non-identifying', 'e', 'k'),
        ],
      });
      const { ok } = both(two, 'k');
      expect(ok?.unmade).toEqual([
        {
          link: 's_k',
          attribute: 'emp',
          parent: 2,
          reason: 'name-clash',
          clash: 'emp',
        },
      ]);
    });

    test('the one R05 check: a merge that would make a target the whole primary key with a non-identifying source is taken back (AC-07 PK의 전부)', () => {
      const { ok } = both(merging(['emp']), 'k');
      expect(ok).toEqual({
        ok: true,
        change: undefined,
        unmade: [
          {
            link: 's_k',
            attribute: 'emp',
            parent: 2,
            reason: 'name-clash',
            clash: 'emp',
          },
        ],
        diverged: [],
        frozen: [],
      });
    });

    test('a third path to the same root merges too (AC-07 셋째 경로)', () => {
      const model = handModel({
        entities: [
          entity(
            'd',
            [migrated('emp', [['e_d', 'emp']], { nullable: false })],
            [['pk', 'primary', ['emp']]],
          ),
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity(
            'k',
            [
              'kid',
              migrated(
                'emp',
                [
                  ['e_k', 'emp'],
                  ['s_k', 'emp'],
                ],
                { nullable: false },
              ),
            ],
            [['pk', 'primary', ['kid', 'emp']]],
          ),
          entity(
            's',
            [migrated('emp', [['e_s', 'emp']], { nullable: false })],
            [['pk', 'primary', ['emp']]],
          ),
        ],
        relationships: [
          rel('d_k', 'non-identifying', 'd', 'k'),
          rel('e_d', 'identifying', 'e', 'd'),
          rel('e_k', 'non-identifying', 'e', 'k'),
          rel('e_s', 'identifying', 'e', 's'),
          rel('s_k', 'identifying', 's', 'k'),
        ],
      });
      const { entity: k } = both(model, 'k');
      expect(k.attributes[1]!.migratedFrom).toEqual([
        from('d_k', 'emp'),
        from('e_k', 'emp'),
        from('s_k', 'emp'),
      ]);
    });
  });

  describe('PK', () => {
    test('a target without an identifying source leaves the primary key only when it had one at the start; an emptied key goes', () => {
      const now = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [migrated('id', [['r', 'id']], { nullable: false })],
            [['pk', 'primary', ['id']]],
          ),
        ],
      });
      const start = handModel({
        ...now,
        relationships: [rel('r', 'identifying', 'p', 'c')],
      });
      const { entity: c, ok } = both(now, 'c', { start });
      expect(c).not.toHaveProperty('keys');
      expect(ok?.change?.keysChanged).toBe(true);
      // Without an identifying source at the start, the membership is the user's.
      expect(both(now, 'c').ok?.change).toBeUndefined();
    });

    test('a removed target leaving the second primary key empty: the key goes, and the count of primary keys drops from two to one', () => {
      const model = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', migrated('y', [['gone', 'y']])],
            [
              ['pk', 'primary', ['seq']],
              ['pk2', 'primary', ['y']],
            ],
          ),
        ],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(c.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['seq'] },
      ]);
      expect(ok?.change?.primaryDropped).toBe(true);
    });
  });

  describe('값', () => {
    const scoped = (
      entityScope: EntityData['scope'] | undefined,
      scopes: (string | undefined)[],
      cardinality?: 'zero-or-one',
    ) =>
      handModel({
        entities: [
          entity('c', [], [], entityScope ? { scope: entityScope } : {}),
          ...scopes.map((_s, i) =>
            entity(`p${i}`, ['x'], [['pk', 'primary', ['x']]]),
          ),
        ],
        relationships: scopes.map((scope, i) =>
          rel(`l${i}`, 'non-identifying', `p${i}`, 'c', {
            ...(scope ? { scope: scope as never } : {}),
            ...(cardinality ? { cardinality: { parent: cardinality } } : {}),
          }),
        ),
      });

    test.each([
      ['every source physical', undefined, ['physical'], 'physical'],
      ['every source logical', 'both', ['logical'], 'logical'],
      ['no scope given', undefined, [undefined], undefined],
      [
        'physical on an entity of scope logical (inherited)',
        'logical',
        ['physical'],
        undefined,
      ],
    ] as const)('scope: %s', (_name, entityScope, scopes, expected) => {
      const { entity: c } = both(
        scoped(entityScope as never, [...scopes]),
        'c',
      );
      expect(c.attributes[0]?.scope).toBe(expected);
      if (expected === undefined)
        expect(c.attributes[0]).not.toHaveProperty('scope');
    });

    test('scope: sources of a physical and a logical link give none, nullable from every source (AC-07 nullable과 출처 빼기)', () => {
      const model = handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('k', [
            migrated(
              'emp',
              [
                ['l1', 'emp'],
                ['l2', 'emp'],
              ],
              { nullable: false, scope: 'physical' },
            ),
          ]),
        ],
        relationships: [
          rel('l1', 'non-identifying', 'e', 'k', {
            cardinality: { parent: 'zero-or-one' },
            scope: 'physical',
          }),
          rel('l2', 'non-identifying', 'e', 'k', { scope: 'logical' }),
        ],
      });
      const { entity: k } = both(model, 'k');
      expect(k.attributes[0]).toEqual(
        migrated(
          'emp',
          [
            ['l1', 'emp'],
            ['l2', 'emp'],
          ],
          { nullable: false },
        ),
      );
      const optional = handModel({
        ...model,
        relationships: [model.relationships[0]!],
      });
      expect(both(optional, 'k').entity.attributes[0]).toEqual({
        ...migrated('emp', [['l1', 'emp']]),
        scope: 'physical',
      } as never);
    });

    test('canonical: a type in another key order is no change; physical.types in another key order is', () => {
      const parent = (types: Record<string, string>, type: object) =>
        entity(
          'p',
          [attr('id', { type: type as never, physical: { types } })],
          [['pk', 'primary', ['id']]],
        );
      const child = migrated('id', [['r', 'id']], {
        nullable: false,
        type: { precision: 10, base: 'decimal' } as never,
        physical: { types: { a: '1', b: '2' } },
      });
      const same = handModel({
        entities: [
          parent({ a: '1', b: '2' }, { base: 'decimal', precision: 10 }),
          entity('c', [child]),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
      expect(both(same, 'c').ok?.change).toBeUndefined();
      const other = handModel({
        ...same,
        entities: [
          parent({ b: '2', a: '1' }, { base: 'decimal', precision: 10 }),
          entity('c', [child]),
        ],
      });
      const { entity: c, ok } = both(other, 'c');
      expect(Object.keys(c.attributes[0]!.physical!.types!)).toEqual([
        'b',
        'a',
      ]);
      expect(Object.keys(c.attributes[0]!.type!)).toEqual([
        'base',
        'precision',
      ]);
      expect(ok?.change?.keysChanged).toBe(false);
    });

    test('a diverged bundle skips step 6 only: its sources and primary key are still made', () => {
      const model = handModel({
        entities: [
          entity('c', [
            migrated(
              'x',
              [
                ['q_c', 'x'],
                ['p_c', 'x'],
              ],
              { name: 'kept', nullable: false },
            ),
          ]),
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity(
            'q',
            [attr('x', { type: { base: 'string' } })],
            [['pk', 'primary', ['x']]],
          ),
        ],
        relationships: [
          rel('p_c', 'identifying', 'p', 'c'),
          rel('q_c', 'non-identifying', 'q', 'c'),
        ],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(ok?.diverged).toEqual([
        { attribute: 'x', first: from('p_c', 'x'), other: from('q_c', 'x') },
      ]);
      expect(c.attributes[0]).toMatchObject({
        name: 'kept',
        migratedFrom: [from('p_c', 'x'), from('q_c', 'x')],
      });
      expect(c.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['x'] },
      ]);
    });
  });

  describe('오류가 있는 모델 (FR-08)', () => {
    test.each([
      ['the parent has no primary key', [entity('p', ['id']), entity('c', [])]],
      [
        'the parent has two primary keys',
        [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['a', 'primary', ['id']],
              ['b', 'primary', ['nm']],
            ],
          ),
          entity('c', []),
        ],
      ],
      [
        'the key names an attribute the parent lacks',
        [entity('p', ['id'], [['pk', 'primary', ['nope']]]), entity('c', [])],
      ],
    ])(
      '%s: the link cannot be synced and nothing migrates',
      (_name, entities) => {
        const { ok } = both(
          handModel({
            entities: entities as never,
            relationships: [rel('r', 'non-identifying', 'p', 'c')],
          }),
          'c',
        );
        expect(ok).toEqual({
          ok: true,
          change: undefined,
          unmade: [],
          diverged: [],
          frozen: [],
        });
      },
    );

    test('an identifying link into a child with two primary keys cannot be synced', () => {
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['a', 'b'],
            [
              ['k1', 'primary', ['a']],
              ['k2', 'primary', ['b']],
            ],
          ),
        ],
        relationships: [rel('r', 'identifying', 'p', 'c')],
      });
      expect(both(model, 'c').ok?.change).toBeUndefined();
    });

    test('a link to a missing parent cannot be synced', () => {
      const model = handModel({
        entities: [entity('c', [])],
        relationships: [rel('r', 'non-identifying', 'gone', 'c')],
      });
      expect(both(model, 'c').ok?.change).toBeUndefined();
    });

    test('a found-0, an R06 name, an R05 primary key and a source outside the key are all made right', () => {
      const model = pc(
        [
          rel('r', 'identifying', 'p', 'c'),
          rel('q_c', 'non-identifying', 'q', 'c'),
        ],
        {
          entities: [
            entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
            entity('q', ['k', 'other'], [['pk', 'primary', ['k']]]),
            entity(
              'c',
              [
                'seq',
                migrated('id', [['r', 'id']], {
                  name: 'drifted',
                  nullable: false,
                }),
                migrated('o', [['q_c', 'other']]),
              ],
              [['pk', 'primary', ['seq']]],
            ),
          ],
        },
      );
      const { entity: c } = both(model, 'c');
      expect(c.attributes).toEqual([
        attr('seq'),
        migrated('id', [['r', 'id']], { nullable: false }),
        migrated('k', [['q_c', 'k']], { nullable: false }),
      ]);
      expect(keyIds(c, 'pk')).toEqual(['seq', 'id']);
    });

    test('a member link migrates the supertype primary key into the member’s primary key', () => {
      const model = handModel({
        entities: [
          entity('s', ['id', 'kind_cd'], [['pk', 'primary', ['id']]]),
          entity('m1', []),
        ],
        subtypes: [sub('s_type', 's', [['s_m1', 'm1']])],
      });
      const { entity: m1 } = both(model, 'm1');
      expect(m1.attributes).toEqual([
        migrated('id', [['s_m1', 'id']], { nullable: false }),
      ]);
      expect(m1.keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id'] },
      ]);
    });

    test('entries that are not records and sources that are not a list are left in place, without throwing', () => {
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              null as never,
              attr('m', { migratedFrom: 'r' as never }),
              attr('n', { migratedFrom: [] as never }),
            ],
            [],
            { keys: [null as never] },
          ),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
      const { entity: c, ok } = both(model, 'c');
      expect(c.attributes.slice(0, 3)).toEqual(dataOf(model, 'c').attributes);
      expect(c.attributes[3]).toEqual(
        migrated('id', [['r', 'id']], { nullable: false }),
      );
      expect(c.keys).toEqual([null]);
      expect(ok?.frozen).toEqual(['m', 'n']);
    });
  });

  describe('일', () => {
    test('the reconcile cells are reported where they are looked at, at least one per link, pair and attribute', () => {
      const model = pc([rel('r', 'identifying', 'p', 'c')]);
      vi.mocked(noteWork).mockClear();
      runReconcile(model, 'c');
      let cells = 0;
      for (const [kind, entries] of vi.mocked(noteWork).mock.calls) {
        if ((kind as string) === 'reconcile') cells += entries;
      }
      // One incoming link, one pair, two attributes at the end (seq and the new
      // id), one new target, the child's key and its attribute.
      expect(cells).toBeGreaterThanOrEqual(1 + 1 + 2 + 1 + 2);
    });

    const rootWork = (model: Model, id: string) => {
      vi.mocked(noteWork).mockClear();
      const run = runReconcile(model, id);
      let cells = 0;
      for (const [kind, entries] of vi.mocked(noteWork).mock.calls) {
        if ((kind as string) === 'root') cells += entries;
      }
      return { cells, run };
    };

    /** n links `p` → `c`, every pair merging into one new `c.x` (Phase 3 review W2). */
    const fanIn = (n: number): Model => {
      const relationships = [];
      for (let i = 0; i < n; i += 1) {
        relationships.push(
          rel(`l${String(i).padStart(4, '0')}`, 'non-identifying', 'p', 'c'),
        );
      }
      return handModel({
        entities: [
          entity('c', []),
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
        ],
        relationships,
      });
    };

    /** n parents `p<i>`, each with `r.x` migrated, each linked to `c`: n pairs of one root. */
    const fanThrough = (n: number): Model => {
      const entities = [
        entity('c', []),
        entity('r', ['x'], [['pk', 'primary', ['x']]]),
      ];
      const relationships = [];
      for (let i = 0; i < n; i += 1) {
        const id = `p${String(i).padStart(4, '0')}`;
        entities.push(
          entity(
            id,
            [
              attr('x', {
                nullable: false,
                migratedFrom: [from(`r_${id}`, 'x')],
              }),
            ],
            [['pk', 'primary', ['x']]],
          ),
        );
        relationships.push(rel(`r_${id}`, 'identifying', 'r', id));
        relationships.push(rel(`${id}_c`, 'non-identifying', id, 'c'));
      }
      return handModel({ entities, relationships });
    };

    test('n pairs merging into one target in one reconcile: the root work is linear (Phase 3 review W2)', () => {
      const one = rootWork(fanIn(250), 'c');
      const two = rootWork(fanIn(500), 'c');
      const c = dataOf(two.run.model, 'c');
      expect(c.attributes).toHaveLength(1);
      expect(c.attributes[0]!.migratedFrom).toHaveLength(500);
      // The pair's source is one attribute: its root is walked once.
      expect(one.cells).toBeGreaterThan(0);
      expect(two.cells).toBeLessThanOrEqual(2.2 * one.cells);
      expect(two.cells).toBeLessThanOrEqual(500);
    });

    test('n pairs through n parents of one root: the root work is linear', () => {
      const one = rootWork(fanThrough(250), 'c');
      const two = rootWork(fanThrough(500), 'c');
      expect(dataOf(two.run.model, 'c').attributes).toHaveLength(1);
      expect(one.cells).toBeGreaterThanOrEqual(250);
      expect(two.cells / one.cells).toBeLessThanOrEqual(2.2);
    });
  });
});

describe('맞추기(E): 단계 3 리뷰', () => {
  // q.x claims to come from c.x through l3, a link that cannot be synced
  // (its parentKey is missing); c.x is made by this reconcile from l1.
  const throughE = (c: AttributeData[]) =>
    handModel({
      entities: [
        entity('c', c),
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity(
          'q',
          [attr('x', { migratedFrom: [from('l3', 'x')] })],
          [['pk', 'primary', ['x']]],
        ),
      ],
      relationships: [
        rel('l1', 'non-identifying', 'p', 'c'),
        rel('l2', 'non-identifying', 'q', 'c'),
        rel('l3', 'non-identifying', 'c', 'q', { parentKey: 'nope' }),
      ],
    });
  const merged = migrated(
    'x',
    [
      ['l1', 'x'],
      ['l2', 'x'],
    ],
    { nullable: false },
  );

  test('W1: a walk through E reads a target this reconcile makes with its bundle, so (l2, x) merges', () => {
    const { entity: c, ok } = both(throughE([]), 'c');
    expect(ok?.unmade).toEqual([]);
    expect(c.attributes).toEqual([merged]);
  });

  test('W1: the same with a dead c.x of that id: the same outcome', () => {
    const { entity: c, ok } = both(
      throughE([attr('x', { migratedFrom: [from('gone', 'x')] })]),
      'c',
    );
    expect(ok?.unmade).toEqual([]);
    expect(c.attributes).toEqual([merged]);
  });

  test('W3: a rolenamed target compares its sources on the type fields only: other names, one type, no divergence', () => {
    const string9 = { base: 'string', length: 9 } as AttributeData['type'];
    const model = handModel({
      entities: [
        entity('c', [
          attr('r', {
            rolenamed: true,
            migratedFrom: [from('a', 'x'), from('b', 'y')],
          }),
        ]),
        entity(
          'p',
          [attr('x', { name: 'X', type: string9 })],
          [['pk', 'primary', ['x']]],
        ),
        entity(
          'q',
          [attr('y', { name: 'Y', type: string9 })],
          [['pk', 'primary', ['y']]],
        ),
      ],
      relationships: [
        rel('a', 'non-identifying', 'p', 'c'),
        rel('b', 'non-identifying', 'q', 'c'),
      ],
    });
    const { entity: c, ok } = both(model, 'c');
    expect(ok?.diverged).toEqual([]);
    expect(c.attributes[0]!.type).toEqual(string9);
    expect(c.attributes[0]!.name).toBe('r');
  });
});

/** The seeds of the comparison with the reference (plan 3.4); `RECONCILE_SEEDS=n` runs n more by hand. */
const SEEDS = Array.from(
  { length: Number(process.env.RECONCILE_SEEDS ?? 20) },
  (_, i) => i + 1,
);

describe('맞추기(E): 참조와 견주기', () => {
  test.each(SEEDS)(
    'seed %i: three rounds over every entity, each with random rolenames, give what the reference gives',
    (seed) => {
      const random = new Random(seed);
      let model = randomLinkModel(random);
      const start = model;
      for (let round = 0; round < 3; round += 1) {
        for (const item of start.entities) {
          const id = item.data.id;
          const rolenames: LinkRolenames[] = [];
          for (const link of model.relationships) {
            if (link.data.child !== id || !random.chance(0.3)) continue;
            const parent = model.entities.find(
              (e) => e.data.id === link.data.parent,
            );
            const key = parent?.data.keys?.find((k) => k.kind === 'primary');
            if (!key) continue;
            const attribute = random.pick(key.attributes);
            const given: Record<string, Rolename> = random.chance(0.7)
              ? {
                  [attribute]: {
                    name: random.pick(['R', 'id', 'x']),
                    ...(random.chance(0.3)
                      ? { id: random.pick(['r1', 'm0', 'x0']) }
                      : {}),
                    ...(random.chance(0.3)
                      ? { physical: { name: 'R_COL' } }
                      : {}),
                  },
                }
              : {};
            const clear = random.chance(0.3)
              ? [random.pick(key.attributes)]
              : [];
            rolenames.push(names(link.data.id, given, clear));
          }
          const run = both(model, id, { start, rolenames }, 'may-not');
          model = run.model;
        }
      }
    },
  );
});

describe('맞추기(E): 예제와 견주기', () => {
  test('(가) each of the ten entities of the example is a fixpoint', async () => {
    const example = await exampleModel();
    expect(example.entities).toHaveLength(10);
    for (const item of example.entities) {
      const { ok } = both(example, item.data.id);
      expect(ok?.change, item.data.id).toBeUndefined();
      expect(ok?.diverged).toEqual([]);
      expect(ok?.frozen).toEqual([]);
    }
  });

  test('(나) the stripped example with the example links and the rolenames of appendix D 2, 5 and 6, each child reconciled once, has the example migrations', async () => {
    const example = await exampleModel();
    const bare = strippedExample();
    let model: Model = {
      ...(await bare),
      relationships: example.relationships,
      subtypes: example.subtypes,
    };
    const rolenames = new Map<string, LinkRolenames>([
      [
        'category',
        names('category_has_subcategory', {
          ctgr_no: {
            name: '상위카테고리번호',
            physical: { name: 'PARENT_CTGR_NO' },
          },
        }),
      ],
      [
        'order',
        names('order_bills_to', {
          addr_no: { name: '청구주소번호', physical: { name: 'BILL_ADDR_NO' } },
        }),
      ],
    ]);
    const children = new Set<string>();
    for (const item of example.relationships) children.add(item.data.child);
    for (const item of example.subtypes)
      for (const member of item.data.members) children.add(member.entity);
    const start = model;
    for (const child of [...children].sort()) {
      const given = rolenames.get(child);
      const extra =
        child === 'order'
          ? [
              given!,
              names('order_ships_to', {
                addr_no: {
                  name: '배송주소번호',
                  physical: { name: 'SHIP_ADDR_NO' },
                },
              }),
            ]
          : given
            ? [given]
            : [];
      model = both(model, child, { start, rolenames: extra }).model;
    }
    const pairOrder = (data: EntityData) => {
      const out: string[] = [];
      for (const a of data.attributes) if (a.migratedFrom) out.push(a.id);
      return out;
    };
    for (const item of example.entities) {
      const want = item.data;
      const got = dataOf(model, want.id);
      const wanted = want.attributes.filter((a) => a.migratedFrom);
      const made = got.attributes.filter((a) => a.migratedFrom);
      // The same migrated attributes: ids, values and sources (the order aside).
      expect(new Map(made.map((a) => [a.id, a]))).toEqual(
        new Map(wanted.map((a) => [a.id, a])),
      );
      // They stand at the end of the list, in pair order (link id, then key place).
      const own = got.attributes.length - made.length;
      expect(got.attributes.slice(own).map((a) => a.id)).toEqual(
        pairOrder(got),
      );
      const sortedPairs = [...made].sort((x, y) => {
        const a = x.migratedFrom![0]!;
        const b = y.migratedFrom![0]!;
        return a.relationship < b.relationship
          ? -1
          : a.relationship > b.relationship
            ? 1
            : 0;
      });
      expect(made.map((a) => a.id)).toEqual(sortedPairs.map((a) => a.id));
      // The primary key holds the same attributes.
      const pk = (data: EntityData) =>
        new Set(data.keys?.find((k) => k.kind === 'primary')?.attributes ?? []);
      expect(pk(got)).toEqual(pk(want));
    }
  });
});

describe('맞추기(E): 고정점과 표시 (D-10)', () => {
  test('(1) a self-reference: a rolename makes a target from a key column this reconcile removes; the next pass removes it (3 passes)', () => {
    const model = handModel({
      entities: [
        entity(
          'e',
          ['a', attr('m', { migratedFrom: [from('s', 'zz')] })],
          [['pk', 'primary', ['a', 'm']]],
        ),
      ],
      relationships: [rel('s', 'non-identifying', 'e', 'e')],
    });
    const run = both(model, 'e', {
      rolenames: [names('s', { m: { name: 'r' } })],
    });
    expect(run.passes).toBe(3);
    expect(dataOf(run.model, 'e').attributes.map((a) => a.id)).toEqual([
      'a',
      'r',
    ]);
    expect(dataOf(run.fixpoint, 'e')).toEqual({
      id: 'e',
      name: 'e',
      attributes: [attr('a')],
      keys: [{ id: 'pk', kind: 'primary', attributes: ['a'] }],
    });
  });

  test('(2) the reconcile drops the count of primary keys: the identifying link it frees is synced on the next pass (3 passes)', () => {
    const model = handModel({
      entities: [
        entity(
          'c',
          ['seq', attr('y', { migratedFrom: [from('gone', 'y')] })],
          [
            ['pk', 'primary', ['seq']],
            ['pk2', 'primary', ['y']],
          ],
        ),
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
      ],
      relationships: [rel('r', 'identifying', 'p', 'c')],
    });
    const run = both(model, 'c');
    expect(run.ok?.change?.primaryDropped).toBe(true);
    expect(run.passes).toBe(3);
    expect(dataOf(run.fixpoint, 'c')).toEqual({
      id: 'c',
      name: 'c',
      attributes: [
        attr('seq'),
        migrated('x', [['r', 'x']], { nullable: false }),
      ],
      keys: [{ id: 'pk', kind: 'primary', attributes: ['seq', 'x'] }],
    });
  });

  test('(3) a cycle back to E (seed 29192): a target made in E gives a root to a walk through E in the same pass, so the merge follows at once (2 passes, W1)', () => {
    // `e1.m0` names `l4` (`e0` → `e2`), so its root walk goes through `e0.y0`,
    // which only the first pass makes. (AC-11 (3) describes a cycle of
    // alternate keys; this is the model the random comparison found.)
    const model = handModel({
      entities: [
        entity(
          'e0',
          [attr('id0', { name: 'id', type: { base: 'string' } }), 'nm1'],
          [['ak', 'alternate', ['id0']]],
        ),
        entity(
          'e1',
          [
            attr('y0', { name: 'y' }),
            attr('m0', { name: 'x', migratedFrom: [from('l4', 'y0')] }),
          ],
          [['pk', 'primary', ['y0', 'm0']]],
        ),
        entity('e2', ['z']),
      ],
      relationships: [
        rel('l1', 'non-identifying', 'e1', 'e0'),
        rel('l3', 'identifying', 'e1', 'e0'),
        rel('l4', 'non-identifying', 'e0', 'e2'),
      ],
    });
    const run = both(model, 'e0');
    // Since the Phase 3 review (W1) the walk reads the target the first pass
    // makes through its bundle, so the merge comes in that pass.
    expect(run.ok?.change).toMatchObject({
      keysChanged: true,
      keyAttributesChanged: true,
    });
    expect(run.passes).toBe(2);
    const e0 = dataOf(run.fixpoint, 'e0');
    expect(e0.attributes.slice(2)).toEqual([
      migrated(
        'y0',
        [
          ['l1', 'y0'],
          ['l3', 'y0'],
        ],
        { name: 'y', nullable: false },
      ),
      migrated(
        'm0',
        [
          ['l1', 'm0'],
          ['l3', 'm0'],
        ],
        { name: 'x', nullable: false },
      ),
    ]);
    expect(e0.keys).toEqual([
      { id: 'ak', kind: 'alternate', attributes: ['id0'] },
      { id: 'pk', kind: 'primary', attributes: ['y0', 'm0'] },
    ]);
  });

  test('a removed key target made again under its id in a new primary key: the keys changed (seed 22702)', () => {
    const model = handModel({
      entities: [
        entity(
          'e',
          ['a', attr('m0', { migratedFrom: [from('gone', 'x')] })],
          [['ak', 'alternate', ['m0']]],
        ),
        entity('p', ['m0'], [['pk', 'primary', ['m0']]]),
      ],
      relationships: [rel('l', 'identifying', 'p', 'e')],
    });
    const { entity: e, ok } = both(model, 'e');
    expect(e.keys).toEqual([{ id: 'pk', kind: 'primary', attributes: ['m0'] }]);
    expect(ok?.change?.keysChanged).toBe(true);
  });

  describe('표시의 재료', () => {
    test('only the keys changed: keysChanged, not keyAttributesChanged', () => {
      const now = pc([rel('r', 'non-identifying', 'p', 'c')], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', migrated('id', [['r', 'id']], { nullable: false })],
            [['pk', 'primary', ['seq', 'id']]],
          ),
        ],
      });
      const start = handModel({
        ...now,
        relationships: [rel('r', 'identifying', 'p', 'c')],
      });
      expect(both(now, 'c', { start }).ok?.change).toMatchObject({
        keysChanged: true,
        keyAttributesChanged: false,
      });
    });

    const keyed = (
      target: AttributeData,
      links = [
        rel('a', 'non-identifying', 'p', 'c'),
        rel('z', 'non-identifying', 'p', 'c'),
      ],
    ) =>
      handModel({
        entities: [
          entity(
            'c',
            ['seq', target],
            [
              ['pk', 'primary', ['seq']],
              ['ak', 'alternate', ['x']],
            ],
          ),
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
        ],
        relationships: links,
      });

    test('only the sources of a key attribute changed: keyAttributesChanged, not keysChanged', () => {
      const { ok } = both(
        keyed(
          migrated(
            'x',
            [
              ['z', 'x'],
              ['a', 'x'],
            ],
            { nullable: false },
          ),
        ),
        'c',
      );
      expect(ok?.change).toMatchObject({
        keysChanged: false,
        keyAttributesChanged: true,
        originsChanged: true,
      });
    });

    test('only a name field of a key attribute changed: keyAttributesChanged, not keysChanged', () => {
      const { ok } = both(
        keyed(
          migrated(
            'x',
            [
              ['a', 'x'],
              ['z', 'x'],
            ],
            { name: 'drift', nullable: false },
          ),
        ),
        'c',
      );
      expect(ok?.change).toMatchObject({
        keysChanged: false,
        keyAttributesChanged: true,
        originsChanged: false,
      });
    });

    test('only the nullable of an attribute changed: a change, and neither flag', () => {
      const optional = [
        rel('a', 'non-identifying', 'p', 'c', {
          cardinality: { parent: 'zero-or-one' },
        }),
      ];
      const { ok } = both(
        keyed(migrated('x', [['a', 'x']], { nullable: false }), optional),
        'c',
      );
      expect(ok?.change).toMatchObject({
        keysChanged: false,
        keyAttributesChanged: false,
        originsChanged: false,
        primaryDropped: false,
      });
    });
  });
});
