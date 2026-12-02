import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { dropPaths } from './support/drop';
import { erdReady, idleState } from './support/idle';

const EXAMPLE = fileURLToPath(
  new URL('../../../format/v0/examples/shop/', import.meta.url),
);

let temp: string;
test.beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'erdmaker-drop-'));
});
test.afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

test.describe('AC-08 끌어놓기', () => {
  test('AC-08: a dropped copy of the example opens as a picked folder', async ({
    page,
  }) => {
    const folder = join(temp, 'shop');
    cpSync(EXAMPLE, folder, { recursive: true });
    await page.goto('/');
    await erdReady(page);
    await expect(page.getByTestId('screen-start')).toBeVisible();
    await dropPaths(page, [folder]);
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    const state = await idleState(page);
    expect(state.folder).toEqual({ kind: 'picked', name: 'shop' });
    expect(state.model).toBe('');
    expect(state.models).toEqual([{ dir: '', name: '쇼핑몰' }]);
  });

  test('AC-08: dropping only a file opens nothing and asks for a folder', async ({
    page,
  }) => {
    const file = join(temp, 'model.yaml');
    writeFileSync(file, 'id: shop\n');
    await page.goto('/');
    await erdReady(page);
    await dropPaths(page, [file]);
    await expect(page.getByText('폴더를 놓아 주세요')).toBeVisible();
    const state = await idleState(page);
    expect(state.status).toBe('start');
    expect(state.folder).toBeNull();
    await expect(page.getByTestId('screen-start')).toBeVisible();
  });
});
