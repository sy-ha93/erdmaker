import {
  importDdl,
  loadModel,
  writeModel,
  type FileSystemAdapter,
  type LoadResult,
} from '@erdmaker/core';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../../core/src/testing/ddl-import/synthetic.js';
import { memoryFs } from './files.js';

export { SYNTHETIC_TABLES };

/** How long making the large model may take (plan 2.11): the hook's own limit. */
export const LARGE_SETUP_MS = 120_000;

/** How long one test over the large model may take (FR-14). */
export const LARGE_TEST_MS = 60_000;

/** The large model and what the core reads of it. */
export interface Large {
  fs: FileSystemAdapter;
  loaded: LoadResult;
}

/**
 * FR-14 "큰 모델": the 363 tables of F07's synthetic schema in PostgreSQL,
 * imported and written by the built core into a memory adapter (the model
 * is the opened folder), and the core's own reading of it.
 */
export async function largeModel(): Promise<Large> {
  const text = syntheticDdl(
    syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES),
    'postgresql',
  );
  const imported = importDdl(text, 'postgresql', { modelId: 'large' });
  if (imported.model === undefined) {
    throw new Error('The synthetic schema did not import');
  }
  const fs = memoryFs({});
  await writeModel(fs, imported.model);
  return { fs, loaded: await loadModel(fs, '') };
}
