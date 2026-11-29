import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  Model,
  ModelItem,
  RelationshipData,
  SubtypeData,
} from '../model/types.js';
import {
  deepFreeze,
  entityItem,
  handModel,
  snapshotOf,
} from '../testing/editing.js';
import { InitialPaths } from './paths.js';
import type { LinkView } from './sync/links.js';
import { noteWork } from './work.js';
import { type Item, Working } from './working.js';
import { zeroLinkWork } from '../testing/link-work.js';

vi.mock('./work.js', () => ({ noteWork: vi.fn() }));

const PLACES = {
  initial: new InitialPaths([]),
  reservedKeys: new Set<string>(),
  dictionaryFolders: [],
};

/** The cells reported since the last call, by kind, and the number of calls of each. */
function takeWork(): Record<string, number> {
  const work: Record<string, number> = {};
  for (const [kind, entries] of vi.mocked(noteWork).mock.calls) {
    work[kind] = (work[kind] ?? 0) + entries;
    work[`${kind} calls`] = (work[`${kind} calls`] ?? 0) + 1;
  }
  vi.mocked(noteWork).mockClear();
  return work;
}

const relationship = (
  id: string,
  parent = 'p',
  child = 'c',
): ModelItem<RelationshipData> => ({
  file: `relationships/${id}.yaml`,
  data: { id, kind: 'non-identifying', parent, child },
});

const subtype = (
  id: string,
  supertype: string,
  members: [string, string][],
): ModelItem<SubtypeData> => ({
  file: `subtypes/${id}.yaml`,
  data: {
    id,
    supertype,
    members: members.map(([member, entity]) => ({ id: member, entity })),
  },
});

const ENTITIES = ['p', 'c', 's', 'a', 'b'];

const linkModel = (): Model =>
  deepFreeze(
    handModel({
      entities: ENTITIES.map((id) => entityItem(id)),
      relationships: [
        relationship('r1'),
        relationship('r2', 'c', 'a'),
        relationship('x', 'a', 'b'),
      ],
      subtypes: [
        subtype('st', 's', [
          ['m1', 'p'],
          ['x', 'c'],
        ]),
        subtype('su', 'p', [['m2', 'b']]),
      ],
    }),
  );

/** Where a link view is: `relationship:<position>` or `member:<position>.<index>`. */
const place = (link: LinkView) =>
  link.from === 'relationship'
    ? `relationship:${link.position}`
    : `member:${link.position}.${link.member}`;

const sorted = (links: readonly LinkView[]) => links.map(place).sort();

/** The three indexes of `state` for every name in `names`, each in a set order. */
function dump(state: Working, names: Iterable<string>) {
  const out: Record<string, unknown> = {};
  for (const name of [...new Set(names)].sort()) {
    out[name] = {
      id: sorted(state.linksWithId(name)),
      from: sorted(state.linksFrom(name)),
      into: sorted(state.linksInto(name)),
    };
  }
  return out;
}

/** The index of a new state over the cells of `state`, built from them. */
function rebuilt(state: Working, start: Model): Working {
  return new Working(
    {
      ...start,
      relationships: state.cells('relationships') as Model['relationships'],
      subtypes: state.cells('subtypes') as Model['subtypes'],
    },
    PLACES,
  );
}

/** The link ids and entity ids of the cells of `state`. */
function namesOf(state: Working): string[] {
  const names = [...ENTITIES, 'gone', 'q', 'n'];
  for (const item of state.cells('relationships')) {
    if (item) names.push((item.data as RelationshipData).id);
  }
  for (const item of state.cells('subtypes')) {
    for (const member of (item?.data as SubtypeData | undefined)?.members ??
      []) {
      names.push(member.id);
    }
  }
  return names;
}

/** One step of the fixed order, applied to a state. */
type Step = [string, (state: Working) => void];

const STEPS: Step[] = [
  [
    'add a relationship',
    (s) => s.append('relationships', relationship('q', 'b', 'p') as Item),
  ],
  ['remove that relationship', (s) => s.remove('relationships', 3)],
  [
    'add one with the same id again',
    (s) => s.append('relationships', relationship('q', 'a', 'c') as Item),
  ],
  [
    'replace it with an item whose ends differ',
    (s) => s.replace('relationships', 4, relationship('q', 's', 'b') as Item),
  ],
  [
    'replace a subtype with one whose supertype and members differ',
    (s) =>
      s.replace(
        'subtypes',
        1,
        subtype('su', 'a', [
          ['m2', 'c'],
          ['n', 'b'],
        ]) as Item,
      ),
  ],
  [
    'put a member in a subtype, before the first',
    (s) => s.insertSubtypeMember(0, { id: 'n', entity: 'a' }, 0),
  ],
  [
    'put a member at the end',
    (s) => s.insertSubtypeMember(0, { id: 'm3', entity: 'b' }),
  ],
  ['take a member out', (s) => s.removeSubtypeMember(0, 1)],
  [
    'take the last two members of a subtype out',
    (s) => {
      s.removeSubtypeMember(1, 1);
      s.removeSubtypeMember(1, 0);
    },
  ],
  ['remove the subtype left without members', (s) => s.remove('subtypes', 1)],
  [
    'add a subtype',
    (s) => s.append('subtypes', subtype('sv', 'b', [['m4', 'p']]) as Item),
  ],
];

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

describe('작업 상태: 링크 색인', () => {
  test('the index is built once, when first asked, over the relationships and members', () => {
    const start = linkModel();
    const state = new Working(start, PLACES);
    expect(takeWork()).toEqual({});
    expect(sorted(state.linksWithId('x'))).toEqual([
      'member:0.1',
      'relationship:2',
    ]);
    // Three relationships and three members.
    expect(takeWork()).toEqual({ 'link-index': 6, 'link-index calls': 1 });
    expect(sorted(state.linksFrom('p'))).toEqual([
      'member:1.0',
      'relationship:0',
    ]);
    expect(sorted(state.linksInto('c'))).toEqual([
      'member:0.1',
      'relationship:0',
    ]);
    expect(sorted(state.linksFrom('s'))).toEqual(['member:0.0', 'member:0.1']);
    expect(state.linksWithId('nope')).toEqual([]);
    expect(state.linksFrom('nope')).toEqual([]);
    expect(takeWork()).toEqual({});
  });

  test('no code under command/ assigns an indexed field of a link in place (a text check)', () => {
    const dir = fileURLToPath(new URL('./', import.meta.url));
    const files: string[] = [];
    const pending = [''];
    for (let at = pending.pop(); at !== undefined; at = pending.pop()) {
      for (const entry of readdirSync(`${dir}${at}`, { withFileTypes: true })) {
        const name = `${at}${entry.name}`;
        if (entry.isDirectory()) pending.push(`${name}/`);
        else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
          files.push(name);
        }
      }
    }
    const assigned =
      /\.(?:parent|child|supertype)\s*=(?!=)|members\[[^\]]*\]\.(?:id|entity)\s*=(?!=)/;
    const found: string[] = [];
    for (const name of files) {
      for (const line of readFileSync(`${dir}${name}`, 'utf8').split('\n')) {
        if (assigned.test(line)) found.push(`${name}: ${line.trim()}`);
      }
    }
    expect(files.length).toBeGreaterThan(10);
    expect(found).toEqual([]);
  });

  test('a model with no links builds its index without reporting a cell', () => {
    const state = new Working(
      deepFreeze(handModel({ entities: [entityItem('p')] })),
      PLACES,
    );
    expect(state.linksFrom('p')).toEqual([]);
    expect(vi.mocked(noteWork).mock.calls).toEqual([]);
  });

  test('a state that is never asked builds no index, whatever it changes', () => {
    const state = new Working(linkModel(), PLACES);
    for (const [, step] of STEPS) step(state);
    const work = takeWork();
    expect(work['link-index']).toBeUndefined();
    expect(work['link-update']).toBeUndefined();
  });

  test('a relationship and a member with one id are both under it', () => {
    const state = new Working(linkModel(), PLACES);
    const both = state.linksWithId('x');
    expect(both).toHaveLength(2);
    expect(
      both.map((link) => [link.from, link.parent, link.child]).sort(),
    ).toEqual([
      ['member', 's', 'c'],
      ['relationship', 'a', 'b'],
    ]);
  });

  test('after each step of the fixed order the three indexes equal ones built from the cells, and their work is link-update only', () => {
    const start = linkModel();
    const before = snapshotOf(start);
    const alive = new Working(start, PLACES);
    const twin = new Working(start, PLACES);
    alive.linksWithId('x');
    takeWork();
    for (const [name, step] of STEPS) {
      step(twin);
      const plain = takeWork();
      step(alive);
      const indexed = takeWork();
      const updates = indexed['link-update'] ?? 0;
      expect(updates, name).toBeGreaterThan(0);
      delete indexed['link-update'];
      delete indexed['link-update calls'];
      expect(indexed, name).toEqual(plain);

      const names = namesOf(alive);
      const expected = dump(rebuilt(alive, start), names);
      expect(dump(alive, names), name).toEqual(expected);
      takeWork();
    }
    expect(start).toEqual(before);
  });

  test('the index stays equal to a rebuilt one over 200 steps of a fixed seed', () => {
    const start = linkModel();
    const state = new Working(start, PLACES);
    state.linksWithId('x');
    let seed = 20261128;
    const next = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const ids = ['x', 'q', 'n', 'r1', 'm1'];
    const pick = () => ENTITIES[next(ENTITIES.length)]!;
    for (let i = 0; i < 200; i += 1) {
      const relationships = state.cells('relationships');
      const subtypes = state.cells('subtypes');
      const filled = (cells: readonly (Item | undefined)[]) => {
        const at: number[] = [];
        cells.forEach((item, p) => item && at.push(p));
        return at;
      };
      const rel = filled(relationships);
      const sub = filled(subtypes);
      const choice = next(7);
      if (choice === 0 || rel.length === 0) {
        state.append(
          'relationships',
          relationship(ids[next(5)]!, pick(), pick()) as Item,
        );
      } else if (choice === 1) {
        state.remove('relationships', rel[next(rel.length)]!);
      } else if (choice === 2) {
        state.replace(
          'relationships',
          rel[next(rel.length)]!,
          relationship(ids[next(5)]!, pick(), pick()) as Item,
        );
      } else if (choice === 3 || sub.length === 0) {
        state.append(
          'subtypes',
          subtype(`s${i}`, pick(), [[ids[next(5)]!, pick()]]) as Item,
        );
      } else {
        const p = sub[next(sub.length)]!;
        const members = (subtypes[p]!.data as SubtypeData).members;
        if (choice === 4) {
          state.insertSubtypeMember(
            p,
            { id: ids[next(5)]!, entity: pick() },
            members.length === 0 ? undefined : next(members.length + 1),
          );
        } else if (choice === 5 && members.length > 0) {
          state.removeSubtypeMember(p, next(members.length));
        } else {
          state.remove('subtypes', p);
        }
      }
      const names = namesOf(state);
      expect(dump(state, names), `step ${i}`).toEqual(
        dump(rebuilt(state, start), names),
      );
    }
  });

  test('a member put in or taken out changes the subtype data through the state', () => {
    const start = linkModel();
    const state = new Working(start, PLACES);
    state.insertSubtypeMember(1, { id: 'm5', entity: 'c' }, 0);
    state.insertSubtypeMember(1, { id: 'm6', entity: 'a' });
    expect(state.item<SubtypeData>('subtypes', 1).data.members).toEqual([
      { id: 'm5', entity: 'c' },
      { id: 'm2', entity: 'b' },
      { id: 'm6', entity: 'a' },
    ]);
    state.removeSubtypeMember(1, 1);
    expect(state.item<SubtypeData>('subtypes', 1).data.members).toEqual([
      { id: 'm5', entity: 'c' },
      { id: 'm6', entity: 'a' },
    ]);
    expect(start.subtypes[1]!.data.members).toEqual([
      { id: 'm2', entity: 'b' },
    ]);
    // A replaced item keeps the F03 id index, already built, in step.
    expect(state.positions('relationships', 'r1')).toEqual([0]);
    state.replace('relationships', 0, relationship('r9') as Item);
    expect(state.positions('relationships', 'r1')).toEqual([]);
    expect(state.positions('relationships', 'r9')).toEqual([0]);
  });

  test('items that break the schema are left out of the index, and building it does not throw', () => {
    const start = deepFreeze(
      handModel({
        entities: ENTITIES.map((id) => entityItem(id)),
        relationships: [
          relationship('r1'),
          {
            file: 'relationships/bad.yaml',
            data: { id: 'bad', kind: 'non-identifying', parent: 5, child: 'c' },
          } as unknown as ModelItem<RelationshipData>,
          {
            file: 'relationships/noid.yaml',
            data: { id: 3, kind: 'non-identifying', parent: 'p', child: 'c' },
          } as unknown as ModelItem<RelationshipData>,
          {
            file: 'relationships/null.yaml',
            data: null,
          } as unknown as ModelItem<RelationshipData>,
        ],
        subtypes: [
          {
            file: 'subtypes/s.yaml',
            data: { id: 's', supertype: 's', members: null },
          } as unknown as ModelItem<SubtypeData>,
          {
            file: 'subtypes/t.yaml',
            data: {
              id: 't',
              supertype: 'p',
              members: [
                null,
                'm',
                4,
                { id: 7, entity: 'c' },
                { id: 'ok', entity: 'b' },
              ],
            },
          } as unknown as ModelItem<SubtypeData>,
          {
            file: 'subtypes/u.yaml',
            data: {
              id: 'u',
              supertype: 'p',
              members: { id: 'm', entity: 'c' },
            },
          } as unknown as ModelItem<SubtypeData>,
        ],
      }) as Model,
    );
    const state = new Working(start, PLACES);
    expect(() => state.linksWithId('r1')).not.toThrow();
    expect(sorted(state.linksInto('c'))).toEqual([
      'relationship:0',
      'relationship:1',
    ]);
    expect(sorted(state.linksFrom('p'))).toEqual([
      'member:1.4',
      'relationship:0',
    ]);
    expect(sorted(state.linksWithId('ok'))).toEqual(['member:1.4']);
    expect(state.linksWithId('m')).toEqual([]);
    expect(state.linksFrom('s')).toEqual([]);
    // A relationship with an id is a link whatever it holds: an origin that
    // names it is frozen rather than taken off (F04 FR-02). It is under its
    // id and its child, not under a parent that is not an id.
    const bad = state.linksWithId('bad');
    expect(bad).toHaveLength(1);
    expect(bad[0]!.wellFormed).toBe(false);
    expect(bad[0]!.parent).toBeUndefined();
    // The cells looked at: four relationships, and the members of the one
    // subtype that has a list.
    expect(takeWork()).toEqual({ 'link-index': 9, 'link-index calls': 1 });
    // Changing the malformed items keeps the index in step and does not throw.
    expect(() => {
      state.remove('relationships', 1);
      state.remove('relationships', 3);
      state.removeSubtypeMember(1, 0);
      state.insertSubtypeMember(0, { id: 'n', entity: 'a' });
      state.remove('subtypes', 2);
    }).not.toThrow();
    const names = [...ENTITIES, 'r1', 'bad', 'ok', 'n', 'm'];
    expect(dump(state, names)).toEqual(dump(rebuilt(state, start), names));
  });
});
