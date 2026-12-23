import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, readAll } from '../testing/files.js';
import { D4, D5, D_ID, over } from '../testing/fixtures.js';

/** Every tool with its required fields (appendix A, D "다시 실행의 거부"). */
const TOOLS: readonly [string, Record<string, unknown>][] = [
  ['list_entities', {}],
  ['get_entity', { entity: 'tag' }],
  ['search_model', { query: '배송' }],
  ['get_subject_area', {}],
  ['lookup_term', { name: '주문번호' }],
  ['create_entity', { name: '메모' }],
  ['add_attribute', { entity: 'tag', name: '메모' }],
  [
    'create_relationship',
    { kind: 'non-identifying', parent: 'tag', child: 'product' },
  ],
  ['rename', { kind: 'entity', id: 'tag', name: '태그2' }],
  ['update_entity', { id: 'tag', set: { definition: 'x' } }],
  [
    'update_attribute',
    { entity: 'tag', id: 'tag_nm', set: { nullable: true } },
  ],
  ['update_relationship', { id: 'product_has_tag', set: { name: '태깅' } }],
  ['create_key', { entity: 'tag', kind: 'alternate', attributes: ['tag_nm'] }],
  [
    'update_key',
    { entity: 'tag', id: 'pk', set: { physical: { name: 'PK_T' } } },
  ],
  ['create_subject_area', { name: '배송', entities: ['order'] }],
  ['update_subject_area', { id: 'sales', addEntities: ['tag'] }],
  [
    'create_subtype',
    { supertype: 'product', members: [{ entity: 'address' }] },
  ],
  [
    'update_subtype',
    { id: 'customer_type', set: { exclusivity: 'inclusive' } },
  ],
  ['create_word', { name: '배송', abbreviation: 'DLVR' }],
  ['update_word', { id: 'cust', set: { definition: 'x' } }],
  ['create_term', { name: '주문명', words: ['ord', 'nm'] }],
  ['update_term', { id: 'cust_no', set: { definition: 'x' } }],
  ['create_domain', { name: '여부', dataType: { base: 'boolean' } }],
  ['update_domain', { id: 'code', set: { definition: 'x' } }],
  ['delete_object', { kind: 'entity', id: 'tag' }],
  ['apply_changeset', {}],
  ['validate_model', {}],
  ['check_naming', {}],
  ['generate_ddl', { dialect: 'postgresql' }],
];

describe('AC-26 다시 실행의 거부', () => {
  let open: Connected[] = [];
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('the table names every tool once', () => {
    expect(new Set(TOOLS.map(([tool]) => tool)).size).toBe(29);
  });

  test.each(TOOLS)(
    'AC-26 %s with the changeset whose target entity file was removed: not-found, stale, index 4; nothing written',
    async (tool, args) => {
      const fs = over(exampleCopy());
      const c = await serve(fs);
      open.push(c);
      await c.call('create_entity', D4);
      await c.call('create_relationship', D5);
      await fs.remove('entities/order.yaml');
      const before = await readAll(fs);
      const writes = fs.counts.writeText;
      const removes = fs.counts.remove;

      const result = await c.call(tool, { ...args, changeset: D_ID });
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: {
          code: 'not-found',
          message: 'commands[4]: entity "order" does not exist',
          index: 4,
          changeset: D_ID,
          stale: true,
        },
      });
      expect(result.texts).toEqual([
        [
          'not-found: commands[4]: entity "order" does not exist',
          `The pending changeset ${D_ID} no longer applies to the files. Fix the files, or start over with newChangeset: true.`,
        ].join('\n'),
      ]);
      expect(fs.counts.writeText).toBe(writes);
      expect(fs.counts.remove).toBe(removes);
      expect(await readAll(fs)).toEqual(before);
    },
  );
});
