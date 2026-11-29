import { readScope, readText } from '../command/dictionary/read.js';
import type { Scope } from '../model/types.js';
import { field, listed } from '../validate/plain.js';

/** An item of a model list: its file and its data, read without getters. */
export interface ReadItem {
  readonly file: string;
  readonly data: unknown;
}

/** The items of the list `key` of the model that have a file name. */
export function itemsOf(model: unknown, key: string): ReadItem[] {
  const out: ReadItem[] = [];
  for (const item of listed(field(model, key))) {
    const file = field(item, 'file');
    if (typeof file === 'string') out.push({ file, data: field(item, 'data') });
  }
  return out;
}

/** FR-03: the scope of a value, or `fallback` when it has none. */
export const scopeOf = (value: unknown, fallback: Scope): Scope =>
  readScope(field(value, 'scope')) ?? fallback;

/** `physical.name` when it is a text that is not empty. */
export function physicalNameOf(value: unknown): string | undefined {
  const name = readText(field(value, 'physical'), 'name');
  return name === '' ? undefined : name;
}

/** FR-03: an entity's `physical.schema`; `""` is the same as none. */
export function schemaOf(entity: unknown): string | undefined {
  const schema = readText(field(entity, 'physical'), 'schema');
  return schema === '' ? undefined : schema;
}

/** The names of the manifest's schemas whose role is `linked` (FR-03). */
export function linkedSchemas(manifest: unknown): Set<string> {
  const out = new Set<string>();
  for (const schema of listed(field(manifest, 'schemas'))) {
    const name = readText(schema, 'name');
    if (name !== undefined && field(schema, 'role') === 'linked') out.add(name);
  }
  return out;
}

/** Whether the attribute has a `migratedFrom` with an entry (FR-04). */
export const isMigrated = (attribute: unknown): boolean =>
  listed(field(attribute, 'migratedFrom')).length > 0;
