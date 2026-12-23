import { importDdl, serializeModel } from '@erdmaker/core';
import {
  SYNTHETIC_SEED,
  syntheticDdl,
  syntheticSchema,
} from '../../../core/src/testing/ddl-import/synthetic';

/**
 * The 363-table model of F07's synthetic schema as files (path → text),
 * made in the test (plan 2장 15): its DDL imported with no subject-area
 * drafts, then serialized. `schemas: 2` gives the two-schema variant;
 * `tables` another size (F12: 1,000).
 */
export function bigModel(
  schemas: 1 | 2 = 1,
  tables = 363,
): Record<string, string> {
  const ddl = syntheticDdl(
    syntheticSchema(SYNTHETIC_SEED, tables, schemas),
    'postgresql',
  );
  const imported = importDdl(ddl, 'postgresql', {
    modelId: 'big',
    modelName: 'big',
    subjectAreas: false,
  });
  if (imported.model === undefined) {
    throw new Error('The synthetic schema did not import');
  }
  return Object.fromEntries(
    serializeModel(imported.model).map(({ file, text }) => [file, text]),
  );
}
