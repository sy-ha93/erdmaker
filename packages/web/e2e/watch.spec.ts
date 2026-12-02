import {
  mkdtemp,
  cp,
  rm,
  writeFile,
  mkdir,
  readFile,
  unlink,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { dropPaths } from './support/drop';
import { exampleText } from './support/example';
import { erdReady, idleState, whenIdle } from './support/idle';
import { removeOpfsFolder, toNumbers, writeOpfsFiles } from './support/opfs';
import { changeLimit, expectWithinLimit } from './support/poll';

const EXAMPLE = 'example-shop';

type ErdWindow = {
  __erd: {
    state(): { revision: number; reloads: number; [key: string]: unknown };
  };
};

const revision = () => (window as unknown as ErdWindow).__erd.state().revision;
const reloads = () => (window as unknown as ErdWindow).__erd.state().reloads;
const status = () =>
  (window as unknown as ErdWindow).__erd.state().status as string;
const notices = () =>
  (window as unknown as ErdWindow).__erd.state().notices as string[];

/**
 * Polls the entity list's row of `id` until its text is `text` (`null`: no
 * such row), within FR-07's limit for the way the page watches.
 */
async function expectRow(
  page: Page,
  id: string,
  text: string | null,
): Promise<void> {
  const timeout = await changeLimit(page);
  await expect
    .poll(
      () =>
        page.evaluate(
          (id) =>
            document.querySelector(`[data-testid="entity-row-${id}"]`)
              ?.textContent ?? null,
          id,
        ),
      { timeout, intervals: [100] },
    )
    .toBe(text);
}

/** What should stay through an outside change (AC-11): tabs, choice and viewport. */
async function kept(page: Page) {
  const state = await idleState(page);
  return {
    tabs: state.tabs,
    activeTab: state.activeTab,
    selection: state.selection,
    viewport: await page.locator('.react-flow__viewport').getAttribute('style'),
  };
}

/** Counts the page's navigations from now on (AC-11: none). */
function countNavigations(page: Page): () => number {
  let count = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) count += 1;
  });
  return () => count;
}

/** The example open with sales shown and order chosen, ready to be changed. */
async function openForChange(page: Page): Promise<void> {
  await openExample(page);
  await openArea(page, 'sales');
  await page.getByTestId('entity-row-order').click();
  await whenIdle(page);
}

/** Writes one text file into the open example in OPFS, as an outside editor would. */
const writeOpfs = (page: Page, path: string, text: string) =>
  writeOpfsFiles(page, EXAMPLE, { [path]: toNumbers(text) });

const removeOpfs = (page: Page, path: string) =>
  page.evaluate(
    async ({ folder, path }) => {
      let dir = await (
        await navigator.storage.getDirectory()
      ).getDirectoryHandle(folder);
      const names = path.split('/');
      for (const name of names.slice(0, -1)) {
        dir = await dir.getDirectoryHandle(name);
      }
      await dir.removeEntry(names[names.length - 1]);
    },
    { folder: EXAMPLE, path },
  );

const HIDDEN = (name: string) =>
  [
    'id: hidden',
    `name: ${name}`,
    'attributes:',
    '  - id: hidden_no',
    '    name: 숨은번호',
    '    domain: number',
    '',
  ].join('\n');

const NEW_ENTITY = (id: string, name: string) =>
  [
    `id: ${id}`,
    `name: ${name}`,
    'attributes:',
    `  - id: ${id}_no`,
    '    name: 번호',
    '    domain: number',
    '',
  ].join('\n');

/**
 * The four changes of AC-11 (가)~(라), each seen within FR-07's limit as a
 * new revision and in the entity list. `write`/`remove` change the folder.
 */
async function fourChanges(
  page: Page,
  write: (path: string, text: string) => Promise<void>,
  remove: (path: string) => Promise<void>,
  tagText: string,
): Promise<void> {
  let at = await page.evaluate(revision);
  const next = async () => {
    at += 1;
    await expectWithinLimit(page, revision, at);
  };
  // (가) an entity file's name changed.
  await write(
    'entities/tag.yaml',
    tagText.replace('name: 태그\n', 'name: 꼬리표\n'),
  );
  await next();
  await expectRow(page, 'tag', '꼬리표TAG');
  // (나) an entity file added.
  await write('entities/gift.yaml', NEW_ENTITY('gift', '선물'));
  await next();
  await expectRow(page, 'gift', '선물gift');
  // (다) a file made in a new folder.
  await write('entities/more/wrap.yaml', NEW_ENTITY('wrap', '포장'));
  await next();
  await expectRow(page, 'wrap', '포장wrap');
  // (라) a dot file added, changed and removed.
  await write('entities/.hidden.yaml', HIDDEN('숨김'));
  await next();
  await expectRow(page, 'hidden', '숨김hidden');
  await write('entities/.hidden.yaml', HIDDEN('숨김2'));
  await next();
  await expectRow(page, 'hidden', '숨김2hidden');
  await remove('entities/.hidden.yaml');
  await next();
  await expectRow(page, 'hidden', null);
}

const exampleDir = fileURLToPath(
  new URL('../../../format/v0/examples/shop/', import.meta.url),
);

test.describe('AC-11·AC-24 밖에서 고치기', () => {
  test('AC-11: OPFS changes (가)~(라) show within 3 s with no navigation; tabs, choice and viewport stay', async ({
    page,
  }) => {
    await openForChange(page);
    expect((await idleState(page)).watch).toBe('observer');
    const before = await kept(page);
    const navigations = countNavigations(page);
    const tag = exampleText()['entities/tag.yaml'];
    await fourChanges(
      page,
      (path, text) => writeOpfs(page, path, text),
      (path) => removeOpfs(page, path),
      tag,
    );
    expect(navigations()).toBe(0);
    expect(await kept(page)).toEqual(before);
  });

  test('AC-11: a dropped real folder changed by Node shows (가)~(라) within the limit', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'erdmaker-watch-'));
    try {
      const copy = join(dir, 'shop');
      await cp(exampleDir, copy, { recursive: true });
      await page.goto('/');
      await erdReady(page);
      await dropPaths(page, [copy]);
      await expect
        .poll(async () => (await idleState(page)).status)
        .toBe('ready');
      expect((await idleState(page)).folder).toEqual({
        kind: 'picked',
        name: 'shop',
      });
      const navigations = countNavigations(page);
      await fourChanges(
        page,
        async (path, text) => {
          await mkdir(join(copy, path, '..'), { recursive: true });
          await writeFile(join(copy, path), text);
        },
        (path) => unlink(join(copy, path)),
        await readFile(join(copy, 'entities/tag.yaml'), 'utf8'),
      );
      expect(navigations()).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('AC-11: changes under .erdmaker/, .git/ and node_modules/ read nothing again', async ({
    page,
  }) => {
    await openForChange(page);
    const before = await page.evaluate(reloads);
    for (const path of [
      '.erdmaker/changesets/x.json',
      '.git/HEAD',
      'node_modules/x/index.js',
      'entities/.git/x.yaml',
    ]) {
      await writeOpfs(page, path, 'x\n');
    }
    // Longer than a watch record, the 300 ms gathering and a read together.
    await page.waitForTimeout(1_500);
    await whenIdle(page);
    expect(await page.evaluate(reloads)).toBe(before);
  });

  test('AC-11: the same text written again is one reload and no new revision', async ({
    page,
  }) => {
    await openForChange(page);
    const before = await page.evaluate(() => {
      const state = (window as unknown as ErdWindow).__erd.state();
      return { revision: state.revision, reloads: state.reloads };
    });
    const tag = exampleText()['entities/tag.yaml'];
    await writeOpfs(page, 'entities/tag.yaml', tag);
    await expectWithinLimit(page, reloads, before.reloads + 1);
    await whenIdle(page);
    expect(await page.evaluate(revision)).toBe(before.revision);
  });

  test('AC-11: with no FileSystemObserver the folder is scanned and a change shows within 8 s', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { FileSystemObserver?: unknown })
        .FileSystemObserver;
    });
    await openForChange(page);
    expect((await idleState(page)).watch).toBe('polling');
    await expect(page.getByTestId('sync-status')).toHaveText(
      '주기적으로 확인 중',
    );
    const tag = exampleText()['entities/tag.yaml'];
    const at = await page.evaluate(revision);
    await writeOpfs(
      page,
      'entities/tag.yaml',
      tag.replace('name: 태그\n', 'name: 꼬리표\n'),
    );
    await expectWithinLimit(page, revision, at + 1);
    await expectRow(page, 'tag', '꼬리표TAG');
    await writeOpfs(page, 'entities/.hidden.yaml', HIDDEN('숨김'));
    await expectWithinLimit(page, revision, at + 2);
    await expectRow(page, 'hidden', '숨김hidden');
  });

  test('AC-24 (나): the opened OPFS folder removed shows notice-folder-lost, still ready with the last model', async ({
    page,
  }) => {
    await openForChange(page);
    await removeOpfsFolder(page, EXAMPLE);
    await expectWithinLimit(page, notices, ['folder-lost']);
    await whenIdle(page);
    expect(await page.evaluate(status)).toBe('ready');
    await expect(page.getByTestId('notice-folder-lost')).toBeVisible();
    await expect(page.getByTestId('screen-no-model')).toHaveCount(0);
    await expect(page.getByTestId('entity-row-order')).toBeVisible();
    await expect(page.getByTestId('sync-status')).toHaveText(
      '폴더에 접근할 수 없음',
    );
  });

  test('AC-24 (다): model.yaml removed, the folder kept, is "no model" without the band', async ({
    page,
  }) => {
    await openForChange(page);
    await removeOpfs(page, 'model.yaml');
    await expectWithinLimit(page, status, 'no-model');
    await expect(page.getByTestId('screen-no-model')).toBeVisible();
    expect(await page.evaluate(notices)).toEqual([]);
  });

  test('AC-11: in a dropped real folder, ignored folders and the same text read no new revision', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'erdmaker-watch-'));
    try {
      const copy = join(dir, 'shop');
      await cp(exampleDir, copy, { recursive: true });
      await page.goto('/');
      await erdReady(page);
      await dropPaths(page, [copy]);
      await expect
        .poll(async () => (await idleState(page)).status)
        .toBe('ready');
      const before = await page.evaluate(() => {
        const state = (window as unknown as ErdWindow).__erd.state();
        return { revision: state.revision, reloads: state.reloads };
      });
      for (const path of [
        '.erdmaker/x.json',
        '.git/HEAD',
        'node_modules/x.js',
      ]) {
        await mkdir(join(copy, path, '..'), { recursive: true });
        await writeFile(join(copy, path), 'x\n');
      }
      await page.waitForTimeout(1_500);
      await whenIdle(page);
      expect(await page.evaluate(reloads)).toBe(before.reloads);
      const tag = join(copy, 'entities/tag.yaml');
      await writeFile(tag, await readFile(tag, 'utf8'));
      await expectWithinLimit(page, reloads, before.reloads + 1);
      await whenIdle(page);
      expect(await page.evaluate(revision)).toBe(before.revision);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
