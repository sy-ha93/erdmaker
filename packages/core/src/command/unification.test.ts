import { describe, expect, test } from 'vitest';
import type { Model } from '../model/types.js';
import { handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, rel } from '../testing/link-models.js';
import { broken, entityOf, scenario } from '../testing/link-scenario.js';
import { createEditor } from './editor.js';

/** The model `commands` make from `model`, each accepted. */
function made(model: Model, ...commands: unknown[]): Model {
  const editor = createEditor(model);
  for (const command of commands) succeeded(editor.execute(command));
  return editor.model as Model;
}

const link = (
  id: string,
  kind: string,
  parent: string,
  child: string,
  extra: Record<string, unknown> = {},
) => ({ type: 'relationship.create', id, kind, parent, child, ...extra });

const remove = (id: string) => ({ type: 'relationship.delete', id });

/**
 * AC-07 합성 before `s_k`: `e` (PK `[emp]`), `s` (its own `sno`, PK
 * `order` of `emp` and `sno`), `k`, with `e_s` identifying and `e_k`
 * non-identifying, made by commands.
 */
function composite(order: string[] = ['emp', 'sno']): Model {
  return made(
    handModel({
      entities: [
        entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
        entity('s', ['sno']),
        entity('k', []),
      ],
    }),
    link('e_s', 'identifying', 'e', 's'),
    { type: 'key.update', entity: 's', id: 'pk', set: { attributes: order } },
    link('e_k', 'non-identifying', 'e', 'k'),
  );
}

const sK = link('s_k', 'identifying', 's', 'k');

describe('단일화', () => {
  test('합성: s_k merges into k.emp, sources e_k then s_k, and k’s primary key is [emp, sno]', () => {
    for (const order of [
      ['emp', 'sno'],
      ['sno', 'emp'],
    ]) {
      const { editor, result } = scenario(composite(order), sK);
      expect(succeeded(result).issues).toEqual([]);
      const k = entityOf(editor.model, 'k');
      expect(k.attributes.map((a) => a.id)).toEqual(['emp', 'sno']);
      expect(k.attributes[0]!.migratedFrom).toEqual([
        from('e_k', 'emp'),
        from('s_k', 'emp'),
      ]);
      // AC-07 gives the key for [emp, sno]; for [sno, emp] only the one k.emp.
      if (order[0] === 'emp') {
        expect(k.keys).toEqual([
          { id: 'pk', kind: 'primary', attributes: ['emp', 'sno'] },
        ]);
      }
    }
  });

  test('合성 taken apart: without s_k k.emp has e_k and no keys; without e_k it has s_k and keeps the key', () => {
    const start = made(composite(), sK);
    const noSk = scenario(start, remove('s_k'));
    expect(succeeded(noSk.result).issues).toEqual([]);
    const k1 = entityOf(noSk.editor.model, 'k');
    expect(k1.attributes.map((a) => a.id)).toEqual(['emp']);
    expect(k1.attributes[0]!.migratedFrom).toEqual([from('e_k', 'emp')]);
    expect('keys' in k1).toBe(false);
    const noEk = scenario(start, remove('e_k'));
    expect(succeeded(noEk.result).issues).toEqual([]);
    const k2 = entityOf(noEk.editor.model, 'k');
    expect(k2.attributes[0]!.migratedFrom).toEqual([from('s_k', 'emp')]);
    expect(k2.keys).toEqual(entityOf(start, 'k').keys);
  });

  test('a rolename on s_k splits k.emp: it keeps e_k outside the key, and the rolenamed target joins the key', () => {
    const start = made(composite(), sK);
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 's_k',
      rolenames: { emp: { name: '배우자사번' } },
    });
    expect(succeeded(result).issues).toEqual([]);
    const k = entityOf(editor.model, 'k');
    expect(k.attributes.map((a) => a.id)).toEqual([
      'emp',
      'sno',
      'baeujasabeon',
    ]);
    expect(k.attributes[0]!.migratedFrom).toEqual([from('e_k', 'emp')]);
    expect(k.attributes[2]).toMatchObject({
      name: '배우자사번',
      rolenamed: true,
      migratedFrom: [from('s_k', 'emp')],
    });
    expect(k.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['sno', 'baeujasabeon'] },
    ]);
  });

  test('the whole primary key: with s’s key [emp] alone the merge is taken back (R05), so s_k needs a rolename', () => {
    const start = made(
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('s', ['sno']),
          entity('k', []),
        ],
      }),
      link('e_s', 'identifying', 'e', 's'),
      link('e_k', 'non-identifying', 'e', 'k'),
    );
    const refused = scenario(start, sK);
    expect(refused.result).toMatchObject({
      ok: false,
      code: 'validation',
      issues: [
        {
          rule: 'R04',
          file: 'relationships/s_k.yaml',
          path: '',
          message:
            '"s_k": s.emp must migrate to exactly one attribute of "k" (found 0)',
        },
      ],
    });
    const named = scenario(
      start,
      link('s_k', 'identifying', 's', 'k', {
        rolenames: { emp: { name: 'semp' } },
      }),
    );
    expect(succeeded(named.result).issues).toEqual([]);
  });

  test('the same root under another name: a rolenamed boss in s makes a k.boss of its own', () => {
    const start = made(
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('s', ['sno']),
          entity('k', []),
        ],
      }),
      link('e_s', 'identifying', 'e', 's', {
        rolenames: { emp: { name: 'boss' } },
      }),
      {
        type: 'key.update',
        entity: 's',
        id: 'pk',
        set: { attributes: ['boss', 'sno'] },
      },
      link('e_k', 'non-identifying', 'e', 'k'),
    );
    const { editor, result } = scenario(start, sK);
    expect(succeeded(result).issues).toEqual([]);
    const k = entityOf(editor.model, 'k');
    expect(k.attributes.map((a) => [a.id, a.migratedFrom])).toEqual([
      ['emp', [from('e_k', 'emp')]],
      ['boss', [from('s_k', 'boss')]],
      ['sno', [from('s_k', 'sno')]],
    ]);
  });

  test('the same name of another root: y.id into a child holding x.id is refused without a rolename', () => {
    const start = made(
      handModel({
        entities: [
          entity('x', ['id'], [['pk', 'primary', ['id']]]),
          entity('y', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', []),
        ],
      }),
      link('x_c', 'non-identifying', 'x', 'c'),
    );
    const { result } = scenario(
      start,
      link('y_c', 'non-identifying', 'y', 'c'),
    );
    expect(result).toMatchObject({
      ok: false,
      code: 'validation',
      issues: [
        {
          rule: 'R04',
          message:
            '"y_c": y.id must migrate to exactly one attribute of "c" (found 0)',
        },
      ],
    });
  });

  /** `e` → `k` twice, `l1` optional and `l2` mandatory, with `k`’s own key [kid]. */
  const twice = (kind2 = 'non-identifying', reversed = false) => {
    const l1 = link('l1', 'non-identifying', 'e', 'k', {
      cardinality: { parent: 'zero-or-one' },
    });
    const l2 = link('l2', kind2, 'e', 'k');
    return made(
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('k', ['kid'], [['pk', 'primary', ['kid']]]),
        ],
      }),
      ...(reversed ? [l2, l1] : [l1, l2]),
    );
  };

  test('nullable and taking sources out: two links in either order make one k.emp, not nullable; without l2 nullable goes', () => {
    for (const reversed of [false, true]) {
      const model = twice('non-identifying', reversed);
      const emp = entityOf(model, 'k').attributes[1]!;
      expect(emp.migratedFrom).toEqual([from('l1', 'emp'), from('l2', 'emp')]);
      expect(emp.nullable).toBe(false);
    }
    const { editor, result } = scenario(twice(), remove('l2'));
    expect(succeeded(result).issues).toEqual([]);
    const emp = entityOf(editor.model, 'k').attributes[1]!;
    expect(emp.migratedFrom).toEqual([from('l1', 'emp')]);
    expect('nullable' in emp).toBe(false);
  });

  test('l2 identifying puts k.emp in the key; l2 made many-to-many leaves l1 alone and takes it out', () => {
    const start = twice('identifying');
    expect(entityOf(start, 'k').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['kid', 'emp'] },
    ]);
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 'l2',
      set: { kind: 'many-to-many' },
    });
    expect(succeeded(result).issues).toEqual([]);
    const k = entityOf(editor.model, 'k');
    expect(k.attributes[1]!.migratedFrom).toEqual([from('l1', 'emp')]);
    expect('nullable' in k.attributes[1]!).toBe(false);
    expect(k.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['kid'] },
    ]);
  });

  /**
   * `c.x` from `p.x` (integer, through `pc`) and `q.x` (string, through
   * `qc`) by hand: one R06. With `qKey` false `q` has no key (one R04 more).
   */
  const diverged = (qKey = true) =>
    handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity(
          'q',
          [attr('x', { type: { base: 'string', length: 9 } })],
          qKey ? [['pk', 'primary', ['x']]] : [],
        ),
        entity('c', [
          attr('x', {
            nullable: false,
            migratedFrom: [from('pc', 'x'), from('qc', 'x')],
          }),
        ]),
      ],
      relationships: [
        rel('pc', 'non-identifying', 'p', 'c'),
        rel('qc', 'non-identifying', 'q', 'c'),
      ],
    });

  test('sources that differ: set.verbPhrase leaves c alone, resync is refused with the divergence message', () => {
    const start = diverged();
    const kept = scenario(start, {
      type: 'relationship.update',
      id: 'pc',
      set: { verbPhrase: { parentToChild: 'x' } },
    });
    expect(kept.result.ok).toBe(true);
    expect(kept.editor.model.entities[2]).toBe(start.entities[2]);
    const refused = scenario(start, {
      type: 'relationship.update',
      id: 'pc',
      resync: true,
    });
    expect(refused.result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" would get different values from "pc" (p.x) and "qc" (q.x): give one of them a rolename',
      ),
      issues: [],
    });
  });

  test('a frozen attribute: resync of the relationship on p’s side leaves c as it was', () => {
    const start = diverged(false);
    const { editor, result } = scenario(
      start,
      { type: 'relationship.update', id: 'pc', resync: true },
      { unreached: ['c'] },
    );
    expect(result.ok).toBe(true);
    expect(editor.model.entities[2]).toBe(start.entities[2]);
  });

  test('an identifying relationship whose parent is gone, made non-identifying, leaves the child’s key alone', () => {
    const start = handModel({
      entities: [entity('c', ['seq'], [['pk', 'primary', ['seq']]])],
      relationships: [rel('r', 'identifying', 'gone', 'c')],
    });
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 'r',
      set: { kind: 'non-identifying' },
    });
    expect(result.ok).toBe(true);
    expect(editor.model.entities[0]).toBe(start.entities[0]);
  });

  test('a rolename splits and rejoins nothing by itself: renamed sources diverge (p → b rolename, then its physical name)', () => {
    const start = made(
      handModel({
        entities: [
          entity(
            'p',
            [attr('x', { physical: { name: 'X' } })],
            [['pk', 'primary', ['x']]],
          ),
          entity('b', []),
          entity('c', []),
        ],
      }),
      link('p_b', 'identifying', 'p', 'b', {
        rolenames: { x: { name: 'x', physical: { name: 'X' } } },
      }),
      link('p_c', 'non-identifying', 'p', 'c'),
      link('b_c', 'non-identifying', 'b', 'c'),
    );
    const c = entityOf(start, 'c');
    expect(c.attributes.map((a) => [a.id, a.migratedFrom])).toEqual([
      ['x', [from('b_c', 'x'), from('p_c', 'x')]],
    ]);
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 'p_b',
      rolenames: { x: { name: 'x', physical: { name: 'BX' } } },
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" would get different values from "b_c" (b.x) and "p_c" (p.x): give one of them a rolename',
      ),
      issues: [],
    });
    expect(editor.model).toBe(start);
  });

  test('the order of sources: a after z is written first', () => {
    const start = made(
      handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('c', []),
        ],
      }),
      link('z', 'non-identifying', 'p', 'c'),
    );
    const { editor, result } = scenario(
      start,
      link('a', 'non-identifying', 'p', 'c'),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes[0]!.migratedFrom).toEqual([
      from('a', 'x'),
      from('z', 'x'),
    ]);
  });

  test('a third path: e → d → k adds a third source to k.emp', () => {
    const withD = made(
      handModel({
        ...composite(),
        entities: [...composite().entities, entity('d', [])],
      }),
      sK,
      link('e_d', 'identifying', 'e', 'd'),
    );
    const { editor, result } = scenario(
      withD,
      link('d_k', 'non-identifying', 'd', 'k'),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'k').attributes[0]!.migratedFrom).toEqual([
      from('d_k', 'emp'),
      from('e_k', 'emp'),
      from('s_k', 'emp'),
    ]);
  });
});

describe('단일화: F03 명령과 함께', () => {
  test('e.emp renamed reaches s.emp and k.emp', () => {
    const start = made(composite(), sK);
    const { editor, result } = scenario(start, {
      type: 'attribute.update',
      entity: 'e',
      id: 'emp',
      set: { name: '사번' },
    });
    expect(succeeded(result).issues).toEqual([]);
    for (const id of ['s', 'k']) {
      expect(
        entityOf(editor.model, id).attributes.find((a) => a.id === 'emp')!.name,
      ).toBe('사번');
    }
  });

  /** c.x merged from p.x (pc) and q.x (qc), all physical X; q has no key: one R04. */
  const frozen = () =>
    handModel({
      entities: [
        entity(
          'p',
          [attr('x', { physical: { name: 'X' } })],
          [['pk', 'primary', ['x']]],
        ),
        entity('q', [attr('x', { physical: { name: 'X' } })]),
        entity('c', [
          attr('x', {
            nullable: false,
            physical: { name: 'X' },
            migratedFrom: [from('pc', 'x'), from('qc', 'x')],
          }),
        ]),
      ],
      relationships: [
        rel('pc', 'non-identifying', 'p', 'c'),
        rel('qc', 'non-identifying', 'q', 'c'),
      ],
    });

  test('a frozen attribute cannot follow: p.x’s physical name is refused, its definition accepted', () => {
    const start = frozen();
    const { editor, result } = scenario(start, {
      type: 'attribute.update',
      entity: 'p',
      id: 'x',
      set: { physical: { name: 'PX' } },
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" cannot follow "pc" (p.x) because another relationship it comes from is broken: repair or remove that relationship first',
      ),
      issues: [],
    });
    expect(editor.model).toBe(start);
    const defined = scenario(
      frozen(),
      {
        type: 'attribute.update',
        entity: 'p',
        id: 'x',
        set: { definition: '엑스.' },
      },
      { unreached: ['c'] },
    );
    expect(defined.result.ok).toBe(true);
  });

  test('a rolename’s physical name changed in the child: the sources of c.x diverge (attribute.update on b.x)', () => {
    const start = made(
      handModel({
        entities: [
          entity(
            'p',
            [attr('x', { physical: { name: 'X' } })],
            [['pk', 'primary', ['x']]],
          ),
          entity('b', []),
          entity('c', []),
        ],
      }),
      link('p_b', 'identifying', 'p', 'b', {
        rolenames: { x: { name: 'x', physical: { name: 'X' } } },
      }),
      link('p_c', 'non-identifying', 'p', 'c'),
      link('b_c', 'non-identifying', 'b', 'c'),
    );
    const { editor, result } = scenario(start, {
      type: 'attribute.update',
      entity: 'b',
      id: 'x',
      set: { physical: { name: 'BX' } },
    });
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" would get different values from "b_c" (b.x) and "p_c" (p.x): give one of them a rolename',
      ),
      issues: [],
    });
    expect(editor.model).toBe(start);
  });
});
