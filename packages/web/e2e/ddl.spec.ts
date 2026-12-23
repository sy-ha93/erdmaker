import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { idleState, whenIdle } from './support/idle';
import { openExample } from './support/canvas';
import { validateOpfs } from './support/validate';

/** ddl-screen: gate M2 — a DDL in, an edit, the DDL out, all on the screen. */

/** The picker answers a new folder of the OPFS: the real one cannot be pressed. */
async function pickerGives(page: Page, name: string) {
  await page.addInitScript((name) => {
    Object.assign(window, {
      showDirectoryPicker: async () =>
        (await navigator.storage.getDirectory()).getDirectoryHandle(name, {
          create: true,
        }),
    });
  }, name);
}

const SQL =
  'CREATE TABLE team (id bigint PRIMARY KEY, name varchar(40) NOT NULL);\n' +
  'CREATE TABLE member (id bigint PRIMARY KEY, team_id bigint REFERENCES team (id));\n';

test('M2: import a DDL file, edit, export', async ({ page }) => {
  await pickerGives(page, 'teams');
  await page.goto('/');
  await page.getByTestId('open-ddl').click();
  await page.getByTestId('ddl-file-input').setInputFiles({
    name: 'teams.sql',
    mimeType: 'application/sql',
    buffer: Buffer.from(SQL),
  });
  await page.getByTestId('ddl-read').click();
  await expect(page.getByTestId('ddl-counts')).toContainText('엔터티 2');
  await page.getByTestId('ddl-create').click();
  await expect(page.getByTestId('canvas')).toBeVisible();
  await whenIdle(page);
  expect((await idleState(page)).issues).toEqual({ errors: 0, warnings: 0 });

  // The edit: the entity's name, which the DDL carries as the comment.
  await page.evaluate(() => {
    location.hash = '#/m/./all/table/member';
  });
  const name = page.getByTestId('entity-field-name');
  await name.fill('팀원');
  await name.press('Enter');
  await whenIdle(page);
  expect((await validateOpfs(page, 'teams')).code).toBe(0);

  await page.getByTestId('open-ddl').click();
  await expect(page.getByTestId('ddl-text')).toHaveValue(/팀원/);
});

test("the file saved is the core's DDL byte for byte", async ({ page }) => {
  await openExample(page);
  await page.getByTestId('open-ddl').click();
  const waiting = page.waitForEvent('download');
  await page.getByTestId('ddl-download').click();
  const download = await waiting;
  expect(download.suggestedFilename()).toBe('shop.postgresql.sql');
  expect(readFileSync(await download.path(), 'utf8')).toBe(
    readFileSync(
      new URL('../../core/src/ddl/golden/shop.postgresql.sql', import.meta.url),
      'utf8',
    ),
  );
});

test('at 1024×600 the dialog stays inside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await openExample(page);
  await page.getByTestId('open-ddl').click();
  const box = (await page.getByTestId('dialog-ddl').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(600);
});
