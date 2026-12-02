import { resolveType, type ReadonlyModel } from '@erdmaker/core';
import type { Names } from '../state/memory';
import type { Attribute } from './names';

type DataType = NonNullable<Attribute['type']>;

/** `base`, `base(length)`, `base(precision)` or `base(precision,scale)` (appendix E.1). */
export function logicalTypeText(type: DataType): string {
  if (type.length !== undefined) return `${type.base}(${type.length})`;
  if (type.precision === undefined) return type.base;
  return type.scale === undefined
    ? `${type.base}(${type.precision})`
    : `${type.base}(${type.precision},${type.scale})`;
}

/**
 * The DBMS of the physical view: the first `targets` entry's `dbms`, else
 * `''` (appendix E.1: with `''` a valid model always falls back to its
 * logical type).
 */
export function dbmsOf(model: ReadonlyModel): string {
  const dbms: unknown = model.manifest?.data.targets?.[0]?.dbms;
  return typeof dbms === 'string' ? dbms : '';
}

/** The first domain of that ID in dictionary order, as the core indexes them. */
function domainOf(model: ReadonlyModel, id: string) {
  for (const { data } of model.dictionaries) {
    const domain = data.domains?.find((item) => item.id === id);
    if (domain !== undefined) return domain;
  }
  return undefined;
}

/**
 * What the core resolves the attribute's type to for the model's DBMS. The
 * screen's only call of `resolveType` (appendix E.1, P-44): the canvas's
 * type text and the attribute table's second line share it.
 */
function resolvedType(model: ReadonlyModel, attribute: Attribute) {
  return resolveType(model, attribute, dbmsOf(model));
}

/**
 * The attribute table's second type line (FR-15): the physical type's text
 * when the core resolves one, else `undefined`.
 */
export function physicalTypeText(
  model: ReadonlyModel,
  attribute: Attribute,
): string | undefined {
  const resolved = resolvedType(model, attribute);
  return resolved.kind === 'physical' ? resolved.text : undefined;
}

/**
 * An attribute's type text on the canvas (appendix E.1). The logical view
 * shows the domain's name (its ID when the dictionary lacks it), else the
 * logical type; the physical view shows what `resolveType` gives for the
 * model's DBMS. The only caller of `resolveType` in the screen.
 */
export function typeText(
  model: ReadonlyModel,
  attribute: Attribute,
  names: Names,
): string {
  if (names === 'logical') {
    if (attribute.domain !== undefined) {
      return domainOf(model, attribute.domain)?.name ?? attribute.domain;
    }
    return attribute.type === undefined ? '' : logicalTypeText(attribute.type);
  }
  const resolved = resolvedType(model, attribute);
  if (resolved.kind === 'physical') return resolved.text;
  if (resolved.kind === 'logical') return logicalTypeText(resolved.type);
  return '';
}
