import { indexOf } from '../command/dictionary/index-cache.js';
import type { ReadonlyModel } from '../model/types.js';
import { columnType } from './column-type.js';
import { checkDialect } from './dialect-check.js';
import type { DdlDialect } from './types.js';

type Attribute =
  ReadonlyModel['entities'][number]['data']['attributes'][number];

/**
 * The type `exportDdl` writes for an attribute of `model` in `dialect`:
 * a foreign key's without what makes values. `undefined` when it has none
 * or the dialect cannot express it.
 */
export function ddlTypes(
  model: ReadonlyModel,
  dialect: DdlDialect,
): (attribute: Attribute) => string | undefined {
  const checked = checkDialect(dialect);
  if ('malformed' in checked) throw new TypeError(checked.malformed);
  const index = indexOf(model);
  return (attribute) =>
    columnType(
      checked.dialect,
      index,
      attribute,
      { file: '', index: 0, entity: '', attribute: attribute.id },
      [],
    )?.text;
}
