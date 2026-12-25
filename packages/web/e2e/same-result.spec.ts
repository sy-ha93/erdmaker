/**
 * 같은 결과(F10 FR-04·18~20, AC-03·19). 화면으로 편집한 뒤 `whenIdle()`이 풀린
 * 바로 그때의 OPFS 폴더와, 그 명령 기록을 Node에서 코어로 다시 실행해
 * `writeChanges`로 쓴 메모리 폴더가 파일 목록과 바이트까지 같고, 기록의
 * `ok`·`code`(와 만든 ID)가 다시 실행한 답과 같다. 주 시나리오는 부록 G.2의
 * 차례 그대로이고, AC-03의 지우기와 거부는 같은 파일의 둘째 사례로 본다.
 */
import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { dragNode } from './support/drag';
import { EXAMPLE, exampleText } from './support/example';
import { asHex, opfsHex, type TextFiles } from './support/files';
import { whenIdle } from './support/idle';
import { commandLog, type LogLine } from './support/log';
import { toNumbers } from './support/opfs';
import { pageAnswers, replay } from './support/replay';

/** `files` (path → text) as path → UTF-8 bytes in hexadecimal. */
const textHex = (files: TextFiles): TextFiles =>
  asHex(
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [path, toNumbers(text)]),
    ),
  );

/** The page's log run again by the core: the files and answers must be the page's. */
async function expectSameResult(page: Page): Promise<LogLine[]> {
  await whenIdle(page);
  // Read right after whenIdle(): what it waited for is written (AC-19).
  const disk = await opfsHex(page, EXAMPLE);
  const log = await commandLog(page);
  const again = await replay(exampleText(), log);
  expect(again.answers).toEqual(pageAnswers(log));
  expect(Object.keys(disk).sort()).toEqual(Object.keys(again.files).sort());
  expect(disk).toEqual(textHex(again.files));
  return log;
}

/** The ids of the attributes the log's `attribute.create` lines made, in order. */
const madeAttributes = (log: LogLine[]) =>
  log.flatMap((line) =>
    line.kind === 'execute' &&
    (line.command as { type?: string }).type === 'attribute.create' &&
    line.id !== undefined
      ? [line.id]
      : [],
  );

/** The `type` of a log line's command, or its kind. */
const shape = (line: LogLine) =>
  line.kind === 'execute'
    ? `${(line.command as { type: string }).type}${line.ok ? '' : ` ✗ ${line.code}`}`
    : line.kind === 'reset'
      ? `reset ${line.reason}`
      : line.kind;

test.describe('F10 같은 결과 (FR-04·18~20, AC-03·19)', () => {
  test('AC-03: 부록 G.2의 시나리오: the OPFS folder right after whenIdle() is byte for byte the core’s replay of the log, and so are ok and code', async ({
    page,
  }) => {
    await openExample(page);
    await whenIdle(page);
    expect(await opfsHex(page, EXAMPLE)).toEqual(textHex(exampleText()));
    await openArea(page, 'sales');

    // add-entity: 배송 (DELIVERY), then three attributes.
    await page.getByTestId('add-entity').click();
    await page.getByTestId('new-entity-name').fill('배송');
    await page.getByTestId('new-entity-physical').fill('DELIVERY');
    await page.getByTestId('new-entity-create').click();
    const add = page.getByTestId('attr-add');
    await expect(add).toBeFocused();
    for (const name of ['배송번호', '배송일시', '수령인']) {
      await add.fill(name);
      await add.press('Enter');
      await expect(add).toHaveValue('');
    }
    await whenIdle(page);
    const [first, second, third] = madeAttributes(await commandLog(page));

    // The second attribute's PK on.
    const pk = page.getByTestId(`attr-row-${second}-pk`);
    await pk.click();
    await expect(pk).toBeChecked();
    // The third attribute up.
    await page.getByTestId(`attr-row-${third}-up`).click();
    await expect(
      page
        .getByTestId('attr-table')
        .locator('tbody tr[data-testid^="attr-row-"]'),
    ).toHaveCount(3);
    // The first attribute's type string(20).
    const type = page.getByTestId(`attr-row-${first}-type`);
    await type.click();
    await expect(type).toHaveJSProperty('tagName', 'INPUT');
    await type.fill('string(20)');
    await type.press('Enter');
    await expect(type).toHaveText('string(20)');

    // order's definition.
    await page.getByTestId('entity-row-order').click();
    const definition = page.getByTestId('entity-field-definition');
    await definition.fill('고객이 한 번에 결제하고 함께 받는 상품 묶음.');
    await definition.press('Control+Enter');
    await expect(definition).not.toHaveAttribute('data-editing');

    // tag into sales.
    await page.getByTestId('entity-row-tag').click();
    const sales = page.getByTestId('entity-area-sales');
    await sales.click();
    await expect(sales).toBeChecked();

    // node-delivery, brought in sight, dragged in sales, then physical names saved as the default.
    await openArea(page, 'sales');
    await page.getByTestId('entity-row-delivery').click();
    await whenIdle(page);
    await dragNode(page, 'node-delivery', { x: 80, y: 60 });
    await whenIdle(page);
    await page.getByTestId('names-physical').click();
    await page.getByTestId('save-display').click();
    await whenIdle(page);

    // Ctrl+Z twice, Ctrl+Shift+Z once, with no input focused.
    expect(
      await page.evaluate(() => document.activeElement?.tagName ?? null),
    ).not.toMatch(/^(INPUT|TEXTAREA|SELECT)$/);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+Shift+z');

    const log = await expectSameResult(page);
    expect(log.map(shape)).toEqual([
      'reset open',
      'batch',
      'attribute.create',
      'attribute.create',
      'attribute.create',
      'batch',
      'attribute.move',
      'attribute.update',
      'entity.update',
      'subjectArea.addEntities',
      'layout.placeNodes',
      'layout.update',
      'undo',
      'undo',
      'redo',
    ]);
    expect(log.every((line) => line.kind === 'reset' || line.ok)).toBe(true);
  });

  test('AC-03: deletes and refusals: entity.delete from the dialog, the core’s R08 and id-taken refusals and an undo and a redo give the same files, ok and code', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'catalog');
    await whenIdle(page);

    // tag removed from the model: its file and its two relationships go.
    await page.getByTestId('node-tag').click();
    await page.keyboard.press('Delete');
    await page.getByTestId('dialog-delete-entity').click();
    await expect(page.getByTestId('node-tag')).toHaveCount(0);
    await whenIdle(page);

    // A refusal of the core: order logical-only breaks R08.
    await page.getByTestId('entity-row-order').click();
    await page.getByTestId('entity-field-scope').selectOption('logical');
    await expect(page.getByTestId('toast')).toContainText('고치지 못했습니다:');
    await whenIdle(page);

    // Another: a new entity whose id is taken.
    await page.getByTestId('add-entity').click();
    await page.getByTestId('new-entity-name').fill('주문2');
    await page.getByTestId('new-entity-id').fill('order');
    await page.getByTestId('new-entity-create').click();
    await expect(page.getByTestId('new-entity-error')).toBeVisible();
    await page.getByTestId('new-entity-cancel').click();
    await whenIdle(page);

    // An attribute removed, undone and done again.
    await page.getByTestId('entity-row-product').click();
    const rows = page
      .getByTestId('attr-table')
      .locator('tbody tr[data-testid^="attr-row-"]');
    const ids = await rows.evaluateAll((elements) =>
      elements.map((element) =>
        element.getAttribute('data-testid')!.slice('attr-row-'.length),
      ),
    );
    const last = ids.at(-1)!;
    await page
      .getByTestId(`attr-row-${last}`)
      .click({ position: { x: 2, y: 2 } });
    await page.getByTestId('attr-delete').click();
    await expect(page.getByTestId(`attr-row-${last}`)).toHaveCount(0);
    await whenIdle(page);
    await page.getByTestId('undo').click();
    await expect(page.getByTestId(`attr-row-${last}`)).toHaveCount(1);
    await whenIdle(page);
    await page.getByTestId('redo').click();
    await expect(page.getByTestId(`attr-row-${last}`)).toHaveCount(0);

    const log = await expectSameResult(page);
    expect(log.map(shape)).toEqual([
      'reset open',
      'entity.delete',
      'entity.update ✗ validation',
      'batch ✗ id-taken',
      'attribute.delete',
      'undo',
      'redo',
    ]);
    const disk = await opfsHex(page, EXAMPLE);
    for (const path of [
      'entities/tag.yaml',
      'relationships/product_has_tag.yaml',
      'relationships/product_tag_tag.yaml',
    ]) {
      expect(Object.keys(disk)).not.toContain(path);
    }
  });
});
