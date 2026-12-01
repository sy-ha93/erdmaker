import {
  createEditor,
  loadModel,
  writeChanges,
  type FileSystemAdapter,
} from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, readAll } from '../testing/files.js';
import {
  changesetFile,
  D4,
  D_ID,
  over,
  PKLESS_DELIVERY,
} from '../testing/fixtures.js';

type Json = Record<string, unknown>;

/** A change made outside the server: the core's commands written by the core. */
async function outside(fs: FileSystemAdapter, commands: Json[]): Promise<void> {
  const loaded = await loadModel(fs, '');
  const result = createEditor(loaded.model).execute({
    type: 'batch',
    commands,
  });
  if (!result.ok) throw new Error(result.message);
  await writeChanges(fs, loaded.model, result.model);
}

const RENAME_TAG = {
  type: 'entity.update',
  id: 'tag',
  set: { name: '밖에서 고친 태그' },
};

const GENERATED = {
  entity: 'delivery',
  attribute: 'ord_no',
  relationship: 'order_delivery',
  parentAttribute: 'ord_no',
};
const ATTRIBUTE_STALE = {
  error: {
    code: 'changeset-stale',
    message: `Changeset ${D_ID} no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "ord_no" by "order_delivery"`,
    changeset: D_ID,
    stale: true,
    generated: GENERATED,
  },
};

const GENERATED_KEY = { entity: 'delivery', key: 'pk', kind: 'primary' };
const KEY_STALE = {
  error: {
    code: 'changeset-stale',
    message: `Changeset ${D_ID} no longer gives the same key ids: "delivery.pk" is not a primary key made by this changeset`,
    changeset: D_ID,
    stale: true,
    generatedKey: GENERATED_KEY,
  },
};

const readChangeset = async (c: Connected & { fs: FileSystemAdapter }) =>
  JSON.parse(await c.fs.readText(changesetFile(D_ID))) as Json & {
    commands: Json[];
  };

describe('AC-18·AC-23 기록 확인', () => {
  let open: Connected[] = [];
  const start = async () => {
    const c = await serve(over(exampleCopy()));
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  describe('AC-18 ID의 충돌', () => {
    /** Appendix D "ID의 충돌": delivery in the files, then the relationship and the rename. */
    const collision = async () => {
      const c = await start();
      await c.call('create_entity', D4);
      await c.call('apply_changeset', {});
      await c.call('create_relationship', {
        kind: 'non-identifying',
        parent: 'order',
        child: 'delivery',
      });
      await c.call('rename', {
        kind: 'attribute',
        entity: 'delivery',
        id: 'ord_no',
        name: '배송주문번호',
      });
      return c;
    };
    const unrelatedOrdNo = {
      type: 'attribute.create',
      entity: 'delivery',
      id: 'ord_no',
      name: '다른번호',
      domain: 'number',
      physical: { name: 'OTHER_NO' },
    };

    test('the changeset holds two commands and the one migrated attribute', async () => {
      const c = await collision();
      const file = await readChangeset(c);
      expect(file.commands.map((command) => command.type)).toEqual([
        'relationship.create',
        'attribute.update',
      ]);
      expect(file.generated).toEqual([GENERATED]);
      expect(file.generatedKeys).toEqual([]);
    });

    test('an unrelated ord_no added outside: apply_changeset is changeset-stale and no file changes', async () => {
      const c = await collision();
      await outside(c.fs, [unrelatedOrdNo]);
      const before = await readAll(c.fs);
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toEqual(ATTRIBUTE_STALE);
      expect(await readAll(c.fs)).toEqual(before);
    });

    test('get_entity with the changeset: the same error', async () => {
      const c = await collision();
      await outside(c.fs, [unrelatedOrdNo]);
      const result = await c.call('get_entity', {
        entity: 'delivery',
        changeset: D_ID,
      });
      expect(result.structuredContent).toEqual(ATTRIBUTE_STALE);
    });

    test('an edit tool joining the changeset: the same error, and no file changes', async () => {
      const c = await collision();
      await outside(c.fs, [unrelatedOrdNo]);
      const before = await readAll(c.fs);
      const result = await c.call('rename', {
        kind: 'entity',
        id: 'tag',
        name: '꼬리표',
      });
      expect(result.structuredContent).toEqual(ATTRIBUTE_STALE);
      expect(await readAll(c.fs)).toEqual(before);
    });

    test('files as they were: applied', async () => {
      const c = await collision();
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toMatchObject({
        applied: true,
        written: [
          'entities/delivery.yaml',
          'relationships/order_delivery.yaml',
        ],
      });
    });

    test('only tag changed outside: applied, and the change stays', async () => {
      const c = await collision();
      await outside(c.fs, [RENAME_TAG]);
      const tag = await c.fs.readText('entities/tag.yaml');
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toMatchObject({ applied: true });
      expect(await c.fs.readText('entities/tag.yaml')).toBe(tag);
    });
  });

  describe('AC-23 키 ID의 충돌', () => {
    /** Appendix D "키 ID의 충돌": a delivery with no primary key in the files, then the identifying relationship. */
    const identifying = async () => {
      const c = await start();
      await c.call('create_entity', PKLESS_DELIVERY);
      await c.call('apply_changeset', {});
      const result = await c.call('create_relationship', {
        kind: 'identifying',
        parent: 'order',
        child: 'delivery',
      });
      return {
        c,
        result: result.structuredContent as Json & {
          added: Json[];
          result: Json;
        },
      };
    };
    /** Branch (가): add_attribute with primaryKey. */
    const branchA = async () => {
      const { c } = await identifying();
      const result = await c.call('add_attribute', {
        entity: 'delivery',
        name: '배송구분',
        id: 'part',
        domain: 'number',
        nullable: false,
        primaryKey: true,
      });
      return {
        c,
        added: (result.structuredContent as { added: Json[] }).added,
      };
    };
    /** Branch (나): rename of the key. */
    const branchB = async () => {
      const { c } = await identifying();
      const result = await c.call('rename', {
        kind: 'key',
        entity: 'delivery',
        id: 'pk',
        name: '배송 PK',
      });
      return {
        c,
        added: (result.structuredContent as { added: Json[] }).added,
      };
    };
    const alternatePk = {
      type: 'key.create',
      entity: 'delivery',
      kind: 'alternate',
      attributes: ['seq'],
      id: 'pk',
    };
    const deliveryKeys = async (fs: FileSystemAdapter) =>
      (await loadModel(fs, '')).model.entities.find(
        (e) => e.data.id === 'delivery',
      )!.data.keys;

    test('the identifying relationship: the core makes pk, which the record holds', async () => {
      const { c, result } = await identifying();
      expect((result.result.child as Json).keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['ord_no'] },
      ]);
      expect(result.added.map((command) => command.type)).toEqual([
        'relationship.create',
      ]);
      expect((await readChangeset(c)).generatedKeys).toEqual([GENERATED_KEY]);
    });

    test('(가) add_attribute with primaryKey: attribute.create and key.update, the record unchanged', async () => {
      const { c, added } = await branchA();
      expect(added).toEqual([
        {
          type: 'attribute.create',
          entity: 'delivery',
          name: '배송구분',
          id: 'part',
          domain: 'number',
          nullable: false,
        },
        {
          type: 'key.update',
          entity: 'delivery',
          id: 'pk',
          set: { attributes: ['ord_no', 'part'] },
        },
      ]);
      expect((await readChangeset(c)).generatedKeys).toEqual([GENERATED_KEY]);
    });

    test('(나) rename of the key: one key.update, the record unchanged', async () => {
      const { c, added } = await branchB();
      expect(added).toEqual([
        {
          type: 'key.update',
          entity: 'delivery',
          id: 'pk',
          set: { name: '배송 PK' },
        },
      ]);
      expect((await readChangeset(c)).generatedKeys).toEqual([GENERATED_KEY]);
    });

    test.each([
      ['(가)', branchA],
      ['(나)', branchB],
    ])(
      '%s an alternate key pk added outside: apply_changeset is changeset-stale and no file changes',
      async (_name, branch) => {
        const { c } = await branch();
        await outside(c.fs, [alternatePk]);
        const before = await readAll(c.fs);
        const result = await c.call('apply_changeset', {});
        expect(result.structuredContent).toEqual(KEY_STALE);
        expect(await readAll(c.fs)).toEqual(before);
      },
    );

    test('(가) get_entity with the changeset: the same error', async () => {
      const { c } = await branchA();
      await outside(c.fs, [alternatePk]);
      const result = await c.call('get_entity', {
        entity: 'delivery',
        changeset: D_ID,
      });
      expect(result.structuredContent).toEqual(KEY_STALE);
    });

    test('(나) an edit tool joining the changeset: the same error, and no file changes', async () => {
      const { c } = await branchB();
      await outside(c.fs, [alternatePk]);
      const before = await readAll(c.fs);
      const result = await c.call('add_attribute', {
        entity: 'tag',
        name: '메모',
        changeset: D_ID,
      });
      expect(result.structuredContent).toEqual(KEY_STALE);
      expect(await readAll(c.fs)).toEqual(before);
    });

    test('(가) files as they were: applied, delivery has one key pk of ord_no and part', async () => {
      const { c } = await branchA();
      expect((await c.call('apply_changeset', {})).isError).toBe(false);
      expect(await deliveryKeys(c.fs)).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['ord_no', 'part'] },
      ]);
    });

    test('(나) only tag changed outside: applied, delivery has one key pk', async () => {
      const { c } = await branchB();
      await outside(c.fs, [RENAME_TAG]);
      expect((await c.call('apply_changeset', {})).isError).toBe(false);
      expect(await deliveryKeys(c.fs)).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['ord_no'], name: '배송 PK' },
      ]);
    });

    test('create_entity with primaryKey, then an identifying relationship: no generatedKeys, applied', async () => {
      const c = await start();
      await c.call('create_entity', D4);
      await c.call('create_relationship', {
        kind: 'identifying',
        parent: 'order',
        child: 'delivery',
      });
      const file = await readChangeset(c);
      expect(file.generatedKeys).toEqual([]);
      expect(file.generated).toEqual([GENERATED]);
      const result = await c.call('apply_changeset', {});
      expect(result.isError).toBe(false);
      expect(await deliveryKeys(c.fs)).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['dlvr_no', 'ord_no'] },
      ]);
    });
  });
});
