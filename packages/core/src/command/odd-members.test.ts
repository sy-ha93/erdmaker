import { describe, expect, test } from 'vitest';
import type { ReadonlyModel } from '../model/types.js';
import { deepFreeze, entityItem, handModel } from '../testing/editing.js';
import { createEditor } from './editor.js';

/**
 * An entity whose `attributes` and `keys` hold a `null` entry before the
 * well-formed ones (Phase 2 review W2): the editor takes such models, and
 * the member lookups pass the odd entries over. Every attribute and key
 * command acts on the well-formed part and leaves the odd entries in place.
 */
const oddModel = (): ReadonlyModel =>
  deepFreeze(
    handModel({
      entities: [
        entityItem('e', {
          attributes: [
            null as never,
            { id: 'a', name: 'a' },
            { id: 'b', name: 'b' },
          ],
          keys: [
            null as never,
            { id: 'pk', kind: 'primary', attributes: ['a'] },
            { id: 'ak', kind: 'alternate', attributes: ['a', 'b'] },
          ],
        }),
      ],
    }),
  );

/** The entity `e` after `command`; fails the test on a refusal. */
function after(command: object): { attributes: unknown; keys: unknown } {
  const result = createEditor(oddModel()).execute(command as never);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  const data = result.model.entities[0]!.data as {
    attributes: unknown;
    keys: unknown;
  };
  return { attributes: data.attributes, keys: data.keys };
}

const A = { id: 'a', name: 'a' };
const B = { id: 'b', name: 'b' };
const PK = { id: 'pk', kind: 'primary', attributes: ['a'] };
const AK = { id: 'ak', kind: 'alternate', attributes: ['a', 'b'] };

describe('명령 동작: 레코드가 아닌 멤버', () => {
  test('attribute.create adds after the odd entry, which stays first', () => {
    expect(
      after({ type: 'attribute.create', entity: 'e', id: 'c', name: 'c' })
        .attributes,
    ).toEqual([null, A, B, { id: 'c', name: 'c' }]);
  });

  test('attribute.update changes the well-formed attribute only', () => {
    expect(
      after({
        type: 'attribute.update',
        entity: 'e',
        id: 'b',
        set: { name: 'B' },
      }).attributes,
    ).toEqual([null, A, { id: 'b', name: 'B' }]);
  });

  test('attribute.move moves past the odd entry and keeps it in place', () => {
    expect(
      after({ type: 'attribute.move', entity: 'e', id: 'b', before: 'a' })
        .attributes,
    ).toEqual([null, B, A]);
  });

  test('attribute.delete takes the attribute out of the well-formed keys and leaves the odd key', () => {
    expect(after({ type: 'attribute.delete', entity: 'e', id: 'b' })).toEqual({
      attributes: [null, A],
      keys: [null, PK, { id: 'ak', kind: 'alternate', attributes: ['a'] }],
    });
  });

  test('attribute.delete of a key’s last attribute removes that key and keeps the odd one', () => {
    const done = createEditor(oddModel()).execute({
      type: 'batch',
      commands: [
        { type: 'key.delete', entity: 'e', id: 'pk' },
        { type: 'attribute.delete', entity: 'e', id: 'a' },
      ],
    } as never);
    if (!done.ok) throw new Error(`${done.code}: ${done.message}`);
    const data = done.model.entities[0]!.data as {
      attributes: unknown;
      keys: unknown;
    };
    expect(data.attributes).toEqual([null, B]);
    expect(data.keys).toEqual([
      null,
      { id: 'ak', kind: 'alternate', attributes: ['b'] },
    ]);
  });

  test('key.create, key.update, key.move and key.delete act on the well-formed keys', () => {
    expect(
      after({
        type: 'key.create',
        entity: 'e',
        id: 'ie',
        kind: 'inversion',
        attributes: ['b'],
      }).keys,
    ).toEqual([
      null,
      PK,
      AK,
      { id: 'ie', kind: 'inversion', attributes: ['b'] },
    ]);
    expect(
      after({
        type: 'key.update',
        entity: 'e',
        id: 'ak',
        set: { attributes: ['b'] },
      }).keys,
    ).toEqual([null, PK, { id: 'ak', kind: 'alternate', attributes: ['b'] }]);
    expect(
      after({ type: 'key.move', entity: 'e', id: 'ak', before: 'pk' }).keys,
    ).toEqual([null, AK, PK]);
    expect(after({ type: 'key.delete', entity: 'e', id: 'ak' }).keys).toEqual([
      null,
      PK,
    ]);
  });
});
