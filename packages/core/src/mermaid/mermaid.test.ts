import { expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import { exampleFileSystem } from '../testing/example.js';
import { exportMermaid } from './export.js';

const example = async () => (await loadModel(exampleFileSystem(), '')).model;

test('logical: names, keys, both kinds of line, many to many and the subtypes', async () => {
  const text = exportMermaid(await example());
  expect(text.startsWith('erDiagram\n')).toBe(true);
  expect(text).toContain('  "customer"["고객"] {\n');
  expect(text).toContain('    integer 주문번호 PK, FK "ORD_NO"\n');
  expect(text).toContain('  "customer" ||..o{ "order" : "주문한다"\n');
  expect(text).toContain('  "order" ||--|{ "order_item" : "포함한다"\n');
  expect(text).toContain('  "product" }o..o{ "tag"');
  expect(text).toContain('  "customer" ||--o| "personal_customer"');
  // Only physical: not in the logical diagram.
  expect(text).not.toContain('product_tag');
});

test('physical: the tables, the types of the DBMS, no many to many', async () => {
  const text = exportMermaid(await example(), {
    names: 'physical',
    dialect: 'mysql',
  });
  expect(text).toContain('  "customer"["CUSTOMER"] {\n');
  expect(text).toContain('    varchar(320) EMAIL UK "이메일"\n');
  expect(text).toContain('"product_tag"');
  expect(text).not.toContain('}o');
});

test('what Mermaid cannot hold in a word or a text is changed', async () => {
  const model = structuredClone(await example()) as Awaited<
    ReturnType<typeof loadModel>
  >['model'];
  const { data } = model.entities.find(({ data }) => data.id === 'tag')!;
  data.name = '태그 "a"\nb';
  data.attributes[0]!.name = '1번 (키), 값';
  const text = exportMermaid(model);
  expect(text).toContain(`["태그 'a' b"]`);
  expect(text).toContain('integer _1번_(키)_값 PK');
});

test('a name Mermaid reads as the sign of a key is changed', async () => {
  const model = structuredClone(await example()) as Awaited<
    ReturnType<typeof loadModel>
  >['model'];
  const { data } = model.entities.find(({ data }) => data.id === 'tag')!;
  data.attributes[0]!.name = 'PK';
  expect(exportMermaid(model)).toContain('integer _PK PK');
  data.attributes[0]!.name = 'fk번호';
  expect(exportMermaid(model)).toContain('integer _fk번호 PK');
  data.attributes[0]!.name = 'PKG';
  expect(exportMermaid(model)).toContain('integer PKG PK');
});
