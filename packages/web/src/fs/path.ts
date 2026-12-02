/**
 * Paths of the browser adapter (FR-02): normalized as the core's
 * `normalizePath` does, and bounded by the same limits as the core's Node
 * adapter (`packages/core/src/node/fs.ts`), copied here because neither is a
 * public name of the core (decision 8).
 */

/** The longest path string the adapter looks at; longer ones are impossible. */
export const MAX_PATH_LENGTH = 4096;

/** The most folders a path may name below the opened folder. */
export const MAX_PATH_DEPTH = 32;

/** The longest entry name, in UTF-8 bytes, on every system. */
export const MAX_NAME_BYTES = 255;

const encoder = new TextEncoder();

/**
 * The segments of a `/`-separated relative path: empty and `.` segments are
 * dropped and `..` cancels the segment before it. A `..` with nothing to
 * cancel stays at the front. Joined with `/`, the result is the core's
 * `normalizePath`.
 */
export function normalizeSegments(path: string): string[] {
  const out: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..' && out.length > 0 && out[out.length - 1] !== '..') {
      out.pop();
    } else {
      out.push(segment);
    }
  }
  return out;
}

/** `normalizeSegments` joined with `/`. */
export const normalizePath = (path: string) =>
  normalizeSegments(path).join('/');

/** Whether no entry can have this name: a NUL, a backslash, or more than 255 UTF-8 bytes. */
export function isImpossibleName(name: string): boolean {
  return (
    name.includes('\0') ||
    name.includes('\\') ||
    encoder.encode(name).length > MAX_NAME_BYTES
  );
}

/** A path in a message, cut to 200 characters. */
export const shownPath = (path: string) =>
  path.length > 200 ? `${path.slice(0, 200)}…` : path;

/** Where a path leads. */
export type Located =
  /** Below the opened folder: the folders, then the last entry (none for the folder itself). */
  | { at: 'inside'; names: string[] }
  /** Normalized, it starts with `..`. */
  | { at: 'outside' }
  /** No entry can have it; `error` is what a write throws. */
  | { at: 'impossible'; error: TypeError };

const impossible = (message: string): Located => ({
  at: 'impossible',
  error: new TypeError(message),
});

/**
 * Where `path` leads. `folder` says the path names a folder (for `list`), so
 * all its segments count as folders; otherwise the last one is the entry.
 * A path that cannot exist is found before one outside the opened folder.
 */
export function locate(path: string, folder: boolean): Located {
  // Bounded first, so splitting it stays cheap.
  if (path.length > MAX_PATH_LENGTH) {
    return impossible(
      `Cannot write ${shownPath(path)}: its path is longer than ${MAX_PATH_LENGTH} characters`,
    );
  }
  if (path.includes('\0')) {
    return impossible(`A path cannot hold a NUL character: ${path}`);
  }
  if (path.includes('\\')) {
    return impossible(`A path cannot hold a backslash: ${path}`);
  }
  const long = path.split('/').find(isImpossibleName);
  if (long !== undefined) {
    return impossible(
      `Cannot write ${path}: the name ${long} is longer than ${MAX_NAME_BYTES} bytes`,
    );
  }
  const names = normalizeSegments(path);
  if (names[0] === '..') return { at: 'outside' };
  const folders = folder ? names.length : names.length - 1;
  if (folders > MAX_PATH_DEPTH) {
    return impossible(
      `Cannot write ${shownPath(path)}: its path has more than ${MAX_PATH_DEPTH} folders`,
    );
  }
  return { at: 'inside', names };
}
