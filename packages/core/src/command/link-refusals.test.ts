import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AttributeData, Model } from '../model/types.js';
import { exampleModel, handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, pc, rel, sub } from '../testing/link-models.js';
import { zeroLinkWork } from '../testing/link-work.js';
import { broken, entityOf, scenario } from '../testing/link-scenario.js';
import type { CommandResult } from './types.js';
import { createEditor } from './editor.js';
import { reconcile } from './sync/reconcile.js';
import { noteWork } from './work.js';
import { Working } from './working.js';

vi.mock('./sync/reconcile.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sync/reconcile.js')>();
  return { ...actual, reconcile: vi.fn(actual.reconcile) };
});
vi.mock('./work.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./work.js')>();
  return { ...actual, noteWork: vi.fn() };
});

const actual = await vi.importActual<typeof import('./sync/reconcile.js')>(
  './sync/reconcile.js',
);

let zero = zeroLinkWork();

beforeEach(() => {
  vi.mocked(reconcile).mockReset();
  vi.mocked(reconcile).mockImplementation(actual.reconcile);
  zero = zeroLinkWork();
  vi.mocked(noteWork).mockReset();
  vi.mocked(noteWork).mockImplementation(zero.note);
});

// Plan decision 3: a link work kind is never reported with no cell.
afterEach(() => {
  expect(zero.seen).toEqual([]);
});

/** A command that is accepted on its own and changes nothing that matters, to go first in a batch. */
const NOTE = { type: 'entity.update', id: 'c', set: { note: 'n' } };

type Refused = Extract<CommandResult, { ok: false }>;

/**
 * The refusal of `command` on `model`, alone and as the second sub-command
 * of a batch after `first`: the same code, message and issues; in the batch
 * a handler's or a phase's refusal has the index and the prefix, the end
 * check's none (appendix B).
 */
function refusedBoth(
  model: () => Model,
  command: unknown,
  expected: Omit<Refused, 'ok'>,
  end = false,
  first: unknown = NOTE,
): void {
  expect(scenario(model(), command).result).toEqual({ ok: false, ...expected });
  const batched = scenario(model(), {
    type: 'batch',
    commands: [first, command],
  }).result;
  expect(batched).toEqual(
    end
      ? { ok: false, ...expected }
      : {
          ok: false,
          ...expected,
          message: `commands[1]: ${expected.message}`,
          index: 1,
        },
  );
}

const update = (id: string, extra: Record<string, unknown> = {}) => ({
  type: 'relationship.update',
  id,
  ...extra,
});

const create = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  kind: 'non-identifying',
  parent: 'p',
  child: 'c',
  ...extra,
});

/** PC with `r` (non-identifying) and its target `c.id` as data. */
const withR = () =>
  pc([rel('r', 'non-identifying', 'p', 'c')], {
    entities: [
      entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
      entity(
        'c',
        [
          'seq',
          attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
        ],
        [['pk', 'primary', ['seq']]],
      ),
    ],
  });

/**
 * `c.x` from `p.x` (`pc`) and `q.x` (`qc`, `q` without a key, so `qc`
 * cannot be synced and `c.x` is frozen): one R04 (AC-07 언 속성의 확인).
 */
const frozenModel = () =>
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

/** `withR` where two attributes of `c` hold (r, id): R04 found 2. */
const twoTargets = () =>
  handModel({
    entities: [
      entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
      entity('c', [
        attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
        attr('id2', {
          name: 'id',
          nullable: false,
          migratedFrom: [from('r', 'id')],
        }),
      ]),
    ],
    relationships: [rel('r', 'non-identifying', 'p', 'c')],
  });

const FROZEN_X = broken(
  'attribute "x" of entity "c" cannot be changed while relationship "qc" is broken: repair or remove it first',
);

describe('거부 문구: 관계와 서브타입', () => {
  test('not-found: a relationship that does not exist, for update and delete', () => {
    for (const command of [
      update('nope', { resync: true }),
      { type: 'relationship.delete', id: 'nope' },
    ]) {
      refusedBoth(withR, command, {
        code: 'not-found',
        message: 'relationship "nope" does not exist',
        issues: [],
      });
    }
  });

  test('not-found: the ends of a create, the parent first (appendix A)', () => {
    refusedBoth(withR, create({ parent: 'x', child: 'y' }), {
      code: 'not-found',
      message: 'entity "x" does not exist',
      issues: [],
    });
    refusedBoth(withR, create({ child: 'y' }), {
      code: 'not-found',
      message: 'entity "y" does not exist',
      issues: [],
    });
  });

  test('not-found: a rolename for an attribute the link does not migrate, or for a link that cannot be synced', () => {
    refusedBoth(withR, update('r', { rolenames: { nm: { name: 'x' } } }), {
      code: 'not-found',
      message: 'attribute "nm" is not in the key that "r" migrates',
      issues: [],
    });
    refusedBoth(
      frozenModel,
      update('qc', { rolenames: { x: { name: 'y' } } }),
      {
        code: 'not-found',
        message: 'attribute "x" is not in the key that "qc" migrates',
        issues: [],
      },
    );
  });

  test('ambiguous-target: two relationships of one id, and a relationship and a member of one id', () => {
    const twoRelationships = () =>
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('q', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', []),
        ],
        relationships: [
          rel('l', 'non-identifying', 'q', 'c'),
          {
            ...rel('l', 'non-identifying', 'p', 'c'),
            file: 'relationships/l2.yaml',
          },
        ],
      });
    const withMember = () =>
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', []),
          entity('m', []),
        ],
        relationships: [rel('l', 'many-to-many', 'p', 'c')],
        subtypes: [sub('st', 'p', [['l', 'm']])],
      });
    for (const model of [twoRelationships, withMember]) {
      for (const command of [
        update('l', { resync: true }),
        { type: 'relationship.delete', id: 'l' },
      ]) {
        refusedBoth(model, command, {
          code: 'ambiguous-target',
          message: 'relationship "l" is not unique in the model',
          issues: [],
        });
      }
    }
  });

  test('ambiguous-target: a rolename for a pair with two targets', () => {
    for (const command of [
      update('r', { rolenames: { id: { name: 'x' } } }),
      update('r', { clearRolenames: ['id'] }),
    ]) {
      refusedBoth(twoTargets, command, {
        code: 'ambiguous-target',
        message:
          'attribute "id" migrates through "r" to more than one attribute of entity "c"',
        issues: [],
      });
    }
  });

  test('id-taken: a relationship id in use', () => {
    refusedBoth(withR, create({ id: 'r' }), {
      code: 'id-taken',
      message: 'relationship id "r" is already used',
      issues: [],
    });
  });

  test('id-taken: the id of a new rolenamed target, and another id for a target there already', () => {
    refusedBoth(
      () => pc(),
      create({ rolenames: { id: { name: 'x', id: 'seq' } } }),
      {
        code: 'id-taken',
        message: 'attribute id "seq" is already used in entity "c"',
        issues: [],
      },
    );
    // c.t names (r, id) before r exists: it becomes r's target when r is made.
    const waiting = () =>
      pc([], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              'seq',
              attr('t', { nullable: false, migratedFrom: [from('r', 'id')] }),
            ],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
    refusedBoth(
      waiting,
      create({ id: 'r', rolenames: { id: { name: 'n', id: 'other' } } }),
      {
        code: 'id-taken',
        message:
          'attribute "t" of entity "c" keeps its id: a rolename id is only for a new attribute',
        issues: [],
      },
    );
  });

  test('validation: a frozen target cannot take a rolename, or lose one', () => {
    for (const command of [
      update('pc', { rolenames: { x: { name: 'y' } } }),
      update('pc', { clearRolenames: ['x'] }),
    ]) {
      refusedBoth(frozenModel, command, {
        code: 'validation',
        message: FROZEN_X,
        issues: [],
      });
    }
  });

  test('validation: away from identifying while a target is frozen', () => {
    const model = () =>
      handModel({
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
    for (const kind of ['non-identifying', 'many-to-many']) {
      refusedBoth(model, update('r', { set: { kind } }), {
        code: 'validation',
        message: broken(
          'attribute "id" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
        ),
        issues: [],
      });
    }
  });

  test('validation: sources that differ (the divergence message)', () => {
    const model = () =>
      handModel({
        entities: [
          entity('p', ['x'], [['pk', 'primary', ['x']]]),
          entity(
            'q',
            [attr('x', { type: { base: 'string', length: 9 } })],
            [['pk', 'primary', ['x']]],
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
    refusedBoth(model, update('pc', { resync: true }), {
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" would get different values from "pc" (p.x) and "qc" (q.x): give one of them a rolename',
      ),
      issues: [],
    });
  });

  test('validation: a migration into itself (a reconcile made to grow the key of a self-referencing entity)', () => {
    const model = () =>
      handModel({
        entities: [
          entity(
            'c',
            [
              'id',
              attr('up', {
                nullable: false,
                rolenamed: true,
                migratedFrom: [from('s', 'id')],
              }),
            ],
            [['pk', 'primary', ['id']]],
          ),
        ],
        relationships: [rel('s', 'non-identifying', 'c', 'c')],
      });
    let grown = 0;
    vi.mocked(reconcile).mockImplementation((input) => {
      const data = input.world.item('entities', input.entity).data as {
        attributes: AttributeData[];
        keys: { id: string; kind: string; attributes: string[] }[];
      };
      grown += 1;
      const id = `g${grown}`;
      return {
        ok: true,
        change: {
          attributes: [...data.attributes, attr(id)],
          keys: [
            {
              id: 'pk',
              kind: 'primary',
              attributes: [...data.keys[0]!.attributes, id],
            },
          ],
          keysChanged: true,
          keyAttributesChanged: true,
          primaryDropped: false,
          originsChanged: false,
        },
        unmade: [],
        diverged: [],
        frozen: [],
      };
    });
    refusedBoth(model, update('s', { resync: true }), {
      code: 'validation',
      message: broken('the key of entity "c" would migrate into itself'),
      issues: [],
    });
  });

  test('the rolename rows: name-clash and self-reference, refused by the end check without an index', () => {
    const clash = () =>
      pc([], {
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            ['seq', attr('cid', { name: 'id' })],
            [['pk', 'primary', ['seq']]],
          ),
        ],
      });
    const issue = (link: string, text: string) => ({
      rule: 'R04' as const,
      severity: 'error' as const,
      file: `relationships/${link}.yaml`,
      path: '',
      message: `"${link}": ${text} (found 0)`,
    });
    refusedBoth(
      clash,
      create({ id: 'r' }),
      {
        code: 'validation',
        message: broken(
          'relationship "r" needs a rolename for "p.id" in entity "c": attribute "cid" is already named "id"; for example name "p id"',
        ),
        issues: [
          issue('r', 'p.id must migrate to exactly one attribute of "c"'),
        ],
      },
      true,
    );
    refusedBoth(
      () => pc(),
      create({ id: 'r', child: 'p' }),
      {
        code: 'validation',
        message: broken(
          'relationship "r" needs a rolename for "p.id": a self-reference needs one',
        ),
        issues: [
          issue('r', 'p.id must migrate to exactly one attribute of "p"'),
        ],
      },
      true,
    );
  });

  test('the example’s c_c: the message of appendix B word for word', async () => {
    const model = await exampleModel();
    const { result } = scenario(model, {
      type: 'relationship.create',
      id: 'c_c',
      kind: 'non-identifying',
      parent: 'category',
      child: 'category',
    });
    expect(result).toMatchObject({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: relationship "c_c" needs a rolename for "category.ctgr_no": a self-reference needs one',
    });
  });

  describe('the order of the rolename conditions (FR-05, appendix A)', () => {
    test('clearRolenames before rolenames', () => {
      refusedBoth(
        frozenModel,
        update('pc', {
          clearRolenames: ['nope'],
          rolenames: { x: { name: 'y' } },
        }),
        {
          code: 'not-found',
          message: 'attribute "nope" is not in the key that "pc" migrates',
          issues: [],
        },
      );
      refusedBoth(
        frozenModel,
        update('pc', {
          clearRolenames: ['x'],
          rolenames: { nope: { name: 'y' } },
        }),
        { code: 'validation', message: FROZEN_X, issues: [] },
      );
    });

    test('rolenames in the order of the keys of the copy: integer-like keys first', () => {
      refusedBoth(
        frozenModel,
        update('pc', {
          rolenames: { nope: { name: 'y' }, x: { name: 'z' } },
        }),
        {
          code: 'not-found',
          message: 'attribute "nope" is not in the key that "pc" migrates',
          issues: [],
        },
      );
      refusedBoth(
        frozenModel,
        update('pc', {
          rolenames: { x: { name: 'z' }, nope: { name: 'y' } },
        }),
        { code: 'validation', message: FROZEN_X, issues: [] },
      );
      refusedBoth(
        frozenModel,
        update('pc', { rolenames: { zz: { name: 'y' }, '9': { name: 'z' } } }),
        {
          code: 'not-found',
          message: 'attribute "9" is not in the key that "pc" migrates',
          issues: [],
        },
      );
    });

    test('for one attribute: not-found, then ambiguous-target, then the frozen target', () => {
      refusedBoth(
        twoTargets,
        update('r', { rolenames: { id: { name: 'x' }, nm: { name: 'y' } } }),
        {
          code: 'ambiguous-target',
          message:
            'attribute "id" migrates through "r" to more than one attribute of entity "c"',
          issues: [],
        },
      );
      refusedBoth(
        twoTargets,
        update('r', { rolenames: { nm: { name: 'y' }, id: { name: 'x' } } }),
        {
          code: 'not-found',
          message: 'attribute "nm" is not in the key that "r" migrates',
          issues: [],
        },
      );
    });

    test('a rolename refusal comes after the lookups and the shared id', () => {
      refusedBoth(withR, update('nope', { rolenames: { nm: { name: 'x' } } }), {
        code: 'not-found',
        message: 'relationship "nope" does not exist',
        issues: [],
      });
    });
  });
});

describe('관계 명령: 감시', () => {
  test('an update that marks nothing reconciles nothing, and a fixable divergence (R06) stays', () => {
    // c.id is named otherwise than p.id: R06, which a reconcile would repair.
    const model = () =>
      handModel({
        entities: [
          entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
          entity(
            'c',
            [
              'seq',
              attr('id', {
                name: 'other',
                nullable: false,
                migratedFrom: [from('r', 'id')],
              }),
            ],
            [['pk', 'primary', ['seq']]],
          ),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
    for (const set of [
      { verbPhrase: { parentToChild: 'x' } },
      { referentialIntegrity: { parentDelete: 'cascade' } },
      { cardinality: { child: 'one-or-more' } },
    ]) {
      const start = model();
      const editor = createEditor(start);
      vi.mocked(reconcile).mockClear();
      expect(editor.execute(update('r', { set })).ok).toBe(true);
      // Counted before the scenario checks, which reconcile every entity once more.
      expect(vi.mocked(reconcile)).not.toHaveBeenCalled();
      expect(editor.model.entities[1]).toBe(start.entities[1]);
      expect(
        scenario(model(), update('r', { set }), { unreached: ['c'] }).result.ok,
      ).toBe(true);
    }
    const repaired = scenario(model(), update('r', { resync: true }));
    expect(succeeded(repaired.result).issues).toEqual([]);
    expect(entityOf(repaired.editor.model, 'c').attributes[1]!.name).toBe('id');
  });

  test('a rolename does not leak to the next sub-command: made again under the id without one, the target is no rolename', () => {
    const { editor, result } = scenario(pc(), {
      type: 'batch',
      commands: [
        create({ id: 'r', rolenames: { id: { name: '담당' } } }),
        { type: 'relationship.delete', id: 'r' },
        create({ id: 'r' }),
      ],
    });
    expect(succeeded(result).issues).toEqual([]);
    const target = entityOf(editor.model, 'c').attributes[1]!;
    expect(target).toMatchObject({ id: 'id', name: 'id' });
    expect('rolenamed' in target).toBe(false);
  });

  test('a shared link id is refused before any working-state change', () => {
    const model = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', []),
        entity('m', []),
      ],
      relationships: [rel('l', 'many-to-many', 'p', 'c')],
      subtypes: [sub('st', 'p', [['l', 'm']])],
    });
    const names = [
      'own',
      'append',
      'remove',
      'replace',
      'removeEdges',
      'putReconciled',
      'mark',
      'giveRolenames',
    ] as const;
    const spies = names.map((name) => vi.spyOn(Working.prototype, name));
    try {
      const editor = createEditor(model);
      for (const command of [
        update('l', { resync: true, set: { name: 'x' } }),
        { type: 'relationship.delete', id: 'l' },
      ]) {
        expect(editor.execute(command)).toMatchObject({
          ok: false,
          code: 'ambiguous-target',
        });
      }
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
