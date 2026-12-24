import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { bigModel } from './support/big';
import { openExample } from './support/canvas';
import { erdReady, whenIdle } from './support/idle';
import { toNumbers, writeOpfsFiles, type ByteFiles } from './support/opfs';

/** F16: the canvas as a picture, and the model as one page that opens over `file://`. */

/** Opens the export dialog in a format and saves; gives the saved file's name and path. */
async function save(page: Page, info: TestInfo) {
  const waiting = page.waitForEvent('download');
  await page.getByTestId('ddl-download').click();
  const download = await waiting;
  const name = download.suggestedFilename();
  const path = info.outputPath(name);
  await download.saveAs(path);
  return { name, path };
}

async function openFormat(page: Page, format: 'image' | 'html') {
  await page.getByTestId('open-ddl').click();
  await page.getByTestId(`ddl-format-${format}`).click();
}

/** Opens the 363-table model on its whole-model tab. */
async function openBig(page: Page) {
  const files: ByteFiles = {};
  for (const [path, text] of Object.entries(bigModel())) {
    files[path] = toNumbers(text);
  }
  await page.goto('/');
  await erdReady(page);
  await writeOpfsFiles(page, 'big', files);
  await page.evaluate(
    (name) =>
      (
        window as unknown as {
          __erd: { openOpfsFolder(name: string): Promise<void> };
        }
      ).__erd.openOpfsFolder(name),
    'big',
  );
  await whenIdle(page);
}

test('AC-1: 363 tables as an SVG whose texts can be selected; as a PNG and an HTML too', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  await openBig(page);
  await openFormat(page, 'image');
  await page.getByTestId('image-tab').selectOption('*');
  const svg = await save(page, info);
  expect(svg.name).toBe('big.svg');

  await page.getByTestId('image-kind-png').click();
  const png = await save(page, info);
  expect(readFileSync(png.path).subarray(1, 4).toString()).toBe('PNG');

  await page.getByTestId('ddl-format-html').click();
  const html = await save(page, info);

  await page.goto(pathToFileURL(svg.path).href);
  const read = await page.evaluate(() => {
    const boxes = document.querySelectorAll('[data-node]');
    const text = document.querySelector('.entity .head text')!;
    getSelection()!.selectAllChildren(text);
    return {
      root: document.documentElement.namespaceURI,
      boxes: boxes.length,
      images: document.querySelectorAll('image, foreignObject').length,
      text: text.textContent,
      selected: getSelection()!.toString(),
    };
  });
  expect(read).toMatchObject({
    root: 'http://www.w3.org/2000/svg',
    boxes: 363,
    images: 0,
  });
  expect(read.selected).toBe(read.text);

  await page.goto(pathToFileURL(html.path).href);
  await expect(page.locator('[data-node]')).toHaveCount(363);
});

test('the picture follows the chosen area, names and level; the PNG is twice its size', async ({
  page,
}, info) => {
  await openExample(page);
  await openFormat(page, 'image');
  await page.getByTestId('image-tab').selectOption('sales');
  await page.getByTestId('image-names-physical').click();
  await page.getByTestId('image-level-key').click();
  const size = (await page.getByTestId('image-size').textContent())!
    .match(/(\d+) × (\d+)/)!
    .slice(1)
    .map(Number);
  const svg = await save(page, info);
  expect(svg.name).toBe('shop.sales.svg');
  const text = readFileSync(svg.path, 'utf8');
  expect(text).toContain('>ORD_NO<');
  expect(text).not.toContain('주문번호');

  await page.getByTestId('image-kind-png').click();
  const png = readFileSync((await save(page, info)).path);
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual(
    size.map((side) => side * 2),
  );
});

test('AC-3: the PDF is printed as one page of the size of the picture', async ({
  page,
}) => {
  // The print window cannot be pressed: what would be printed is kept instead.
  await page.addInitScript(() => {
    window.print = () => {
      (window.top as unknown as { printed: string }).printed =
        document.documentElement.outerHTML;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  await openExample(page);
  await openFormat(page, 'image');
  await page.getByTestId('image-tab').selectOption('*');
  await page.getByTestId('image-kind-pdf').click();
  const size = (await page.getByTestId('image-size').textContent())!
    .match(/(\d+) × (\d+)/)!
    .slice(1)
    .map(Number);
  await page.getByTestId('ddl-download').click();
  const printed = await page.waitForFunction(
    () => (window as unknown as { printed?: string }).printed,
  );
  await expect(page.locator('iframe')).toHaveCount(0);

  const html = (await printed.jsonValue())!;
  await page.setContent(html);
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
  const [width, height] = pdf
    .match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)/)!
    .slice(1)
    .map(Number);
  // CSS pixels are 3/4 of a point.
  expect(Math.abs(width - size[0] * 0.75)).toBeLessThan(2);
  expect(Math.abs(height - size[1] * 0.75)).toBeLessThan(2);
  expect(pdf).toContain('/Font');
});

test('AC-2: the viewer opens over file:// with no request, searches and switches', async ({
  page,
  context,
}, info) => {
  await openExample(page);
  await openFormat(page, 'html');
  const { name, path } = await save(page, info);
  expect(name).toBe('shop.html');

  const viewer = await context.newPage();
  const errors: string[] = [];
  const requests: string[] = [];
  viewer.on('pageerror', (error) => errors.push(error.message));
  viewer.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  viewer.on('request', (request) => requests.push(request.url()));
  const url = pathToFileURL(path).href;
  await viewer.goto(url);

  // An area, then the whole model.
  await viewer.getByTestId('viewer-area-sales').click();
  await expect(viewer.getByTestId('viewer-area-sales')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await viewer.getByTestId('viewer-area-all').click();
  await expect(viewer.locator('.entity')).toHaveCount(9);

  // The names.
  const head = viewer.locator('[data-node="customer"] .head');
  const logical = await head.textContent();
  await viewer.getByTestId('viewer-names-physical').click();
  await expect(head).not.toHaveText(logical!);
  await viewer.getByTestId('viewer-names-logical').click();
  await expect(head).toHaveText(logical!);

  // The search, by a physical name, to the entity in the middle of the stage.
  await viewer.getByTestId('viewer-search').fill('customer');
  await viewer.getByTestId('viewer-entity-customer').click();
  await expect(viewer.getByTestId('viewer-details')).toContainText(logical!);
  const stage = (await viewer.getByTestId('viewer-stage').boundingBox())!;
  const box = (await viewer
    .locator('[data-node="customer"] .edge')
    .boundingBox())!;
  expect(
    Math.abs(box.x + box.width / 2 - (stage.x + stage.width / 2)),
  ).toBeLessThan(3);

  // A press on the empty canvas lets go; one on a box chooses; a drag pans.
  await viewer.mouse.click(stage.x + 4, stage.y + 4);
  await expect(viewer.getByTestId('viewer-details')).toBeHidden();
  await viewer.getByTestId('viewer-fit').click();
  await viewer.locator('[data-node="customer"]').click();
  await expect(viewer.getByTestId('viewer-details')).toBeVisible();
  const before = (await viewer
    .locator('[data-node="customer"]')
    .boundingBox())!;
  await viewer.mouse.move(stage.x + 10, stage.y + 10);
  await viewer.mouse.down();
  await viewer.mouse.move(stage.x + 60, stage.y + 40, { steps: 4 });
  await viewer.mouse.up();
  const after = (await viewer.locator('[data-node="customer"]').boundingBox())!;
  expect(Math.round(after.x - before.x)).toBe(50);
  await expect(viewer.getByTestId('viewer-details')).toBeVisible();

  // The address brings back the place.
  const again = await context.newPage();
  await again.goto(viewer.url());
  await expect(again.getByTestId('viewer-details')).toContainText(logical!);

  expect(errors).toEqual([]);
  expect(requests.filter((request) => !request.startsWith('file:'))).toEqual(
    [],
  );
});
