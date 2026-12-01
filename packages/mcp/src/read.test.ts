import { createEditor, loadModel, namingFor } from '@erdmaker/core';
import { afterEach, describe, expect, test } from 'vitest';
import { serve, type Connected } from '../testing/connect.js';
import {
  D6_TEXT,
  exampleCopy,
  memoryFs,
  withFile,
  type Files,
} from '../testing/files.js';
import { replaceOnce } from '../../core/src/testing/example.js';
import { changesetFile, handChangeset, over } from '../testing/fixtures.js';
import { forbiddenFs } from '../testing/fs.js';

const D6_ID = '20261201t093012z-3f9a1c';
const SHOP = { dir: '.', id: 'shop', name: '쇼핑몰' };

/** The rows of the example's entities (appendix B.1), in id order, read off its files. */
const ROWS = [
  { id: 'address', name: '주소', physicalName: 'ADDRESS', attributes: 4 },
  { id: 'category', name: '카테고리', physicalName: 'CATEGORY', attributes: 3 },
  {
    id: 'corporate_customer',
    name: '법인고객',
    physicalName: 'CORPORATE_CUSTOMER',
    attributes: 2,
  },
  { id: 'customer', name: '고객', physicalName: 'CUSTOMER', attributes: 4 },
  { id: 'order', name: '주문', physicalName: 'ORDERS', attributes: 7 },
  {
    id: 'order_item',
    name: '주문항목',
    physicalName: 'ORDER_ITEM',
    attributes: 5,
  },
  {
    id: 'personal_customer',
    name: '개인고객',
    physicalName: 'PERSONAL_CUSTOMER',
    attributes: 2,
  },
  { id: 'product', name: '상품', physicalName: 'PRODUCT', attributes: 5 },
  {
    id: 'product_tag',
    name: '상품태그',
    physicalName: 'PRODUCT_TAG',
    scope: 'physical',
    attributes: 2,
  },
  { id: 'tag', name: '태그', physicalName: 'TAG', attributes: 2 },
];
const row = (id: string) => ROWS.find((r) => r.id === id)!;

/** The domain `number` of the example dictionary, as its file holds it. */
const NUMBER_DOMAIN = {
  id: 'number',
  name: '번호',
  category: '번호',
  type: { base: 'integer' },
  physicalTypes: { postgresql: 'bigint', mysql: 'bigint' },
};

const fileOf = (files: Files, path: string, search: string, value: string) =>
  replaceOnce(files, path, search, value);

describe('읽기 도구', () => {
  let open: Connected[] = [];
  const keep = <T extends Connected>(c: T): T => {
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });
  const example = async (files: Files = exampleCopy()) =>
    keep(await serve(files));
  const ok = async (c: Connected, tool: string, args: unknown) => {
    const result = await c.call(tool, args);
    expect(result.isError).toBe(false);
    return result.structuredContent as Record<string, unknown>;
  };
  const errorOf = async (c: Connected, tool: string, args: unknown) => {
    const result = await c.call(tool, args);
    expect(result.isError).toBe(true);
    return (result.structuredContent as { error: unknown }).error;
  };

  describe('list_entities', () => {
    test('the ten rows in id order', async () => {
      const c = await example();
      expect(await ok(c, 'list_entities', {})).toEqual({
        model: SHOP,
        total: 10,
        entities: ROWS,
      });
    });

    test('a row has schema when the entity has one, and no key for a missing value', async () => {
      const files = fileOf(
        exampleCopy(),
        'entities/tag.yaml',
        ['physical:', '  name: TAG', ''].join('\n'),
        ['physical:', '  name: TAG', '  schema: sales', ''].join('\n'),
      );
      const c = await example(files);
      const result = await ok(c, 'list_entities', {});
      const rows = result.entities as Record<string, unknown>[];
      expect(rows.at(-1)).toEqual({
        id: 'tag',
        name: '태그',
        physicalName: 'TAG',
        schema: 'sales',
        attributes: 2,
      });
      expect(Object.keys(rows[0]!)).toEqual([
        'id',
        'name',
        'physicalName',
        'attributes',
      ]);
    });

    test('subjectArea keeps the entities of that subject area', async () => {
      const c = await example();
      expect(await ok(c, 'list_entities', { subjectArea: 'catalog' })).toEqual({
        model: SHOP,
        total: 4,
        entities: [
          row('category'),
          row('product'),
          row('product_tag'),
          row('tag'),
        ],
      });
    });

    test('limit 3 gives four pages and the cursors between them', async () => {
      const c = await example();
      const pages: unknown[] = [];
      let cursor: string | undefined;
      do {
        const args: Record<string, unknown> = { limit: 3 };
        if (cursor !== undefined) args.cursor = cursor;
        const result = await ok(c, 'list_entities', args);
        pages.push(result);
        cursor = result.nextCursor as string | undefined;
      } while (cursor !== undefined);
      expect(pages).toEqual([
        { model: SHOP, total: 10, entities: ROWS.slice(0, 3), nextCursor: '3' },
        { model: SHOP, total: 10, entities: ROWS.slice(3, 6), nextCursor: '6' },
        { model: SHOP, total: 10, entities: ROWS.slice(6, 9), nextCursor: '9' },
        { model: SHOP, total: 10, entities: ROWS.slice(9) },
      ]);
    });

    test('a cursor at or past the total is an empty page', async () => {
      const c = await example();
      for (const cursor of ['10', '20', '999999999']) {
        expect(await ok(c, 'list_entities', { cursor })).toEqual({
          model: SHOP,
          total: 10,
          entities: [],
        });
      }
    });

    test('a cursor with a leading zero is not one this tool gave', async () => {
      const c = await example();
      expect(await errorOf(c, 'list_entities', { cursor: '01' })).toEqual({
        code: 'invalid-input',
        message: 'cursor is not one this tool gave',
      });
    });

    test('a cursor that is not a number, or too long, is not one either', async () => {
      const c = await example();
      for (const cursor of ['x', '1000000000', '-1', '', ' 1']) {
        expect(await errorOf(c, 'list_entities', { cursor })).toEqual({
          code: 'invalid-input',
          message: 'cursor is not one this tool gave',
        });
      }
    });

    test("a cursor that is not text is the schema's", async () => {
      const c = await example();
      expect(await errorOf(c, 'list_entities', { cursor: 3 })).toEqual({
        code: 'invalid-input',
        message: '/cursor must be string',
      });
    });

    test('the schema speaks before the cursor rule', async () => {
      const c = await example();
      expect(
        await errorOf(c, 'list_entities', { cursor: 'x', limit: 0 }),
      ).toEqual({ code: 'invalid-input', message: '/limit must be >= 1' });
    });

    test('a limit above 500 is invalid-input', async () => {
      const c = await example();
      expect(await errorOf(c, 'list_entities', { limit: 501 })).toEqual({
        code: 'invalid-input',
        message: '/limit must be <= 500',
      });
    });
  });

  describe('get_entity', () => {
    test('order: its data, file, relationships, subtypes and subject areas', async () => {
      const c = await example();
      const loaded = await loadModel(memoryFs(exampleCopy()), '');
      const order = loaded.model.entities.find((e) => e.data.id === 'order')!;
      const result = await ok(c, 'get_entity', { entity: 'order' });
      expect(result).toEqual({
        model: SHOP,
        file: 'entities/order.yaml',
        entity: order.data,
        relationships: [
          {
            id: 'customer_places_order',
            kind: 'non-identifying',
            parent: 'customer',
            child: 'order',
          },
          {
            id: 'order_bills_to',
            kind: 'non-identifying',
            parent: 'address',
            child: 'order',
          },
          {
            id: 'order_contains_item',
            kind: 'identifying',
            parent: 'order',
            child: 'order_item',
          },
          {
            id: 'order_ships_to',
            kind: 'non-identifying',
            parent: 'address',
            child: 'order',
          },
        ],
        subtypes: [],
        subjectAreas: ['sales'],
      });
    });

    test('appendix D 2: the first key of order', async () => {
      const c = await example();
      const result = await ok(c, 'get_entity', { entity: 'order' });
      expect((result.entity as { keys: unknown[] }).keys[0]).toEqual({
        id: 'pk',
        kind: 'primary',
        attributes: ['ord_no'],
      });
    });

    test('a supertype is listed without member', async () => {
      const c = await example();
      const result = await ok(c, 'get_entity', { entity: 'customer' });
      expect(result.subtypes).toEqual([
        { id: 'customer_type', supertype: 'customer' },
      ]);
      expect(result.subjectAreas).toEqual(['party', 'sales']);
    });

    test('a member is listed with its member id', async () => {
      const c = await example();
      const result = await ok(c, 'get_entity', {
        entity: 'personal_customer',
      });
      expect(result.subtypes).toEqual([
        {
          id: 'customer_type',
          supertype: 'customer',
          member: 'customer_is_personal',
        },
      ]);
      expect(result.relationships).toEqual([]);
      expect(result.subjectAreas).toEqual(['party']);
    });

    test('a relationship with a name carries it; a self reference is listed once', async () => {
      const files = fileOf(
        exampleCopy(),
        'relationships/category_has_subcategory.yaml',
        'child: category\n',
        'child: category\nname: 하위분류\n',
      );
      const c = await example(files);
      const result = await ok(c, 'get_entity', { entity: 'category' });
      expect(result.relationships).toEqual([
        {
          id: 'category_classifies_product',
          kind: 'non-identifying',
          parent: 'category',
          child: 'product',
        },
        {
          id: 'category_has_subcategory',
          kind: 'non-identifying',
          parent: 'category',
          child: 'category',
          name: '하위분류',
        },
      ]);
      expect(result.subjectAreas).toEqual(['catalog']);
    });
  });

  describe('search_model', () => {
    test('"주문": eleven results in the order of FR-08', async () => {
      const c = await example();
      expect(await ok(c, 'search_model', { query: '주문' })).toEqual({
        model: SHOP,
        total: 11,
        results: [
          {
            kind: 'entity',
            id: 'order',
            name: '주문',
            physicalName: 'ORDERS',
            matched: ['name'],
          },
          { kind: 'subjectArea', id: 'sales', name: '주문', matched: ['name'] },
          {
            kind: 'word',
            id: 'ord',
            name: '주문',
            physicalName: 'ORD',
            matched: ['name'],
          },
          {
            kind: 'entity',
            id: 'customer',
            name: '고객',
            physicalName: 'CUSTOMER',
            matched: ['definition'],
          },
          {
            kind: 'entity',
            id: 'order_item',
            name: '주문항목',
            physicalName: 'ORDER_ITEM',
            matched: ['name'],
          },
          {
            kind: 'attribute',
            id: 'ord_dtm',
            entity: 'order',
            name: '주문일시',
            physicalName: 'ORD_DTM',
            matched: ['name'],
          },
          {
            kind: 'attribute',
            id: 'ord_no',
            entity: 'order',
            name: '주문번호',
            physicalName: 'ORD_NO',
            matched: ['name'],
          },
          {
            kind: 'attribute',
            id: 'total_amt',
            entity: 'order',
            name: '주문총액',
            matched: ['name', 'definition'],
          },
          {
            kind: 'attribute',
            id: 'ord_no',
            entity: 'order_item',
            name: '주문번호',
            physicalName: 'ORD_NO',
            matched: ['name'],
          },
          {
            kind: 'term',
            id: 'ord_dtm',
            name: '주문일시',
            physicalName: 'ORD_DTM',
            matched: ['name'],
          },
          {
            kind: 'term',
            id: 'ord_no',
            name: '주문번호',
            physicalName: 'ORD_NO',
            matched: ['name'],
          },
        ],
      });
    });

    test('appendix D 1: kinds entity gives order among three', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: '주문',
        kinds: ['entity'],
      });
      expect(result.total).toBe(3);
      expect(result.results).toContainEqual({
        kind: 'entity',
        id: 'order',
        name: '주문',
        physicalName: 'ORDERS',
        matched: ['name'],
      });
    });

    test('the kinds keep the table order, not the order given', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: '주문번호',
        kinds: ['term', 'attribute'],
      });
      expect(
        (result.results as { kind: string; id: string }[]).map(
          (r) => `${r.kind} ${r.id}`,
        ),
      ).toEqual(['attribute ord_no', 'attribute ord_no', 'term ord_no']);
    });

    test('the same text as a physical-side name is exact: the english name of a word', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: 'order',
        kinds: ['entity', 'word'],
      });
      expect(
        (result.results as { kind: string; id: string }[]).map(
          (r) => `${r.kind} ${r.id}`,
        ),
      ).toEqual(['entity order', 'word ord', 'entity order_item']);
    });

    test('a definition that is the whole query is not "the same"', async () => {
      const files = fileOf(
        exampleCopy(),
        'entities/category.yaml',
        'name: 카테고리\n',
        'name: 카테고리\ndefinition: 태그\n',
      );
      const c = await example(files);
      const result = await ok(c, 'search_model', {
        query: '태그',
        kinds: ['entity'],
      });
      expect(
        (result.results as { id: string; matched: string[] }[]).map((r) => [
          r.id,
          r.matched,
        ]),
      ).toEqual([
        ['tag', ['name']],
        ['category', ['definition']],
        ['product_tag', ['name', 'definition']],
      ]);
    });

    test('NFKC and lower case on both sides', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: 'ＯＲＤＥＲＳ',
        kinds: ['entity'],
      });
      expect(result.results).toEqual([
        {
          kind: 'entity',
          id: 'order',
          name: '주문',
          physicalName: 'ORDERS',
          matched: ['physicalName'],
        },
      ]);
    });

    test('a word matched by its abbreviation and english name has physicalName once', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: 'ord',
        kinds: ['word'],
      });
      expect(result.results).toEqual([
        {
          kind: 'word',
          id: 'ord',
          name: '주문',
          physicalName: 'ORD',
          matched: ['id', 'physicalName'],
        },
      ]);
    });

    test('attributes go by entity id, then by id', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', {
        query: 'cust_no',
        kinds: ['attribute'],
      });
      expect(
        (result.results as { entity: string; id: string }[]).map(
          (r) => `${r.entity}.${r.id}`,
        ),
      ).toEqual([
        'address.cust_no',
        'corporate_customer.cust_no',
        'customer.cust_no',
        'order.cust_no',
        'personal_customer.cust_no',
      ]);
    });

    test('the default page is 50', async () => {
      const c = await example();
      const result = await ok(c, 'search_model', { query: '_' });
      expect(result.total as number).toBeGreaterThan(50);
      expect((result.results as unknown[]).length).toBe(50);
      expect(result.nextCursor).toBe('50');
      const next = await ok(c, 'search_model', {
        query: '_',
        cursor: '50',
      });
      expect((next.results as unknown[]).length).toBe(
        (result.total as number) - 50,
      );
    });

    test('nothing found is an empty result, not an error', async () => {
      const c = await example();
      expect(await ok(c, 'search_model', { query: 'zzz' })).toEqual({
        model: SHOP,
        total: 0,
        results: [],
      });
    });
  });

  describe('get_subject_area', () => {
    test('without an id: the area groups and every subject area', async () => {
      const c = await example();
      expect(await ok(c, 'get_subject_area', {})).toEqual({
        model: SHOP,
        areaGroups: [
          { id: 'master', name: '기준 정보' },
          { id: 'trade', name: '거래' },
        ],
        subjectAreas: [
          {
            id: 'catalog',
            name: '상품',
            group: 'master',
            order: 1,
            entities: 4,
          },
          { id: 'party', name: '고객', group: 'master', entities: 4 },
          { id: 'sales', name: '주문', group: 'trade', entities: 5 },
        ],
      });
    });

    test('with an id: the subject area, its file, its layout and its rows', async () => {
      const c = await example();
      expect(
        await ok(c, 'get_subject_area', { subjectArea: 'catalog' }),
      ).toEqual({
        model: SHOP,
        file: 'subject-areas/catalog.yaml',
        subjectArea: { id: 'catalog', name: '상품', group: 'master', order: 1 },
        hasLayout: true,
        total: 4,
        entities: [
          row('category'),
          row('product'),
          row('product_tag'),
          row('tag'),
        ],
      });
    });

    test('a subject area without a layout file', async () => {
      const c = await example();
      const result = await ok(c, 'get_subject_area', { subjectArea: 'party' });
      expect(result.hasLayout).toBe(false);
      expect(result.subjectArea).toEqual({
        id: 'party',
        name: '고객',
        group: 'master',
      });
    });

    test('the rows page', async () => {
      const c = await example();
      const first = await ok(c, 'get_subject_area', {
        subjectArea: 'sales',
        limit: 2,
      });
      expect(first.entities).toEqual([row('address'), row('customer')]);
      expect(first.total).toBe(5);
      expect(first.nextCursor).toBe('2');
      const last = await ok(c, 'get_subject_area', {
        subjectArea: 'sales',
        limit: 2,
        cursor: '4',
      });
      expect(last.entities).toEqual([row('product')]);
      expect(last).not.toHaveProperty('nextCursor');
    });

    test('entity ids the model lacks go to missing', async () => {
      const files = fileOf(
        exampleCopy(),
        'subject-areas/catalog.yaml',
        '  - tag\n',
        '  - tag\n  - ghost\n',
      );
      const c = await example(files);
      const result = await ok(c, 'get_subject_area', {
        subjectArea: 'catalog',
      });
      expect(result.total).toBe(4);
      expect(result.missing).toEqual(['ghost']);
      expect(Object.keys(result)).toEqual([
        'model',
        'file',
        'subjectArea',
        'hasLayout',
        'total',
        'entities',
        'missing',
      ]);
    });

    test('a definition is carried', async () => {
      const files = fileOf(
        exampleCopy(),
        'subject-areas/party.yaml',
        'name: 고객\n',
        'name: 고객\ndefinition: 고객과 주소\n',
      );
      const c = await example(files);
      const result = await ok(c, 'get_subject_area', { subjectArea: 'party' });
      expect(result.subjectArea).toEqual({
        id: 'party',
        name: '고객',
        group: 'master',
        definition: '고객과 주소',
      });
    });
  });

  describe('lookup_term', () => {
    test('appendix B.1: 고객번호 is the term cust_no, with its domain', async () => {
      const c = await example();
      expect(await ok(c, 'lookup_term', { name: '고객번호' })).toEqual({
        model: SHOP,
        naming: {
          status: 'term',
          candidates: [
            {
              term: 'cust_no',
              words: ['cust', 'no'],
              physicalName: 'CUST_NO',
              domain: 'number',
            },
          ],
          truncated: false,
          unmatched: [],
        },
        domains: { number: NUMBER_DOMAIN },
      });
    });

    test('appendix B.1: 배송번호 is unmatched, and no domains', async () => {
      const c = await example();
      expect(await ok(c, 'lookup_term', { name: '배송번호' })).toEqual({
        model: SHOP,
        naming: {
          status: 'unmatched',
          candidates: [],
          truncated: false,
          unmatched: ['배송'],
        },
        domains: {},
      });
    });

    test('with a term: namingFor of the name and the term', async () => {
      const c = await example();
      const loaded = await loadModel(memoryFs(exampleCopy()), '');
      const result = await ok(c, 'lookup_term', {
        name: '주문 번호',
        term: 'ord_no',
      });
      expect(result.naming).toEqual(
        namingFor(loaded.model, { name: '주문 번호', term: 'ord_no' }),
      );
    });

    test('an empty name is blank; past 100 code points is too long', async () => {
      const c = await example();
      const blank = await ok(c, 'lookup_term', { name: '' });
      expect((blank.naming as { status: string }).status).toBe('blank');
      const long = await ok(c, 'lookup_term', { name: '가'.repeat(101) });
      expect((long.naming as { status: string }).status).toBe('too-long');
    });

    test("past 1000 characters is the schema's", async () => {
      const c = await example();
      expect(
        await errorOf(c, 'lookup_term', { name: 'a'.repeat(1001) }),
      ).toEqual({
        code: 'invalid-input',
        message: '/name must NOT have more than 1000 characters',
      });
    });

    test('a domain id held twice is left out of domains', async () => {
      const files = fileOf(
        exampleCopy(),
        'dictionary/standard.yaml',
        ['domains:', ''].join('\n'),
        [
          'domains:',
          '  - id: number',
          '    name: 번호2',
          '    category: 번호',
          '    type:',
          '      base: integer',
          '',
        ].join('\n'),
      );
      const c = await example(files);
      const result = await ok(c, 'lookup_term', { name: '고객번호' });
      expect(
        (result.naming as { candidates: unknown[] }).candidates,
      ).toHaveLength(1);
      expect(result.domains).toEqual({});
    });
  });

  describe('얹은 보기', () => {
    const changed = (): Files =>
      withFile(
        withFile(exampleCopy(), changesetFile(D6_ID), D6_TEXT),
        changesetFile('hand'),
        handChangeset([
          { type: 'entity.update', id: 'tag', set: { name: '꼬리표' } },
          {
            type: 'word.create',
            id: 'dlvr',
            name: '배송',
            englishName: 'delivery',
            abbreviation: 'DLVR',
          },
        ]),
      );

    test('list_entities sees the entity of the changeset', async () => {
      const c = await example(changed());
      const result = await ok(c, 'list_entities', { changeset: D6_ID });
      expect(result.total).toBe(11);
      expect(result.entities).toContainEqual({
        id: 'delivery',
        name: '배송',
        physicalName: 'DELIVERY',
        attributes: 3,
      });
    });

    test('get_entity sees the new relationship', async () => {
      const c = await example(changed());
      const result = await ok(c, 'get_entity', {
        entity: 'delivery',
        changeset: D6_ID,
      });
      expect(result.file).toBe('entities/delivery.yaml');
      expect(result.relationships).toEqual([
        {
          id: 'order_delivery',
          kind: 'non-identifying',
          parent: 'order',
          child: 'delivery',
        },
      ]);
    });

    test('search_model finds what the changeset made', async () => {
      const c = await example(changed());
      const result = await ok(c, 'search_model', {
        query: '배송',
        changeset: D6_ID,
        kinds: ['entity'],
      });
      expect(result.results).toEqual([
        {
          kind: 'entity',
          id: 'delivery',
          name: '배송',
          physicalName: 'DELIVERY',
          matched: ['name'],
        },
      ]);
    });

    test('get_subject_area rows carry the names the changeset gave', async () => {
      const c = await example(changed());
      const result = await ok(c, 'get_subject_area', {
        subjectArea: 'catalog',
        changeset: 'hand',
      });
      expect((result.entities as unknown[]).at(-1)).toEqual({
        ...row('tag'),
        name: '꼬리표',
      });
    });

    test('lookup_term reads the dictionary of the changeset', async () => {
      const c = await example(changed());
      const loaded = await loadModel(memoryFs(exampleCopy()), '');
      const run = createEditor(loaded.model).execute({
        type: 'batch',
        commands: [
          {
            type: 'word.create',
            id: 'dlvr',
            name: '배송',
            englishName: 'delivery',
            abbreviation: 'DLVR',
          },
        ],
      });
      if (!run.ok) throw new Error(run.message);
      const result = await ok(c, 'lookup_term', {
        name: '배송번호',
        changeset: 'hand',
      });
      const naming = namingFor(run.model, { name: '배송번호' });
      expect(naming.status).not.toBe('unmatched');
      expect(result.naming).toEqual(naming);
    });

    test('the same input gives the same result twice', async () => {
      const fs = over(changed());
      const c = keep(await serve(fs));
      for (const [tool, args] of [
        ['list_entities', { changeset: D6_ID }],
        ['search_model', { query: '주문' }],
        ['get_subject_area', {}],
        ['lookup_term', { name: '주문번호' }],
        ['get_entity', { entity: 'order', changeset: 'hand' }],
      ] as const) {
        const one = await c.call(tool, args);
        const two = await c.call(tool, args);
        expect(two).toEqual(one);
      }
      expect(fs.counts.writeText + fs.counts.remove).toBe(0);
    });
  });
});

/** The example with file names that do not follow the ids (3단계 리뷰 5): a sort cannot come from the files. */
function misfiled(): Files {
  const files = exampleCopy();
  const moved: Files = {};
  const renames: Record<string, string> = {
    'entities/tag.yaml': 'entities/aaa.yaml',
    'relationships/order_ships_to.yaml': 'relationships/a.yaml',
    'subject-areas/sales.yaml': 'subject-areas/a.yaml',
  };
  for (const [path, text] of Object.entries(files)) {
    moved[renames[path] ?? path] = text;
  }
  moved['subtypes/a.yaml'] = [
    'id: zz_kind',
    'supertype: customer',
    'members:',
    '  - id: zz_member',
    '    entity: corporate_customer',
    '',
  ].join('\n');
  return moved;
}

describe('읽기 도구: 정렬과 쪽, 나머지 (3단계 리뷰)', () => {
  let open: Connected[] = [];
  const start = async (files: Files) => {
    const c = await serve(over(files));
    open.push(c);
    return c;
  };
  afterEach(async () => {
    for (const c of open) await c.close();
    open = [];
  });
  const ok = (result: { isError: boolean; structuredContent: unknown }) => {
    expect(result.isError).toBe(false);
    return result.structuredContent as Record<string, unknown>;
  };
  const ids = (items: unknown) =>
    (items as { id: string }[]).map((item) => item.id);

  test('list_entities sorts by id, not by file', async () => {
    const c = await start(misfiled());
    expect(ids(ok(await c.call('list_entities', {})).entities)).toEqual(
      ROWS.map((r) => r.id),
    );
    expect(
      ids(
        ok(await c.call('list_entities', { subjectArea: 'catalog' })).entities,
      ),
    ).toEqual(['category', 'product', 'product_tag', 'tag']);
  });

  test('get_entity sorts its relationships, subtypes and subject areas by id, not by file', async () => {
    const c = await start(misfiled());
    expect(
      ids(ok(await c.call('get_entity', { entity: 'order' })).relationships),
    ).toEqual([
      'customer_places_order',
      'order_bills_to',
      'order_contains_item',
      'order_ships_to',
    ]);
    expect(
      ids(ok(await c.call('get_entity', { entity: 'customer' })).subtypes),
    ).toEqual(['customer_type', 'zz_kind']);
    expect(
      ok(await c.call('get_entity', { entity: 'product' })).subjectAreas,
    ).toEqual(['catalog', 'sales']);
  });

  test('get_subject_area without an id lists the subject areas by id, not by file', async () => {
    const c = await start(misfiled());
    expect(ids(ok(await c.call('get_subject_area', {})).subjectAreas)).toEqual([
      'catalog',
      'party',
      'sales',
    ]);
  });

  test('search_model orders rows of a kind by entity and id, not by file', async () => {
    const c = await start(misfiled());
    const results = ok(
      await c.call('search_model', { query: '그', kinds: ['entity'] }),
    ).results as { id: string }[];
    expect(results.map((r) => r.id)).toEqual(['product_tag', 'tag']);
    const attributes = ok(
      await c.call('search_model', {
        query: '번호',
        kinds: ['attribute'],
        limit: 200,
      }),
    ).results as { entity: string; id: string }[];
    const keys = attributes.map((r) => `${r.entity}\0${r.id}`);
    expect(keys).toEqual([...keys].sort());
    expect(attributes.some((r) => r.entity === 'tag')).toBe(true);
  });

  test('a last page that is exactly full has no nextCursor', async () => {
    const c = await start(exampleCopy());
    const whole = ok(await c.call('list_entities', { limit: 10 }));
    expect([
      whole.total,
      ids(whole.entities).length,
      'nextCursor' in whole,
    ]).toEqual([10, 10, false]);
    const last = ok(await c.call('list_entities', { limit: 5, cursor: '5' }));
    expect([ids(last.entities).length, 'nextCursor' in last]).toEqual([
      5,
      false,
    ]);
  });

  test('a cursor not of this tool is invalid-input before any file is read', async () => {
    const fs = forbiddenFs(memoryFs({}));
    const c = await serve(fs);
    open.push(c);
    expect(
      (await c.call('list_entities', { cursor: 'x' })).structuredContent,
    ).toEqual({
      error: {
        code: 'invalid-input',
        message: 'cursor is not one this tool gave',
      },
    });
    expect(fs.total()).toBe(0);
  });

  test('an entity with no attributes has the row count 0', async () => {
    const c = await start(
      withFile(
        exampleCopy(),
        changesetFile('mk'),
        handChangeset([
          { type: 'entity.create', name: '빈것', id: 'aaa_empty' },
        ]),
      ),
    );
    const rows = ok(await c.call('list_entities', { changeset: 'mk' }))
      .entities as {
      id: string;
      attributes: number;
    }[];
    expect(rows[0]).toEqual({ id: 'aaa_empty', name: '빈것', attributes: 0 });
  });

  test('lookup_term passes term on: a term that changes the answer', async () => {
    const { model } = await loadModel(memoryFs(exampleCopy()), '');
    const withTerm = namingFor(model, { name: '고객번호', term: 'ord_no' });
    expect(withTerm).not.toEqual(namingFor(model, { name: '고객번호' }));
    const c = await start(exampleCopy());
    expect(
      ok(await c.call('lookup_term', { name: '고객번호', term: 'ord_no' }))
        .naming,
    ).toEqual(withTerm);
  });

  test('missing keeps the order the subject area lists, and a subject area twice is named twice', async () => {
    const files = exampleCopy();
    const c = await start({
      ...files,
      'subject-areas/catalog.yaml': files[
        'subject-areas/catalog.yaml'
      ]!.replace('  - tag\n', '  - tag\n  - zz_ghost\n  - aa_ghost\n'),
      'subject-areas/x1.yaml': [
        'id: sa_dup',
        'name: 하나',
        'entities:',
        '  - tag',
        '',
      ].join('\n'),
      'subject-areas/x2.yaml': [
        'id: sa_dup',
        'name: 둘',
        'entities:',
        '  - tag',
        '',
      ].join('\n'),
    });
    expect(
      ok(await c.call('get_subject_area', { subjectArea: 'catalog' })).missing,
    ).toEqual(['zz_ghost', 'aa_ghost']);
    expect(
      ok(await c.call('get_entity', { entity: 'tag' })).subjectAreas,
    ).toEqual(['catalog', 'sa_dup', 'sa_dup']);
  });

  test('get_subject_area gives the definition of an area group', async () => {
    const files = exampleCopy();
    const c = await start(
      withFile(
        files,
        'model.yaml',
        files['model.yaml']!.replace(
          '    name: 기준 정보\n',
          '    name: 기준 정보\n    definition: 기준이 되는 정보\n',
        ),
      ),
    );
    expect(ok(await c.call('get_subject_area', {})).areaGroups).toEqual([
      { id: 'master', name: '기준 정보', definition: '기준이 되는 정보' },
      { id: 'trade', name: '거래' },
    ]);
  });
});
