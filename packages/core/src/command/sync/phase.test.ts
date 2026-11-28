import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AttributeData,
  EntityData,
  KeyData,
  Model,
  RelationshipData,
} from '../../model/types.js';
import { serializeItem } from '../../model/serialize-item.js';
import { handModel, snapshotOf } from '../../testing/editing.js';
import {
  attr,
  chainModel,
  diamondModel,
  entity,
  from,
  rel,
} from '../../testing/link-models.js';
import { zeroLinkWork } from '../../testing/link-work.js';
import { naivePhase } from '../../testing/naive-sync.js';
import {
  entityNow,
  modelOf,
  notFixed,
  pass,
  workingOf,
} from '../../testing/phase-harness.js';
import { compareCodeUnits } from '../../compare.js';
import { noteWork } from '../work.js';
import type { Working } from '../working.js';
import {
  markChild,
  markChildren,
  markEntity,
  markKeyAttribute,
  markKeys,
} from './marks.js';
import { Roots } from './roots.js';
import {
  type LinkRolenames,
  reconcile,
  type ReconcileInput,
  type ReconcileResult,
} from './reconcile.js';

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

const BROKEN = 'The command would break the model: ';

/** The cells reported as `kind` since the last clear. */
function work(kind: string): { calls: number; cells: number } {
  let calls = 0;
  let cells = 0;
  for (const [k, n] of vi.mocked(noteWork).mock.calls) {
    if (k !== kind) continue;
    calls += 1;
    cells += n;
  }
  return { calls, cells };
}

const names = (
  link: string,
  given: Record<string, { name: string; id?: string }> = {},
  clear: string[] = [],
): LinkRolenames => ({
  link,
  rolenames: new Map(Object.entries(given)),
  clear: new Set(clear),
});

const entityAt = (w: Working, id: string) => {
  const at = w.positions('entities', id);
  if (at.length !== 1) throw new Error(`no one entity ${id}`);
  return at[0]!;
};

/** The attribute `id` of entity `e`, to change in place (as a handler does). */
function ownAttribute(w: Working, e: string, id: string): AttributeData {
  const at = entityAt(w, e);
  const p = w.memberPositions(at, 'attributes', id)[0]!;
  return w.ownMember<AttributeData>(at, 'attributes', p);
}

/** Sets the attributes of key `key` of entity `e`, marking as a handler of F04 would. */
function setKey(w: Working, e: string, key: string, attributes: string[]) {
  const at = entityAt(w, e);
  const before = snapshotOf(entityNow(w, e).keys);
  const p = w.memberPositions(at, 'keys', key)[0]!;
  w.ownMember<KeyData>(at, 'keys', p).attributes = attributes;
  markKeys(w, e, before, entityNow(w, e).keys);
}

/** Changes attribute `id` of `e` with `change`, marking as a handler would. */
function changeAttribute(
  w: Working,
  e: string,
  id: string,
  change: (a: AttributeData) => void,
) {
  const before = snapshotOf(
    entityNow(w, e).attributes.find((a) => a.id === id),
  );
  change(ownAttribute(w, e, id));
  markKeyAttribute(
    w,
    e,
    [entityNow(w, e).keys],
    before,
    entityNow(w, e).attributes.find((a) => a.id === id),
  );
}

function setKind(w: Working, link: string, kind: RelationshipData['kind']) {
  const view = w.linksWithId(link)[0]!;
  w.own<RelationshipData>('relationships', view.position).kind = kind;
  markChild(w, w.linksWithId(link)[0]!);
}

/** A reconcile that records the entity ids it was asked for. */
function logged(log: string[]) {
  return (input: ReconcileInput): ReconcileResult => {
    log.push(
      (input.world.item('entities', input.entity).data as { id: string }).id,
    );
    return reconcile(input);
  };
}

/** The phase is no refusal, and a fixpoint for what it reached. */
function fixed(p: ReturnType<typeof pass>) {
  expect(p.result).toMatchObject({ ok: true });
  if (!p.result.ok) throw new Error('refused');
  expect(notFixed(p.working, p.result.reached)).toEqual([]);
  return p.result;
}

/** The phase against the naive reference, from the same start and marks. */
function likeNaive(
  p: ReturnType<typeof pass>,
  marks: string[],
  rolenames: LinkRolenames[] = [],
) {
  expect([...p.marks].sort(compareCodeUnits)).toEqual(
    [...marks].sort(compareCodeUnits),
  );
  const naive = naivePhase(p.edited, p.before, p.marks, rolenames);
  if (naive.ok === 'endless') throw new Error('endless');
  if (!naive.ok || !p.result.ok) {
    expect(p.result).toEqual(naive);
    return;
  }
  expect(modelOf(p.working).entities).toEqual(naive.model.entities);
  expect([...p.result.reached].sort(compareCodeUnits)).toEqual(naive.reached);
}

describe('맞추기 단계', () => {
  describe('표시', () => {
    const marked = (w: Working) => [...w.marks()];

    test('a link marks its child; the outgoing links mark every child', () => {
      const w = workingOf(chainModel());
      w.beginSubCommand();
      markChild(w, w.linksWithId('a_b')[0]!);
      expect(marked(w)).toEqual(['b']);
      markChildren(w, 'b');
      expect(marked(w)).toEqual(['b', 'c', 'd']);
      markEntity(w, 'a');
      expect(marked(w)).toEqual(['b', 'c', 'd', 'a']);
      w.beginSubCommand();
      expect(marked(w)).toEqual([]);
    });

    test('keys: a change marks the children; two primary keys down to one mark the entity too; a move alone marks nothing', () => {
      const w = workingOf(chainModel());
      w.beginSubCommand();
      const pk = { id: 'pk', kind: 'primary', attributes: ['id'] };
      const ak = { id: 'ak', kind: 'alternate', attributes: ['id'] };
      markKeys(w, 'a', [pk, ak], [ak, pk]);
      expect(marked(w)).toEqual([]);
      markKeys(w, 'a', [pk], [{ ...pk, attributes: ['id', 'x'] }]);
      expect(marked(w)).toEqual(['b']);
      w.beginSubCommand();
      markKeys(w, 'a', [pk], [{ ...pk, kind: 'alternate' }]);
      expect(marked(w)).toEqual(['b']);
      w.beginSubCommand();
      markKeys(w, 'a', [pk], []);
      expect(marked(w)).toEqual(['b']);
      w.beginSubCommand();
      markKeys(w, 'b', [pk, { ...pk, id: 'pk2' }], [pk]);
      expect(marked(w)).toEqual(['c', 'd', 'b']);
      w.beginSubCommand();
      markKeys(w, 'b', [pk, { ...pk, id: 'pk2' }], [pk, ak]);
      expect(marked(w)).toEqual(['c', 'd', 'b']);
      w.beginSubCommand();
      markKeys(
        w,
        'b',
        [pk, { ...pk, id: 'pk2' }, pk],
        [pk, { ...pk, id: 'pk2' }],
      );
      expect(marked(w)).toEqual(['c', 'd']);
    });

    test('a key attribute: its name and type fields mark the children, rolenamed or not; nullable, scope and definition alone mark nothing', () => {
      // p → b identifying gives b a rolename target in b's primary key; b → c.
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'b',
            [
              attr('boss', {
                rolenamed: true,
                nullable: false,
                migratedFrom: [from('pb', 'id')],
              }),
            ],
            [['pk', 'primary', ['boss']]],
          ),
          entity('c', []),
        ],
        relationships: [
          rel('pb', 'identifying', 'p', 'b'),
          rel('bc', 'non-identifying', 'b', 'c'),
        ],
      });
      const w = workingOf(model);
      const boss = entityNow(w, 'b').attributes[0]!;
      const keys = [entityNow(w, 'b').keys];
      w.beginSubCommand();
      for (const quiet of [
        { nullable: true },
        { scope: 'logical' as const },
        { definition: 'd' },
        { note: 'n' },
        { ext: { a: 1 } },
      ]) {
        markKeyAttribute(w, 'b', keys, boss, { ...boss, ...quiet });
      }
      expect(marked(w)).toEqual([]);
      for (const loud of [
        { name: '상사' },
        { term: 't' },
        { physical: { name: 'BOSS' } },
        { type: { base: 'string' } },
        { domain: 'code' },
        { physical: { types: { pg: 'int8' } } },
      ]) {
        w.beginSubCommand();
        markKeyAttribute(w, 'b', keys, boss, { ...boss, ...loud });
        expect(marked(w), JSON.stringify(loud)).toEqual(['c']);
      }
      // A type written in another key order is the same type.
      w.beginSubCommand();
      const typed = { ...boss, type: { base: 'decimal', precision: 10 } };
      markKeyAttribute(w, 'b', keys, typed, {
        ...boss,
        type: { precision: 10, base: 'decimal' },
      } as AttributeData);
      expect(marked(w)).toEqual([]);
      // Made or removed while a key names it.
      markKeyAttribute(w, 'b', keys, undefined, boss);
      expect(marked(w)).toEqual(['c']);
      w.beginSubCommand();
      markKeyAttribute(w, 'b', keys, boss, undefined);
      expect(marked(w)).toEqual(['c']);
      // An attribute no key names marks nothing.
      w.beginSubCommand();
      const other = attr('other');
      markKeyAttribute(w, 'b', keys, other, { ...other, name: 'z' });
      expect(marked(w)).toEqual([]);
    });

    test('a mark of an id two entities have, or none, is passed over', () => {
      const model = handModel({
        entities: [entity('e', ['a']), entity('e', ['b']), entity('f', [])],
      });
      const log: string[] = [];
      const p = pass(
        workingOf(model),
        (w) => {
          markEntity(w, 'e');
          markEntity(w, 'gone');
          markEntity(w, 'f');
        },
        { reconcile: logged(log) },
      );
      expect(log).toEqual(['f']);
      expect(p.result).toEqual({ ok: true, reached: ['f'] });
    });
  });

  describe('고정점', () => {
    test('a mark reaches the end of the chain', () => {
      const p = pass(workingOf(chainModel()), (w) => markEntity(w, 'b'));
      expect(fixed(p).reached).toEqual(['b', 'c', 'd']);
      const m = modelOf(p.working);
      expect(entityNow(p.working, 'c').keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id'] },
      ]);
      expect(entityNow(p.working, 'd').attributes).toEqual([
        {
          id: 'id',
          name: 'id',
          type: { base: 'integer' },
          nullable: false,
          migratedFrom: [from('b_d', 'id')],
        },
      ]);
      expect(entityNow(p.working, 'd').keys).toBeUndefined();
      likeNaive(p, ['b']);
      expect(m.entities).toHaveLength(4);
    });

    test('only an entity whose keys or key attributes changed brings its children in', () => {
      // b's reconcile changes b.id's nullable only; c, which would change, is not reached.
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'b',
            ['seq', attr('id', { migratedFrom: [from('pb', 'id')] })],
            [['pk', 'primary', ['seq']]],
          ),
          entity('c', []),
        ],
        relationships: [
          rel('pb', 'non-identifying', 'p', 'b'),
          rel('bc', 'non-identifying', 'b', 'c'),
        ],
      });
      const p = pass(workingOf(model), (w) => markEntity(w, 'b'));
      expect(fixed(p).reached).toEqual(['b']);
      expect(entityNow(p.working, 'b').attributes[1]!.nullable).toBe(false);
      expect(entityNow(p.working, 'c').attributes).toEqual([]);
      likeNaive(p, ['b']);
    });

    test('a link that can be synced only once the phase has run is reached (AC-03, the last case)', () => {
      const model = handModel({
        entities: [
          entity('a', ['id', 'x'], [['pk', 'primary', ['id']]]),
          entity(
            'b',
            [
              'old',
              attr('id', { nullable: false, migratedFrom: [from('ab', 'id')] }),
            ],
            [
              ['pk', 'primary', ['id']],
              ['ak', 'alternate', ['old']],
            ],
          ),
          entity('c', [
            attr('old', { nullable: false, migratedFrom: [from('bc', 'old')] }),
          ]),
        ],
        relationships: [
          rel('ab', 'identifying', 'a', 'b'),
          rel('bc', 'non-identifying', 'b', 'c', { parentKey: 'ak' }),
        ],
      });
      const w = workingOf(model);
      // The first sub-command: b.ak names x, which b does not have yet.
      const first = pass(w, () => setKey(w, 'b', 'ak', ['x']));
      fixed(first);
      expect(entityNow(w, 'c').attributes.map((a) => a.id)).toEqual(['old']);
      const second = pass(w, () => setKey(w, 'a', 'pk', ['id', 'x']));
      expect(fixed(second).reached).toEqual(['b', 'c']);
      expect(entityNow(w, 'c').attributes).toEqual([
        {
          id: 'x',
          name: 'x',
          type: { base: 'integer' },
          nullable: false,
          migratedFrom: [from('bc', 'x')],
        },
      ]);
      likeNaive(second, ['b']);
    });

    test('the reconcile drops the count of primary keys (AC-09): b is reconciled again and b.x takes the new value', () => {
      const model = handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('q', ['y'], [['pk', 'primary', ['y']]]),
          entity(
            'b',
            [
              'seq',
              attr('x', { nullable: false, migratedFrom: [from('pb', 'x')] }),
              attr('y', { nullable: false, migratedFrom: [from('qb', 'y')] }),
            ],
            [['pk', 'primary', ['seq', 'x']]],
          ),
        ],
        relationships: [
          rel('pb', 'identifying', 'p', 'b'),
          rel('qb', 'non-identifying', 'q', 'b'),
        ],
      });
      const w = workingOf(model);
      // key.create on b: a second primary key [y].
      fixed(
        pass(w, () => {
          const at = entityAt(w, 'b');
          const before = snapshotOf(entityNow(w, 'b').keys);
          w.insertMember(at, 'keys', {
            id: 'pk2',
            kind: 'primary',
            attributes: ['y'],
          } as KeyData);
          markKeys(w, 'b', before, entityNow(w, 'b').keys);
        }),
      );
      // p.x gets the physical name PX: b.x is frozen and does not follow.
      fixed(
        pass(w, () =>
          changeAttribute(w, 'p', 'x', (a) => {
            a.physical = { name: 'PX' };
          }),
        ),
      );
      expect(entityNow(w, 'b').attributes[1]!.physical).toBeUndefined();
      // q → b goes: b.y goes with it, pk2 empties, and p → b can be synced.
      const log: string[] = [];
      const last = pass(
        w,
        () => {
          const at = w.linksWithId('qb')[0]!;
          w.remove('relationships', at.position);
          markEntity(w, 'b');
        },
        { reconcile: logged(log) },
      );
      fixed(last);
      expect(log).toEqual(['b', 'b', 'b']);
      expect(entityNow(w, 'b').attributes[1]!.physical).toEqual({ name: 'PX' });
      expect(entityNow(w, 'b').keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['seq', 'x'] },
      ]);
      likeNaive(last, ['b']);
    });

    test('the self-reference id → t1 → t2 → t3: a new type takes one reconcile per step, each reading what it started from (AC-06)', () => {
      const t = (id: string, source: string) =>
        attr(id, {
          rolenamed: true,
          migratedFrom: [from('r', source)],
        });
      const model = handModel({
        entities: [
          entity(
            'p',
            ['id', t('t1', 'id'), t('t2', 't1'), t('t3', 't2')],
            [['pk', 'primary', ['id', 't1', 't2']]],
          ),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'p')],
      });
      const w = workingOf(model);
      const log: string[] = [];
      const p = pass(
        w,
        () =>
          changeAttribute(w, 'p', 'id', (a) => {
            a.type = { base: 'string' };
          }),
        { reconcile: logged(log) },
      );
      fixed(p);
      expect(log).toEqual(['p', 'p', 'p', 'p']);
      for (const a of entityNow(w, 'p').attributes) {
        expect(a.type, a.id).toEqual({ base: 'string' });
      }
      likeNaive(p, ['p']);
    });

    test('identifying cycles: one of primary and alternate keys reaches a fixpoint; one of primary keys alone stops without the guard', () => {
      const mixed = handModel({
        entities: [
          entity(
            'a',
            ['x'],
            [
              ['pk', 'primary', ['x']],
              ['ak', 'alternate', ['x']],
            ],
          ),
          entity('b', ['y'], [['pk', 'primary', ['y']]]),
        ],
        relationships: [
          rel('ab', 'identifying', 'a', 'b', { parentKey: 'ak' }),
          rel('ba', 'identifying', 'b', 'a'),
        ],
      });
      const rolenames = [names('ba', { y: { name: 'ry' }, x: { name: 'rx' } })];
      const p = pass(workingOf(mixed), (w) => {
        w.giveRolenames(rolenames[0]!);
        markEntity(w, 'b');
        markEntity(w, 'a');
      });
      fixed(p);
      expect(entityNow(p.working, 'a').keys![0]!.attributes).toEqual([
        'x',
        'ry',
        'rx',
      ]);
      expect(entityNow(p.working, 'b').keys![0]!.attributes).toEqual([
        'y',
        'x',
      ]);
      likeNaive(p, ['b', 'a'], rolenames);

      const primary = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
        ],
        relationships: [
          rel('pc', 'identifying', 'p', 'c'),
          rel('cp', 'identifying', 'c', 'p'),
        ],
      });
      const q = pass(workingOf(primary), (w) => markEntity(w, 'c'));
      fixed(q);
      likeNaive(q, ['c']);
    });

    test('the cycle of seed 29192 (AC-11 (3)): reconciling e0 once more merges or splits nothing', () => {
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
      const log: string[] = [];
      const p = pass(workingOf(model), (w) => markEntity(w, 'e0'), {
        reconcile: logged(log),
      });
      fixed(p);
      // Two reconciles since the Phase 3 review (W1): the merge comes in the
      // first; the closing of FR-04 (Phase 4 review C1) adds a third, as the
      // merge changed a source list after e0's second.
      expect(log.filter((id) => id === 'e0')).toHaveLength(3);
      const e0 = entityNow(p.working, 'e0');
      expect(e0.attributes.slice(2).map((a) => a.migratedFrom)).toEqual([
        [from('l1', 'y0'), from('l3', 'y0')],
        [from('l1', 'm0'), from('l3', 'm0')],
      ]);
      likeNaive(p, ['e0']);
    });
  });

  describe('순서와 시작 상태', () => {
    test('the entity taken is the one of the first id in code unit order (e10 before e2)', () => {
      const model = handModel({
        entities: [entity('e2', []), entity('e10', []), entity('e1', [])],
      });
      const log: string[] = [];
      pass(
        workingOf(model),
        (w) => {
          markEntity(w, 'e2');
          markEntity(w, 'e10');
          markEntity(w, 'e1');
        },
        { reconcile: logged(log) },
      );
      expect(log).toEqual(['e1', 'e10', 'e2']);
    });

    test('the diamond: the marks in either order give the same files, the sources in pair order', () => {
      const run = (marks: string[]) => {
        const w = workingOf(diamondModel());
        const p = pass(w, () => {
          const at = entityAt(w, 'p');
          w.insertMember(at, 'attributes', attr('x'));
          for (const m of marks) markEntity(w, m);
          setKey(w, 'p', 'pk', ['id', 'x']);
        });
        fixed(p);
        return modelOf(w).entities.map((item) =>
          serializeItem(item.file, item.data, 'entity'),
        );
      };
      const one = run(['c', 'b']);
      expect(run(['b', 'c'])).toEqual(one);
      const w = workingOf(diamondModel());
      pass(w, () => {
        w.insertMember(entityAt(w, 'p'), 'attributes', attr('x'));
        setKey(w, 'p', 'pk', ['id', 'x']);
      });
      const cx = entityNow(w, 'c').attributes.find((a) => a.id === 'x')!;
      expect(cx.migratedFrom).toEqual([from('a', 'x'), from('z', 'x')]);
      expect(Object.keys(cx)).toEqual([
        'id',
        'name',
        'type',
        'nullable',
        'migratedFrom',
      ]);
      expect(cx.scope).toBeUndefined();
    });

    test('each sub-command uses its own start: a link made identifying by the first and set back by the second takes the target out of the key', () => {
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              'seq',
              attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
            ],
            [['pk', 'primary', ['seq']]],
          ),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
      const w = workingOf(model);
      fixed(pass(w, () => setKind(w, 'r', 'identifying')));
      expect(entityNow(w, 'c').keys![0]!.attributes).toEqual(['seq', 'id']);
      const log: string[] = [];
      const back = pass(w, () => setKind(w, 'r', 'non-identifying'), {
        reconcile: logged(log),
      });
      fixed(back);
      // Several passes, each with the start of the second sub-command.
      expect(log).toEqual(['c', 'c']);
      expect(entityNow(w, 'c').keys![0]!.attributes).toEqual(['seq']);
      likeNaive(back, ['c']);
    });
  });

  describe('끝남', () => {
    /** A reconcile of `grows` that always adds one attribute to its primary key. */
    const growing =
      (
        grows: ReadonlySet<string>,
        calls: Map<string, number>,
        stopAt?: number,
        quiet: ReadonlySet<string> = new Set(),
      ) =>
      (input: ReconcileInput): ReconcileResult => {
        const data = input.world.item('entities', input.entity)
          .data as EntityData;
        const n = (calls.get(data.id) ?? 0) + 1;
        calls.set(data.id, n);
        if (!grows.has(data.id) || (stopAt !== undefined && n >= stopAt)) {
          return {
            ok: true,
            change: undefined,
            unmade: [],
            diverged: [],
            frozen: [],
          };
        }
        const added = attr(`g${n}`);
        return {
          ok: true,
          change: {
            attributes: [...data.attributes, added],
            keys: [
              {
                id: 'pk',
                kind: 'primary',
                attributes: [...(data.keys?.[0]?.attributes ?? []), added.id],
              },
            ],
            keysChanged: !quiet.has(data.id),
            keyAttributesChanged: !quiet.has(data.id),
            primaryDropped: false,
            // A quiet one changes no source list, so the closing does not bring e back.
            originsChanged: !quiet.has(data.id),
          },
          unmade: [],
          diverged: [],
          frozen: [],
        };
      };
    // Reached e alone: attributes 2, links 1 (s); the guard is 2 + 1 + 1 = 4.
    // f is not reached, so its attribute is not counted (FR-04 끝남).
    const looped = () =>
      handModel({
        entities: [
          entity('e', ['a', 'b'], [['pk', 'primary', ['a']]]),
          entity('f', ['c'], [['pk', 'primary', ['c']]]),
        ],
        relationships: [rel('s', 'non-identifying', 'e', 'e')],
      });

    test('a key that keeps growing is refused after exactly A + L + 1 reconciles of that entity', () => {
      const calls = new Map<string, number>();
      vi.mocked(noteWork).mockClear();
      const p = pass(workingOf(looped()), (w) => markEntity(w, 'e'), {
        reconcile: growing(new Set(['e']), calls),
      });
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: `${BROKEN}the key of entity "e" would migrate into itself`,
      });
      expect(calls.get('e')).toBe(4);
      // Counted at the second reconcile (allowance 1) and again past 4.
      expect(work('guard-count').calls).toBe(2);
      expect(work('guard-count').cells).toBeGreaterThan(0);
    });

    test('the attributes counted are those the reached entities had at the start of the sub-command', () => {
      // The first sub-command gives e two attributes more; the second takes
      // one out: its start has 4, so the guard is 4 + 1 + 1 = 6.
      const w = workingOf(looped());
      pass(w, () => {
        w.insertMember(entityAt(w, 'e'), 'attributes', attr('d'));
        w.insertMember(entityAt(w, 'e'), 'attributes', attr('e'));
      });
      const calls = new Map<string, number>();
      const p = pass(
        w,
        () => {
          w.removeMember(entityAt(w, 'e'), 'attributes', 1);
          markEntity(w, 'e');
        },
        { reconcile: growing(new Set(['e']), calls) },
      );
      expect(p.result).toMatchObject({ ok: false });
      expect(calls.get('e')).toBe(6);
    });

    test('one that stops at the guard is no refusal, and the guard is counted only when a count passes the allowance', () => {
      const calls = new Map<string, number>();
      vi.mocked(noteWork).mockClear();
      const p = pass(workingOf(looped()), (w) => markEntity(w, 'e'), {
        reconcile: growing(new Set(['e']), calls, 4),
      });
      expect(p.result).toMatchObject({ ok: true });
      expect(calls.get('e')).toBe(4);
      expect(work('guard-count').calls).toBe(1);
      vi.mocked(noteWork).mockClear();
      const once = new Map<string, number>();
      pass(workingOf(looped()), (w) => markEntity(w, 'e'), {
        reconcile: growing(new Set(['e']), once, 1),
      });
      expect(once.get('e')).toBe(1);
      expect(work('guard-count').calls).toBe(0);
    });

    test('the guard is per entity: e brings f in, and each is reconciled up to it, the count made once', () => {
      const model = handModel({
        entities: [
          entity('e', ['a', 'b'], [['pk', 'primary', ['a']]]),
          entity('f', ['c'], [['pk', 'primary', ['c']]]),
        ],
        relationships: [
          rel('ef', 'non-identifying', 'e', 'f'),
          rel('fe', 'non-identifying', 'f', 'e'),
        ],
      });
      // While only e is reached the guard is 2 + 2 + 1 = 5; once f is, 3 + 2 + 1 = 6.
      const calls = new Map<string, number>();
      const growE = growing(new Set(['e']), calls, 5);
      const growF = growing(new Set(['f']), calls, 6, new Set(['f']));
      vi.mocked(noteWork).mockClear();
      const p = pass(workingOf(model), (w) => markEntity(w, 'e'), {
        reconcile: (input) =>
          (input.world.item('entities', input.entity).data as EntityData).id ===
          'e'
            ? growE(input)
            : growF(input),
      });
      expect(p.result).toMatchObject({ ok: true });
      expect(calls).toEqual(
        new Map([
          ['e', 5],
          ['f', 6],
        ]),
      );
      // At e's second reconcile (5), and at f's sixth, past 5 (6).
      expect(work('guard-count').calls).toBe(2);
    });
  });

  describe('끝의 확인', () => {
    // c.x merged from p.x and q.x; the three have the physical name X.
    const merged = (q: 'keyed' | 'broken', cx: Partial<AttributeData> = {}) =>
      handModel({
        entities: [
          entity('c', [
            attr('x', {
              physical: { name: 'X' },
              migratedFrom: [from('pc', 'x'), from('qc', 'x')],
              ...cx,
            }),
          ]),
          entity(
            'p',
            [attr('x', { physical: { name: 'X' } })],
            [['pk', 'primary', ['x']]],
          ),
          entity(
            'q',
            [attr('x', { physical: { name: 'X' } })],
            q === 'keyed' ? [['pk', 'primary', ['x']]] : [],
          ),
        ],
        relationships: [
          rel('pc', 'non-identifying', 'p', 'c', {
            cardinality: { parent: 'zero-or-one' },
          }),
          rel('qc', 'non-identifying', 'q', 'c', {
            cardinality: { parent: 'zero-or-one' },
          }),
        ],
      });
    const rename = (w: Working, e: string) =>
      changeAttribute(w, e, 'x', (a) => {
        a.physical = { name: 'PX' };
      });
    const DIVERGED = `${BROKEN}attribute "x" of entity "c" would get different values from "pc" (p.x) and "qc" (q.x): give one of them a rolename`;
    const FROZEN = `${BROKEN}attribute "x" of entity "c" cannot follow "pc" (p.x) because another relationship it comes from is broken: repair or remove that relationship first`;

    test('a diverged bundle left when the phase ends is refused', () => {
      const w = workingOf(merged('keyed'));
      const p = pass(w, () => rename(w, 'p'));
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: DIVERGED,
      });
      likeNaive(p, ['c']);
    });

    test('a bundle diverged during the phase and agreeing at its end is no refusal', () => {
      // c is reconciled before m, whose x follows p.x and brings c back.
      const model = handModel({
        entities: [
          entity('c', [
            attr('x', {
              nullable: false,
              migratedFrom: [from('mc', 'x'), from('pc', 'x')],
            }),
          ]),
          entity(
            'm',
            [attr('x', { nullable: false, migratedFrom: [from('pm', 'x')] })],
            [['pk', 'primary', ['x']]],
          ),
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
        ],
        relationships: [
          rel('mc', 'non-identifying', 'm', 'c'),
          rel('pc', 'non-identifying', 'p', 'c'),
          rel('pm', 'identifying', 'p', 'm'),
        ],
      });
      const w = workingOf(model);
      const log: string[] = [];
      const p = pass(
        w,
        () =>
          changeAttribute(w, 'p', 'x', (a) => {
            a.name = 'X2';
          }),
        { reconcile: logged(log) },
      );
      fixed(p);
      expect(log.slice(0, 2)).toEqual(['c', 'm']);
      expect(entityNow(w, 'c').attributes[0]!.name).toBe('X2');
      likeNaive(p, ['c', 'm']);
    });

    test('a frozen attribute that no longer follows a source it agreed with at the start is refused', () => {
      const w = workingOf(merged('broken'));
      const p = pass(w, () => rename(w, 'p'));
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: FROZEN,
      });
      likeNaive(p, ['c']);
    });

    test('one that did not agree at the start passes, and so does a change of a field no target takes', () => {
      const w = workingOf(merged('broken', { physical: { name: 'Y' } }));
      expect(pass(w, () => rename(w, 'p')).result).toMatchObject({ ok: true });
      const v = workingOf(merged('broken'));
      expect(
        pass(v, () =>
          changeAttribute(v, 'p', 'x', (a) => {
            a.definition = 'd';
          }),
        ).result,
      ).toEqual({ ok: true, reached: [] });
      // A rolenamed frozen target takes the type fields only.
      const r = workingOf(merged('broken', { rolenamed: true }));
      expect(pass(r, () => rename(r, 'p')).result).toMatchObject({ ok: true });
    });

    test('the start of a source a handler changed is its value before the change', () => {
      // The handler renames p.x; the frozen check compares c.x with p.x as it was.
      const w = workingOf(merged('broken'));
      const p = pass(w, () => {
        rename(w, 'p');
        changeAttribute(w, 'p', 'x', (a) => {
          a.physical = { name: 'PX2' };
        });
      });
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: FROZEN,
      });
    });

    test('a diverged bundle and a frozen attribute in one phase: the diverged one is refused first', () => {
      // a is frozen (its id comes first); d is diverged.
      const model = handModel({
        entities: [
          entity('a', [
            attr('x', {
              physical: { name: 'X' },
              migratedFrom: [from('pa', 'x'), from('qa', 'x')],
            }),
          ]),
          entity('d', [
            attr('x', {
              physical: { name: 'X' },
              migratedFrom: [from('pd', 'x'), from('kd', 'x')],
            }),
          ]),
          entity(
            'k',
            [attr('x', { physical: { name: 'X' } })],
            [['pk', 'primary', ['x']]],
          ),
          entity(
            'p',
            [attr('x', { physical: { name: 'X' } })],
            [['pk', 'primary', ['x']]],
          ),
          entity('q', [attr('x', { physical: { name: 'X' } })]),
        ],
        relationships: ['pa', 'qa', 'pd', 'kd'].map((id) =>
          rel(id, 'non-identifying', id[0]!, id[1]!, {
            cardinality: { parent: 'zero-or-one' },
          }),
        ),
      });
      const w = workingOf(model);
      const p = pass(w, () => rename(w, 'p'));
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: `${BROKEN}attribute "x" of entity "d" would get different values from "kd" (k.x) and "pd" (p.x): give one of them a rolename`,
      });
      likeNaive(p, ['a', 'd']);
    });

    test('the guard comes before a diverged bundle, and a rolename id-taken before both', () => {
      const calls = new Map<string, number>();
      const model = handModel({
        entities: [entity('e', ['a'], [['pk', 'primary', ['a']]])],
      });
      const p = pass(workingOf(model), (w) => markEntity(w, 'e'), {
        reconcile: (input) => {
          const n = (calls.get('e') ?? 0) + 1;
          calls.set('e', n);
          const data = input.world.item('entities', input.entity)
            .data as EntityData;
          return {
            ok: true,
            change: {
              attributes: [...data.attributes, attr(`g${n}`)],
              keys: data.keys,
              keysChanged: false,
              keyAttributesChanged: false,
              primaryDropped: false,
              originsChanged: true,
            },
            unmade: [],
            diverged: [
              { attribute: 'a', first: from('l', 'a'), other: from('m', 'a') },
            ],
            frozen: [],
          };
        },
      });
      expect(p.result).toEqual({
        ok: false,
        code: 'validation',
        message: `${BROKEN}the key of entity "e" would migrate into itself`,
      });
      // A rolename id that E's attributes have: refused at once.
      const pc = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', ['seq']),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
      const given = names('r', { id: { name: 'boss', id: 'seq' } });
      const q = pass(workingOf(pc), (w) => {
        w.giveRolenames(given);
        markEntity(w, 'c');
      });
      expect(q.result).toEqual({
        ok: false,
        code: 'id-taken',
        message: 'attribute id "seq" is already used in entity "c"',
      });
      likeNaive(q, ['c'], [given]);
    });
  });

  describe('뿌리 기억', () => {
    test('a root through an attribute whose sources an earlier reconcile of the phase changed is found again', () => {
      // b asks the root of m.x (none: p_m is gone) before m's reconcile cuts
      // that origin; asked again, m.x has q.x's root and b.x merges.
      const model = handModel({
        entities: [
          entity(
            'b',
            ['bid', attr('x', { migratedFrom: [from('q_b', 'x')] })],
            [['pk', 'primary', ['bid']]],
          ),
          entity(
            'm',
            [
              attr('x', {
                nullable: false,
                migratedFrom: [from('p_m', 'x'), from('q_m', 'x')],
              }),
            ],
            [['pk', 'primary', ['x']]],
          ),
          entity('q', ['x'], [['pk', 'primary', ['x']]]),
        ],
        relationships: [
          rel('m_b', 'non-identifying', 'm', 'b', {
            cardinality: { parent: 'zero-or-one' },
          }),
          rel('q_b', 'non-identifying', 'q', 'b', {
            cardinality: { parent: 'zero-or-one' },
          }),
          rel('q_m', 'identifying', 'q', 'm'),
        ],
      });
      const w = workingOf(model);
      const p = pass(w, () => {
        markEntity(w, 'b');
        markEntity(w, 'm');
      });
      fixed(p);
      expect(entityNow(w, 'b').attributes[1]!.migratedFrom).toEqual([
        from('m_b', 'x'),
        from('q_b', 'x'),
      ]);
      likeNaive(p, ['b', 'm']);
      // A root asked before the phase is not kept past a change of sources
      // the phase put in (Phase 3 review N2: the generation moves with it).
      const v = workingOf(snapshotOf(model));
      const roots = new Roots(v);
      const m = entityAt(v, 'm');
      expect(roots.of(m, 'x')).toBeUndefined();
      fixed(
        pass(v, () => {
          markEntity(v, 'm');
        }),
      );
      expect(roots.of(m, 'x')).toEqual({
        entity: entityAt(v, 'q'),
        attribute: 'x',
      });
    });
  });

  describe('낡은 멤버 색인', () => {
    test('after a reconcile puts in new attributes and keys, the lookups and changes of F03 are right and the start facts are the first ones', () => {
      const model = handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [attr('old', { migratedFrom: [from('gone', 'old')] }), 'seq'],
            [['pk', 'primary', ['seq', 'old']]],
          ),
        ],
        relationships: [rel('r', 'identifying', 'p', 'c')],
      });
      const w = workingOf(model);
      const c = entityAt(w, 'c');
      const p = pass(w, () => {
        expect(w.memberPositions(c, 'attributes', 'seq')).toEqual([1]);
        expect(w.memberPositions(c, 'keys', 'pk')).toEqual([0]);
        markEntity(w, 'c');
      });
      fixed(p);
      expect(w.memberPositions(c, 'attributes', 'seq')).toEqual([0]);
      expect(w.memberPositions(c, 'attributes', 'id')).toEqual([1]);
      expect(w.memberPositions(c, 'attributes', 'old')).toEqual([]);
      expect(w.attributeAtStart(c, 'old')).toMatchObject({
        migratedFrom: [from('gone', 'old')],
        inPrimaryKey: true,
      });
      expect(w.attributeAtStart(c, 'id')).toBeUndefined();
      expect(w.primaryAtStart(c)).toEqual(new Set(['seq', 'old']));
      // An F03 change after the phase, in the same sub-command.
      w.ownMember<AttributeData>(c, 'attributes', 0).note = 'n';
      w.removeFromKeys(c, 'seq');
      expect(entityNow(w, 'c').keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id'] },
      ]);
      expect(entityNow(w, 'c').attributes[0]).toEqual({
        ...attr('seq'),
        note: 'n',
      });
      expect(w.attributeAtStart(c, 'seq')?.inPrimaryKey).toBe(true);
    });
  });

  describe('일', () => {
    test('no mark: no reconcile, no index, no work', () => {
      const log: string[] = [];
      vi.mocked(noteWork).mockClear();
      const p = pass(workingOf(chainModel()), () => {}, {
        reconcile: logged(log),
      });
      expect(p.result).toEqual({ ok: true, reached: [] });
      expect(log).toEqual([]);
      expect(vi.mocked(noteWork).mock.calls).toEqual([]);
    });

    /** A chain e0 → … → en of identifying links, every migration made. */
    const chain = (n: number): Model => {
      const entities = [entity('e0', ['id'], [['pk', 'primary', ['id']]])];
      const relationships = [];
      for (let i = 1; i <= n; i += 1) {
        const link = `l${String(i).padStart(4, '0')}`;
        entities.push(
          entity(
            `e${String(i).padStart(4, '0')}`,
            [attr('id', { nullable: false, migratedFrom: [from(link, 'id')] })],
            [['pk', 'primary', ['id']]],
          ),
        );
        relationships.push(
          rel(
            link,
            'identifying',
            i === 1 ? 'e0' : `e${String(i - 1).padStart(4, '0')}`,
            `e${String(i).padStart(4, '0')}`,
          ),
        );
      }
      return handModel({ entities, relationships });
    };
    const retype = (n: number) => {
      const w = workingOf(chain(n));
      vi.mocked(noteWork).mockClear();
      const p = pass(w, () =>
        changeAttribute(w, 'e0', 'id', (a) => {
          a.type = { base: 'string' };
        }),
      );
      expect(p.result).toMatchObject({ ok: true });
      return { reconcile: work('reconcile').cells, queue: work('queue').cells };
    };

    test('a chain of n: at least two reconciles of each entity, and twice n costs at most 2.2 times n', () => {
      const one = retype(100);
      const two = retype(200);
      expect(one.reconcile).toBeGreaterThanOrEqual(2 * 100);
      expect(one.queue).toBeGreaterThanOrEqual(2 * 100);
      expect(two.reconcile / one.reconcile).toBeLessThanOrEqual(2.2);
      expect(two.queue / one.queue).toBeLessThanOrEqual(2.2);
    });

    test('n links from a changed entity to one child are each counted', () => {
      const count = (n: number) => {
        const links = [];
        const sources = [];
        for (let i = 0; i < n; i += 1) {
          links.push(rel(`l${i}`, 'non-identifying', 'p', 'c'));
          sources.push(from(`l${i}`, 'x'));
        }
        sources.sort((a, b) =>
          a.relationship < b.relationship
            ? -1
            : a.relationship > b.relationship
              ? 1
              : 0,
        );
        const model = handModel({
          entities: [
            entity('c', [
              attr('x', { nullable: false, migratedFrom: sources }),
            ]),
            entity('g', ['x'], [['pk', 'primary', ['x']]]),
            entity(
              'p',
              [attr('x', { nullable: false, migratedFrom: [from('gp', 'x')] })],
              [['pk', 'primary', ['x']]],
            ),
          ],
          relationships: [...links, rel('gp', 'identifying', 'g', 'p')],
        });
        const w = workingOf(model);
        vi.mocked(noteWork).mockClear();
        const p = pass(w, () =>
          changeAttribute(w, 'g', 'x', (a) => {
            a.type = { base: 'string' };
          }),
        );
        fixed(p);
        return work('queue').cells;
      };
      expect(count(40)).toBeGreaterThanOrEqual(40);
      expect(count(80) - count(40)).toBeGreaterThanOrEqual(40);
    });

    test('taking from the queue is in the log of its size', () => {
      const entities = [];
      for (let i = 0; i < 1024; i += 1) entities.push(entity(`e${i}`, []));
      const w = workingOf(handModel({ entities }));
      vi.mocked(noteWork).mockClear();
      pass(w, () => {
        for (let i = 1023; i >= 0; i -= 1) markEntity(w, `e${i}`);
      });
      const queue = work('queue').cells;
      expect(queue).toBeGreaterThanOrEqual(2 * 1024);
      expect(queue).toBeLessThanOrEqual(3 * 1024 * (10 + 1));
    });
  });
});

describe('맞추기 단계: 단계 4 리뷰', () => {
  test('C1: a root through a non-key attribute changed later in the phase: every reached entity is closed (FR-04 닫기)', () => {
    const k = (id: string, extra: Partial<AttributeData> = {}) =>
      attr(id, { name: 'k', ...extra });
    const model = handModel({
      entities: [
        entity(
          'e',
          [
            'e0',
            k('t', { nullable: false, migratedFrom: [from('lqe', 'qk')] }),
          ],
          [['pk', 'primary', ['e0']]],
        ),
        entity(
          'g',
          [
            'g0',
            k('y', {
              nullable: false,
              migratedFrom: [from('lhg', 'z'), from('gone', 'q')],
            }),
          ],
          [['pk', 'primary', ['g0']]],
        ),
        entity('h', [k('z')], [['pk', 'primary', ['z']]]),
        entity(
          'p',
          [k('pk1', { nullable: false, migratedFrom: [from('lgp', 'y')] })],
          [['pk', 'primary', ['pk1']]],
        ),
        entity(
          'q',
          [k('qk', { nullable: false, migratedFrom: [from('lhq', 'z')] })],
          [['pk', 'primary', ['qk']]],
        ),
      ],
      relationships: [
        rel('lgp', 'non-identifying', 'g', 'p'),
        rel('lhg', 'non-identifying', 'h', 'g'),
        rel('lhq', 'non-identifying', 'h', 'q'),
        rel('lpe', 'non-identifying', 'p', 'e'),
        rel('lqe', 'non-identifying', 'q', 'e'),
      ],
    });
    const w = workingOf(model);
    const p = pass(w, () => {
      markEntity(w, 'e');
      markEntity(w, 'g');
    });
    fixed(p);
    const e = entityNow(w, 'e');
    expect(e.attributes.map((a) => [a.id, a.migratedFrom])).toEqual([
      ['e0', undefined],
      ['t', [from('lpe', 'pk1'), from('lqe', 'qk')]],
    ]);
    likeNaive(p, ['e', 'g']);
  });

  test('W1: the guard counts the reached part only: a key that keeps growing is refused after as many reconciles with 2000 unrelated entities', () => {
    // e and f, e with a self-reference; the reconcile is made to grow e's key.
    const grown = (unrelated: number) =>
      handModel({
        entities: [
          entity('e', ['a', 'b'], [['pk', 'primary', ['a']]]),
          entity('f', ['c'], [['pk', 'primary', ['c']]]),
          ...Array.from({ length: unrelated }, (_, i) =>
            entity(`u${i}`, ['v'], [['pk', 'primary', ['v']]]),
          ),
        ],
        relationships: [
          rel('s', 'non-identifying', 'e', 'e'),
          ...Array.from({ length: unrelated }, (_, i) =>
            rel(`r${i}`, 'non-identifying', `u${i}`, 'f'),
          ),
        ],
      });
    const run = (unrelated: number) => {
      let calls = 0;
      vi.mocked(noteWork).mockClear();
      const p = pass(workingOf(grown(unrelated)), (w) => markEntity(w, 'e'), {
        reconcile: (input) => {
          calls += 1;
          const data = input.world.item('entities', input.entity)
            .data as EntityData;
          const added = attr(`g${calls}`);
          return {
            ok: true,
            change: {
              attributes: [...data.attributes, added],
              keys: [
                {
                  id: 'pk',
                  kind: 'primary',
                  attributes: [...data.keys![0]!.attributes, added.id],
                },
              ],
              keysChanged: true,
              keyAttributesChanged: true,
              primaryDropped: false,
              originsChanged: true,
            },
            unmade: [],
            diverged: [],
            frozen: [],
          };
        },
      });
      return { p, calls, guard: work('guard-count') };
    };
    const small = run(0);
    const large = run(2000);
    expect(small.p.result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}the key of entity "e" would migrate into itself`,
    });
    expect(large.p.result).toEqual(small.p.result);
    expect(small.calls).toBe(4);
    expect(large.calls).toBe(small.calls);
    expect(large.guard).toEqual(small.guard);
    expect(small.guard.cells).toBeGreaterThan(0);
  });

  /** p (x, y), with c and d each holding x from p (pc, pd) and from k (kc, kd). */
  const twoChildren = (kKey: boolean) =>
    handModel({
      entities: [
        ...['c', 'd'].map((id) =>
          entity(id, [
            attr('x', {
              physical: { name: 'X' },
              migratedFrom: [from(`k${id}`, 'x'), from(`p${id}`, 'x')],
            }),
          ]),
        ),
        entity(
          'k',
          [attr('x', { physical: { name: 'X' } })],
          kKey ? [['pk', 'primary', ['x']]] : [],
        ),
        entity(
          'p',
          [attr('x', { physical: { name: 'X' } })],
          [['pk', 'primary', ['x']]],
        ),
      ],
      relationships: ['pc', 'kc', 'pd', 'kd'].map((id) =>
        rel(id, 'non-identifying', id[0]!, id[1]!, {
          cardinality: { parent: 'zero-or-one' },
        }),
      ),
    });
  const renameP = (w: Working) =>
    changeAttribute(w, 'p', 'x', (a) => {
      a.physical = { name: 'PX' };
    });

  test('W2: two entities trip one end check: the first by id is named (diverged, then frozen)', () => {
    const w = workingOf(twoChildren(true));
    const p = pass(w, () => renameP(w));
    expect(p.result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}attribute "x" of entity "c" would get different values from "kc" (k.x) and "pc" (p.x): give one of them a rolename`,
    });
    const v = workingOf(twoChildren(false));
    const q = pass(v, () => renameP(v));
    expect(q.result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}attribute "x" of entity "c" cannot follow "pc" (p.x) because another relationship it comes from is broken: repair or remove that relationship first`,
    });
  });

  test('W2: attributes put in another order inside a composite key mark the children', () => {
    const model = handModel({
      entities: [
        entity('p', ['x', 'y'], [['pk', 'primary', ['x', 'y']]]),
        entity(
          'c',
          [
            attr('x', { nullable: false, migratedFrom: [from('pc', 'x')] }),
            attr('y', { nullable: false, migratedFrom: [from('pc', 'y')] }),
          ],
          [['pk', 'primary', ['x', 'y']]],
        ),
      ],
      relationships: [rel('pc', 'identifying', 'p', 'c')],
    });
    const w = workingOf(model);
    const p = pass(w, () => setKey(w, 'p', 'pk', ['y', 'x']));
    expect(p.marks).toEqual(['c']);
    const result = fixed(p);
    expect(result.reached).toEqual(['c']);
    likeNaive(p, ['c']);
  });
});
