import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { exampleText } from './support/example';
import { opfsHex } from './support/files';
import { erdReady, whenIdle, type PageErd } from './support/idle';
import { toNumbers, writeOpfsFiles, type ByteFiles } from './support/opfs';

/** The merge Git stopped in, settled on the screen: the files the CLI writes. */

const CLI = fileURLToPath(new URL('../../cli/dist/bin.js', import.meta.url));
const MODEL = 'models/shop';

const filesOf = (base: string): ByteFiles => {
  const files: ByteFiles = {};
  for (const name of readdirSync(base, { recursive: true }) as string[]) {
    const path = join(base, name);
    if (statSync(path).isFile()) files[name] = toNumbers(readFileSync(path));
  }
  return files;
};

const hexOf = (files: ByteFiles) =>
  Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => !path.startsWith('.git/'))
      .map(([path, bytes]) => [path, Buffer.from(bytes).toString('hex')]),
  );

/** A repository stopped in a merge, and its files once `erdmaker merge` took theirs. */
function repository(): { stopped: ByteFiles; merged: Record<string, string> } {
  const base = mkdtempSync(join(tmpdir(), 'erdmaker-stopped-'));
  const copy = mkdtempSync(join(tmpdir(), 'erdmaker-stopped-cli-'));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args],
      {
        cwd: base,
        stdio: 'pipe',
        env: {
          ...process.env,
          GIT_CONFIG_GLOBAL: '/dev/null',
          GIT_CONFIG_SYSTEM: '/dev/null',
        },
      },
    );
  const write = (path: string, text: string) => {
    const full = join(base, MODEL, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
  const change = (path: string, from: string, to: string) => {
    const text = readFileSync(join(base, MODEL, path), 'utf8');
    expect(text).toContain(from);
    write(path, text.replace(from, to));
  };
  const commit = (message: string) => {
    git('add', '.');
    git('commit', '-qm', message);
  };
  try {
    for (const [path, text] of Object.entries(exampleText())) write(path, text);
    git('init', '-q', '-b', 'main');
    commit('one');
    git('checkout', '-qb', 'side');
    change('entities/customer.yaml', 'length: 320', 'length: 200');
    change('entities/product.yaml', 'name: 상품\n', 'name: 판매 상품\n');
    commit('이메일을 줄임');
    git('checkout', '-q', 'main');
    change('entities/customer.yaml', 'length: 320', 'length: 100');
    write(
      'entities/coupon.yaml',
      'id: coupon\nname: 쿠폰\nattributes:\n  - id: no\n    name: 번호\n    type:\n      base: integer\n',
    );
    commit('쿠폰을 더함');
    expect(() => git('merge', 'side')).toThrow();
    const stopped = filesOf(base);
    cpSync(base, copy, { recursive: true });
    const run = spawnSync(process.execPath, [CLI, 'merge', copy, '--theirs'], {
      encoding: 'utf8',
    });
    expect(run.status, run.stderr).toBe(0);
    return { stopped, merged: hexOf(filesOf(copy)) };
  } finally {
    rmSync(base, { recursive: true, force: true });
    rmSync(copy, { recursive: true, force: true });
  }
}

const open = (page: Page, folder: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as { __erd: PageErd }).__erd.openOpfsFolder(name),
    folder,
  );

test('told on opening, asked once, written as the CLI writes it; .git untouched', async ({
  page,
}) => {
  const { stopped, merged } = repository();
  await page.goto('/');
  await erdReady(page);
  await writeOpfsFiles(page, 'repo', stopped);
  await open(page, 'repo');
  await whenIdle(page);
  const before = await opfsHex(page, 'repo');

  // The conflict marks leave the file unreadable: the band is the way in.
  await page.getByTestId('notice-merge-stopped-action').click();
  const dialog = page.getByTestId('dialog-stopped-merge');
  await expect(dialog.getByTestId('stopped-merge-count')).toHaveText(
    '정할 것 1 · 남은 것 1',
  );
  await expect(dialog).toContainText('쿠폰을 더함');
  await expect(dialog).toContainText('이메일을 줄임');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(await opfsHex(page, 'repo')).toEqual(before);

  await dialog
    .getByTestId('conflict-entity:customer/attribute:email/type-theirs')
    .check();
  await dialog.getByTestId('stopped-merge-write').click();
  await expect(dialog.getByTestId('stopped-merge-done')).toBeVisible();
  await dialog.getByTestId('stopped-merge-close').click();
  await expect(dialog).toHaveCount(0);
  await whenIdle(page);

  const after = await opfsHex(page, 'repo');
  const split = (files: Record<string, string>, git: boolean) =>
    Object.fromEntries(
      Object.entries(files).filter(
        ([path]) => path.startsWith('.git/') === git,
      ),
    );
  expect(split(after, false)).toEqual(merged);
  expect(split(after, true)).toEqual(split(before, true));
  await expect(page.getByTestId('issues-button')).toContainText('문제 없음');

  // Git waits for the commit: opened again, the tab says so and no band asks.
  await page.reload();
  await erdReady(page);
  await open(page, 'repo');
  await whenIdle(page);
  await expect(page.getByTestId('notice-merge-stopped')).toHaveCount(0);
  await page.getByTestId('left-tab-changes').click();
  await expect(page.getByTestId('stopped-merge')).toBeVisible();
});
