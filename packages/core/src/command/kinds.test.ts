import { describe, expect, test } from 'vitest';
import type { Model, ReadonlyModel } from '../model/types.js';
import { exampleModel, handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, pc, rel } from '../testing/link-models.js';
import {
  broken,
  entityOf,
  linkIssues,
  scenario,
} from '../testing/link-scenario.js';
import { createEditor } from './editor.js';

/** The model `commands` make from `model`, each accepted. */
function made(model: Model, ...commands: unknown[]): Model {
  const editor = createEditor(model);
  for (const command of commands) succeeded(editor.execute(command));
  return editor.model as Model;
}

const createR = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  id: 'r',
  kind: 'non-identifying',
  parent: 'p',
  child: 'c',
  ...extra,
});

const update = (id: string, extra: Record<string, unknown>) => ({
  type: 'relationship.update',
  id,
  ...extra,
});

/** PC with the non-identifying `r` made by command (AC-06). */
const withR = (): Model => made(pc(), createR());

const keysOf = (model: ReadonlyModel, id: string) => entityOf(model, id).keys;

describe('전환과 롤네임', () => {
  test('to identifying: c.id keeps its id and place and joins the primary key; back again it leaves it', () => {
    const start = withR();
    const before = entityOf(start, 'c').attributes[1];
    const one = scenario(start, update('r', { set: { kind: 'identifying' } }));
    expect(succeeded(one.result).issues).toEqual([]);
    const c = entityOf(one.editor.model, 'c');
    expect(c.attributes[1]).toEqual(before);
    expect(c.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'id'] },
    ]);
    const two = scenario(
      one.editor.model as Model,
      update('r', { set: { kind: 'non-identifying' } }),
    );
    expect(succeeded(two.result).issues).toEqual([]);
    expect(keysOf(two.editor.model, 'c')).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq'] },
    ]);
  });

  test('the cardinality: zero-or-one takes nullable away, unset gives false back', () => {
    const one = scenario(
      withR(),
      update('r', { set: { cardinality: { parent: 'zero-or-one' } } }),
    );
    expect(succeeded(one.result).issues).toEqual([]);
    expect('nullable' in entityOf(one.editor.model, 'c').attributes[1]!).toBe(
      false,
    );
    const two = scenario(
      one.editor.model as Model,
      update('r', { unset: ['cardinality'] }),
    );
    expect(succeeded(two.result).issues).toEqual([]);
    expect(entityOf(two.editor.model, 'c').attributes[1]!.nullable).toBe(false);
  });

  test('set.verbPhrase alone leaves the item of c as it was', () => {
    const start = withR();
    const { editor, result } = scenario(
      start,
      update('r', { set: { verbPhrase: { parentToChild: '맡는다' } } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.entities[1]).toBe(start.entities[1]);
  });

  test('rolenames keep the id of c.id and give it the name; clearRolenames gives the name of p.id back', () => {
    const one = scenario(
      withR(),
      update('r', { rolenames: { id: { name: '담당' } } }),
    );
    expect(succeeded(one.result).issues).toEqual([]);
    expect(entityOf(one.editor.model, 'c').attributes[1]).toEqual({
      id: 'id',
      name: '담당',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'id')],
      rolenamed: true,
    });
    const two = scenario(
      one.editor.model as Model,
      update('r', { clearRolenames: ['id'] }),
    );
    expect(succeeded(two.result).issues).toEqual([]);
    expect(entityOf(two.editor.model, 'c').attributes[1]).toEqual(
      entityOf(withR(), 'c').attributes[1],
    );
  });

  test('a rolename and its clearing for one pair in one command: the rolename stays (appendix A)', () => {
    const { editor, result } = scenario(
      withR(),
      update('r', {
        clearRolenames: ['id'],
        rolenames: { id: { name: '담당' } },
      }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes[1]).toMatchObject({
      name: '담당',
      rolenamed: true,
    });
  });

  test('a rolename for nm, which r does not migrate, is not-found', () => {
    const { result } = scenario(
      withR(),
      update('r', { rolenames: { nm: { name: 'x' } } }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'not-found',
      message: 'attribute "nm" is not in the key that "r" migrates',
      issues: [],
    });
  });

  test('parentKey to the alternate key [nm]: c.id goes and c.nm comes', () => {
    const start = made(withR(), {
      type: 'key.create',
      entity: 'p',
      id: 'ak',
      kind: 'alternate',
      attributes: ['nm'],
    });
    const { editor, result } = scenario(
      start,
      update('r', { set: { parentKey: 'ak' } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes).toEqual([
      attr('seq'),
      {
        id: 'nm',
        name: 'nm',
        type: { base: 'integer' },
        nullable: false,
        migratedFrom: [from('r', 'nm')],
      },
    ]);
  });

  test('id put in the primary key of c by hand stays there through set.verbPhrase and resync', () => {
    const start = made(withR(), {
      type: 'key.update',
      entity: 'c',
      id: 'pk',
      set: { attributes: ['seq', 'id'] },
    });
    const pk = [{ id: 'pk', kind: 'primary', attributes: ['seq', 'id'] }];
    for (const command of [
      update('r', { set: { verbPhrase: { childToParent: '맡긴다' } } }),
      update('r', { resync: true }),
    ]) {
      const { editor, result } = scenario(start, command);
      expect(succeeded(result).issues).toEqual([]);
      expect(keysOf(editor.model, 'c')).toEqual(pk);
    }
  });

  test('a child whose primary key is all inherited: to non-identifying leaves it without keys', () => {
    const start = made(
      handModel({
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity('c2', []),
        ],
      }),
      createR({ kind: 'identifying', child: 'c2' }),
    );
    expect(keysOf(start, 'c2')).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['id'] },
    ]);
    const { editor, result } = scenario(
      start,
      update('r', { set: { kind: 'non-identifying' } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect('keys' in entityOf(editor.model, 'c2')).toBe(false);
  });

  test('its own FK in the primary key: the key widened and the new pair named in one batch', () => {
    const start = made(
      handModel({
        entities: [entity('p', ['id'], [['pk', 'primary', ['id']]])],
      }),
      {
        type: 'relationship.create',
        id: 's',
        kind: 'non-identifying',
        parent: 'p',
        child: 'p',
        rolenames: { id: { name: 'manager_id' } },
      },
    );
    const { editor, result } = scenario(start, {
      type: 'batch',
      commands: [
        {
          type: 'key.update',
          entity: 'p',
          id: 'pk',
          set: { attributes: ['id', 'manager_id'] },
        },
        update('s', {
          rolenames: { manager_id: { name: 'grand_manager_id' } },
        }),
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    const p = entityOf(editor.model, 'p');
    expect(p.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['id', 'manager_id'] },
    ]);
    expect(p.attributes.map((a) => a.id)).toEqual([
      'id',
      'manager_id',
      'grand_manager_id',
    ]);
    expect(p.attributes[2]).toMatchObject({
      name: 'grand_manager_id',
      rolenamed: true,
      migratedFrom: [from('s', 'manager_id')],
    });
  });

  test('identifying links and cycles: a self-reference through an alternate key, and a cycle of a primary and an alternate key, reach a fixpoint', () => {
    const self = scenario(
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
      }),
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'p',
        child: 'p',
        parentKey: 'ak',
        rolenames: { x: { name: 'rx' } },
      },
    );
    expect(succeeded(self.result).issues).toEqual([]);
    expect(keysOf(self.editor.model, 'p')![0]).toEqual({
      id: 'pk',
      kind: 'primary',
      attributes: ['x', 'rx'],
    });

    const ab = made(
      handModel({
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
      }),
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'a',
        child: 'b',
        parentKey: 'ak',
      },
    );
    expect(keysOf(ab, 'b')).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['y', 'x'] },
    ]);
    const cycle = scenario(ab, {
      type: 'relationship.create',
      kind: 'identifying',
      parent: 'b',
      child: 'a',
      rolenames: { y: { name: 'by' }, x: { name: 'bx' } },
    });
    expect(succeeded(cycle.result).issues).toEqual([]);
    expect(keysOf(cycle.editor.model, 'a')![0]!.attributes).toEqual([
      'x',
      'by',
      'bx',
    ]);
  });

  test('a cycle of two identifying links that both take the primary key is refused, every issue an R04 found 0', () => {
    const start = made(pc(), createR({ kind: 'identifying' }));
    const { editor, result } = scenario(start, {
      type: 'relationship.create',
      kind: 'identifying',
      parent: 'c',
      child: 'p',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('validation');
    expect(result.issues.length).toBeGreaterThan(0);
    for (const issue of result.issues) {
      expect(issue.rule).toBe('R04');
      expect(issue.message.endsWith('(found 0)')).toBe(true);
    }
    expect(editor.model).toBe(start);
  });

  test('away from identifying while r cannot be synced is refused with the frozen-attribute message; the other order is accepted', () => {
    const start = made(pc(), createR({ kind: 'identifying' }));
    const deletePk = { type: 'key.delete', entity: 'p', id: 'pk' };
    const remakePk = {
      type: 'key.create',
      entity: 'p',
      id: 'pk',
      kind: 'primary',
      attributes: ['id'],
    };
    const toNon = update('r', { set: { kind: 'non-identifying' } });
    const refused = scenario(start, {
      type: 'batch',
      commands: [deletePk, toNon, remakePk],
    });
    expect(refused.result).toEqual({
      ok: false,
      code: 'validation',
      message: `commands[1]: ${broken(
        'attribute "id" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
      )}`,
      issues: [],
      index: 1,
    });
    expect(refused.editor.canUndo).toBe(false);
    const accepted = scenario(start, {
      type: 'batch',
      commands: [toNon, deletePk, remakePk],
    });
    expect(succeeded(accepted.result).issues).toEqual([]);
    expect(keysOf(accepted.editor.model, 'c')).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq'] },
    ]);
  });

  test('to identifying while r cannot be synced is accepted and writes nothing until it can be (FR-07 (3))', () => {
    // p has no key: the start has the R04 of r already, and c.id is frozen.
    const dirty = handModel({
      entities: [
        entity('p', ['id', 'nm']),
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
    const before = dirty.entities[1];
    const { editor, result } = scenario(
      dirty,
      update('r', { set: { kind: 'identifying' } }),
    );
    expect(succeeded(result).issues).toEqual(linkIssues(editor.model));
    expect(editor.model.entities[1]).toBe(before);
    expect(editor.model.relationships[0]!.data.kind).toBe('identifying');
  });

  test('deleting an identifying link: a target only it froze goes; one another broken relationship freezes refuses it', () => {
    // r cannot be synced (p has no key); c.id has its origin only.
    const lone = handModel({
      entities: [
        entity('p', ['id']),
        entity(
          'c',
          [
            'seq',
            attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
          ],
          [['pk', 'primary', ['seq', 'id']]],
        ),
      ],
      relationships: [rel('r', 'identifying', 'p', 'c')],
    });
    const gone = scenario(lone, { type: 'relationship.delete', id: 'r' });
    expect(succeeded(gone.result).issues).toEqual([]);
    expect(entityOf(gone.editor.model, 'c')).toEqual({
      id: 'c',
      name: 'c',
      attributes: [attr('seq')],
      keys: [{ id: 'pk', kind: 'primary', attributes: ['seq'] }],
    });

    // c.x comes from p (r1, identifying) and q (r2, which cannot be synced).
    const shared = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('q', ['x']),
        entity(
          'c',
          [
            attr('x', {
              nullable: false,
              migratedFrom: [from('r1', 'x'), from('r2', 'x')],
            }),
          ],
          [['pk', 'primary', ['x']]],
        ),
      ],
      relationships: [
        rel('r1', 'identifying', 'p', 'c'),
        rel('r2', 'non-identifying', 'q', 'c'),
      ],
    });
    const refused = scenario(shared, { type: 'relationship.delete', id: 'r1' });
    expect(refused.result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" cannot be changed while relationship "r2" is broken: repair or remove it first',
      ),
      issues: [],
    });
  });

  test('clearRolenames on the example’s self-reference is refused by R07', async () => {
    const model = await exampleModel();
    const { result } = scenario(
      model,
      update('category_has_subcategory', { clearRolenames: ['ctgr_no'] }),
    );
    expect(result).toMatchObject({ ok: false, code: 'validation' });
    if (result.ok) return;
    expect(result.issues.map((issue) => issue.rule)).toContain('R07');
  });
});

describe('전환과 롤네임: 단계 5 리뷰', () => {
  test('a scope change of r marks c: set.scope physical writes it on c.id, unset takes it away (FR-04)', () => {
    const one = scenario(withR(), update('r', { set: { scope: 'physical' } }));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(entityOf(one.editor.model, 'c').attributes[1]).toEqual({
      id: 'id',
      name: 'id',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'id')],
      scope: 'physical',
    });
    const two = scenario(
      one.editor.model as Model,
      update('r', { unset: ['scope'] }),
    );
    expect(succeeded(two.result).issues).toEqual([]);
    expect('scope' in entityOf(two.editor.model, 'c').attributes[1]!).toBe(
      false,
    );
  });

  test('the rolename conditions see the link after its own set: a new parentKey and a rolename for its attribute in one command (FR-05)', () => {
    const start = made(
      handModel({
        entities: [
          entity(
            'p',
            ['id', 'nm'],
            [
              ['pk', 'primary', ['id']],
              ['ak', 'alternate', ['nm']],
            ],
          ),
          entity(
            'c',
            ['seq', attr('cnm', { name: 'nm' })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      }),
      createR(),
    );
    const { editor, result } = scenario(
      start,
      update('r', {
        set: { parentKey: 'ak' },
        rolenames: { nm: { name: 'pnm' } },
      }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes).toEqual([
      attr('seq'),
      attr('cnm', { name: 'nm' }),
      {
        id: 'pnm',
        name: 'pnm',
        type: { base: 'integer' },
        nullable: false,
        migratedFrom: [from('r', 'nm')],
        rolenamed: true,
      },
    ]);
  });

  test('FR-07 (1) comes before the rolename conditions: a frozen target is the refusal, not the not-found of the unsyncable link (appendix A)', () => {
    const dirty = handModel({
      entities: [
        entity('p', ['id']),
        entity(
          'c',
          [
            'seq',
            attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
          ],
          [['pk', 'primary', ['seq', 'id']]],
        ),
      ],
      relationships: [rel('r', 'identifying', 'p', 'c')],
    });
    const { result } = scenario(
      dirty,
      update('r', {
        set: { kind: 'non-identifying' },
        rolenames: { id: { name: 'x' } },
      }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "id" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
      ),
      issues: [],
    });
  });

  test('the targets of FR-07 (1) are every attribute with an origin of the link: a stale origin of r beside one of the broken q refuses r away from identifying', () => {
    // c.x has (r, x), which r no longer migrates, and (q, x); q cannot be synced.
    const dirty = handModel({
      entities: [
        entity('p', ['id', 'x'], [['pk', 'primary', ['id']]]),
        entity('q', ['x']),
        entity(
          'c',
          [
            attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
            attr('x', {
              nullable: false,
              migratedFrom: [from('r', 'x'), from('q', 'x')],
            }),
          ],
          [['pk', 'primary', ['id', 'x']]],
        ),
      ],
      relationships: [
        rel('r', 'identifying', 'p', 'c'),
        rel('q', 'non-identifying', 'q', 'c'),
      ],
    });
    const { result } = scenario(
      dirty,
      update('r', { set: { kind: 'non-identifying' } }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" cannot be changed while relationship "q" is broken: repair or remove it first',
      ),
      issues: [],
    });
  });
});

describe('전환과 롤네임: F03 명령과 함께', () => {
  test('a self-reference and its key: x put in category’s key is refused (R04 found 0); with the rolename in the batch, sangwix and product.x', async () => {
    const createX = {
      type: 'attribute.create',
      entity: 'category',
      id: 'x',
      name: 'x',
    };
    const widen = {
      type: 'key.update',
      entity: 'category',
      id: 'pk',
      set: { attributes: ['ctgr_no', 'x'] },
    };
    const withX = made(await exampleModel(), createX);
    const refused = scenario(withX, widen);
    expect(refused.result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'relationship "category_has_subcategory" needs a rolename for "category.x": a self-reference needs one',
      ),
      issues: [
        {
          rule: 'R04',
          severity: 'error',
          file: 'relationships/category_has_subcategory.yaml',
          path: '',
          message:
            '"category_has_subcategory": category.x must migrate to exactly one attribute of "category" (found 0)',
        },
      ],
    });
    const { editor, result } = scenario(await exampleModel(), {
      type: 'batch',
      commands: [
        createX,
        widen,
        update('category_has_subcategory', {
          rolenames: { x: { name: '상위X' } },
        }),
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(
      entityOf(editor.model, 'category').attributes.find(
        (a) => a.id === 'sangwix',
      ),
    ).toMatchObject({ name: '상위X', rolenamed: true });
    expect(
      entityOf(editor.model, 'product').attributes.map((a) => a.id),
    ).toContain('x');
  });

  test('id → t1 → t2 → t3 by the self-reference: a type of id reaches the four', () => {
    let model = made(
      handModel({
        entities: [entity('p', ['id'], [['pk', 'primary', ['id']]])],
      }),
      {
        type: 'relationship.create',
        id: 's',
        kind: 'non-identifying',
        parent: 'p',
        child: 'p',
        rolenames: { id: { name: 't1' } },
      },
    );
    for (const [key, next] of [
      [['id', 't1'], 't2'],
      [['id', 't1', 't2'], 't3'],
    ] as const) {
      model = made(model, {
        type: 'batch',
        commands: [
          {
            type: 'key.update',
            entity: 'p',
            id: 'pk',
            set: { attributes: key },
          },
          update('s', {
            rolenames: { [key[key.length - 1]!]: { name: next } },
          }),
        ],
      });
    }
    const p = entityOf(model, 'p');
    expect(p.attributes.map((a) => a.id)).toEqual(['id', 't1', 't2', 't3']);
    expect(p.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['id', 't1', 't2'] },
    ]);
    const { editor, result } = scenario(model, {
      type: 'attribute.update',
      entity: 'p',
      id: 'id',
      set: { type: { base: 'string', length: 9 } },
    });
    expect(succeeded(result).issues).toEqual([]);
    for (const attribute of entityOf(editor.model, 'p').attributes) {
      expect(attribute.type).toEqual({ base: 'string', length: 9 });
    }
  });

  test('unsyncable r made identifying, then the key of p made again: c.id joins the primary key without resync (FR-07 (3))', () => {
    const start = made(pc(), createR());
    const { editor, result } = scenario(start, {
      type: 'batch',
      commands: [
        { type: 'key.delete', entity: 'p', id: 'pk' },
        update('r', { set: { kind: 'identifying' } }),
        {
          type: 'key.create',
          entity: 'p',
          id: 'pk',
          kind: 'primary',
          attributes: ['id'],
        },
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(keysOf(editor.model, 'c')).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'id'] },
    ]);
  });
});
