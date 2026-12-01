import {
  createEditor,
  loadModel,
  writeChanges,
  type ReadonlyModel,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  readAll,
  withoutFile,
} from '../../testing/files.js';
import { parseChangeset } from './envelope.js';
import { recordGenerated, recordGeneratedKeys } from './record.js';
import { replayChangeset, runBatch } from './run.js';
import { saveModel } from './save.js';
import type { Changeset } from './types.js';

const D6_ID = '20261201t093012z-3f9a1c';

async function load(files = exampleCopy()): Promise<ReadonlyModel> {
  return (await loadModel(memoryFs(files), '')).model;
}

function d6(): Changeset {
  const parsed = parseChangeset(D6_TEXT, D6_ID, 'shop');
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.changeset;
}

const entityIds = (model: ReadonlyModel) =>
  model.entities.map((entity) => entity.data.id);

describe('다시 실행 (FR-04)', () => {
  test('an empty commands list gets the core invalid-command, without index', async () => {
    const replay = replayChangeset(
      await load(),
      'empty',
      { ...d6(), commands: [] },
      [],
    );
    expect(replay).toEqual({
      ok: false,
      rejected: {
        ok: false,
        code: 'invalid-command',
        message: '/commands must NOT have fewer than 1 items',
        issues: [],
      },
    });
  });

  test('a copy without order: not-found at the fifth command', async () => {
    const model = await load(withoutFile(exampleCopy(), 'entities/order.yaml'));
    const replay = replayChangeset(model, D6_ID, d6(), []);
    expect(replay.ok).toBe(false);
    if (replay.ok || !('rejected' in replay)) throw new Error('not rejected');
    expect(replay.rejected.code).toBe('not-found');
    expect(replay.rejected.message).toBe(
      'commands[4]: entity "order" does not exist',
    );
    expect(replay.rejected.index).toBe(4);
  });

  test('a run that passes gives the ids and the model it made', async () => {
    const model = await load();
    const replay = replayChangeset(model, D6_ID, d6(), []);
    if (!replay.ok) throw new Error('refused');
    expect(replay.ids).toEqual([
      'delivery',
      'dlvr_no',
      'dlvr_dtm',
      'pk',
      'order_delivery',
    ]);
    expect(entityIds(replay.model)).toContain('delivery');
    expect(entityIds(model)).not.toContain('delivery');
    expect(replay.issues).toEqual([]);
  });

  test('a record that no longer holds is stale', async () => {
    const changeset = {
      ...d6(),
      generated: [
        {
          entity: 'delivery',
          attribute: 'ord_no',
          relationship: 'order_delivery',
          parentAttribute: 'nope',
        },
      ],
    };
    expect(replayChangeset(await load(), D6_ID, changeset, [])).toEqual({
      ok: false,
      stale: {
        ok: false,
        message: `Changeset ${D6_ID} no longer gives the same attribute ids: "delivery.ord_no" is not the attribute migrated from "nope" by "order_delivery"`,
        generated: changeset.generated[0],
      },
    });
  });

  test('a refused run is not checked against the record', async () => {
    const model = await load(withoutFile(exampleCopy(), 'entities/order.yaml'));
    const changeset = {
      ...d6(),
      generatedKeys: [{ entity: 'x', key: 'y', kind: 'primary' }],
    };
    const replay = replayChangeset(model, D6_ID, changeset, []);
    expect(!replay.ok && 'rejected' in replay).toBe(true);
  });

  test('only generatedKeys no longer holds: stale with the key', async () => {
    const run = (model: ReadonlyModel, commands: Record<string, unknown>[]) => {
      const result = createEditor(model).execute({ type: 'batch', commands });
      if (!result.ok) throw new Error(result.message);
      return result.model;
    };
    const before = run(await load(), [
      { type: 'entity.create', name: '배송', id: 'delivery' },
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '배송순번',
        id: 'seq',
        domain: 'number',
        nullable: false,
      },
    ]);
    const commands = [
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'order',
        child: 'delivery',
        id: 'order_delivery',
      },
    ];
    const after = run(before, commands);
    const changeset: Changeset = {
      version: 1,
      model: 'shop',
      createdAt: '2026-12-01T09:30:12Z',
      commands,
      generated: recordGenerated(before, after),
      generatedKeys: recordGeneratedKeys(before, after, commands),
    };
    expect(changeset.generated).toHaveLength(1);
    const changed = run(before, [
      {
        type: 'relationship.create',
        kind: 'identifying',
        parent: 'customer',
        child: 'delivery',
        id: 'customer_delivery',
      },
    ]);
    const key = { entity: 'delivery', key: 'pk', kind: 'primary' };
    expect(replayChangeset(changed, 'c1', changeset, [])).toEqual({
      ok: false,
      stale: {
        ok: false,
        message:
          'Changeset c1 no longer gives the same key ids: "delivery.pk" is not a primary key made by this changeset',
        generatedKey: key,
      },
    });
  });

  test('a run that passes gives the issues of the editor', async () => {
    const files = exampleCopy();
    const model = await load({
      ...files,
      'subject-areas/catalog.yaml': files[
        'subject-areas/catalog.yaml'
      ]!.replace('  - tag', '  - tag\n  - ghost'),
    });
    const commands = [
      { type: 'entity.update', id: 'order', set: { name: '주문서' } },
    ];
    const result = createEditor(model).execute({ type: 'batch', commands });
    if (!result.ok) throw new Error(result.message);
    expect(result.issues).toHaveLength(1);
    const replay = replayChangeset(
      model,
      'c1',
      {
        version: 1,
        model: 'shop',
        createdAt: '2026-12-01T09:30:12Z',
        commands,
      },
      [],
    );
    expect(replay.ok && replay.issues).toEqual(result.issues);
  });

  test('entity.update alone passes twice', async () => {
    const model = await load();
    const changeset: Changeset = {
      version: 1,
      model: 'shop',
      createdAt: '2026-12-01T09:30:12Z',
      commands: [{ type: 'entity.update', id: 'tag', set: { name: '꼬리표' } }],
      generated: [],
      generatedKeys: [],
    };
    const first = replayChangeset(model, 'c1', changeset, []);
    if (!first.ok) throw new Error('first refused');
    const second = replayChangeset(first.model, 'c1', changeset, []);
    if (!second.ok) throw new Error('second refused');
    expect(second.ids).toEqual([null]);
  });

  test('the reserved files reach the editor', async () => {
    const model = await load();
    const command = {
      type: 'entity.create',
      name: '배송',
      physical: { name: 'DELIVERY' },
    };
    const free = runBatch(model, [command], []);
    const reserved = runBatch(model, [command], ['entities/delivery.yaml']);
    expect(free.ok && free.ids).toEqual(['delivery']);
    expect(reserved.ok && reserved.ids).toEqual(['delivery_2']);
    const changeset = { ...d6(), commands: [command], generated: undefined };
    const replay = replayChangeset(model, 'c1', changeset, [
      'entities/delivery.yaml',
    ]);
    expect(replay.ok && replay.ids).toEqual(['delivery_2']);
  });

  test('runBatch is the core batch on a new editor', async () => {
    const model = await load();
    const commands = d6().commands;
    expect(runBatch(model, commands, [])).toEqual(
      createEditor(model).execute({ type: 'batch', commands }),
    );
  });
});

describe('모델 쓰기 (FR-07, 2장 9)', () => {
  test('saveModel gives what writeChanges gives and writes the same files', async () => {
    const ours = memoryFs(exampleCopy());
    const theirs = memoryFs(exampleCopy());
    const before = (await loadModel(ours, '')).model;
    const replay = replayChangeset(before, D6_ID, d6(), []);
    if (!replay.ok) throw new Error('refused');
    const saved = await saveModel(ours, before, replay.model);
    expect(saved).toEqual({
      written: ['entities/delivery.yaml', 'relationships/order_delivery.yaml'],
      removed: [],
    });
    expect(saved).toEqual(await writeChanges(theirs, before, replay.model));
    expect(await readAll(ours)).toEqual(await readAll(theirs));
  });
});
