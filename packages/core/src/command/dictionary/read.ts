import { field } from '../../validate/plain.js';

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
