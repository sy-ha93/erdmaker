import { expect, test } from '@playwright/test';
import { erdReady, idleState } from './support/idle';

test.describe('AC-09 다시 열기', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await erdReady(page);
    await page.getByTestId('open-example').click();
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await page.getByTestId('tree-area-sales').click();
    await idleState(page);
  });

  test('AC-09: a new page with no address opens the remembered folder, model and tab without asking', async ({
    page,
  }) => {
    await page.goto('about:blank');
    await page.goto('/');
    await erdReady(page);
    const state = await idleState(page);
    expect(state).toMatchObject({
      status: 'ready',
      folder: { kind: 'opfs', name: 'example-shop' },
      model: '',
      activeTab: 'sales',
    });
    await expect(page.getByTestId('screen-start')).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe('#/m/./area/sales');
  });

  test('AC-09: a new page with an address opens the remembered folder at that address', async ({
    page,
  }) => {
    await page.goto('about:blank');
    await page.goto('/#/m/./area/party/table/customer');
    await erdReady(page);
    const state = await idleState(page);
    expect(state).toMatchObject({
      status: 'ready',
      folder: { kind: 'opfs', name: 'example-shop' },
      activeTab: 'party',
      selection: { entity: 'customer' },
    });
    expect(new URL(page.url()).hash).toBe('#/m/./area/party/table/customer');
  });
});
