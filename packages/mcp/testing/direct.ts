import {
  createEditor,
  loadModel,
  writeChanges,
  type FileSystemAdapter,
} from '@erdmaker/core';
import { memoryFs, readAll, type Files } from './files.js';

/**
 * FR-13 3: `files` (the model in the opened folder) with each list of
 * `commandLists` applied in turn by the core alone, `loadModel` →
 * `createEditor` → one `batch` → `writeChanges`; every file afterwards.
 * Throws when the core refuses a list.
 */
export async function applyDirect(
  files: Readonly<Files>,
  commandLists: readonly (readonly unknown[])[],
): Promise<Files> {
  const fs = memoryFs(files);
  for (const commands of commandLists) {
    const { model } = await loadModel(fs, '');
    const result = createEditor(model).execute({ type: 'batch', commands });
    if (!result.ok) {
      throw new Error(`The core refused the commands: ${result.message}`);
    }
    await writeChanges(fs, model, result.model);
  }
  return readAll(fs);
}

/** Every file of `fs` but those whose path starts with `prefix`. */
export async function filesWithout(
  fs: FileSystemAdapter,
  prefix: string,
): Promise<Files> {
  return Object.fromEntries(
    Object.entries(await readAll(fs)).filter(
      ([path]) => !path.startsWith(prefix),
    ),
  );
}
