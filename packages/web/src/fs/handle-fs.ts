import {
  FileNotFoundError,
  type FileEntry,
  type FileSystemAdapter,
} from '@erdmaker/core';
import {
  isImpossibleName,
  locate,
  MAX_PATH_DEPTH,
  MAX_PATH_LENGTH,
} from './path';

/** Errors that say the path names nothing: not there, the other kind, a name the browser refuses. */
const MISSING_NAMES = new Set(['NotFoundError', 'TypeMismatchError']);

const isMissing = (error: unknown) =>
  (error instanceof DOMException && MISSING_NAMES.has(error.name)) ||
  error instanceof TypeError;

const isTypeMismatch = (error: unknown) =>
  error instanceof DOMException && error.name === 'TypeMismatchError';

// `File.text()` drops a leading BOM; Node's `readFile('utf8')` keeps it, and
// the core reads the same text in both (FR-02). Bad bytes become U+FFFD.
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

const byCodeUnits = (a: FileEntry, b: FileEntry) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/**
 * The adapter over a folder handle: a picked folder, a dropped one, or one in
 * the origin private file system (FR-02, appendix A). Paths are normalized
 * as the core does; a path outside the opened folder or one no entry can
 * have reads as missing, and a write refuses it before making any folder.
 * `NotAllowedError` and other failures reject unchanged.
 */
export function createHandleFileSystem(
  root: FileSystemDirectoryHandle,
): FileSystemAdapter {
  /** The folder at `names` below the opened one, made when `create`. */
  async function folderAt(names: readonly string[], create: boolean) {
    let folder = root;
    for (const name of names) {
      folder = await folder.getDirectoryHandle(name, { create });
    }
    return folder;
  }

  return {
    async readText(path) {
      const located = locate(path, false);
      if (located.at !== 'inside' || located.names.length === 0) {
        throw new FileNotFoundError(path);
      }
      const { names } = located;
      try {
        const folder = await folderAt(names.slice(0, -1), false);
        const handle = await folder.getFileHandle(names[names.length - 1]);
        const file = await handle.getFile();
        return decoder.decode(await file.arrayBuffer());
      } catch (error) {
        if (isMissing(error))
          throw new FileNotFoundError(path, { cause: error });
        throw error;
      }
    },

    async writeText(path, text) {
      const located = locate(path, false);
      if (located.at === 'impossible') throw located.error;
      if (located.at === 'outside') {
        throw new Error(
          `Cannot write ${path}: it is outside the opened folder`,
        );
      }
      const { names } = located;
      const notRegular = (cause?: unknown) =>
        new Error(`Cannot write ${path}: it is not a regular file`, { cause });
      if (names.length === 0) throw notRegular();
      // A file on the way rejects here with the browser's TypeMismatchError.
      const folder = await folderAt(names.slice(0, -1), true);
      const name = names[names.length - 1];
      let handle: FileSystemFileHandle;
      let made = false;
      try {
        try {
          handle = await folder.getFileHandle(name);
        } catch (error) {
          if (!(
            error instanceof DOMException && error.name === 'NotFoundError'
          ))
            throw error;
          handle = await folder.getFileHandle(name, { create: true });
          made = true;
        }
      } catch (error) {
        if (isTypeMismatch(error)) throw notRegular(error);
        throw error;
      }
      try {
        const writable = await handle.createWritable();
        try {
          await writable.write(text);
          await writable.close();
        } catch (error) {
          await writable.abort().catch(() => undefined);
          throw error;
        }
      } catch (error) {
        // An empty file left by a failed first write would make the next save
        // of the same path refuse it as taken (분석 5.2, R11).
        if (made) await folder.removeEntry(name).catch(() => undefined);
        throw error;
      }
    },

    async list(dir) {
      const located = locate(dir, true);
      if (located.at !== 'inside') return [];
      // An entry whose own path `locate` would refuse is left out, so all
      // that is listed can be passed back (as the Node adapter does).
      const room = MAX_PATH_LENGTH - dir.length - 1;
      const folderFits = located.names.length + 1 <= MAX_PATH_DEPTH;
      const entries: FileEntry[] = [];
      try {
        const folder = await folderAt(located.names, false);
        for await (const [name, handle] of folder.entries()) {
          if (name.length > room || isImpossibleName(name)) continue;
          if (handle.kind === 'directory' && !folderFits) continue;
          entries.push({ name, kind: handle.kind });
        }
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
      // The browser's order is not defined; the core's callers get one.
      return entries.sort(byCodeUnits);
    },

    async remove(path) {
      const located = locate(path, false);
      if (located.at !== 'inside') return;
      const { names } = located;
      const notFile = (cause?: unknown) =>
        new Error(`Cannot remove ${path}: it is not a file`, { cause });
      if (names.length === 0) throw notFile();
      const name = names[names.length - 1];
      let folder: FileSystemDirectoryHandle;
      try {
        folder = await folderAt(names.slice(0, -1), false);
      } catch (error) {
        if (isMissing(error)) return;
        throw error;
      }
      try {
        // The kind first: `removeEntry` would remove an empty folder too.
        await folder.getFileHandle(name);
      } catch (error) {
        if (isTypeMismatch(error)) throw notFile(error);
        if (isMissing(error)) return;
        throw error;
      }
      try {
        await folder.removeEntry(name);
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    },
  };
}
