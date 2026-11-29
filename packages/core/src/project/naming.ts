import { checkNaming } from '../command/dictionary/naming.js';
import type { NamingReport } from '../command/dictionary/types.js';
import type { FileSystemAdapter } from '../fs/adapter.js';
import type { Issue } from '../model/types.js';
import { type ModelResult, readProject } from './validate.js';

/**
 * The result of `checkNamingProject` (F05 FR-08): the values of
 * `validateProject`, and the naming report of each model without errors of
 * its own (`P01` and `P02` do not matter here; the CLI looks at them).
 */
export interface NamingProjectResult {
  issues: Issue[];
  models: (ModelResult & { naming?: NamingReport })[];
}

/**
 * `validateProject`, and `checkNaming` with the positions of `loadModel`
 * for each model whose own issues have no error; a model with an error has
 * no `naming` key. Each model is read once. The adapter's failures reject.
 */
export function checkNamingProject(
  fs: FileSystemAdapter,
  dir: string,
): Promise<NamingProjectResult> {
  return readProject(fs, dir, ({ result, loaded }) =>
    result.issues.some((issue) => issue.severity === 'error')
      ? result
      : { ...result, naming: checkNaming(loaded.model, loaded.positions) },
  );
}
