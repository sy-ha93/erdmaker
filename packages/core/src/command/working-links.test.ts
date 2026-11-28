import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  LayoutData,
  ModelItem,
  ReadonlyModel,
  RelationshipData,
  SubtypeData,
} from '../model/types.js';
import {
  deepFreeze,
  entityItem,
  exampleModel,
  handModel,
  snapshotOf,
} from '../testing/editing.js';
import { InitialPaths } from './paths.js';
import { noteWork } from './work.js';
import { type Item, Working } from './working.js';
import { zeroLinkWork } from '../testing/link-work.js';

vi.mock('./work.js', () => ({ noteWork: vi.fn() }));

const working = (model: ReadonlyModel) =>
  new Working(model, {
    initial: new InitialPaths([]),
    reservedKeys: new Set(),
    dictionaryFolders: [],
  });

/** The cells reported since the last call, by kind, and the number of calls. */
function takeWork(): Record<string, number> {
  const work: Record<string, number> = { calls: 0 };
  for (const [kind, entries] of vi.mocked(noteWork).mock.calls) {
    work[kind] = (work[kind] ?? 0) + entries;
    work.calls! += 1;
  }
  vi.mocked(noteWork).mockClear();
  return work;
}

const relationship = (
  id: string,
  extra: Partial<RelationshipData> = {},
): ModelItem<RelationshipData> => ({
  file: `relationships/${id}.yaml`,
  data: { id, kind: 'non-identifying', parent: 'p', child: 'c', ...extra },
});

const subtype = (
  id: string,
  members: SubtypeData['members'],
): ModelItem<SubtypeData> => ({
  file: `subtypes/${id}.yaml`,
  data: { id, supertype: 's', members },
});

const layout = (
  file: string,
  edges?: LayoutData['edges'],
  nodes: LayoutData['nodes'] = {},
): ModelItem<LayoutData> => ({
  file,
  data: {
    formatVersion: '0.1',
    nodes,
    ...(edges === undefined ? {} : { edges }),
  },
});

/** A model with relationships, a subtype and layouts, frozen all the way down. */
const linkModel = () =>
  deepFreeze(
    handModel({
      entities: [entityItem('p'), entityItem('c'), entityItem('s')],
      relationships: [
        relationship('r1', {
          physical: { name: 'FK_R1' },
          cardinality: { parent: 'zero-or-one', child: 'one-or-more' },
        }),
        relationship('r2'),
      ],
      subtypes: [
        subtype('st', [
          { id: 'm1', entity: 'p', discriminatorValue: 'P' },
          { id: 'm2', entity: 'c' },
        ]),
      ],
      layouts: [
        layout('layouts/a.json', { r1: { parentSide: 'top' }, r2: {} }),
        layout('layouts/b.json', { r1: { childSide: 'left' } }),
      ],
    }),
  );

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

describe('작업 상태: 관계와 서브타입', () => {
  test('relationships and subtypes are added, changed and removed, and positions follow', () => {
    const start = linkModel();
    const before = snapshotOf(start);
    const state = working(start);
    expect(state.positions('relationships', 'r2')).toEqual([1]);
    expect(state.positions('subtypes', 'st')).toEqual([0]);
    expect(state.positions('relationships', 'nope')).toEqual([]);

    const made = relationship('r3') as Item;
    state.append('relationships', made);
    expect(state.positions('relationships', 'r3')).toEqual([2]);
    expect(state.cells('relationships')[2]).toBe(made);

    state.own<RelationshipData>('relationships', 1).verbPhrase = {
      parentToChild: 'has',
    };
    expect(state.item<RelationshipData>('relationships', 1).data).toEqual({
      ...start.relationships[1]!.data,
      verbPhrase: { parentToChild: 'has' },
    });

    state.remove('relationships', 0);
    expect(state.positions('relationships', 'r1')).toEqual([]);
    expect(state.cells('relationships')[0]).toBeUndefined();

    state.append('subtypes', subtype('st2', []) as Item);
    expect(state.positions('subtypes', 'st2')).toEqual([1]);
    state.remove('subtypes', 0);
    expect(state.positions('subtypes', 'st')).toEqual([]);
    expect(start).toEqual(before);
  });

  test("an owned relationship has its own physical and cardinality, so the start model's stay as they were", () => {
    const start = linkModel();
    const before = snapshotOf(start);
    const state = working(start);
    const owned = state.own<RelationshipData>('relationships', 0);
    const was = start.relationships[0]!.data;
    expect(owned).not.toBe(was);
    expect(owned.physical).not.toBe(was.physical);
    expect(owned.cardinality).not.toBe(was.cardinality);
    expect(owned).toEqual(was);
    // The start model is frozen: a shared record would throw here.
    owned.physical!.name = 'FK_NEW';
    delete owned.cardinality!.child;
    owned.cardinality!.parent = 'one';
    expect(start).toEqual(before);
    // Owned once: the same object the second time.
    expect(state.own('relationships', 0)).toBe(owned);
  });

  test('an owned subtype has its own members list and its own member records', () => {
    const start = linkModel();
    const before = snapshotOf(start);
    const state = working(start);
    const owned = state.own<SubtypeData>('subtypes', 0);
    const was = start.subtypes[0]!.data;
    expect(owned.members).not.toBe(was.members);
    expect(owned.members[0]).not.toBe(was.members[0]);
    expect(owned.members[1]).not.toBe(was.members[1]);
    expect(owned).toEqual(was);
    owned.members[0]!.discriminatorValue = 'Q';
    owned.members[1]!.entity = 'p';
    owned.members.push({ id: 'm3', entity: 's' });
    owned.members.splice(0, 1);
    expect(start).toEqual(before);
  });

  test('a link record that is not an object is kept as it is, without throwing', () => {
    const start = deepFreeze(
      handModel({
        relationships: [
          {
            file: 'relationships/r.yaml',
            data: {
              id: 'r',
              physical: 'FK',
              cardinality: null,
            } as unknown as RelationshipData,
          },
          {
            file: 'relationships/q.yaml',
            data: { id: 'q', physical: ['a'] } as unknown as RelationshipData,
          },
        ],
        subtypes: [
          {
            file: 'subtypes/s.yaml',
            data: { id: 's', members: null } as unknown as SubtypeData,
          },
          {
            file: 'subtypes/t.yaml',
            data: { id: 't', members: [null, 'm', { id: 'x' }] },
          } as unknown as ModelItem<SubtypeData>,
        ],
      }),
    );
    const before = snapshotOf(start);
    const state = working(start);
    expect(state.own('relationships', 0)).toEqual({
      id: 'r',
      physical: 'FK',
      cardinality: null,
    });
    expect(state.own('relationships', 1)).toEqual({ id: 'q', physical: ['a'] });
    expect(
      (state.own('relationships', 1) as { physical: unknown }).physical,
    ).toBe(
      (start.relationships[1]!.data as unknown as { physical: unknown })
        .physical,
    );
    expect(state.own('subtypes', 0)).toEqual({ id: 's', members: null });
    const t = state.own<{ members: unknown[] }>('subtypes', 1);
    expect(t.members).toEqual([null, 'm', { id: 'x' }]);
    expect(t.members[2]).not.toBe(
      (start.subtypes[1]!.data as unknown as { members: unknown[] }).members[2],
    );
    expect(start).toEqual(before);
  });

  test('removeEdges copies the edges of a layout the first time, takes the ids out of every layout and drops emptied edges', () => {
    const start = linkModel();
    const before = snapshotOf(start);
    const state = working(start);
    takeWork();
    state.removeEdges(['r1', 'gone']);
    const a = state.item<LayoutData>('layouts', 0).data;
    const b = state.item<LayoutData>('layouts', 1).data;
    expect(a.edges).not.toBe(start.layouts[0]!.data.edges);
    expect(a.edges).toEqual({ r2: {} });
    // Emptied: the key goes, as the cascade of F03 leaves no empty list.
    expect(Object.hasOwn(b, 'edges')).toBe(false);
    expect(b.nodes).toEqual({});
    // The list of two layouts, two ids probed in each; the list copied
    // once, each layout once (its empty nodes, its item) and its edges once.
    expect(takeWork()).toEqual({
      calls: 10,
      scan: 2 + 2 + 2,
      copy: 2 + (0 + 1 + 2) + (0 + 1 + 1),
    });

    // Owned now: no new copy of either layout or of the edges.
    state.removeEdges(['r2']);
    expect(
      Object.hasOwn(state.item<LayoutData>('layouts', 0).data, 'edges'),
    ).toBe(false);
    // `b` has no edges left: only its cell of the list is seen.
    expect(takeWork()).toEqual({ calls: 2, scan: 2 + 1 });
    expect(start).toEqual(before);
  });

  test('removeEdges leaves a layout without the ids untouched and does not own it', () => {
    const start = linkModel();
    const state = working(start);
    state.removeEdges(['r9']);
    expect(state.cells('layouts')[0]).toBe(start.layouts[0]);
    expect(state.cells('layouts')[1]).toBe(start.layouts[1]);
    expect(state.isOwned(state.cells('layouts')[0]!)).toBe(false);
  });

  test('removeEdges skips layouts whose edges are missing or not an object, without throwing', () => {
    const start = deepFreeze(
      handModel({
        layouts: [
          layout('layouts/a.json'),
          {
            file: 'layouts/b.json',
            data: { formatVersion: '0.1', nodes: {}, edges: null },
          } as unknown as ModelItem<LayoutData>,
          {
            file: 'layouts/c.json',
            data: { formatVersion: '0.1', nodes: {}, edges: ['r'] },
          } as unknown as ModelItem<LayoutData>,
          layout('layouts/d.json', { r: {} }),
        ],
      }),
    );
    const state = working(start);
    state.removeEdges(['r', '0']);
    for (const p of [0, 1, 2]) {
      expect(state.cells('layouts')[p]).toBe(start.layouts[p]);
    }
    expect(
      Object.hasOwn(state.item<LayoutData>('layouts', 3).data, 'edges'),
    ).toBe(false);
  });

  test('the work of removeEdges is the ids times the layouts, whatever their edge counts', () => {
    // Lower bound first: with no layout, no id is probed.
    const empty = working(handModel());
    takeWork();
    empty.removeEdges(['x']);
    expect(takeWork()).toEqual({ calls: 1, scan: 0 });

    const scans: number[] = [];
    for (const [layouts, ids, edges] of [
      [10, 5, 1],
      [10, 5, 100],
      [20, 5, 1],
      [10, 10, 1],
    ] as const) {
      const made: ModelItem<LayoutData>[] = [];
      for (let l = 0; l < layouts; l += 1) {
        const all: NonNullable<LayoutData['edges']> = {};
        for (let e = 0; e < edges; e += 1) all[`e${e}`] = {};
        made.push(layout(`layouts/l${l}.json`, all));
      }
      const wanted: string[] = [];
      for (let i = 0; i < ids; i += 1) wanted.push(`x${i}`);
      const state = working(handModel({ layouts: made }));
      takeWork();
      state.removeEdges(wanted);
      const work = takeWork();
      expect(work.scan).toBeGreaterThanOrEqual(layouts * ids);
      expect(work.copy ?? 0).toBe(0);
      scans.push(work.scan!);
    }
    expect(scans).toEqual([10 + 50, 10 + 50, 20 + 100, 10 + 100]);
  });

  test('every helper on the deeply frozen example throws nothing and leaves the start model as it was', async () => {
    const start = deepFreeze(await exampleModel());
    const before = snapshotOf(start);
    const state = working(start);
    const rel = state.own<RelationshipData>('relationships', 0);
    rel.kind = 'identifying';
    rel.cardinality = { ...rel.cardinality, parent: 'one' };
    for (let p = 0; p < start.relationships.length; p += 1) {
      const owned = state.own<RelationshipData>('relationships', p);
      if (owned.physical) owned.physical.name = 'X';
      if (owned.cardinality) owned.cardinality.child = 'zero-or-one';
    }
    const st = state.own<SubtypeData>('subtypes', 0);
    st.members[0]!.discriminatorValue = 'Z';
    st.members.push({ id: 'm', entity: 'order' });
    st.members.splice(0, 1);
    state.removeEdges(['order_bills_to', 'customer_places_order']);
    state.append('relationships', relationship('new') as Item);
    state.remove('relationships', 1);
    state.append('subtypes', subtype('new', []) as Item);
    state.remove('subtypes', 0);
    expect(start).toEqual(before);
  });

  test('a change to the nodes of a layout only (the F03 way) does not copy its edges and counts as before', async () => {
    const start = await exampleModel();
    const state = working(start);
    takeWork();
    state.removeAreaNodes('sales', ['order']);
    const sales = state.item<LayoutData>('layouts', 1).data;
    expect(sales.subjectArea).toBe('sales');
    expect(Object.hasOwn(sales.nodes, 'order')).toBe(false);
    expect(sales.edges).toBe(start.layouts[1]!.data.edges);
    // Measured on the code before F04 (plan section 7).
    expect(takeWork()).toEqual({ calls: 5, scan: 3, copy: 8 });
  });
});
