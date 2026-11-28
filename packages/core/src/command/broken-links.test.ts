import { describe, expect, test } from 'vitest';
import type { Issue, Model } from '../model/types.js';
import { handModel, succeeded } from '../testing/editing.js';
import { attr, entity, from, rel, sub } from '../testing/link-models.js';
import { entityOf, linkIssues, scenario } from '../testing/link-scenario.js';
import { strippedExample } from '../testing/stripped-example.js';
import { createEditor } from './editor.js';

/**
 * AC-09 but (다), which is Phase 8: hand-made models (`p` with `id`, `c`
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
