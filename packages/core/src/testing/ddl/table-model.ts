import type {
  AttributeData,
  DataType,
  EntityData,
  Model,
  ReferentialAction,
  RelationshipData,
} from '../../model/types.js';
import {
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from './models.js';

/** The dialects the table model is made for. */
export type TableModelDialect = 'postgresql' | 'mysql';

/** The linked schema of the table model: the database's hex with `_linked` (FR-13 3). */
export const linkedSchemaName = (hex: string): string =>
  `erdmaker_${hex}_linked`;

const integer = { base: 'integer' } as const;

/** A column of the appendix A row `type`, named `id` in the model and in DDL. */
const of = (id: string, type: DataType): AttributeData => typed(id, type);

/** A non-null integer attribute. */
const key = (id: string, extra: Partial<AttributeData> = {}): AttributeData =>
  typed(id, integer, { nullable: false, ...extra });

/** An attribute migrated from `parent` through `link`, named `id`. */
const migrated = (
  id: string,
  link: string,
  parent: string,
  type: DataType = integer,
  extra: Partial<AttributeData> = {},
): AttributeData =>
  typed(id, type, {
    rolenamed: true,
    migratedFrom: migratedFrom(link, parent),
    ...extra,
  });

/** An entity with the primary key `id` and the attributes after it. */
const keyed = (
  id: string,
  rest: AttributeData[] = [],
  extra: Partial<EntityData> = {},
): EntityData =>
  table(id, [key('id'), ...rest], { keys: primaryKey('id'), ...extra });

// Every character FR-09 writes in a literal, in one text.
const TRICKY = "it's \\ 한글\r\nline";

/**
 * The table model of FR-13 3 for `dialect`: only what exports without an
 * error. A column for each appendix A row that writes a text, names that
 * are reserved words or hold spaces, Hangul, quotes and a backslash,
 * comments and defaults of every kind, identifying relationships three
 * levels down, a foreign key to an alternate key, one column in two
 * foreign keys, a self reference and a cycle, every referential action of
 * the dialect, a primary key attribute without `nullable`, a table of the
 * linked schema `linkedSchemaName(hex)` and a foreign key to it, and a
 * generated parent key whose child takes it second in its primary key.
 * Frozen all the way down; `validateModel` passes.
 */
export function tableModel(dialect: TableModelDialect, hex: string): Model {
  const linked = linkedSchemaName(hex);
  const entities: EntityData[] = [];
  const relationships: RelationshipData[] = [];

  entities.push(
    table(
      'types',
      [
        typed('id', integer),
        of('s10', { base: 'string', length: 10 }),
        of('s_none', { base: 'string' }),
        of('i', integer),
        of('d15_2', { base: 'decimal', precision: 15, scale: 2 }),
        of('d15', { base: 'decimal', precision: 15 }),
        of('d_none', { base: 'decimal' }),
        of('f_none', { base: 'float' }),
        of('f10', { base: 'float', precision: 10 }),
        of('f30', { base: 'float', precision: 30 }),
        of('b', { base: 'boolean' }),
        of('dt', { base: 'date' }),
        of('t_none', { base: 'time' }),
        of('t3', { base: 'time', precision: 3 }),
        of('ts_none', { base: 'datetime' }),
        of('ts6', { base: 'datetime', precision: 6 }),
        of('bin16', { base: 'binary', length: 16 }),
        of('bin_none', { base: 'binary' }),
        of('j', { base: 'json' }),
        of('u', { base: 'uuid' }),
      ],
      { keys: primaryKey('id') },
    ),
  );

  entities.push(
    table('select', [typed('from', integer), typed('group', integer)]),
    table('order', [typed('where', integer)]),
  );
  if (dialect === 'postgresql') {
    entities.push(
      table('mixed_upper', [typed('a', integer)], {
        physical: { name: 'Mixed' },
      }),
      table('mixed_lower', [typed('a', integer)], {
        physical: { name: 'mixed' },
      }),
    );
  }
  entities.push(
    table(
      'names',
      [
        typed('space', integer, { physical: { name: 'a b' } }),
        typed('hangul', integer, { physical: { name: '한글' } }),
        typed('quotes', integer, { physical: { name: 'q"u`o\'te' } }),
        typed('backslash', integer, { physical: { name: 'back\\slash' } }),
      ],
      { physical: { name: '이름 표' } },
    ),
  );

  const uuid: AttributeData =
    dialect === 'postgresql'
      ? typed(
          'uid',
          { base: 'uuid' },
          {
            default: { expression: 'gen_random_uuid()' },
          },
        )
      : typed(
          'uid',
          { base: 'string', length: 36 },
          {
            default: { expression: 'UUID()' },
          },
        );
  entities.push(
    table(
      'texts',
      [
        key('id'),
        typed(
          'note',
          { base: 'string', length: 40 },
          {
            name: TRICKY,
            default: TRICKY,
          },
        ),
        typed('n', integer, { default: 42 }),
        typed(
          'dec',
          { base: 'decimal', precision: 15, scale: 2 },
          {
            default: 1.5,
          },
        ),
        typed('flag', { base: 'boolean' }, { default: true }),
        typed(
          'made',
          { base: 'datetime' },
          {
            default: { expression: 'CURRENT_TIMESTAMP' },
          },
        ),
        uuid,
      ],
      { name: TRICKY, keys: primaryKey('id') },
    ),
  );

  entities.push(
    table('lv1', [key('k1')], { keys: primaryKey('k1') }),
    table(
      'lv2',
      [key('k1', { migratedFrom: migratedFrom('lv1_lv2', 'k1') }), key('k2')],
      { keys: primaryKey('k1', 'k2') },
    ),
    table(
      'lv3',
      [
        key('k1', { migratedFrom: migratedFrom('lv2_lv3', 'k1') }),
        key('k2', { migratedFrom: migratedFrom('lv2_lv3', 'k2') }),
        key('k3'),
      ],
      { keys: primaryKey('k1', 'k2', 'k3') },
    ),
  );
  relationships.push(
    relationship('lv1_lv2', 'lv1', 'lv2', { kind: 'identifying' }),
    relationship('lv2_lv3', 'lv2', 'lv3', { kind: 'identifying' }),
  );

  const code = { base: 'string', length: 10 } as const;
  entities.push(
    table('ak_parent', [key('id'), typed('code', code, { nullable: false })], {
      keys: [
        { id: 'pk', kind: 'primary', attributes: ['id'] },
        { id: 'ak_code', kind: 'alternate', attributes: ['code'] },
      ],
    }),
    keyed('ak_child', [migrated('pcode', 'ak_ref', 'code', code)]),
  );
  relationships.push(
    relationship('ak_ref', 'ak_parent', 'ak_child', { parentKey: 'ak_code' }),
  );

  entities.push(
    keyed('uni_a'),
    keyed('uni_b'),
    table(
      'uni_c',
      [
        key('id', {
          migratedFrom: [
            { relationship: 'uni_ac', attribute: 'id' },
            { relationship: 'uni_bc', attribute: 'id' },
          ],
        }),
      ],
      { keys: primaryKey('id') },
    ),
  );
  relationships.push(
    relationship('uni_ac', 'uni_a', 'uni_c', { kind: 'identifying' }),
    relationship('uni_bc', 'uni_b', 'uni_c', { kind: 'identifying' }),
  );

  entities.push(
    keyed('node', [migrated('up', 'node_up', 'id')]),
    keyed('mut_a', [migrated('b_id', 'mut_ba', 'id')]),
    keyed('mut_b', [migrated('a_id', 'mut_ab', 'id')]),
  );
  relationships.push(
    relationship('node_up', 'node', 'node'),
    relationship('mut_ba', 'mut_b', 'mut_a'),
    relationship('mut_ab', 'mut_a', 'mut_b'),
  );

  const actions: ReferentialAction[] =
    dialect === 'postgresql'
      ? ['cascade', 'restrict', 'set-null', 'set-default', 'none']
      : ['cascade', 'restrict', 'set-null', 'none'];
  entities.push(keyed('act_parent'));
  for (const action of actions) {
    const id = `act_${action.replace('-', '_')}`;
    entities.push(keyed(id, [migrated('pid', `${id}_ref`, 'id')]));
    relationships.push(
      relationship(`${id}_ref`, 'act_parent', id, {
        referentialIntegrity: { parentDelete: action, parentUpdate: action },
      }),
    );
  }

  entities.push(
    table('ext', [key('ext_id')], {
      physical: { name: 'EXT', schema: linked },
      keys: primaryKey('ext_id'),
    }),
    keyed('uses_ext', [migrated('ext_id', 'ext_ref', 'ext_id')]),
  );
  relationships.push(relationship('ext_ref', 'ext', 'uses_ext'));

  const generated = {
    postgresql: 'bigserial',
    mysql: 'bigint AUTO_INCREMENT',
  };
  entities.push(
    table(
      'auto_parent',
      [key('id', { physical: { name: 'id', types: generated } })],
      { keys: primaryKey('id') },
    ),
    table(
      'auto_child',
      [
        key('seq'),
        key('parent_id', {
          rolenamed: true,
          migratedFrom: migratedFrom('auto_ref', 'id'),
          physical: { name: 'parent_id', types: generated },
        }),
      ],
      { keys: primaryKey('seq', 'parent_id') },
    ),
  );
  relationships.push(
    relationship('auto_ref', 'auto_parent', 'auto_child', {
      kind: 'identifying',
    }),
  );

  return ddlModel({
    id: 'tables',
    schemas: [{ name: linked, role: 'linked' }],
    entities,
    relationships,
  });
}
