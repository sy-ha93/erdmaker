/**
 * 탭의 보기 설정(docs/specs/view-settings.md). 이름과 표시 수준은 이 브라우저에만
 * 기억하고, "기본으로 저장"만 `layout.update` 하나로 배치 파일에 쓴다.
 */
import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import { fileChanges, opfsHex, opfsTexts } from './support/files';
import { erdReady, idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';

/** The radio of `group` (`names` or `level`) checked now. */
const checked = (page: Page, group: 'names' | 'level') =>
  page
    .locator(`[data-testid^="${group}-"][aria-checked="true"]`)
    .getAttribute('data-testid');

/** A new page of the same context: the remembered folder and tab open again. */
async function reload(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.goto('/');
  await erdReady(page);
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
}

/** The one command line a segment press gives (appendix C.2). */
const updateLine = (
  seq: number,
  subjectArea: string,
  display: { names?: string; level?: string },
) => ({
  seq,
  kind: 'execute',
  origin: 'ui',
  model: '',
  command: { type: 'layout.update', subjectArea, set: { display } },
  ok: true,
  changed: true,
});

test.describe('보기 설정', () => {
  test('AC-1: the segments write no file and take no undo; a new page shows the same', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    await whenIdle(page);
    const bytes = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);
    await page.getByTestId('names-physical').click();
    await page.getByTestId('level-key').click();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([]);
    await expect(page.getByTestId('undo')).toBeDisabled();

    await reload(page);
    expect(await idleState(page)).toMatchObject({
      activeTab: 'party',
      names: 'physical',
      level: 'key',
    });
    expect(await opfsHex(page, EXAMPLE)).toEqual(bytes);
  });

  test('AC-2: 기본으로 저장 is one layout.update of what differs, and goes away', async ({
    page,
  }) => {
    await openExample(page);
    await openArea(page, 'party');
    await whenIdle(page);
    const save = page.getByTestId('save-display');
    await expect(save).toHaveCount(0);
    const bytes = await opfsHex(page, EXAMPLE);
    const mark = await logMark(page);
    await page.getByTestId('level-key').click();
    await save.click();
    await expect(save).toHaveCount(0);
    await expect(page.getByTestId('legend-toggle')).toBeFocused();
    await whenIdle(page);
    expect(await logSince(page, mark)).toEqual([
      updateLine(mark + 1, 'party', { level: 'key' }),
    ]);
    expect(fileChanges(bytes, await opfsHex(page, EXAMPLE))).toEqual({
      added: ['layouts/party.json'],
      removed: [],
      changed: [],
    });
    expect(
      JSON.parse((await opfsTexts(page, EXAMPLE))['layouts/party.json']!),
    ).toMatchObject({ display: { level: 'key' }, nodes: {} });
    expect(await checked(page, 'level')).toBe('level-key');
  });
});
