import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import { serializeModel } from '../model/serialize.js';
import type { Model, ReadonlyModel } from '../model/types.js';
import {
  adapterFiles,
  EMPTY_MANIFEST,
  handModel,
  succeeded,
} from '../testing/editing.js';
import {
  attr,
  chainModel,
  diamondModel,
  entity,
  from,
  pc,
  rel,
  sub,
} from '../testing/link-models.js';
import { broken, entityOf, scenario, step } from '../testing/link-scenario.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import { writeChanges } from './write-changes.js';

/** The model `commands` make from `model`, each accepted. */
function made(model: Model, ...commands: unknown[]): Model {
  const editor = createEditor(model);
  for (const command of commands) succeeded(editor.execute(command));
  return editor.model as Model;
}

const batch = (...commands: unknown[]) => ({ type: 'batch', commands });

const edit = (
  entityId: string,
  id: string,
  extra: Record<string, unknown>,
) => ({ type: 'attribute.update', entity: entityId, id, ...extra });

const pkOf = (entityId: string, attributes: string[]) => ({
  type: 'key.update',
  entity: entityId,
  id: 'pk',
  set: { attributes },
});

/** The chain of spec section 6, its migrations made by the relationship commands. */
const chain = (): Model => {
  const bare = chainModel();
  return made(
    handModel({ entities: bare.entities }),
    ...bare.relationships.map((item) => ({
      type: 'relationship.create',
      ...item.data,
    })),
  );
};

/** The chain with `a.x`, before the key of `a` takes it. */
const chainWithX = (): Model =>
  made(chain(), { type: 'attribute.create', entity: 'a', id: 'x', name: 'x' });

/** The chain with `a.x` in the primary key of `a`, and so in `b`, `c`, `d`. */
const chainKeyed = (): Model => made(chainWithX(), pkOf('a', ['id', 'x']));

const xOf = (model: ReadonlyModel, entityId: string) =>
  entityOf(model, entityId).attributes.find((a) => a.id === 'x');

/** Saves `start`, runs `command` on it and saves again: what was written and removed. */
async function saves(start: Model, command: unknown) {
  const fs = recordingFileSystem({
    'model.yaml': EMPTY_MANIFEST,
    ...Object.fromEntries(
      serializeModel(start).map((one) => [one.file, one.text]),
    ),
  });
  const model = (await loadModel(fs, '')).model as Model;
  const before = await adapterFiles(fs);
  const editor = createEditor(model);
  succeeded(editor.execute(command));
  const middle = editor.model;
  const changes = await writeChanges(fs, model, middle);
  return { editor, fs, model, middle, changes, before };
}

describe('전파와 실행 취소', () => {
  test('the chain: x in the key of a comes to b and c in their keys and to d outside any; four entity files; undo and redo', async () => {
    const start = chainWithX();
    const { result, editor } = scenario(start, pkOf('a', ['id', 'x']));
    expect(succeeded(result).issues).toEqual([]);
    const end = editor.model;
    for (const id of ['b', 'c']) {
      expect(entityOf(end, id).keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['id', 'x'] },
      ]);
    }
    expect(xOf(end, 'd')).toEqual(
      attr('x', {
        type: undefined,
        nullable: false,
        migratedFrom: [from('b_d', 'x')],
      }),
    );
    expect('keys' in entityOf(end, 'd')).toBe(false);

    const saved = await saves(start, pkOf('a', ['id', 'x']));
    expect(saved.changes).toEqual({
      written: [
        'entities/a.yaml',
        'entities/b.yaml',
        'entities/c.yaml',
        'entities/d.yaml',
      ],
      removed: [],
    });
    succeeded(saved.editor.undo());
    expect(saved.editor.model).toBe(saved.model);
    await writeChanges(saved.fs, saved.middle, saved.editor.model);
    expect(await adapterFiles(saved.fs)).toEqual(saved.before);
    succeeded(saved.editor.redo());
    expect(saved.editor.model).toBe(saved.middle);
  });

  test('from there, one by one: the name, type, physical name and types of a.x reach b.x, c.x and d.x', () => {
    const changes: [Record<string, unknown>, Record<string, unknown>][] = [
      [{ set: { name: '엑스' } }, { name: '엑스' }],
      [
        { set: { type: { base: 'decimal', precision: 10 } } },
        { type: { base: 'decimal', precision: 10 } },
      ],
      [{ set: { physical: { name: 'X' } } }, { physical: { name: 'X' } }],
      [
        { set: { physical: { types: { postgresql: 'numeric(10)' } } } },
        { physical: { types: { postgresql: 'numeric(10)' } } },
      ],
    ];
    for (const [change, value] of changes) {
      const { editor, result } = scenario(chainKeyed(), edit('a', 'x', change));
      expect(succeeded(result).issues).toEqual([]);
      for (const id of ['b', 'c', 'd']) {
        expect(xOf(editor.model, id)).toMatchObject(value);
      }
    }
  });

  test('a.x’s type unset: b.x, c.x, d.x have neither type nor domain', () => {
    const typed = made(
      chainKeyed(),
      edit('a', 'x', { set: { type: { base: 'integer' } } }),
    );
    expect(xOf(typed, 'd')!.type).toEqual({ base: 'integer' });
    const { editor, result } = scenario(
      typed,
      edit('a', 'x', { unset: ['type'] }),
    );
    expect(succeeded(result).issues).toEqual([]);
    for (const id of ['b', 'c', 'd']) {
      const x = xOf(editor.model, id)!;
      expect('type' in x).toBe(false);
      expect('domain' in x).toBe(false);
    }
  });

  test('b.x’s type or scope is refused; its definition is accepted and c.x stays', () => {
    for (const set of [{ type: { base: 'decimal' } }, { scope: 'logical' }]) {
      expect(scenario(chainKeyed(), edit('b', 'x', { set })).result).toEqual({
        ok: false,
        code: 'validation',
        message: broken(
          'attribute "x" of entity "b" is migrated: its type follows the parent attribute and its scope follows its relationship',
        ),
        issues: [],
      });
    }
    const start = chainKeyed();
    const { editor, result } = scenario(
      start,
      edit('b', 'x', { set: { definition: '엑스.' } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.entities[2]).toBe(start.entities[2]);
  });

  test('a type given in another key order: b, c and d stay the same objects; only entities/a.yaml is written', async () => {
    const start = made(
      chainKeyed(),
      edit('a', 'x', { set: { type: { base: 'decimal', precision: 10 } } }),
    );
    const command = batch(
      { type: 'entity.update', id: 'a', set: { definition: '에이.' } },
      edit('a', 'x', { set: { type: { precision: 10, base: 'decimal' } } }),
    );
    const { editor, result } = scenario(start, command);
    expect(succeeded(result).issues).toEqual([]);
    for (const p of [1, 2, 3]) {
      expect(editor.model.entities[p]).toBe(start.entities[p]);
    }
    const saved = await saves(start, command);
    expect(saved.changes).toEqual({
      written: ['entities/a.yaml'],
      removed: [],
    });
  });

  test('the key of a back to [id]: x goes from b, c and d', () => {
    const { editor, result } = scenario(chainKeyed(), pkOf('a', ['id']));
    expect(succeeded(result).issues).toEqual([]);
    for (const id of ['b', 'c', 'd']) {
      expect(xOf(editor.model, id)).toBeUndefined();
    }
    expect(entityOf(editor.model, 'c').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['id'] },
    ]);
  });

  test('paths of other lengths: a → c (rolename r1) and a → b → e → c (rolename r2), c → d; a.id’s type reaches both targets of d', () => {
    const link = (
      id: string,
      parent: string,
      child: string,
      extra: Record<string, unknown> = {},
    ) => ({
      type: 'relationship.create',
      id,
      kind: 'identifying',
      parent,
      child,
      ...extra,
    });
    const start = made(
      handModel({
        entities: [
          entity('a', ['id'], [['pk', 'primary', ['id']]]),
          ...['b', 'c', 'd', 'e'].map((id) => entity(id, [])),
        ],
      }),
      link('a_c', 'a', 'c', { rolenames: { id: { name: 'r1' } } }),
      link('a_b', 'a', 'b'),
      link('b_e', 'b', 'e'),
      link('e_c', 'e', 'c', { rolenames: { id: { name: 'r2' } } }),
      link('c_d', 'c', 'd'),
    );
    expect(entityOf(start, 'd').attributes.map((a) => a.id)).toEqual([
      'r1',
      'r2',
    ]);
    const { editor, result } = scenario(
      start,
      edit('a', 'id', { set: { type: { base: 'string', length: 9 } } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    for (const target of entityOf(editor.model, 'd').attributes) {
      expect(target.type).toEqual({ base: 'string', length: 9 });
    }
  });

  test('two orders: the key of p to [new_id] and attribute.create of new_id, either way, end with the same c', () => {
    const start = made(pc(), {
      type: 'relationship.create',
      id: 'r',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
    });
    const key = pkOf('p', ['new_id']);
    const create = {
      type: 'attribute.create',
      entity: 'p',
      id: 'new_id',
      name: 'new_id',
    };
    const one = scenario(start, batch(key, create));
    const two = scenario(start, batch(create, key));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(succeeded(two.result).issues).toEqual([]);
    const c = entityOf(one.editor.model, 'c');
    expect(c).toEqual(entityOf(two.editor.model, 'c'));
    expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'new_id']);
  });

  test('the diamond: x in the key of p makes one c.x, sources a then z, no scope; the same twice, byte for byte; with a physical too, scope physical', async () => {
    const command = batch(
      { type: 'attribute.create', entity: 'p', id: 'x', name: 'x' },
      pkOf('p', ['id', 'x']),
    );
    const { editor, result } = scenario(diamondModel(), command);
    expect(succeeded(result).issues).toEqual([]);
    const x = entityOf(editor.model, 'c').attributes.filter(
      (a) => a.id === 'x',
    );
    expect(x).toHaveLength(1);
    expect(x[0]!.migratedFrom).toEqual([from('a', 'x'), from('z', 'x')]);
    expect('scope' in x[0]!).toBe(false);
    const once = await saves(diamondModel(), command);
    const twice = await saves(diamondModel(), command);
    expect(await adapterFiles(once.fs)).toEqual(await adapterFiles(twice.fs));

    const physical = diamondModel();
    const a = physical.relationships[0]!;
    physical.relationships[0] = {
      ...a,
      data: { ...a.data, scope: 'physical' },
    };
    const both = scenario(physical, command);
    expect(succeeded(both.result).issues).toEqual([]);
    expect(xOf(both.editor.model, 'c')!.scope).toBe('physical');
  });

  test('a link that can be synced partway: b.ak to [x] and the key of a to [id, x]; c loses old and gets x', () => {
    const start = made(
      handModel({
        entities: [
          entity('a', ['id', 'x'], [['pk', 'primary', ['id']]]),
          entity('b', ['old'], [['ak', 'alternate', ['old']]]),
          entity('c', []),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'a_b',
        kind: 'identifying',
        parent: 'a',
        child: 'b',
      },
      {
        type: 'relationship.create',
        id: 'b_c',
        kind: 'non-identifying',
        parent: 'b',
        child: 'c',
        parentKey: 'ak',
      },
    );
    expect(entityOf(start, 'c').attributes.map((one) => one.id)).toEqual([
      'old',
    ]);
    const { editor, result } = scenario(
      start,
      batch(
        {
          type: 'key.update',
          entity: 'b',
          id: 'ak',
          set: { attributes: ['x'] },
        },
        pkOf('a', ['id', 'x']),
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes.map((one) => one.id)).toEqual(
      ['x'],
    );
  });
});

describe('전파와 실행 취소: 덧붙인 사례', () => {
  test('a rolenamed key attribute renamed reaches the entity below it', () => {
    // b.bx is a rolename of a.x, in the key of b; b → c takes it.
    const start = made(
      handModel({
        entities: [
          entity('a', ['x'], [['pk', 'primary', ['x']]]),
          entity('b', []),
          entity('c', []),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'a_b',
        kind: 'identifying',
        parent: 'a',
        child: 'b',
        rolenames: { x: { name: 'bx' } },
      },
      {
        type: 'relationship.create',
        id: 'b_c',
        kind: 'non-identifying',
        parent: 'b',
        child: 'c',
      },
    );
    const { editor, result } = scenario(
      start,
      edit('b', 'bx', { set: { name: '비엑스' } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes[0]!.name).toBe('비엑스');
  });

  test('a scope left on a migrated attribute goes when its entity’s scope is set (entity.update marks it)', () => {
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]], { scope: 'logical' }),
        entity(
          'c',
          [
            attr('id', {
              nullable: false,
              scope: 'logical',
              migratedFrom: [from('r', 'id')],
            }),
          ],
          [],
          { scope: 'both' },
        ),
      ],
      relationships: [
        rel('r', 'non-identifying', 'p', 'c', { scope: 'logical' }),
      ],
    });
    const { editor, result } = scenario(start, {
      type: 'entity.update',
      id: 'c',
      set: { scope: 'logical' },
    });
    expect(succeeded(result).issues).toEqual([]);
    expect('scope' in entityOf(editor.model, 'c').attributes[0]!).toBe(false);
  });

  test('a subtype with members: null in the model does not stop a key.update elsewhere', () => {
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('e', ['a', 'b'], [['pk', 'primary', ['a']]]),
      ],
      subtypes: [sub('s', 'p', [])],
    });
    (start.subtypes[0]!.data as unknown as { members: null }).members = null;
    const editor = createEditor(start);
    const done = editor.execute(pkOf('e', ['a', 'b']));
    expect(done.ok).toBe(true);
    expect(entityOf(editor.model, 'e').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['a', 'b'] },
    ]);
  });

  test('a stale index in one batch: a child attribute edited, the parent key widened, the new target moved and the old one edited, as one at a time', () => {
    const start = made(pc(), {
      type: 'relationship.create',
      id: 'r',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
    });
    const commands = [
      edit('c', 'seq', { set: { definition: '순번.' } }),
      pkOf('p', ['id', 'nm']),
      { type: 'attribute.move', entity: 'c', id: 'nm', before: 'seq' },
      edit('c', 'id', { set: { definition: '번호.' } }),
    ];
    const together = scenario(start, batch(...commands));
    expect(succeeded(together.result).issues).toEqual([]);
    const editor = createEditor(start);
    for (const command of commands) step(editor, command);
    expect(together.editor.model.entities).toEqual(editor.model.entities);
    expect(entityOf(editor.model, 'c').attributes.map((a) => a.id)).toEqual([
      'nm',
      'seq',
      'id',
    ]);
  });
});

describe('전파와 실행 취소: 단계 7 리뷰', () => {
  /** PC with the non-identifying `r` made by command: `c.id` from `p.id`. */
  const withR = (): Model =>
    made(pc(), {
      type: 'relationship.create',
      id: 'r',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
    });

  const cId = (model: ReadonlyModel) =>
    entityOf(model, 'c').attributes.find((a) => a.id === 'id')!;

  test('a key attribute changed twice in one batch: the second change still reaches the child (name)', () => {
    // The first sub-command owns p.id; the second must compare against a copy, not the owned record.
    const { editor, result } = scenario(
      withR(),
      batch(
        edit('p', 'id', { set: { note: 'x' } }),
        edit('p', 'id', { set: { name: 'pid' } }),
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model).name).toBe('pid');
  });

  test('a key attribute changed twice in one batch: the second change still reaches the child (type)', () => {
    const { editor, result } = scenario(
      withR(),
      batch(
        edit('p', 'id', { set: { note: 'x' } }),
        edit('p', 'id', { set: { type: { base: 'string', length: 10 } } }),
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model).type).toEqual({ base: 'string', length: 10 });
  });

  test('entity.update that unsets the scope of the child marks it: its migrated attribute takes the scope of the link', () => {
    const start = made(
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]], {
            scope: 'physical',
          }),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'r',
        kind: 'non-identifying',
        parent: 'p',
        child: 'c',
        scope: 'physical',
      },
    );
    // The child is physical: its attribute inherits, no scope written.
    expect('scope' in cId(start)).toBe(false);
    const { editor, result } = scenario(start, {
      type: 'entity.update',
      id: 'c',
      unset: ['scope'],
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model).scope).toBe('physical');
  });

  test('key.update that changes only kinds swaps the primary key: the child follows', () => {
    const start = made(
      handModel({
        entities: [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['pk', 'primary', ['id']],
              ['k', 'alternate', ['nm']],
            ],
          ),
          entity('c', ['seq']),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'r',
        kind: 'non-identifying',
        parent: 'p',
        child: 'c',
      },
    );
    expect(entityOf(start, 'c').attributes.map((a) => a.id)).toEqual([
      'seq',
      'id',
    ]);
    const { editor, result } = scenario(
      start,
      batch(
        {
          type: 'key.update',
          entity: 'p',
          id: 'pk',
          set: { kind: 'alternate' },
        },
        { type: 'key.update', entity: 'p', id: 'k', set: { kind: 'primary' } },
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes.map((a) => a.id)).toEqual([
      'seq',
      'nm',
    ]);
  });
});
