/**
 * 실행 취소와 다시 실행(F10 FR-08·20, AC-12, 결정 19). 결과는 칸의 글, 명령
 * 기록과 OPFS 파일의 바이트로 본다.
 */
import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import { fileChanges, opfsHex } from './support/files';
import { idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';

const ORDER = 'entities/order.yaml';

/** Opens the example and order's attributes in sales. */
async function openOrder(page: Page): Promise<void> {
  await openExample(page);
  await openArea(page, 'sales');
  await page.getByTestId('entity-row-order').click();
  await expect(page.getByTestId('entity-id')).toHaveText('order');
  await whenIdle(page);
}

/** Renames ord_dtm in its name cell and presses Enter (AC-08's edit). */
async function rename(page: Page, text: string): Promise<void> {
  const cell = page.getByTestId('attr-row-ord_dtm-name');
  await cell.click();
  await expect(cell).toHaveJSProperty('tagName', 'INPUT');
  await cell.fill(text);
  await cell.press('Enter');
  await expect(cell).toHaveJSProperty('tagName', 'BUTTON');
  await whenIdle(page);
}

/** The tag name of the focused element: the app takes the keys only outside inputs. */
const focusedTag = (page: Page) =>
  page.evaluate(() => document.activeElement?.tagName ?? null);

/** A log line of undo or redo from the screen (appendix F). */
const step = (seq: number, kind: 'undo' | 'redo') => ({
  seq,
  kind,
  origin: 'ui',
  model: '',
  ok: true,
});

test.describe('F10 실행 취소 (FR-08·20, AC-12)', () => {
  test('AC-12: after the rename, Ctrl+Z gives back the cell and order.yaml’s bytes, Ctrl+Shift+Z and Ctrl+Y bring the rename again', async ({
    page,
  }) => {
    await openOrder(page);
    const undo = page.getByTestId('undo');
    const redo = page.getByTestId('redo');
    await expect(undo).toBeDisabled();
    await expect(redo).toBeDisabled();
    const cell = page.getByTestId('attr-row-ord_dtm-name');
    await expect(cell).toHaveText('주문일시');
    const first = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);

    await rename(page, '주문시각');
    await expect(cell).toHaveText('주문시각');
    const renamed = await opfsHex(page, EXAMPLE);
    expect(fileChanges(first, renamed)).toEqual({
      added: [],
      removed: [],
      changed: [ORDER],
    });
    await expect(undo).toBeEnabled();
    await expect(redo).toBeDisabled();
    expect(await focusedTag(page)).toBe('BUTTON');

    await page.keyboard.press('Control+z');
    await expect(cell).toHaveText('주문일시');
    await whenIdle(page);
    expect(await opfsHex(page, EXAMPLE)).toEqual(first);
    expect((await idleState(page)).edit).toMatchObject({
      pending: false,
      canUndo: false,
      canRedo: true,
    });
    await expect(undo).toBeDisabled();
    await expect(redo).toBeEnabled();

    await page.keyboard.press('Control+Shift+z');
    await expect(cell).toHaveText('주문시각');
    await whenIdle(page);
    expect(await opfsHex(page, EXAMPLE)).toEqual(renamed);

    await page.keyboard.press('Control+z');
    await expect(cell).toHaveText('주문일시');
    await whenIdle(page);
    expect(await opfsHex(page, EXAMPLE)).toEqual(first);
    await page.keyboard.press('Control+y');
    await expect(cell).toHaveText('주문시각');
    await whenIdle(page);
    expect(await opfsHex(page, EXAMPLE)).toEqual(renamed);

    expect((await logSince(page, mark)).slice(1)).toEqual([
      step(mark + 2, 'undo'),
      step(mark + 3, 'redo'),
      step(mark + 4, 'undo'),
      step(mark + 5, 'redo'),
    ]);
  });

  test('AC-12: Ctrl+Z inside the cell’s input is the browser’s own undo of the typing: no log line, the model and files as they were', async ({
    page,
  }) => {
    await openOrder(page);
    await rename(page, '주문시각');
    const renamed = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);
    const revision = (await idleState(page)).revision;

    const cell = page.getByTestId('attr-row-ord_dtm-name');
    await cell.click();
    await expect(cell).toHaveJSProperty('tagName', 'INPUT');
    await expect(cell).toHaveValue('주문시각');
    await cell.press('End');
    await page.keyboard.type('표');
    await expect(cell).toHaveValue('주문시각표');
    await cell.press('Control+z');
    // The typing is undone in the input; the input stays open.
    await expect(cell).toHaveValue('주문시각');
    await expect(cell).toBeFocused();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    expect((await idleState(page)).revision).toBe(revision);
    expect(await opfsHex(page, EXAMPLE)).toEqual(renamed);

    // Enter on the text as it is now (the model's) gives no command either.
    await cell.press('Enter');
    await expect(cell).toHaveText('주문시각');
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
  });

  test('AC-12: the undo button while a cell is being edited drops that input only; the rename before it stays', async ({
    page,
  }) => {
    await openOrder(page);
    await rename(page, '주문시각');
    const renamed = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);
    const undo = page.getByTestId('undo');
    await expect(undo).toBeEnabled();

    const cell = page.getByTestId('attr-row-ord_dtm-name');
    await cell.click();
    await cell.fill('주문 시각 초안');
    await expect(cell).toHaveAttribute('data-editing', 'true');
    await undo.click();
    await expect(cell).toHaveJSProperty('tagName', 'BUTTON');
    await expect(cell).toHaveText('주문시각');
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    expect(await opfsHex(page, EXAMPLE)).toEqual(renamed);
    expect((await idleState(page)).edit).toMatchObject({
      canUndo: true,
      canRedo: false,
    });

    // The same for a draft in the entity form's text field.
    const definition = page.getByTestId('entity-field-definition');
    await definition.fill('초안 정의');
    await expect(definition).toHaveAttribute('data-editing', 'true');
    await undo.click();
    await expect(definition).not.toHaveAttribute('data-editing');
    await expect(definition).toHaveValue('고객이 한 번에 결제하는 상품 묶음.');
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    expect(await opfsHex(page, EXAMPLE)).toEqual(renamed);

    // With nothing being edited, the button undoes the rename.
    await undo.click();
    await expect(cell).toHaveText('주문일시');
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([step(mark + 1, 'undo')]);
  });
});
