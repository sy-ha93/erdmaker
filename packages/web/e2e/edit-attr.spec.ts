import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import {
  entityIn,
  fileChanges,
  loadTexts,
  opfsTexts,
  type TextFiles,
} from './support/files';
import { whenIdle } from './support/idle';
import { logMark, logSince, type LogLine } from './support/log';
import { validateOpfs } from './support/validate';

/** The `title` of a migrated attribute's locked cells (appendix E.4). */
const MIGRATED = '관계에서 이주된 속성이라 여기서 고치지 못합니다';

/** Opens the example and the attributes of `entity` in the tab `area`. */
async function openEntity(page: Page, area: string, entity: string) {
  await openExample(page);
  await openArea(page, area);
  await page.getByTestId(`entity-row-${entity}`).click();
  await expect(page.getByTestId('attr-table')).toBeVisible();
  await expect(page.getByTestId('entity-id')).toHaveText(entity);
  await whenIdle(page);
}

/** Opens the table cell `testId`, types `text` and presses `key` (FR-13). */
async function typeInCell(
  page: Page,
  testId: string,
  text: string,
  key: 'Enter' | 'Escape' = 'Enter',
): Promise<void> {
  const cell = page.getByTestId(testId);
  await cell.click();
  await expect(cell).toHaveJSProperty('tagName', 'INPUT');
  await expect(cell).toBeFocused();
  await cell.fill(text);
  await cell.press(key);
}

/** The attribute `id` of the entity `entity` in `files`, as the core reads it. */
async function attributeIn(files: TextFiles, entity: string, id: string) {
  const { model } = await loadTexts(files);
  return model.entities
    .find((item) => item.data.id === entity)
    ?.data.attributes.find((item) => item.id === id);
}

/** A successful log line of `command` from the screen (appendix F). */
const done = (
  seq: number,
  command: unknown,
  extra: { id?: string; ids?: (string | null)[] } = {},
): LogLine => ({
  seq,
  kind: 'execute',
  origin: 'ui',
  model: '',
  command,
  ok: true,
  ...extra,
  changed: true,
});

/** The command of the log's last line. */
async function lastCommand(page: Page): Promise<LogLine | undefined> {
  return (await logSince(page, 0)).at(-1);
}

test.describe('F10 속성 표의 칸 (FR-13·20, AC-08)', () => {
  test('AC-08: the name cell: Enter is one attribute.update of the shown name, Escape and a blank logical name give none', async ({
    page,
  }) => {
    await openEntity(page, 'sales', 'order');
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);
    const name = page.getByTestId('attr-row-ord_dtm-name');

    await typeInCell(page, 'attr-row-ord_dtm-name', '주문시각');
    await expect(name).toHaveJSProperty('tagName', 'BUTTON');
    await expect(name).toHaveText('주문시각');
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([
      done(mark + 1, {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { name: '주문시각' },
      }),
    ]);
    const named = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, named)).toEqual({
      added: [],
      removed: [],
      changed: ['entities/order.yaml'],
    });
    expect((await attributeIn(named, 'order', 'ord_dtm'))?.name).toBe(
      '주문시각',
    );

    // Escape drops the text: no command, the name as it was.
    await typeInCell(page, 'attr-row-ord_dtm-name', '버릴 글', 'Escape');
    await expect(name).toHaveJSProperty('tagName', 'BUTTON');
    await expect(name).toHaveText('주문시각');

    // A blank logical name is told under the row, with no command.
    await typeInCell(page, 'attr-row-ord_dtm-name', '   ');
    await expect(page.getByTestId('attr-row-ord_dtm-name-error')).toHaveText(
      '논리명은 비울 수 없습니다',
    );
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await name.press('Escape');
    await expect(page.getByTestId('attr-row-ord_dtm-name-error')).toHaveCount(
      0,
    );
    await whenIdle(page);
    expect(await logSince(page, mark + 1)).toEqual([]);
    expect(await opfsTexts(page, EXAMPLE)).toEqual(named);

    // In physical names, the cell is the physical name.
    await page.getByTestId('names-physical').click();
    await expect(name).toHaveText('ORD_DTM');
    await typeInCell(page, 'attr-row-ord_dtm-name', 'ORDER_DTM');
    await expect(name).toHaveText('ORDER_DTM');
    await whenIdle(page);
    expect(await logSince(page, mark + 1)).toEqual([
      done(mark + 2, {
        type: 'layout.update',
        subjectArea: 'sales',
        set: { display: { names: 'physical' } },
      }),
      done(mark + 3, {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { physical: { name: 'ORDER_DTM' } },
      }),
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(named, after)).toEqual({
      added: [],
      removed: [],
      changed: ['entities/order.yaml', 'layouts/sales.json'],
    });
    expect((await attributeIn(after, 'order', 'ord_dtm'))?.physical).toEqual({
      name: 'ORDER_DTM',
    });
  });

  test('AC-08: the type cell takes a type or a domain, tells an unreadable one; NOT NULL off unsets nullable', async ({
    page,
  }) => {
    await openEntity(page, 'sales', 'order');
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);
    const type = page.getByTestId('attr-row-ord_dtm-type');

    await typeInCell(page, 'attr-row-ord_dtm-type', 'decimal(12,2)');
    await expect(type).toHaveJSProperty('tagName', 'BUTTON');
    await expect(type).toContainText('decimal(12,2)');
    await whenIdle(page);
    let files = await opfsTexts(page, EXAMPLE);
    let attribute = await attributeIn(files, 'order', 'ord_dtm');
    expect(attribute?.type).toEqual({
      base: 'decimal',
      precision: 12,
      scale: 2,
    });
    expect(attribute?.domain).toBeUndefined();

    await typeInCell(page, 'attr-row-ord_dtm-type', '번호');
    await expect(type).toHaveJSProperty('tagName', 'BUTTON');
    await whenIdle(page);
    files = await opfsTexts(page, EXAMPLE);
    attribute = await attributeIn(files, 'order', 'ord_dtm');
    expect(attribute?.domain).toBe('number');
    expect(attribute?.type).toBeUndefined();

    // Unreadable: told under the row, no command; Escape drops it.
    await typeInCell(page, 'attr-row-ord_dtm-type', 'nope');
    await expect(page.getByTestId('attr-row-ord_dtm-type-error')).toHaveText(
      '타입을 읽지 못했습니다. 예: varchar(100), bigint, decimal(12,2), 또는 도메인 이름',
    );
    await type.press('Escape');
    await expect(page.getByTestId('attr-row-ord_dtm-type-error')).toHaveCount(
      0,
    );

    const notNull = page.getByTestId('attr-row-ord_dtm-notnull');
    await expect(notNull).toBeChecked();
    await notNull.click();
    await expect(notNull).not.toBeChecked();
    await whenIdle(page);

    expect(await logSince(page, mark)).toEqual([
      done(mark + 1, {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { type: { base: 'decimal', precision: 12, scale: 2 } },
        unset: ['domain'],
      }),
      done(mark + 2, {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        set: { domain: 'number' },
        unset: ['type'],
      }),
      done(mark + 3, {
        type: 'attribute.update',
        entity: 'order',
        id: 'ord_dtm',
        unset: ['nullable'],
      }),
    ]);
    const after = await opfsTexts(page, EXAMPLE);
    expect(fileChanges(before, after)).toEqual({
      added: [],
      removed: [],
      changed: ['entities/order.yaml'],
    });
    expect(
      (await attributeIn(after, 'order', 'ord_dtm'))?.nullable,
    ).toBeUndefined();
  });

  test('AC-08: an identifying relationship’s attribute has its type, NOT NULL and PK locked, giving no command (its name opens: F11)', async ({
    page,
  }) => {
    await openEntity(page, 'sales', 'order_item');
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);
    for (const cell of ['type', 'notnull', 'pk']) {
      const control = page.getByTestId(`attr-row-ord_no-${cell}`);
      await expect(control, cell).toHaveAttribute('aria-disabled', 'true');
      await expect(control, cell).toHaveAttribute('title', MIGRATED);
    }
    // Playwright waits for an enabled control: `force` presses the locked ones as a user can.
    for (const cell of ['type']) {
      await page.getByTestId(`attr-row-ord_no-${cell}`).click({ force: true });
      await expect(
        page.getByTestId(`attr-row-ord_no-${cell}`),
        cell,
      ).toHaveJSProperty('tagName', 'BUTTON');
    }
    await page.getByTestId('attr-row-ord_no-notnull').click({ force: true });
    await expect(page.getByTestId('attr-row-ord_no-notnull')).toBeChecked();
    await page.getByTestId('attr-row-ord_no-pk').click({ force: true });
    await expect(page.getByTestId('attr-row-ord_no-pk')).toBeChecked();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
  });
});

test.describe('F10 PK·순서·지우기 (FR-13·15·20, AC-09)', () => {
  test('AC-09: the PK check is key.update, with NOT NULL in a batch for a nullable one, key.create on a keyless entity and key.delete for the last', async ({
    page,
  }) => {
    await openEntity(page, 'sales', 'order_item');
    const mark = await logMark(page);

    // qty is NOT NULL already: the key alone.
    await page.getByTestId('attr-row-qty-pk').click();
    await expect(page.getByTestId('attr-row-qty-pk')).toBeChecked();
    await whenIdle(page);
    let files = await opfsTexts(page, EXAMPLE);
    expect((await entityIn(files, 'order_item'))?.keys).toEqual([
      { id: 'pk', kind: 'primary', attributes: ['ord_no', 'line_no', 'qty'] },
    ]);

    // A new attribute may be null: the key and NOT NULL in one batch.
    const add = page.getByTestId('attr-add');
    await add.fill('비고');
    await add.press('Enter');
    await expect(add).toHaveValue('');
    await whenIdle(page);
    const created = (await lastCommand(page)) as { id?: string };
    const note = created.id!;
    await page.getByTestId(`attr-row-${note}-pk`).click();
    await expect(page.getByTestId(`attr-row-${note}-pk`)).toBeChecked();
    await expect(page.getByTestId(`attr-row-${note}-notnull`)).toBeChecked();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([
      done(mark + 1, {
        type: 'key.update',
        entity: 'order_item',
        id: 'pk',
        set: { attributes: ['ord_no', 'line_no', 'qty'] },
      }),
      done(
        mark + 2,
        { type: 'attribute.create', entity: 'order_item', name: '비고' },
        { id: note },
      ),
      done(
        mark + 3,
        {
          type: 'batch',
          commands: [
            {
              type: 'key.update',
              entity: 'order_item',
              id: 'pk',
              set: { attributes: ['ord_no', 'line_no', 'qty', note] },
            },
            {
              type: 'attribute.update',
              entity: 'order_item',
              id: note,
              set: { nullable: false },
            },
          ],
        },
        { ids: [null, null] },
      ),
    ]);
    files = await opfsTexts(page, EXAMPLE);
    expect(
      (await entityIn(files, 'order_item'))?.keys?.[0]?.attributes,
    ).toEqual(['ord_no', 'line_no', 'qty', note]);
    expect((await attributeIn(files, 'order_item', note))?.nullable).toBe(
      false,
    );

    // A new entity has no key: on is key.create, off its last is key.delete.
    await page.getByTestId('add-entity').click();
    await page.getByTestId('new-entity-name').fill('메모');
    await page.getByTestId('new-entity-physical').fill('MEMO');
    await page.getByTestId('new-entity-create').click();
    await expect(add).toBeFocused();
    await add.fill('메모번호');
    await add.press('Enter');
    await expect(add).toHaveValue('');
    await whenIdle(page);
    const memo = ((await lastCommand(page)) as { id?: string }).id!;
    const second = await logMark(page);
    await page.getByTestId(`attr-row-${memo}-pk`).click();
    await expect(page.getByTestId(`attr-row-${memo}-pk`)).toBeChecked();
    await whenIdle(page);
    files = await opfsTexts(page, EXAMPLE);
    const keys = (await entityIn(files, 'memo'))?.keys;
    expect(keys).toHaveLength(1);
    const key = keys![0]!.id;
    expect(keys).toEqual([{ id: key, kind: 'primary', attributes: [memo] }]);

    await page.getByTestId(`attr-row-${memo}-pk`).click();
    await expect(page.getByTestId(`attr-row-${memo}-pk`)).not.toBeChecked();
    await whenIdle(page);
    expect(await logSince(page, second)).toEqual([
      done(
        second + 1,
        {
          type: 'batch',
          commands: [
            {
              type: 'key.create',
              entity: 'memo',
              kind: 'primary',
              attributes: [memo],
            },
            {
              type: 'attribute.update',
              entity: 'memo',
              id: memo,
              set: { nullable: false },
            },
          ],
        },
        { ids: [key, null] },
      ),
      done(second + 2, { type: 'key.delete', entity: 'memo', id: key }),
    ]);
    files = await opfsTexts(page, EXAMPLE);
    expect((await entityIn(files, 'memo'))?.keys).toBeUndefined();
    const run = await validateOpfs(page, EXAMPLE);
    expect({ code: run.code, stderr: run.stderr }).toEqual({
      code: 0,
      stderr: '',
    });
  });

  test('AC-09: 위로 goes before the one above, 아래로 at the end has no before; 지우기 and Delete on a row are attribute.delete', async ({
    page,
  }) => {
    await openEntity(page, 'sales', 'order_item');
    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);
    const order = async () =>
      (
        await entityIn(await opfsTexts(page, EXAMPLE), 'order_item')
      )?.attributes.map((item) => item.id);
    expect(await order()).toEqual([
      'ord_no',
      'line_no',
      'prod_no',
      'qty',
      'unit_price',
    ]);
    await expect(page.getByTestId('attr-row-ord_no-up')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(page.getByTestId('attr-row-unit_price-down')).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await page.getByTestId('attr-row-line_no-up').click();
    await whenIdle(page);
    expect(await order()).toEqual([
      'line_no',
      'ord_no',
      'prod_no',
      'qty',
      'unit_price',
    ]);

    // qty is second from the end: down takes it to the end.
    await page.getByTestId('attr-row-qty-down').click();
    await whenIdle(page);
    expect(await order()).toEqual([
      'line_no',
      'ord_no',
      'prod_no',
      'unit_price',
      'qty',
    ]);

    // 지우기 in the attribute form of the chosen row.
    await page
      .getByTestId('attr-row-unit_price')
      .click({ position: { x: 2, y: 2 } });
    await expect(page.getByTestId('attr-id')).toHaveText('unit_price');
    await page.getByTestId('attr-delete').click();
    await expect(page.getByTestId('attr-row-unit_price')).toHaveCount(0);
    await whenIdle(page);
    expect(await order()).toEqual(['line_no', 'ord_no', 'prod_no', 'qty']);

    // Delete with the focus on a row (not in a cell).
    await page.getByTestId('attr-row-qty').focus();
    await page.keyboard.press('Delete');
    await expect(page.getByTestId('attr-row-qty')).toHaveCount(0);
    await whenIdle(page);
    expect(await order()).toEqual(['line_no', 'ord_no', 'prod_no']);

    expect(await logSince(page, mark)).toEqual([
      done(mark + 1, {
        type: 'attribute.move',
        entity: 'order_item',
        id: 'line_no',
        before: 'ord_no',
      }),
      done(mark + 2, {
        type: 'attribute.move',
        entity: 'order_item',
        id: 'qty',
      }),
      done(mark + 3, {
        type: 'attribute.delete',
        entity: 'order_item',
        id: 'unit_price',
      }),
      done(mark + 4, {
        type: 'attribute.delete',
        entity: 'order_item',
        id: 'qty',
      }),
    ]);
    expect(fileChanges(before, await opfsTexts(page, EXAMPLE))).toEqual({
      added: [],
      removed: [],
      changed: ['entities/order_item.yaml'],
    });
    const run = await validateOpfs(page, EXAMPLE);
    expect({ code: run.code, stderr: run.stderr }).toEqual({
      code: 0,
      stderr: '',
    });
  });
});
