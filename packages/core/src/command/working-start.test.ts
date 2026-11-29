import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type {
  AttributeData,
  DeepReadonly,
  EntityData,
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
  succeeded,
} from '../testing/editing.js';
import { createEditor } from './editor.js';
import { InitialPaths } from './paths.js';
import { handlerOf } from './registry.js';
import type { SubCommand } from './types.js';
import { noteWork } from './work.js';
import { Working } from './working.js';
import { zeroLinkWork } from '../testing/link-work.js';

vi.mock('./work.js', () => ({ noteWork: vi.fn() }));

const working = (model: ReadonlyModel) =>
  new Working(model, {
    initial: new InitialPaths([]),
    reservedKeys: new Set(),
    dictionaryFolders: [],
  });

/** Runs one command's handler on `state`; fails the test on a refusal. */
function run(state: Working, command: object): void {
  const handler = handlerOf((command as SubCommand).type)!;
  const done = handler(command as SubCommand, state);
  if (!done.ok) throw new Error(`${done.code}: ${done.message}`);
}

/** The model after `command` alone, from an editor of its own (the reference). */
function modelAfter(model: ReadonlyModel, command: object): ReadonlyModel {
  return succeeded(createEditor(model).execute(command)).model;
}

/**
 * The start facts of the attribute `id` of the entity `entity` in `model`,
 * read from the model data here, not through the working state: its
 * sources, name and type fields, and whether a primary key holds it.
 */
function attributeFacts(model: ReadonlyModel, entity: string, id: string) {
  let found: EntityData | undefined;
  for (const item of model.entities) {
    if (item.data.id === entity) found = item.data as EntityData;
  }
  let attribute: AttributeData | undefined;
  for (const a of found?.attributes ?? []) if (a.id === id) attribute = a;
  if (!found || !attribute) return undefined;
  let inPrimaryKey = false;
  for (const key of found.keys ?? []) {
    if (key.kind === 'primary' && key.attributes.includes(id)) {
      inPrimaryKey = true;
    }
  }
  return {
    migratedFrom: attribute.migratedFrom,
    name: attribute.name,
    term: attribute.term,
    physicalName: attribute.physical?.name,
    domain: attribute.domain,
    type: attribute.type,
    physicalTypes: attribute.physical?.types,
    inPrimaryKey,
  };
}

/** The primary key attributes of `entity` in `model`, read here. */
function primaryIds(model: ReadonlyModel, entity: string): Set<string> {
  const ids = new Set<string>();
  for (const item of model.entities) {
    if (item.data.id !== entity) continue;
    for (const key of item.data.keys ?? []) {
      if (key.kind === 'primary') for (const a of key.attributes) ids.add(a);
    }
  }
  return ids;
}

const relationshipFacts = (data: DeepReadonly<RelationshipData>) => ({
  id: data.id,
  kind: data.kind,
  parent: data.parent,
  child: data.child,
});

const subtypeFacts = (data: DeepReadonly<SubtypeData>) => ({
  id: data.id,
  supertype: data.supertype,
  members: data.members.map(({ id, entity }) => ({ id, entity })),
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

/**
 * Entity `e` with a primary key `[a, b]` (b a plain key attribute, with
 * physical name and types), a migrated attribute `m` and a key `ak` on `a`.
 */
const keyModel = () =>
  deepFreeze(
    handModel({
      entities: [
        entityItem('p'),
        entityItem('e', {
          attributes: [
            { id: 'a', name: 'A', term: 'a_t', domain: 'number' },
            {
              id: 'b',
              name: 'B',
              type: { base: 'string', length: 10 },
              physical: { name: 'B_COL', types: { postgresql: 'text' } },
            },
            {
              id: 'm',
              name: 'M',
              migratedFrom: [{ relationship: 'r', attribute: 'id' }],
            },
          ],
          keys: [
            { id: 'pk', kind: 'primary', attributes: ['a', 'b'] },
            { id: 'ak', kind: 'alternate', attributes: ['a'] },
          ],
        }),
      ],
      relationships: [
        {
          file: 'relationships/r.yaml',
          data: { id: 'r', kind: 'non-identifying', parent: 'p', child: 'e' },
        },
      ],
      subtypes: [
        {
          file: 'subtypes/st.yaml',
          data: {
            id: 'st',
            supertype: 'p',
            members: [
              { id: 'm1', entity: 'e' },
              { id: 'm2', entity: 'p' },
            ],
          },
        },
      ],
    }),
  );

const E = 1;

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

describe('작업 상태: 하위 명령의 시작 사실', () => {
  test('(a) an attribute an earlier sub-command owns, written twice in the next, answers as at that sub-command’s start', () => {
    const start = keyModel();
    const first = {
      type: 'attribute.update',
      entity: 'e',
      id: 'm',
      set: { definition: 'd' },
    };
    const expected = modelAfter(start, first);
    const state = working(start);
    state.beginSubCommand();
    run(state, first);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'e',
      id: 'm',
      set: { note: 'n' },
    });
    // A second write in the same sub-command: its name fields (m is frozen,
    // so the handler refuses them since Phase 7, F04 FR-07) and the fields
    // only the reconcile phase changes.
    const m = state.ownMember<AttributeData>(E, 'attributes', 2);
    m.name = 'M2';
    m.term = 'm_t';
    m.migratedFrom = [{ relationship: 'q', attribute: 'x' }];
    m.type = { base: 'integer' };
    expect(state.attributeAtStart(E, 'm')).toEqual(
      attributeFacts(expected, 'e', 'm'),
    );
    expect(state.attributeAtStart(E, 'm')?.migratedFrom).toEqual([
      { relationship: 'r', attribute: 'id' },
    ]);
    expect(snapshotOf(start)).toEqual(snapshotOf(keyModel()));
  });

  test('(b) a relationship an earlier sub-command owns, changed twice in the next, answers as at that sub-command’s start', () => {
    const start = keyModel();
    const reference = working(start);
    reference.own<RelationshipData>('relationships', 0).kind = 'identifying';
    const expected = relationshipFacts(
      reference.item<RelationshipData>('relationships', 0).data,
    );
    const state = working(start);
    state.beginSubCommand();
    state.own<RelationshipData>('relationships', 0).kind = 'identifying';
    state.beginSubCommand();
    state.own<RelationshipData>('relationships', 0).kind = 'many-to-many';
    const data = state.own<RelationshipData>('relationships', 0);
    data.parent = 'e';
    data.child = 'p';
    expect(state.relationshipAtStart(0)).toEqual(expected);
    expect(expected.kind).toBe('identifying');
    // Removed in the same sub-command: still as at its start.
    state.remove('relationships', 0);
    expect(state.relationshipAtStart(0)).toEqual(expected);
    state.beginSubCommand();
    expect(state.relationshipAtStart(0)).toBeUndefined();
  });

  test('a link added in the sub-command was not there at its start', () => {
    const state = working(keyModel());
    state.beginSubCommand();
    state.append('relationships', {
      file: 'relationships/n.yaml',
      data: { id: 'n', kind: 'identifying', parent: 'p', child: 'e' },
    });
    state.append('subtypes', {
      file: 'subtypes/n.yaml',
      data: { id: 'n', supertype: 'p', members: [] },
    });
    expect(state.relationshipAtStart(1)).toBeUndefined();
    expect(state.subtypeAtStart(1)).toBeUndefined();
    state.beginSubCommand();
    expect(state.relationshipAtStart(1)).toEqual({
      id: 'n',
      kind: 'identifying',
      parent: 'p',
      child: 'e',
    });
  });

  test('(c) a physical name taken off an owned attribute in place answers as at the start', () => {
    const start = keyModel();
    const first = {
      type: 'attribute.update',
      entity: 'e',
      id: 'b',
      set: { note: 'n' },
    };
    const expected = modelAfter(start, first);
    const state = working(start);
    state.beginSubCommand();
    run(state, first);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'e',
      id: 'b',
      unset: ['physical.name', 'physical.types'],
    });
    expect(state.attributeAtStart(E, 'b')).toEqual(
      attributeFacts(expected, 'e', 'b'),
    );
    expect(state.attributeAtStart(E, 'b')?.physicalName).toBe('B_COL');
    expect(state.attributeAtStart(E, 'b')?.physicalTypes).toEqual({
      postgresql: 'text',
    });
  });

  const keyChanges: [string, object[]][] = [
    [
      'an attribute taken out of the primary key',
      [
        {
          type: 'key.update',
          entity: 'e',
          id: 'pk',
          set: { attributes: ['a'] },
        },
      ],
    ],
    [
      'the primary key attributes changed, then the key made alternate',
      [
        {
          type: 'key.update',
          entity: 'e',
          id: 'pk',
          set: { attributes: ['m', 'a'] },
        },
        {
          type: 'key.update',
          entity: 'e',
          id: 'pk',
          set: { kind: 'alternate' },
        },
      ],
    ],
    [
      'the primary key deleted',
      [{ type: 'key.delete', entity: 'e', id: 'pk' }],
    ],
    [
      'the plain key attribute deleted',
      [{ type: 'attribute.delete', entity: 'e', id: 'b' }],
    ],
    [
      'a key made in front of the primary key, then the alternate key deleted',
      [
        {
          type: 'key.create',
          entity: 'e',
          kind: 'primary',
          attributes: ['m'],
          before: 'pk',
        },
        { type: 'key.delete', entity: 'e', id: 'ak' },
      ],
    ],
  ];

  test.each(keyChanges)(
    '(d) %s, after an earlier sub-command owned the keys: the attributes answer as at the start',
    (_name, second) => {
      const start = keyModel();
      const first = {
        type: 'key.update',
        entity: 'e',
        id: 'pk',
        set: { name: 'PK' },
      };
      const expected = modelAfter(start, first);
      const state = working(start);
      state.beginSubCommand();
      run(state, first);
      state.beginSubCommand();
      for (const command of second) run(state, command);
      for (const id of ['a', 'b', 'm']) {
        expect(state.attributeAtStart(E, id), id).toEqual(
          attributeFacts(expected, 'e', id),
        );
      }
      expect(state.primaryAtStart(E)).toEqual(primaryIds(expected, 'e'));
      expect(state.attributeAtStart(E, 'b')?.inPrimaryKey).toBe(true);
    },
  );

  test('an attribute added in the sub-command was not there at its start', () => {
    const state = working(keyModel());
    state.beginSubCommand();
    run(state, { type: 'attribute.create', entity: 'e', id: 'n', name: 'N' });
    expect(state.attributeAtStart(E, 'n')).toBeUndefined();
    expect(state.attributeAtStart(E, 'nope')).toBeUndefined();
    state.beginSubCommand();
    expect(state.attributeAtStart(E, 'n')).toEqual(
      expect.objectContaining({ name: 'N', inPrimaryKey: false }),
    );
  });

  test.each([
    ['not built', false],
    ['built', true],
  ])(
    'an attribute put in under an id the entity had at the start answers with that attribute, member index %s',
    (_label, built) => {
      const state = working(
        deepFreeze(
          handModel({
            entities: [
              entityItem('e', {
                attributes: [{ id: 'a', name: 'A' }],
                keys: [{ id: 'pk', kind: 'primary', attributes: ['a'] }],
              }),
            ],
          }),
        ),
      );
      state.beginSubCommand();
      if (built)
        expect(state.memberPositions(0, 'attributes', 'a')).toEqual([0]);
      state.insertMember(0, 'attributes', { id: 'a' });
      expect(state.attributeAtStart(0, 'a')).toEqual({
        migratedFrom: undefined,
        name: 'A',
        term: undefined,
        physicalName: undefined,
        domain: undefined,
        type: undefined,
        physicalTypes: undefined,
        inPrimaryKey: true,
      });
    },
  );

  test('the attributes of an entity removed in the sub-command answer as at its start; an entity made in it has none', () => {
    const start = keyModel();
    const state = working(start);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'e',
      id: 'a',
      set: { name: 'A2' },
    });
    run(state, { type: 'entity.delete', id: 'e' });
    for (const id of ['a', 'b', 'm']) {
      expect(state.attributeAtStart(E, id), id).toEqual(
        attributeFacts(start, 'e', id),
      );
    }
    expect(state.primaryAtStart(E)).toEqual(new Set(['a', 'b']));
    run(state, { type: 'entity.create', id: 'x', name: 'X' });
    run(state, { type: 'attribute.create', entity: 'x', id: 'y', name: 'Y' });
    expect(state.attributeAtStart(2, 'y')).toBeUndefined();
    expect(state.primaryAtStart(2)).toEqual(new Set());
    state.beginSubCommand();
    expect(state.attributeAtStart(E, 'a')).toBeUndefined();
    expect(state.primaryAtStart(E)).toEqual(new Set());
    expect(state.attributeAtStart(2, 'y')).toEqual(
      expect.objectContaining({ name: 'Y' }),
    );
  });

  test('(e) the members of a subtype an earlier sub-command owns, changed and taken out in the next, answer as at the start', () => {
    const start = keyModel();
    const reference = working(start);
    reference.own<SubtypeData>('subtypes', 0).members[0]!.entity = 'x';
    const expected = subtypeFacts(
      reference.item<SubtypeData>('subtypes', 0).data,
    );
    const state = working(start);
    state.beginSubCommand();
    state.own<SubtypeData>('subtypes', 0).members[0]!.entity = 'x';
    state.beginSubCommand();
    const data = state.own<SubtypeData>('subtypes', 0);
    data.members[0]!.entity = 'y';
    data.members[1]!.id = 'm9';
    state.own<SubtypeData>('subtypes', 0).members.splice(0, 1);
    state.own<SubtypeData>('subtypes', 0).supertype = 'e';
    expect(state.subtypeAtStart(0)).toEqual(expected);
    expect(expected.members[0]!.entity).toBe('x');
    expect(snapshotOf(start)).toEqual(snapshotOf(keyModel()));
  });

  test('a link record whose members are not a list answers without throwing', () => {
    const start = deepFreeze(
      handModel({
        subtypes: [
          {
            file: 'subtypes/s.yaml',
            data: { id: 's', supertype: 'p', members: null },
          } as unknown as ModelItem<SubtypeData>,
          {
            file: 'subtypes/t.yaml',
            data: { id: 't', members: [null, { id: 'x', entity: 'e' }] },
          } as unknown as ModelItem<SubtypeData>,
        ],
        relationships: [
          {
            file: 'relationships/r.yaml',
            data: 7,
          } as unknown as ModelItem<RelationshipData>,
        ],
      }),
    );
    const state = working(start);
    state.beginSubCommand();
    expect(state.subtypeAtStart(0)).toEqual({
      id: 's',
      supertype: 'p',
      members: [],
    });
    state.own('subtypes', 1);
    expect(state.subtypeAtStart(1)).toEqual({
      id: 't',
      supertype: undefined,
      members: [{ id: 'x', entity: 'e' }],
    });
    expect(state.relationshipAtStart(0)).toEqual({
      id: undefined,
      kind: undefined,
      parent: undefined,
      child: undefined,
    });
  });

  test('beginSubCommand forgets the facts of the sub-command before', () => {
    const start = keyModel();
    const state = working(start);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'e',
      id: 'a',
      set: { name: 'A2' },
    });
    run(state, { type: 'key.delete', entity: 'e', id: 'pk' });
    state.own<RelationshipData>('relationships', 0).kind = 'identifying';
    expect(state.attributeAtStart(E, 'a')?.name).toBe('A');
    expect(state.primaryAtStart(E)).toEqual(new Set(['a', 'b']));
    expect(state.relationshipAtStart(0)?.kind).toBe('non-identifying');
    state.beginSubCommand();
    expect(state.attributeAtStart(E, 'a')?.name).toBe('A2');
    expect(state.attributeAtStart(E, 'a')?.inPrimaryKey).toBe(false);
    expect(state.primaryAtStart(E)).toEqual(new Set());
    expect(state.relationshipAtStart(0)?.kind).toBe('identifying');
  });

  test('for one sub-command the facts are those of the start model', async () => {
    const start = deepFreeze(await exampleModel());
    const state = working(start);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { name: 'N', physical: { name: 'C' } },
    });
    run(state, { type: 'key.delete', entity: 'order', id: 'pk' });
    const order = state.positions('entities', 'order')[0]!;
    for (const id of ['ord_no', 'cust_no', 'ship_addr_no', 'nope']) {
      expect(state.attributeAtStart(order, id), id).toEqual(
        attributeFacts(start, 'order', id),
      );
    }
    for (let p = 0; p < start.relationships.length; p += 1) {
      state.own('relationships', p);
      expect(state.relationshipAtStart(p)).toEqual(
        relationshipFacts(start.relationships[p]!.data),
      );
    }
    state.own<SubtypeData>('subtypes', 0).members.length = 0;
    expect(state.subtypeAtStart(0)).toEqual(
      subtypeFacts(start.subtypes[0]!.data),
    );
  });

  test('(f) a change to layout nodes only records nothing and counts the work of the code before F04', async () => {
    const start = await exampleModel();
    const editor = createEditor(start);
    takeWork();
    succeeded(
      editor.execute({
        type: 'batch',
        commands: [
          {
            type: 'subjectArea.removeEntities',
            id: 'sales',
            entities: ['address'],
          },
          {
            type: 'subjectArea.removeEntities',
            id: 'sales',
            entities: ['product'],
          },
        ],
      }),
    );
    // Measured on the code before F04 (plan section 7).
    expect(takeWork()).toEqual({
      calls: 18,
      'index-build': 13,
      copy: 17,
      scan: 20,
    });

    const state = working(start);
    state.beginSubCommand();
    state.removeAreaNodes('sales', ['address']);
    state.beginSubCommand();
    state.removeAreaNodes('sales', ['product']);
    for (let p = 0; p < start.relationships.length; p += 1) {
      expect(state.relationshipAtStart(p)).toEqual(
        relationshipFacts(start.relationships[p]!.data),
      );
    }
  });

  test('(g) F03 commands on the example with its links answer as at the start and count the work of the code before F04', async () => {
    const start = await exampleModel();
    const commands = [
      { type: 'entity.update', id: 'order', set: { note: 'n' } },
      {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { definition: 'd' },
      },
      {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { note: 'n' },
      },
      { type: 'attribute.create', entity: 'order', name: 'Memo' },
      { type: 'attribute.move', entity: 'order', id: 'memo', before: 'ord_no' },
    ];
    const editor = createEditor(start);
    takeWork();
    const result = succeeded(editor.execute({ type: 'batch', commands }));
    expect(result.ids).toEqual([null, null, null, 'memo', null]);
    // Measured on the code before F04 (plan section 7).
    expect(takeWork()).toEqual({
      calls: 11,
      'index-build': 27,
      copy: 30,
      scan: 10,
    });

    const state = working(start);
    const order = state.positions('entities', 'order')[0]!;
    state.beginSubCommand();
    run(state, commands[1]!);
    const expected = modelAfter(start, commands[1]!);
    state.beginSubCommand();
    run(state, {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      set: { name: 'N' },
    });
    run(state, {
      type: 'attribute.update',
      entity: 'order',
      id: 'cust_no',
      unset: ['term', 'physical.name'],
    });
    run(state, {
      type: 'attribute.update',
      entity: 'order',
      id: 'ord_dtm',
      set: { name: 'D' },
    });
    for (const id of ['cust_no', 'ord_dtm', 'ord_no']) {
      expect(state.attributeAtStart(order, id), id).toEqual(
        attributeFacts(expected, 'order', id),
      );
    }
  });

  test('the editor begins a sub-command before each handler, once for a single command', async () => {
    const begin = vi.spyOn(Working.prototype, 'beginSubCommand');
    try {
      const editor = createEditor(await exampleModel());
      succeeded(
        editor.execute({
          type: 'entity.update',
          id: 'order',
          set: { note: 'n' },
        }),
      );
      expect(begin).toHaveBeenCalledTimes(1);
      begin.mockClear();
      succeeded(
        editor.execute({
          type: 'batch',
          commands: [
            { type: 'entity.update', id: 'order', set: { note: 'a' } },
            { type: 'entity.update', id: 'order', set: { note: 'b' } },
            { type: 'entity.update', id: 'order', set: { note: 'c' } },
          ],
        }),
      );
      expect(begin).toHaveBeenCalledTimes(3);
    } finally {
      begin.mockRestore();
    }
  });
});
