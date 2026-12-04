import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { writeServiceWorker } from '../build/sw';
import { erdReady, idleState } from './support/idle';
import { serveDir } from './support/static';

const DIST = resolve(import.meta.dirname, '../dist');
const TEMPLATE = readFileSync(
  resolve(import.meta.dirname, '../public/sw.js'),
  'utf8',
);

/** Waits until the page's service worker is active and controls the page. */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await expect
    .poll(() =>
      page.evaluate(() => navigator.serviceWorker.controller !== null),
    )
    .toBe(true);
}

/** `Page.getInstallabilityErrors` of `page`, as error IDs. */
async function installability(
  context: BrowserContext,
  page: Page,
): Promise<string[]> {
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send(
    'Page.getInstallabilityErrors',
  );
  await cdp.detach();
  return installabilityErrors.map((error) => error.errorId);
}

/** A copy of the build in a temporary folder; removed after the test. */
function distCopy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'erd-pwa-'));
  cpSync(DIST, dir, { recursive: true });
  return dir;
}

let temporary: string | undefined;
test.afterEach(() => {
  if (temporary !== undefined)
    rmSync(temporary, { recursive: true, force: true });
  temporary = undefined;
});

/** Opens the example once online and waits until the worker holds the build. */
async function openedOnce(page: Page): Promise<void> {
  await page.goto('/');
  await erdReady(page);
  await page.getByTestId('open-example').click();
  await expect.poll(async () => (await idleState(page)).status).toBe('ready');
  await controlled(page);
}

test.describe('AC-05·AC-06·AC-30 PWA', () => {
  test('AC-05: the build is installable but for incognito; without the manifest link it is not (worker blocked)', async ({
    browser,
    context,
    page,
  }) => {
    await page.goto('/');
    await erdReady(page);
    await controlled(page);
    expect(await installability(context, page)).toEqual(['in-incognito']);

    // A worker that controls the page would answer the control page with the
    // cached `./` (manifest linked): the control runs with workers blocked.
    temporary = distCopy();
    writeFileSync(
      join(temporary, 'no-manifest.html'),
      readFileSync(join(temporary, 'index.html'), 'utf8').replace(
        /<link rel="manifest"[^>]*>/,
        '',
      ),
    );
    const server = await serveDir(temporary);
    const blocked = await browser.newContext({ serviceWorkers: 'block' });
    try {
      const control = await blocked.newPage();
      await control.goto(`${server.url}no-manifest.html`);
      await erdReady(control);
      expect(await installability(blocked, control)).toEqual([
        'in-incognito',
        'no-manifest',
      ]);
      const main = await blocked.newPage();
      await main.goto(server.url);
      await erdReady(main);
      expect(await installability(blocked, main)).toEqual(['in-incognito']);
    } finally {
      await blocked.close();
      await server.close();
    }
  });

  test('AC-06 (가): offline, a new page at #/m/./table/order is 200 and opens the remembered example with order chosen', async ({
    context,
    page,
  }) => {
    await openedOnce(page);
    await context.setOffline(true);
    const offline = await context.newPage();
    const response = await offline.goto('/#/m/./table/order');
    expect(response?.status()).toBe(200);
    await erdReady(offline);
    await expect
      .poll(async () => (await idleState(offline)).status)
      .toBe('ready');
    expect(await idleState(offline)).toMatchObject({
      folder: { kind: 'opfs', name: 'example-shop' },
      selection: { entity: 'order' },
    });
    await expect(offline.getByTestId('node-order')).toHaveAttribute(
      'data-selected',
      'true',
    );
  });

  test('AC-06 (나): offline, with the memory cleared over CDP, a new page is the start screen and open-example opens the example', async ({
    baseURL,
    context,
    page,
  }) => {
    await openedOnce(page);
    await context.setOffline(true);
    // Not the app (no navigation to the origin, so no worker boots it).
    const blank = await context.newPage();
    for (const open of context.pages()) if (open !== blank) await open.close();
    expect(context.pages()).toEqual([blank]);
    expect(blank.url()).toBe('about:blank');
    const cdp = await context.newCDPSession(blank);
    await cdp.send('Storage.clearDataForOrigin', {
      origin: new URL(baseURL ?? '').origin,
      storageTypes: 'indexeddb',
    });
    await cdp.detach();

    const fresh = await context.newPage();
    const response = await fresh.goto('/');
    expect(response?.status()).toBe(200);
    await erdReady(fresh);
    expect((await idleState(fresh)).status).toBe('start');
    await expect(fresh.getByTestId('open-example')).toBeVisible();
    await fresh.getByTestId('open-example').click();
    await expect
      .poll(async () => (await idleState(fresh)).status)
      .toBe('ready');
    expect((await idleState(fresh)).folder).toEqual({
      kind: 'opfs',
      name: 'example-shop',
    });
  });

  test('AC-30: a build differing only in example-shop.json replaces the cache and open-example shows the new text (max-age=600)', async ({
    browser,
  }) => {
    temporary = distCopy();
    const first = writeServiceWorker(temporary, TEMPLATE).version;
    const server = await serveDir(temporary, '/erdmaker/');
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(server.url);
      await erdReady(page);
      await controlled(page);
      expect(await page.evaluate(() => caches.keys())).toEqual([
        `erdmaker-${first}`,
      ]);

      // The next build: one entity renamed in the example, nothing else.
      const json = join(temporary, 'example-shop.json');
      const example = JSON.parse(readFileSync(json, 'utf8')) as Record<
        string,
        string
      >;
      const tag = example['entities/tag.yaml'];
      expect(tag).toContain('\nname: 태그\n');
      example['entities/tag.yaml'] = tag.replace(
        '\nname: 태그\n',
        '\nname: 꼬리표\n',
      );
      writeFileSync(json, JSON.stringify(example));
      const second = writeServiceWorker(temporary, TEMPLATE).version;
      expect(second).not.toBe(first);

      await page.evaluate(async () => {
        const registration = await navigator.serviceWorker.getRegistration();
        if (registration === undefined) throw new Error('no registration');
        const old = navigator.serviceWorker.controller;
        const changed = new Promise<void>((done) =>
          navigator.serviceWorker.addEventListener(
            'controllerchange',
            () => done(),
            {
              once: true,
            },
          ),
        );
        await registration.update();
        const worker =
          registration.installing ??
          registration.waiting ??
          registration.active;
        if (worker === null || worker === old) throw new Error('no new worker');
        await new Promise<void>((done) => {
          if (worker.state === 'activated') done();
          worker.addEventListener('statechange', () => {
            if (worker.state === 'activated') done();
          });
        });
        await changed;
        if (navigator.serviceWorker.controller !== worker) {
          throw new Error('the new worker does not control the page');
        }
      });

      await page.reload();
      await expect
        .poll(() => page.evaluate(() => caches.keys()), { timeout: 10_000 })
        .toEqual([`erdmaker-${second}`]);
      await erdReady(page);
      await page.getByTestId('open-example').click();
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                (
                  window as unknown as {
                    __erd: {
                      model(): {
                        entities: { data: { id: string; name: string } }[];
                      } | null;
                    };
                  }
                ).__erd
                  .model()
                  ?.entities.find((entity) => entity.data.id === 'tag')?.data
                  .name,
            ),
          { timeout: 10_000 },
        )
        .toBe('꼬리표');
      await expect(page.getByTestId('entity-row-tag')).toContainText('꼬리표');
    } finally {
      await context.close();
      await server.close();
    }
  });
});
