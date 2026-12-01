import { loadModel, validateModel } from '@erdmaker/core';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import {
  exampleCopy,
  memoryFs,
  readAll,
  withFile,
  withoutFile,
  type Files,
} from '../testing/files.js';
import {
  changesetFile,
  changesetText,
  D4,
  D5,
  D_ID,
  handChangeset,
  over,
  unreadableEntityFiles,
} from '../testing/fixtures.js';
import { faultyFs, strayFs, type CountingFs } from '../testing/fs.js';

type Json = Record<string, unknown>;

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };
const FILE = changesetFile(D_ID);
const REMOVE_FAILED =
  'The model was written, but the changeset file could not be removed: ';

/** The model files of `files`, without `.erdmaker/`. */
const modelFiles = (files: Files): Files =>
  Object.fromEntries(
    Object.entries(files).filter(([path]) => !path.startsWith('.erdmaker/')),
  );

describe('apply_changeset', () => {
  let open: Connected[] = [];
  const start = async (...args: Parameters<typeof serve>) => {
    const c = await serve(...args);
    open.push(c);
    return c;
  };
  /** D.4 and D.5 on a new server over `fs`. */
  const scenario = async (fs: CountingFs = over(exampleCopy())) => {
    const c = await start(fs);
    await c.call('create_entity', D4);
    await c.call('create_relationship', D5);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  test('appendix D.9: the open changeset is written and its file removed', async () => {
    const c = await scenario();
    const result = await c.call('apply_changeset', {});
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual({
      model: HEAD,
      applied: true,
      changeset: D_ID,
      commands: 5,
      written: ['entities/delivery.yaml', 'relationships/order_delivery.yaml'],
      removed: [],
      issues: { errors: 0, warnings: 0 },
    });
    expect(Object.keys(result.structuredContent as Json)).toEqual([
      'model',
      'applied',
      'changeset',
      'commands',
      'written',
      'removed',
      'issues',
    ]);
    const files = await readAll(c.fs);
    expect(Object.hasOwn(files, FILE)).toBe(false);
    expect(files['.erdmaker/.gitignore']).toBe('*\n');
  });

  test('appendix D.12: a second apply_changeset {} finds no open changeset', async () => {
    const c = await scenario();
    await c.call('apply_changeset', {});
    const result = await c.call('apply_changeset', {});
    expect(result.structuredContent).toEqual({
      error: {
        code: 'changeset-not-found',
        message: 'No open changeset for model ".". Pending: none',
        changesets: [],
      },
    });
  });

  test('with changeset: that changeset is applied', async () => {
    const fs = over(
      withFile(
        exampleCopy(),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
        ]),
      ),
    );
    const c = await start(fs);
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
    expect(await fs.readText('entities/tag.yaml')).toContain('name: 꼬리표');
  });

  test('an open changeset whose file went away: No open changeset, and it is no longer open', async () => {
    const c = await scenario();
    const text = await c.fs.readText(FILE);
    await c.fs.remove(FILE);
    const gone = await c.call('apply_changeset', {});
    expect(gone.structuredContent).toEqual({
      error: {
        code: 'changeset-not-found',
        message: 'No open changeset for model ".". Pending: none',
        changesets: [],
      },
    });
    await c.fs.writeText(FILE, text);
    const back = await c.call('apply_changeset', {});
    expect(back.structuredContent).toEqual({
      error: {
        code: 'changeset-not-found',
        message: `No open changeset for model ".". Pending: ${D_ID}`,
        changesets: [D_ID],
      },
    });
  });

  test('a changeset that changes nothing: nothing written, the file removed', async () => {
    const fs = over(
      withFile(
        exampleCopy(),
        changesetFile('same'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '태그' } },
        ]),
      ),
    );
    const c = await start(fs);
    const result = await c.call('apply_changeset', { changeset: 'same' });
    expect(result.structuredContent).toMatchObject({
      written: [],
      removed: [],
      commands: 1,
    });
    expect(fs.counts.remove).toBe(1);
    expect(await readAll(fs)).toEqual(exampleCopy());
  });

  test('a changeset written by hand with entity.delete and subjectArea.create is applied', async () => {
    const fs = over(
      withFile(
        exampleCopy(),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.delete', id: 'category' },
          { type: 'subjectArea.create', name: '배송', id: 'shipping' },
        ]),
      ),
    );
    const c = await start(fs);
    const result = await c.call('apply_changeset', { changeset: 'hand' });
    expect(result.structuredContent).toEqual({
      model: HEAD,
      applied: true,
      changeset: 'hand',
      commands: 2,
      written: [
        'entities/product.yaml',
        'layouts/catalog.json',
        'subject-areas/catalog.yaml',
        'subject-areas/shipping.yaml',
      ],
      removed: [
        'entities/category.yaml',
        'relationships/category_classifies_product.yaml',
        'relationships/category_has_subcategory.yaml',
      ],
      issues: { errors: 0, warnings: 0 },
    });
  });

  test('issues counts the errors the model had before', async () => {
    const example = exampleCopy();
    const files = withFile(
      example,
      'subject-areas/catalog.yaml',
      example['subject-areas/catalog.yaml']!.replace(
        '  - tag\n',
        '  - tag\n  - ghost\n',
      ),
    );
    const fs = over(
      withFile(
        files,
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
        ]),
      ),
    );
    const c = await start(fs);
    const result = await c.call('apply_changeset', { changeset: 'hand' });
    expect(result.structuredContent).toMatchObject({
      issues: { errors: 1, warnings: 0 },
    });
  });

  test('writeChanges refused by the adapter: io, and the changeset stays', async () => {
    const fs = faultyFs(memoryFs(exampleCopy()));
    const c = await scenario(fs);
    const text = await fs.readText(FILE);
    fs.failWrite.add('relationships/order_delivery.yaml');
    const result = await c.call('apply_changeset', {});
    expect(result.structuredContent).toEqual({
      error: {
        code: 'io',
        message:
          "EACCES: permission denied, open 'relationships/order_delivery.yaml'",
      },
    });
    expect(await fs.readText(FILE)).toBe(text);
    expect(fs.counts.remove).toBe(0);
  });

  describe('AC-07 낡은 변경안과 두 번 적용', () => {
    test('order.yaml gone: not-found, stale, index 4; every file as it was', async () => {
      const c = await scenario();
      await c.fs.remove('entities/order.yaml');
      const before = await readAll(c.fs);
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toEqual({
        error: {
          code: 'not-found',
          message: 'commands[4]: entity "order" does not exist',
          index: 4,
          changeset: D_ID,
          stale: true,
        },
      });
      expect(result.texts[0]!.split('\n').at(-1)).toBe(
        `The pending changeset ${D_ID} no longer applies to the files. Fix the files, or start over with newChangeset: true.`,
      );
      expect(await readAll(c.fs)).toEqual(before);
    });

    test('a copy of the applied changeset put back: id-taken with stale; and it is not the open one any more', async () => {
      const c = await scenario();
      const text = await c.fs.readText(FILE);
      await c.call('apply_changeset', {});
      await c.fs.writeText(FILE, text);
      const before = await readAll(c.fs);
      expect((await c.call('apply_changeset', {})).structuredContent).toEqual({
        error: {
          code: 'changeset-not-found',
          message: `No open changeset for model ".". Pending: ${D_ID}`,
          changesets: [D_ID],
        },
      });
      const again = await c.call('apply_changeset', { changeset: D_ID });
      expect(again.structuredContent).toEqual({
        error: {
          code: 'id-taken',
          message: 'commands[0]: entity id "delivery" is already used',
          index: 0,
          changeset: D_ID,
          stale: true,
        },
      });
      expect(await readAll(c.fs)).toEqual(before);
    });
  });

  describe('AC-08 상관없는 변경', () => {
    test('tag.yaml changed outside: applied, and the change stays', async () => {
      const c = await scenario();
      const tag = (await c.fs.readText('entities/tag.yaml')).replace(
        'name: 태그\n',
        'name: 밖에서 고친 태그\n',
      );
      await c.fs.writeText('entities/tag.yaml', tag);
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toMatchObject({
        applied: true,
        written: [
          'entities/delivery.yaml',
          'relationships/order_delivery.yaml',
        ],
        removed: [],
      });
      expect(await c.fs.readText('entities/tag.yaml')).toBe(tag);
      const loaded = await loadModel(c.fs, '');
      expect([
        ...loaded.issues,
        ...validateModel(loaded.model, loaded.positions),
      ]).toEqual([]);
    });
  });

  describe('AC-21 빈 변경안', () => {
    const EMPTY = changesetText({
      version: 1,
      model: 'shop',
      createdAt: '2026-12-01T09:30:12Z',
      commands: [],
    });
    const ERROR = {
      error: {
        code: 'invalid-command',
        message: '/commands must NOT have fewer than 1 items',
        changeset: 'empty',
      },
    };
    const calls: readonly [string, Json][] = [
      ['get_entity', { entity: 'order', changeset: 'empty' }],
      [
        'rename',
        { kind: 'entity', id: 'tag', name: '꼬리표', changeset: 'empty' },
      ],
      ['apply_changeset', { changeset: 'empty' }],
    ];

    test.each(calls)(
      '%s: invalid-command without stale or index, the file kept',
      async (tool, args) => {
        const files = withFile(exampleCopy(), changesetFile('empty'), EMPTY);
        const fs = over(files);
        const c = await start(fs);
        const result = await c.call(tool, args);
        expect(result.structuredContent).toEqual(ERROR);
        expect(result.texts).toEqual([
          'invalid-command: /commands must NOT have fewer than 1 items',
        ]);
        expect(fs.counts.writeText).toBe(0);
        expect(fs.counts.remove).toBe(0);
        expect(await readAll(fs)).toEqual(files);
      },
    );

    test('a changeset file the server writes holds one command or more', async () => {
      const c = await start(over(exampleCopy()));
      const failed = await c.call('rename', {
        kind: 'entity',
        id: 'nope',
        name: 'x',
      });
      expect(failed.isError).toBe(true);
      expect(
        Object.keys(await readAll(c.fs)).some((path) =>
          path.startsWith('.erdmaker/'),
        ),
      ).toBe(false);
      await c.call('rename', { kind: 'entity', id: 'tag', name: 'x' });
      const file = JSON.parse(await c.fs.readText(FILE)) as {
        commands: Json[];
      };
      expect(file.commands).toHaveLength(1);
    });
  });

  describe('AC-22 변경안 파일을 지우지 못함', () => {
    test('a changeset that makes things: io with the words of C.2, the model written, the changeset kept; again: id-taken', async () => {
      const fs = faultyFs(memoryFs(exampleCopy()));
      const c = await scenario(fs);
      const text = await fs.readText(FILE);
      fs.failRemove.add(FILE);
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toEqual({
        error: {
          code: 'io',
          message: `${REMOVE_FAILED}EACCES: permission denied, unlink '${FILE}'`,
        },
      });
      expect(
        (
          result.structuredContent as { error: { message: string } }
        ).error.message.startsWith(REMOVE_FAILED),
      ).toBe(true);
      const files = await readAll(fs);
      expect(files[FILE]).toBe(text);
      expect(Object.hasOwn(files, 'entities/delivery.yaml')).toBe(true);
      expect(Object.hasOwn(files, 'relationships/order_delivery.yaml')).toBe(
        true,
      );
      fs.failRemove.clear();
      const again = await c.call('apply_changeset', { changeset: D_ID });
      expect(again.structuredContent).toEqual({
        error: {
          code: 'id-taken',
          message: 'commands[0]: entity id "delivery" is already used',
          index: 0,
          changeset: D_ID,
          stale: true,
        },
      });
      expect(await fs.readText(FILE)).toBe(text);
    });

    test('a changeset of one rename: io, then applied again and its file removed', async () => {
      const fs = faultyFs(memoryFs(exampleCopy()));
      const c = await start(fs);
      await c.call('rename', { kind: 'entity', id: 'tag', name: '꼬리표' });
      fs.failRemove.add(FILE);
      const failed = await c.call('apply_changeset', {});
      expect(failed.structuredContent).toEqual({
        error: {
          code: 'io',
          message: `${REMOVE_FAILED}EACCES: permission denied, unlink '${FILE}'`,
        },
      });
      expect(await fs.readText('entities/tag.yaml')).toContain('name: 꼬리표');
      fs.failRemove.clear();
      const again = await c.call('apply_changeset', { changeset: D_ID });
      expect(again.structuredContent).toEqual({
        model: HEAD,
        applied: true,
        changeset: D_ID,
        commands: 1,
        written: [],
        removed: [],
        issues: { errors: 0, warnings: 0 },
      });
      expect(Object.hasOwn(await readAll(fs), FILE)).toBe(false);
    });
  });

  describe('잇고 적용', () => {
    test('a changeset joined twice is applied whole, and the model files match what the core makes', async () => {
      const c = await scenario();
      await c.call('rename', { kind: 'entity', id: 'tag', name: '꼬리표' });
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toMatchObject({
        commands: 6,
        written: [
          'entities/delivery.yaml',
          'entities/tag.yaml',
          'relationships/order_delivery.yaml',
        ],
      });
      const files = modelFiles(await readAll(c.fs));
      expect(Object.keys(files)).toEqual(
        Object.keys(
          modelFiles({
            ...withoutFile(exampleCopy(), 'model.yaml'),
            'model.yaml': '',
            'entities/delivery.yaml': '',
            'relationships/order_delivery.yaml': '',
          }),
        ).sort(),
      );
    });
  });
});

describe('apply_changeset: 4단계 리뷰', () => {
  let open: Connected[] = [];
  const start = async (...args: Parameters<typeof serve>) => {
    const c = await serve(...args);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });

  const RENAME = handChangeset([
    { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
  ]);

  test('applying a changeset given by id that is not the open one keeps the open one open', async () => {
    const c = await start(
      over(withFile(exampleCopy(), changesetFile('hand'), RENAME)),
    );
    await c.call('create_entity', D4);
    const hand = await c.call('apply_changeset', { changeset: 'hand' });
    expect(hand.isError).toBe(false);
    const result = await c.call('apply_changeset', {});
    expect(result.isError).toBe(false);
    expect((result.structuredContent as Json).changeset).toBe(D_ID);
  });

  test('after the changeset file could not be removed, a plain apply_changeset {} still finds it: id-taken with stale', async () => {
    const fs = faultyFs(memoryFs(exampleCopy()));
    const c = await start(fs);
    await c.call('create_entity', D4);
    await c.call('create_relationship', D5);
    fs.failRemove.add(FILE);
    expect((await c.call('apply_changeset', {})).isError).toBe(true);
    fs.failRemove.clear();
    const again = await c.call('apply_changeset', {});
    expect(again.structuredContent).toEqual({
      error: {
        code: 'id-taken',
        message: 'commands[0]: entity id "delivery" is already used',
        index: 0,
        changeset: D_ID,
        stale: true,
      },
    });
  });

  test('the issues of an apply count the read errors too (entities/bad.yaml gives two)', async () => {
    const c = await start(
      over(withFile(unreadableEntityFiles(), changesetFile('hand'), RENAME)),
    );
    const result = await c.call('apply_changeset', { changeset: 'hand' });
    expect(result.isError).toBe(false);
    expect((result.structuredContent as Json).issues).toEqual({
      errors: 2,
      warnings: 0,
    });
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

describe('apply_changeset: 6단계 리뷰', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('a file put where the save is to write, after the read: io with the core’s words, no stderr line, the changeset kept', async () => {
    const calls: [string, Json][] = [
      ['create_entity', D4],
      ['apply_changeset', {}],
    ];
    const nth = await entityLists(calls, false);
    const fs = strayFs(memoryFs(exampleCopy()), {
      before: 'list entities',
      nth,
      path: STRAY,
      text: STRAY_TEXT,
    });
    const logged = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const c = await serve(fs);
    try {
      expect((await c.call('create_entity', D4)).isError).toBe(false);
      const changeset = await fs.readText(FILE);
      const result = await c.call('apply_changeset', {});
      expect(result.structuredContent).toEqual({
        error: { code: 'io', message: REFUSED },
      });
      expect(logged).not.toHaveBeenCalled();
      const files = await readAll(fs);
      expect(files[FILE]).toBe(changeset);
      expect(files[STRAY]).toBe(STRAY_TEXT);
    } finally {
      await c.close();
    }
  });
});
