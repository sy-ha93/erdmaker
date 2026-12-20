/** Data being changed in place, field by field. */
export type Fields = Record<string, unknown>;

/**
 * The one nested record a `*.update` changes key by key: its field, and
 * each `unset` name that points inside it with the key it names.
 */
export interface NestedKeys {
  readonly field: string;
  readonly keys: ReadonlyMap<string, string>;
}

/** `physical`: the nested record of every `*.update` but `layout.update`. */
const PHYSICAL: NestedKeys = {
  field: 'physical',
  keys: new Map([
    ['physical.name', 'name'],
    ['physical.schema', 'schema'],
    ['physical.types', 'types'],
  ]),
};

const NO_DROPS: ReadonlyMap<string, string> = new Map();

/**
 * Applies a `*.update` to `fields` (spec FR-07): the `unset` names first,
 * then the `set` values, the nested record (`physical`, or what `nested`
 * names: F10's `display`) key by key and every other value whole. A set
 * key in `drops` removes the field it names (an attribute's `domain` and
 * `type`). Only a key the command removed empties the nested record away;
 * an empty one it did not touch stays. `fields` and its nested record are
 * this command's own copies; the names come from the command schema.
 */
export function applyUpdate(
  fields: Fields,
  set: object | undefined,
  unset: readonly string[] | undefined,
  drops: ReadonlyMap<string, string> = NO_DROPS,
  nested: NestedKeys = PHYSICAL,
): void {
  const name = nested.field;
  let emptied = false;
  for (const key of unset ?? []) {
    const inner = nested.keys.get(key);
    if (inner === undefined) {
      delete fields[key];
      continue;
    }
    const record = fields[name] as Fields | undefined;
    if (record && Object.hasOwn(record, inner)) {
      delete record[inner];
      emptied = true;
    }
  }
  const values = (set ?? {}) as Fields;
  // work-ok: the set record of one command
  for (const key of Object.keys(values)) {
    const value = values[key];
    if (key === name) {
      const given = value as Fields;
      if (Object.keys(given).length === 0) continue; // work-ok: the nested set record of one command
      fields[name] = { ...(fields[name] as Fields), ...given }; // work-ok: the nested record of one item and of one command
      continue;
    }
    fields[key] = value;
    const dropped = drops.get(key);
    if (dropped !== undefined) delete fields[dropped];
  }
  const record = fields[name] as Fields | undefined;
  // work-ok: the nested record of one item
  if (emptied && record && Object.keys(record).length === 0) {
    delete fields[name];
  }
}
