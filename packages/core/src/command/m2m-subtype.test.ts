import { describe, expect, test, vi } from 'vitest';
import { createMemoryFileSystem } from '../fs/memory.js';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Model, SubtypeData } from '../model/types.js';
import { handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, rel, sub } from '../testing/link-models.js';
import {
  entityOf,
  relationshipOf,
  scenario,
  step,
} from '../testing/link-scenario.js';
import { serializeItem } from '../model/serialize-item.js';
import { relationshipId } from './ids.js';
import { rolenameNeeds } from './sync/needs.js';
import { writeChanges } from './write-changes.js';
import { createEditor } from './editor.js';

// The one id function of relationships, watched: the handler and
// rolenameNeeds must call this very function (plan 5.2, decision 7).
vi.mock('./ids.js', async (original) => {
  const actual = await original<typeof import('./ids.js')>();
  return { ...actual, relationshipId: vi.fn(actual.relationshipId) };
});

const ab = () => handModel({ entities: [entity('a', []), entity('b', [])] });

/** AC-10: `s` (`id`, `kind_cd`, PK `[id]`) and `m1`, `m2`, `m3` without attributes. */
const supertypeModel = (more: Partial<Model> = {}): Model =>
  handModel({
    entities: [
      entity('s', ['id', 'kind_cd'], [['pk', 'primary', ['id']]]),
      entity('m1', []),
      entity('m2', []),
      entity('m3', []),
    ],
    ...more,
  });

const subtypeCreate = (extra: Record<string, unknown> = {}) => ({
  type: 'subtype.create',
  supertype: 's',
  discriminator: 'kind_cd',
  members: [
    { entity: 'm1', discriminatorValue: 'A' },
    { entity: 'm2', discriminatorValue: 'B' },
  ],
  ...extra,
});

/** The subtype `id` of `model`. */
const subtypeOf = (
  model: { subtypes: readonly { data: unknown }[] },
  id: string,
) =>
  model.subtypes.find((item) => (item.data as SubtypeData).id === id)?.data as
    SubtypeData | undefined;

/** The migrated `id` a member `member` gives an entity, and its primary key. */
const memberTarget = (member: string) => ({
  attributes: [
    attr('id', { nullable: false, migratedFrom: [from(member, 'id')] }),
  ],
  keys: [{ id: 'pk', kind: 'primary', attributes: ['id'] }],
});

const create = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  kind: 'non-identifying',
  parent: 'a',
  child: 'b',
  ...extra,
});

describe('다대다와 서브타입', () => {
  test('many-to-many stores the relationship only: both entities stay, the file is relationships/a_b.yaml', () => {
    const start = ab();
    const { editor, result } = scenario(
      start,
      create({ kind: 'many-to-many' }),
    );
    expect(succeeded(result)).toMatchObject({ id: 'a_b', issues: [] });
    expect(editor.model.entities[0]).toBe(start.entities[0]);
    expect(editor.model.entities[1]).toBe(start.entities[1]);
    expect(editor.model.relationships[0]).toEqual({
      file: 'relationships/a_b.yaml',
      data: { id: 'a_b', kind: 'many-to-many', parent: 'a', child: 'b' },
    });
  });

  test('many-to-many migrates nothing, though its parent has a primary key', () => {
    const start = handModel({
      entities: [
        entity('a', ['id'], [['pk', 'primary', ['id']]]),
        entity('b', []),
      ],
    });
    const { editor, result } = scenario(
      start,
      create({ kind: 'many-to-many' }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.entities[1]).toBe(start.entities[1]);
  });

  test('resolvedBy is stored only: an unknown entity is the R02 of the end, made later in the batch it is fine', () => {
    const m2m = create({ kind: 'many-to-many', resolvedBy: 'nope' });
    const { result } = scenario(ab(), m2m);
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: relationships/a_b.yaml: unknown resolvedBy entity "nope"',
      issues: [
        {
          rule: 'R02',
          severity: 'error',
          file: 'relationships/a_b.yaml',
          path: '/resolvedBy',
          message: 'unknown resolvedBy entity "nope"',
        },
      ],
    });
    const later = scenario(ab(), {
      type: 'batch',
      commands: [m2m, { type: 'entity.create', id: 'nope', name: 'Nope' }],
    });
    expect(succeeded(later.result).issues).toEqual([]);
    expect(relationshipOf(later.editor.model, 'a_b')!.resolvedBy).toBe('nope');
  });
  test('subtype.create: the ids s_type, s_m1, s_m2; each member gets id and the primary key [id]; the file holds what was given only', () => {
    const { editor, result } = scenario(supertypeModel(), subtypeCreate());
    expect(succeeded(result)).toMatchObject({ id: 's_type', issues: [] });
    const item = editor.model.subtypes[0]!;
    expect(item.file).toBe('subtypes/s_type.yaml');
    expect(item.data).toEqual({
      id: 's_type',
      supertype: 's',
      discriminator: 'kind_cd',
      members: [
        { id: 's_m1', entity: 'm1', discriminatorValue: 'A' },
        { id: 's_m2', entity: 'm2', discriminatorValue: 'B' },
      ],
    });
    expect(Object.keys(item.data)).toEqual([
      'id',
      'supertype',
      'discriminator',
      'members',
    ]);
    const written = serializeItem(item.file, item.data, 'subtype');
    expect(written).toBe(
      'id: s_type\nsupertype: s\ndiscriminator: kind_cd\nmembers:\n  - id: s_m1\n    entity: m1\n    discriminatorValue: A\n  - id: s_m2\n    entity: m2\n    discriminatorValue: B\n',
    );
    for (const [id, member] of [
      ['m1', 's_m1'],
      ['m2', 's_m2'],
    ] as const) {
      expect(entityOf(editor.model, id)).toMatchObject(memberTarget(member));
    }
    expect(entityOf(editor.model, 'm3').attributes).toEqual([]);
  });

  test('subtype.addMember with before: s_m1, s_m3, s_m2; it gives the new member id', () => {
    const editor = scenario(supertypeModel(), subtypeCreate()).editor;
    const { result } = step(editor, {
      type: 'subtype.addMember',
      subtype: 's_type',
      entity: 'm3',
      before: 's_m2',
    });
    expect(succeeded(result)).toMatchObject({ id: 's_m3', issues: [] });
    expect(subtypeOf(editor.model, 's_type')!.members.map((m) => m.id)).toEqual(
      ['s_m1', 's_m3', 's_m2'],
    );
    expect(entityOf(editor.model, 'm3')).toMatchObject(memberTarget('s_m3'));
    const end = step(editor, {
      type: 'subtype.addMember',
      subtype: 's_type',
      entity: 's',
      id: 'self',
    });
    expect(end.result).toMatchObject({ ok: false, code: 'validation' });
  });

  test('subtype.updateMember puts in and takes out discriminatorValue; subtype.update sets completeness and exclusivity', () => {
    const editor = scenario(supertypeModel(), subtypeCreate()).editor;
    const start = editor.model;
    succeeded(
      step(editor, {
        type: 'subtype.updateMember',
        subtype: 's_type',
        id: 's_m1',
        set: { discriminatorValue: 7 },
      }).result,
    );
    expect(subtypeOf(editor.model, 's_type')!.members[0]).toEqual({
      id: 's_m1',
      entity: 'm1',
      discriminatorValue: 7,
    });
    expect(editor.model.entities[1]).toBe(start.entities[1]);
    succeeded(
      step(editor, {
        type: 'subtype.updateMember',
        subtype: 's_type',
        id: 's_m2',
        unset: ['discriminatorValue'],
      }).result,
    );
    expect(subtypeOf(editor.model, 's_type')!.members[1]).toEqual({
      id: 's_m2',
      entity: 'm2',
    });
    succeeded(
      step(editor, {
        type: 'subtype.update',
        id: 's_type',
        set: { completeness: 'complete', exclusivity: 'inclusive' },
        unset: ['discriminator'],
      }).result,
    );
    expect(subtypeOf(editor.model, 's_type')).toEqual({
      id: 's_type',
      supertype: 's',
      completeness: 'complete',
      exclusivity: 'inclusive',
      members: [
        { id: 's_m1', entity: 'm1', discriminatorValue: 7 },
        { id: 's_m2', entity: 'm2' },
      ],
    });
  });

  test('subtype.update: an unknown discriminator is the R02 of the end', () => {
    const editor = scenario(supertypeModel(), subtypeCreate()).editor;
    const { result } = step(editor, {
      type: 'subtype.update',
      id: 's_type',
      set: { discriminator: 'nope' },
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: subtypes/s_type.yaml: supertype "s" has no attribute "nope"',
      issues: [
        {
          rule: 'R02',
          severity: 'error',
          file: 'subtypes/s_type.yaml',
          path: '/discriminator',
          message: 'supertype "s" has no attribute "nope"',
        },
      ],
    });
  });

  test('subtype.delete takes id and the keys out of the three member entities', () => {
    const editor = scenario(supertypeModel(), subtypeCreate()).editor;
    succeeded(
      step(editor, {
        type: 'subtype.addMember',
        subtype: 's_type',
        entity: 'm3',
      }).result,
    );
    const { result } = step(editor, { type: 'subtype.delete', id: 's_type' });
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.subtypes).toEqual([]);
    for (const id of ['m1', 'm2', 'm3']) {
      expect(entityOf(editor.model, id)).toEqual({
        id,
        name: id,
        attributes: [],
      });
    }
  });

  test('a member whose entity is the supertype is refused by the end check (R04 found 0)', () => {
    const { result } = scenario(
      supertypeModel(),
      subtypeCreate({ members: [{ entity: 's' }] }),
    );
    expect(result).toMatchObject({
      ok: false,
      code: 'validation',
      issues: [
        {
          rule: 'R04',
          file: 'subtypes/s_type.yaml',
          path: '/members/0',
          message:
            '"s_s": s.id must migrate to exactly one attribute of "s" (found 0)',
        },
      ],
    });
  });

  test('the scope of a subtype is its members’: set, the migrated attributes get it; unset, it goes', () => {
    const editor = scenario(supertypeModel(), subtypeCreate()).editor;
    const before = editor.model;
    succeeded(
      step(editor, {
        type: 'subtype.update',
        id: 's_type',
        set: { scope: 'physical' },
      }).result,
    );
    for (const id of ['m1', 'm2']) {
      expect(entityOf(editor.model, id).attributes[0]!.scope).toBe('physical');
    }
    expect(editor.model.entities[3]).toBe(before.entities[3]);
    succeeded(
      step(editor, {
        type: 'subtype.update',
        id: 's_type',
        unset: ['scope'],
      }).result,
    );
    for (const id of ['m1', 'm2']) {
      expect('scope' in entityOf(editor.model, id).attributes[0]!).toBe(false);
    }
  });
});

describe('ID와 경로', () => {
  test('a relationship id con is refused for reason 2; a second a → b without a name is a_b_2', () => {
    const { result } = scenario(
      ab(),
      create({ kind: 'many-to-many', id: 'con' }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'id-taken',
      message:
        'relationship id "con" cannot be used: it is a reserved file name on Windows',
      issues: [],
    });
    const twice = scenario(ab(), {
      type: 'batch',
      commands: [
        create({ kind: 'many-to-many' }),
        create({ kind: 'many-to-many' }),
      ],
    });
    expect(succeeded(twice.result).ids).toEqual(['a_b', 'a_b_2']);
    expect(twice.editor.model.relationships[1]!.file).toBe(
      'relationships/a_b_2.yaml',
    );
  });

  test('a given id taken by a relationship or a member is refused; a reserved relationships/a_b.yaml moves the id on', () => {
    const model = handModel({
      entities: [
        entity('a', []),
        entity('b', []),
        entity('s', ['k'], [['pk', 'primary', ['k']]]),
        entity('t', []),
      ],
      relationships: [rel('r', 'many-to-many', 'a', 'b')],
      subtypes: [
        {
          file: 'subtypes/st.yaml',
          data: {
            id: 'st',
            supertype: 's',
            members: [{ id: 'm', entity: 't' }],
          },
        },
      ],
    });
    for (const id of ['r', 'm']) {
      expect(
        scenario(model, create({ kind: 'many-to-many', id })).result,
      ).toEqual({
        ok: false,
        code: 'id-taken',
        message: `relationship id "${id}" is already used`,
        issues: [],
      });
    }
    const reserved = scenario(ab(), create({ kind: 'many-to-many' }), {
      reservedFiles: ['relationships/a_b.yaml'],
    });
    expect(succeeded(reserved.result).id).toBe('a_b_2');
  });

  test('relationship.create without an id calls the one id function of relationships, and takes what it gives', () => {
    const watched = vi.mocked(relationshipId);
    watched.mockClear();
    const { result } = scenario(
      ab(),
      create({ kind: 'many-to-many', name: 'Owns' }),
    );
    expect(watched).toHaveBeenCalledTimes(1);
    const given = watched.mock.results[0]!.value as { ok: true; id: string };
    expect(succeeded(result).id).toBe(given.id);
    expect(given.id).toBe('owns');
    watched.mockClear();
    rolenameNeeds(ab(), { parent: 'a', child: 'b', kind: 'non-identifying' });
    expect(watched).toHaveBeenCalledTimes(1);
  });

  test('a model the commands made loads back with no issue and serializes the same', async () => {
    const files = {
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
    };
    const fs = createMemoryFileSystem(files);
    const start = (await loadModel(fs, '')).model;
    const { editor, result } = scenario(start, {
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 'a', name: 'A' },
        {
          type: 'attribute.create',
          entity: 'a',
          id: 'id',
          name: 'ID',
          dataType: { base: 'integer' },
        },
        {
          type: 'key.create',
          entity: 'a',
          kind: 'primary',
          attributes: ['id'],
        },
        { type: 'entity.create', id: 'b', name: 'B' },
        create({ kind: 'identifying', cardinality: { child: 'one-or-more' } }),
        create({ kind: 'many-to-many', id: 'ab_m2m' }),
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    await writeChanges(fs, start, editor.model);
    const loaded = await loadModel(fs, '');
    expect(loaded.issues).toEqual([]);
    expect(serializeModel(loaded.model)).toEqual(serializeModel(editor.model));
  });
  test('member ids: a relationship s_m1 moves the made one to s_m1_2 and refuses it given; a given id is seen before the made ones', () => {
    const taken = () =>
      supertypeModel({
        relationships: [rel('s_m1', 'many-to-many', 'm2', 'm3')],
      });
    const made = scenario(taken(), subtypeCreate());
    expect(succeeded(made.result).issues).toEqual([]);
    expect(
      subtypeOf(made.editor.model, 's_type')!.members.map((m) => m.id),
    ).toEqual(['s_m1_2', 's_m2']);
    expect(
      scenario(
        taken(),
        subtypeCreate({ members: [{ entity: 'm1', id: 's_m1' }] }),
      ).result,
    ).toEqual({
      ok: false,
      code: 'id-taken',
      message: 'member id "s_m1" is already used',
      issues: [],
    });
    const later = scenario(
      supertypeModel(),
      subtypeCreate({
        members: [{ entity: 'm1' }, { entity: 'm2', id: 's_m1' }],
      }),
    );
    expect(succeeded(later.result).issues).toEqual([]);
    expect(
      subtypeOf(later.editor.model, 's_type')!.members.map((m) => m.id),
    ).toEqual(['s_m1_2', 's_m1']);
    expect(
      scenario(
        supertypeModel(),
        subtypeCreate({
          members: [
            { entity: 'm1', id: 'x' },
            { entity: 'm2', id: 'x' },
          ],
        }),
      ).result,
    ).toEqual({
      ok: false,
      code: 'id-taken',
      message: 'member id "x" is already used',
      issues: [],
    });
  });

  test('a subtype id: its own namespace and the file rules; a member id is in the namespace of relationships', () => {
    const model = () =>
      supertypeModel({
        relationships: [rel('s_type', 'many-to-many', 'm2', 'm3')],
        subtypes: [sub('t', 's', [['t_m3', 'm3']])],
      });
    const made = scenario(model(), subtypeCreate());
    expect(succeeded(made.result).id).toBe('s_type');
    expect(scenario(model(), subtypeCreate({ id: 't' })).result).toMatchObject({
      ok: false,
      code: 'id-taken',
      message: 'subtype id "t" is already used',
    });
    expect(
      scenario(supertypeModel(), subtypeCreate({ id: 'con' })).result,
    ).toMatchObject({
      ok: false,
      code: 'id-taken',
      message:
        'subtype id "con" cannot be used: it is a reserved file name on Windows',
    });
    const reserved = scenario(supertypeModel(), subtypeCreate(), {
      reservedFiles: ['subtypes/s_type.yaml'],
    });
    expect(succeeded(reserved.result).id).toBe('s_type_2');
    expect(reserved.editor.model.subtypes[0]!.file).toBe(
      'subtypes/s_type_2.yaml',
    );
    expect(
      scenario(model(), {
        type: 'subtype.addMember',
        subtype: 't',
        entity: 'm1',
        id: 's_type',
      }).result,
    ).toMatchObject({
      ok: false,
      code: 'id-taken',
      message: 'member id "s_type" is already used',
    });
  });

  test('a model the subtype commands made loads back with no issue and serializes the same', async () => {
    const fs = createMemoryFileSystem({
      'model.yaml': 'formatVersion: "0.1"\nid: m\nname: M\n',
    });
    const start = (await loadModel(fs, '')).model;
    const { editor, result } = scenario(start, {
      type: 'batch',
      commands: [
        { type: 'entity.create', id: 's', name: 'S' },
        {
          type: 'attribute.create',
          entity: 's',
          id: 'id',
          name: 'ID',
          dataType: { base: 'integer' },
        },
        {
          type: 'key.create',
          entity: 's',
          kind: 'primary',
          attributes: ['id'],
        },
        { type: 'entity.create', id: 'm1', name: 'M1' },
        { type: 'entity.create', id: 'm2', name: 'M2' },
        {
          type: 'subtype.create',
          supertype: 's',
          members: [{ entity: 'm1', discriminatorValue: true }],
          exclusivity: 'inclusive',
          scope: 'logical',
        },
        {
          type: 'subtype.addMember',
          subtype: 's_type',
          entity: 'm2',
          discriminatorValue: 2,
        },
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    await writeChanges(fs, start, editor.model);
    const loaded = await loadModel(fs, '');
    expect(loaded.issues).toEqual([]);
    expect(serializeModel(loaded.model)).toEqual(serializeModel(editor.model));
  });
});

describe('다대다와 서브타입: 단계 6 리뷰', () => {
  const member = (kind: string, extra: Record<string, unknown>) => ({
    type: `subtype.${kind}`,
    subtype: 'st',
    ...extra,
  });

  /** `s` with no primary key, `m.id` from the member `s_m` alone, in m's primary key. */
  const keylessSupertype = () =>
    handModel({
      entities: [
        entity('s', ['id']),
        entity(
          'm',
          [attr('id', { nullable: false, migratedFrom: [from('s_m', 'id')] })],
          [['pk', 'primary', ['id']]],
        ),
      ],
      subtypes: [sub('st', 's', [['s_m', 'm']])],
    });

  test.each([
    ['subtype.removeMember', member('removeMember', { id: 's_m' })],
    ['subtype.delete', { type: 'subtype.delete', id: 'st' }],
  ])(
    'FR-07 (2) accepts %s whose only frozen target is frozen by that member: m ends with no attributes and no keys',
    (_name, command) => {
      const start = keylessSupertype();
      expect(createEditor(start).issues.length).toBeGreaterThan(0);
      const { editor, result } = scenario(start, command);
      expect(succeeded(result).issues).toEqual([]);
      expect(editor.model.subtypes).toEqual([]);
      expect(entityOf(editor.model, 'm')).toEqual({
        id: 'm',
        name: 'm',
        attributes: [],
      });
    },
  );

  test('subtype.delete sees FR-07 (2) on every member, not the first only', () => {
    // m.id comes from qm and from the second member sm; q has no key.
    const model = handModel({
      entities: [
        entity('s', ['id'], [['pk', 'primary', ['id']]]),
        entity(
          'a',
          [attr('id', { nullable: false, migratedFrom: [from('sa', 'id')] })],
          [['pk', 'primary', ['id']]],
        ),
        entity('q', ['id']),
        entity(
          'm',
          [
            attr('id', {
              nullable: false,
              migratedFrom: [from('qm', 'id'), from('sm', 'id')],
            }),
          ],
          [['pk', 'primary', ['id']]],
        ),
      ],
      relationships: [rel('qm', 'non-identifying', 'q', 'm')],
      subtypes: [
        sub('st', 's', [
          ['sa', 'a'],
          ['sm', 'm'],
        ]),
      ],
    });
    const { result } = scenario(model, { type: 'subtype.delete', id: 'st' });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: attribute "id" of entity "m" cannot be changed while relationship "qm" is broken: repair or remove it first',
      issues: [],
    });
  });

  test('member ids made in one subtype.create are distinct: s_m1, then s_m1_2', () => {
    const { editor, result } = scenario(supertypeModel(), {
      type: 'subtype.create',
      supertype: 's',
      members: [{ entity: 'm1' }, { entity: 'm1' }],
    });
    expect(result.ok).toBe(true);
    const members = subtypeOf(editor.model, 's_type')!.members;
    expect(members).toEqual([
      { id: 's_m1', entity: 'm1' },
      { id: 's_m1_2', entity: 'm1' },
    ]);
  });

  test('subtype.create stores exclusivity, definition, scope and ext, and the scope reaches the migrated attributes', () => {
    const { editor, result } = scenario(supertypeModel(), {
      type: 'subtype.create',
      supertype: 's',
      members: [{ entity: 'm1' }],
      exclusivity: 'inclusive',
      definition: 'kinds of s',
      scope: 'physical',
      ext: { tool: { note: 'x' } },
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(subtypeOf(editor.model, 's_type')).toEqual({
      id: 's_type',
      supertype: 's',
      exclusivity: 'inclusive',
      members: [{ id: 's_m1', entity: 'm1' }],
      definition: 'kinds of s',
      scope: 'physical',
      ext: { tool: { note: 'x' } },
    });
    expect(entityOf(editor.model, 'm1').attributes).toEqual([
      attr('id', {
        nullable: false,
        scope: 'physical',
        migratedFrom: [from('s_m1', 'id')],
      }),
    ]);
  });

  /**
   * The reviewer's model: `t.t` from both members, `t.u` from `m2` alone,
   * PK `[t, u]`. The pair (m2, id) has two targets (one R04 found 2), so
   * both are frozen at the start.
   */
  const twoTargets = () =>
    handModel({
      entities: [
        entity('s', ['id'], [['pk', 'primary', ['id']]]),
        entity(
          't',
          [
            attr('t', {
              name: 'id',
              nullable: false,
              migratedFrom: [from('m1', 'id'), from('m2', 'id')],
            }),
            attr('u', {
              name: 'id',
              nullable: false,
              migratedFrom: [from('m2', 'id')],
            }),
          ],
          [['pk', 'primary', ['t', 'u']]],
        ),
      ],
      subtypes: [
        sub('st', 's', [
          ['m1', 't'],
          ['m2', 't'],
        ]),
      ],
    });

  test('subtype.delete sees FR-07 (2) once, on the state with every member gone; one by one, the order decides', () => {
    const start = twoTargets();
    const issues = createEditor(start).issues;
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: 'R04' });
    expect(issues[0]!.message).toContain('(found 2)');

    const whole = scenario(twoTargets(), { type: 'subtype.delete', id: 'st' });
    expect(succeeded(whole.result).issues).toEqual([]);
    expect(entityOf(whole.editor.model, 't')).toEqual({
      id: 't',
      name: 't',
      attributes: [],
    });

    const remove = (id: string) => member('removeMember', { id });
    expect(
      scenario(twoTargets(), {
        type: 'batch',
        commands: [remove('m1'), remove('m2')],
      }).result,
    ).toEqual({
      ok: false,
      code: 'validation',
      message:
        'commands[0]: The command would break the model: attribute "t" of entity "t" cannot be changed while relationship "m2" is broken: repair or remove it first',
      index: 0,
      issues: [],
    });
    const reversed = scenario(twoTargets(), {
      type: 'batch',
      commands: [remove('m2'), remove('m1')],
    });
    expect(succeeded(reversed.result).issues).toEqual([]);
    expect(reversed.editor.model).toEqual(whole.editor.model);
  });

  test('a member into its own supertype is neither named nor counted: the other member alone, with no (and 1 more)', () => {
    const model = handModel({
      entities: [
        entity('s', ['id'], [['pk', 'primary', ['id']]]),
        entity('m', [attr('x', { name: 'id' })]),
      ],
    });
    const { result } = scenario(model, {
      type: 'subtype.create',
      supertype: 's',
      members: [
        { entity: 's', id: 'a' },
        { entity: 'm', id: 'b' },
      ],
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: subtype member "b" cannot migrate "s.id" into entity "m": attribute "x" is already named "id"; rename one of them',
      issues: [
        {
          rule: 'R04',
          severity: 'error',
          file: 'subtypes/s_type.yaml',
          path: '/members/0',
          message:
            '"a": s.id must migrate to exactly one attribute of "s" (found 0)',
        },
        {
          rule: 'R04',
          severity: 'error',
          file: 'subtypes/s_type.yaml',
          path: '/members/1',
          message:
            '"b": s.id must migrate to exactly one attribute of "m" (found 0)',
        },
      ],
    });
  });

  test('a hand-made member target with rolenamed: true passes validation, and resync keeps its name (FR-03 6)', () => {
    const model = () =>
      handModel({
        entities: [
          entity('s', ['id'], [['pk', 'primary', ['id']]]),
          entity(
            'm',
            [
              attr('id', {
                name: 'm id',
                rolenamed: true,
                nullable: false,
                migratedFrom: [from('sm', 'id')],
              }),
            ],
            [['pk', 'primary', ['id']]],
          ),
        ],
        subtypes: [sub('st', 's', [['sm', 'm']])],
      });
    expect(createEditor(model()).issues).toEqual([]);
    const { editor, result } = scenario(
      model(),
      member('updateMember', { id: 'sm', resync: true }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'm').attributes).toEqual([
      attr('id', {
        name: 'm id',
        rolenamed: true,
        nullable: false,
        migratedFrom: [from('sm', 'id')],
      }),
    ]);
  });
});
