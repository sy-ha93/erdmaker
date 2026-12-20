/**
 * 제가 쓴 것과 밖의 변경(F10 FR-07·20, AC-16, 결정 14). 화면이 쓴 파일의 감시
 * 기록은 다시 읽어도 밖의 변경이 아니고(이력이 남는다), OPFS를 밖에서 고치면
 * F09의 한도(감시 3초, 훑기 8초) 안에 편집기를 새로 만들어 이력을 비운다.
 * 기다림은 감시가 잡히는 다시 읽기(`watchHeld`)와 그 한도의 되풀이 단언이다.
 */
import { expect, test, type Page } from '@playwright/test';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE, exampleText } from './support/example';
import { opfsTexts } from './support/files';
import { idleState, whenIdle, type PageErd } from './support/idle';
import { commandLog } from './support/log';
import { toNumbers, writeOpfsFiles } from './support/opfs';
import {
  changeLimit,
  sampleWithin,
  systemClock,
  watchHeld,
} from './support/poll';

type Watch = 'observer' | 'polling';

/** What the tests read of the page at once. */
interface Sample {
  reloads: number;
  revision: number;
  notices: string[];
  canUndo: boolean;
}

const sample = (page: Page): Promise<Sample> =>
  page.evaluate(() => {
    const state = (window as unknown as { __erd: PageErd }).__erd.state();
    return {
      reloads: state.reloads,
      revision: state.revision,
      notices: state.notices as string[],
      canUndo: state.edit.canUndo,
    };
  });

/**
 * Writes one file outside, then samples the page every 100 ms until `done`
 * holds, within the limit of FR-07 for the way it watches counted from just
 * before the write (`sampleWithin`), and asserts `each` on every sample on
 * the way: a state that is wrong only for a while fails too.
 */
async function changeOutside(
  page: Page,
  path: string,
  text: string,
  done: (now: Sample) => boolean,
  each: (now: Sample) => void,
): Promise<Sample> {
  const limit = await changeLimit(page);
  const since = systemClock.now();
  await writeOutside(page, path, text);
  return sampleWithin(() => sample(page), { since, limit, done, each });
}

/**
 * Samples the page every 100 ms for the whole limit of FR-07 (AC-16's
 * repeated assertion): every watch record of the page's own writes is read
 * again within it, so a band or an emptied history that shows at any time
 * in it fails `each`. Gives the last sample.
 */
async function sampleThroughLimit(
  page: Page,
  each: (now: Sample) => void,
): Promise<Sample> {
  const limit = await changeLimit(page);
  const start = Date.now();
  let now = await sample(page);
  each(now);
  while (Date.now() - start <= limit) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    now = await sample(page);
    each(now);
  }
  await whenIdle(page);
  now = await sample(page);
  each(now);
  return now;
}

/** Removes `FileSystemObserver` before the app loads: the folder is scanned. */
const withoutObserver = (page: Page) =>
  page.addInitScript(() => {
    delete (window as unknown as { FileSystemObserver?: unknown })
      .FileSystemObserver;
  });

/** Writes one text file of the open example in OPFS, as an outside editor would. */
const writeOutside = (page: Page, path: string, text: string) =>
  writeOpfsFiles(page, EXAMPLE, { [path]: toNumbers(text) });

/** The example open in sales, watched, with no edit yet. */
async function openWatched(page: Page, watch: Watch): Promise<void> {
  if (watch === 'polling') await withoutObserver(page);
  await openExample(page);
  await watchHeld(page);
  await openArea(page, 'sales');
  await whenIdle(page);
  expect((await idleState(page)).watch).toBe(watch);
}

/** AC-01's flow: 배송 made in sales and three attributes added. */
async function addDelivery(page: Page): Promise<void> {
  await page.getByTestId('add-entity').click();
  await page.getByTestId('new-entity-name').fill('배송');
  await page.getByTestId('new-entity-physical').fill('DELIVERY');
  await page.getByTestId('new-entity-create').click();
  const add = page.getByTestId('attr-add');
  await expect(add).toBeFocused();
  for (const name of ['배송번호', '배송일시', '수령인']) {
    await add.fill(name);
    await add.press('Enter');
    await expect(add).toHaveValue('');
  }
  await whenIdle(page);
}

/** The tabs and the choice, which stay through an outside change (F09 AC-11). */
async function kept(page: Page) {
  const state = await idleState(page);
  return {
    tabs: state.tabs,
    activeTab: state.activeTab,
    selection: state.selection,
  };
}

const tagText = () => exampleText()['entities/tag.yaml'];
const TAG_RENAMED = () => tagText().replace('name: 태그\n', 'name: 꼬리표\n');

for (const watch of ['observer', 'polling'] as const) {
  test.describe(`F10 제가 쓴 것과 밖의 변경, ${watch} (FR-07·20, AC-16)`, () => {
    test(`AC-16: after AC-01's edits the reload of its own writes is no outside change; tag.yaml changed outside then empties the history within the ${watch} limit`, async ({
      page,
    }) => {
      await openWatched(page, watch);
      const opened = await sample(page);
      expect(opened.notices).toEqual([]);

      await addDelivery(page);
      const edited = await sample(page);
      expect(edited.canUndo).toBe(true);
      expect(edited.revision).toBe(opened.revision + 4);
      // The watcher's reload of the page's own writes: until it is done
      // there is no band, the history stays and the revision does not move.
      const self = (now: Sample) => {
        expect(now.notices).not.toContain('external-change');
        expect(now.canUndo).toBe(true);
        expect(now.revision).toBe(edited.revision);
      };
      const after = await sampleThroughLimit(page, self);
      expect(after.reloads).toBeGreaterThan(opened.reloads);
      const log = await commandLog(page);
      expect(log.filter((line) => line.kind === 'reset')).toEqual([
        { seq: 1, kind: 'reset', model: '', reason: 'open' },
      ]);
      expect(
        (await opfsTexts(page, EXAMPLE))['entities/delivery.yaml'],
      ).toContain('name: 배송\n');

      // An outside change: the editor is made again from the files.
      const before = await kept(page);
      const read = await sample(page);
      const changed = await changeOutside(
        page,
        'entities/tag.yaml',
        TAG_RENAMED(),
        (now) => now.notices.includes('external-change'),
        () => {},
      );
      expect(changed.canUndo).toBe(false);
      expect(changed.revision).toBe(read.revision + 1);
      await whenIdle(page);
      await expect(page.getByTestId('notice-external-change')).toHaveText(
        /폴더의 파일이 밖에서 바뀌어 다시 읽었습니다\. 실행 취소 기록을 비웠습니다\./,
      );
      await expect(page.getByTestId('undo')).toBeDisabled();
      await expect(page.getByTestId('entity-row-tag')).toContainText('꼬리표');
      expect((await commandLog(page)).at(-1)).toEqual({
        seq: log.length + 1,
        kind: 'reset',
        model: '',
        reason: 'external',
      });
      expect(await kept(page)).toEqual(before);
      // The edits written before stay in the files and the model.
      expect(
        (await opfsTexts(page, EXAMPLE))['entities/delivery.yaml'],
      ).toContain('name: 배송\n');
      await expect(page.getByTestId('node-delivery')).toBeVisible();
    });

    test(`AC-16: with no edit, an outside change shows within the ${watch} limit as in F09: no band, a reset line only`, async ({
      page,
    }) => {
      await openWatched(page, watch);
      const opened = await sample(page);
      await page.getByTestId('entity-row-order').click();
      const before = await kept(page);
      await changeOutside(
        page,
        'entities/tag.yaml',
        TAG_RENAMED(),
        (now) => now.revision === opened.revision + 1,
        (now) => expect(now.notices).toEqual([]),
      );
      await whenIdle(page);
      expect((await sample(page)).notices).toEqual([]);
      await expect(page.getByTestId('entity-row-tag')).toContainText('꼬리표');
      expect(await commandLog(page)).toEqual([
        { seq: 1, kind: 'reset', model: '', reason: 'open' },
        { seq: 2, kind: 'reset', model: '', reason: 'external' },
      ]);
      expect(await kept(page)).toEqual(before);
    });
  });
}

test.describe('F10 주석 한 줄 (FR-07·20, AC-16, 부록 G.2)', () => {
  test('AC-16: after a comment line is added to order.yaml outside, an edit of order writes the canonical text without it, and the reload after has no band', async ({
    page,
  }) => {
    await openWatched(page, 'observer');
    const orderText = exampleText()['entities/order.yaml'];
    const opened = await sample(page);
    // The outside change is read; with no history to empty there is no band.
    await changeOutside(
      page,
      'entities/order.yaml',
      `${orderText}# 메모\n`,
      (now) => now.revision === opened.revision + 1,
      () => {},
    );
    await whenIdle(page);
    const commented = await sample(page);
    // 부록 G.2 closes the band if one shows; with no history there is none.
    expect((await sample(page)).notices).toEqual([]);
    expect((await opfsTexts(page, EXAMPLE))['entities/order.yaml']).toBe(
      `${orderText}# 메모\n`,
    );

    await page.getByTestId('entity-row-order').click();
    const field = page.getByTestId('entity-field-definition');
    const definition = '고객이 한 번에 결제하고 함께 받는 상품 묶음.';
    await field.fill(definition);
    await field.press('Control+Enter');
    await expect(field).not.toHaveAttribute('data-editing');
    await whenIdle(page);
    expect((await opfsTexts(page, EXAMPLE))['entities/order.yaml']).toBe(
      orderText.replace(
        'definition: 고객이 한 번에 결제하는 상품 묶음.\n',
        `definition: ${definition}\n`,
      ),
    );

    const edited = await sample(page);
    expect(edited.canUndo).toBe(true);
    const self = (now: Sample) => {
      expect(now.notices).toEqual([]);
      expect(now.canUndo).toBe(true);
      expect(now.revision).toBe(edited.revision);
    };
    const after = await sampleThroughLimit(page, self);
    expect(after.reloads).toBeGreaterThan(commented.reloads);
    expect((await commandLog(page)).at(-1)).toMatchObject({
      kind: 'execute',
      ok: true,
    });
  });
});
