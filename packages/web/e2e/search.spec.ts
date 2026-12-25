import { expect, test, type Page } from '@playwright/test';
import { bigModel } from './support/big';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE, openOpfsText } from './support/example';
import { erdReady, idleState, whenIdle } from './support/idle';
import {
  LOGICAL_COPY,
  LOGICAL_ONLY,
  openLogicalCopy,
} from './support/logical-copy';
import { layoutDisplayIn } from './support/opfs';

/** The `data-testid`s of the search's rows, in order. */
const resultIds = (page: Page) =>
  page
    .getByTestId('search-results')
    .locator('[data-testid^="search-result-"]')
    .evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('data-testid')),
    );

const checkedNames = async (page: Page) =>
  (await page.getByTestId('names-physical').getAttribute('aria-checked')) ===
  'true'
    ? 'physical'
    : 'logical';

/** After choosing `entity`: its box drawn and chosen, the names radio as `names`. */
async function expectRevealed(
  page: Page,
  entity: string,
  tab: string,
  names: 'logical' | 'physical',
): Promise<void> {
  await whenIdle(page);
  const state = await idleState(page);
  expect(state.selection).toEqual({ entity });
  expect(state.activeTab).toBe(tab);
  expect(await checkedNames(page)).toBe(names);
  await expect(page.getByTestId(`node-${entity}`)).toHaveAttribute(
    'data-selected',
    'true',
  );
}

/** A new page with no address: the remembered folder and tab; the names are the layout's (F10 FR-12). */
async function reopen(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.goto('/');
  await erdReady(page);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
}

async function searchFor(page: Page, text: string): Promise<void> {
  await page.getByTestId('search-input').fill(text);
  await whenIdle(page);
}

/** The copy with a logical-only entity, catalog turned to physical names in its file. */
async function physicalCopy(page: Page): Promise<void> {
  await page.goto('/');
  await openLogicalCopy(page);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
  await page.getByTestId('names-physical').click();
  await page.getByTestId('save-display').click();
  await whenIdle(page);
  expect(
    await layoutDisplayIn(page, LOGICAL_COPY, 'layouts/catalog.json'),
  ).toEqual({ names: 'physical' });
}

test.describe('AC-21·AC-28 검색과 목록', () => {
  test('AC-21: 주문 lists entities first, then attributes, in FR-11’s order', async ({
    page,
  }) => {
    await openExample(page);
    await searchFor(page, '주문');
    expect(await resultIds(page)).toEqual([
      'search-result-entity-order',
      'search-result-entity-order_item',
      'search-result-attribute-order.ord_no',
      'search-result-attribute-order_item.ord_no',
      'search-result-attribute-order.ord_dtm',
      'search-result-attribute-order.total_amt',
    ]);
    await expect(page.getByTestId('search-more')).toHaveCount(0);
  });

  test('AC-21: in the 363-table model a common word gives 50 rows and "외 <n>건"', async ({
    page,
  }) => {
    await page.goto('/#/m/./all');
    await openOpfsText(page, 'big', bigModel());
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await searchFor(page, 'ord');
    expect(await resultIds(page)).toHaveLength(50);
    // Every entity and attribute whose names or ID hold "ord", counted apart.
    const total = await page.evaluate(() => {
      type Named = { id: string; name: string; physical?: { name?: string } };
      const holds = (item: Named) =>
        [item.id, item.name, item.physical?.name ?? ''].some((text) =>
          text.normalize('NFC').toLowerCase().includes('ord'),
        );
      const model = (
        window as unknown as {
          __erd: {
            model(): {
              entities: { data: Named & { attributes: Named[] } }[];
            };
          };
        }
      ).__erd.model();
      return model.entities.reduce(
        (sum, { data }) =>
          sum + (holds(data) ? 1 : 0) + data.attributes.filter(holds).length,
        0,
      );
    });
    expect(total).toBeGreaterThan(50);
    await expect(page.getByTestId('search-more')).toHaveText(
      `외 ${total - 50}건`,
    );
  });

  test('AC-21: an attribute result chooses its entity and highlights its row in the table', async ({
    page,
  }) => {
    await openExample(page);
    await searchFor(page, '주문일시');
    await page.getByTestId('search-result-attribute-order.ord_dtm').click();
    await whenIdle(page);
    expect((await idleState(page)).selection).toEqual({
      entity: 'order',
      attribute: 'ord_dtm',
    });
    await expect(page.getByTestId('attr-row-ord_dtm')).toHaveAttribute(
      'data-highlighted',
      'true',
    );
    await expect(page.getByTestId('attr-row-ord_no')).toHaveAttribute(
      'data-highlighted',
      'false',
    );
  });

  test('AC-28 (1): the list row of product_tag in logical names turns catalog physical, in this browser only', async ({
    page,
  }) => {
    await openExample(page);
    expect(await checkedNames(page)).toBe('logical');
    await page.getByTestId('entity-row-product_tag').click();
    await expectRevealed(page, 'product_tag', 'catalog', 'physical');
    await whenIdle(page);
    expect(await layoutDisplayIn(page, EXAMPLE, 'layouts/catalog.json')).toBe(
      undefined,
    );
    await reopen(page);
    expect((await idleState(page)).activeTab).toBe('catalog');
    expect(await checkedNames(page)).toBe('physical');
  });

  test('AC-28 (2): the search result of product_tag in logical names does the same', async ({
    page,
  }) => {
    await openExample(page);
    await searchFor(page, 'product_tag');
    await page.getByTestId('search-result-entity-product_tag').click();
    await expectRevealed(page, 'product_tag', 'catalog', 'physical');
    await whenIdle(page);
    await reopen(page);
    expect(await checkedNames(page)).toBe('physical');
  });

  test('AC-28 (3): in the copy, the list row of the logical-only entity turns a physical tab logical, in this browser only', async ({
    page,
  }) => {
    await physicalCopy(page);
    await page.getByTestId(`entity-row-${LOGICAL_ONLY}`).click();
    await expectRevealed(page, LOGICAL_ONLY, 'catalog', 'logical');
    await whenIdle(page);
    // The file still says physical; this browser opens the tab as it was left.
    expect(
      await layoutDisplayIn(page, LOGICAL_COPY, 'layouts/catalog.json'),
    ).toEqual({ names: 'physical' });
    await reopen(page);
    expect(await checkedNames(page)).toBe('logical');
  });

  test('AC-28 (4): in the copy, its search result does the same', async ({
    page,
  }) => {
    await physicalCopy(page);
    await searchFor(page, '관심상품');
    await page.getByTestId(`search-result-entity-${LOGICAL_ONLY}`).click();
    await expectRevealed(page, LOGICAL_ONLY, 'catalog', 'logical');
    await whenIdle(page);
    // The file still says physical; this browser opens the tab as it was left.
    expect(
      await layoutDisplayIn(page, LOGICAL_COPY, 'layouts/catalog.json'),
    ).toEqual({ names: 'physical' });
    await reopen(page);
    expect(await checkedNames(page)).toBe('logical');
  });

  test('AC-28 (5): order, of both scopes, keeps the names setting through the list and the search', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await page.getByTestId('names-physical').click();
    await whenIdle(page);
    await page.getByTestId('entity-row-order').click();
    await expectRevealed(page, 'order', 'sales', 'physical');
    await page.getByTestId('names-logical').click();
    await whenIdle(page);
    await searchFor(page, '주문');
    await page.getByTestId('search-result-entity-order').click();
    await expectRevealed(page, 'order', 'sales', 'logical');
    await whenIdle(page);
    await reopen(page);
    expect((await idleState(page)).activeTab).toBe('sales');
    expect(await checkedNames(page)).toBe('logical');
  });
});
