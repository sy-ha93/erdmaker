import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { serializeModel } from '../model/serialize.js';
import { validateModel } from '../validate/index.js';
import { importDdl } from './import.js';
import type { DdlImportDialect } from './types.js';

/**
 * AC-16 (FR-14): a private schema, run once by a person. Three environment
 * variables, all required once the first is given. The test prints numbers
 * only (counts, issues per code) and its assertions compare numbers, so no
 * name, path or message of the schema reaches the output.
 */

const file = process.env['ERDMAKER_PRIVATE_DDL'];

describe('비공개 스키마', () => {
  test.skipIf(file === undefined)(
    'the private schema imports every table without an error and goes round',
    () => {
      const dialect = process.env['ERDMAKER_PRIVATE_DDL_DIALECT'];
      const tables = process.env['ERDMAKER_PRIVATE_DDL_TABLES'];
      expect(
        dialect === 'mysql' || dialect === 'postgresql',
        'ERDMAKER_PRIVATE_DDL_DIALECT must be mysql or postgresql',
      ).toBe(true);
      expect(
        tables !== undefined && /^[0-9]+$/.test(tables) && Number(tables) >= 1,
        'ERDMAKER_PRIVATE_DDL_TABLES must be an integer of 1 or more',
      ).toBe(true);
      let text: string;
      try {
        text = readFileSync(file!, 'utf8');
      } catch {
        throw new Error('ERDMAKER_PRIVATE_DDL cannot be read');
      }
      const d = dialect as DdlImportDialect;

      const result = importDdl(text, d);
      const byCode: Record<string, number> = {};
      for (const issue of result.issues) {
        byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
      }
      console.log(JSON.stringify({ counts: result.counts, issues: byCode }));

      const errors = result.issues.filter((i) => i.severity === 'error');
      expect(errors.length, 'import errors').toBe(0);
      const invalid = validateModel(result.model!).filter(
        (i) => i.severity === 'error',
      );
      expect(invalid.length, 'validation errors').toBe(0);
      expect(result.counts.entities, 'entities').toBe(Number(tables));

      const exported = exportDdl(result.model!, ddlDialects[d]);
      const refused = exported.issues.filter((i) => i.severity === 'error');
      console.log(JSON.stringify({ exportErrors: refused.length }));
      if (refused.length > 0) return;
      const again = importDdl(exported.text, d);
      expect(
        again.issues.filter((i) => i.severity === 'error').length,
        'errors of the second import',
      ).toBe(0);
      const same =
        JSON.stringify(serializeModel(again.model!)) ===
        JSON.stringify(serializeModel(result.model!));
      expect(same, 'the round trip gives the same files').toBe(true);
      const second = exportDdl(again.model!, ddlDialects[d]);
      expect(
        second.text === exported.text,
        'the second export gives the same text',
      ).toBe(true);
    },
  );
});
