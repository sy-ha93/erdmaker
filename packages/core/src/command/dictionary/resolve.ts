import { field } from '../../validate/plain.js';
import { noteWork } from '../work.js';
import type { DictionaryIndex } from './dictionary-index.js';
import { readDataType, readPhysicalType, readText } from './read.js';
import type { ResolvedType } from './types.js';

/**
 * `resolveType` over the index (FR-06), in its order: (1) the attribute's
 * own `physical.types[dbms]`; (2) with a `domain` that the index has, the
 * domain's `physicalTypes[dbms]`, else its type, else none; (3) without a
 * `domain`, the attribute's own type; (4) none. A `domain` wins over a
 * `type` written beside it (FR-03); a `dbms` that is not a string skips
 * every DBMS text. The type is a new object each time.
 */
export function resolveWith(
  index: DictionaryIndex,
  attribute: unknown,
  dbms: unknown,
): ResolvedType {
  if (typeof dbms === 'string') {
    const text = readPhysicalType(
      field(field(attribute, 'physical'), 'types'),
      dbms,
    );
    if (text !== undefined)
      return { kind: 'physical', from: 'attribute', text };
  }
  const domainId = readText(attribute, 'domain');
  if (domainId !== undefined) {
    noteWork('dictionary-lookup', 1);
    const domain = index.domains.get(domainId);
    if (domain === undefined) return { kind: 'none' };
    if (typeof dbms === 'string') {
      const text = readPhysicalType(domain.physicalTypes, dbms);
      if (text !== undefined) {
        return { kind: 'physical', from: 'domain', text, domain: domainId };
      }
    }
    return domain.type === undefined
      ? { kind: 'none' }
      : {
          kind: 'logical',
          from: 'domain',
          type: readDataType(domain.type)!,
          domain: domainId,
        };
  }
  const type = readDataType(field(attribute, 'type'));
  return type === undefined
    ? { kind: 'none' }
    : { kind: 'logical', from: 'attribute', type };
}
