import type { SchemaName } from '../schema/ajv.js';
import { rootSchema, type ValueSchema } from '../schema/resolve.js';
import { type Canon, canonical, isCanonContainer } from './canonical.js';

/** `value` as plain JSON data: maps as objects, lists as arrays. */
function plain(value: Canon): unknown {
  if (!isCanonContainer(value)) return value;
  // Recursion bounded: `canonical` refuses data nested past `MAX_NESTING`.
  if (value.kind === 'list') {
    const items: unknown[] = [];
    for (const item of value.items) items.push(plain(item));
    return items;
  }
  const out = {};
  for (const [key, item] of value.entries) {
    // Defined, not assigned: a key `__proto__` stays an own key.
    Object.defineProperty(out, key, {
      value: plain(item),
      writable: true,
      enumerable: true,
      configurable: true,
    });
  }
  return out;
}

/**
 * The data of one item as it is written (F04 FR-09): the writing order and
 * the leaving out of defaults and emptied optional keys that `serializeItem`
 * applies, as plain data. It is the data the written text reads back as, so
 * checking it against the schema answers whether `loadModel` would take the
 * file, without writing the text. Throws as `canonical` does (a `TypeError`
 * for data nested past `MAX_NESTING`).
 *
 * Precondition: `data` is JSON data (records, arrays, strings, finite
 * numbers, booleans, `null`), as `canonical` requires. Other values are not
 * checked: a value that is not an object (`undefined`, a function, a
 * bigint, a non-finite number) is passed through as it is, and an object
 * that is not a plain record (a `Date`, a `Map`) is read as a record of its
 * own enumerable keys. For such data the answer says nothing about whether
 * the item would load back.
 */
export function canonicalData(
  file: string,
  data: unknown,
  schema: SchemaName,
): unknown {
  return plain(canonical(file, data, rootSchema(schema)));
}

/**
 * One value as it is written at the schema position `at` (F04 FR-03 6):
 * a record's keys in the order of its schema, a map's in its own order,
 * defaults left out below it, as new plain data. The same precondition and
 * the same `TypeError` as `canonicalData`.
 */
export function canonicalValue(data: unknown, at: ValueSchema): unknown {
  return plain(canonical('', data, at));
}
