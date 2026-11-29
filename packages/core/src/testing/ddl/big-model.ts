import type {
  AttributeData,
  DataType,
  EntityData,
  Model,
  RelationshipData,
} from '../../model/types.js';
import { ddlModel } from './models.js';

/** The logical types of the thirteen plain columns, in turn. */
const TYPES: readonly DataType[] = [
  { base: 'string', length: 50 },
  { base: 'integer' },
  { base: 'decimal', precision: 15, scale: 2 },
  { base: 'date' },
  { base: 'datetime' },
  { base: 'boolean' },
  { base: 'string', length: 200 },
];

const KEY: DataType = { base: 'integer' };

/**
 * The model of F06 FR-14 and AC-13: `n` entities `e<i>` of 15 attributes
 * each (the primary key `id`, thirteen plain columns `a1` to `a13`, and
 * `up`, which for `i > 0` is migrated from `e<i-1>.id` through the
 * non-identifying relationship `r<i>`), a primary key and one `inversion`
 * key on `a1` each, and `n - 1` relationships. Every entity and attribute
 * has a physical name and a type, so the export has no issue. Built in
 * memory, frozen all the way down.
 */
export function bigDdlModel(n: number): Model {
  const entities: EntityData[] = [];
  const relationships: RelationshipData[] = [];
  for (let i = 0; i < n; i += 1) {
    const attributes: AttributeData[] = [
      {
        id: 'id',
        name: `E${i} 번호`,
        physical: { name: `E${i}_ID` },
        type: KEY,
        nullable: false,
      },
    ];
    for (let k = 1; k <= 13; k += 1) {
      attributes.push({
        id: `a${k}`,
        name: `속성 ${k}`,
        physical: { name: `COL_${k}` },
        type: TYPES[k % TYPES.length]!,
      });
    }
    const up: AttributeData = {
      id: 'up',
      name: `위 ${i}`,
      physical: { name: 'UP_ID' },
      type: KEY,
    };
    if (i > 0) {
      up.rolenamed = true;
      up.migratedFrom = [{ relationship: `r${i}`, attribute: 'id' }];
      relationships.push({
        id: `r${i}`,
        kind: 'non-identifying',
        parent: `e${i - 1}`,
        child: `e${i}`,
      });
    }
    attributes.push(up);
    entities.push({
      id: `e${i}`,
      name: `엔터티 ${i}`,
      physical: { name: `T_${i}` },
      attributes,
      keys: [
        { id: 'pk', kind: 'primary', attributes: ['id'] },
        { id: 'ix', kind: 'inversion', attributes: ['a1'] },
      ],
    });
  }
  return ddlModel({ entities, relationships });
}
