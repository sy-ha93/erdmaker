import { afterEach, describe, expect, test, vi } from 'vitest';
import { clientAuthor } from './client-info.js';
import { serve, type Connected } from '../testing/connect.js';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  readAll,
  withFile,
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
  twoCopiesFiles,
  unreadableEntityFiles,
} from '../testing/fixtures.js';
import { faultyFs } from '../testing/fs.js';

type Json = Record<string, unknown>;

/** The commands of appendix D.6. */
const D6_COMMANDS = (JSON.parse(D6_TEXT) as { commands: Json[] }).commands;

/** The entity `delivery` that D.4 makes, as its file holds it. */
const DELIVERY = {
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
    {
      id: 'dlvr_dtm',
      name: '배송일시',
      domain: 'datetime',
      physical: { name: 'DLVR_DTM' },
    },
  ],
  keys: [{ id: 'pk', kind: 'primary', attributes: ['dlvr_no'] }],
};

const HEAD = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** A `random` that gives `values` in turn. */
const inTurn = (...values: string[]) => {
  let at = 0;
  return () => values[at++ % values.length]!;
};

const structured = (result: { structuredContent: unknown }) =>
  result.structuredContent as Json & {
    changeset: { id: string; file: string; commands: number; created: boolean };
    added: Json[];
    pending: Json[];
    result: Json;
  };

describe('편집 도구', () => {
  let open: Connected[] = [];
  const start = async (...args: Parameters<typeof serve>) => {
    const c = await serve(...args);
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
    vi.restoreAllMocks();
  });

  describe('create_entity', () => {
    test('appendix D.4: the whole result', async () => {
      const c = await start(over(exampleCopy()));
      const result = await c.call('create_entity', D4);
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual({
        model: HEAD,
        applied: false,
        changeset: {
          id: D_ID,
          file: `.erdmaker/changesets/${D_ID}.json`,
          commands: 4,
          created: true,
        },
        added: D6_COMMANDS.slice(0, 4),
        pending: [
          {
            change: 'added',
            kind: 'entity',
            id: 'delivery',
            file: 'entities/delivery.yaml',
          },
        ],
        result: { entity: DELIVERY },
      });
      expect(Object.keys(result.structuredContent as Json)).toEqual([
        'model',
        'applied',
        'changeset',
        'added',
        'pending',
        'result',
      ]);
      expect(result.texts).toEqual([JSON.stringify(result.structuredContent)]);
    });

    test('the file after D.4: a new changeset, no updatedAt, empty records', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', D4);
      expect(await c.fs.readText(changesetFile(D_ID))).toBe(
        changesetText({
          version: 1,
          model: 'shop',
          title: '배송 엔터티 추가',
          createdAt: '2026-12-01T09:30:12Z',
          author: {
            tool: 'erdmaker-mcp',
            toolVersion: '0.0.0',
            client: 'claude-code',
            clientVersion: '2.1.333',
          },
          commands: D6_COMMANDS.slice(0, 4),
          generated: [],
          generatedKeys: [],
        }),
      );
    });

    test('without attributes: one entity.create with its id', async () => {
      const c = await start(over(exampleCopy()));
      const done = structured(
        await c.call('create_entity', {
          name: '배송',
          physical: { name: 'DELIVERY' },
        }),
      );
      expect(done.added).toEqual([D6_COMMANDS[0]]);
      expect(done.changeset.commands).toBe(1);
      expect(done.result).toEqual({
        entity: {
          id: 'delivery',
          name: '배송',
          physical: { name: 'DELIVERY' },
          attributes: [],
        },
      });
    });

    test('attributes, none in the key: no key command and no key', async () => {
      const c = await start(over(exampleCopy()));
      const done = structured(
        await c.call('create_entity', {
          ...D4,
          attributes: D4.attributes.map((item) => {
            const rest: Record<string, unknown> = { ...item };
            delete rest.primaryKey;
            return rest;
          }),
        }),
      );
      expect(done.added).toEqual(D6_COMMANDS.slice(0, 3));
      expect(done.result).toEqual({
        entity: { ...DELIVERY, keys: undefined },
      });
      expect(Object.hasOwn(done.result.entity as Json, 'keys')).toBe(false);
    });

    test('primaryKey: false is as if it were not given', async () => {
      const c = await start(over(exampleCopy()));
      const done = structured(
        await c.call('create_entity', {
          ...D4,
          attributes: D4.attributes.map((item) => ({
            ...item,
            primaryKey: false,
          })),
        }),
      );
      expect(done.added).toEqual(D6_COMMANDS.slice(0, 3));
    });
  });

  describe('create_relationship', () => {
    test('appendix D.5: the same changeset, five commands, the migrated ord_no', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', D4);
      const result = await c.call('create_relationship', D5);
      const done = structured(result);
      expect(done.changeset).toEqual({
        id: D_ID,
        file: `.erdmaker/changesets/${D_ID}.json`,
        commands: 5,
        created: false,
      });
      expect(done.added).toEqual([D6_COMMANDS[4]]);
      expect(done.added[0]!.id).toBe('order_delivery');
      const child = done.result.child as { attributes: Json[] };
      expect(child.attributes.at(-1)).toMatchObject({
        id: 'ord_no',
        name: '주문번호',
        migratedFrom: [{ relationship: 'order_delivery', attribute: 'ord_no' }],
      });
      expect(child.attributes.map((item) => item.id)).toEqual([
        'dlvr_no',
        'dlvr_dtm',
        'ord_no',
      ]);
      expect((done.result.relationship as Json).id).toBe('order_delivery');
      expect(done.pending).toEqual([
        {
          change: 'added',
          kind: 'entity',
          id: 'delivery',
          file: 'entities/delivery.yaml',
        },
        {
          change: 'added',
          kind: 'relationship',
          id: 'order_delivery',
          file: 'relationships/order_delivery.yaml',
        },
      ]);
    });

    describe('AC-02 변경안 파일', () => {
      test('after D.4 and D.5 the changeset file is appendix D.6 to the byte', async () => {
        const c = await start(over(exampleCopy()));
        await c.call('create_entity', D4);
        await c.call('create_relationship', D5);
        const text = await c.fs.readText(changesetFile(D_ID));
        expect(text).toBe(D6_TEXT);
        expect(Buffer.byteLength(text)).toBe(1484);
      });

      test('its five commands, each with its id written in', async () => {
        const c = await start(over(exampleCopy()));
        await c.call('create_entity', D4);
        await c.call('create_relationship', D5);
        const file = JSON.parse(await c.fs.readText(changesetFile(D_ID))) as {
          commands: Json[];
        };
        expect(file.commands.map((item) => [item.type, item.id])).toEqual([
          ['entity.create', 'delivery'],
          ['attribute.create', 'dlvr_no'],
          ['attribute.create', 'dlvr_dtm'],
          ['key.create', 'pk'],
          ['relationship.create', 'order_delivery'],
        ]);
      });
    });

    test('many-to-many: the result has no child', async () => {
      const c = await start(over(exampleCopy()));
      const done = structured(
        await c.call('create_relationship', {
          kind: 'many-to-many',
          parent: 'order',
          child: 'tag',
        }),
      );
      expect(Object.keys(done.result)).toEqual(['relationship']);
      expect(done.result.relationship).toMatchObject({
        kind: 'many-to-many',
        parent: 'order',
        child: 'tag',
      });
    });
  });

  describe('AC-05 롤네임 없는 자기 참조', () => {
    const SELF = { kind: 'non-identifying', parent: 'order', child: 'order' };
    const R04 =
      '"order_order": order.ord_no must migrate to exactly one attribute of "order" (found 0)';
    const MESSAGE =
      'The command would break the model: relationship "order_order" needs a rolename for "order.ord_no": a self-reference needs one';

    test('validation, R04 and the rolename it needs', async () => {
      const c = await start(over(exampleCopy()));
      const result = await c.call('create_relationship', SELF);
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        error: {
          code: 'validation',
          message: MESSAGE,
          issues: [
            {
              rule: 'R04',
              severity: 'error',
              file: 'relationships/order_order.yaml',
              path: '',
              message: R04,
            },
          ],
          issueTotal: 1,
          rolenameNeeds: [
            { attribute: 'ord_no', needed: true, reason: 'self-reference' },
          ],
        },
      });
    });

    test('the text of the error is three lines', async () => {
      const c = await start(over(exampleCopy('shop/')));
      const result = await c.call('create_relationship', SELF);
      expect(result.texts).toEqual([
        [
          `validation: ${MESSAGE}`,
          `shop/relationships/order_order.yaml: ${R04} [R04]`,
          'rolename needed for "ord_no": self-reference',
        ].join('\n'),
      ]);
    });

    test('nothing is written', async () => {
      const fs = over(exampleCopy());
      const c = await start(fs);
      await c.call('create_relationship', SELF);
      expect(fs.counts.writeText).toBe(0);
      expect(fs.counts.remove).toBe(0);
    });
  });

  describe('add_attribute', () => {
    test('appendix D "PK에 더하기": key.update puts the new id after the key', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', D4);
      const done = structured(
        await c.call('add_attribute', {
          entity: 'delivery',
          name: '배송순번',
          primaryKey: true,
          changeset: D_ID,
        }),
      );
      const id = done.added[0]!.id;
      expect(typeof id).toBe('string');
      expect(done.added).toEqual([
        { type: 'attribute.create', entity: 'delivery', name: '배송순번', id },
        {
          type: 'key.update',
          entity: 'delivery',
          id: 'pk',
          set: { attributes: ['dlvr_no', id] },
        },
      ]);
      expect((done.result.entity as typeof DELIVERY).keys).toEqual([
        { id: 'pk', kind: 'primary', attributes: ['dlvr_no', id] },
      ]);
    });

    test('primaryKey on an entity with no primary key: key.create', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', { name: '무키', id: 'nopk' });
      const done = structured(
        await c.call('add_attribute', {
          entity: 'nopk',
          name: '번호',
          id: 'no',
          domain: 'number',
          nullable: false,
          primaryKey: true,
        }),
      );
      expect(done.added[1]).toEqual({
        type: 'key.create',
        entity: 'nopk',
        kind: 'primary',
        attributes: ['no'],
        id: 'pk',
      });
      expect(done.result).toEqual({
        entity: {
          id: 'nopk',
          name: '무키',
          attributes: [
            { id: 'no', name: '번호', domain: 'number', nullable: false },
          ],
          keys: [{ id: 'pk', kind: 'primary', attributes: ['no'] }],
        },
      });
    });

    test('before puts it before that attribute', async () => {
      const c = await start(over(exampleCopy()));
      const done = structured(
        await c.call('add_attribute', {
          entity: 'tag',
          name: '메모',
          id: 'memo',
          before: 'tag_nm',
        }),
      );
      const entity = done.result.entity as { attributes: Json[] };
      expect(entity.attributes.map((item) => item.id)).toEqual([
        'tag_no',
        'memo',
        'tag_nm',
      ]);
      expect(done.pending).toEqual([
        {
          change: 'modified',
          kind: 'entity',
          id: 'tag',
          file: 'entities/tag.yaml',
        },
      ]);
    });
  });

  describe('rename', () => {
    const cases: readonly [string, Json, (result: Json) => void][] = [
      [
        'entity',
        { kind: 'entity', id: 'tag', name: '꼬리표' },
        (result) => {
          expect(Object.keys(result)).toEqual(['entity']);
          expect(result.entity).toMatchObject({ id: 'tag', name: '꼬리표' });
        },
      ],
      [
        'attribute',
        { kind: 'attribute', entity: 'tag', id: 'tag_nm', name: '꼬리표명' },
        (result) => {
          expect(Object.keys(result)).toEqual(['entity']);
          const entity = result.entity as { id: string; attributes: Json[] };
          expect(entity.id).toBe('tag');
          expect(entity.attributes[1]).toMatchObject({
            id: 'tag_nm',
            name: '꼬리표명',
          });
        },
      ],
      [
        'key',
        { kind: 'key', entity: 'tag', id: 'pk', physicalName: 'PK_TAG2' },
        (result) => {
          expect(Object.keys(result)).toEqual(['entity']);
          const entity = result.entity as { id: string; keys: Json[] };
          expect(entity.id).toBe('tag');
          expect(entity.keys[0]).toEqual({
            id: 'pk',
            kind: 'primary',
            attributes: ['tag_no'],
            physical: { name: 'PK_TAG2' },
          });
        },
      ],
      [
        'relationship',
        { kind: 'relationship', id: 'product_has_tag', name: '태깅' },
        (result) => {
          expect(Object.keys(result)).toEqual(['relationship']);
          expect(result.relationship).toMatchObject({
            id: 'product_has_tag',
            name: '태깅',
          });
        },
      ],
      [
        'subjectArea',
        { kind: 'subjectArea', id: 'sales', name: '판매' },
        (result) => {
          expect(result).toEqual({
            subjectArea: {
              id: 'sales',
              name: '판매',
              group: 'trade',
              entities: [
                'address',
                'customer',
                'order',
                'order_item',
                'product',
              ],
            },
          });
        },
      ],
    ];

    test.each(cases)(
      'the result of a rename of %s (appendix B.2)',
      async (_kind, input, check) => {
        const c = await start(over(exampleCopy()));
        const result = await c.call('rename', input);
        expect(result.isError).toBe(false);
        check(structured(result).result);
      },
    );

    const rules: readonly [Json, string][] = [
      [{ kind: 'entity', id: 'tag' }, 'rename needs name or physicalName'],
      [{ kind: 'key', id: 'pk', name: 'x' }, 'rename of key needs entity'],
      [
        {
          kind: 'relationship',
          id: 'product_has_tag',
          entity: 'tag',
          name: 'x',
        },
        'rename of relationship does not take entity',
      ],
      [
        { kind: 'subjectArea', id: 'sales', physicalName: 'SALES' },
        'rename of subjectArea does not take physicalName',
      ],
    ];

    test.each(rules)('rule of rename: %j → %s', async (input, message) => {
      const fs = over(exampleCopy());
      const c = await start(fs);
      const result = await c.call('rename', input);
      expect(result.structuredContent).toEqual({
        error: { code: 'invalid-input', message },
      });
      expect(fs.total()).toBe(0);
    });
  });

  describe('공통', () => {
    test('changeset and newChangeset together are invalid-input', async () => {
      const fs = over(exampleCopy());
      const c = await start(fs);
      const result = await c.call('create_entity', {
        name: '배송',
        changeset: 'x',
        newChangeset: true,
      });
      expect(result.structuredContent).toEqual({
        error: {
          code: 'invalid-input',
          message: 'changeset and newChangeset cannot be given together',
        },
      });
      expect(fs.total()).toBe(0);
    });

    test('newChangeset: true makes a second changeset file', async () => {
      const c = await start(over(exampleCopy()), {
        random: inTurn('3f9a1c', '000001'),
      });
      await c.call('create_entity', { name: '가', id: 'ga' });
      const second = structured(
        await c.call('create_entity', {
          name: '나',
          id: 'na',
          newChangeset: true,
        }),
      );
      expect(second.changeset).toEqual({
        id: '20261201t093012z-000001',
        file: '.erdmaker/changesets/20261201t093012z-000001.json',
        commands: 1,
        created: true,
      });
      expect(Object.keys(await readAll(c.fs, '.erdmaker/changesets'))).toEqual([
        '.erdmaker/changesets/20261201t093012z-000001.json',
        `.erdmaker/changesets/${D_ID}.json`,
      ]);
    });

    test('changeset joins the one given, not the open one', async () => {
      const c = await start(over(exampleCopy()), {
        random: inTurn('3f9a1c', '000001'),
      });
      await c.call('create_entity', { name: '가', id: 'ga' });
      await c.call('create_entity', {
        name: '나',
        id: 'na',
        newChangeset: true,
      });
      const done = structured(
        await c.call('create_entity', {
          name: '다',
          id: 'da',
          changeset: D_ID,
        }),
      );
      expect(done.changeset).toMatchObject({
        id: D_ID,
        commands: 2,
        created: false,
      });
      const other = JSON.parse(
        await c.fs.readText(changesetFile('20261201t093012z-000001')),
      ) as { commands: Json[] };
      expect(other.commands).toHaveLength(1);
    });

    test('title and description: only those given change', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', {
        name: '가',
        id: 'ga',
        title: '처음',
        description: '설명 하나',
      });
      await c.call('create_entity', {
        name: '나',
        id: 'na',
        description: '설명 둘',
      });
      const file = JSON.parse(await c.fs.readText(changesetFile(D_ID))) as Json;
      expect([file.title, file.description]).toEqual(['처음', '설명 둘']);
    });

    test('a changeset joined later gets updatedAt and keeps createdAt', async () => {
      let now = new Date('2026-12-01T09:30:12Z');
      const c = await start(over(exampleCopy()), { now: () => now });
      await c.call('create_entity', { name: '가', id: 'ga' });
      now = new Date('2026-12-02T01:02:03Z');
      await c.call('create_entity', { name: '나', id: 'na' });
      const file = JSON.parse(await c.fs.readText(changesetFile(D_ID))) as Json;
      expect([file.createdAt, file.updatedAt]).toEqual([
        '2026-12-01T09:30:12Z',
        '2026-12-02T01:02:03Z',
      ]);
    });

    test('author: the tool, its version and the name and version of the client', async () => {
      const c = await start(
        over(exampleCopy()),
        {},
        {
          name: 'other-client',
          version: '9.8.7',
        },
      );
      await c.call('create_entity', { name: '가', id: 'ga' });
      const file = JSON.parse(await c.fs.readText(changesetFile(D_ID))) as Json;
      expect(JSON.stringify(file.author)).toBe(
        JSON.stringify({
          tool: 'erdmaker-mcp',
          toolVersion: '0.0.0',
          client: 'other-client',
          clientVersion: '9.8.7',
        }),
      );
    });

    test('opened one folder above the model: the file is shop/.erdmaker/changesets/<id>.json', async () => {
      const c = await start(over(exampleCopy('shop/')));
      const done = structured(await c.call('create_entity', D4));
      expect(done.model).toEqual({ ...HEAD, dir: 'shop' });
      expect(done.changeset.file).toBe(
        `shop/.erdmaker/changesets/${D_ID}.json`,
      );
      expect(done.pending).toEqual([
        {
          change: 'added',
          kind: 'entity',
          id: 'delivery',
          file: 'shop/entities/delivery.yaml',
        },
      ]);
      expect(await c.fs.readText(done.changeset.file)).toContain(
        '"model": "shop"',
      );
    });

    test('two models: the changeset of model b is under b/.erdmaker/changesets', async () => {
      const fs = over(twoCopiesFiles());
      const c = await start(fs);
      const done = structured(
        await c.call('create_entity', { name: '가', id: 'ga', model: 'b' }),
      );
      expect(done.changeset.file).toBe(`b/.erdmaker/changesets/${D_ID}.json`);
      expect(fs.calls.filter((call) => call.startsWith('writeText'))).toEqual([
        'writeText b/.erdmaker/.gitignore',
        `writeText b/.erdmaker/changesets/${D_ID}.json`,
      ]);
    });

    test('.gitignore is written as "*\\n" before the changeset', async () => {
      const fs = over(exampleCopy());
      const c = await start(fs);
      await c.call('create_entity', { name: '가', id: 'ga' });
      expect(await fs.readText('.erdmaker/.gitignore')).toBe('*\n');
      expect(fs.calls.filter((call) => call.startsWith('writeText'))).toEqual([
        'writeText .erdmaker/.gitignore',
        `writeText .erdmaker/changesets/${D_ID}.json`,
      ]);
    });

    test('a .gitignore that is there stays as it is, to the byte', async () => {
      const fs = over(
        withFile(exampleCopy(), '.erdmaker/.gitignore', '# mine\r\n!x\n'),
      );
      const c = await start(fs);
      await c.call('create_entity', { name: '가', id: 'ga' });
      expect(await fs.readText('.erdmaker/.gitignore')).toBe('# mine\r\n!x\n');
    });

    test('with auto-apply off an edit writes nothing outside .erdmaker/ and removes nothing', async () => {
      const files = exampleCopy();
      const fs = over(files);
      const c = await start(fs);
      await c.call('create_entity', D4);
      await c.call('create_relationship', D5);
      await c.call('add_attribute', {
        entity: 'order',
        name: '메모',
        id: 'memo',
      });
      await c.call('rename', { kind: 'entity', id: 'tag', name: '꼬리표' });
      expect(
        fs.calls
          .filter((call) => call.startsWith('writeText'))
          .every((call) => call.startsWith('writeText .erdmaker/')),
      ).toBe(true);
      expect(fs.counts.remove).toBe(0);
      const after = await readAll(fs);
      for (const [path, text] of Object.entries(files))
        expect(after[path]).toBe(text);
    });

    test('an open changeset whose file went away is no longer open: a new one is made', async () => {
      const c = await start(over(exampleCopy()), {
        random: inTurn('3f9a1c', '000001'),
      });
      await c.call('create_entity', { name: '가', id: 'ga' });
      await c.fs.remove(changesetFile(D_ID));
      const done = structured(
        await c.call('create_entity', { name: '나', id: 'na' }),
      );
      expect(done.changeset).toMatchObject({
        id: '20261201t093012z-000001',
        commands: 1,
        created: true,
      });
    });
  });

  describe('AC-09 변경안을 얹어 읽기', () => {
    test('get_entity sees delivery only with the changeset', async () => {
      const c = await start(over(exampleCopy()));
      await c.call('create_entity', D4);
      expect(
        (await c.call('get_entity', { entity: 'delivery' })).structuredContent,
      ).toEqual({
        error: {
          code: 'not-found',
          message: 'entity "delivery" does not exist',
        },
      });
      const seen = await c.call('get_entity', {
        entity: 'delivery',
        changeset: D_ID,
      });
      expect(seen.isError).toBe(false);
      expect((seen.structuredContent as Json).entity).toEqual(DELIVERY);
    });

    test('the read tools write nothing, with or without the changeset', async () => {
      const fs = over(exampleCopy());
      const c = await start(fs);
      await c.call('create_entity', D4);
      const writes = fs.counts.writeText;
      for (const changeset of [undefined, D_ID]) {
        const extra = changeset === undefined ? {} : { changeset };
        await c.call('get_entity', { entity: 'delivery', ...extra });
        await c.call('list_entities', extra);
        await c.call('search_model', { query: '배송', ...extra });
        await c.call('get_subject_area', extra);
        await c.call('lookup_term', { name: '배송번호', ...extra });
      }
      expect(fs.counts.writeText).toBe(writes);
      expect(fs.counts.remove).toBe(0);
    });
  });

  describe('정상 밖', () => {
    test('now throwing is internal, with one line on stderr', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fs = over(exampleCopy());
      const c = await start(fs, {
        now: () => {
          throw new Error('boom');
        },
      });
      const result = await c.call('create_entity', { name: '가', id: 'ga' });
      expect(result.structuredContent).toEqual({
        error: { code: 'internal', message: 'boom' },
      });
      expect(logged.mock.calls).toEqual([
        ['Unexpected error in create_entity: boom'],
      ]);
      expect(fs.counts.writeText).toBe(0);
    });

    test('five taken names in a row are internal (FR-03)', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fs = over(
        withFile(
          exampleCopy(),
          changesetFile(D_ID),
          handChangeset([
            { type: 'entity.update', id: 'tag', set: { name: 'x' } },
          ]),
        ),
      );
      const c = await start(fs);
      const result = await c.call('create_entity', { name: '가', id: 'ga' });
      const message = 'Cannot choose a changeset id: 5 names were taken';
      expect(result.structuredContent).toEqual({
        error: { code: 'internal', message },
      });
      expect(logged.mock.calls).toEqual([
        [`Unexpected error in create_entity: ${message}`],
      ]);
      expect(fs.counts.writeText).toBe(0);
    });

    test('clientAuthor: the envelope of the request first', () => {
      expect(
        clientAuthor(
          { name: 'new', version: '2' },
          { name: 'old', version: '1' },
        ),
      ).toEqual({ client: 'new', clientVersion: '2' });
    });

    test('clientAuthor: without an envelope, the client info of initialize', () => {
      expect(clientAuthor(undefined, { name: 'old', version: '1' })).toEqual({
        client: 'old',
        clientVersion: '1',
      });
    });

    test('clientAuthor: neither gives no key', () => {
      expect(clientAuthor(undefined, undefined)).toEqual({});
    });
  });

  test('pending: the six kinds, with the ids of appendix B.2, in file order', async () => {
    const c = await start(
      over(
        withFile(
          exampleCopy(),
          changesetFile('hand'),
          handChangeset([
            { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
            { type: 'relationship.delete', id: 'product_has_tag' },
            {
              type: 'subtype.update',
              id: 'customer_type',
              set: { definition: '고객 유형' },
            },
            { type: 'subjectArea.create', name: '배송', id: 'shipping' },
            { type: 'entity.delete', id: 'category' },
            {
              type: 'word.create',
              name: '배송',
              abbreviation: 'DLVR',
              englishName: 'delivery',
            },
          ]),
        ),
      ),
    );
    const done = structured(
      await c.call('rename', {
        kind: 'entity',
        id: 'tag',
        physicalName: 'TAGS',
        changeset: 'hand',
      }),
    );
    expect(done.pending).toEqual([
      {
        change: 'modified',
        kind: 'dictionary',
        file: 'dictionary/standard.yaml',
      },
      {
        change: 'removed',
        kind: 'entity',
        id: 'category',
        file: 'entities/category.yaml',
      },
      {
        change: 'modified',
        kind: 'entity',
        id: 'product',
        file: 'entities/product.yaml',
      },
      {
        change: 'modified',
        kind: 'entity',
        id: 'tag',
        file: 'entities/tag.yaml',
      },
      {
        change: 'modified',
        kind: 'layout',
        id: 'catalog',
        file: 'layouts/catalog.json',
      },
      {
        change: 'removed',
        kind: 'relationship',
        id: 'category_classifies_product',
        file: 'relationships/category_classifies_product.yaml',
      },
      {
        change: 'removed',
        kind: 'relationship',
        id: 'category_has_subcategory',
        file: 'relationships/category_has_subcategory.yaml',
      },
      {
        change: 'removed',
        kind: 'relationship',
        id: 'product_has_tag',
        file: 'relationships/product_has_tag.yaml',
      },
      {
        change: 'modified',
        kind: 'subjectArea',
        id: 'catalog',
        file: 'subject-areas/catalog.yaml',
      },
      {
        change: 'added',
        kind: 'subjectArea',
        id: 'shipping',
        file: 'subject-areas/shipping.yaml',
      },
      {
        change: 'modified',
        kind: 'subtype',
        id: 'customer_type',
        file: 'subtypes/customer_type.yaml',
      },
    ]);
    expect(Object.hasOwn(done.pending[0]!, 'id')).toBe(false);
  });

  describe('예약 경로 (FR-02)', () => {
    test('A: a new dictionary file does not take the path of the broken one', async () => {
      const files: Files = withFile(
        exampleCopy(),
        'dictionary/standard.yaml',
        'words: 3\n',
      );
      const fs = over(
        withFile(
          files,
          changesetFile('words'),
          handChangeset([
            {
              type: 'word.create',
              name: '배송',
              abbreviation: 'DLVR',
              englishName: 'delivery',
            },
          ]),
        ),
      );
      const c = await start(fs);
      const result = await c.call('apply_changeset', { changeset: 'words' });
      expect(result.isError).toBe(false);
      expect((result.structuredContent as Json).written).toEqual([
        'dictionary/standard_2.yaml',
      ]);
      expect(await fs.readText('dictionary/standard.yaml')).toBe('words: 3\n');
    });

    test('B: a folder at entities/delivery.yaml is a path create_entity does not take', async () => {
      const fs = over(
        withFile(exampleCopy(), 'entities/delivery.yaml/x.txt', 'x'),
      );
      const c = await start(fs);
      const result = await c.call('create_entity', {
        name: '배송',
        id: 'delivery',
      });
      expect(result.structuredContent).toEqual({
        error: {
          code: 'id-taken',
          message:
            'commands[0]: entity id "delivery" cannot be used: entities/delivery.yaml is already in use',
          index: 0,
          command: { type: 'entity.create', name: '배송', id: 'delivery' },
        },
      });
      expect(fs.counts.writeText).toBe(0);
    });
  });
});

describe('편집 도구: 4단계 리뷰', () => {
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

  test('rolenameNeeds carries only the needed attributes: order_item → order, ord_no by name clash, and its text line', async () => {
    const c = await start(over(exampleCopy()));
    const result = await c.call('create_relationship', {
      kind: 'non-identifying',
      parent: 'order_item',
      child: 'order',
    });
    const error = (result.structuredContent as { error: Json }).error;
    expect(error.code).toBe('validation');
    expect(error.rolenameNeeds).toEqual([
      {
        attribute: 'ord_no',
        needed: true,
        reason: 'name-clash',
        suggestion: {
          name: '주문항목 주문번호',
          physical: { name: 'ORDER_ITEM_ORD_NO' },
        },
      },
    ]);
    expect(result.texts[0]!.split('\n').at(-1)).toBe(
      'rolename needed for "ord_no": name-clash; suggested name: 주문항목 주문번호',
    );
  });

  test('rolenameNeeds asks about the key given: a self-reference on the alternate key of customer needs email, not cust_no', async () => {
    const c = await start(over(exampleCopy()));
    const result = await c.call('create_relationship', {
      kind: 'non-identifying',
      parent: 'customer',
      child: 'customer',
      parentKey: 'ak_email',
    });
    const error = (result.structuredContent as { error: Json }).error;
    expect(error.code).toBe('validation');
    expect(error.rolenameNeeds).toEqual([
      { attribute: 'email', needed: true, reason: 'self-reference' },
    ]);
  });

  test('rolenameNeeds asks the view with the changeset: a self-reference on delivery of the open changeset', async () => {
    const c = await start(over(exampleCopy()));
    await c.call('create_entity', D4);
    const result = await c.call('create_relationship', {
      kind: 'non-identifying',
      parent: 'delivery',
      child: 'delivery',
    });
    const error = (result.structuredContent as { error: Json }).error;
    expect(error.code).toBe('validation');
    expect(error.rolenameNeeds).toEqual([
      { attribute: 'dlvr_no', needed: true, reason: 'self-reference' },
    ]);
  });

  test('a new title on a joining call replaces the first', async () => {
    const c = await start(over(exampleCopy()));
    await c.call('create_entity', D4);
    await c.call('create_relationship', { ...D5, title: '배송 연결' });
    const file = JSON.parse(await c.fs.readText(changesetFile(D_ID))) as Json;
    expect(file.title).toBe('배송 연결');
  });

  test('a new changeset whose write fails is io and the open changeset stays the one before', async () => {
    const fs = faultyFs(memoryFs(exampleCopy()));
    const values = ['3f9a1c', '000002', '000003'];
    const c = await start(fs, { random: () => values.shift()! });
    await c.call('create_entity', { name: '가', id: 'ga' });
    const failing = changesetFile('20261201t093012z-000002');
    fs.failWrite.add(failing);
    const refused = await c.call('create_entity', {
      name: '나',
      id: 'na',
      newChangeset: true,
    });
    expect(refused.structuredContent).toEqual({
      error: {
        code: 'io',
        message: `EACCES: permission denied, open '${failing}'`,
      },
    });
    const joined = structured(
      await c.call('add_attribute', { entity: 'ga', name: '번호', id: 'no' }),
    );
    expect(joined.changeset).toMatchObject({
      id: D_ID,
      commands: 2,
      created: false,
    });
  });

  test('auto-apply: issues count the read errors too (entities/bad.yaml gives two)', async () => {
    const c = await start(over(unreadableEntityFiles()), { autoApply: true });
    const result = await c.call('rename', {
      kind: 'entity',
      id: 'tag',
      name: '태그2',
    });
    expect(structured(result).issues).toEqual({ errors: 2, warnings: 0 });
  });

  test('pending: the keys in the order change, kind, id, file', async () => {
    const c = await start(over(exampleCopy()));
    const result = await c.call('create_entity', D4);
    expect(JSON.stringify(structured(result).pending)).toBe(
      '[{"change":"added","kind":"entity","id":"delivery","file":"entities/delivery.yaml"}]',
    );
  });

  test('clientAuthor: an envelope without a name does not take the name of initialize', () => {
    expect(
      clientAuthor({ version: '2' }, { name: 'old', version: '1' }),
    ).toEqual({ clientVersion: '2' });
  });

  test('clientAuthor: a name or version that is not a string is left out', () => {
    expect(
      clientAuthor({ name: 3, version: 2 }, { name: 'old', version: '1' }),
    ).toEqual({});
  });

  test('clientAuthor: a null envelope is no envelope, the client info of initialize', () => {
    expect(clientAuthor(null, { name: 'old', version: '1' })).toEqual({
      client: 'old',
      clientVersion: '1',
    });
  });
});
