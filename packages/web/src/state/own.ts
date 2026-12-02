/**
 * Keyed state read and written by own properties only (FR-12): an area,
 * entity or model folder ID such as `constructor` must not find what a plain
 * object inherits, and `__proto__` must stay a key.
 */
export function own<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return record !== undefined && Object.hasOwn(record, key)
    ? record[key]
    : undefined;
}

/** A copy of `record` with `key` set to `value` as its own property. */
export function withOwn<T>(
  record: Readonly<Record<string, T>>,
  key: string,
  value: T,
): Record<string, T> {
  // A computed key defines an own property, even `__proto__`.
  return { ...record, [key]: value };
}
