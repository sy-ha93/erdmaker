import { describe, expect, test, vi } from 'vitest';
import { serializeItem } from '../model/serialize-item.js';
import type { Issue, ReadonlyModel } from '../model/types.js';
import { STANDARD } from '../testing/dictionary-models.js';
import { changed, openFiles, refused } from '../testing/dictionary-scenario.js';
import { cachedExampleFiles } from '../testing/editing.js';
import { resolveType } from './dictionary/naming.js';

vi.mock('../model/serialize-item.js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../model/serialize-item.js')>();
  return { ...actual, serializeItem: vi.fn(actual.serializeItem) };
});

const BROKEN = 'The command would break the model: ';

const example = () => openFiles(cachedExampleFiles());

/** Rule, file, path and message of each issue, in no set order. */
const placed = (issues: readonly Readonly<Issue>[]) =>
  issues.map(({ rule, file, path, message }) => ({
    rule,
    file,
    path,
    message,
  }));

/** The six lists of a model that are not the dictionaries. */
const otherLists = (model: ReadonlyModel) => [
  model.entities,
  model.relationships,
  model.subtypes,
  model.subjectAreas,
  model.layouts,
];

/** Refused with `validation`, and exactly these R02 issues in any order. */
async function refusedWith(
  command: object,
  issues: { file: string; path: string; message: string }[],
) {
  const session = await example();
  const result = session.editor.execute(command);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.code).toBe('validation');
  const expected = issues.map((one) => ({ rule: 'R02', ...one }));
  expect(placed(result.issues)).toHaveLength(expected.length);
  expect(placed(result.issues)).toEqual(expect.arrayContaining(expected));
  // The message names the first of them (F03 FR-04).
  const first = result.issues[0]!;
  expect(result.message).toBe(`${BROKEN}${first.file}: ${first.message}`);
  expect(session.editor.model).toBe(session.saved);
}

describe('사전과 참조', () => {
  test('word.delete cust: refused, the two terms that use it', async () => {
    await refusedWith({ type: 'word.delete', id: 'cust' }, [
      {
        file: STANDARD,
        path: '/terms/0/words/0',
        message: 'term "cust_no": unknown word "cust"',
      },
      {
        file: STANDARD,
        path: '/terms/1/words/0',
        message: 'term "cust_nm": unknown word "cust"',
      },
    ]);
  });

  test('term.delete cust_no: refused, the five attributes that name it (migrated ones too)', async () => {
    const session = await example();
    const result = session.editor.execute({
      type: 'term.delete',
      id: 'cust_no',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('validation');
    expect(result.issues.map((issue) => issue.file).sort()).toEqual([
      'entities/address.yaml',
      'entities/corporate_customer.yaml',
      'entities/customer.yaml',
      'entities/order.yaml',
      'entities/personal_customer.yaml',
    ]);
    for (const issue of result.issues) {
      expect(issue.rule).toBe('R02');
      expect(issue.path).toMatch(/^\/attributes\/\d+\/term$/);
      expect(issue.message).toBe('attribute "cust_no": unknown term "cust_no"');
    }
    expect(session.editor.model).toBe(session.saved);
  });

  test('term.delete ord_dtm: one attribute', async () => {
    await refusedWith({ type: 'term.delete', id: 'ord_dtm' }, [
      {
        file: 'entities/order.yaml',
        path: '/attributes/4/term',
        message: 'attribute "ord_dtm": unknown term "ord_dtm"',
      },
    ]);
  });

  test('domain.delete date: one attribute', async () => {
    await refusedWith({ type: 'domain.delete', id: 'date' }, [
      {
        file: 'entities/personal_customer.yaml',
        path: '/attributes/1/domain',
        message: 'attribute "birth_dt": unknown domain "date"',
      },
    ]);
  });

  test('domain.delete datetime: a term and two attributes', async () => {
    const session = await example();
    const result = session.editor.execute({
      type: 'domain.delete',
      id: 'datetime',
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.code).toBe('validation');
    expect(placed(result.issues)).toHaveLength(3);
    expect(placed(result.issues)).toEqual(
      expect.arrayContaining([
        {
          rule: 'R02',
          file: STANDARD,
          path: '/terms/3/domain',
          message: 'term "ord_dtm": unknown domain "datetime"',
        },
      ]),
    );
    const order = result.issues.filter((i) => i.file === 'entities/order.yaml');
    expect(order).toHaveLength(2);
    for (const issue of order) {
      expect(issue.rule).toBe('R02');
      expect(issue.path).toMatch(/^\/attributes\/\d+\/domain$/);
      expect(issue.message).toMatch(/unknown domain "datetime"$/);
    }
  });

  test('a batch that first takes the term from its source attribute deletes it: the dictionary and the five entity files are written', async () => {
    const session = await example();
    const before = session.editor.model;
    const result = await changed(session, {
      type: 'batch',
      commands: [
        {
          type: 'attribute.update',
          entity: 'customer',
          id: 'cust_no',
          unset: ['term'],
        },
        { type: 'term.delete', id: 'cust_no' },
      ],
    });
    expect(result.issues).toEqual([]);
    expect(session.fs.paths('writeText').sort()).toEqual([
      STANDARD,
      'entities/address.yaml',
      'entities/corporate_customer.yaml',
      'entities/customer.yaml',
      'entities/order.yaml',
      'entities/personal_customer.yaml',
    ]);
    expect(before).not.toBe(session.editor.model);
  });

  test('word.update, term.update and domain.update leave every other list the very same and write the dictionary alone', async () => {
    for (const command of [
      { type: 'word.update', id: 'cust', set: { abbreviation: 'CUSTOMER' } },
      {
        type: 'term.update',
        id: 'cust_no',
        set: { physicalName: 'CUSTOMER_NO', domain: 'code', name: '손님번호' },
      },
      {
        type: 'domain.update',
        id: 'number',
        set: { type: { base: 'decimal', precision: 12 } },
      },
    ]) {
      const session = await example();
      const start = session.editor.model;
      // The command itself serializes its dictionary file alone, before and after.
      vi.mocked(serializeItem).mockClear();
      expect(session.editor.execute(command).ok).toBe(true);
      expect(
        vi.mocked(serializeItem).mock.calls.map(([file]) => file),
        command.type,
      ).toEqual([STANDARD, STANDARD]);
      expect(session.editor.undo().ok).toBe(true);
      await changed(session, command);
      const end = session.editor.model;
      const before = otherLists(start);
      const after = otherLists(end);
      for (let l = 0; l < before.length; l += 1) {
        expect(after[l], command.type).toBe(before[l]);
      }
      expect(session.fs.paths('writeText')).toEqual([STANDARD]);
    }
  });

  test('domain.update number: resolveType of customer.cust_no gives the new type at once, the entity file the same', async () => {
    const session = await example();
    const attributeOf = (model: ReadonlyModel) =>
      model.entities
        .find((item) => item.data.id === 'customer')!
        .data.attributes.find((one) => one.id === 'cust_no')!;
    expect(
      resolveType(
        session.editor.model,
        attributeOf(session.editor.model),
        'oracle',
      ),
    ).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'integer' },
    });
    const customer = session.editor.model.entities.find(
      (item) => item.data.id === 'customer',
    );
    await changed(session, {
      type: 'domain.update',
      id: 'number',
      set: { type: { base: 'decimal', precision: 10 } },
    });
    const model = session.editor.model;
    expect(model.entities.find((item) => item.data.id === 'customer')).toBe(
      customer,
    );
    expect(resolveType(model, attributeOf(model), 'oracle')).toEqual({
      kind: 'logical',
      from: 'domain',
      domain: 'number',
      type: { base: 'decimal', precision: 10 },
    });
    // The DBMS text of the domain stays (physicalTypes is kept).
    expect(resolveType(model, attributeOf(model), 'postgresql')).toEqual({
      kind: 'physical',
      from: 'domain',
      domain: 'number',
      text: 'bigint',
    });
  });

  test('with F04: a rolename attribute takes a term; its domain is refused with the type-field message', async () => {
    const session = await example();
    await changed(session, {
      type: 'attribute.update',
      entity: 'order',
      id: 'ship_addr_no',
      set: { term: 'cust_no' },
    });
    expect(
      session.editor.model.entities
        .find((e) => e.data.id === 'order')!
        .data.attributes.find((a) => a.id === 'ship_addr_no')!.term,
    ).toBe('cust_no');
    refused(
      session,
      {
        type: 'attribute.update',
        entity: 'order',
        id: 'ship_addr_no',
        set: { domain: 'code' },
      },
      'validation',
      `${BROKEN}attribute "ship_addr_no" of entity "order" is migrated: its type follows the parent attribute and its scope follows its relationship`,
    );
  });
});
