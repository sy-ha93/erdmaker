import { createEditor, loadModel } from '@erdmaker/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { SaveRefused, saveModel } from './changeset/index.js';
import { serve, type Connected } from '../testing/connect.js';
import { exampleCopy, memoryFs, readAll, withFile } from '../testing/files.js';
import { changesetFile, D4, handChangeset, over } from '../testing/fixtures.js';
import { strayFs } from '../testing/fs.js';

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

/** The lists of `entities` a run of `calls` makes on the example, the save's being the last. */
async function entityLists(
  calls: readonly [string, Json][],
  autoApply: boolean,
): Promise<number> {
  const fs = over(exampleCopy());
  const c = await serve(fs, { autoApply });
  try {
    for (const [tool, input] of calls) {
      expect((await c.call(tool, input)).isError).toBe(false);
    }
  } finally {
    await c.close();
  }
  return fs.calls.filter((call) => call === 'list entities').length;
}

const STRAY = 'entities/delivery.yaml';
const STRAY_TEXT = [
  'id: someone',
  'name: 남의 파일',
  'attributes: []',
  '',
].join('\n');
const REFUSED = `Cannot save: ${STRAY} already exists and is not part of the model`;

describe('자동 적용: 6단계 리뷰', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('a file put where the save is to write, after the read: io with the core’s words, no stderr line, nothing written', async () => {
    const nth = await entityLists([['create_entity', D4]], true);
    const fs = strayFs(memoryFs(exampleCopy()), {
      before: 'list entities',
      nth,
      path: STRAY,
      text: STRAY_TEXT,
    });
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const c = await serve(fs, { autoApply: true });
    try {
      const result = await c.call('create_entity', D4);
      expect(result.structuredContent).toEqual({
        error: { code: 'io', message: REFUSED },
      });
      expect(logged).not.toHaveBeenCalled();
      expect(fs.counts.writeText).toBe(0);
      const files = await readAll(fs);
      expect(files[STRAY]).toBe(STRAY_TEXT);
      expect(hasErdmaker(files)).toBe(false);
    } finally {
      await c.close();
    }
  });

  test('saveModel: a TypeError of writeChanges passes on as it is; its own refusal is a SaveRefused with the core’s error as cause', async () => {
    const fs = memoryFs({ ...exampleCopy(), ...exampleCopy('sub/') });
    const root = (await loadModel(fs, '')).model;
    const sub = (await loadModel(fs, 'sub')).model;
    const wrong = await saveModel(fs, root, sub).catch(
      (error: unknown) => error,
    );
    expect(wrong).toBeInstanceOf(TypeError);
    expect(wrong).not.toBeInstanceOf(SaveRefused);
    expect((wrong as Error).message).toBe(
      'Cannot save: the two models have different folders',
    );
    const ran = createEditor(root).execute({
      type: 'entity.create',
      name: '배송',
      id: 'delivery',
    });
    expect(ran.ok).toBe(true);
    await fs.writeText(STRAY, STRAY_TEXT);
    const refused = await saveModel(
      fs,
      root,
      (ran as unknown as { model: typeof root }).model,
    ).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(SaveRefused);
    expect((refused as Error).message).toBe(REFUSED);
    expect((refused as Error).cause).toBeInstanceOf(Error);
    expect((refused as Error).cause).not.toBeInstanceOf(TypeError);
  });
});
