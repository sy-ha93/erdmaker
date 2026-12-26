import { createMemoryFileSystem, loadModel, type Issue } from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import { example } from '../testing/example';
import { issueMarks, issueTarget } from './issue-target';

const issue = (
  file: string,
  path = '',
  severity: Issue['severity'] = 'error',
): Issue => ({ rule: 'R02', severity, file, path, message: 'm' });

describe('문제의 대상 (F11)', () => {
  test('each file’s object; an attribute by its path; none for the manifest and the dictionary', async () => {
    const { model } = await loadModel(createMemoryFileSystem(example()), '');
    const to = (file: string, path?: string) =>
      issueTarget(model, issue(file, path));
    expect(to('entities/order.yaml')).toEqual({ kind: 'entity', id: 'order' });
    expect(to('entities/order.yaml', '/attributes/1/domain')).toEqual({
      kind: 'entity',
      id: 'order',
      attribute: 'cust_no',
    });
    expect(to('entities/order.yaml', '/attributes/99')).toEqual({
      kind: 'entity',
      id: 'order',
    });
    expect(to('relationships/order_ships_to.yaml', '/parent')).toEqual({
      kind: 'relationship',
      id: 'order_ships_to',
    });
    expect(to('subtypes/customer_type.yaml')).toEqual({
      kind: 'entity',
      id: 'customer',
    });
    expect(to('subject-areas/sales.yaml')).toEqual({
      kind: 'tab',
      id: 'sales',
    });
    expect(to('layouts/sales.json')).toEqual({ kind: 'tab', id: 'sales' });
    expect(to('entities/order.yaml', '/keys/1/attributes/1')).toEqual({
      kind: 'entity',
      id: 'order',
      attribute: 'ord_dtm',
    });
    const dictionary = model.dictionaries.find(
      ({ data }) => (data.domains ?? []).length > 0,
    )!;
    expect(to(dictionary.file, '/domains/0/physicalTypes')).toEqual({
      kind: 'domain',
      id: dictionary.data.domains![0]!.id,
    });
    expect(to(dictionary.file, '/words/0')).toBeNull();
    expect(to('model.yaml')).toBeNull();
    expect(to('nowhere.yaml')).toBeNull();
  });

  test('the canvas’s marks: the counts, the worse kind, one map for one loaded model', async () => {
    const { model } = await loadModel(createMemoryFileSystem(example()), '');
    const loaded = {
      model,
      issues: [
        issue('entities/order.yaml', '', 'warning'),
        issue('entities/order.yaml', '/attributes/0'),
        issue('relationships/order_ships_to.yaml', '', 'warning'),
        issue('layouts/sales.json'),
      ],
    };
    const marks = issueMarks(loaded);
    expect([...marks.entities]).toEqual([
      ['order', { severity: 'error', text: '오류 1 · 경고 1' }],
    ]);
    expect([...marks.relationships]).toEqual([
      ['order_ships_to', { severity: 'warning', text: '경고 1' }],
    ]);
    expect(issueMarks(loaded)).toBe(marks);
  });
});
