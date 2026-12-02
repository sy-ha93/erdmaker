import { expect, test } from '@playwright/test';
import { erdReady, idleState } from './support/idle';

test.describe('AC-03 트리', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await erdReady(page);
    await page.getByTestId('open-example').click();
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
  });

  test('AC-03: the example tree is 기준 정보 (상품, 고객), then 거래 (주문)', async ({
    page,
  }) => {
    const rows = page.getByTestId('tree').locator('[data-testid^="tree-"]');
    const ids = await rows.evaluateAll((elements) =>
      elements
        .map((e) => e.getAttribute('data-testid'))
        .filter((id) => id !== null && !id.endsWith('-count')),
    );
    expect(ids).toEqual([
      'tree-all',
      'tree-group-master',
      'tree-area-catalog',
      'tree-area-party',
      'tree-group-trade',
      'tree-area-sales',
    ]);
    await expect(page.getByTestId('tree-group-master')).toContainText(
      '기준 정보',
    );
    await expect(page.getByTestId('tree-area-catalog')).toContainText('상품');
    await expect(page.getByTestId('tree-area-party')).toContainText('고객');
    await expect(page.getByTestId('tree-group-trade')).toContainText('거래');
    await expect(page.getByTestId('tree-area-sales')).toContainText('주문');
    await expect(page.getByTestId('tree-all')).toContainText('10');
  });

  test('AC-03: clicking an area opens one tab; clicking it again adds none', async ({
    page,
  }) => {
    await page.getByTestId('tree-area-sales').click();
    let state = await idleState(page);
    expect(state.tabs).toEqual(['catalog', 'sales']);
    expect(state.activeTab).toBe('sales');
    await page.getByTestId('tree-area-party').click();
    await page.getByTestId('tree-area-sales').click();
    state = await idleState(page);
    expect(state.tabs).toEqual(['catalog', 'sales', 'party']);
    expect(state.activeTab).toBe('sales');
    await expect(page.getByTestId('tree-area-sales')).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
