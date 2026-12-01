import { COMMON_DEFS, type CommonName } from './common.js';

/** How the command schemas name a common definition. */
const COMMON_REF = 'urn:erdmaker:format:0.1:common#/$defs/';

/** How a common definition names another (`physicalTypes` names `dbms`). */
const LOCAL_REF = '#/$defs/';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The common definition `ref` names; throws on any other `$ref`. */
function target(ref: string): unknown {
  const name = ref.startsWith(COMMON_REF)
    ? ref.slice(COMMON_REF.length)
    : ref.startsWith(LOCAL_REF)
      ? ref.slice(LOCAL_REF.length)
      : undefined;
  if (name === undefined || !Object.hasOwn(COMMON_DEFS, name)) {
    throw new Error(`Unknown $ref ${ref}`);
  }
  return COMMON_DEFS[name as CommonName];
}

/**
 * A fresh, unfrozen copy of `schema` with every `$ref` replaced by a copy of
 * the common definition it names (decision 2). Keywords beside a `$ref`
 * stay, after the definition's own. The common definitions do not refer to
 * themselves, so this ends.
 */
export function expandRefs(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(expandRefs);
  if (!isObject(schema)) return schema;
  const copy: Json = {};
  if (typeof schema.$ref === 'string') {
    Object.assign(copy, expandRefs(target(schema.$ref)));
  }
  for (const [key, value] of Object.entries(schema)) {
    if (key === '$ref' && typeof value === 'string') continue;
    copy[key] = expandRefs(value);
  }
  return copy;
}
