import {
  createEditor,
  ddlDialects,
  exportDdl,
  importDdl,
  loadModel,
  createMemoryFileSystem,
} from '@erdmaker/core';
import { describe, expect, test } from 'vitest';
import {
  dbmsTypeCommand,
  defaultCommand,
  defaultText,
  keyCommand,
  typeCommand,
  validValuesCommand,
  validValuesText,
} from './edit-commands';
import { example } from '../testing/example';
import { proposedName } from './proposed-name';
import { buildView } from './view';
import { newModel } from './new-model';
import type { Attribute } from './names';

const loadExample = async () =>
  (await loadModel(createMemoryFileSystem(example()), '')).model;

const SQL =
  'CREATE TABLE `customer` (`id` bigint NOT NULL AUTO_INCREMENT, `email` varchar(255) COLLATE utf8mb4_bin, PRIMARY KEY (`id`))';

/** The imported model with an edit of one attribute, and its MySQL DDL. */
function edited(
  id: string,
  make: (
    attribute: Attribute,
    model: ReturnType<typeof editor>['model'],
  ) => ReturnType<typeof typeCommand>,
) {
  const ed = editor();
  const attribute = ed.model.entities[0]!.data.attributes.find(
    (item) => item.id === id,
  )!;
  const edit = make(attribute as Attribute, ed.model);
  expect(edit.command).toBeDefined();
  expect(ed.execute(edit.command)).toMatchObject({ ok: true });
  return {
    edit,
    ddl: exportDdl(ed.model, ddlDialects.mysql).text,
    attribute: ed.model.entities[0]!.data.attributes.find(
      (item) => item.id === id,
    )!,
  };
}
const editor = () =>
  createEditor(
    importDdl(SQL, 'mysql', { modelId: 'm', modelName: 'm' }).model!,
  );

describe('가져온 컬럼의 타입을 고치면 DDL도 바뀐다 (U-01)', () => {
  test.each([
    ['string(320)', 'varchar(320)'],
    ['varchar(320)', 'varchar(320)'],
    ['BIGINT', 'bigint'],
    ['text', 'text'],
  ])('%s', (text, type) => {
    const { ddl, edit } = edited('email', (attribute, model) =>
      typeCommand(model, 'customer', attribute, text),
    );
    expect(ddl).toContain(`\`email\` ${type}`);
    expect(edit).toMatchObject({
      notice: expect.stringContaining('varchar(255) COLLATE utf8mb4_bin'),
    });
  });

  test('the DBMS type is written as it is, and blank leaves it to the type', () => {
    const own = edited('email', (attribute) =>
      dbmsTypeCommand('customer', attribute, 'mysql', 'varchar(320) COLLATE x'),
    );
    expect(own.ddl).toContain('`email` varchar(320) COLLATE x');
    const none = edited('email', (attribute) =>
      dbmsTypeCommand('customer', attribute, 'mysql', ''),
    );
    expect(none.attribute.physical).toEqual({ name: 'email' });
  });
});

describe('SQL의 타입 이름 (U-04)', () => {
  const read = (text: string, dbms = '') =>
    typeCommand(newModel('m', dbms), 'e', { id: 'a', name: 'a' }, text);
  const setOf = (text: string, dbms?: string) =>
    (read(text, dbms).command as { set?: unknown } | undefined)?.set;

  test('the logical type, and the DBMS type only where it differs', () => {
    expect(setOf('varchar(10)')).toEqual({
      type: { base: 'string', length: 10 },
    });
    expect(setOf('String(10)')).toEqual({
      type: { base: 'string', length: 10 },
    });
    expect(setOf('int', 'mysql')).toEqual({ type: { base: 'integer' } });
    expect(setOf('bigint', 'postgresql')).toEqual({
      type: { base: 'integer' },
      physical: { types: { postgresql: 'bigint' } },
    });
    expect(setOf('bigint')).toEqual({
      type: { base: 'integer' },
      physical: { types: { postgresql: 'bigint', mysql: 'bigint' } },
    });
    // PostgreSQL's name in a MySQL model: its logical type only.
    expect(setOf('jsonb', 'mysql')).toEqual({ type: { base: 'json' } });
  });

  test.each([
    'foo',
    'varchar(10) not null',
    'int); drop table x',
    'int, b int',
  ])('not a type: %s', (text) => expect(read(text).error).toBeDefined());
});

describe('기본값, 허용값, 키 (U-03)', () => {
  const model = newModel('m', 'mysql');
  const attribute = (more: Partial<Attribute>): Attribute =>
    ({ id: 'a', name: 'a', ...more }) as Attribute;

  test.each([
    ['0', { base: 'integer' }, 0],
    ['0010', { base: 'integer' }, '0010'],
    ['0', { base: 'string' }, '0'],
    ['true', { base: 'boolean' }, true],
    [
      '=CURRENT_TIMESTAMP',
      { base: 'datetime' },
      { expression: 'CURRENT_TIMESTAMP' },
    ],
    ["'=x'", { base: 'string' }, '=x'],
    ["''", { base: 'string' }, ''],
  ])('the default %s', (text, type, value) => {
    const { command } = defaultCommand(
      model,
      'e',
      attribute({ type: type as Attribute['type'] }),
      text,
    );
    expect(command).toMatchObject({ set: { default: value } });
    expect(defaultText(value)).toBe(text);
  });

  test('valid values read back as written', () => {
    const { command } = validValuesCommand(
      model,
      'e',
      attribute({ type: { base: 'string' } }),
      'Y: 사용\n\n N : 안 함 \nX',
    );
    const values = [
      { value: 'Y', meaning: '사용' },
      { value: 'N', meaning: '안 함' },
      { value: 'X' },
    ];
    expect(command).toMatchObject({ set: { validValues: values } });
    expect(validValuesText(values)).toBe('Y: 사용\nN: 안 함\nX');
  });

  test('an index made and changed reaches the DDL', () => {
    const ed = editor();
    const run = (command: unknown) =>
      expect(ed.execute(command)).toMatchObject({ ok: true });
    run(
      keyCommand('customer', undefined, {
        kind: 'inversion',
        attributes: ['email'],
        physicalName: 'ix_email',
      }),
    );
    expect(exportDdl(ed.model, ddlDialects.mysql).text).toContain('ix_email');
    const key = ed.model.entities[0]!.data.keys!.find(
      ({ kind }) => kind === 'inversion',
    )!;
    run(
      keyCommand('customer', key, {
        kind: 'alternate',
        attributes: ['email', 'id'],
        physicalName: '',
      }),
    );
    expect(ed.model.entities[0]!.data.keys!.at(-1)).toMatchObject({
      kind: 'alternate',
      attributes: ['email', 'id'],
    });
    expect(ed.model.entities[0]!.data.keys!.at(-1)).not.toHaveProperty(
      'physical',
    );
  });
});

test('without the other areas’ entities, an area’s own boxes stay as they are (U-17)', async () => {
  const model = await loadExample();
  const state = {
    tab: 'sales',
    names: 'logical',
    level: 'attribute',
    filter: undefined,
  } as const;
  const all = buildView(model, state);
  const own = buildView(model, { ...state, outside: false });
  expect(all.nodes.some(({ kind }) => kind === 'ghost')).toBe(true);
  const boxes = (view: typeof all) =>
    view.nodes.filter(({ kind }) => kind === 'entity');
  expect(boxes(own)).toEqual(boxes(all));
  expect(own.nodes.some(({ kind }) => kind === 'ghost')).toBe(false);
});

test('a proposal’s changes by the names a person knows (U-16)', async () => {
  const model = await loadExample();
  const commands = [
    { type: 'entity.create', id: 'delivery', name: '배송' },
    {
      type: 'batch',
      commands: [
        {
          type: 'relationship.create',
          id: 'r9',
          parent: 'order',
          child: 'delivery',
        },
      ],
    },
  ];
  const name = (kind: string, id: string) =>
    proposedName(model, commands, kind, id);
  expect(name('entity', 'order')).toBe('주문');
  expect(name('entity', 'delivery')).toBe('배송');
  expect(name('relationship', 'r9')).toBe('주문 → 배송');
  expect(name('subjectArea', 'sales')).toBe('주문');
  expect(name('layout', 'sales')).toBeUndefined();
});
