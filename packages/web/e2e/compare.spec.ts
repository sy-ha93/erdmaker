import { execFileSync, spawnSync } from 'node:child_process';
import {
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
import { idleView, openExample } from './support/canvas';
import { exampleText, openOpfsText } from './support/example';
import { opfsHex } from './support/files';
import { erdReady, whenIdle, type PageErd } from './support/idle';
import { toNumbers, writeOpfsFiles, type ByteFiles } from './support/opfs';
import { validateOpfs } from './support/validate';

/** F14: a version compared on the canvas, and the changesets an AI left. */

const CLI = fileURLToPath(new URL('../../cli/dist/bin.js', import.meta.url));

/** A repository whose `main` has the example, and whose folder changed since. */
function repository(): { files: ByteFiles; summary: string } {
  const base = mkdtempSync(join(tmpdir(), 'erdmaker-compare-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, {
      cwd: base,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
      },
    });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), text);
  };
  try {
    const example = exampleText();
    for (const [path, text] of Object.entries(example)) {
      write(`models/shop/${path}`, text);
    }
    git('init', '-q', '-b', 'main');
    git('add', '.');
    git(
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      'commit',
      '-qm',
      'one',
    );
    git('gc', '-q');
    git('checkout', '-q', '-b', 'work');
    write(
      'models/shop/entities/customer.yaml',
      example['entities/customer.yaml'].replace('length: 320', 'length: 100'),
    );
    write(
      'models/shop/entities/coupon.yaml',
      'id: coupon\nname: 쿠폰\nattributes:\n  - id: no\n    name: 번호\n    type:\n      base: integer\n',
    );
    rmSync(join(base, 'models/shop/entities/product_tag.yaml'));
    for (const path of ['subject-areas/catalog.yaml', 'layouts/catalog.json']) {
      const lines = example[path].split('\n');
      const left = lines.filter((line) => !line.includes('product_tag'));
      expect(left).toHaveLength(lines.length - 1);
      write(`models/shop/${path}`, left.join('\n'));
    }
    for (const name of readdirSync(join(base, 'models/shop/relationships'))) {
      const path = join(base, 'models/shop/relationships', name);
      if (readFileSync(path, 'utf8').includes('product_tag')) rmSync(path);
    }
    const run = spawnSync(process.execPath, [CLI, 'diff', 'main', base], {
      encoding: 'utf8',
    });
    const files: ByteFiles = {};
    for (const name of readdirSync(base, { recursive: true }) as string[]) {
      const path = join(base, name);
      if (statSync(path).isFile()) files[name] = toNumbers(readFileSync(path));
    }
    return { files, summary: run.stdout };
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const open = (page: Page, folder: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as { __erd: PageErd }).__erd.openOpfsFolder(name),
    folder,
  );

test('main compared: what the CLI says, marked on the canvas, no file changed', async ({
  page,
}) => {
  const { files, summary } = repository();
  await page.goto('/');
  await erdReady(page);
  await writeOpfsFiles(page, 'repo', files);
  await open(page, 'repo');
  await whenIdle(page);
  const before = await opfsHex(page, 'repo');

  await page.getByTestId('left-tab-changes').click();
  await expect(page.getByTestId('branch-name')).toHaveText('work');
  await expect(page.getByTestId('version-select')).toHaveValue(
    'refs/heads/main',
  );
  await page.getByTestId('compare-start').click();
  await expect(page.getByTestId('compare-band')).toContainText('main');

  // The same objects as `erdmaker diff main`, in the same order.
  const said = summary
    .split('\n')
    .filter((line) => /^[+~-] /.test(line))
    .map((line) =>
      line
        .replace('subject area', 'subject-area')
        .replace('subtype cluster', 'subtype')
        .split(' ')
        .slice(1, 3)
        .join('-'),
    );
  expect(said.length).toBeGreaterThan(4);
  const shown = await page
    .getByTestId('change-list')
    .locator('.change-row')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-testid')!.slice(7)),
    );
  expect(shown).toEqual(said);

  await page.getByTestId('tree-all').waitFor({ state: 'detached' });
  await page.getByTestId('change-entity-coupon').click();
  await expect(page.getByTestId('node-coupon-change')).toHaveText('+ 추가');
  await page.getByTestId('change-entity-customer').click();
  await expect(page.getByTestId('node-customer-attr-email')).toHaveAttribute(
    'data-change',
    'modified',
  );
  await page.getByTestId('names-physical').click();
  await page.getByTestId('change-entity-product_tag').click();
  await expect(page.getByTestId('node-product_tag-change')).toHaveText(
    '− 삭제',
  );
  expect(
    (await idleView(page)).nodes.some(({ id }) => id === 'product_tag'),
  ).toBe(true);
  // Read only while comparing.
  await expect(page.getByTestId('undo')).toBeDisabled();

  await page.getByTestId('compare-alter').click();
  await expect(page.getByTestId('alter-text')).toHaveValue(/varchar\(100\)/);
  await expect(page.getByTestId('alter-text')).toHaveValue(
    /^-- DROP TABLE "PRODUCT_TAG";$/m,
  );
  await expect(page.getByTestId('alter-warnings')).toContainText('줄어듭니다');
  await page.getByTestId('alter-close').click();

  await page.getByTestId('compare-end').click();
  await expect(page.getByTestId('compare-band')).toHaveCount(0);
  expect(
    (await idleView(page)).nodes.some(({ id }) => id === 'product_tag'),
  ).toBe(false);
  expect(await opfsHex(page, 'repo')).toEqual(before);
});

test('the example has no repository: the tab says what to open', async ({
  page,
}) => {
  await openExample(page);
  await page.getByTestId('left-tab-changes').click();
  await expect(page.getByTestId('no-versions')).toContainText('.git');
});

test('a changeset left while the page is open appears; accepted, it is in the files', async ({
  page,
}) => {
  await page.goto('/');
  await openOpfsText(page, 'model', exampleText());
  await whenIdle(page);
  const changeset = (id: string, name: string) =>
    JSON.stringify({
      version: 1,
      model: 'shop',
      title: `${name} 추가`,
      createdAt: '2026-12-24T00:00:00Z',
      commands: [{ type: 'entity.create', id, name }],
    });
  const folder = '.erdmaker/changesets';
  await writeOpfsFiles(page, 'model', {
    [`${folder}/a.json`]: toNumbers(changeset('coupon', '쿠폰')),
    [`${folder}/b.json`]: toNumbers(changeset('event', '행사')),
  });
  await expect(page.getByTestId('changesets-count')).toHaveText('2');
  await page.getByTestId('left-tab-changes').click();
  await page.getByTestId('changeset-a-preview').click();
  await expect(page.getByTestId('compare-summary')).toHaveText(
    '엔터티 1개 추가',
  );
  await page.getByTestId('changeset-a-accept').click();
  await expect(page.getByTestId('changeset-a')).toHaveCount(0);
  await page.getByTestId('changeset-b-reject').click();
  await page.getByTestId('changeset-b-reject-yes').click();
  await expect(page.getByTestId('no-changesets')).toBeVisible();
  await whenIdle(page);
  const files = Object.keys(await opfsHex(page, 'model'));
  expect(files).toContain('entities/coupon.yaml');
  expect(files).not.toContain('entities/event.yaml');
  expect(files.filter((path) => path.startsWith(folder))).toEqual([]);
  expect((await validateOpfs(page, 'model')).code).toBe(0);
});
