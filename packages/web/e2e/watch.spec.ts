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
import { expectWithinLimit, LIMIT, watchHeld } from './support/poll';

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

type Watch = 'observer' | 'polling';

/**
 * Polls, within FR-07's limit for `watch` (one limit for both), until the
 * revision is `at` and the entity list's row of `id` reads `text` (`null`: no
 * such row).
 */
async function expectSeen(
  page: Page,
  watch: Watch,
  at: number,
  id: string,
  text: string | null,
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ id }) => ({
            revision: (window as unknown as ErdWindow).__erd.state().revision,
            row:
              document.querySelector(`[data-testid="entity-row-${id}"]`)
                ?.textContent ?? null,
          }),
          { id },
        ),
      { timeout: LIMIT[watch], intervals: [100] },
    )
    .toEqual({ revision: at, row: text });
}

/** Asserts the way the page watches the folder now. */
async function expectWatch(page: Page, watch: Watch): Promise<void> {
  expect((await idleState(page)).watch).toBe(watch);
}

/** Removes `FileSystemObserver` before the app loads: the folder is scanned. */
const withoutObserver = (page: Page) =>
  page.addInitScript(() => {
    delete (window as unknown as { FileSystemObserver?: unknown })
      .FileSystemObserver;
  });

/** Drops a temporary copy of the example on the start screen; gives the copy's path. */
async function dropCopy(page: Page, dir: string): Promise<string> {
  const copy = join(dir, 'shop');
  await cp(exampleDir, copy, { recursive: true });
  await page.goto('/');
  await erdReady(page);
  await dropPaths(page, [copy]);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
  await watchHeld(page);
  expect((await idleState(page)).folder).toEqual({
    kind: 'picked',
    name: 'shop',
  });
  return copy;
}

/** Writes and removes files of a dropped real folder from Node. */
const nodeFiles = (copy: string) => ({
  write: async (path: string, text: string) => {
    await mkdir(join(copy, path, '..'), { recursive: true });
    await writeFile(join(copy, path), text);
  },
  remove: (path: string) => unlink(join(copy, path)),
});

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
  await watchHeld(page);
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

/** The open example's files in OPFS, written as an outside editor would. */
const opfsFiles = (page: Page) => ({
  write: (path: string, text: string) => writeOpfs(page, path, text),
  remove: (path: string) => removeOpfs(page, path),
});

const tagText = () => exampleText()['entities/tag.yaml'];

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
 * The four changes of AC-11 (가)~(라), each seen within FR-07's limit for
 * `watch` as a new revision and in the entity list, in one poll. The page
 * still watches that way at the end.
 */
async function fourChanges(
  page: Page,
  watch: Watch,
  files: {
    write: (path: string, text: string) => Promise<void>;
    remove: (path: string) => Promise<void>;
  },
  tagText: string,
): Promise<void> {
  await expectWatch(page, watch);
  let at = await page.evaluate(revision);
  const seen = (id: string, text: string | null) =>
    expectSeen(page, watch, (at += 1), id, text);
  // (가) an entity file's name changed.
  await files.write(
    'entities/tag.yaml',
    tagText.replace('name: 태그\n', 'name: 꼬리표\n'),
  );
  await seen('tag', '꼬리표TAG');
  // (나) an entity file added.
  await files.write('entities/gift.yaml', NEW_ENTITY('gift', '선물'));
  await seen('gift', '선물gift');
  // (다) a file made in a new folder.
  await files.write('entities/more/wrap.yaml', NEW_ENTITY('wrap', '포장'));
  await seen('wrap', '포장wrap');
  // (라) a dot file added, changed and removed.
  await files.write('entities/.hidden.yaml', HIDDEN('숨김'));
  await seen('hidden', '숨김hidden');
  await files.write('entities/.hidden.yaml', HIDDEN('숨김2'));
  await seen('hidden', '숨김2hidden');
  await files.remove('entities/.hidden.yaml');
  await seen('hidden', null);
  await expectWatch(page, watch);
}

const exampleDir = fileURLToPath(
  new URL('../../../format/v0/examples/shop/', import.meta.url),
);

test.describe('AC-11·AC-24 밖에서 고치기', () => {
  test('AC-11: OPFS changes (가)~(라) show within 3 s with no navigation; tabs, choice and viewport stay', async ({
    page,
  }) => {
    await openForChange(page);
    const before = await kept(page);
    const navigations = countNavigations(page);
    await fourChanges(page, 'observer', opfsFiles(page), tagText());
    expect(navigations()).toBe(0);
    expect(await kept(page)).toEqual(before);
  });

  test('AC-11: a dropped real folder changed by Node shows (가)~(라) within 3 s, watched by the observer', async ({
    page,
  }) => {
    const dir = await mkdtemp(join(tmpdir(), 'erdmaker-watch-'));
    try {
      const copy = await dropCopy(page, dir);
      const navigations = countNavigations(page);
      await fourChanges(
        page,
        'observer',
        nodeFiles(copy),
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

  test('AC-11: with no FileSystemObserver an OPFS folder is scanned and (가)~(라) show within 8 s', async ({
    page,
  }) => {
    await withoutObserver(page);
    await openForChange(page);
    await expect(page.getByTestId('sync-status')).toHaveText(
      '주기적으로 확인 중',
    );
    const navigations = countNavigations(page);
    await fourChanges(page, 'polling', opfsFiles(page), tagText());
    expect(navigations()).toBe(0);
  });

  test('AC-11: with no FileSystemObserver a dropped real folder is scanned and a change shows within 8 s', async ({
    page,
  }) => {
    await withoutObserver(page);
    const dir = await mkdtemp(join(tmpdir(), 'erdmaker-watch-'));
    try {
      const copy = await dropCopy(page, dir);
      await expectWatch(page, 'polling');
      const at = await page.evaluate(revision);
      const tag = await readFile(join(copy, 'entities/tag.yaml'), 'utf8');
      await nodeFiles(copy).write(
        'entities/tag.yaml',
        tag.replace('name: 태그\n', 'name: 꼬리표\n'),
      );
      await expectSeen(page, 'polling', at + 1, 'tag', '꼬리표TAG');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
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
      const copy = await dropCopy(page, dir);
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
