import { createHandleFileSystem } from './handle-fs';

/**
 * The four ways to open a folder and the read permission they need (FR-03,
 * FR-04), under names that do not hold the file API's: the state and the
 * screens import these and never the API itself (FR-19, plan 2장 17).
 */

/** A folder's read permission. */
export type ReadAccess = 'granted' | 'denied' | 'prompt';

/** What the open paths read of the window; the folder picker is looked up here only. */
export interface HostWindow {
  readonly isSecureContext: boolean;
}

/** The OPFS folder the example is copied to (FR-04, appendix C). */
export const EXAMPLE_FOLDER = 'example-shop';

const isDomError = (error: unknown, name: string) =>
  error instanceof DOMException && error.name === name;

/**
 * Whether folders can be opened here: a secure context with the folder
 * picker (decision 11). Otherwise only the notice screen is shown.
 */
export function isSupported(win: HostWindow): boolean {
  return (
    win.isSecureContext === true &&
    typeof (win as Partial<Window>).showDirectoryPicker === 'function'
  );
}

/**
 * Asks the user for a folder to read (decision 9), or to write a new model
 * in (ddl-screen). Call it within the click:
 * the picker needs the user's activation, and it is asked before any await.
 * Closing the picker is `null`.
 */
export async function pickFolder(
  win: HostWindow,
  mode: 'read' | 'readwrite' = 'read',
): Promise<FileSystemDirectoryHandle | null> {
  try {
    return await (win as Window).showDirectoryPicker({
      id: 'erdmaker',
      mode,
    });
  } catch (error) {
    if (isDomError(error, 'AbortError')) return null;
    throw error;
  }
}

/**
 * The first folder among dropped items (decision 10), or `'not-folder'` when
 * none is a folder. Call it within the drop event: the items stop answering
 * once it ends, so every handle is asked for before any await.
 */
export async function folderFromDrop(
  items: ArrayLike<DataTransferItem>,
): Promise<FileSystemDirectoryHandle | 'not-folder'> {
  const asked: Promise<FileSystemHandle | null>[] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].kind === 'file') asked.push(items[i].getAsFileSystemHandle());
  }
  for (const result of await Promise.allSettled(asked)) {
    if (result.status === 'fulfilled' && result.value?.kind === 'directory') {
      return result.value as FileSystemDirectoryHandle;
    }
  }
  return 'not-folder';
}

/** The root of the origin private file system. */
export function getOpfsRoot(
  storage: Pick<StorageManager, 'getDirectory'> = navigator.storage,
): Promise<FileSystemDirectoryHandle> {
  return storage.getDirectory();
}

/** The OPFS folder `name`, which must be there. */
export async function openOpfs(
  name: string,
  opfsRoot?: FileSystemDirectoryHandle,
): Promise<FileSystemDirectoryHandle> {
  return (opfsRoot ?? (await getOpfsRoot())).getDirectoryHandle(name);
}

/**
 * Copies the example (`example-shop.json`: path → text) into the OPFS folder
 * `example-shop`, removing what was there first, so each opening starts from
 * the example as it is (FR-04). Writes go through the adapter.
 */
export async function copyExample(
  files: Readonly<Record<string, string>>,
  opfsRoot: FileSystemDirectoryHandle,
): Promise<FileSystemDirectoryHandle> {
  try {
    await opfsRoot.removeEntry(EXAMPLE_FOLDER, { recursive: true });
  } catch (error) {
    if (!isDomError(error, 'NotFoundError')) throw error;
  }
  const folder = await opfsRoot.getDirectoryHandle(EXAMPLE_FOLDER, {
    create: true,
  });
  const fs = createHandleFileSystem(folder);
  for (const [path, text] of Object.entries(files)) {
    await fs.writeText(path, text);
  }
  return folder;
}

/** The folder's read permission, without asking the user. */
export function queryReadAccess(handle: FileSystemHandle): Promise<ReadAccess> {
  return handle.queryPermission({ mode: 'read' });
}

/**
 * Asks the user for read permission on the folder (FR-03). The request
 * leaves in this very call, with no await before it, so a click handler that
 * calls this first keeps the user's activation the browser requires.
 */
export function requestReadAccess(
  handle: FileSystemHandle,
): Promise<ReadAccess> {
  return handle.requestPermission({ mode: 'read' });
}

/** Whether two folder handles are the same folder on disk. */
export function sameFolder(
  a: FileSystemHandle,
  b: FileSystemHandle,
): Promise<boolean> {
  return a.isSameEntry(b);
}
