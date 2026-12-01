import {
  writeChanges,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';

/** What a refusal of `writeChanges` itself starts with (FR-11). */
const REFUSED = 'Cannot save: ';

/**
 * A save the core refused because of the files as they are (FR-11): a file
 * not part of the model where one is to be written, or two paths that
 * differ only in letter case. The server gives it as `io`; its message is
 * the core's and the core's error is its `cause`.
 */
export class SaveRefused extends Error {
  constructor(cause: Error) {
    super(cause.message, { cause });
    this.name = 'SaveRefused';
  }
}

/**
 * Writes the model the way the core does: the one place of the server that
 * writes model files, shared by `apply_changeset` and the auto-apply of the
 * edit tools (FR-13 2). A refusal of `writeChanges` itself (an `Error`
 * that is not a `TypeError`, its message starting with `Cannot save: `)
 * becomes a `SaveRefused`; a `TypeError` (wrong arguments) and anything
 * else pass on as they are.
 */
export async function saveModel(
  fs: FileSystemAdapter,
  before: ReadonlyModel,
  after: ReadonlyModel,
): Promise<{ written: string[]; removed: string[] }> {
  try {
    return await writeChanges(fs, before, after);
  } catch (error) {
    if (
      error instanceof Error &&
      !(error instanceof TypeError) &&
      error.message.startsWith(REFUSED)
    ) {
      throw new SaveRefused(error);
    }
    throw error;
  }
}
