import { canonicalValue } from '../../model/canonical-data.js';
import {
  objectSchema,
  rootSchema,
  schemaAt,
  type ValueSchema,
} from '../../schema/resolve.js';
import { field } from '../../validate/plain.js';

/**
 * The values a reconcile compares and copies (F04 FR-03 6), in their
 * canonical form: a record whose key order the schema sets (`type`) is
 * compared without its key order and copied in the schema's order; a map
 * stored in its written order (`physical.types`) keeps its order, which is
 * part of the value. A copy is always new data, never an object of the
 * model. The work here grows with the size of the values, which the work
 * counts leave out (plan decision 3); nothing walks a list of the model.
 */

/** A name field or a type field of an attribute. */
export type ValueField =
  'name' | 'term' | 'physical.name' | 'domain' | 'type' | 'physical.types';

export const NAME_FIELDS: readonly ValueField[] = [
  'name',
  'term',
  'physical.name',
];
export const TYPE_FIELDS: readonly ValueField[] = [
  'domain',
  'type',
  'physical.types',
];
export const VALUE_FIELDS: readonly ValueField[] = [
  'name',
  'term',
  'physical.name',
  'domain',
  'type',
  'physical.types',
];

const POINTERS: Readonly<Record<ValueField, string>> = {
  name: '/$defs/attribute/properties/name',
  term: '/$defs/attribute/properties/term',
  'physical.name': '/$defs/attribute/properties/physical/properties/name',
  domain: '/$defs/attribute/properties/domain',
  type: '/$defs/attribute/properties/type',
  'physical.types': '/$defs/attribute/properties/physical/properties/types',
};

let schemas: Map<ValueField, ValueSchema> | undefined;

function schemaOf(name: ValueField): ValueSchema {
  if (!schemas) {
    const { document } = rootSchema('entity');
    schemas = new Map();
    for (const one of VALUE_FIELDS) {
      schemas.set(one, { schema: schemaAt('entity', POINTERS[one]), document });
    }
  }
  return schemas.get(name)!;
}

let order: readonly string[] | undefined;

/** The keys of an attribute in the order of its schema. */
export function attributeOrder(): readonly string[] {
  if (!order) {
    const keys: string[] = [];
    const shape = objectSchema({
      schema: schemaAt('entity', '/$defs/attribute'),
      document: rootSchema('entity').document,
    });
    // work-ok: the keys of the attribute schema, read once when first asked
    for (const key of shape?.properties.keys() ?? []) keys.push(key);
    order = keys;
  }
  return order;
}

/** The value of `name` in `attribute`, as an own data property; `undefined` when absent. */
export function valueOf(attribute: unknown, name: ValueField): unknown {
  if (name === 'physical.name')
    return field(field(attribute, 'physical'), 'name');
  if (name === 'physical.types') {
    return field(field(attribute, 'physical'), 'types');
  }
  return field(attribute, name);
}

/** A value whose canonical form cannot be made (not JSON data, or nested too deep). */
const UNREADABLE = Symbol('unreadable');

function canon(name: ValueField, value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  try {
    return canonicalValue(value, schemaOf(name));
  } catch {
    return UNREADABLE;
  }
}

/** Deep equality of plain data, the key order of records included. */
function samePlain(a: unknown, b: unknown): boolean {
  const stack: [unknown, unknown][] = [[a, b]];
  while (stack.length > 0) {
    const [x, y] = stack.pop()!;
    if (Object.is(x, y)) continue;
    if (typeof x !== 'object' || typeof y !== 'object') return false;
    if (x === null || y === null) return false;
    if (Array.isArray(x) !== Array.isArray(y)) return false;
    // work-ok: the keys of one value of one attribute, made by canonicalValue
    const xs = Object.keys(x);
    // work-ok: the keys of one value of one attribute, made by canonicalValue
    const ys = Object.keys(y);
    if (xs.length !== ys.length) return false;
    for (let i = 0; i < xs.length; i += 1) {
      if (xs[i] !== ys[i]) return false;
      stack.push([
        (x as Record<string, unknown>)[xs[i]!],
        (y as Record<string, unknown>)[ys[i]!],
      ]);
    }
  }
  return true;
}

/**
 * Whether two values of `name` are the same in their canonical form. A
 * value that has none equals only itself, so a reconcile that writes it
 * once finds it the same the next time.
 */
export function sameValue(name: ValueField, a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return a === b;
  const x = canon(name, a);
  const y = canon(name, b);
  if (x === UNREADABLE || y === UNREADABLE) return a === b;
  return samePlain(x, y);
}

/**
 * A copy of a value of `name` for a target: new data in the canonical form.
 * A value that has none is kept as it is (the end check of the editor then
 * refuses the item, which cannot be written).
 */
export function copyValue(name: ValueField, value: unknown): unknown {
  const made = canon(name, value);
  return made === UNREADABLE ? value : made;
}
