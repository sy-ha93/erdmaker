import type { Page } from '@playwright/test';

/** File contents for the page: bytes as numbers, so they cross `evaluate` unchanged. */
export type ByteFiles = Record<string, number[]>;

/** The bytes of a Node buffer or text (UTF-8) as numbers. */
export const toNumbers = (data: Uint8Array | string): number[] => [
  ...(typeof data === 'string' ? Buffer.from(data, 'utf8') : data),
];

/**
 * Writes `files` (path → bytes) into the OPFS folder `folder`, making it and
 * the folders on each path; written straight through the browser's API, not
 * the adapter. Files are made in the order given.
 */
export async function writeOpfsFiles(
  page: Page,
  folder: string,
  files: ByteFiles,
): Promise<void> {
  await page.evaluate(
    async ({ folder, files }) => {
      const opfs = await navigator.storage.getDirectory();
      const base = await opfs.getDirectoryHandle(folder, { create: true });
      for (const [path, data] of Object.entries(files)) {
        const names = path.split('/');
        let dir = base;
        for (const name of names.slice(0, -1)) {
          dir = await dir.getDirectoryHandle(name, { create: true });
        }
        const file = await dir.getFileHandle(names[names.length - 1], {
          create: true,
        });
        const writable = await file.createWritable();
        await writable.write(new Uint8Array(data));
        await writable.close();
      }
    },
    { folder, files },
  );
}

/** Makes empty folders (and their parents) in the OPFS folder `folder`, in the order given. */
export async function makeOpfsFolders(
  page: Page,
  folder: string,
  paths: string[],
): Promise<void> {
  await page.evaluate(
    async ({ folder, paths }) => {
      const opfs = await navigator.storage.getDirectory();
      const base = await opfs.getDirectoryHandle(folder, { create: true });
      for (const path of paths) {
        let dir = base;
        for (const name of path.split('/')) {
          dir = await dir.getDirectoryHandle(name, { create: true });
        }
      }
    },
    { folder, paths },
  );
}

/** Every file below the OPFS folder `folder` as path → bytes, read through the browser's API. */
export async function readOpfsFiles(
  page: Page,
  folder: string,
): Promise<ByteFiles> {
  return page.evaluate(async (folder) => {
    const out: Record<string, number[]> = {};
    const opfs = await navigator.storage.getDirectory();
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string) => {
      for await (const [name, handle] of dir.entries()) {
        if (handle.kind === 'directory') {
          await walk(handle as FileSystemDirectoryHandle, `${prefix}${name}/`);
        } else {
          const file = await (handle as FileSystemFileHandle).getFile();
          out[prefix + name] = [...new Uint8Array(await file.arrayBuffer())];
        }
      }
    };
    await walk(await opfs.getDirectoryHandle(folder), '');
    return out;
  }, folder);
}

/** Removes the OPFS folder `folder` and all it holds; nothing when it is not there. */
export async function removeOpfsFolder(
  page: Page,
  folder: string,
): Promise<void> {
  await page.evaluate(async (folder) => {
    const opfs = await navigator.storage.getDirectory();
    try {
      await opfs.removeEntry(folder, { recursive: true });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
        throw error;
      }
    }
  }, folder);
}

/** The `display` of the layout file `path` in the OPFS folder `folder`, as written (F10 FR-12). */
export async function layoutDisplayIn(
  page: Page,
  folder: string,
  path: string,
): Promise<unknown> {
  const bytes = (await readOpfsFiles(page, folder))[path];
  if (bytes === undefined) throw new Error(`No ${path} in ${folder}`);
  const layout = JSON.parse(Buffer.from(bytes).toString('utf8')) as {
    display?: unknown;
  };
  return layout.display;
}
