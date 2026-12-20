import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { exampleJson } from '../../build/example';
import { erdReady, type PageErd } from './idle';
import { toNumbers, writeOpfsFiles, type ByteFiles } from './opfs';

/** The example model's files (path → text), read from the repository. */
export const exampleText = (): Record<string, string> =>
  exampleJson(
    fileURLToPath(
      new URL('../../../../format/v0/examples/shop/', import.meta.url),
    ),
  );

/** The OPFS folder "예제 모델 열기" copies the example into (F09 FR-04). */
export const EXAMPLE = 'example-shop';

/** `files` with every path put under `dir/`. */
export const under = (dir: string, files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).map(([path, text]) => [`${dir}/${path}`, text]),
  );

/** Writes text files into the OPFS folder `folder` and opens it (`__erd.openOpfsFolder`). */
export async function openOpfsText(
  page: Page,
  folder: string,
  files: Record<string, string>,
): Promise<void> {
  const bytes: ByteFiles = {};
  for (const [path, text] of Object.entries(files))
    bytes[path] = toNumbers(text);
  await writeOpfsFiles(page, folder, bytes);
  await erdReady(page);
  await page.evaluate(
    (name) =>
      (window as unknown as { __erd: PageErd }).__erd.openOpfsFolder(name),
    folder,
  );
}
