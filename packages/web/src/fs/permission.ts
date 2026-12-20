/**
 * The opened folder's write permission (FR-05), under names that do not hold
 * the file API's: the state imports these and never the API itself (FR-19).
 */

/** A folder's write permission. */
export type WriteAccess = 'granted' | 'prompt' | 'denied';

/** Where the folder lives: a folder in the origin private file system can always be written. */
export interface WritePlace {
  readonly opfs?: boolean;
}

const asAccess = (state: PermissionState): WriteAccess =>
  state === 'granted' || state === 'denied' ? state : 'prompt';

/**
 * The folder's write permission, without asking the user. A query that
 * fails is `prompt`: the next edit asks, and a refusal is not made lasting.
 */
export async function writePermission(
  root: FileSystemDirectoryHandle,
  place: WritePlace = {},
): Promise<WriteAccess> {
  if (place.opfs === true) return 'granted';
  try {
    return asAccess(await root.queryPermission({ mode: 'readwrite' }));
  } catch {
    return 'prompt';
  }
}

/**
 * Asks the user for write permission on the folder. The request leaves in
 * this very call, with no await before it, so an edit handler that calls this
 * first keeps the user's activation. Whatever the request gives (a refusal,
 * `NotAllowedError` without activation, a closed prompt), the answer is what
 * the folder says afterwards: `denied` only when the browser keeps it so
 * (FR-05 "청한 뒤의 상태").
 */
export function askWritePermission(
  root: FileSystemDirectoryHandle,
  place: WritePlace = {},
): Promise<WriteAccess> {
  if (place.opfs === true) return Promise.resolve('granted');
  let asked: Promise<unknown>;
  try {
    asked = root.requestPermission({ mode: 'readwrite' });
  } catch (error) {
    asked = Promise.reject(error);
  }
  return asked.then(
    () => writePermission(root),
    () => writePermission(root),
  );
}
