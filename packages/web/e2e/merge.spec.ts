import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { openExample } from './support/canvas';
import { whenIdle } from './support/idle';
import { validateOpfs } from './support/validate';

/** ddl-merge: a changed database goes into the open model, on the screen and in the files. */

const golden = readFileSync(
  new URL('../../core/src/ddl/golden/shop.postgresql.sql', import.meta.url),
  'utf8',
);

test('a changed DDL is compared, a rename answered, and what is chosen written', async ({
  page,
}, info) => {
  await openExample(page);
  const sql = `${golden
    .replaceAll('"TAG_NM"', '"TAG_TITLE"')
    .replace('"TAG_TITLE" varchar(100)', '"TAG_TITLE" varchar(200)')}
CREATE TABLE "COUPON" ("COUPON_NO" bigint NOT NULL, "TAG_NO" bigint, CONSTRAINT "COUPON_pk" PRIMARY KEY ("COUPON_NO"));
ALTER TABLE "COUPON" ADD CONSTRAINT "COUPON_fk" FOREIGN KEY ("TAG_NO") REFERENCES "TAG" ("TAG_NO");`;
  await page.getByTestId('open-ddl').click();
  await page.getByTestId('ddl-mode-merge').click();
  await page.getByTestId('ddl-file-input').setInputFiles({
    name: 'now.sql',
    mimeType: 'application/sql',
    buffer: Buffer.from(sql),
  });
  await page.getByTestId('merge-compare').click();
  await expect(page.getByTestId('merge-list')).toContainText('TAG_TITLE');
  await page.screenshot({ path: info.outputPath('merge.png') });
  await expect(page.getByTestId('merge-renames')).toContainText(
    'TAG_NM → TAG_TITLE',
  );
  await page.getByTestId('merge-rename-0').click();
  const apply = page.getByTestId('merge-apply');
  await apply.click();
  await expect(page.getByTestId('dialog-ddl')).toBeHidden();
  await whenIdle(page);
  expect((await validateOpfs(page, 'example-shop')).code).toBe(0);
  await expect(page.getByTestId('left-panel')).toContainText('COUPON');

  // Compared again, what was taken no longer differs.
  await page.getByTestId('open-ddl').click();
  await page.getByTestId('ddl-mode-merge').click();
  await page.getByTestId('ddl-dialect-postgresql').click();
  await page.getByTestId('ddl-input').fill(sql);
  await page.getByTestId('merge-compare').click();
  await expect(page.getByTestId('merge-counts')).toContainText('같습니다');
});
