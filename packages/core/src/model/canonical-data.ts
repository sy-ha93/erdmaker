import type { SchemaName } from '../schema/ajv.js';
import { rootSchema } from '../schema/resolve.js';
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
 */
export function canonicalData(
  file: string,
  data: unknown,
  schema: SchemaName,
): unknown {
  return plain(canonical(file, data, rootSchema(schema)));
}
