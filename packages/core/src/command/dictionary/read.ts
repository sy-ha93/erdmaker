import type { DataType, DefaultValue, Scope } from '../../model/types.js';
import { isJsonNumber } from '../../validate/json-value.js';
import { field, ownStrings } from '../../validate/plain.js';
import { ABBREVIATION_LIMIT } from './text.js';

/** The eleven bases of a type in the format. */
type Base = DataType extends { base: infer B } ? B : never;

/** The three kinds of dictionary entry, each a namespace of its own (format rule 1). */
export type DictionaryKind = 'word' | 'term' | 'domain';

/** The list of a dictionary item's data that holds each kind. */
export const LIST_KEYS: ReadonlyMap<
  DictionaryKind,
  'words' | 'terms' | 'domains'
> = new Map([
  ['word', 'words'],
  ['term', 'terms'],
  ['domain', 'domains'],
]);

/** The key of the list of `kind` in a dictionary item's data. */
export const listKeyOf = (
  kind: DictionaryKind,
): 'words' | 'terms' | 'domains' => LIST_KEYS.get(kind)!;

/** Whether `value` is an object that is not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The id of a dictionary entry when it is one that reads (F05 FR-03, the
 * table): a word or a term is an object whose `id` and `name` are strings,
 * a domain an object whose `id` is a string. An entry that does not read is
 * as absent everywhere: in the index of the queries, in the targets of the
 * commands and for `id-taken` (FR-03 "같은 거름", FR-09). Reads own data
 * properties only, never a getter; never throws.
 */
export function readEntryId(
  kind: DictionaryKind,
  entry: unknown,
): string | undefined {
  if (!isRecord(entry)) return undefined;
  const id = field(entry, 'id');
  if (typeof id !== 'string') return undefined;
  if (kind !== 'domain' && typeof field(entry, 'name') !== 'string') {
    return undefined;
  }
  return id;
}

/**
 * The list of `kind` in a dictionary item's data, as a command may change
 * it (F05 FR-01, FR-09): `absent` when the data is an object without that
 * own key, the list when it is an array, `malformed` when the data is not
 * an object or the list not an array. Never throws.
 */
export function editableList(
  data: unknown,
  kind: DictionaryKind,
): readonly unknown[] | 'absent' | 'malformed' {
  if (!isRecord(data)) return 'malformed';
  const list = field(data, listKeyOf(kind));
  if (list === undefined) {
    return Object.hasOwn(data, listKeyOf(kind)) ? 'malformed' : 'absent';
  }
  return Array.isArray(list) ? list : 'malformed';
}

/** A string field (FR-03: a term's `domain`, an attribute's `term` and `domain`). */
export function readText(value: unknown, key: string): string | undefined {
  const found = field(value, key);
  return typeof found === 'string' ? found : undefined;
}

/** FR-03: a word's `abbreviation` is a string of 1 to 100 code units. */
export function readAbbreviation(word: unknown): string | undefined {
  const found = readText(word, 'abbreviation');
  return found !== undefined &&
    found.length >= 1 &&
    found.length <= ABBREVIATION_LIMIT
    ? found
    : undefined;
}

/** FR-03: a term's `words` is an array of one or more entries that are all strings. */
export function readTermWords(term: unknown): string[] | undefined {
  const found = ownStrings(field(term, 'words'));
  return found !== undefined && found.length > 0 ? found : undefined;
}

/** FR-03: a term's `physicalName` is a string that is not empty. */
export function readPhysicalName(term: unknown): string | undefined {
  const found = readText(term, 'physicalName');
  return found === undefined || found === '' ? undefined : found;
}

const BASES: ReadonlySet<string> = new Set<Base>([
  'string',
  'integer',
  'decimal',
  'float',
  'boolean',
  'date',
  'time',
  'datetime',
  'binary',
  'json',
  'uuid',
]);

const countAtLeast = (value: unknown, least: number): value is number =>
  Number.isSafeInteger(value) && (value as number) >= least;

/**
 * FR-03: a type (a domain's, or an attribute's own when it has no domain)
 * is an object whose `base` is one of the eleven of the format; `length`
 * and `precision` are kept when they are safe integers of 1 or more,
 * `scale` when it is one of 0 or more; every other key is dropped. A new
 * object each time.
 */
export function readDataType(value: unknown): DataType | undefined {
  if (!isRecord(value)) return undefined;
  const base = field(value, 'base');
  if (typeof base !== 'string' || !BASES.has(base)) return undefined;
  const type: DataType = { base: base as Base };
  const length = field(value, 'length');
  if (countAtLeast(length, 1)) type.length = length;
  const precision = field(value, 'precision');
  if (countAtLeast(precision, 1)) type.precision = precision;
  const scale = field(value, 'scale');
  if (countAtLeast(scale, 0)) type.scale = scale;
  return type;
}

/** FR-03: `physicalTypes[dbms]`, `physical.types[dbms]` is an own data property holding a string that is not empty. */
export function readPhysicalType(
  types: unknown,
  dbms: string,
): string | undefined {
  if (!isRecord(types)) return undefined;
  const found = field(types, dbms);
  return typeof found === 'string' && found !== '' ? found : undefined;
}

/**
 * A `default` as the format's `defaultValue` holds it: a string, a number
 * the format can hold (`isJsonNumber`), a boolean, or an object whose one
 * own key is `expression`, a string that is not empty (a new object).
 * `undefined` for anything else. Never calls a getter; never throws.
 */
export function readDefaultValue(value: unknown): DefaultValue | undefined {
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return value;
    case 'number':
      return isJsonNumber(value) ? value : undefined;
  }
  if (!isRecord(value)) return undefined;
  const expression = field(value, 'expression');
  if (typeof expression !== 'string' || expression === '') return undefined;
  try {
    return Reflect.ownKeys(value).length === 1 ? { expression } : undefined;
  } catch {
    return undefined; // a Proxy whose trap throws
  }
}

const SCOPES: ReadonlySet<string> = new Set(['both', 'logical', 'physical']);

/** FR-03: an entity's or an attribute's `scope` is `both`, `logical` or `physical`. */
export function readScope(value: unknown): Scope | undefined {
  return typeof value === 'string' && SCOPES.has(value)
    ? (value as Scope)
    : undefined;
}
