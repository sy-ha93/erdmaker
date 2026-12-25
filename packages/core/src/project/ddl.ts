import { exportDdl } from '../ddl/export.js';
import {
  ddlPrerequisites,
  type DdlPrerequisites,
} from '../ddl/prerequisites.js';
import type { DdlDialect, DdlExport } from '../ddl/types.js';
import type { FileSystemAdapter } from '../fs/adapter.js';
import type { Issue } from '../model/types.js';
import { type ModelResult, readProject } from './validate.js';

/**
 * The result of `exportDdlProject` (F06 FR-01): the values of
 * `validateProject`, and the export of each model without errors of its
 * own (`P01` and `P02` do not matter here; the CLI looks at them).
 */
export interface DdlProjectResult {
  issues: Issue[];
  /** `prerequisites`: only when the database must have something first. */
  models: (ModelResult & {
    ddl?: DdlExport;
    prerequisites?: DdlPrerequisites;
  })[];
}

/**
 * `validateProject`, and `exportDdl` in `dialect` with the positions of
 * `loadModel` for each model whose own issues have no error; a model with
 * an error has no `ddl` key. Each model is read once. The adapter's
 * failures reject.
 */
export function exportDdlProject(
  fs: FileSystemAdapter,
  dir: string,
  dialect: DdlDialect,
): Promise<DdlProjectResult> {
  return readProject(fs, dir, ({ result, loaded }) => {
    if (result.issues.some((issue) => issue.severity === 'error')) {
      return result;
    }
    const ddl = exportDdl(loaded.model, dialect, loaded.positions);
    const prerequisites = ddlPrerequisites(loaded.model, dialect);
    return prerequisites.schemas.length + prerequisites.types.length === 0
      ? { ...result, ddl }
      : { ...result, ddl, prerequisites };
  });
}
