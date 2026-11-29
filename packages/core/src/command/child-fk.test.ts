import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import type { Model, ReadonlyModel } from '../model/types.js';
import {
  adapterFiles,
  EMPTY_MANIFEST,
  exampleModel,
  handModel,
  succeeded,
} from '../testing/editing.js';
import { attr, entity, from, pc, rel, sub } from '../testing/link-models.js';
import {
  broken,
  entityOf,
  relationshipOf,
  scenario,
  step,
} from '../testing/link-scenario.js';
import { recordingFileSystem } from '../testing/recording-fs.js';
import { createEditor } from './editor.js';
import { serializeModel } from '../model/serialize.js';
import { writeChanges } from './write-changes.js';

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

const edit = (
  entityId: string,
  id: string,
  extra: Record<string, unknown>,
) => ({ type: 'attribute.update', entity: entityId, id, ...extra });

const update = (id: string, extra: Record<string, unknown>) => ({
  type: 'relationship.update',
  id,
  ...extra,
});

const batch = (...commands: unknown[]) => ({ type: 'batch', commands });

/** PC with the non-identifying `r` made by command (AC-16). */
const withR = (): Model => made(pc(), createR());

const cId = (model: ReadonlyModel) =>
  entityOf(model, 'c').attributes.find((a) => a.id === 'id')!;

const refusal = (text: string) => ({
  ok: false,
  code: 'validation',
  message: broken(text),
  issues: [],
});

/** Saves `start` and the end of `command` on it; what the save wrote and removed. */
async function savedChanges(start: Model, command: unknown) {
  const fs = recordingFileSystem({
    'model.yaml': EMPTY_MANIFEST,
    ...Object.fromEntries(
      serializeModel(start).map((one) => [one.file, one.text]),
    ),
  });
  const model = (await loadModel(fs, '')).model as Model;
  const editor = createEditor(model);
  succeeded(editor.execute(command));
  const changes = await writeChanges(fs, model, editor.model);
  return { changes, files: await adapterFiles(fs) };
}

describe('자식에서 고치는 FK', () => {
  test('a name: set.name on c.id gives what the rolename of r gives, from the same start', () => {
    const start = withR();
    const child = scenario(start, edit('c', 'id', { set: { name: '담당' } }));
    const relation = scenario(
      start,
      update('r', { rolenames: { id: { name: '담당' } } }),
    );
    expect(succeeded(child.result).issues).toEqual([]);
    expect(succeeded(relation.result).issues).toEqual([]);
    expect(entityOf(child.editor.model, 'c')).toEqual(
      entityOf(relation.editor.model, 'c'),
    );
    expect(cId(child.editor.model)).toEqual({
      id: 'id',
      name: '담당',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'id')],
      rolenamed: true,
    });
  });

  test('a physical name alone makes it rolenamed and keeps the name', () => {
    const { editor, result } = scenario(
      withR(),
      edit('c', 'id', { set: { physical: { name: 'MGR' } } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model)).toMatchObject({
      name: 'id',
      physical: { name: 'MGR' },
      rolenamed: true,
    });
  });

  test('the two ways differ when the source has a term and a physical name: set.name keeps them, rolenames take them away', async () => {
    // The example's order.cust_no: term cust_no, physical name CUST_NO, from customer.cust_no.
    const start = await exampleModel();
    const custNo = (model: ReadonlyModel) =>
      entityOf(model, 'order').attributes.find((a) => a.id === 'cust_no')!;
    const child = scenario(
      start,
      edit('order', 'cust_no', { set: { name: '담당' } }),
    );
    expect(succeeded(child.result).issues).toEqual([]);
    expect(custNo(child.editor.model)).toMatchObject({
      name: '담당',
      term: 'cust_no',
      physical: { name: 'CUST_NO' },
      rolenamed: true,
    });
    const relation = scenario(
      await exampleModel(),
      update('customer_places_order', {
        rolenames: { cust_no: { name: '담당' } },
      }),
    );
    expect(succeeded(relation.result).issues).toEqual([]);
    const named = custNo(relation.editor.model);
    expect(named.name).toBe('담당');
    expect('term' in named).toBe(false);
    expect('physical' in named).toBe(false);
  });

  test('the name of another attribute of c is taken too; back to the name of p.id it stays rolenamed', () => {
    const one = scenario(withR(), edit('c', 'id', { set: { name: 'seq' } }));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(cId(one.editor.model)).toMatchObject({
      name: 'seq',
      rolenamed: true,
    });
    const two = step(one.editor, edit('c', 'id', { set: { name: 'id' } }));
    expect(succeeded(two.result).issues).toEqual([]);
    expect(cId(two.editor.model)).toMatchObject({
      name: 'id',
      rolenamed: true,
    });
  });

  test('set.name then clearRolenames in one batch changes nothing: the same model, no undo step', () => {
    const start = withR();
    const { editor, result } = scenario(
      start,
      batch(
        edit('c', 'id', { set: { name: '담당' } }),
        update('r', { clearRolenames: ['id'] }),
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model).toBe(start);
    expect(editor.canUndo).toBe(false);
  });

  test('a set.name that gives the source’s name changes nothing', () => {
    const start = withR();
    const { editor, result } = scenario(
      start,
      edit('c', 'id', { set: { name: 'id' } }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model).toBe(start);
  });

  test('once rolenamed, the name of p.id does not reach c.id and its type does; clearRolenames gives the name back', () => {
    const named = made(withR(), edit('c', 'id', { set: { name: '담당' } }));
    const renamed = scenario(named, edit('p', 'id', { set: { name: '번호' } }));
    expect(succeeded(renamed.result).issues).toEqual([]);
    expect(cId(renamed.editor.model).name).toBe('담당');
    const typed = step(
      renamed.editor,
      edit('p', 'id', { set: { type: { base: 'string', length: 9 } } }),
    );
    expect(succeeded(typed.result).issues).toEqual([]);
    expect(cId(typed.editor.model)).toMatchObject({
      name: '담당',
      type: { base: 'string', length: 9 },
    });
    const cleared = step(typed.editor, update('r', { clearRolenames: ['id'] }));
    expect(succeeded(cleared.result).issues).toEqual([]);
    const back = cId(cleared.editor.model);
    expect(back.name).toBe('번호');
    expect('rolenamed' in back).toBe(false);
  });

  test('a rolenamed attribute renamed and cleared in one batch is a changed command', () => {
    const named = made(withR(), edit('c', 'id', { set: { name: '담당' } }));
    const { editor, result } = scenario(
      named,
      batch(
        edit('c', 'id', { set: { name: '맡음' } }),
        update('r', { clearRolenames: ['id'] }),
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.canUndo).toBe(true);
    expect(cId(editor.model)).toEqual(cId(withR()));
  });

  test('set.type and set.scope are refused with the type-field message', () => {
    for (const set of [
      { type: { base: 'string', length: 9 } },
      { domain: 'code' },
      { scope: 'physical' },
      { physical: { types: { postgresql: 'bigint' } } },
    ]) {
      const { result } = scenario(withR(), edit('c', 'id', { set }));
      expect(result).toEqual(
        refusal(
          'attribute "id" of entity "c" is migrated: its type follows the parent attribute and its scope follows its relationship',
        ),
      );
    }
  });

  test('set.type with set.name is the type-field message (types and scope come first)', () => {
    const { result } = scenario(
      withR(),
      edit('c', 'id', {
        set: { name: '담당', nullable: true, type: { base: 'decimal' } },
      }),
    );
    expect(result).toEqual(
      refusal(
        'attribute "id" of entity "c" is migrated: its type follows the parent attribute and its scope follows its relationship',
      ),
    );
  });

  test('definition, note and ext are F03 edits and take no condition, a stale origin or not', () => {
    const { editor, result } = scenario(
      withR(),
      edit('c', 'id', {
        set: { definition: '담당자.', note: 'n', ext: { a: 1 } },
      }),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model)).toMatchObject({
      definition: '담당자.',
      note: 'n',
      ext: { a: 1 },
    });
    expect('rolenamed' in cId(editor.model)).toBe(false);
  });
});

describe('자식에서 고치는 FK: nullable', () => {
  test('nullable true writes cardinality.parent zero-or-one on r; c.id loses its nullable key; the save writes both files', async () => {
    const start = withR();
    const one = scenario(start, edit('c', 'id', { set: { nullable: true } }));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(relationshipOf(one.editor.model, 'r')!.cardinality).toEqual({
      parent: 'zero-or-one',
    });
    expect('nullable' in cId(one.editor.model)).toBe(false);
    const saved = await savedChanges(
      start,
      edit('c', 'id', { set: { nullable: true } }),
    );
    expect(saved.changes).toEqual({
      written: ['entities/c.yaml', 'relationships/r.yaml'],
      removed: [],
    });

    for (const back of [
      edit('c', 'id', { set: { nullable: false } }),
      update('r', { unset: ['cardinality'] }),
    ]) {
      const two = step(one.editor, back);
      expect(succeeded(two.result).issues).toEqual([]);
      expect('cardinality' in relationshipOf(two.editor.model, 'r')!).toBe(
        false,
      );
      expect(cId(two.editor.model).nullable).toBe(false);
      succeeded(one.editor.undo());
    }
  });

  test('nullable unset is nullable true; a value it has already changes nothing', () => {
    const start = withR();
    const one = scenario(start, edit('c', 'id', { unset: ['nullable'] }));
    expect(relationshipOf(one.editor.model, 'r')!.cardinality).toEqual({
      parent: 'zero-or-one',
    });
    const same = scenario(start, edit('c', 'id', { set: { nullable: false } }));
    expect(succeeded(same.result).issues).toEqual([]);
    expect(same.editor.model).toBe(start);
    const optional = one.editor.model as Model;
    const again = scenario(
      optional,
      edit('c', 'id', { set: { nullable: true } }),
    );
    expect(again.editor.model).toBe(optional);
  });

  test('the other cardinality keys stay: true adds parent alone, false takes it alone away', () => {
    const start = made(
      pc(),
      createR({ cardinality: { child: 'exactly', count: 2 } }),
    );
    const one = scenario(start, edit('c', 'id', { set: { nullable: true } }));
    expect(succeeded(one.result).issues).toEqual([]);
    expect(relationshipOf(one.editor.model, 'r')!.cardinality).toEqual({
      parent: 'zero-or-one',
      child: 'exactly',
      count: 2,
    });
    const two = step(one.editor, edit('c', 'id', { set: { nullable: false } }));
    expect(succeeded(two.result).issues).toEqual([]);
    expect(relationshipOf(two.editor.model, 'r')!.cardinality).toEqual({
      child: 'exactly',
      count: 2,
    });
  });

  test('a composite key: c.nm made nullable takes c.id along; a c.id a second required link shares stays false and is refused itself', () => {
    const composite = handModel({
      entities: [
        entity('p', ['id', 'nm'], [['pk', 'primary', ['nm', 'id']]]),
        entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
      ],
    });
    const start = made(composite, createR());
    const one = scenario(start, edit('c', 'nm', { set: { nullable: true } }));
    expect(succeeded(one.result).issues).toEqual([]);
    const c = entityOf(one.editor.model, 'c');
    expect(c.attributes.map((a) => [a.id, a.nullable])).toEqual([
      ['seq', undefined],
      ['nm', undefined],
      ['id', undefined],
    ]);

    // b takes p's key by an identifying link; r2 (b → c, required) selects b.ak [id].
    const shared = made(
      handModel({
        entities: [...composite.entities, entity('b', [])],
      }),
      createR(),
      {
        type: 'relationship.create',
        id: 'p_b',
        kind: 'identifying',
        parent: 'p',
        child: 'b',
      },
      {
        type: 'key.create',
        entity: 'b',
        id: 'ak',
        kind: 'alternate',
        attributes: ['id'],
      },
      {
        type: 'relationship.create',
        id: 'r2',
        kind: 'non-identifying',
        parent: 'b',
        child: 'c',
        parentKey: 'ak',
      },
    );
    expect(cId(shared).migratedFrom).toEqual([
      from('r', 'id'),
      from('r2', 'id'),
    ]);
    const nm = scenario(shared, edit('c', 'nm', { set: { nullable: true } }));
    expect(succeeded(nm.result).issues).toEqual([]);
    const after = entityOf(nm.editor.model, 'c');
    expect('nullable' in after.attributes.find((a) => a.id === 'nm')!).toBe(
      false,
    );
    expect(cId(nm.editor.model).nullable).toBe(false);
    const id = scenario(shared, edit('c', 'id', { set: { nullable: true } }));
    expect(id.result).toEqual(
      refusal(
        'attribute "id" of entity "c" is shared by relationships "r", "r2": set the cardinality on the relationship',
      ),
    );
  });
});

describe('자식에서 고치는 FK: 묶음', () => {
  const toNm = {
    type: 'key.update',
    entity: 'p',
    id: 'pk',
    set: { attributes: ['nm'] },
  };

  test('renamed, then the key of p moved from id to nm: c.id goes with its name, c.nm is a plain target', () => {
    const { editor, result } = scenario(
      withR(),
      batch(edit('c', 'id', { set: { name: '담당' } }), toNm),
    );
    expect(succeeded(result).issues).toEqual([]);
    const c = entityOf(editor.model, 'c');
    expect(c.attributes.map((a) => a.id)).toEqual(['seq', 'nm']);
    expect(c.attributes[1]).toEqual({
      id: 'nm',
      name: 'nm',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'nm')],
    });
  });

  test('nullable, then the same key change: the cardinality stays on r and c.nm has no nullable key', () => {
    const { editor, result } = scenario(
      withR(),
      batch(edit('c', 'id', { set: { nullable: true } }), toNm),
    );
    expect(succeeded(result).issues).toEqual([]);
    const nm = entityOf(editor.model, 'c').attributes[1]!;
    expect(nm.id).toBe('nm');
    expect('nullable' in nm).toBe(false);
  });

  test('the other order: the second sub-command does not find c.id', () => {
    for (const set of [{ name: '담당' }, { nullable: true }]) {
      const { editor, result } = scenario(
        withR(),
        batch(toNm, edit('c', 'id', { set })),
      );
      expect(result).toEqual({
        ok: false,
        code: 'not-found',
        message: 'commands[1]: attribute "id" does not exist in entity "c"',
        issues: [],
        index: 1,
      });
      expect(editor.canUndo).toBe(false);
    }
  });

  test('an id used again: the new target takes the emptied id nm, and the edit after it changes the new one', () => {
    const start = made(
      pc(),
      createR({ rolenames: { id: { name: '담당', id: 'nm' } } }),
    );
    expect(entityOf(start, 'c').attributes[1]).toMatchObject({
      id: 'nm',
      name: '담당',
      migratedFrom: [from('r', 'id')],
    });
    const { editor, result } = scenario(
      start,
      batch(toNm, edit('c', 'nm', { set: { name: '이름' } })),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes[1]).toEqual({
      id: 'nm',
      name: '이름',
      type: { base: 'integer' },
      nullable: false,
      migratedFrom: [from('r', 'nm')],
      rolenamed: true,
    });
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
  });
});

describe('자식에서 고치는 FK: 거부', () => {
  test('an identifying link’s target and a member’s are always NOT NULL', () => {
    const identifying = made(pc(), createR({ kind: 'identifying' }));
    expect(
      scenario(identifying, edit('c', 'id', { set: { nullable: true } }))
        .result,
    ).toEqual(
      refusal(
        'attribute "id" of entity "c" is always NOT NULL: "r" is identifying',
      ),
    );
    const member = made(pc(), {
      type: 'subtype.create',
      supertype: 'p',
      members: [{ entity: 'c', id: 'm' }],
    });
    expect(
      scenario(member, edit('c', 'id', { set: { nullable: true } })).result,
    ).toEqual(
      refusal(
        'attribute "id" of entity "c" is always NOT NULL: "m" is identifying',
      ),
    );
  });

  test('a member’s attribute takes no name: the member message', () => {
    const member = made(pc(), {
      type: 'subtype.create',
      supertype: 'p',
      members: [{ entity: 'c', id: 'm' }],
    });
    for (const set of [{ name: 'x' }, { physical: { name: 'X' } }]) {
      expect(scenario(member, edit('c', 'id', { set })).result).toEqual(
        refusal(
          'attribute "id" of entity "c" comes from subtype member "m", which takes no rolename',
        ),
      );
    }
  });

  test('an attribute of two sources (AC-07 합성 k.emp): names and nullable are the relationships’, both links named', () => {
    const k = made(
      handModel({
        entities: [
          entity('e', ['emp'], [['pk', 'primary', ['emp']]]),
          entity('s', ['sno']),
          entity('k', []),
        ],
      }),
      {
        type: 'relationship.create',
        id: 'e_s',
        kind: 'identifying',
        parent: 'e',
        child: 's',
      },
      {
        type: 'key.update',
        entity: 's',
        id: 'pk',
        set: { attributes: ['emp', 'sno'] },
      },
      {
        type: 'relationship.create',
        id: 'e_k',
        kind: 'non-identifying',
        parent: 'e',
        child: 'k',
      },
      {
        type: 'relationship.create',
        id: 's_k',
        kind: 'identifying',
        parent: 's',
        child: 'k',
      },
    );
    expect(
      scenario(k, edit('k', 'emp', { set: { name: '사원' } })).result,
    ).toEqual(
      refusal(
        'attribute "emp" of entity "k" is shared by relationships "e_k", "s_k": set its names with rolenames on the relationship',
      ),
    );
    expect(
      scenario(k, edit('k', 'emp', { set: { nullable: true } })).result,
    ).toEqual(
      refusal(
        'attribute "emp" of entity "k" is shared by relationships "e_k", "s_k": set the cardinality on the relationship',
      ),
    );
  });

  // p has no key: r cannot be synced and c.id is frozen (R04 at the start).
  const frozen = () =>
    handModel({
      entities: [
        entity('p', ['id']),
        entity(
          'c',
          [
            'seq',
            attr('id', {
              name: '담당',
              nullable: false,
              migratedFrom: [from('r', 'id')],
              rolenamed: true,
            }),
          ],
          [['pk', 'primary', ['seq']]],
        ),
      ],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });

  test('a frozen target, rolenamed or not: its name and nullable cannot be changed', () => {
    for (const set of [{ name: 'x' }, { nullable: true }]) {
      const start = frozen();
      const { editor, result } = scenario(start, edit('c', 'id', { set }));
      expect(result).toEqual(
        refusal(
          'attribute "id" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
        ),
      );
      expect(editor.model).toBe(start);
    }
  });

  test('a stale origin: a many-to-many with a parentKey, or a link that is not there; c.x stays', () => {
    const m2m = () =>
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
          entity('c', [
            attr('x', { nullable: false, migratedFrom: [from('r', 'x')] }),
          ]),
        ],
        relationships: [
          rel('r', 'many-to-many', 'p', 'c', { parentKey: 'ak' }),
        ],
      });
    const missing = () =>
      handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity('c', [
            attr('x', { nullable: false, migratedFrom: [from('r', 'x')] }),
          ]),
        ],
      });
    for (const model of [m2m, missing]) {
      for (const set of [{ nullable: true }, { name: 'y' }]) {
        const start = model();
        const { editor, result } = scenario(start, edit('c', 'x', { set }));
        expect(result).toEqual(
          refusal(
            'attribute "x" of entity "c" has a stale origin "r" (x): resync or remove the relationship first',
          ),
        );
        expect(editor.model).toBe(start);
      }
    }
  });

  test('a rolenamed attribute of a relationship not there: its name is the stale message, its definition is accepted', () => {
    const start = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('c', [
          attr('cx', {
            name: '상위',
            migratedFrom: [from('gone', 'x')],
            rolenamed: true,
          }),
        ]),
      ],
    });
    expect(
      scenario(start, edit('c', 'cx', { set: { name: '하위' } })).result,
    ).toEqual(
      refusal(
        'attribute "cx" of entity "c" has a stale origin "gone" (x): resync or remove the relationship first',
      ),
    );
    const defined = scenario(
      start,
      edit('c', 'cx', { set: { definition: 'd' } }),
      { unreached: ['c'] },
    );
    expect(defined.result.ok).toBe(true);
  });

  test('a stale origin of any kind still refuses a type or a scope', () => {
    const start = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('c', [attr('x', { migratedFrom: [from('gone', 'x')] })]),
      ],
    });
    expect(
      scenario(start, edit('c', 'x', { set: { scope: 'logical' } })).result,
    ).toEqual(
      refusal(
        'attribute "x" of entity "c" is migrated: its type follows the parent attribute and its scope follows its relationship',
      ),
    );
  });

  test('the order of the conditions: two sources before frozen, frozen before stale, stale before the member or the identifying link', () => {
    // c.x: two sources, one of a broken link.
    const two = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('q', ['x']),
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
    expect(
      scenario(two, edit('c', 'x', { set: { name: 'y' } })).result,
    ).toEqual(
      refusal(
        'attribute "x" of entity "c" is shared by relationships "pc", "qc": set its names with rolenames on the relationship',
      ),
    );
    // One source of a link that cannot be synced: frozen and stale; frozen is told.
    const frozenStale = handModel({
      entities: [
        entity('p', ['x']),
        entity('c', [
          attr('x', { nullable: false, migratedFrom: [from('r', 'x')] }),
        ]),
      ],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    expect(
      scenario(frozenStale, edit('c', 'x', { set: { nullable: true } })).result,
    ).toEqual(
      refusal(
        'attribute "x" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
      ),
    );
    // A member whose supertype key no longer holds x: stale, not the member message.
    const member = handModel({
      entities: [
        entity('p', ['id', 'x'], [['pk', 'primary', ['id']]]),
        entity(
          'c',
          [
            attr('id', { nullable: false, migratedFrom: [from('m', 'id')] }),
            attr('x', { nullable: false, migratedFrom: [from('m', 'x')] }),
          ],
          [['pk', 'primary', ['id']]],
        ),
      ],
      subtypes: [sub('s', 'p', [['m', 'c']])],
    });
    for (const set of [{ name: 'y' }, { nullable: true }]) {
      expect(scenario(member, edit('c', 'x', { set })).result).toEqual(
        refusal(
          'attribute "x" of entity "c" has a stale origin "m" (x): resync or remove the relationship first',
        ),
      );
    }
  });
});

describe('자식에서 고치는 FK: 표시 없이 다른 이름', () => {
  test('a target with another name and no rolenamed (R06): resync writes the source’s name over it', () => {
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', [
          attr('id', {
            name: '다름',
            nullable: false,
            migratedFrom: [from('r', 'id')],
          }),
        ]),
      ],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const { editor, result } = scenario(start, update('r', { resync: true }));
    expect(succeeded(result).issues).toEqual([]);
    expect(cId(editor.model).name).toBe('id');
  });
});
