import { describe, expect, test } from 'vitest';
import type { AttributeData, Model } from '../model/types.js';
import { handModel } from '../testing/editing.js';
import { attr, entity, from, pc, rel } from '../testing/link-models.js';
import { broken, entityOf, scenario, step } from '../testing/link-scenario.js';

const create = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  kind: 'non-identifying',
  parent: 'p',
  child: 'c',
  ...extra,
});

/** The target of `p.id` through `link`, as AC-02 writes it. */
const target = (
  link: string,
  extra: Partial<AttributeData> = {},
): AttributeData => ({
  id: 'id',
  name: 'id',
  type: { base: 'integer' },
  nullable: false,
  migratedFrom: [from(link, 'id')],
  ...extra,
});

/** The issue of a pair left without a target. */
const found0 = (link: string, text: string) => ({
  rule: 'R04',
  severity: 'error',
  file: `relationships/${link}.yaml`,
  path: '',
  message: `"${link}": ${text} (found 0)`,
});

describe('이주 규칙', () => {
  test('identifying: the target goes at the end of c, nullable false, and at the end of its primary key', () => {
    const { editor, result } = scenario(pc(), create({ kind: 'identifying' }));
    expect(result).toMatchObject({ ok: true, id: 'p_c', issues: [] });
    const c = entityOf(editor.model, 'c');
    expect(c.attributes).toEqual([attr('seq'), target('p_c')]);
    expect(Object.keys(c.attributes[1]!)).toEqual([
      'id',
      'name',
      'type',
      'nullable',
      'migratedFrom',
    ]);
    expect(c.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'id'] },
    ]);
  });

  test('non-identifying: the same target, and the keys of c as they were', () => {
    const start = pc();
    const keys = start.entities[1]!.data.keys;
    const { editor, result } = scenario(start, create());
    expect(result).toMatchObject({ ok: true, issues: [] });
    const c = entityOf(editor.model, 'c');
    expect(c.attributes).toEqual([attr('seq'), target('p_c')]);
    expect(c.keys).toEqual(keys);
  });

  test('optional (cardinality.parent zero-or-one): the target has no nullable key', () => {
    const { editor, result } = scenario(
      pc(),
      create({ cardinality: { parent: 'zero-or-one' } }),
    );
    expect(result).toMatchObject({ ok: true, issues: [] });
    const made = entityOf(editor.model, 'c').attributes[1]!;
    expect('nullable' in made).toBe(false);
    const { nullable: _n, ...rest } = target('p_c');
    void _n;
    expect(made).toEqual(rest);
  });

  test('a self-reference without rolenames is refused with the self-reference message and the R04 of its pair', () => {
    const { result } = scenario(
      pc(),
      create({ id: 'p_p', parent: 'p', child: 'p' }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'relationship "p_p" needs a rolename for "p.id": a self-reference needs one',
      ),
      issues: [
        found0('p_p', 'p.id must migrate to exactly one attribute of "p"'),
      ],
    });
  });

  test('a self-reference with a rolename: sangwi, rolenamed, no term, outside the primary key; a second one makes a second attribute', () => {
    const first = scenario(
      pc(),
      create({ id: 'p_p', child: 'p', rolenames: { id: { name: '상위' } } }),
    );
    expect(first.result).toMatchObject({ ok: true, issues: [] });
    const p = entityOf(first.editor.model, 'p');
    expect(p.attributes[2]).toEqual({
      id: 'sangwi',
      name: '상위',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('p_p', 'id')],
      rolenamed: true,
    });
    expect(p.keys).toEqual([{ id: 'pk', kind: 'primary', attributes: ['id'] }]);
    const second = step(
      first.editor,
      create({ id: 'p_p2', child: 'p', rolenames: { id: { name: '차상위' } } }),
    );
    expect(second.result).toMatchObject({ ok: true, issues: [] });
    const after = entityOf(second.editor.model, 'p').attributes;
    expect(after.map((a) => a.id)).toEqual(['id', 'nm', 'sangwi', 'chasangwi']);
    expect(after[3]).toMatchObject({
      name: '차상위',
      rolenamed: true,
      migratedFrom: [from('p_p2', 'id')],
    });
  });

  test('an identifying self-reference with a rolename is refused (R04): its target joins the key it migrates', () => {
    const { result } = scenario(
      pc(),
      create({
        id: 'p_p',
        kind: 'identifying',
        child: 'p',
        rolenames: { id: { name: '상위' } },
      }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'relationship "p_p" needs a rolename for "p.sangwi": a self-reference needs one',
      ),
      issues: [
        found0('p_p', 'p.sangwi must migrate to exactly one attribute of "p"'),
      ],
    });
  });

  test('a composite key: nm, id in the key’s order, and in that order at the end of the child’s primary key when identifying', () => {
    const composite = (): Model =>
      handModel({
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['nm', 'id']]]),
          entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
        ],
      });
    const plain = scenario(composite(), create());
    expect(plain.result).toMatchObject({ ok: true, issues: [] });
    expect(
      entityOf(plain.editor.model, 'c').attributes.map((a) => a.id),
    ).toEqual(['seq', 'nm', 'id']);
    const identifying = scenario(composite(), create({ kind: 'identifying' }));
    expect(identifying.result).toMatchObject({ ok: true, issues: [] });
    const c = entityOf(identifying.editor.model, 'c');
    expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'nm', 'id']);
    expect(c.attributes[1]!.migratedFrom).toEqual([from('p_c', 'nm')]);
    expect(c.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'nm', 'id'] },
    ]);
  });

  test('a child without a primary key: identifying makes { id: pk, kind: primary, attributes: [id] }', () => {
    const model = handModel({
      entities: [
        entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
        entity('c2', []),
      ],
    });
    const { editor, result } = scenario(
      model,
      create({ kind: 'identifying', child: 'c2' }),
    );
    expect(result).toMatchObject({ ok: true, id: 'p_c2', issues: [] });
    expect(entityOf(editor.model, 'c2')).toEqual({
      id: 'c2',
      name: 'c2',
      attributes: [target('p_c2')],
      keys: [{ id: 'pk', kind: 'primary', attributes: ['id'] }],
    });
  });

  test('an alternate key given as parentKey: only nm migrates', () => {
    const model = handModel({
      entities: [
        entity(
          'p',
          ['id', 'nm'],
          [
            ['pk', 'primary', ['id']],
            ['ak', 'alternate', ['nm']],
          ],
        ),
        entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
      ],
    });
    const { editor, result } = scenario(model, create({ parentKey: 'ak' }));
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(entityOf(editor.model, 'c').attributes).toEqual([
      attr('seq'),
      {
        id: 'nm',
        name: 'nm',
        type: { base: 'integer' },
        nullable: false,
        migratedFrom: [from('p_c', 'nm')],
      },
    ]);
  });

  test('the values: term, physical name and types, and the type come over as new objects', () => {
    const model = pc([], {
      dictionaries: [
        {
          file: 'dictionary/standard.yaml',
          data: {
            words: [{ id: 'w', name: 'W' }],
            terms: [{ id: 't', name: 'T', words: ['w'] }],
          },
        },
      ],
    });
    model.entities[0]!.data.attributes[0] = attr('id', {
      term: 't',
      type: { base: 'decimal', precision: 10 },
      physical: { name: 'ID', types: { postgresql: 'numeric(10)' } },
    });
    const { editor, result } = scenario(model, create());
    expect(result).toMatchObject({ ok: true, issues: [] });
    const source = entityOf(editor.model, 'p').attributes[0]!;
    const made = entityOf(editor.model, 'c').attributes[1]!;
    expect(made).toEqual({
      id: 'id',
      name: 'id',
      term: 't',
      type: { base: 'decimal', precision: 10 },
      nullable: false,
      physical: { name: 'ID', types: { postgresql: 'numeric(10)' } },
      migratedFrom: [from('p_c', 'id')],
    });
    expect(made.type).not.toBe(source.type);
    expect(made.physical!.types).not.toBe(source.physical!.types);
  });

  test('the same name in the child: refused without a rolename (R04 found 0), made with one', () => {
    const model = () =>
      handModel({
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', attr('cid', { name: 'id' })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
    const without = scenario(model(), create());
    expect(without.result).toEqual({
      ok: false,
      code: 'validation',
      message: broken(
        'relationship "p_c" needs a rolename for "p.id" in entity "c": attribute "cid" is already named "id"; for example name "p id"',
      ),
      issues: [
        found0('p_c', 'p.id must migrate to exactly one attribute of "c"'),
      ],
    });
    const named = scenario(
      model(),
      create({ rolenames: { id: { name: '담당' } } }),
    );
    expect(named.result).toMatchObject({ ok: true, issues: [] });
    expect(entityOf(named.editor.model, 'c').attributes[2]).toMatchObject({
      name: '담당',
      rolenamed: true,
      migratedFrom: [from('p_c', 'id')],
    });
  });

  test('resync on a relationship given as data makes its target', () => {
    const model = pc([rel('r', 'non-identifying', 'p', 'c')]);
    const { result } = scenario(model, {
      type: 'relationship.update',
      id: 'r',
      resync: true,
    });
    expect(result).toMatchObject({ ok: true, issues: [] });
    expect(
      entityOf(result.ok ? result.model : model, 'c').attributes[1],
    ).toEqual(target('r'));
  });
});
