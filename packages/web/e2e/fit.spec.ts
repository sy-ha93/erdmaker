import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE, exampleText, openOpfsText, under } from './support/example';
import { idleState, whenIdle } from './support/idle';
import { toNumbers, writeOpfsFiles } from './support/opfs';
import { watchHeld } from './support/poll';

/** The page's `__erd.execute` (F10 FR-18). */
const execute = (page: Page, command: unknown) =>
  page.evaluate(
    (command) =>
      (
        window as unknown as {
          __erd: { execute(command: unknown): Promise<{ ok: boolean }> };
        }
      ).__erd.execute(command),
    command,
  );

/** An edit that saves: the sync status goes to `saved`. */
async function saveOnce(page: Page): Promise<void> {
  expect(
    (
      await execute(page, {
        type: 'entity.update',
        id: 'order',
        set: { name: '주문서' },
      })
    ).ok,
  ).toBe(true);
  await whenIdle(page);
  await expect(page.getByTestId('sync-status')).toHaveAttribute(
    'data-state',
    'saved',
  );
}

/**
 * What overflows in the sync status box: the box and every element in it
 * that is not inline (nor read-out only), whose content is wider than it (a
 * cut or `…` text).
 */
const syncOverflow = (page: Page) =>
  page.getByTestId('sync-status').evaluate((box) =>
    [box, ...box.querySelectorAll('*')]
      // The " · " read out between two lines is clipped on purpose.
      .filter((element) => !element.classList.contains('visually-hidden'))
      .filter((element) => getComputedStyle(element).display !== 'inline')
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map(
        (element) =>
          `${element.className}: ${element.scrollWidth} > ${element.clientWidth}`,
      ),
  );

/** The sync status box's width and how many lines of text it shows. */
const syncBox = (page: Page) =>
  page.getByTestId('sync-status').evaluate((box) => ({
    width: box.getBoundingClientRect().width,
    text: (box.textContent ?? '').trim(),
  }));

/** The top bar's 32px icon buttons under 1280px (단계 5). */
const NARROW_ICONS = [
  'undo',
  'redo',
  'open-other-folder',
  'focus-search',
  'fit-view',
  'open-ddl',
];

/** Appendix E.1's one-line texts, longest last. */
const E1_TEXTS = [
  '폴더와 같음',
  '주기적으로 확인 중',
  '파일에 저장됨',
  '읽는 중',
  '저장 중',
  '저장하지 못함',
  '폴더에 접근할 수 없음',
  '밖에서 바뀐 파일과 겹침',
];

test.describe('단계 4 리뷰 2회차: 상단 바의 동기화 표시 (부록 E.1)', () => {
  test('단계 4 리뷰 2회차: no E.1 text overflows the sync box; the box keeps its width', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const status = page.getByTestId('sync-status');
    await expect(status).toHaveAttribute('data-state', 'same');
    const width = (await syncBox(page)).width;
    expect(await syncOverflow(page)).toEqual([]);
    await saveOnce(page);
    expect(await syncOverflow(page)).toEqual([]);
    expect((await syncBox(page)).width).toBe(width);
    // The states a test cannot bring about here (a lost folder, a failed
    // write…): their texts, in the same place, measured with the same CSS.
    for (const text of E1_TEXTS) {
      const found = await status.evaluate((box, text) => {
        const holder = box.querySelector('.sync-text')!;
        const before = holder.innerHTML;
        holder.innerHTML = '';
        const line = document.createElement('span');
        line.className = 'sync-line';
        line.textContent = text;
        holder.append(line);
        const over = [box, holder, line]
          .filter((element) => getComputedStyle(element).display !== 'inline')
          .some((element) => element.scrollWidth > element.clientWidth);
        const result = { over, width: box.getBoundingClientRect().width };
        holder.innerHTML = before;
        return result;
      }, text);
      expect(found, text).toEqual({ over: false, width });
    }
  });

  test('단계 4 리뷰 2회차: saved while polling shows both parts whole, and undo stays put', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (window as unknown as { FileSystemObserver?: unknown })
        .FileSystemObserver;
    });
    await openExample(page);
    await watchHeld(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const status = page.getByTestId('sync-status');
    await expect(status).toHaveAttribute('data-state', 'polling');
    expect(await syncOverflow(page)).toEqual([]);
    const undoX = () =>
      page
        .getByTestId('undo')
        .evaluate((element) => element.getBoundingClientRect().left);
    const before = { undo: await undoX(), box: await syncBox(page) };
    await saveOnce(page);
    expect(await syncOverflow(page)).toEqual([]);
    expect(await undoX()).toBe(before.undo);
    expect((await syncBox(page)).width).toBe(before.box.width);
    // Both parts in sight, each on its own line inside the top bar.
    const lines = await status.evaluate((box) => {
      const bar = box
        .closest('[data-testid="top-bar"]')!
        .getBoundingClientRect();
      return [...box.querySelectorAll('.sync-line')].map((line) => {
        const rect = line.getBoundingClientRect();
        return {
          text: line.textContent,
          height: rect.height,
          inside: rect.top >= bar.top && rect.bottom <= bar.bottom,
        };
      });
    });
    expect(lines).toEqual([
      { text: '파일에 저장됨', height: 16, inside: true },
      { text: '주기적으로 확인 중', height: 16, inside: true },
    ]);
  });
});

test.describe('단계 4 리뷰 2회차: 1024px의 상단 바', () => {
  test('단계 4 리뷰 2회차: at 1024×768 the top bar does not overflow and no button wraps', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const bar = page.getByTestId('top-bar');
    const fits = await bar.evaluate((element) => ({
      scroll: element.scrollWidth,
      client: element.clientWidth,
    }));
    expect(fits.scroll, JSON.stringify(fits)).toBeLessThanOrEqual(fits.client);
    const buttons = await bar.locator('button').evaluateAll((elements) =>
      elements.map((element) => ({
        id: element.getAttribute('data-testid') ?? element.textContent,
        height: element.getBoundingClientRect().height,
        right: element.getBoundingClientRect().right,
      })),
    );
    expect(buttons.length).toBeGreaterThan(8);
    for (const button of buttons) {
      const most = NARROW_ICONS.includes(button.id ?? '') ? 32 : 40;
      expect(button.height, button.id ?? '').toBeLessThanOrEqual(most);
      expect(button.right, button.id ?? '').toBeLessThanOrEqual(1024);
    }
    const status = await page
      .getByTestId('sync-status')
      .evaluate((element) => element.getBoundingClientRect().right);
    expect(status).toBeLessThanOrEqual(1024);
  });
});

test.describe('단계 4 리뷰 2회차: 충돌 대화상자의 긴 경로 (부록 E.3)', () => {
  test('단계 4 리뷰 2회차: a 63-character entity path stays inside the conflict card, in the monospace font', async ({
    page,
  }) => {
    await openExample(page);
    await watchHeld(page);
    const id = 'e'.repeat(63);
    expect(
      (
        await execute(page, {
          type: 'entity.create',
          id,
          name: '긴 엔터티',
        })
      ).ok,
    ).toBe(true);
    await whenIdle(page);
    await expect(page.getByTestId('sync-status')).toHaveAttribute(
      'data-state',
      'saved',
    );
    // An outside editor changes the file, and before the watch reads it an
    // edit of the same entity is saved: the write meets the change.
    await page.evaluate(
      async ({ folder, id }) => {
        const opfs = await navigator.storage.getDirectory();
        const base = await opfs.getDirectoryHandle(folder);
        const entities = await base.getDirectoryHandle('entities');
        const handle = await entities.getFileHandle(`${id}.yaml`);
        const text = await (await handle.getFile()).text();
        const writable = await handle.createWritable();
        await writable.write(`${text}# 밖에서 고침\n`);
        await writable.close();
        await (
          window as unknown as {
            __erd: { execute(command: unknown): Promise<unknown> };
          }
        ).__erd.execute({
          type: 'entity.update',
          id,
          set: { name: '긴 엔터티 고침' },
        });
      },
      { folder: EXAMPLE, id },
    );
    const dialog = page.getByTestId('dialog-conflict');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`entities/${id}.yaml`);
    const found = await dialog.evaluate((card) => {
      const box = card.getBoundingClientRect();
      const text = card.querySelector('.dialog-text')!;
      const path = [...card.querySelectorAll('.dialog-path')][0];
      const pathRect = path?.getBoundingClientRect();
      return {
        card: card.scrollWidth <= card.clientWidth,
        text: text.scrollWidth <= text.clientWidth,
        path:
          pathRect !== undefined &&
          pathRect.left >= box.left &&
          pathRect.right <= box.right,
        mono: path ? getComputedStyle(path).fontFamily : '',
      };
    });
    expect(found).toMatchObject({ card: true, text: true, path: true });
    expect(found.mono).toContain('SF Mono');
    await page.getByTestId('dialog-conflict-take-theirs').click();
    await expect(dialog).toHaveCount(0);
  });
});

/** A rectangle of the element with `testId`. */
const rectOf = (page: Page, testId: string) =>
  page
    .getByTestId(testId)
    .evaluate((element) =>
      element.getBoundingClientRect().toJSON(),
    ) as Promise<{
    left: number;
    right: number;
    top: number;
    bottom: number;
    width: number;
    height: number;
  }>;

/**
 * The top bar at the window's width: whether it overflows, and each button's
 * size (under 1280px the icons of `NARROW_ICONS` are 32px, the rest at most
 * the Design System's 40px).
 */
async function expectBarFits(page: Page): Promise<void> {
  const bar = page.getByTestId('top-bar');
  const fits = await bar.evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }));
  expect(fits.scroll, JSON.stringify(fits)).toBeLessThanOrEqual(fits.client);
  const buttons = await bar.locator('button').evaluateAll((elements) =>
    elements.map((element) => ({
      id: element.getAttribute('data-testid') ?? element.textContent,
      height: element.getBoundingClientRect().height,
    })),
  );
  for (const button of buttons) {
    const most = NARROW_ICONS.includes(button.id ?? '') ? 32 : 40;
    expect(button.height, button.id ?? '').toBeLessThanOrEqual(most);
  }
}

test.describe('단계 4 리뷰 3회차: 1024px의 상단 바와 오른쪽 패널', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
  });

  test('단계 4 리뷰 3회차: with two models the model select keeps 96px or more; the folder name gives way to the icon button', async ({
    page,
  }) => {
    await page.goto('/');
    await openOpfsText(page, 'project', {
      ...under('a', exampleText()),
      ...under('b', exampleText()),
    });
    await whenIdle(page);
    expect((await idleState(page)).model).toBe('a');
    expect((await rectOf(page, 'model-select')).width).toBeGreaterThanOrEqual(
      96,
    );
    await expectBarFits(page);
    // The folder's name is out of the bar, in the button's name instead.
    await expect(page.getByTestId('folder-name')).toBeHidden();
    const open = page.getByTestId('open-other-folder');
    await expect(open).toHaveAttribute(
      'aria-label',
      '다른 폴더 열기 (project)',
    );
    await expect(open).toHaveAttribute('title', '다른 폴더 열기 (project)');
    const size = await rectOf(page, 'open-other-folder');
    expect([size.width, size.height]).toEqual([32, 32]);
  });

  test('단계 4 리뷰 3회차: with validation errors the issues button shows them, the model name keeps 96px or more, and the bar does not overflow', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    const tag = exampleText()['entities/tag.yaml'];
    await writeOpfsFiles(page, EXAMPLE, {
      'entities/tag.yaml': toNumbers(
        tag.replace('name: 태그\n', 'name: 태그\nbogus: 1\n'),
      ),
    });
    await expect(page.getByTestId('issues-button')).toHaveText(
      /^오류 [1-9]\d* · 경고 \d+$/,
    );
    await whenIdle(page);
    const name = await rectOf(page, 'model-name');
    expect(name.width).toBeGreaterThanOrEqual(96);
    await expectBarFits(page);
  });

  test('단계 4 리뷰 3회차: the right panel at its most leaves the canvas 360px; the toast and 엔터티 추가 stay inside it', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'sales');
    await whenIdle(page);
    const resizer = page.getByTestId('right-panel-resizer');
    await resizer.focus();
    for (let k = 0; k < 30; k += 1) await resizer.press('ArrowLeft');
    await whenIdle(page);
    const max = await resizer.getAttribute('aria-valuemax');
    expect(await resizer.getAttribute('aria-valuenow')).toBe(max);
    // The window less the left panel, a 360px canvas and the panel's 1px border.
    expect(Number(max)).toBe(1024 - 300 - 360 - 1);
    const region = await rectOf(page, 'canvas-region');
    expect(region.width).toBeGreaterThanOrEqual(360);
    // Right again moves it back from the most, 16px a press.
    await resizer.press('ArrowRight');
    expect(await resizer.getAttribute('aria-valuenow')).toBe(
      String(Number(max) - 16),
    );
    await resizer.press('ArrowLeft');
    await whenIdle(page);

    await execute(page, {
      type: 'entity.update',
      id: 'no_such_entity',
      set: { name: '없음' },
    });
    await expect(page.getByTestId('toast')).toBeVisible();
    const toast = await rectOf(page, 'toast');
    expect(toast.width).toBeGreaterThanOrEqual(280);
    const inside = (
      inner: { left: number; right: number; top: number; bottom: number },
      outer: { left: number; right: number; top: number; bottom: number },
    ) =>
      inner.left >= outer.left - 0.5 &&
      inner.right <= outer.right + 0.5 &&
      inner.top >= outer.top - 0.5 &&
      inner.bottom <= outer.bottom + 0.5;
    expect(inside(toast, region), JSON.stringify({ toast, region })).toBe(true);
    const add = await rectOf(page, 'add-entity');
    // The row of the tab list and the button (`.tab-row`, no test ID).
    const row = await page
      .getByTestId('tab-bar')
      .evaluate((list) => list.parentElement!.getBoundingClientRect().toJSON());
    expect(inside(add, region), JSON.stringify({ add, region })).toBe(true);
    expect(inside(add, row), JSON.stringify({ add, row })).toBe(true);
  });
});

test.describe('단계 4 리뷰 4회차: 1024px의 상단 바, 모델 둘과 검증 오류', () => {
  test('단계 4 리뷰 4회차: with two models and ten or more errors at 1024×768 the bar does not overflow and the model select keeps 96px or more', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    // An unknown key in every entity file of model `a`: an error each.
    const broken = Object.fromEntries(
      Object.entries(exampleText()).map(([path, text]) => [
        path,
        path.startsWith('entities/')
          ? text.replace(/^name: /m, 'bogus: 1\nname: ')
          : text,
      ]),
    );
    await openOpfsText(page, 'project', {
      ...under('a', broken),
      ...under('b', exampleText()),
    });
    await whenIdle(page);
    expect((await idleState(page)).model).toBe('a');
    await expect(page.getByTestId('issues-button')).toHaveText(
      /^오류 [1-9]\d+ · 경고 \d+$/,
    );
    expect((await rectOf(page, 'model-select')).width).toBeGreaterThanOrEqual(
      96,
    );
    await expectBarFits(page);
  });
});

test.describe('단계 5: Design System 크기의 1024px 상단 바', () => {
  test('단계 5: with two models, three-digit errors and two-digit warnings at 1024×768 the bar does not overflow, the model select keeps 96px and the icons are 32×32', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    // A comment in each relationship file is a warning; a hundred entity
    // files of nothing but an unknown key are errors, each one or more.
    const text = exampleText();
    const broken: Record<string, string> = Object.fromEntries(
      Object.entries(text).map(([path, body]) => [
        path,
        path.startsWith('relationships/') ? `# 메모\n${body}` : body,
      ]),
    );
    for (let k = 0; k < 100; k += 1)
      broken[`entities/bad_${k}.yaml`] = 'bogus: 1\n';
    await openOpfsText(page, 'project', {
      ...under('a', broken),
      ...under('b', text),
    });
    await whenIdle(page);
    expect((await idleState(page)).model).toBe('a');
    await expect(page.getByTestId('issues-button')).toHaveText(
      /^오류 [1-9]\d{2,} · 경고 [1-9]\d+$/,
    );
    expect((await rectOf(page, 'model-select')).width).toBeGreaterThanOrEqual(
      96,
    );
    await expectBarFits(page);
    for (const id of NARROW_ICONS) {
      const size = await rectOf(page, id);
      expect([size.width, size.height], id).toEqual([32, 32]);
    }
    // The segments: 40px outside, 32px radios inside.
    const segments = await page
      .locator('[data-testid="top-bar"] [role="radiogroup"]')
      .evaluateAll((groups) =>
        groups.map((group) => [
          group.getBoundingClientRect().height,
          ...[...group.querySelectorAll('[role="radio"]')].map(
            (radio) => radio.getBoundingClientRect().height,
          ),
        ]),
      );
    expect(segments).toEqual([
      [40, 32, 32],
      [40, 32, 32, 32],
    ]);
  });
});
