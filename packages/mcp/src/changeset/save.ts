import {
  writeChanges,
  type FileSystemAdapter,
  type ReadonlyModel,
} from '@erdmaker/core';

/**
 * Writes the model the way the core does: the one place of the server that
 * writes model files, shared by `apply_changeset` and the auto-apply of the
 * edit tools (FR-13 2).
 */
export function saveModel(
  fs: FileSystemAdapter,
  before: ReadonlyModel,
  after: ReadonlyModel,
): Promise<{ written: string[]; removed: string[] }> {
  return writeChanges(fs, before, after);
}
