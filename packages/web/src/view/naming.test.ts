import { createMemoryFileSystem, loadModel } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/app';
import { addAttributeCommand, attributeNameCommand } from './edit-commands';
import type { Attribute } from './names';
import {
  fixesOf,
  namingReport,
  violationCount,
  violationText,
  withNaming,
  withNewNaming,
} from './naming';

async function load(change?: (files: Record<string, string>) => void) {
  const files = example();
  change?.(files);
  const { model } = await loadModel(
    createMemoryFileSystem(
      Object.fromEntries(
        Object.entries(files).map(([path, text]) => [`shop/${path}`, text]),
      ),
    ),
    'shop',
  );
  const entity = (id: string) =>
    model.entities.find(({ data }) => data.id === id)!.data;
  return { model, entity };
}

const bare = (more: Partial<Attribute> = {}): Attribute =>
  ({ id: 'x', name: '아무개', ...more }) as Attribute;

describe('이름을 적으면 사전이 채운다 (F13)', () => {
  const rename = async (attribute: Attribute, name: string) => {
    const { model, entity } = await load();
    return withNaming(
      model,
      entity('customer'),
      attribute,
      attributeNameCommand('customer', attribute, 'logical', name),
    ).command;
  };
  const set = (command: unknown) => (command as { set?: unknown }).set;

  test('a term fills the empty physical name and domain', async () => {
    expect(set(await rename(bare(), '고객번호'))).toEqual({
      name: '고객번호',
      term: 'cust_no',
      physical: { name: 'CUST_NO' },
      domain: 'number',
    });
  });

  test('a name made of words only leaves the term of the old name', async () => {
    const old = bare({ name: '고객번호', term: 'cust_no' });
    expect(await rename(old, '고객일시')).toMatchObject({ unset: ['term'] });
    const spaced = bare({ name: '고객 번호', term: 'cust_no' });
    expect(await rename(spaced, '고객일시')).toMatchObject({ unset: ['term'] });
    const own = bare({ name: '아무개', term: 'cust_no' });
    expect(await rename(own, '고객일시')).not.toHaveProperty('unset');
  });

  test('words with no term of that name fill the physical name', async () => {
    expect(set(await rename(bare(), '고객일시'))).toEqual({
      name: '고객일시',
      physical: { name: 'CUST_DTM' },
    });
  });

  test("a column's own name and type stay; the dictionary's of the old name go", async () => {
    const own = bare({
      physical: { name: 'C_NO' },
      type: { base: 'string', length: 10 },
    });
    expect(set(await rename(own, '고객번호'))).toEqual({
      name: '고객번호',
      term: 'cust_no',
    });
    const given = bare({
      name: '고객번호',
      term: 'cust_no',
      domain: 'number',
      physical: { name: 'CUST_NO' },
    });
    expect(set(await rename(given, '고객명'))).toEqual({
      name: '고객명',
      term: 'cust_nm',
      physical: { name: 'CUST_NM' },
      domain: 'name',
    });
  });

  test('a migrated attribute takes no domain, a logical one no physical name', async () => {
    const child = bare({
      migratedFrom: [{ relationship: 'r', attribute: 'a' }],
    } as Partial<Attribute>);
    expect(set(await rename(child, '고객번호'))).not.toHaveProperty('domain');
    expect(
      set(await rename(bare({ scope: 'logical' }), '고객번호')),
    ).not.toHaveProperty('physical');
  });

  test('a name the dictionary does not know stays alone', async () => {
    expect(set(await rename(bare(), '주소'))).toEqual({ name: '주소' });
  });

  test('a new attribute, by its logical name only', async () => {
    const { model, entity } = await load();
    const make = (names: 'logical' | 'physical') =>
      withNewNaming(
        model,
        entity('customer'),
        addAttributeCommand('customer', names, '주문일시'),
      );
    expect(make('logical')).toEqual({
      type: 'attribute.create',
      entity: 'customer',
      name: '주문일시',
      term: 'ord_dtm',
      domain: 'datetime',
      physical: { name: 'ORD_DTM' },
    });
    expect(make('physical')).not.toHaveProperty('term');
  });
});

describe('준수 검사의 글과 고치기 (F13)', () => {
  test('the example: the rate, a box count, and the word to add', async () => {
    const { model } = await load();
    const report = namingReport(model)!;
    expect(report.rate).toBe(14.8);
    expect(violationCount(model, 'order')).toBe(4);
    expect(violationText(model, report.violations[0]!)).toBe(
      '사전에 없는 단어: "주소"',
    );
    expect(fixesOf(model, report.violations[0]!)).toEqual([
      { kind: 'word', name: '주소' },
    ]);
  });

  test("another physical name and domain: one button gives the dictionary's", async () => {
    const { model } = await load((files) => {
      files['entities/customer.yaml'] = files[
        'entities/customer.yaml'
      ]!.replace(
        'domain: name\n    nullable: false\n    physical:\n      name: CUST_NM',
        'type:\n      base: string\n    nullable: false\n    physical:\n      name: NAME',
      );
    });
    const own = namingReport(model)!.violations.filter(
      ({ attribute }) => attribute === 'cust_nm',
    );
    expect(own.map(({ kind }) => kind)).toEqual(['abbreviation', 'domain']);
    expect(fixesOf(model, own[0]!)).toEqual([
      {
        kind: 'run',
        label: '사전대로: CUST_NM · 명',
        command: {
          type: 'attribute.update',
          entity: 'customer',
          id: 'cust_nm',
          set: { domain: 'name', physical: { name: 'CUST_NM' } },
          unset: ['type'],
        },
      },
    ]);
  });

  test('no word and no term: nothing is checked', async () => {
    const { model } = await load((files) => {
      delete files['dictionary/standard.yaml'];
    });
    expect(namingReport(model)).toBeNull();
    expect(violationCount(model, 'order')).toBe(0);
  });
});
