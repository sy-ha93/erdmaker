import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { erdReady, idleState, whenIdle } from './support/idle';
import {
  LOGICAL_COPY,
  LOGICAL_ONLY,
  openLogicalCopy,
} from './support/logical-copy';
import { layoutDisplayIn } from './support/opfs';
import { EXAMPLE } from './support/example';

/** A new page of the same context at `hash`: the remembered folder opens there. */
async function reopenAt(page: Page, hash: string): Promise<void> {
  await page.goto('about:blank');
  await page.goto(`/${hash}`);
  await erdReady(page);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
}

/** The names radio checked now. */
const checkedNames = async (page: Page) =>
  (await page.getByTestId('names-physical').getAttribute('aria-checked')) ===
  'true'
    ? 'physical'
    : 'logical';

/** Whether the box `entity` is drawn and chosen. */
async function expectChosenBox(page: Page, entity: string): Promise<void> {
  await expect(page.getByTestId(`node-${entity}`)).toHaveAttribute(
    'data-selected',
    'true',
  );
  expect((await idleState(page)).selection).toEqual({ entity });
}

test.describe('AC-15·AC-28 주소', () => {
  test('AC-15: #/m/./table/order chooses order, draws its box and shows its seven attributes', async ({
    page,
  }) => {
    await openExample(page);
    await reopenAt(page, '#/m/./table/order');
    const state = await idleState(page);
    expect(state.activeTab).toBe('sales');
    expect(state.zoom).toBe(1);
    await expectChosenBox(page, 'order');
    await expect(
      page.getByTestId('attr-table').locator('tbody tr'),
    ).toHaveCount(7);
    expect(new URL(page.url()).hash).toBe('#/m/./area/sales/table/order');
  });

  test('AC-15: #/m/./area/catalog opens that tab', async ({ page }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await reopenAt(page, '#/m/./area/catalog');
    expect((await idleState(page)).activeTab).toBe('catalog');
    await expect(page.getByTestId('tab-area-catalog')).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  test('AC-15: #/m/./area/party/table/order chooses the ghost order in party', async ({
    page,
  }) => {
    await openExample(page);
    await reopenAt(page, '#/m/./area/party/table/order');
    expect((await idleState(page)).activeTab).toBe('party');
    await expect(page.getByTestId('ghost-order')).toHaveAttribute(
      'data-selected',
      'true',
    );
    expect((await idleState(page)).selection).toEqual({ entity: 'order' });
  });

  test('AC-28 (1): a new session at #/m/./table/product_tag turns catalog to physical names in that window only (F10 FR-12)', async ({
    page,
  }) => {
    await openExample(page);
    expect(await checkedNames(page)).toBe('logical');
    await reopenAt(page, '#/m/./table/product_tag');
    expect((await idleState(page)).activeTab).toBe('catalog');
    expect(await checkedNames(page)).toBe('physical');
    await expectChosenBox(page, 'product_tag');
    // The turn is not saved: a new page with no address shows catalog's layout, logical names.
    await whenIdle(page);
    expect(await layoutDisplayIn(page, EXAMPLE, 'layouts/catalog.json')).toBe(
      undefined,
    );
    await reopenAt(page, '');
    expect((await idleState(page)).activeTab).toBe('catalog');
    expect(await checkedNames(page)).toBe('logical');
  });

  test('AC-28 (2): in the copy with a logical-only entity, its address turns a physical tab to logical names', async ({
    page,
  }) => {
    await page.goto('/');
    await openLogicalCopy(page);
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    expect((await idleState(page)).activeTab).toBe('catalog');
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    // The segment saved catalog's names into its layout (F10 FR-12).
    expect(
      await layoutDisplayIn(page, LOGICAL_COPY, 'layouts/catalog.json'),
    ).toEqual({ names: 'physical' });
    await reopenAt(page, `#/m/./table/${LOGICAL_ONLY}`);
    expect(await checkedNames(page)).toBe('logical');
    await expectChosenBox(page, LOGICAL_ONLY);
    await whenIdle(page);
    // The address's turn was this window's: the layout's names come back.
    await reopenAt(page, '');
    expect((await idleState(page)).activeTab).toBe('catalog');
    expect(await checkedNames(page)).toBe('physical');
  });

  test('AC-28 (3): order, of both scopes, keeps the names setting in physical and in logical names', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    expect(await layoutDisplayIn(page, EXAMPLE, 'layouts/sales.json')).toEqual({
      level: 'attribute',
      names: 'physical',
    });
    await reopenAt(page, '#/m/./table/order');
    expect(await checkedNames(page)).toBe('physical');
    await expectChosenBox(page, 'order');
    await page.getByTestId('names-logical').click();
    await whenIdle(page);
    expect(await layoutDisplayIn(page, EXAMPLE, 'layouts/sales.json')).toEqual({
      level: 'attribute',
      names: 'logical',
    });
    await reopenAt(page, '#/m/./area/sales/table/order');
    expect(await checkedNames(page)).toBe('logical');
    await expectChosenBox(page, 'order');
  });
});
