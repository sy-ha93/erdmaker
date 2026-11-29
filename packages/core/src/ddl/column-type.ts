import type { DictionaryIndex } from '../command/dictionary/dictionary-index.js';
import { resolveWith } from '../command/dictionary/resolve.js';
import type { DataType } from '../model/types.js';
import type { CheckedDialect } from './dialect-check.js';
import { isMigrated } from './read.js';
import { attributeObject, cite } from './text.js';
import type { DdlIssue } from './types.js';

/** FR-04: the bases on which each parameter has a meaning, in the order of the warnings. */
const PARAMETERS: readonly [
  'length' | 'precision' | 'scale',
  ReadonlySet<DataType['base']>,
][] = [
  ['length', new Set(['string', 'binary'])],
  ['precision', new Set(['decimal', 'float', 'time', 'datetime'])],
  ['scale', new Set(['decimal'])],
];

/** A column's type as the export writes it (FR-04). */
export interface ColumnType {
  /** The text that goes into DDL. */
  text: string;
  /** The logical type after the parameters are sorted out; absent for a raw type. */
  mapped?: DataType;
  /** `false` when `mapType` said no key may use the type. */
  keyable: boolean;
  /** For a raw type: the text as written, and the domain whose `physicalTypes` holds it. */
  raw?: { text: string; domain?: string };
}

/** Where the attribute is: its entity's file, its place in `attributes` and the two ids. */
export interface AttributePlace {
  file: string;
  index: number;
  entity: string;
  attribute: string;
}

/** `decimal(precision 70, scale 80)`: the base and the parameters kept (FR-08, `unsupported-type`). */
function described(type: DataType): string {
  const parts: string[] = [];
  for (const [name] of PARAMETERS) {
    const value = type[name];
    if (value !== undefined) parts.push(`${name} ${value}`);
  }
  return parts.length === 0 ? type.base : `${type.base}(${parts.join(', ')})`;
}

/**
 * A copy of `type` with only the parameters that have a meaning for its
 * base (FR-04); `ignored` hears of each other one, in the order of the
 * warnings.
 */
export function keptParameters(
  type: DataType,
  ignored: (name: 'length' | 'precision' | 'scale') => void,
): DataType {
  const kept: DataType = { base: type.base };
  for (const [name, bases] of PARAMETERS) {
    const value = type[name];
    if (value === undefined) continue;
    if (bases.has(kept.base)) kept[name] = value;
    else ignored(name);
  }
  return kept;
}

/**
 * The type of the column of `attribute` (FR-04), with its issues pushed
 * on `issues`: `no-type`; for a raw type of a migrated attribute,
 * `foreignKeyType` and `identity-on-foreign-key`; for a logical type, the
 * parameters that do not apply (`type-parameter-ignored`), then
 * `mapType` with a copy of what is left (`unsupported-type`,
 * `type-approximated`). `undefined` when there is no type to write.
 */
export function columnType(
  dialect: CheckedDialect,
  index: DictionaryIndex,
  attribute: unknown,
  place: AttributePlace,
  issues: DdlIssue[],
): ColumnType | undefined {
  const at = `/attributes/${place.index}`;
  const object = attributeObject(place.attribute, place.entity);
  const resolved = resolveWith(index, attribute, dialect.id);
  if (resolved.kind === 'none') {
    issues.push({
      code: 'no-type',
      severity: 'error',
      file: place.file,
      path: at,
      message: `${object}: no type; give it a domain or a type`,
    });
    return undefined;
  }
  if (resolved.kind === 'physical') {
    const raw: { text: string; domain?: string } = { text: resolved.text };
    if (resolved.domain !== undefined) raw.domain = resolved.domain;
    if (!isMigrated(attribute)) {
      return { text: resolved.text, keyable: true, raw };
    }
    const written = dialect.foreignKeyType(resolved.text);
    if (written.identity) {
      issues.push({
        code: 'identity-on-foreign-key',
        severity: 'warning',
        file: place.file,
        path: at,
        message: `${object}: the type "${cite(written.text)}" generates values, but this column takes its value from the parent; it is exported as written`,
      });
    }
    return { text: written.text, keyable: true, raw };
  }
  const path = `${at}/${resolved.from === 'domain' ? 'domain' : 'type'}`;
  const type = keptParameters(resolved.type, (name) => {
    issues.push({
      code: 'type-parameter-ignored',
      severity: 'warning',
      file: place.file,
      path,
      message: `${object}: ${name} does not apply to ${resolved.type.base}; ignored`,
    });
  });
  const mapping = dialect.mapType({ ...type });
  if ('unsupported' in mapping) {
    issues.push({
      code: 'unsupported-type',
      severity: 'error',
      file: place.file,
      path,
      message: `${object}: ${dialect.id} cannot express ${described(type)}: ${mapping.unsupported}`,
    });
    return undefined;
  }
  if (mapping.note !== undefined) {
    issues.push({
      code: 'type-approximated',
      severity: 'warning',
      file: place.file,
      path,
      message: `${object}: ${mapping.note}`,
    });
  }
  return {
    text: mapping.text,
    mapped: type,
    keyable: mapping.keyable !== false,
  };
}
