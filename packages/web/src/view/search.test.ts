import {
  createMemoryFileSystem,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { beforeAll, describe, expect, test } from 'vitest';
import { example, lines, tinyModel } from '../testing/example';
import { entityList, search, SEARCH_LIMIT, type Hit } from './search';

let shop: ReadonlyModel;
beforeAll(async () => {
  shop = (await loadModel(createMemoryFileSystem(example()), '')).model;
});

const read = async (files: Record<string, string>) =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

const keys = (hits: readonly Hit[]) =>
  hits.map((hit) =>
    hit.kind === 'entity' ? hit.entity : `${hit.entity}.${hit.attribute}`,
  );

describe('AC-21 검색', () => {
  test('AC-21: 주문 lists entities first (whole, then prefix), then attributes by name, entity ID and place', () => {
    const result = search(shop, '주문', 'logical', undefined)!;
    expect(keys(result.hits)).toEqual([
      'order',
      'order_item',
      'order.ord_no',
      'order_item.ord_no',
      'order.ord_dtm',
      'order.total_amt',
    ]);
    expect(result.more).toBe(0);
  });

  test('AC-21: an attribute result reads "<속성 이름> · <엔터티 이름>" in the names shown', () => {
    const [logical] = search(shop, 'ord_dtm', 'logical', undefined)!.hits;
    expect(logical).toMatchObject({ name: '주문일시', entityName: '주문' });
    const [physical] = search(shop, 'ord_dtm', 'physical', undefined)!.hits;
    expect(physical).toMatchObject({ name: 'ORD_DTM', entityName: 'ORDERS' });
  });

  test('AC-21: whole matches, then prefixes, then the rest, across names and IDs', async () => {
    const model = await read(
      tinyModel('m', { entities: ['xtag', 'tag', 'tags'] }),
    );
    expect(
      keys(
        search(model, 'tag', 'logical', undefined)!.hits.filter(
          (h) => h.kind === 'entity',
        ),
      ),
    ).toEqual(['tag', 'tags', 'xtag']);
  });

  test('AC-21: a prefix match ranks above a later match even when its name sorts after', async () => {
    const model = await read(tinyModel('m', { entities: ['atag', 'tagz'] }));
    expect(
      keys(
        search(model, 'tag', 'logical', undefined)!.hits.filter(
          (h) => h.kind === 'entity',
        ),
      ),
    ).toEqual(['tagz', 'atag']);
  });

  test('AC-21: within a rank, by shown name in code units, then by ID', async () => {
    const files = tinyModel('m', { entities: ['b', 'a', 'c'] });
    files['entities/b.yaml'] = files['entities/b.yaml'].replace(
      'name: b\n',
      'name: 같음\n',
    );
    files['entities/a.yaml'] = files['entities/a.yaml'].replace(
      'name: a\n',
      'name: 같음\n',
    );
    files['entities/c.yaml'] = files['entities/c.yaml'].replace(
      'name: c\n',
      'name: 가\n',
    );
    const model = await read(files);
    const hits = search(model, '가', 'logical', undefined)!.hits;
    expect(keys(hits.filter((h) => h.kind === 'entity'))).toEqual(['c']);
    const all = search(model, '같', 'logical', undefined)!.hits;
    expect(keys(all.filter((h) => h.kind === 'entity'))).toEqual(['a', 'b']);
  });

  test('AC-21: the query is trimmed, NFC and lower case; a decomposed 주문 finds the same', () => {
    const decomposed = '  주문  '.normalize('NFD');
    expect(decomposed).not.toBe('  주문  ');
    expect(keys(search(shop, decomposed, 'logical', undefined)!.hits)).toEqual(
      keys(search(shop, '주문', 'logical', undefined)!.hits),
    );
    expect(keys(search(shop, 'ORDERS', 'logical', undefined)!.hits)).toEqual([
      'order',
    ]);
    expect(keys(search(shop, 'orders', 'logical', undefined)!.hits)).toEqual([
      'order',
    ]);
  });

  test('AC-21: decomposed names in the model match a composed query', async () => {
    const files = tinyModel('m', { entities: ['n'] });
    files['entities/n.yaml'] = files['entities/n.yaml'].replace(
      'name: n\n',
      `name: ${'한글'.normalize('NFD')}\n`,
    );
    const model = await read(files);
    expect(keys(search(model, '한글', 'logical', undefined)!.hits)).toEqual([
      'n',
    ]);
  });

  test('AC-21: definitions are not searched; an empty query is no search; no match is an empty result', () => {
    expect(search(shop, '결제', 'logical', undefined)!.hits).toEqual([]);
    expect(search(shop, '   ', 'logical', undefined)).toBeUndefined();
  });

  test('AC-21: 50 results at most and how many more', async () => {
    const names = Array.from(
      { length: 60 },
      (_, i) => `e${String(i).padStart(2, '0')}`,
    );
    const model = await read(tinyModel('big', { entities: names }));
    // 60 entities and their 60 attributes `eNN_no` match "e".
    const result = search(model, 'e', 'logical', undefined)!;
    expect(result.hits).toHaveLength(SEARCH_LIMIT);
    expect(result.more).toBe(70);
    expect(result.hits.every((hit) => hit.kind === 'entity')).toBe(true);
  });

  test('AC-21: entity results are list rows: shown name, the other name, the one-side mark', () => {
    const [tag] = search(shop, 'product_tag', 'logical', undefined)!.hits;
    expect(tag).toEqual({
      kind: 'entity',
      entity: 'product_tag',
      name: '상품태그',
      other: 'PRODUCT_TAG',
      mark: '물리',
    });
  });

  test('AC-21: the list is every entity by shown name, then ID; physical names show the physical side', () => {
    expect(entityList(shop, 'logical', undefined).map((h) => h.name)).toEqual([
      '개인고객',
      '고객',
      '법인고객',
      '상품',
      '상품태그',
      '주문',
      '주문항목',
      '주소',
      '카테고리',
      '태그',
    ]);
    expect(
      entityList(shop, 'physical', undefined).map((h) => h.entity),
    ).toEqual([
      'address',
      'category',
      'corporate_customer',
      'customer',
      'order',
      'order_item',
      'personal_customer',
      'product',
      'product_tag',
      'tag',
    ]);
  });

  test('AC-21: a logical-only entity with no physical name shows no other name', async () => {
    const files = tinyModel('m', { entities: ['memo'] });
    files['entities/memo.yaml'] = lines(
      'id: memo',
      'name: 메모',
      'scope: logical',
      'attributes: []',
    );
    const [row] = entityList(await read(files), 'logical', undefined);
    expect(row).toEqual({
      kind: 'entity',
      entity: 'memo',
      name: '메모',
      mark: '논리',
    });
  });
});
