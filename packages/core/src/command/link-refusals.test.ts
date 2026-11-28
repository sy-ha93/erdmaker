import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AttributeData, Model } from '../model/types.js';
import { exampleModel, handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, pc, rel, sub } from '../testing/link-models.js';
import { zeroLinkWork } from '../testing/link-work.js';
import {
  broken,
  entityOf,
  scenario as play,
} from '../testing/link-scenario.js';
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

/** Every refusal a scenario of this file met, for the rows of appendix B. */
const met: Refused[] = [];

/** `scenario` of the F04 helpers, its refusal kept in `met`. */
const scenario: typeof play = (...args) => {
  const ran = play(...args);
  if (!ran.result.ok) met.push(ran.result);
  return ran;
};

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

  test('validation: an item that would not load back (FR-09 (다)), refused by the end check without an index', () => {
    // (나) alone would name the R02 of c, whose origin's relationship the
    // schema error takes out of the cross-file rules.
    const optional = () =>
      pc(
        [
          rel('r', 'non-identifying', 'p', 'c', {
            cardinality: { parent: 'zero-or-one' },
          }),
        ],
        {
          entities: [
            entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
            entity(
              'c',
              ['seq', attr('id', { migratedFrom: [from('r', 'id')] })],
              [['pk', 'primary', ['seq']]],
            ),
          ],
        },
      );
    const file = 'relationships/r.yaml';
    const then = '/ must match "then" schema';
    refusedBoth(
      optional,
      update('r', { set: { kind: 'identifying' } }),
      {
        code: 'validation',
        message: broken(`${file}: ${then}`),
        issues: [
          { rule: 'schema', severity: 'error', file, path: '', message: then },
          {
            rule: 'schema',
            severity: 'error',
            file,
            path: '/cardinality/parent',
            message: '/cardinality/parent must be equal to constant',
          },
        ],
      },
      true,
    );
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

/** `s` (`id`, PK `[id]`), its member `sm` into `m` (migrated), and `n`, `c` without attributes. */
const withSubtype = (more: Partial<Model> = {}) =>
  handModel({
    entities: [
      entity('s', ['id'], [['pk', 'primary', ['id']]]),
      entity(
        'm',
        [attr('id', { nullable: false, migratedFrom: [from('sm', 'id')] })],
        [['pk', 'primary', ['id']]],
      ),
      entity('n', []),
      entity('c', []),
    ],
    subtypes: [sub('st', 's', [['sm', 'm']])],
    ...more,
  });

const member = (type: string, extra: Record<string, unknown> = {}) => ({
  type: `subtype.${type}`,
  subtype: 'st',
  ...extra,
});

/** `withSubtype` where `sm` is also the id of a relationship: a shared link id. */
const sharedMember = () =>
  withSubtype({ relationships: [rel('sm', 'many-to-many', 'n', 'c')] });

describe('거부 문구: 서브타입과 멤버', () => {
  test('not-found: a subtype that does not exist, for each command on one', () => {
    for (const command of [
      { type: 'subtype.update', id: 'nope', set: { completeness: 'complete' } },
      { type: 'subtype.delete', id: 'nope' },
      member('addMember', { subtype: 'nope', entity: 'n' }),
      member('updateMember', { subtype: 'nope', id: 'sm', resync: true }),
      member('removeMember', { subtype: 'nope', id: 'sm' }),
    ]) {
      refusedBoth(withSubtype, command, {
        code: 'not-found',
        message: 'subtype "nope" does not exist',
        issues: [],
      });
    }
  });

  test('not-found: a member that is not in the subtype, and a before that is not', () => {
    for (const command of [
      member('updateMember', { id: 'nope', resync: true }),
      member('removeMember', { id: 'nope' }),
      member('addMember', { entity: 'n', before: 'nope' }),
    ]) {
      refusedBoth(withSubtype, command, {
        code: 'not-found',
        message: 'member "nope" does not exist in subtype "st"',
        issues: [],
      });
    }
  });

  test('the lookups of subtype.create: the supertype, then the entities of the members in their order', () => {
    const create = (supertype: string, entities: string[]) => ({
      type: 'subtype.create',
      supertype,
      members: entities.map((one) => ({ entity: one })),
    });
    refusedBoth(withSubtype, create('x', ['y']), {
      code: 'not-found',
      message: 'entity "x" does not exist',
      issues: [],
    });
    refusedBoth(withSubtype, create('s', ['n', 'y', 'z']), {
      code: 'not-found',
      message: 'entity "y" does not exist',
      issues: [],
    });
  });

  test('the lookups of a member command: subtype, entity, before, then id', () => {
    refusedBoth(
      withSubtype,
      member('addMember', { subtype: 'nope', entity: 'nope', before: 'nope' }),
      {
        code: 'not-found',
        message: 'subtype "nope" does not exist',
        issues: [],
      },
    );
    refusedBoth(
      withSubtype,
      member('addMember', { entity: 'nope', before: 'nope' }),
      {
        code: 'not-found',
        message: 'entity "nope" does not exist',
        issues: [],
      },
    );
    refusedBoth(
      withSubtype,
      member('addMember', { entity: 'n', before: 'nope', id: 'sm' }),
      {
        code: 'not-found',
        message: 'member "nope" does not exist in subtype "st"',
        issues: [],
      },
    );
  });

  test('ambiguous-target: two subtypes of one id, and two members of one id in a subtype', () => {
    const twoSubtypes = () =>
      withSubtype({
        subtypes: [
          sub('st', 's', [['sm', 'm']]),
          { ...sub('st', 's', [['sn', 'n']]), file: 'subtypes/st2.yaml' },
        ],
      });
    for (const command of [
      { type: 'subtype.delete', id: 'st' },
      { type: 'subtype.update', id: 'st', set: { completeness: 'complete' } },
      member('removeMember', { id: 'sm' }),
    ]) {
      refusedBoth(twoSubtypes, command, {
        code: 'ambiguous-target',
        message: 'subtype "st" is not unique in the model',
        issues: [],
      });
    }
    const twoMembers = () =>
      withSubtype({
        subtypes: [
          sub('st', 's', [
            ['sm', 'm'],
            ['sm', 'n'],
          ]),
        ],
      });
    for (const command of [
      member('removeMember', { id: 'sm' }),
      member('updateMember', { id: 'sm', resync: true }),
      member('addMember', { entity: 'c', before: 'sm' }),
    ]) {
      refusedBoth(twoMembers, command, {
        code: 'ambiguous-target',
        message: 'member "sm" is not unique in subtype "st"',
        issues: [],
      });
    }
  });

  test('ambiguous-target: a member id that is a relationship’s too, before id-taken', () => {
    for (const command of [
      member('updateMember', { id: 'sm', resync: true }),
      member('removeMember', { id: 'sm' }),
      { type: 'subtype.delete', id: 'st' },
      member('addMember', { entity: 'n', before: 'sm', id: 'sm' }),
    ]) {
      refusedBoth(sharedMember, command, {
        code: 'ambiguous-target',
        message: 'relationship "sm" is not unique in the model',
        issues: [],
      });
    }
  });

  test('not-found first: a missing subtype or member beside a shared member id (AC-01)', () => {
    refusedBoth(
      sharedMember,
      member('updateMember', { subtype: 'nope', id: 'sm', resync: true }),
      {
        code: 'not-found',
        message: 'subtype "nope" does not exist',
        issues: [],
      },
    );
    refusedBoth(sharedMember, member('removeMember', { id: 'nope' }), {
      code: 'not-found',
      message: 'member "nope" does not exist in subtype "st"',
      issues: [],
    });
  });

  test('id-taken: a member id in the namespace of links, a subtype id first', () => {
    for (const id of ['sm', 'r']) {
      refusedBoth(
        () =>
          withSubtype({ relationships: [rel('r', 'many-to-many', 'n', 'c')] }),
        member('addMember', { entity: 'n', id }),
        {
          code: 'id-taken',
          message: `member id "${id}" is already used`,
          issues: [],
        },
      );
    }
    refusedBoth(
      withSubtype,
      {
        type: 'subtype.create',
        supertype: 's',
        id: 'st',
        members: [{ entity: 'n', id: 'sm' }],
      },
      {
        code: 'id-taken',
        message: 'subtype id "st" is already used',
        issues: [],
      },
    );
    refusedBoth(
      withSubtype,
      {
        type: 'subtype.create',
        supertype: 's',
        members: [
          { entity: 'n', id: 'a' },
          { entity: 'c', id: 'sm' },
        ],
      },
      {
        code: 'id-taken',
        message: 'member id "sm" is already used',
        issues: [],
      },
    );
  });

  test('validation: a member taken out while another origin freezes its target (FR-07 (2))', () => {
    // m.id comes from sm and from qm; q has no key, so qm cannot be synced.
    const model = () =>
      handModel({
        entities: [
          entity('s', ['id'], [['pk', 'primary', ['id']]]),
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
          entity('c', []),
        ],
        relationships: [rel('qm', 'non-identifying', 'q', 'm')],
        subtypes: [sub('st', 's', [['sm', 'm']])],
      });
    for (const command of [
      member('removeMember', { id: 'sm' }),
      { type: 'subtype.delete', id: 'st' },
    ]) {
      refusedBoth(model, command, {
        code: 'validation',
        message: broken(
          'attribute "id" of entity "m" cannot be changed while relationship "qm" is broken: repair or remove it first',
        ),
        issues: [],
      });
    }
  });

  test('the member row: a member whose attribute has the name, refused by the end check without an index', () => {
    const clash = () =>
      handModel({
        entities: [
          entity('s', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', [attr('mid', { name: 'id' })]),
        ],
      });
    refusedBoth(
      clash,
      {
        type: 'subtype.create',
        supertype: 's',
        members: [{ entity: 'c', id: 'sc' }],
      },
      {
        code: 'validation',
        message: broken(
          'subtype member "sc" cannot migrate "s.id" into entity "c": attribute "mid" is already named "id"; rename one of them',
        ),
        issues: [
          {
            rule: 'R04',
            severity: 'error',
            file: 'subtypes/s_type.yaml',
            path: '/members/0',
            message:
              '"sc": s.id must migrate to exactly one attribute of "c" (found 0)',
          },
        ],
      },
      true,
    );
  });
});

describe('서브타입 명령: 감시', () => {
  test('a discriminatorValue alone, and completeness or exclusivity, reconcile nothing', () => {
    for (const command of [
      member('updateMember', { id: 'sm', set: { discriminatorValue: 'X' } }),
      member('updateMember', { id: 'sm', unset: ['discriminatorValue'] }),
      {
        type: 'subtype.update',
        id: 'st',
        set: { completeness: 'complete', exclusivity: 'inclusive' },
      },
      { type: 'subtype.update', id: 'st', set: { discriminator: 'id' } },
    ]) {
      const start = withSubtype();
      const editor = createEditor(start);
      vi.mocked(reconcile).mockClear();
      expect(editor.execute(command).ok).toBe(true);
      expect(vi.mocked(reconcile)).not.toHaveBeenCalled();
      expect(editor.model.entities).toBe(start.entities);
    }
  });

  test('resync on a member, and a scope of the subtype, mark the member entity', () => {
    for (const command of [
      member('updateMember', { id: 'sm', resync: true }),
      { type: 'subtype.update', id: 'st', set: { scope: 'logical' } },
    ]) {
      const editor = createEditor(withSubtype());
      vi.mocked(reconcile).mockClear();
      expect(editor.execute(command).ok).toBe(true);
      const reached = vi
        .mocked(reconcile)
        .mock.calls.map(([input]) => input.entity);
      expect(new Set(reached)).toEqual(new Set([1]));
    }
  });

  test('a shared member id is refused before any working-state change', () => {
    const names = [
      'own',
      'append',
      'remove',
      'replace',
      'insertSubtypeMember',
      'removeSubtypeMember',
      'removeEdges',
      'putReconciled',
      'mark',
    ] as const;
    const spies = names.map((name) => vi.spyOn(Working.prototype, name));
    try {
      const editor = createEditor(sharedMember());
      for (const command of [
        member('updateMember', { id: 'sm', set: { discriminatorValue: 1 } }),
        member('removeMember', { id: 'sm' }),
        { type: 'subtype.delete', id: 'st' },
        member('addMember', { entity: 'n', before: 'sm' }),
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

const edit = (
  entityId: string,
  id: string,
  extra: Record<string, unknown>,
) => ({ type: 'attribute.update', entity: entityId, id, ...extra });

/** `withR` with `r` identifying and `c.id` in the primary key. */
const identifyingR = () =>
  handModel({
    entities: [
      entity('p', ['id', 'nm'], [['pk', 'primary', ['id']]]),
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

/** `c.id` from the member `m` of `s` (supertype `p`). */
const memberModel = () =>
  handModel({
    entities: [
      entity('p', ['id'], [['pk', 'primary', ['id']]]),
      entity(
        'c',
        [attr('id', { nullable: false, migratedFrom: [from('m', 'id')] })],
        [['pk', 'primary', ['id']]],
      ),
    ],
    subtypes: [sub('s', 'p', [['m', 'c']])],
  });

/** `c.x` merged from `pc` (p.x) and `p2c` (p2.x, whose x has p.x as root). */
const sharedModel = () =>
  handModel({
    entities: [
      entity('p', ['x'], [['pk', 'primary', ['x']]]),
      entity(
        'p2',
        [attr('x', { nullable: false, migratedFrom: [from('pp2', 'x')] })],
        [['pk', 'primary', ['x']]],
      ),
      entity('c', [
        attr('x', {
          nullable: false,
          migratedFrom: [from('p2c', 'x'), from('pc', 'x')],
        }),
      ]),
    ],
    relationships: [
      rel('p2c', 'non-identifying', 'p2', 'c'),
      rel('pc', 'non-identifying', 'p', 'c'),
      rel('pp2', 'identifying', 'p', 'p2'),
    ],
  });

/** `c.x` with the stale origin `(gone, x)` only. */
const staleModel = () =>
  handModel({
    entities: [
      entity('p', ['x'], [['pk', 'primary', ['x']]]),
      entity('c', [
        attr('x', { nullable: false, migratedFrom: [from('gone', 'x')] }),
      ]),
    ],
  });

describe('거부 문구: 자식에서 고치는 FK', () => {
  test('validation: a frozen attribute’s name or nullable (FR-07)', () => {
    // p has no key: r cannot be synced and c.id, of its one origin, is frozen.
    const frozenOne = () =>
      handModel({
        entities: [
          entity('p', ['id']),
          entity('c', [
            attr('id', { nullable: false, migratedFrom: [from('r', 'id')] }),
          ]),
        ],
        relationships: [rel('r', 'non-identifying', 'p', 'c')],
      });
    for (const set of [{ name: 'y' }, { nullable: true }]) {
      refusedBoth(frozenOne, edit('c', 'id', { set }), {
        code: 'validation',
        message: broken(
          'attribute "id" of entity "c" cannot be changed while relationship "r" is broken: repair or remove it first',
        ),
        issues: [],
      });
    }
  });

  test('validation: a stale origin', () => {
    refusedBoth(staleModel, edit('c', 'x', { set: { name: 'y' } }), {
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" has a stale origin "gone" (x): resync or remove the relationship first',
      ),
      issues: [],
    });
  });

  test('validation: a migrated attribute’s type or scope', () => {
    refusedBoth(withR, edit('c', 'id', { set: { scope: 'logical' } }), {
      code: 'validation',
      message: broken(
        'attribute "id" of entity "c" is migrated: its type follows the parent attribute and its scope follows its relationship',
      ),
      issues: [],
    });
  });

  test('validation: an attribute two relationships share, for its names and for its nullable', () => {
    refusedBoth(sharedModel, edit('c', 'x', { set: { name: 'y' } }), {
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" is shared by relationships "p2c", "pc": set its names with rolenames on the relationship',
      ),
      issues: [],
    });
    refusedBoth(sharedModel, edit('c', 'x', { set: { nullable: true } }), {
      code: 'validation',
      message: broken(
        'attribute "x" of entity "c" is shared by relationships "p2c", "pc": set the cardinality on the relationship',
      ),
      issues: [],
    });
  });

  test('validation: the name of a member’s attribute', () => {
    refusedBoth(memberModel, edit('c', 'id', { set: { name: 'y' } }), {
      code: 'validation',
      message: broken(
        'attribute "id" of entity "c" comes from subtype member "m", which takes no rolename',
      ),
      issues: [],
    });
  });

  test('validation: the nullable of an identifying link’s target', () => {
    refusedBoth(identifyingR, edit('c', 'id', { set: { nullable: true } }), {
      code: 'validation',
      message: broken(
        'attribute "id" of entity "c" is always NOT NULL: "r" is identifying',
      ),
      issues: [],
    });
  });

  test('validation: a frozen attribute cannot follow (FR-04): p.x renamed in physical while qc is broken', () => {
    refusedBoth(
      frozenModel,
      edit('p', 'x', { set: { physical: { name: 'PX' } } }),
      {
        code: 'validation',
        message: broken(
          'attribute "x" of entity "c" cannot follow "pc" (p.x) because another relationship it comes from is broken: repair or remove that relationship first',
        ),
        issues: [],
      },
    );
  });

  test('the order FR-07 looks: the type fields and scope, then the names, then nullable', () => {
    // sharedModel: a name and a nullable are both refused; the names are told.
    expect(
      scenario(
        sharedModel(),
        edit('c', 'x', { set: { nullable: true, name: 'y' } }),
      ).result,
    ).toMatchObject({
      message: broken(
        'attribute "x" of entity "c" is shared by relationships "p2c", "pc": set its names with rolenames on the relationship',
      ),
    });
    // identifyingR: the name is accepted, the nullable refused.
    expect(
      scenario(
        identifyingR(),
        edit('c', 'id', { set: { name: 'y', nullable: true } }),
      ).result,
    ).toMatchObject({
      message: broken(
        'attribute "id" of entity "c" is always NOT NULL: "r" is identifying',
      ),
    });
    expect(
      scenario(
        identifyingR(),
        edit('c', 'id', { set: { name: 'y', type: { base: 'decimal' } } }),
      ).result,
    ).toMatchObject({
      message: broken(
        'attribute "id" of entity "c" is migrated: its type follows the parent attribute and its scope follows its relationship',
      ),
    });
  });
});

describe('F03 명령: 감시', () => {
  /** p → c non-identifying with its target, and p's own n outside any key. */
  const model = () =>
    handModel({
      entities: [
        entity('p', ['id', 'n'], [['pk', 'primary', ['id']]]),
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

  test('what marks nothing reconciles nothing: a value outside the keys, a move, a definition, a key attribute’s nullable or definition, a key move', () => {
    for (const command of [
      edit('p', 'n', { set: { name: 'nn', type: { base: 'string' } } }),
      edit('p', 'id', { set: { nullable: true, definition: 'd' } }),
      edit('p', 'id', { set: { note: 'x', ext: { a: 1 }, scope: 'both' } }),
      { type: 'attribute.move', entity: 'p', id: 'n', before: 'id' },
      { type: 'entity.update', id: 'p', set: { definition: 'd' } },
      {
        type: 'key.create',
        entity: 'c',
        id: 'ak',
        kind: 'alternate',
        attributes: ['seq'],
      },
      { type: 'attribute.create', entity: 'p', name: 'm' },
    ]) {
      const editor = createEditor(model());
      vi.mocked(reconcile).mockClear();
      expect(editor.execute(command).ok, JSON.stringify(command)).toBe(true);
      expect(
        vi.mocked(reconcile),
        JSON.stringify(command),
      ).not.toHaveBeenCalled();
    }
    const keys = handModel({
      entities: [
        entity(
          'p',
          ['id', 'n'],
          [
            ['pk', 'primary', ['id']],
            ['ak', 'alternate', ['n']],
          ],
        ),
      ],
    });
    const editor = createEditor(keys);
    vi.mocked(reconcile).mockClear();
    expect(
      editor.execute({ type: 'key.move', entity: 'p', id: 'ak', before: 'pk' })
        .ok,
    ).toBe(true);
    expect(vi.mocked(reconcile)).not.toHaveBeenCalled();
  });

  test('the key of an entity changed marks its children, not itself (FR-04 방향)', () => {
    const editor = createEditor(model());
    vi.mocked(reconcile).mockClear();
    expect(
      editor.execute({
        type: 'key.update',
        entity: 'c',
        id: 'pk',
        set: { attributes: ['seq', 'id'] },
      }).ok,
    ).toBe(true);
    expect(vi.mocked(reconcile)).not.toHaveBeenCalled();
  });

  test('entity.create of the parent a relationship names: the child is reconciled once; the R04 stays', () => {
    const start = handModel({
      entities: [entity('c', [])],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const editor = createEditor(start);
    vi.mocked(reconcile).mockClear();
    const done = editor.execute({ type: 'entity.create', id: 'p', name: 'p' });
    expect(done.ok).toBe(true);
    const ids = vi
      .mocked(reconcile)
      .mock.calls.map(([input]) =>
        String(editor.model.entities[input.entity]!.data.id),
      );
    expect(ids.filter((id) => id === 'c')).toHaveLength(1);
  });

  test('entity.delete with a shared link id is refused before any working-state change', () => {
    const shared = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('q', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', [
          attr('id', { nullable: false, migratedFrom: [from('l', 'id')] }),
        ]),
      ],
      relationships: [
        rel('l', 'non-identifying', 'q', 'c'),
        {
          ...rel('l', 'non-identifying', 'p', 'c'),
          file: 'relationships/l2.yaml',
        },
      ],
    });
    const names = [
      'own',
      'append',
      'remove',
      'replace',
      'removeEdges',
      'removeFromAreas',
      'removeNodes',
      'removeSubtypeMember',
      'putReconciled',
      'mark',
    ] as const;
    const spies = names.map((name) => vi.spyOn(Working.prototype, name));
    try {
      const editor = createEditor(shared);
      const model = editor.model;
      expect(editor.execute({ type: 'entity.delete', id: 'p' })).toEqual({
        ok: false,
        code: 'ambiguous-target',
        message: 'relationship "l" is not unique in the model',
        issues: [],
      });
      expect(editor.model).toBe(model);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});

/**
 * The rows of appendix B (one per message where a row has several), each
 * as the code and the message without the batch prefix and the F04 prefix.
 * Decision 6: every row is met by a real command in this file.
 */
const APPENDIX_B: readonly [row: string, code: string, text: RegExp][] = [
  [
    'not-found: relationship',
    'not-found',
    /^relationship "[^"]*" does not exist$/u,
  ],
  ['not-found: subtype', 'not-found', /^subtype "[^"]*" does not exist$/u],
  [
    'not-found: member',
    'not-found',
    /^member "[^"]*" does not exist in subtype "[^"]*"$/u,
  ],
  [
    'not-found: a rolename outside the key',
    'not-found',
    /^attribute "[^"]*" is not in the key that "[^"]*" migrates$/u,
  ],
  [
    'ambiguous-target: subtype',
    'ambiguous-target',
    /^subtype "[^"]*" is not unique in the model$/u,
  ],
  [
    'ambiguous-target: member',
    'ambiguous-target',
    /^member "[^"]*" is not unique in subtype "[^"]*"$/u,
  ],
  [
    'ambiguous-target: a shared link id',
    'ambiguous-target',
    /^relationship "[^"]*" is not unique in the model$/u,
  ],
  [
    'ambiguous-target: a rolename for two targets',
    'ambiguous-target',
    /^attribute "[^"]*" migrates through "[^"]*" to more than one attribute of entity "[^"]*"$/u,
  ],
  ['id-taken: member id', 'id-taken', /^member id "[^"]*" is already used$/u],
  [
    'id-taken: relationship id',
    'id-taken',
    /^relationship id "[^"]*" is already used$/u,
  ],
  [
    'id-taken: the id of a rolename attribute',
    'id-taken',
    /^attribute id "[^"]*" is already used in entity "[^"]*"$/u,
  ],
  [
    'id-taken: another id for a target there',
    'id-taken',
    /^attribute "[^"]*" of entity "[^"]*" keeps its id: a rolename id is only for a new attribute$/u,
  ],
  [
    'validation: divergence',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" would get different values from "[^"]*" \([^)]*\) and "[^"]*" \([^)]*\): give one of them a rolename$/u,
  ],
  [
    'validation: a frozen attribute cannot follow',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" cannot follow "[^"]*" \([^)]*\) because another relationship it comes from is broken: repair or remove that relationship first$/u,
  ],
  [
    'validation: a migration into itself',
    'validation',
    /^the key of entity "[^"]*" would migrate into itself$/u,
  ],
  [
    'validation: a frozen attribute cannot be changed',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" cannot be changed while relationship "[^"]*" is broken: repair or remove it first$/u,
  ],
  [
    'validation: a stale origin',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" has a stale origin "[^"]*" \([^)]*\): resync or remove the relationship first$/u,
  ],
  [
    'validation: the type fields or scope of a migrated attribute',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" is migrated: its type follows the parent attribute and its scope follows its relationship$/u,
  ],
  [
    'validation: shared, the names',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" is shared by relationships "[^"]*"(, "[^"]*")+: set its names with rolenames on the relationship$/u,
  ],
  [
    'validation: shared, nullable',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" is shared by relationships "[^"]*"(, "[^"]*")+: set the cardinality on the relationship$/u,
  ],
  [
    'validation: the names of a member’s attribute',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" comes from subtype member "[^"]*", which takes no rolename$/u,
  ],
  [
    'validation: the nullable of an identifying link’s target',
    'validation',
    /^attribute "[^"]*" of entity "[^"]*" is always NOT NULL: "[^"]*" is identifying$/u,
  ],
  [
    'validation: an item that would not load back',
    'validation',
    /^(?!Cannot write )[^:]+\.(yaml|json): .+$/u,
  ],
  [
    'validation: rolename, name-clash',
    'validation',
    /^relationship "[^"]*" needs a rolename for "[^"]*" in entity "[^"]*": attribute "[^"]*" is already named "[^"]*"; for example name "[^"]*"(, physical name "[^"]*")?( \(and \d+ more\))?$/u,
  ],
  [
    'validation: rolename, self-reference',
    'validation',
    /^relationship "[^"]*" needs a rolename for "[^"]*": a self-reference needs one( \(and \d+ more\))?$/u,
  ],
  [
    'validation: rolename, member',
    'validation',
    /^subtype member "[^"]*" cannot migrate "[^"]*" into entity "[^"]*": attribute "[^"]*" is already named "[^"]*"; rename one of them( \(and \d+ more\))?$/u,
  ],
];

/** The refusal's message without the batch prefix and the F04 prefix. */
const bare = (message: string): string =>
  message
    .replace(/^commands\[\d+\]: /u, '')
    .replace(/^The command would break the model: /u, '');

/** Whether `refusal` is of `row`; the (다) row also needs schema issues of its file alone. */
function isOf(
  refusal: Refused,
  [, code, text]: (typeof APPENDIX_B)[number],
): boolean {
  if (refusal.code !== code) return false;
  const message = bare(refusal.message);
  if (!text.test(message)) return false;
  if (text !== APPENDIX_B[22]![2]) return true;
  const file = message.slice(0, message.indexOf(': '));
  return (
    refusal.issues.length > 0 &&
    refusal.issues.every((issue) => issue.rule === 'schema') &&
    refusal.issues[0]!.file === file &&
    message === `${file}: ${refusal.issues[0]!.message}`
  );
}

// Runs last, after the tests above it in this file (the file's tests run in
// order): a filter that leaves the "거부 문구" tests out fails it.
describe('거부 문구: 부록 B의 모든 행', () => {
  test('every row of appendix B is met by a command of this file (decision 6, AC-01)', () => {
    expect(APPENDIX_B).toHaveLength(26);
    const missing = APPENDIX_B.filter(
      (row) => !met.some((refusal) => isOf(refusal, row)),
    ).map(([row]) => row);
    expect(missing).toEqual([]);
  });
});
