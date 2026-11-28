import { describe, expect, test } from 'vitest';
import type { Command } from './types.js';
import { dataAt, SAMPLE_COMMANDS } from '../testing/commands.js';
import {
  deepFreeze,
  emptyModel,
  exampleModel,
  snapshotOf,
  succeeded,
} from '../testing/editing.js';
import { unfixed } from '../testing/link-scenario.js';
import { createEditor } from './editor.js';

/** The samples of the nine link kinds (F04 appendix A). */
const LINK_SAMPLES = SAMPLE_COMMANDS.filter((sample) =>
  /^(?:relationship|subtype)\./.test(sample.command.type),
);

/**
 * Link commands of several kinds in one batch on the example: a new
 * relationship and a new subtype, a member added, changed and taken out,
 * relationships changed and deleted, and the example's subtype changed.
 */
const MIXED: Command = {
  type: 'batch',
  commands: [
    {
      type: 'relationship.create',
      kind: 'non-identifying',
      parent: 'tag',
      child: 'category',
      cardinality: { parent: 'zero-or-one' },
    },
    {
      type: 'subtype.create',
      supertype: 'product',
      id: 'product_kind',
      members: [{ entity: 'tag', id: 'product_is_tag' }],
    },
    {
      type: 'subtype.updateMember',
      subtype: 'product_kind',
      id: 'product_is_tag',
      set: { discriminatorValue: 'T' },
    },
    {
      type: 'subtype.update',
      id: 'customer_type',
      set: { exclusivity: 'inclusive', scope: 'logical' },
    },
    {
      type: 'subtype.removeMember',
      subtype: 'customer_type',
      id: 'customer_is_corporate',
    },
    {
      type: 'subtype.addMember',
      subtype: 'customer_type',
      entity: 'corporate_customer',
      id: 'customer_is_corporate',
      before: 'customer_is_personal',
    },
    {
      type: 'relationship.update',
      id: 'customer_places_order',
      set: { kind: 'identifying' },
    },
    { type: 'relationship.delete', id: 'order_ships_to' },
    { type: 'subtype.delete', id: 'product_kind' },
  ],
};

describe('명령 동작: 관계와 서브타입', () => {
  test('there is a sample of each of the nine link kinds', () => {
    expect(new Set(LINK_SAMPLES.map((s) => s.command.type)).size).toBe(9);
  });

  test.each(
    LINK_SAMPLES.map((sample) => [sample.command.type, sample] as const),
  )(
    '%s on a deep-frozen start: the expected items, a fixpoint, and undo gives the start back',
    async (_type, sample) => {
      const start = deepFreeze(
        sample.start === 'example' ? await exampleModel() : await emptyModel(),
      );
      const editor = createEditor(start);
      for (const command of sample.before ?? []) {
        succeeded(editor.execute(command));
      }
      const before = editor.model;
      deepFreeze(before);
      const snapshot = snapshotOf(before);
      const expected = sample.items!(before);
      const result = succeeded(editor.execute(sample.command));
      expect(result.issues).toEqual([]);
      for (const [file, data] of Object.entries(expected)) {
        if (data === null) {
          expect(() => dataAt(editor.model, file)).toThrow();
        } else {
          expect(dataAt(editor.model, file), file).toEqual(data);
        }
      }
      expect(unfixed(editor.model)).toEqual([]);
      expect(snapshotOf(before)).toEqual(snapshot);
      succeeded(editor.undo());
      expect(editor.model).toBe(before);
    },
  );

  test('a batch of the link kinds mixed, on the deep-frozen example: accepted, a fixpoint, and undone to the same model', async () => {
    const start = deepFreeze(await exampleModel());
    const snapshot = snapshotOf(start);
    const editor = createEditor(start);
    const result = succeeded(editor.execute(MIXED));
    expect(result.issues).toEqual([]);
    expect(result.ids).toEqual([
      'tag_category',
      'product_kind',
      null,
      null,
      null,
      'customer_is_corporate',
      null,
      null,
      null,
    ]);
    const end = editor.model;
    expect(unfixed(end)).toEqual([]);
    expect(end.subtypes.map((item) => item.data.id)).toEqual(['customer_type']);
    expect(end.subtypes[0]!.data.members.map((member) => member.id)).toEqual([
      'customer_is_corporate',
      'customer_is_personal',
    ]);
    // The subtype made and deleted in the batch leaves tag as it was.
    expect(dataAt(end, 'entities/tag.yaml')).toEqual(
      dataAt(start, 'entities/tag.yaml'),
    );
    expect(snapshotOf(start)).toEqual(snapshot);
    succeeded(editor.undo());
    expect(editor.model).toBe(start);
    succeeded(editor.redo());
    expect(editor.model).toBe(end);
  });
});
