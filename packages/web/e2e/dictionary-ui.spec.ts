import { expect, test } from '@playwright/test';
import { openExample } from './support/canvas';
import { whenIdle } from './support/idle';
import { validateOpfs } from './support/validate';

/** F13: the dictionary on the screen. */

test('a term typed as a name fills the physical name and the domain', async ({
  page,
}) => {
  await openExample(page);
  await page.evaluate(() => {
    location.hash = '#/m/./all/table/product';
  });
  const add = page.getByTestId('attr-add');
  await add.fill('고객번호');
  await add.press('Enter');
  await whenIdle(page);
  const made = await page.evaluate(() => {
    const model = (
      window as unknown as {
        __erd: {
          model(): {
            entities: {
              data: { id: string; attributes: Record<string, unknown>[] };
            }[];
          };
        };
      }
    ).__erd.model();
    return model.entities
      .find(({ data }) => data.id === 'product')!
      .data.attributes.at(-1);
  });
  expect(made).toMatchObject({
    name: '고객번호',
    term: 'cust_no',
    domain: 'number',
    physical: { name: 'CUST_NO' },
  });
  expect((await validateOpfs(page, 'example-shop')).code).toBe(0);
});

test('a missing word: marked, added from the check, gone', async ({ page }) => {
  await openExample(page);
  await page.getByTestId('tree-all').click();
  await expect(page.getByTestId('node-order-naming')).toHaveCount(0);
  await page.getByTestId('left-tab-dictionary').click();
  await expect(page.getByTestId('node-address-naming')).toBeVisible();
  const before = await page.getByTestId('node-address-naming').textContent();

  await page.getByTestId('naming-row-0-fix-0').click();
  await expect(page.getByTestId('dictionary-new-name')).toHaveValue('주소');
  await page.getByTestId('dictionary-new-abbreviation').fill('ADDR');
  await page.getByTestId('dictionary-create').click();
  await expect(page.getByTestId('dictionary-field-abbreviation')).toHaveValue(
    'ADDR',
  );
  await whenIdle(page);
  await expect(page.getByTestId('naming-list')).not.toContainText(
    '없는 단어: "주소"',
  );
  await page.getByTestId('dictionary-close').click();
  await expect(page.getByTestId('node-address-naming')).not.toHaveText(before!);
  expect((await validateOpfs(page, 'example-shop')).code).toBe(0);

  // The search of the top bar goes back to the model's tab.
  await page.keyboard.press('Control+k');
  await expect(page.getByTestId('search-input')).toBeFocused();
});
