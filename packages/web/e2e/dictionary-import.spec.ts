import { expect, test } from '@playwright/test';
import { openExample } from './support/canvas';
import { whenIdle } from './support/idle';
import { validateOpfs } from './support/validate';

/** The dictionary to a workbook and back (`docs/specs/dictionary-import.md`). */

test('received as a workbook and given back it is the same; a CSV adds to the file, which validates', async ({
  page,
}, info) => {
  await openExample(page);
  await page.getByTestId('left-tab-dictionary').click();
  await page.getByTestId('dictionary-import').click();

  const waiting = page.waitForEvent('download');
  await page.getByTestId('dictionary-export').click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('shop-dictionary.xlsx');
  const path = info.outputPath('shop-dictionary.xlsx');
  await download.saveAs(path);
  await page.getByTestId('import-input').setInputFiles(path);
  await expect(page.getByTestId('import-counts')).toHaveText(
    '추가 0 · 고침 0 · 같음 17 · 건너뜀 0 · 오류 0',
  );
  await expect(page.getByTestId('import-apply')).toBeDisabled();
  await page.screenshot({ path: info.outputPath('import.png') });

  await page.getByTestId('import-input').setInputFiles({
    name: 'words.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('단어명,약어\n상품,PRD\n고객,CUST\n'),
  });
  await page.getByTestId('import-apply').click();
  await expect(page.getByTestId('dialog-dictionary')).toHaveCount(0);
  await expect(page.getByTestId('dictionary-row-prd')).toContainText('상품');
  await whenIdle(page);
  const { code } = await validateOpfs(page, 'example-shop');
  expect(code).toBe(0);
});
