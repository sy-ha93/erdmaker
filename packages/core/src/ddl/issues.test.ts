import { describe, expect, test } from 'vitest';
import { loadModel } from '../model/load.js';
import type {
  AttributeData,
  DataType,
  EntityData,
  Model,
  RelationshipData,
} from '../model/types.js';
import { createMemoryFileSystem } from '../fs/memory.js';
import { validateModel } from '../validate/index.js';
import {
  column,
  type DdlModelParts,
  ddlModel,
  migratedFrom,
  primaryKey,
  relationship,
  table,
  typed,
} from '../testing/ddl/models.js';
import {
  cachedExampleFiles,
  deepFreeze,
  loadFiles,
  snapshotOf,
} from '../testing/editing.js';
import { replaceOnce } from '../testing/example.js';
import { ddlDialects } from './dialects/index.js';
import { exportDdl } from './export.js';
import type { DdlDialect, DdlIssue, DdlIssueCode } from './types.js';

const DIALECTS = ['postgresql', 'mysql'] as const;
type Dialect = (typeof DIALECTS)[number];
const integer = { base: 'integer' } as const;
const HEADER = (dialect: string, id = 'm') =>
  `-- erdmaker DDL export\n-- model: ${id}\n-- dialect: ${dialect}\n`;
const ZERO = {
  tables: 0,
  columns: 0,
  primaryKeys: 0,
  uniqueKeys: 0,
  indexes: 0,
  foreignKeys: 0,
};

const error = (
  code: DdlIssueCode,
  file: string,
  path: string,
  message: string,
): DdlIssue => ({ code, severity: 'error', file, path, message });

const warning = (
  code: DdlIssueCode,
  file: string,
  path: string,
  message: string,
): DdlIssue => ({ code, severity: 'warning', file, path, message });

/** A model of one entity `t` whose attributes are given. */
const one = (
  attributes: AttributeData[],
  extra: Partial<EntityData> = {},
  parts: DdlModelParts = {},
): Model => ddlModel({ entities: [table('t', attributes, extra)], ...parts });

/**
 * `p` (`id`, the primary key) and `c` (`cid`, its primary key, and `pid`
 * migrated from `p.id` through `r`), with the parts given laid over them.
 */
function linked(
  parts: {
    parent?: Partial<AttributeData>;
    child?: Partial<AttributeData>;
    relationship?: Partial<RelationshipData>;
    parentEntity?: Partial<EntityData>;
  } = {},
): Model {
  return ddlModel({
    entities: [
      table(
        'p',
        [
          typed('id', integer, { nullable: false, ...parts.parent }),
          typed('n', integer),
        ],
        { keys: primaryKey('id'), ...parts.parentEntity },
      ),
      table(
        'c',
        [
          typed('cid', integer, { nullable: false }),
          typed('pid', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('r', 'id'),
            ...parts.child,
          }),
        ],
        { keys: primaryKey('cid') },
      ),
    ],
    relationships: [relationship('r', 'p', 'c', parts.relationship)],
  });
}

/** `e` that refers to its own `id` through `self`. */
const selfReference = (
  referentialIntegrity: RelationshipData['referentialIntegrity'],
): Model =>
  ddlModel({
    entities: [
      table(
        'e',
        [
          typed('id', integer, { nullable: false }),
          typed('up', integer, {
            rolenamed: true,
            migratedFrom: migratedFrom('self', 'id'),
          }),
        ],
        { keys: primaryKey('id') },
      ),
    ],
    relationships: [relationship('self', 'e', 'e', { referentialIntegrity })],
  });

/** Two entities `p` and `q` with a primary key each, and the many-to-many `m`. */
function manyToMany(
  extra: Partial<RelationshipData>,
  more: DdlModelParts = {},
): Model {
  return ddlModel({
    entities: [
      table('p', [typed('id', integer, { nullable: false })], {
        keys: primaryKey('id'),
      }),
      table('q', [typed('id', integer, { nullable: false })], {
        keys: primaryKey('id'),
      }),
      ...(more.entities ?? []),
    ],
    relationships: [
      relationship('m', 'p', 'q', { kind: 'many-to-many', ...extra }),
      ...(more.relationships ?? []),
    ],
  });
}

const entityFile = (id: string) => `entities/${id}.yaml`;
const T = entityFile('t');
const DICTIONARY = 'dictionary/standard.yaml';

/** A row of FR-08: the model, the dialect and every issue it gives. */
interface Row {
  model: () => Model;
  dialect: Dialect;
  dialectObject?: DdlDialect;
  issues: DdlIssue[];
}

const long = (character: string, n: number) => character.repeat(n);

// FR-08, a model for each row of the table, in the order of the table.
const ROWS = {
  'model.manifest가 없다': {
    model: () => ddlModel({ noManifest: true, entities: [table('t', [])] }),
    dialect: 'postgresql',
    issues: [
      error(
        'invalid-model',
        'model.yaml',
        '',
        'the model has no model.yaml; DDL is not exported',
      ),
    ],
  },
  'validateModel의 오류가 <n>개': {
    model: () =>
      ddlModel({
        dir: 'shop',
        entities: [
          table('t', [typed('a', integer)]),
          table('u', [typed('a', integer), typed('a', integer)]),
        ],
        relationships: [relationship('r', 'x', 't')],
      }),
    dialect: 'postgresql',
    // Not read: `expectedOf` builds the issues of this row from its model.
    issues: [],
  },
  '방언의 잘못': {
    model: () => one([typed('a', integer)]),
    dialect: 'postgresql',
    dialectObject: { ...ddlDialects.postgresql, id: 'My-SQL' },
    issues: [
      error(
        'internal',
        'model.yaml',
        '',
        'DDL export failed: the dialect is malformed (id)',
      ),
    ],
  },
  '타입이 없다': {
    model: () => one([column('a')]),
    dialect: 'postgresql',
    // Not read: `expectedOf` builds the issues of this row from its model.
    issues: [],
  },
  'mapType이 { unsupported: <이유> }': {
    model: () => one([typed('a', { base: 'string', length: 70000 })]),
    dialect: 'mysql',
    issues: [
      error(
        'unsupported-type',
        T,
        '/attributes/0/type',
        'attribute "a" of entity "t": mysql cannot express string(length 70000): length is over 16383',
      ),
    ],
  },
  'mapType이 note를 줬다': {
    model: () => one([typed('a', { base: 'decimal' })]),
    dialect: 'mysql',
    issues: [
      warning(
        'type-approximated',
        T,
        '/attributes/0/type',
        'attribute "a" of entity "t": decimal without a precision is decimal(10,0) in mysql',
      ),
    ],
  },
  '그 base에 뜻이 없는 매개변수': {
    model: () => one([typed('a', { base: 'integer', length: 3, scale: 2 })]),
    dialect: 'postgresql',
    issues: [
      warning(
        'type-parameter-ignored',
        T,
        '/attributes/0/type',
        'attribute "a" of entity "t": length does not apply to integer; ignored',
      ),
      warning(
        'type-parameter-ignored',
        T,
        '/attributes/0/type',
        'attribute "a" of entity "t": scale does not apply to integer; ignored',
      ),
    ],
  },
  '리터럴 기본값이 아는 타입에 맞지 않는다': {
    model: () =>
      one(
        [
          typed('a', integer, { default: true }),
          typed('b', integer, { default: 1.5 }),
          column('c', { domain: 'd' }),
          column('e', { domain: 'd' }),
        ],
        {},
        { domains: [{ id: 'd', name: 'd', type: integer, default: true }] },
      ),
    dialect: 'postgresql',
    issues: [
      error(
        'default-type',
        DICTIONARY,
        '/domains/0/default',
        'domain "d": a boolean default does not fit the type integer',
      ),
      error(
        'default-type',
        T,
        '/attributes/0/default',
        'attribute "a" of entity "t": a boolean default does not fit the type integer',
      ),
      error(
        'default-type',
        T,
        '/attributes/1/default',
        'attribute "b" of entity "t": the default 1.5 is not an integer, but the type is integer',
      ),
    ],
  },
  '이주된 속성의 날것 타입에 foreignKeyType이 identity를 줬다': {
    model: () =>
      linked({
        parent: {
          physical: {
            name: 'id',
            types: { postgresql: 'bigint GENERATED ALWAYS AS IDENTITY' },
          },
        },
        child: {
          physical: {
            name: 'pid',
            types: { postgresql: 'bigint GENERATED ALWAYS AS IDENTITY' },
          },
        },
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'identity-on-foreign-key',
        entityFile('c'),
        '/attributes/1',
        'attribute "pid" of entity "c": the type "bigint GENERATED ALWAYS AS IDENTITY" generates values, but this column takes its value from the parent; it is exported as written',
      ),
    ],
  },
  'PK에 든 낸 컬럼의 속성이 NULL을 허용한다': {
    model: () =>
      one([typed('a', integer), typed('b', integer, { nullable: true })], {
        keys: primaryKey('a', 'b'),
      }),
    dialect: 'mysql',
    issues: [
      warning(
        'nullable-primary-key',
        T,
        '/attributes/0',
        'attribute "a" of entity "t": in the primary key but allows NULL; exported as NOT NULL',
      ),
      warning(
        'nullable-primary-key',
        T,
        '/attributes/1',
        'attribute "b" of entity "t": in the primary key but allows NULL; exported as NOT NULL',
      ),
    ],
  },
  '엔터티·속성에 physical.name이 없다': {
    model: () =>
      ddlModel({
        entities: [
          {
            id: 't',
            name: 'T',
            attributes: [{ id: 'a', name: 'A', type: integer }],
          },
        ],
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'physical-name-missing',
        T,
        '',
        'entity "t": no physical name; exported as "t"',
      ),
      warning(
        'physical-name-missing',
        T,
        '/attributes/0',
        'attribute "a" of entity "t": no physical name; exported as "a"',
      ),
    ],
  },
  '컬럼이 없는 테이블': {
    model: () =>
      ddlModel({
        entities: [
          table('t', []),
          table('u', [typed('a', integer, { scope: 'logical' })]),
        ],
      }),
    dialect: 'postgresql',
    issues: [
      error(
        'no-columns',
        T,
        '',
        'entity "t": no physical attributes; the export does not write a table without columns',
      ),
      error(
        'no-columns',
        entityFile('u'),
        '',
        'entity "u": no physical attributes; the export does not write a table without columns',
      ),
    ],
  },
  '한 테이블에 같은 컬럼명': {
    model: () =>
      one([
        typed('a', integer, { physical: { name: 'x' } }),
        typed('b', integer, { physical: { name: 'x' } }),
        typed('c', integer, { physical: { name: 'x' } }),
      ]),
    dialect: 'postgresql',
    issues: [
      error(
        'duplicate-name',
        T,
        '/attributes/1',
        'attribute "b" of entity "t": column name "x" is already used by attribute "a"',
      ),
      error(
        'duplicate-name',
        T,
        '/attributes/2',
        'attribute "c" of entity "t": column name "x" is already used by attribute "a"',
      ),
    ],
  },
  '한 이름 공간에 같은 이름': {
    model: () =>
      ddlModel({
        entities: [
          { id: 't', name: 't', attributes: [typed('a', integer)] },
          table('u', [typed('a', integer)], { physical: { name: 't' } }),
        ],
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'physical-name-missing',
        T,
        '',
        'entity "t": no physical name; exported as "t"',
      ),
      error(
        'duplicate-name',
        entityFile('u'),
        '',
        'entity "u": name "t" is already used by entity "t"',
      ),
    ],
  },
  '스키마 단위의 이름이 스키마 없는 쪽과 있는 쪽에 함께 있다': {
    model: () =>
      ddlModel({
        entities: [
          table('a', [typed('x', integer)], { physical: { name: 'T' } }),
          table('b', [typed('x', integer)], {
            physical: { name: 'T', schema: 'public' },
          }),
        ],
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'ambiguous-schema',
        entityFile('a'),
        '',
        'entity "a": name "T" is also used by entity "b" in schema "public"; they clash if "public" is the default schema of the connection',
      ),
    ],
  },
  '이름이 한도를 넘는다': {
    model: () =>
      ddlModel({
        entities: [
          table('t', [
            typed('a', integer, { physical: { name: long('x', 64) } }),
          ]),
          table('u', [typed('a', integer, { nullable: false })], {
            physical: { name: long('U', 61), schema: long('s', 64) },
            keys: primaryKey('a'),
          }),
          table('v', [typed('a', integer)], {
            physical: { name: 'V', schema: long('s', 64) },
          }),
        ],
      }),
    dialect: 'postgresql',
    issues: [
      error(
        'identifier-too-long',
        T,
        '/attributes/0',
        `attribute "a" of entity "t": name "${long('x', 50)}…" is 64 bytes long; postgresql allows 63`,
      ),
      error(
        'identifier-too-long',
        entityFile('u'),
        '/keys/0',
        `key "pk" of entity "u": name "${long('U', 50)}…" is 64 bytes long; postgresql allows 63; it is made of the table name and the id: give it a physical name`,
      ),
      error(
        'identifier-too-long',
        entityFile('u'),
        '/physical/schema',
        `entity "u": name "${long('s', 50)}…" is 64 bytes long; postgresql allows 63`,
      ),
      error(
        'identifier-too-long',
        entityFile('v'),
        '/physical/schema',
        `entity "v": name "${long('s', 50)}…" is 64 bytes long; postgresql allows 63`,
      ),
    ],
  },
  '쓸 수 없는 이름': {
    model: () =>
      ddlModel({
        entities: [
          table(
            't',
            [
              typed('a', integer, { physical: { name: 'x😀' } }),
              typed('b', integer),
            ],
            {
              physical: { name: 't', schema: 's ' },
              keys: [
                {
                  id: 'ix',
                  kind: 'inversion',
                  attributes: ['b'],
                  physical: { name: 'Primary' },
                },
              ],
            },
          ),
        ],
      }),
    dialect: 'mysql',
    issues: [
      error(
        'identifier-not-allowed',
        T,
        '/attributes/0',
        'attribute "a" of entity "t": mysql does not allow the name "x😀": it has a character outside the Basic Multilingual Plane',
      ),
      error(
        'identifier-not-allowed',
        T,
        '/keys/0',
        'key "ix" of entity "t": mysql does not allow the name "Primary": it is reserved for the primary key',
      ),
      error(
        'identifier-not-allowed',
        T,
        '/physical/schema',
        'entity "t": mysql does not allow the name "s ": it ends with a space',
      ),
    ],
  },
  '주석이 한도를 넘는다': {
    model: () =>
      one([typed('a', integer, { name: long('n', 1025) })], {
        name: long('m', 2049),
      }),
    dialect: 'mysql',
    issues: [
      error(
        'comment-too-long',
        T,
        '/attributes/0/name',
        'attribute "a" of entity "t": the name is 1025 characters long; mysql allows a comment of 1024',
      ),
      error(
        'comment-too-long',
        T,
        '/name',
        'entity "t": the name is 2049 characters long; mysql allows a comment of 2048',
      ),
    ],
  },
  'U+0000이나 짝 없는 서로게이트': {
    model: () =>
      one(
        [
          typed('a', integer, {
            name: 'a\u0000',
            default: { expression: 'x\ud800' },
          }),
          typed('b', integer, {
            physical: { name: 'b', types: { mysql: 'int\u0000' } },
          }),
          column('c', { domain: 'd' }),
        ],
        {},
        {
          domains: [
            {
              id: 'd',
              name: 'd',
              type: { base: 'string', length: 9 },
              default: 'x\u0000',
            },
          ],
        },
      ),
    dialect: 'mysql',
    issues: [
      error(
        'unencodable-text',
        DICTIONARY,
        '/domains/0/default',
        'domain "d": default holds a character that cannot be written to DDL',
      ),
      error(
        'unencodable-text',
        T,
        '/attributes/0/default/expression',
        'attribute "a" of entity "t": default/expression holds a character that cannot be written to DDL',
      ),
      error(
        'unencodable-text',
        T,
        '/attributes/0/name',
        'attribute "a" of entity "t": name holds a character that cannot be written to DDL',
      ),
      error(
        'unencodable-text',
        T,
        '/attributes/1/physical/types/mysql',
        'attribute "b" of entity "t": physical/types/mysql holds a character that cannot be written to DDL',
      ),
    ],
  },
  '물리 키에 logical 속성': {
    model: () =>
      one(
        [
          typed('a', integer, { nullable: false }),
          typed('b', integer, { scope: 'logical' }),
        ],
        { keys: [{ id: 'pk', kind: 'primary', attributes: ['a', 'b'] }] },
      ),
    dialect: 'postgresql',
    issues: [
      error(
        'key-column',
        T,
        '/keys/0/attributes/1',
        'key "pk" of entity "t": attribute "b" is logical only, so the key has no column for it',
      ),
    ],
  },
  '키의 컬럼 타입이 keyable: false': {
    model: () =>
      one(
        [
          typed('a', { base: 'string' }, { nullable: false }),
          typed('b', { base: 'json' }),
        ],
        {
          keys: [
            { id: 'pk', kind: 'primary', attributes: ['a'] },
            { id: 'ak', kind: 'alternate', attributes: ['b'] },
          ],
        },
      ),
    dialect: 'mysql',
    issues: [
      error(
        'key-type',
        T,
        '/keys/0/attributes/0',
        'key "pk" of entity "t": mysql cannot index the type longtext of attribute "a"',
      ),
      error(
        'key-type',
        T,
        '/keys/1/attributes/0',
        'key "ak" of entity "t": mysql cannot index the type json of attribute "b"',
      ),
    ],
  },
  '참조되는 부모 키가 logical': {
    model: () =>
      linked({
        parent: { scope: 'logical' },
        parentEntity: {
          keys: [
            { id: 'pk', kind: 'primary', attributes: ['id'], scope: 'logical' },
          ],
        },
      }),
    dialect: 'postgresql',
    issues: [
      error(
        'foreign-key-not-physical',
        'relationships/r.yaml',
        '',
        'relationship "r": key "pk" of entity "p" is logical only, so there is nothing to reference',
      ),
    ],
  },
  '그 키의 부모 속성이 logical': {
    model: () => linked({ parent: { scope: 'logical' } }),
    dialect: 'postgresql',
    issues: [
      error(
        'key-column',
        entityFile('p'),
        '/keys/0/attributes/0',
        'key "pk" of entity "p": attribute "id" is logical only, so the key has no column for it',
      ),
      error(
        'foreign-key-not-physical',
        'relationships/r.yaml',
        '',
        'relationship "r": attribute "p.id" is logical only, so there is no column to reference',
      ),
    ],
  },
  '그 쌍의 자식 속성이 logical': {
    model: () => linked({ child: { scope: 'logical' } }),
    dialect: 'postgresql',
    issues: [
      error(
        'foreign-key-not-physical',
        'relationships/r.yaml',
        '',
        'relationship "r": attribute "c.pid" is logical only, so the foreign key has no column for "p.id"',
      ),
    ],
  },
  'FK 두 쪽의 타입 글자가 다르다': {
    model: () =>
      linked({
        parent: {
          physical: { name: 'id', types: { postgresql: ' BIGSERIAL ' } },
        },
        child: { physical: { name: 'pid', types: { postgresql: 'int8' } } },
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'foreign-key-type',
        entityFile('c'),
        '/attributes/1',
        'relationship "r": column "pid" of entity "c" has the type "int8", but the referenced column "id" of entity "p" has "bigint"; the export cannot tell whether postgresql accepts this',
      ),
    ],
  },
  'set-null인데 FK 컬럼이 NOT NULL': {
    model: () =>
      linked({
        child: { nullable: false },
        relationship: {
          referentialIntegrity: {
            parentDelete: 'set-null',
            parentUpdate: 'set-null',
          },
        },
      }),
    dialect: 'postgresql',
    issues: [
      error(
        'set-null-not-null',
        'relationships/r.yaml',
        '/referentialIntegrity/parentDelete',
        'relationship "r": parentDelete is set-null, but column "pid" of entity "c" is NOT NULL',
      ),
      error(
        'set-null-not-null',
        'relationships/r.yaml',
        '/referentialIntegrity/parentUpdate',
        'relationship "r": parentUpdate is set-null, but column "pid" of entity "c" is NOT NULL',
      ),
    ],
  },
  '방언에 없는 참조 동작': {
    model: () =>
      linked({
        relationship: {
          referentialIntegrity: {
            parentDelete: 'set-default',
            parentUpdate: 'set-default',
          },
        },
      }),
    dialect: 'mysql',
    issues: [
      error(
        'unsupported-action',
        'relationships/r.yaml',
        '/referentialIntegrity/parentDelete',
        'relationship "r": mysql has no set-default action for parentDelete',
      ),
      error(
        'unsupported-action',
        'relationships/r.yaml',
        '/referentialIntegrity/parentUpdate',
        'relationship "r": mysql has no set-default action for parentUpdate',
      ),
    ],
  },
  '방언이 note를 준 참조 동작': {
    model: () => selfReference({ parentUpdate: 'cascade' }),
    dialect: 'mysql',
    issues: [
      warning(
        'referential-action-limited',
        'relationships/self.yaml',
        '/referentialIntegrity/parentUpdate',
        'relationship "self": mysql refuses the update instead of cascading it on a self-referencing foreign key',
      ),
    ],
  },
  '나머지 네 키가 적혀 있다': {
    model: () =>
      linked({
        relationship: {
          referentialIntegrity: {
            childDelete: 'cascade',
            parentDelete: 'cascade',
            childInsert: 'restrict',
            parentInsert: 'restrict',
          },
        },
      }),
    dialect: 'postgresql',
    issues: [
      warning(
        'referential-action-not-expressed',
        'relationships/r.yaml',
        '/referentialIntegrity',
        'relationship "r": parentInsert, childInsert, childDelete cannot be expressed in DDL',
      ),
    ],
  },
  '물리 다대다에 resolvedBy가 없다': {
    model: () => manyToMany({}),
    dialect: 'postgresql',
    issues: [
      error(
        'many-to-many-unresolved',
        'relationships/m.yaml',
        '',
        'relationship "m": a many-to-many relationship has no table of its own; name an association entity in resolvedBy or set scope: logical',
      ),
    ],
  },
  'resolvedBy의 엔터티가 logical': {
    model: () =>
      manyToMany(
        { resolvedBy: 'x' },
        { entities: [table('x', [typed('a', integer)], { scope: 'logical' })] },
      ),
    dialect: 'postgresql',
    issues: [
      error(
        'many-to-many-unresolved',
        'relationships/m.yaml',
        '/resolvedBy',
        'relationship "m": association entity "x" is logical only',
      ),
    ],
  },
  '한 끝에서 오는 물리 관계가 없다': {
    model: () =>
      manyToMany(
        { resolvedBy: 'x' },
        {
          entities: [
            table('x', [
              typed('qid', integer, {
                rolenamed: true,
                migratedFrom: migratedFrom('qx', 'id'),
              }),
            ]),
          ],
          relationships: [relationship('qx', 'q', 'x')],
        },
      ),
    dialect: 'postgresql',
    issues: [
      error(
        'many-to-many-unresolved',
        'relationships/m.yaml',
        '/resolvedBy',
        'relationship "m": association entity "x" has no physical relationship from entity "p"',
      ),
    ],
  },
} satisfies Record<string, Row>;

type RowName = keyof typeof ROWS;

// The conditions of the table of FR-08, as the spec lists them.
const TABLE_ROWS: RowName[] = [
  'model.manifest가 없다',
  'validateModel의 오류가 <n>개',
  '방언의 잘못',
  '타입이 없다',
  'mapType이 { unsupported: <이유> }',
  'mapType이 note를 줬다',
  '그 base에 뜻이 없는 매개변수',
  '리터럴 기본값이 아는 타입에 맞지 않는다',
  '이주된 속성의 날것 타입에 foreignKeyType이 identity를 줬다',
  'PK에 든 낸 컬럼의 속성이 NULL을 허용한다',
  '엔터티·속성에 physical.name이 없다',
  '컬럼이 없는 테이블',
  '한 테이블에 같은 컬럼명',
  '한 이름 공간에 같은 이름',
  '스키마 단위의 이름이 스키마 없는 쪽과 있는 쪽에 함께 있다',
  '이름이 한도를 넘는다',
  '쓸 수 없는 이름',
  '주석이 한도를 넘는다',
  'U+0000이나 짝 없는 서로게이트',
  '물리 키에 logical 속성',
  '키의 컬럼 타입이 keyable: false',
  '참조되는 부모 키가 logical',
  '그 키의 부모 속성이 logical',
  '그 쌍의 자식 속성이 logical',
  'FK 두 쪽의 타입 글자가 다르다',
  'set-null인데 FK 컬럼이 NOT NULL',
  '방언에 없는 참조 동작',
  '방언이 note를 준 참조 동작',
  '나머지 네 키가 적혀 있다',
  '물리 다대다에 resolvedBy가 없다',
  'resolvedBy의 엔터티가 logical',
  '한 끝에서 오는 물리 관계가 없다',
];

const ALL_CODES: DdlIssueCode[] = [
  'invalid-model',
  'internal',
  'no-type',
  'unsupported-type',
  'type-approximated',
  'type-parameter-ignored',
  'default-type',
  'identity-on-foreign-key',
  'nullable-primary-key',
  'physical-name-missing',
  'no-columns',
  'duplicate-name',
  'ambiguous-schema',
  'identifier-too-long',
  'identifier-not-allowed',
  'comment-too-long',
  'unencodable-text',
  'key-column',
  'key-type',
  'foreign-key-not-physical',
  'foreign-key-type',
  'set-null-not-null',
  'unsupported-action',
  'referential-action-limited',
  'referential-action-not-expressed',
  'many-to-many-unresolved',
];

/** The issues the row's model must give: computed for the two rows that count. */
function expectedOf(name: RowName, model: Model): DdlIssue[] {
  if (name === 'validateModel의 오류가 <n>개') {
    const n = validateModel(model).filter(
      (issue) => issue.severity === 'error',
    ).length;
    return [
      error(
        'invalid-model',
        'shop/model.yaml',
        '',
        `the model has ${n} validation error(s); DDL is not exported`,
      ),
    ];
  }
  if (name === '타입이 없다') {
    return [
      error(
        'no-type',
        T,
        '/attributes/0',
        'attribute "a" of entity "t": no type; give it a domain or a type',
      ),
    ];
  }
  return (ROWS[name] as Row).issues;
}

const dialectOf = (row: Row): DdlDialect =>
  row.dialectObject ?? ddlDialects[row.dialect];

describe('문제와 드문 모양', () => {
  test('has a model for every row of the table of FR-08', () => {
    expect(Object.keys(ROWS)).toEqual(TABLE_ROWS);
    const codes = new Set<string>();
    for (const name of TABLE_ROWS) {
      const row = ROWS[name] as Row;
      for (const issue of expectedOf(name, row.model())) codes.add(issue.code);
    }
    expect([...codes].sort()).toEqual([...ALL_CODES].sort());
  });

  describe.each(TABLE_ROWS)('FR-08: %s', (name) => {
    const row = ROWS[name] as Row;

    test('gives its issues, each in full', () => {
      const model = row.model();
      expect(exportDdl(model, dialectOf(row)).issues).toEqual(
        expectedOf(name, model),
      );
    });

    test('writes no text and counts nothing on an error, and the text on warnings only', () => {
      const model = row.model();
      const result = exportDdl(model, dialectOf(row));
      const errors = expectedOf(name, model).some(
        (issue) => issue.severity === 'error',
      );
      if (errors) {
        expect(result.text).toBe('');
        expect(result.counts).toEqual(ZERO);
      } else {
        expect(result.text.startsWith(HEADER(row.dialect))).toBe(true);
        expect(result.text.length).toBeGreaterThan(HEADER(row.dialect).length);
        expect(result.counts.tables).toBeGreaterThan(0);
      }
    });
  });

  test('the validation row counts the errors of validateModel', () => {
    const model = ROWS['validateModel의 오류가 <n>개'].model();
    const rules = validateModel(model)
      .filter((issue) => issue.severity === 'error')
      .map((issue) => issue.rule);
    expect(rules.length).toBeGreaterThan(1);
    expect(rules).toContain('R02');
  });

  test('a fault of the dialect is internal even without a manifest', () => {
    const model = ddlModel({ noManifest: true, dir: 'x' });
    const dialect = { ...ddlDialects.postgresql, id: 'My-SQL' };
    expect(exportDdl(model, dialect).issues).toEqual([
      error(
        'internal',
        'x/model.yaml',
        '',
        'DDL export failed: the dialect is malformed (id)',
      ),
    ]);
  });

  test('a domain type mapType cannot express is at /domain', () => {
    const model = one(
      [column('a', { domain: 'd' })],
      {},
      {
        domains: [
          { id: 'd', name: 'd', type: { base: 'string', length: 70000 } },
        ],
      },
    );
    expect(exportDdl(model, ddlDialects.mysql).issues).toEqual([
      error(
        'unsupported-type',
        T,
        '/attributes/0/domain',
        'attribute "a" of entity "t": mysql cannot express string(length 70000): length is over 16383',
      ),
    ]);
  });

  test('tells two errors of different kinds together', () => {
    const model = one([
      column('a'),
      typed('b', integer, { physical: { name: 'x' } }),
      typed('c', integer, { physical: { name: 'x' } }),
    ]);
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([
        error(
          'no-type',
          T,
          '/attributes/0',
          'attribute "a" of entity "t": no type; give it a domain or a type',
        ),
        error(
          'duplicate-name',
          T,
          '/attributes/2',
          'attribute "c" of entity "t": column name "x" is already used by attribute "b"',
        ),
      ]);
      expect(result.text).toBe('');
    }
  });

  test('places an issue at the line and column of its path', async () => {
    const files = replaceOnce(
      cachedExampleFiles(),
      'entities/tag.yaml',
      '    nullable: false\n    physical:\n      name: TAG_NO\n',
      '    physical:\n      name: TAG_NO\n',
    );
    const loaded = await loadModel(createMemoryFileSystem(files), '');
    const result = exportDdl(
      loaded.model,
      ddlDialects.postgresql,
      loaded.positions,
    );
    const at = loaded.positions.get('entities/tag.yaml')!.get('/attributes/0')!;
    expect(at.line).toBeGreaterThan(1);
    expect(result.issues).toEqual([
      {
        ...warning(
          'nullable-primary-key',
          'entities/tag.yaml',
          '/attributes/0',
          'attribute "tag_no" of entity "tag": in the primary key but allows NULL; exported as NOT NULL',
        ),
        line: at.line,
        column: at.column,
      },
    ]);
  });

  describe('순서: 앞 50자가 같은 두 ID', () => {
    const a50 = long('a', 50);
    const attributes = [
      typed(`${a50}1`, integer, { physical: { name: 'x1' } }),
      typed(`${a50}2`, integer, { physical: { name: 'x2' } }),
    ];
    const message = `attribute "${a50}…" of entity "t": in the primary key but allows NULL; exported as NOT NULL`;

    test('gives two issues with one message in the order of their paths', () => {
      const model = one(attributes, { keys: primaryKey(`${a50}1`, `${a50}2`) });
      expect(exportDdl(model, ddlDialects.postgresql).issues).toEqual([
        warning('nullable-primary-key', T, '/attributes/0', message),
        warning('nullable-primary-key', T, '/attributes/1', message),
      ]);
    });

    test('keeps the order of the paths when the attributes are reversed', () => {
      const model = one([...attributes].reverse(), {
        keys: primaryKey(`${a50}1`, `${a50}2`),
      });
      const issues = exportDdl(model, ddlDialects.postgresql).issues;
      expect(issues.map((issue) => issue.path)).toEqual([
        '/attributes/0',
        '/attributes/1',
      ]);
      expect(issues.map((issue) => issue.message)).toEqual([message, message]);
    });
  });

  test('sorts the issues of several files and codes in the order of FR-01', () => {
    const model = ddlModel({
      entities: [
        table('b', [column('z'), typed('y', integer, { name: 'y\u0000' })]),
        {
          id: 'a',
          name: 'a',
          attributes: [typed('x', integer, { physical: { name: 'ctid' } })],
          keys: primaryKey('x'),
        },
      ],
      relationships: [],
      domains: [{ id: 'd', name: 'd', type: integer, default: 'x' }],
    });
    const withUse = ddlModel({
      entities: [...model.entities, table('c', [column('w', { domain: 'd' })])],
      domains: [{ id: 'd', name: 'd', type: integer, default: 'x' }],
    });
    expect(exportDdl(withUse, ddlDialects.postgresql).issues).toEqual([
      error(
        'default-type',
        DICTIONARY,
        '/domains/0/default',
        'domain "d": a string default does not fit the type integer',
      ),
      warning(
        'physical-name-missing',
        entityFile('a'),
        '',
        'entity "a": no physical name; exported as "a"',
      ),
      error(
        'identifier-not-allowed',
        entityFile('a'),
        '/attributes/0',
        'attribute "x" of entity "a": postgresql does not allow the name "ctid": it is a system column name',
      ),
      warning(
        'nullable-primary-key',
        entityFile('a'),
        '/attributes/0',
        'attribute "x" of entity "a": in the primary key but allows NULL; exported as NOT NULL',
      ),
      error(
        'no-type',
        entityFile('b'),
        '/attributes/0',
        'attribute "z" of entity "b": no type; give it a domain or a type',
      ),
      error(
        'unencodable-text',
        entityFile('b'),
        '/attributes/1/name',
        'attribute "y" of entity "b": name holds a character that cannot be written to DDL',
      ),
    ]);
  });
});

/** The answer of a model that must not export, with its `invalid-model` count. */
function invalid(model: Model, dialect: Dialect = 'postgresql') {
  const n = validateModel(model).filter(
    (issue) => issue.severity === 'error',
  ).length;
  return { n, result: exportDdl(model, ddlDialects[dialect]) };
}

const rulesOf = (model: Model): string[] =>
  validateModel(model)
    .filter((issue) => issue.severity === 'error')
    .map((issue) => issue.rule);

describe('문제와 드문 모양: FR-12', () => {
  const broken: [string, string, () => Model][] = [
    [
      'a broken reference',
      'R02',
      () =>
        ddlModel({ entities: [table('t', [column('a', { domain: 'x' })])] }),
    ],
    [
      'two entities with one id',
      'R01',
      () =>
        ddlModel({
          entities: [
            {
              file: 'entities/a.yaml',
              data: table('t', [typed('a', integer)]),
            },
            {
              file: 'entities/b.yaml',
              data: table('t', [typed('a', integer)]),
            },
          ],
        }),
    ],
    [
      'two primary keys',
      'R03',
      () =>
        one([typed('a', integer, { nullable: false })], {
          keys: [
            { id: 'pk', kind: 'primary', attributes: ['a'] },
            { id: 'pk2', kind: 'primary', attributes: ['a'] },
          ],
        }),
    ],
    [
      'a migration that is not there',
      'R04',
      () =>
        ddlModel({
          entities: [
            table('p', [typed('id', integer, { nullable: false })], {
              keys: primaryKey('id'),
            }),
            table('c', [typed('pid', integer)]),
          ],
          relationships: [relationship('r', 'p', 'c')],
        }),
    ],
    [
      'a physical relationship to a logical entity',
      'R08',
      () => linked({ parentEntity: { scope: 'logical' } }),
    ],
    [
      'an item that breaks the schema',
      'schema',
      () =>
        one([typed('a', integer, { nullable: 'no' as unknown as boolean })]),
    ],
    [
      'two tables with one physical name in a schema',
      'R11',
      () =>
        ddlModel({
          entities: [
            table('a', [typed('x', integer)], { physical: { name: 'T' } }),
            table('b', [typed('x', integer)], { physical: { name: 'T' } }),
          ],
        }),
    ],
  ];

  test.each(broken)('%s is one invalid-model issue', (_, rule, build) => {
    const model = build();
    expect(rulesOf(model)).toContain(rule);
    const { n, result } = invalid(model);
    expect(n).toBeGreaterThan(0);
    expect(result).toEqual({
      text: '',
      issues: [
        error(
          'invalid-model',
          'model.yaml',
          '',
          `the model has ${n} validation error(s); DDL is not exported`,
        ),
      ],
      counts: ZERO,
    });
  });

  test('a model without a manifest is one invalid-model issue', () => {
    const result = exportDdl(ddlModel({ noManifest: true }), ddlDialects.mysql);
    expect(result).toEqual({
      text: '',
      issues: [
        error(
          'invalid-model',
          'model.yaml',
          '',
          'the model has no model.yaml; DDL is not exported',
        ),
      ],
      counts: ZERO,
    });
  });

  test.each(DIALECTS)('an empty model is the header in %s', (dialect) => {
    expect(exportDdl(ddlModel(), ddlDialects[dialect])).toEqual({
      text: HEADER(dialect),
      issues: [],
      counts: ZERO,
    });
  });

  test('a model of logical entities only is the header', () => {
    const model = one([typed('a', integer)], { scope: 'logical' });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.text).toBe(HEADER('mysql'));
    expect(result.text.endsWith('-- dialect: mysql\n')).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual(ZERO);
  });

  test('a table without a primary key is written without one', () => {
    const result = exportDdl(
      one([typed('a', integer)]),
      ddlDialects.postgresql,
    );
    expect(result.issues).toEqual([]);
    expect(result.text).toBe(
      `${HEADER('postgresql')}\nCREATE TABLE "t" (\n  "a" integer\n);\nCOMMENT ON TABLE "t" IS 't';\nCOMMENT ON COLUMN "t"."a" IS 'a';\n`,
    );
  });

  test('a logical key is left out and adds no NOT NULL', () => {
    const model = one([typed('a', integer)], {
      keys: [
        { id: 'pk', kind: 'primary', attributes: ['a'], scope: 'logical' },
      ],
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.issues).toEqual([]);
    expect(result.text).toBe(
      `${HEADER('mysql')}\nCREATE TABLE \`t\` (\n  \`a\` int COMMENT 'a'\n) COMMENT = 't';\n`,
    );
    expect(result.counts.primaryKeys).toBe(0);
  });

  test('a logical relationship adds no foreign key and keeps the migrated column', () => {
    const model = linked({ relationship: { scope: 'logical' } });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.issues).toEqual([]);
    expect(result.text).not.toContain('ALTER TABLE');
    expect(result.text).toContain('  "pid" integer,\n');
    expect(result.counts.foreignKeys).toBe(0);
  });

  test('a logical subtype adds no foreign key', () => {
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table(
          's',
          [
            typed('id', integer, {
              nullable: false,
              migratedFrom: migratedFrom('m', 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        ),
      ],
      subtypes: [
        {
          id: 'st',
          supertype: 'p',
          scope: 'logical',
          members: [{ id: 'm', entity: 's' }],
        },
      ],
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.issues).toEqual([]);
    expect(result.counts).toEqual({
      ...ZERO,
      tables: 2,
      columns: 2,
      primaryKeys: 2,
    });
  });

  test('a self reference and two tables that refer to each other are written', () => {
    const model = ddlModel({
      entities: [
        table(
          'a',
          [
            typed('id', integer, { nullable: false }),
            typed('b', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('ba', 'id'),
            }),
            typed('up', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('aa', 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        ),
        table(
          'b',
          [
            typed('id', integer, { nullable: false }),
            typed('a', integer, {
              rolenamed: true,
              migratedFrom: migratedFrom('ab', 'id'),
            }),
          ],
          { keys: primaryKey('id') },
        ),
      ],
      relationships: [
        relationship('aa', 'a', 'a'),
        relationship('ab', 'a', 'b'),
        relationship('ba', 'b', 'a'),
      ],
    });
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.counts.foreignKeys).toBe(3);
    }
  });

  test('one column in two foreign keys is in both', () => {
    const model = ddlModel({
      entities: [
        table('p', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table('q', [typed('id', integer, { nullable: false })], {
          keys: primaryKey('id'),
        }),
        table(
          'c',
          [
            typed('id', integer, {
              nullable: false,
              migratedFrom: [
                { relationship: 'rp', attribute: 'id' },
                { relationship: 'rq', attribute: 'id' },
              ],
            }),
          ],
          { keys: primaryKey('id') },
        ),
      ],
      relationships: [
        relationship('rp', 'p', 'c', { kind: 'identifying' }),
        relationship('rq', 'q', 'c', { kind: 'identifying' }),
      ],
    });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.issues).toEqual([]);
    expect(result.text).toContain(
      'ALTER TABLE "c"\n  ADD CONSTRAINT "c_rp" FOREIGN KEY ("id")\n  REFERENCES "p" ("id");\n',
    );
    expect(result.text).toContain(
      'ALTER TABLE "c"\n  ADD CONSTRAINT "c_rq" FOREIGN KEY ("id")\n  REFERENCES "q" ("id");\n',
    );
  });

  test('a key of several columns down several levels keeps the order of the referenced key', () => {
    const model = ddlModel({
      entities: [
        table('a', [typed('a1', integer, { nullable: false })], {
          keys: primaryKey('a1'),
        }),
        table(
          'b',
          [
            typed('b1', integer, { nullable: false }),
            typed('a1', integer, {
              nullable: false,
              migratedFrom: migratedFrom('ab', 'a1'),
            }),
          ],
          { keys: primaryKey('a1', 'b1') },
        ),
        table(
          'c',
          [
            typed('c1', integer, { nullable: false }),
            typed('b1', integer, {
              nullable: false,
              migratedFrom: migratedFrom('bc', 'b1'),
            }),
            typed('a1', integer, {
              nullable: false,
              migratedFrom: migratedFrom('bc', 'a1'),
            }),
          ],
          { keys: primaryKey('c1', 'b1', 'a1') },
        ),
      ],
      relationships: [
        relationship('ab', 'a', 'b', { kind: 'identifying' }),
        relationship('bc', 'b', 'c', { kind: 'identifying' }),
      ],
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.issues).toEqual([]);
    expect(result.text).toContain(
      'ALTER TABLE `c`\n  ADD CONSTRAINT `c_bc` FOREIGN KEY (`a1`, `b1`)\n  REFERENCES `b` (`a1`, `b1`);\n',
    );
  });

  test('a migrated raw type that differs from the parent warns and is written', () => {
    const model = linked({
      child: { physical: { name: 'pid', types: { mysql: 'bigint' } } },
    });
    const result = exportDdl(model, ddlDialects.mysql);
    expect(result.issues.map((issue) => issue.code)).toEqual([
      'foreign-key-type',
    ]);
    expect(result.text).toContain('  `pid` bigint COMMENT');
  });

  test('a literal default that does not fit is default-type', () => {
    const result = exportDdl(
      one([typed('a', integer, { default: true })]),
      ddlDialects.mysql,
    );
    expect(result.issues.map((issue) => issue.code)).toEqual(['default-type']);
    expect(result.text).toBe('');
  });

  test('an empty schema without schemas in the manifest is no schema, a written one qualifies', () => {
    const model = ddlModel({
      entities: [
        table('a', [typed('x', integer)], {
          physical: { name: 'A', schema: '' },
        }),
        table('b', [typed('x', integer)], {
          physical: { name: 'B', schema: 's' },
        }),
      ],
    });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.issues).toEqual([]);
    expect(result.text).toContain('CREATE TABLE "A" (');
    expect(result.text).toContain('CREATE TABLE "s"."B" (');
  });

  test('a linked entity no foreign key references is not read', () => {
    const model = ddlModel({
      schemas: [{ name: 'ext', role: 'linked' }],
      entities: [
        table('t', [typed('a', integer)]),
        table(
          'x',
          [
            column('n'),
            typed('a', integer, { physical: { name: 'd' } }),
            typed('b', integer, { physical: { name: 'd' } }),
          ],
          { physical: { name: 'X', schema: 'ext' } },
        ),
      ],
    });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.issues).toEqual([]);
    expect(result.counts.tables).toBe(1);
  });
});

describe('문제와 드문 모양: 지원하지 않는 입력과 순수함', () => {
  test('does not throw on a model whose dictionaries getter throws', () => {
    const model = { ...one([typed('a', integer)]) };
    Object.defineProperty(model, 'dictionaries', {
      get() {
        throw new Error('no');
      },
      enumerable: true,
    });
    for (const dialect of DIALECTS) {
      expect(() => exportDdl(model, ddlDialects[dialect])).not.toThrow();
    }
  });

  test('does not throw on a Proxy that throws on every read', () => {
    const model = new Proxy({} as Model, {
      get() {
        throw new Error('no');
      },
      has() {
        throw new Error('no');
      },
      ownKeys() {
        throw new Error('no');
      },
      getOwnPropertyDescriptor() {
        throw new Error('no');
      },
    });
    const result = exportDdl(model, ddlDialects.postgresql);
    expect(result.text).toBe('');
    expect(result.issues).toHaveLength(1);
    expect(['invalid-model', 'internal']).toContain(result.issues[0]!.code);
  });

  test('exports a frozen example and leaves the model as it was', async () => {
    const model = await loadFiles(cachedExampleFiles());
    const before = snapshotOf(model);
    deepFreeze(model);
    for (const dialect of DIALECTS) {
      const result = exportDdl(model, ddlDialects[dialect]);
      expect(result.issues).toEqual([]);
      expect(result.counts.tables).toBe(10);
    }
    expect(snapshotOf(model)).toEqual(before);
  });

  test('leaves a model with issues as it was', () => {
    const model = ROWS['U+0000이나 짝 없는 서로게이트'].model();
    const before = snapshotOf(model);
    exportDdl(model, ddlDialects.mysql);
    expect(snapshotOf(model)).toEqual(before);
  });

  test('gives a new object each time', async () => {
    const model = await loadFiles(cachedExampleFiles());
    const first = exportDdl(model, ddlDialects.postgresql);
    const second = exportDdl(model, ddlDialects.postgresql);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
    expect(second.issues).not.toBe(first.issues);
    expect(second.counts).not.toBe(first.counts);
    const withIssues = ROWS['주석이 한도를 넘는다'].model();
    const a = exportDdl(withIssues, ddlDialects.mysql);
    const b = exportDdl(withIssues, ddlDialects.mysql);
    expect(b.issues[0]).toEqual(a.issues[0]);
    expect(b.issues[0]).not.toBe(a.issues[0]);
  });

  test('the types given are kept as written', () => {
    const type: DataType = { base: 'string', length: 3 };
    const model = one([typed('a', type)]);
    exportDdl(model, ddlDialects.mysql);
    expect(type).toEqual({ base: 'string', length: 3 });
  });
});
