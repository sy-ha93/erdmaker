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

test('U-01·U-03·U-05: the type, default and index changed on the screen reach the DDL', async ({
  page,
}) => {
  await pickerGives(page, 'billing');
  await page.goto('/');
  await page.getByTestId('open-ddl').click();
  await page
    .getByTestId('ddl-input')
    .fill(
      'CREATE TABLE billing.invoice (id bigint PRIMARY KEY, email varchar(255) COLLATE "C");',
    );
  await page.getByTestId('ddl-read').click();
  await page.getByTestId('ddl-create').click();
  await whenIdle(page);
  await page.evaluate(() => {
    location.hash = '#/m/./all/table/invoice';
  });
  await page.getByTestId('attr-row-email-type').click();
  await page.getByTestId('attr-row-email-type').fill('varchar(320)');
  await page.getByTestId('attr-row-email-type').press('Enter');
  await expect(page.getByTestId('toast')).toContainText('COLLATE');
  await page.getByTestId('attr-row-email').click();
  await page.getByTestId('attr-field-default').fill('none');
  await page.getByTestId('attr-field-default').press('Enter');
  await page.getByTestId('key-add').click();
  await page.getByTestId('key-column-email').click();
  await page.getByTestId('key-physical-name').fill('ix_invoice_email');
  await page.getByTestId('key-save').click();
  await expect(page.getByTestId('key-form')).toHaveCount(0);
  await whenIdle(page);
  expect((await validateOpfs(page, 'billing')).code).toBe(0);

  await page.getByTestId('open-ddl').click();
  const ddl = page.getByTestId('ddl-text');
  await expect(ddl).toHaveValue(/"email" varchar\(320\) DEFAULT 'none'/);
  await expect(ddl).toHaveValue(/CREATE INDEX "ix_invoice_email"/);
  await expect(page.getByTestId('ddl-prerequisites')).toContainText(
    'CREATE SCHEMA IF NOT EXISTS "billing"',
  );
});

test('U-02·U-08: a new model, its first subject area and entity', async ({
  page,
}) => {
  await pickerGives(page, 'school');
  await page.goto('/');
  await page.getByTestId('new-model').click();
  await page.getByTestId('new-model-name').fill('학사 관리');
  await page.getByTestId('new-model-create').click();
  await expect(page.getByTestId('tree')).toBeVisible();
  await whenIdle(page);
  await page.getByTestId('areas-manage').click();
  await page.getByTestId('area-new-name').fill('수강');
  await page.getByTestId('area-add').click();
  await expect(page.getByTestId('area-list')).toContainText('0');
  await page.getByTestId('areas-close').click();
  await page.getByTestId('add-entity').click();
  await page.getByTestId('new-entity-name').fill('학생');
  await page.getByTestId('new-entity-create').click();
  await whenIdle(page);
  const entities = await page.evaluate(
    () =>
      (
        window as unknown as {
          __erd: {
            model(): { subjectAreas: { data: { entities: unknown[] } }[] };
          };
        }
      ).__erd.model().subjectAreas[0]!.data.entities,
  );
  expect(entities).toHaveLength(1);
  expect((await validateOpfs(page, 'school')).code).toBe(0);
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

test('F15: the workbook saved is a zip with the sheets, and a DBML goes round', async ({
  page,
}) => {
  await pickerGives(page, 'again');
  await openExample(page);
  await page.getByTestId('open-ddl').click();
  const save = async () => {
    const waiting = page.waitForEvent('download');
    await page.getByTestId('ddl-download').click();
    const download = await waiting;
    return {
      name: download.suggestedFilename(),
      bytes: readFileSync(await download.path()),
    };
  };
  await page.getByTestId('ddl-format-excel').click();
  const book = await save();
  expect(book.name).toBe('shop.xlsx');
  expect(book.bytes.subarray(0, 2).toString()).toBe('PK');

  await page.getByTestId('ddl-format-ddl').click();
  const ddl = await page.getByTestId('ddl-text').inputValue();
  await page.getByTestId('ddl-format-dbml').click();
  const dbml = await save();
  expect(dbml.name).toBe('shop.dbml');
  await page.getByTestId('ddl-mode-import').click();
  await page.getByTestId('ddl-file-input').setInputFiles({
    name: dbml.name,
    mimeType: 'text/plain',
    buffer: dbml.bytes,
  });
  await expect(page.getByTestId('ddl-format-dbml')).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByTestId('ddl-read').click();
  await page.getByTestId('ddl-create').click();
  await expect(page.getByTestId('dialog-ddl')).toHaveCount(0);
  await whenIdle(page);
  await page.getByTestId('open-ddl').click();
  await expect(page.getByTestId('ddl-text')).toHaveValue(ddl);
});
