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
  KeyData,
  Model,
  RelationshipData,
} from '../../model/types.js';
import { snapshotOf } from '../../testing/editing.js';
import { Random } from '../../testing/generate.js';
import { attr, from, randomLinkModel } from '../../testing/link-models.js';
import { zeroLinkWork } from '../../testing/link-work.js';
import { naivePhase } from '../../testing/naive-sync.js';
import {
  entityIds,
  entityNow,
  modelOf,
  notFixed,
  pass,
  workingOf,
} from '../../testing/phase-harness.js';
import { compareCodeUnits } from '../../compare.js';
import { noteWork } from '../work.js';
import type { Working } from '../working.js';
import { markChild, markEntity, markKeyAttribute, markKeys } from './marks.js';
import {
  type LinkRolenames,
  reconcile,
  type ReconcileInput,
  type Rolename,
} from './reconcile.js';

vi.mock('../work.js', () => ({ noteWork: vi.fn() }));

let zero = zeroLinkWork();

beforeEach(() => {
  zero = zeroLinkWork();
  vi.mocked(noteWork).mockImplementation(zero.note);
});

afterEach(() => {
  expect(zero.seen).toEqual([]);
});

// `PHASE_SEEDS=<n>` runs seeds 1..n by hand (`PHASE_FROM=<m>` from m); the test keeps 20 fixed.
const COUNT = Number(process.env.PHASE_SEEDS ?? 20);
const SEEDS: number[] = [];
for (let s = Number(process.env.PHASE_FROM ?? 1); s <= COUNT; s += 1) {
  SEEDS.push(s);
}

/** Reconciles per entity in one phase → how many times seen; the guard refusals. */
const perEntity = new Map<number, number>();
const seen = { phases: 0, refused: 0, guard: 0, endless: 0 };

// `PHASE_COUNTS=<file>` writes the distribution there, by hand.
afterAll(() => {
  const out = process.env.PHASE_COUNTS;
  if (out) {
    writeFileSync(
      out,
      JSON.stringify({
        perEntity: [...perEntity].sort((a, b) => a[0] - b[0]),
        seen,
      }),
    );
  }
});

/**
 * One random handler change, made through the working state, with its
 * marks: a name, type, physical name or term of a key attribute; a new
 * attribute put in the primary key; a key attribute taken out; the primary
 * key reordered or removed; a relationship made identifying or not, given or
 * losing its parentKey, its optional cardinality or its scope, or removed
 * (Phase 4 review: the edits the reviewer's generator had).
 */
function edit(w: Working, random: Random): void {
  const kind = random.int(0, 11);
  if (kind === 0) return;
  const ids = entityIds(modelOf(w));
  if (kind <= 6) {
    const e = random.pick(ids);
    const ats = w.positions('entities', e);
    if (ats.length !== 1) return;
    const at = ats[0]!;
    const data = entityNow(w, e);
    const keyed = new Set<string>();
    for (const key of data.keys ?? [])
      for (const a of key.attributes) keyed.add(a);
    // `keys` may be absent.
    const before = data.keys === undefined ? undefined : snapshotOf(data.keys);
    const primary = (data.keys ?? []).findIndex((k) => k.kind === 'primary');
    if (kind <= 2) {
      // A new value of an attribute some key names.
      const choices = data.attributes.filter((a) => keyed.has(a.id));
      if (choices.length === 0) return;
      const chosen = random.pick(choices);
      const p = w.memberPositions(at, 'attributes', chosen.id)[0]!;
      const was = snapshotOf(chosen);
      const owned = w.ownMember<AttributeData>(at, 'attributes', p);
      const r = random.int(0, 3);
      if (r === 0) owned.type = { base: random.pick(['string', 'date']) };
      else if (r === 1) owned.name = random.pick(['id', 'x', 'N']);
      else if (r === 2) owned.physical = { name: random.pick(['ID', 'X']) };
      else owned.term = 'T';
      markKeyAttribute(w, e, [entityNow(w, e).keys], was, owned);
      return;
    }
    if (kind === 3) {
      // A new attribute put in the primary key.
      const id = `n${random.int(0, 3)}`;
      if (data.attributes.some((a) => a.id === id)) return;
      const made: AttributeData = {
        id,
        name: random.pick(['x', 'id', id]),
        type: { base: 'integer' },
      };
      w.insertMember(at, 'attributes', made as never);
      if (primary < 0) {
        w.insertMember(at, 'keys', {
          id: 'pk',
          kind: 'primary',
          attributes: [id],
        } as never);
      } else {
        const key = w.ownMember<KeyData>(at, 'keys', primary);
        key.attributes = [...key.attributes, id];
      }
      const after = entityNow(w, e).keys;
      markKeys(w, e, before, after);
      markKeyAttribute(w, e, [before, after], undefined, made);
      return;
    }
    if (kind === 4) {
      // A key attribute that is not migrated, taken out.
      const choices = data.attributes.filter(
        (a) => keyed.has(a.id) && !a.migratedFrom,
      );
      if (choices.length === 0) return;
      const chosen = random.pick(choices);
      const was = snapshotOf(chosen);
      w.removeFromKeys(at, chosen.id);
      w.removeMember(
        at,
        'attributes',
        w.memberPositions(at, 'attributes', chosen.id)[0]!,
      );
      const after = entityNow(w, e).keys;
      markKeys(w, e, before, after);
      markKeyAttribute(w, e, [before, after], was, undefined);
      return;
    }
    if (primary < 0) return;
    if (kind === 5) {
      const key = w.ownMember<KeyData>(at, 'keys', primary);
      if (key.attributes.length < 2) return;
      key.attributes = [...key.attributes].reverse();
    } else {
      w.removeMember(at, 'keys', primary);
    }
    markKeys(w, e, before, entityNow(w, e).keys);
    return;
  }
  const relationships = modelOf(w).relationships;
  if (relationships.length === 0) return;
  const chosen = random.pick(relationships);
  const view = w
    .linksWithId(chosen.data.id)
    .find(
      (l) =>
        l.from === 'relationship' &&
        w.cells('relationships')[l.position]?.data === chosen.data,
    );
  if (!view) return;
  if (kind === 11) {
    w.remove('relationships', view.position);
    if (view.child !== undefined) markEntity(w, view.child);
    return;
  }
  const data = w.own<RelationshipData>('relationships', view.position);
  if (data.kind === 'many-to-many') return;
  if (kind === 7) {
    data.kind = data.kind === 'identifying' ? 'non-identifying' : 'identifying';
    if (data.kind === 'identifying') delete data.cardinality;
  } else if (kind === 8) {
    if (data.parentKey) delete data.parentKey;
    else data.parentKey = 'ak';
  } else if (kind === 9) {
    if (data.kind !== 'non-identifying') return;
    if (data.cardinality) delete data.cardinality;
    else data.cardinality = { parent: 'zero-or-one' };
  } else if (data.scope) delete data.scope;
  else data.scope = random.pick(['physical', 'logical'] as const);
  markChild(
    w,
    w
      .linksWithId(chosen.data.id)
      .find((l) => l.from === 'relationship' && l.position === view.position)!,
  );
}

/**
 * `model` with, now and then, an attribute no key names whose sources are a
 * real pair and a pair of a link the model lacks: a stale origin the root
 * walk goes through (Phase 4 review C1, g.y of the reviewer's model).
 */
function withStaleOrigins(model: Model, random: Random): Model {
  const entities = model.entities.map((item) => {
    if (!random.chance(0.3)) return item;
    const links = model.relationships.filter(
      (r) => r.data.child === item.data.id,
    );
    if (links.length === 0) return item;
    const link = random.pick(links);
    const parent = model.entities.find((e) => e.data.id === link.data.parent);
    const source = parent?.data.attributes[0];
    if (!source) return item;
    const data: EntityData = {
      ...item.data,
      attributes: [
        ...item.data.attributes,
        attr(`s${random.int(0, 1)}`, {
          name: source.name,
          nullable: false,
          migratedFrom: [
            from(link.data.id, source.id),
            from('gone', random.pick(['id0', 'x0'])),
          ],
        }),
      ],
    };
    return { file: item.file, data };
  });
  // Now and then a key attribute whose source is such an attribute of its
  // parent: a stale origin (not in the parent's key) the walk goes through.
  const withKeys = entities.map((item) => {
    if (!random.chance(0.4)) return item;
    const links = model.relationships.filter(
      (r) => r.data.child === item.data.id && r.data.parent !== item.data.id,
    );
    if (links.length === 0) return item;
    const link = random.pick(links);
    const parent = entities.find((e) => e.data.id === link.data.parent);
    const stale = parent?.data.attributes.find((a) => a.id.startsWith('s'));
    if (!stale) return item;
    const id = `k${random.int(0, 1)}`;
    if (item.data.attributes.some((a) => a.id === id)) return item;
    const keys = (item.data.keys ?? []).map((k) =>
      k.kind === 'primary' ? { ...k, attributes: [...k.attributes, id] } : k,
    );
    const data: EntityData = {
      ...item.data,
      attributes: [
        ...item.data.attributes,
        attr(id, {
          name: stale.name,
          nullable: false,
          migratedFrom: [from(link.data.id, stale.id)],
        }),
      ],
      ...(keys.length > 0 ? { keys } : {}),
    };
    return { file: item.file, data };
  });
  return { ...model, entities: withKeys };
}

describe('맞추기 단계: 참조와 견주기', () => {
  test.each(SEEDS)(
    'seed %i: a random model, change, marks and rolenames give what the naive phase gives, and a fixpoint',
    (seed) => {
      const random = new Random(seed);
      const model = withStaleOrigins(randomLinkModel(random), random);
      const w = workingOf(model);
      const ids = entityIds(model);
      const rolenames: LinkRolenames[] = [];
      const counts = new Map<number, number>();
      const counted = (input: ReconcileInput) => {
        counts.set(input.entity, (counts.get(input.entity) ?? 0) + 1);
        return reconcile(input);
      };
      const p = pass(
        w,
        () => {
          edit(w, random);
          for (let i = random.int(1, 3); i > 0; i -= 1) {
            const id = random.chance(0.1) ? 'gone' : random.pick(ids);
            markEntity(w, id);
          }
          for (const link of model.relationships) {
            if (!random.chance(0.3)) continue;
            const parent = model.entities.find(
              (e) => e.data.id === link.data.parent,
            )?.data as EntityData | undefined;
            const key = parent?.keys?.find((k) => k.kind === 'primary');
            if (!key) continue;
            const attribute = random.pick(key.attributes);
            const given: Record<string, Rolename> = random.chance(0.7)
              ? {
                  [attribute]: {
                    name: random.pick(['R', 'id', 'x']),
                    ...(random.chance(0.3)
                      ? { id: random.pick(['r1', 'm0', 'x0']) }
                      : {}),
                  },
                }
              : {};
            const one: LinkRolenames = {
              link: link.data.id,
              rolenames: new Map(Object.entries(given)),
              clear: new Set(
                random.chance(0.3) ? [random.pick(key.attributes)] : [],
              ),
            };
            w.giveRolenames(one);
            // A handler that gives rolenames marks the link's child (FR-04).
            if (random.chance(0.5)) markEntity(w, link.data.child);
            rolenames.push(one);
          }
        },
        { reconcile: counted },
      );
      seen.phases += 1;
      // A phase the guard stopped grows keys for ever; the naive reference,
      // which keeps no root answers, slows down as they grow (seed 25651).
      // It is bounded by the changes the phase made: one finishing within
      // them would still show as a difference.
      let made = 0;
      for (const n of counts.values()) made += n;
      const guarded =
        !p.result.ok && p.result.message.endsWith('would migrate into itself');
      const naive = naivePhase(
        p.edited,
        p.before,
        p.marks,
        rolenames,
        guarded ? made : undefined,
      );
      for (const n of counts.values()) {
        perEntity.set(n, (perEntity.get(n) ?? 0) + 1);
      }
      if (naive.ok === 'endless') {
        seen.endless += 1;
        expect(p.result).toMatchObject({ ok: false });
        return;
      }
      if (!p.result.ok) {
        seen.refused += 1;
        if (p.result.message.endsWith('would migrate into itself'))
          seen.guard += 1;
      }
      if (!naive.ok || !p.result.ok) {
        expect(p.result).toEqual(naive);
        return;
      }
      expect(modelOf(w).entities).toEqual(naive.model.entities);
      for (const item of modelOf(w).entities) {
        const other = naive.model.entities.find(
          (e) => e.data.id === item.data.id,
        );
        expect(item.data.attributes.map((a) => Object.keys(a))).toEqual(
          (other!.data as EntityData).attributes.map((a) => Object.keys(a)),
        );
      }
      expect([...p.result.reached].sort(compareCodeUnits)).toEqual(
        naive.reached,
      );
      expect(notFixed(w, p.result.reached)).toEqual([]);
    },
  );

  test('no finite phase met the guard', () => {
    expect(seen.guard).toBe(0);
  });
});
