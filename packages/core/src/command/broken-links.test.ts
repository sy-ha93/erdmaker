import { beforeEach, describe, expect, test, vi } from 'vitest';
import { serializeItem } from '../model/serialize-item.js';
import type { Issue, Model } from '../model/types.js';
import { handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, rel, sub } from '../testing/link-models.js';
import { entityOf, linkIssues, scenario } from '../testing/link-scenario.js';
import { strippedExample } from '../testing/stripped-example.js';
import { validateModel } from '../validate/index.js';
import { createEditor } from './editor.js';

// The real serializeItem, counted: (다) must not write any item again
// (F04 FR-10, plan 8.1).
vi.mock('../model/serialize-item.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../model/serialize-item.js')>();
  return { ...actual, serializeItem: vi.fn(actual.serializeItem) };
});

vi.mock('../validate/index.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../validate/index.js')>();
  return { ...actual, validateModel: vi.fn(actual.validateModel) };
});

const realValidate = (
  await vi.importActual<typeof import('../validate/index.js')>(
    '../validate/index.js',
  )
).validateModel;

beforeEach(() => {
  vi.mocked(serializeItem).mockClear();
  vi.mocked(validateModel).mockReset();
  vi.mocked(validateModel).mockImplementation(realValidate);
});

/**
 * AC-09: hand-made models (`p` with `id`, `c`
 * without attributes, `r` non-identifying `p` → `c`) and what a command
 * does on each.
 */

const error = (
  rule: Issue['rule'],
  file: string,
  path: string,
  message: string,
): Issue => ({ rule, severity: 'error', file, path, message });

const createR = (extra: Record<string, unknown> = {}) => ({
  type: 'relationship.create',
  id: 'r',
  kind: 'non-identifying',
  parent: 'p',
  child: 'c',
  ...extra,
});

const batch = (...commands: unknown[]) => ({ type: 'batch', commands });

const update = (id: string, extra: Record<string, unknown>) => ({
  type: 'relationship.update',
  id,
  ...extra,
});

/** `p` with `id` and `keys`, `c` without attributes, and `relationships`. */
const twoEntities = (
  keys: [string, 'primary' | 'alternate' | 'inversion', string[]][] = [],
  relationships: Model['relationships'] = [],
): Model =>
  handModel({
    entities: [entity('p', ['id'], keys), entity('c', [])],
    relationships,
  });

const target = (extra: Record<string, unknown> = {}) =>
  attr('id', { nullable: false, migratedFrom: [from('r', 'id')], ...extra });

describe('오류가 있는 모델', () => {
  test('a parent without a primary key: relationship.create is refused by its R04; with key.create after it, the batch makes the target', () => {
    const { editor, result } = scenario(twoEntities(), createR());
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message:
        'The command would break the model: relationships/r.yaml: "r": parent "p" has no primary key to migrate',
      issues: [
        error(
          'R04',
          'relationships/r.yaml',
          '',
          '"r": parent "p" has no primary key to migrate',
        ),
      ],
    });
    expect(editor.canUndo).toBe(false);
    const made = scenario(
      twoEntities(),
      batch(createR(), {
        type: 'key.create',
        entity: 'p',
        id: 'pk',
        kind: 'primary',
        attributes: ['id'],
      }),
    );
    expect(succeeded(made.result).issues).toEqual([]);
    expect(entityOf(made.editor.model, 'c').attributes).toEqual([target()]);
  });

  test('two primary keys (one R03): the create is refused; a key.delete of one before it passes', () => {
    const two = () =>
      twoEntities([
        ['pk', 'primary', ['id']],
        ['pk2', 'primary', ['id']],
      ]);
    const refused = scenario(two(), createR());
    expect(refused.result).toMatchObject({ ok: false, code: 'validation' });
    const passed = scenario(
      two(),
      batch({ type: 'key.delete', entity: 'p', id: 'pk2' }, createR()),
    );
    expect(succeeded(passed.result).issues).toEqual([]);
    expect(entityOf(passed.editor.model, 'c').attributes).toEqual([target()]);
  });

  test('a parentKey that is not there, and one of an inversion key: refused by R02 and R04 at /parentKey', () => {
    const missing = scenario(
      twoEntities([['pk', 'primary', ['id']]]),
      createR({ parentKey: 'nope' }),
    );
    expect(missing.result).toMatchObject({
      ok: false,
      code: 'validation',
      issues: [
        error(
          'R02',
          'relationships/r.yaml',
          '/parentKey',
          '"r": parent "p" has no key "nope" to migrate',
        ),
      ],
    });
    const inversion = scenario(
      twoEntities([
        ['pk', 'primary', ['id']],
        ['ie', 'inversion', ['id']],
      ]),
      createR({ parentKey: 'ie' }),
    );
    expect(inversion.result).toMatchObject({
      ok: false,
      code: 'validation',
      issues: [
        error(
          'R04',
          'relationships/r.yaml',
          '/parentKey',
          '"r": parentKey "ie" must be an alternate key of "p"',
        ),
      ],
    });
  });

  test('three targets of one pair (F03 AC-07 (다)): resync leaves the three as they were', () => {
    const migrated = (id: string) =>
      attr(id, {
        name: 'id',
        nullable: false,
        migratedFrom: [from('r', 'id')],
      });
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', [migrated('p_id'), migrated('p_id_2'), migrated('p_id_3')]),
      ],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const { editor, result } = scenario(start, update('r', { resync: true }), {
      unreached: ['c'],
    });
    expect(result.ok).toBe(true);
    const c = entityOf(editor.model, 'c');
    const before = entityOf(start, 'c');
    for (let i = 0; i < 3; i += 1) {
      expect(c.attributes[i]).toBe(before.attributes[i]);
    }
  });

  test('a pair with no target (one R04): set.verbPhrase leaves c and the R04; resync makes the target', () => {
    const start = twoEntities(
      [['pk', 'primary', ['id']]],
      [rel('r', 'non-identifying', 'p', 'c')],
    );
    const kept = scenario(
      start,
      update('r', { set: { verbPhrase: { parentToChild: 'x' } } }),
      { unreached: ['c'] },
    );
    expect(kept.result.ok).toBe(true);
    expect(kept.editor.model.entities[1]).toBe(start.entities[1]);
    expect(linkIssues(kept.editor.model).map((issue) => issue.rule)).toEqual([
      'R04',
    ]);
    const made = scenario(
      twoEntities(
        [['pk', 'primary', ['id']]],
        [rel('r', 'non-identifying', 'p', 'c')],
      ),
      update('r', { resync: true }),
    );
    expect(succeeded(made.result).issues).toEqual([]);
    expect(entityOf(made.editor.model, 'c').attributes).toEqual([target()]);
  });

  test('a target of another name (one R06): resync repairs it', () => {
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', [target({ name: '다름' })]),
      ],
      relationships: [rel('r', 'non-identifying', 'p', 'c')],
    });
    const { editor, result } = scenario(start, update('r', { resync: true }));
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes).toEqual([target()]);
  });

  test('an origin of a link not there (one R02): another relationship into the entity takes the attribute away', () => {
    const start = handModel({
      entities: [
        entity('p', ['id'], [['pk', 'primary', ['id']]]),
        entity('c', [
          'seq',
          attr('old', { migratedFrom: [from('gone', 'id')] }),
        ]),
      ],
    });
    const { editor, result } = scenario(start, createR());
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').attributes).toEqual([
      attr('seq'),
      target(),
    ]);
  });

  test('a relationship whose child is gone (R02): relationship.delete succeeds', () => {
    const start = twoEntities(
      [['pk', 'primary', ['id']]],
      [rel('r', 'non-identifying', 'p', 'gone')],
    );
    const { editor, result } = scenario(start, {
      type: 'relationship.delete',
      id: 'r',
    });
    expect(succeeded(result).issues).toEqual([]);
    expect(editor.model.relationships).toEqual([]);
  });

  test('a shared id: relationship.update, relationship.delete and entity.delete are ambiguous-target; so is a member of the id', () => {
    const shared = (): Model =>
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('q', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', [target({ migratedFrom: [from('l', 'id')] })]),
        ],
        relationships: [
          rel('l', 'non-identifying', 'q', 'c'),
          {
            ...rel('l', 'non-identifying', 'p', 'c'),
            file: 'relationships/l2.yaml',
          },
        ],
      });
    const member = (): Model =>
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('q', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', [target({ migratedFrom: [from('l', 'id')] })]),
        ],
        relationships: [rel('l', 'non-identifying', 'q', 'c')],
        subtypes: [sub('s', 'p', [['l', 'c']])],
      });
    for (const model of [shared, member]) {
      for (const command of [
        update('l', { set: { name: 'x' } }),
        { type: 'relationship.delete', id: 'l' },
        { type: 'entity.delete', id: 'p' },
      ]) {
        const start = model();
        const { editor, result } = scenario(start, command);
        expect(result).toEqual({
          ok: false,
          code: 'ambiguous-target',
          message: 'relationship "l" is not unique in the model',
          issues: [],
        });
        expect(editor.model).toBe(start);
      }
    }
  });

  test('a reconcile that drops the count of primary keys: a second primary key of b, p.x’s physical name, and q → b deleted, in one batch', () => {
    const start = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('q', ['y'], [['pk', 'primary', ['y']]]),
        entity(
          'b',
          [
            'seq',
            attr('x', { nullable: false, migratedFrom: [from('p_b', 'x')] }),
            attr('y', { nullable: false, migratedFrom: [from('q_b', 'y')] }),
          ],
          [['pk', 'primary', ['seq', 'x']]],
        ),
      ],
      relationships: [
        rel('p_b', 'identifying', 'p', 'b'),
        rel('q_b', 'non-identifying', 'q', 'b'),
      ],
    });
    expect(createEditor(start).issues).toEqual([]);
    const { editor, result } = scenario(
      start,
      batch(
        {
          type: 'key.create',
          entity: 'b',
          id: 'pk2',
          kind: 'primary',
          attributes: ['y'],
        },
        {
          type: 'attribute.update',
          entity: 'p',
          id: 'x',
          set: { physical: { name: 'PX' } },
        },
        { type: 'relationship.delete', id: 'q_b' },
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    const b = entityOf(editor.model, 'b');
    expect(b.attributes.find((a) => a.id === 'x')!.physical).toEqual({
      name: 'PX',
    });
    expect(b.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'x'] },
    ]);
  });

  test('the primary keys of the child: a second one, an identifying link, the second deleted, in one batch; c.x joins the key', () => {
    const start = handModel({
      entities: [
        entity('p', ['x'], [['pk', 'primary', ['x']]]),
        entity('c', ['seq'], [['pk', 'primary', ['seq']]]),
      ],
    });
    const { editor, result } = scenario(
      start,
      batch(
        {
          type: 'key.create',
          entity: 'c',
          id: 'pk2',
          kind: 'primary',
          attributes: ['seq'],
        },
        createR({ kind: 'identifying' }),
        { type: 'key.delete', entity: 'c', id: 'pk2' },
      ),
    );
    expect(succeeded(result).issues).toEqual([]);
    expect(entityOf(editor.model, 'c').keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['seq', 'x'] },
    ]);
  });

  test('the stripped example (one R09): another relationship is made, and the order.pk batch of F03 AC-13 passes', async () => {
    const start = await strippedExample();
    expect(createEditor(start).issues.map((issue) => issue.rule)).toEqual([
      'R09',
    ]);
    const made = scenario(start, {
      type: 'relationship.create',
      id: 'customer_places_order',
      kind: 'non-identifying',
      parent: 'customer',
      child: 'order',
    });
    expect(succeeded(made.result).issues.map((issue) => issue.rule)).toEqual([
      'R09',
    ]);
    const again = scenario(
      await strippedExample(),
      batch(
        { type: 'key.delete', entity: 'order', id: 'pk' },
        {
          type: 'key.create',
          entity: 'order',
          id: 'pk',
          kind: 'primary',
          attributes: ['ord_no'],
        },
      ),
    );
    expect(succeeded(again.result).issues.map((issue) => issue.rule)).toEqual([
      'R09',
    ]);
  });
});

describe('오류가 있는 모델: 받는 규칙의 (다)', () => {
  const BROKEN = 'The command would break the model: ';
  const THEN = '/ must match "then" schema';

  /** The files serializeItem was called with in the last command, sorted. */
  const written = () =>
    vi
      .mocked(serializeItem)
      .mock.calls.map(([file]) => file)
      .sort();

  /** The editor of `model`, and the result of `command`, serializeItem counted from the command only. */
  function run(model: Model, command: unknown) {
    const editor = createEditor(model);
    const start = editor.model;
    const issues = editor.issues;
    vi.mocked(serializeItem).mockClear();
    const result = editor.execute(command);
    if (!result.ok) {
      expect(editor.model).toBe(start);
      expect(editor.canUndo).toBe(false);
    }
    return { editor, result, issues };
  }

  /** A many-to-many `r` between two logical-only entities, with no scope and an unknown resolvedBy: two R08 and one R02. */
  const logicalPair = () =>
    handModel({
      entities: [
        entity('a', ['id'], [], { scope: 'logical' }),
        entity('b', [], [], { scope: 'logical' }),
      ],
      relationships: [
        rel('r', 'many-to-many', 'a', 'b', { resolvedBy: 'missing' }),
      ],
    });

  /** `p` (`id`, PK `[id]`, AK `ak` `[id]`), `c`, and the many-to-many `r` with `extra`. */
  const manyToMany = (extra: Record<string, unknown>) =>
    handModel({
      entities: [
        entity(
          'p',
          ['id'],
          [
            ['pk', 'primary', ['id']],
            ['ak', 'alternate', ['id']],
          ],
        ),
        entity('c', []),
      ],
      relationships: [rel('r', 'many-to-many', 'p', 'c', extra)],
    });

  const cardinalityOf = (file: string) => [
    error('schema', file, '', THEN),
    error(
      'schema',
      file,
      '/cardinality',
      '/cardinality boolean schema is false',
    ),
  ];
  const parentKeyOf = (file: string) => [
    error('schema', file, '', THEN),
    error('schema', file, '/parentKey', '/parentKey boolean schema is false'),
  ];

  test('(다): a many-to-many given a cardinality is refused with the schema errors of its file, though the errors drop from 3 to 2', () => {
    const { result, issues } = run(
      logicalPair(),
      update('r', { set: { cardinality: { child: 'one-or-more' } } }),
    );
    expect(issues.map((issue) => issue.rule)).toEqual(['R02', 'R08', 'R08']);
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/r.yaml: ${THEN}`,
      issues: cardinalityOf('relationships/r.yaml'),
    });
    expect(written()).toEqual(['relationships/r.yaml', 'relationships/r.yaml']);
  });

  test('(다): a many-to-many whose cardinality { parent: one } breaks the schema in memory only is checked: its unset with a parentKey is refused', () => {
    const start = manyToMany({ cardinality: { parent: 'one' } });
    const { result, issues } = run(
      start,
      update('r', { unset: ['cardinality'], set: { parentKey: 'ak' } }),
    );
    expect(issues).toEqual(cardinalityOf('relationships/r.yaml'));
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/r.yaml: ${THEN}`,
      issues: parentKeyOf('relationships/r.yaml'),
    });
    expect(written()).toEqual(['relationships/r.yaml', 'relationships/r.yaml']);
  });

  test('(다): a relationship whose canonical form broke the schema before takes set.name', () => {
    const { editor, result, issues } = run(
      manyToMany({ parentKey: 'ak' }),
      update('r', { set: { name: 'R' } }),
    );
    expect(issues).toEqual(parentKeyOf('relationships/r.yaml'));
    expect(succeeded(result).issues).toEqual(
      parentKeyOf('relationships/r.yaml'),
    );
    expect(editor.model.relationships[0]!.data).toMatchObject({ name: 'R' });
  });

  test('an item unwritable before and (다): the ext of two unwritable leaves unset with a parentKey is accepted, 2 errors to 2', () => {
    const start = manyToMany({
      ext: { a: Number.NaN, b: undefined } as unknown as Record<
        string,
        unknown
      >,
    });
    const { result, issues } = run(
      start,
      update('r', { unset: ['ext'], set: { parentKey: 'ak' } }),
    );
    expect(issues).toEqual([
      error(
        'schema',
        'relationships/r.yaml',
        '/ext/a',
        '/ext/a must be a JSON value',
      ),
      error(
        'schema',
        'relationships/r.yaml',
        '/ext/b',
        '/ext/b must be a JSON value',
      ),
    ]);
    // The forbidden key and the failed then: not checked by (다), as the
    // item could not be written before the command.
    expect(succeeded(result).issues).toEqual(
      parentKeyOf('relationships/r.yaml'),
    );
  });

  test('(다) before (나): set.kind identifying on a link with cardinality.parent zero-or-one is refused with the schema message, not the R02 of its child', () => {
    const editor = createEditor(
      handModel({
        entities: [
          entity('p', ['id'], [['pk', 'primary', ['id']]]),
          entity('c', []),
        ],
      }),
    );
    expect(
      editor.execute(createR({ cardinality: { parent: 'zero-or-one' } })).ok,
    ).toBe(true);
    const start = editor.model;
    vi.mocked(serializeItem).mockClear();
    const result = editor.execute(
      update('r', { set: { kind: 'identifying' } }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/r.yaml: ${THEN}`,
      issues: [
        error('schema', 'relationships/r.yaml', '', THEN),
        error(
          'schema',
          'relationships/r.yaml',
          '/cardinality/parent',
          '/cardinality/parent must be equal to constant',
        ),
      ],
    });
    expect(editor.model).toBe(start);
    expect(written()).toEqual([
      'entities/c.yaml',
      'entities/c.yaml',
      'relationships/r.yaml',
      'relationships/r.yaml',
    ]);
  });

  test('(가) before (다): an item a migration makes unwritable names the refusal, beside a many-to-many given a cardinality', () => {
    const start = handModel({
      entities: [
        entity(
          'p',
          [
            attr('x', {
              physical: {
                types: { pg: Number.NaN as unknown as string },
              },
            }),
          ],
          [['pk', 'primary', ['x']]],
        ),
        entity('c', []),
        entity('a', []),
        entity('b', []),
      ],
      relationships: [rel('m', 'many-to-many', 'a', 'b')],
    });
    const { result } = run(
      start,
      batch(update('m', { set: { cardinality: { child: 'one-or-more' } } }), {
        type: 'relationship.create',
        id: 'q',
        kind: 'non-identifying',
        parent: 'p',
        child: 'c',
      }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}Cannot write entities/c.yaml: /attributes/0/physical/types/pg must be a JSON value`,
      issues: [
        error(
          'schema',
          'entities/c.yaml',
          '/attributes/0/physical/types/pg',
          '/attributes/0/physical/types/pg must be a JSON value',
        ),
        error(
          'schema',
          'entities/c.yaml',
          '/attributes/0/physical/types/pg',
          '/attributes/0/physical/types/pg must be string',
        ),
      ],
    });
  });

  test('(다) on new items, made in reverse path order: the first file by code unit names it, the issues hold both files, no index', () => {
    const made = (id: string) => [
      {
        type: 'relationship.create',
        id,
        kind: 'many-to-many',
        parent: 'p',
        child: 'c',
      },
      update(id, { set: { cardinality: { child: 'one-or-more' } } }),
    ];
    const { result } = run(
      twoEntities([['pk', 'primary', ['id']]]),
      batch(...made('z'), ...made('a')),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/a.yaml: ${THEN}`,
      issues: [
        ...cardinalityOf('relationships/a.yaml'),
        ...cardinalityOf('relationships/z.yaml'),
      ],
    });
    expect(written()).toEqual(['relationships/a.yaml', 'relationships/z.yaml']);
  });

  test('(다) on a new item where (나) alone would accept: the broken relationship deleted, a new many-to-many given a cardinality', () => {
    const { result, issues } = run(
      logicalPair(),
      batch(
        { type: 'relationship.delete', id: 'r' },
        {
          type: 'relationship.create',
          id: 'n',
          kind: 'many-to-many',
          parent: 'a',
          child: 'b',
          scope: 'logical',
        },
        update('n', { set: { cardinality: { child: 'one-or-more' } } }),
      ),
    );
    expect(issues).toHaveLength(3);
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/n.yaml: ${THEN}`,
      issues: cardinalityOf('relationships/n.yaml'),
    });
  });

  test('(다) where validateModel gives the file no schema error: the first error of the canonical form names it, and the issues are empty', () => {
    // Not reached with the format v0 schemas (writing only leaves defaults
    // and emptied keys out); a validateModel that finds nothing stands in.
    vi.mocked(validateModel).mockImplementation(() => []);
    const { result } = run(
      twoEntities([], [rel('r', 'many-to-many', 'p', 'c')]),
      update('r', { set: { cardinality: { child: 'one-or-more' } } }),
    );
    expect(result).toEqual({
      ok: false,
      code: 'validation',
      message: `${BROKEN}relationships/r.yaml: ${THEN}`,
      issues: [],
    });
  });
});

describe('오류가 있는 모델: 최종 리뷰', () => {
  test('resync of a many-to-many link with a parentKey that is not a string: it selects the empty key, so the stale origin goes (FR-02)', () => {
    const start = handModel({
      entities: [
        entity('p', ['a'], [['pk', 'primary', ['a']]]),
        entity('c', [attr('x', { migratedFrom: [from('r', 'a')] })]),
      ],
      relationships: [
        rel('r', 'many-to-many', 'p', 'c', {
          parentKey: 7 as unknown as string,
        }),
      ],
    });
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 'r',
      resync: true,
    });
    expect(result.ok).toBe(true);
    expect(entityOf(editor.model, 'c').attributes).toEqual([]);
  });

  test('a many-to-many link with a cardinality that is not a record selects the empty key too', () => {
    const start = handModel({
      entities: [
        entity('p', ['a'], [['pk', 'primary', ['a']]]),
        entity('c', [attr('x', { migratedFrom: [from('r', 'a')] })]),
      ],
      relationships: [
        rel('r', 'many-to-many', 'p', 'c', {
          cardinality: 'many' as unknown as undefined,
        }),
      ],
    });
    const { editor, result } = scenario(start, {
      type: 'relationship.update',
      id: 'r',
      resync: true,
    });
    expect(result.ok).toBe(true);
    expect(entityOf(editor.model, 'c').attributes).toEqual([]);
  });
});
