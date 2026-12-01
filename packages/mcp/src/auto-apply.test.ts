import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, readAll, withFile } from '../testing/files.js';
import { changesetFile, handChangeset, over } from '../testing/fixtures.js';

type Json = Record<string, unknown>;

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };
const KEYS = [
  'model',
  'applied',
  'added',
  'written',
  'removed',
  'issues',
  'result',
];

const hasErdmaker = (files: Record<string, string>) =>
  Object.keys(files).some((path) => path.startsWith('.erdmaker/'));

describe('AC-06 자동 적용', () => {
  let open: Connected[] = [];
  const start = async (files = exampleCopy()) => {
    const fs = over(files);
    const c = await serve(fs, { autoApply: true });
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('create_entity with one key attribute writes the entity file and no .erdmaker/', async () => {
    const c = await start();
    const result = await c.call('create_entity', {
      name: '배송',
      physical: { name: 'DELIVERY' },
      attributes: [
        {
          name: '배송번호',
          domain: 'number',
          nullable: false,
          physical: { name: 'DLVR_NO' },
          primaryKey: true,
        },
      ],
    });
    const delivery = {
      id: 'delivery',
      name: '배송',
      physical: { name: 'DELIVERY' },
      attributes: [
        {
          id: 'dlvr_no',
          name: '배송번호',
          domain: 'number',
          nullable: false,
          physical: { name: 'DLVR_NO' },
        },
      ],
      keys: [{ id: 'pk', kind: 'primary', attributes: ['dlvr_no'] }],
    };
    expect(result.structuredContent).toEqual({
      model: HEAD,
      applied: true,
      added: [
        {
          type: 'entity.create',
          name: '배송',
          physical: { name: 'DELIVERY' },
          id: 'delivery',
        },
        {
          type: 'attribute.create',
          entity: 'delivery',
          name: '배송번호',
          domain: 'number',
          nullable: false,
          physical: { name: 'DLVR_NO' },
          id: 'dlvr_no',
        },
        {
          type: 'key.create',
          entity: 'delivery',
          kind: 'primary',
          attributes: ['dlvr_no'],
          id: 'pk',
        },
      ],
      written: ['entities/delivery.yaml'],
      removed: [],
      issues: { errors: 0, warnings: 0 },
      result: { entity: delivery },
    });
    expect(Object.keys(result.structuredContent as Json)).toEqual(KEYS);
    expect(c.fs.calls.filter((call) => call.startsWith('writeText'))).toEqual([
      'writeText entities/delivery.yaml',
    ]);
    expect(hasErdmaker(await readAll(c.fs))).toBe(false);
  });

  test('add_attribute: the keys of an applied result', async () => {
    const c = await start();
    const result = await c.call('add_attribute', {
      entity: 'tag',
      name: '메모',
      id: 'memo',
    });
    const done = result.structuredContent as Json;
    expect(Object.keys(done)).toEqual(KEYS);
    expect(done.written).toEqual(['entities/tag.yaml']);
    expect(await c.fs.readText('entities/tag.yaml')).toContain('id: memo');
  });

  test('create_relationship: the keys of an applied result', async () => {
    const c = await start();
    const result = await c.call('create_relationship', {
      kind: 'non-identifying',
      parent: 'order',
      child: 'tag',
    });
    const done = result.structuredContent as Json;
    expect(Object.keys(done)).toEqual(KEYS);
    expect(done.written).toEqual([
      'entities/tag.yaml',
      'relationships/order_tag.yaml',
    ]);
    expect(Object.keys(done.result as Json)).toEqual(['relationship', 'child']);
  });

  test('rename: the keys of an applied result', async () => {
    const c = await start();
    const result = await c.call('rename', {
      kind: 'entity',
      id: 'tag',
      name: '꼬리표',
    });
    const done = result.structuredContent as Json;
    expect(Object.keys(done)).toEqual(KEYS);
    expect(done.added).toEqual([
      { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
    ]);
    expect(done.written).toEqual(['entities/tag.yaml']);
  });

  test('changeset, newChangeset, title and description are taken and not used', async () => {
    const files = withFile(
      exampleCopy(),
      changesetFile('hand'),
      handChangeset([{ type: 'entity.update', id: 'tag', set: { name: 'x' } }]),
    );
    const c = await start(files);
    const given = await c.call('rename', {
      kind: 'entity',
      id: 'tag',
      name: '꼬리표',
      changeset: 'nope',
      title: '제목',
      description: '설명',
    });
    expect(given.isError).toBe(false);
    const fresh = await c.call('add_attribute', {
      entity: 'tag',
      name: '메모',
      id: 'memo',
      newChangeset: true,
    });
    expect(fresh.isError).toBe(false);
    const after = await readAll(c.fs);
    expect(after[changesetFile('hand')]).toBe(files[changesetFile('hand')]);
    expect(
      Object.keys(after).filter((path) => path.startsWith('.erdmaker/')),
    ).toEqual([changesetFile('hand')]);
    expect(after['entities/tag.yaml']).toContain('name: 꼬리표');
  });

  test('a refused call writes nothing', async () => {
    const c = await start();
    const result = await c.call('create_entity', { name: '배송', id: 'order' });
    expect(result.structuredContent).toEqual({
      error: {
        code: 'id-taken',
        message: 'commands[0]: entity id "order" is already used',
        index: 0,
        command: { type: 'entity.create', name: '배송', id: 'order' },
      },
    });
    expect(c.fs.counts.writeText).toBe(0);
    expect(c.fs.counts.remove).toBe(0);
  });

  test('apply_changeset runs as with auto-apply off', async () => {
    const c = await start(
      withFile(
        exampleCopy(),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
        ]),
      ),
    );
    const result = await c.call('apply_changeset', { changeset: 'hand' });
    expect(result.structuredContent).toEqual({
      model: HEAD,
      applied: true,
      changeset: 'hand',
      commands: 1,
      written: ['entities/tag.yaml'],
      removed: [],
      issues: { errors: 0, warnings: 0 },
    });
    expect(Object.hasOwn(await readAll(c.fs), changesetFile('hand'))).toBe(
      false,
    );
  });

  test('each edit writes at once: a second edit sees the first in the files', async () => {
    const c = await start();
    await c.call('create_entity', {
      name: '배송',
      id: 'delivery',
      physical: { name: 'DELIVERY' },
    });
    const result = await c.call('add_attribute', {
      entity: 'delivery',
      name: '배송번호',
      id: 'dlvr_no',
      domain: 'number',
      nullable: false,
      primaryKey: true,
    });
    const done = result.structuredContent as Json;
    expect(done.added).toEqual([
      {
        type: 'attribute.create',
        entity: 'delivery',
        name: '배송번호',
        id: 'dlvr_no',
        domain: 'number',
        nullable: false,
      },
      {
        type: 'key.create',
        entity: 'delivery',
        kind: 'primary',
        attributes: ['dlvr_no'],
        id: 'pk',
      },
    ]);
    expect(done.written).toEqual(['entities/delivery.yaml']);
    expect(hasErdmaker(await readAll(c.fs))).toBe(false);
  });
});
