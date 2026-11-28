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
  RelationshipData,
} from '../../model/types.js';
import { snapshotOf } from '../../testing/editing.js';
import { Random } from '../../testing/generate.js';
import { randomLinkModel } from '../../testing/link-models.js';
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
import { markChild, markEntity, markKeyAttribute } from './marks.js';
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

/** One random handler change, made through the working state, with its marks. */
function edit(w: Working, random: Random): void {
  const kind = random.int(0, 2);
  if (kind === 0) return;
  if (kind === 1) {
    // A new type or name of an attribute some key names.
    const ids = entityIds(modelOf(w));
    const e = random.pick(ids);
    const data = entityNow(w, e);
    const keyed = new Set<string>();
    for (const key of data.keys ?? [])
      for (const a of key.attributes) keyed.add(a);
    const choices = data.attributes.filter((a) => keyed.has(a.id));
    if (choices.length === 0) return;
    const chosen = random.pick(choices);
    const at = w.positions('entities', e)[0]!;
    const p = w.memberPositions(at, 'attributes', chosen.id)[0]!;
    const before = snapshotOf(chosen);
    const owned = w.ownMember<AttributeData>(at, 'attributes', p);
    if (random.chance(0.5))
      owned.type = { base: random.pick(['string', 'date']) };
    else owned.name = random.pick(['id', 'x', 'N']);
    markKeyAttribute(w, e, [entityNow(w, e).keys], before, owned);
    return;
  }
  // A relationship made identifying or not.
  const relationships = modelOf(w).relationships;
  if (relationships.length === 0) return;
  const chosen = random.pick(relationships);
  const view = w
    .linksWithId(chosen.data.id)
    .find((l) => l.from === 'relationship')!;
  const data = w.own<RelationshipData>('relationships', view.position);
  if (data.kind === 'many-to-many') return;
  data.kind = data.kind === 'identifying' ? 'non-identifying' : 'identifying';
  if (data.kind === 'identifying') delete data.cardinality;
  markChild(
    w,
    w.linksWithId(chosen.data.id).find((l) => l.from === 'relationship')!,
  );
}

describe('맞추기 단계: 참조와 견주기', () => {
  test.each(SEEDS)(
    'seed %i: a random model, change, marks and rolenames give what the naive phase gives, and a fixpoint',
    (seed) => {
      const random = new Random(seed);
      const model = randomLinkModel(random);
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
            rolenames.push(one);
          }
        },
        { reconcile: counted },
      );
      seen.phases += 1;
      const naive = naivePhase(p.edited, p.before, p.marks, rolenames);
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
