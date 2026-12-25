import { expect } from 'vitest';
import { createEditor } from '../../command/editor.js';
import { ddlAlter } from '../../ddl-alter/alter.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { keysOf } from '../../ddl-alter/pairs.js';
import { exportDdl, exportPhysical } from '../../ddl/export.js';
import { importDdl } from '../../ddl-import/import.js';
import type { ReadonlyModel } from '../../model/types.js';
import { syntheticDdl, syntheticSchema } from '../ddl-import/synthetic.js';
import { changeAtRandom } from '../random-changes.js';

type Dialect = 'mysql' | 'postgresql';

/** Whether the model has DDL, and MySQL takes it: one counting column at most, which starts a key, and no text is in one. */
function loads(model: ReadonlyModel, dialect: Dialect): boolean {
  let fits = false;
  exportPhysical(model, ddlDialects[dialect], ({ tables }) => {
    fits = true;
    if (dialect === 'postgresql') return '';
    for (const table of tables) {
      const keys = keysOf(table);
      const counting = table.columns.filter(({ type }) =>
        /auto_increment/i.test(type),
      );
      fits &&= counting.length < 2;
      for (const { name, type } of table.columns) {
        if (/auto_increment/i.test(type)) {
          fits &&= keys.some(({ columns }) => columns[0] === name);
        }
        if (/text|blob|json/i.test(type)) {
          fits &&= !keys.some(({ columns }) => columns.includes(name));
        }
      }
    }
    return '';
  });
  return fits;
}

/** Two versions of a model, the later made of the earlier by random changes. */
export function versions(
  dialect: Dialect,
  seed: number,
): { before: ReadonlyModel; after: ReadonlyModel } {
  const { model } = importDdl(
    syntheticDdl(syntheticSchema(seed, 12), dialect),
    dialect,
    { subjectAreas: false },
  );
  const editor = createEditor(model!);
  expect(
    changeAtRandom(editor, seed, 50, true, (model) => loads(model, dialect)),
  ).toBeGreaterThan(15);
  return { before: model!, after: editor.model };
}

export function ddlOf(model: ReadonlyModel, dialect: Dialect): string {
  const { text, issues } = exportDdl(model, ddlDialects[dialect]);
  expect(issues.filter(({ severity }) => severity === 'error')).toEqual([]);
  return text;
}

/** The draft as a person runs it who wants every `DROP`. */
export function alterText(
  before: ReadonlyModel,
  after: ReadonlyModel,
  dialect: Dialect,
): string {
  const { text } = ddlAlter(before, after, dialect);
  expect(text).not.toBe('');
  return text.replace(/^-- ((?:ALTER|DROP) .*;)$/gm, '$1');
}
