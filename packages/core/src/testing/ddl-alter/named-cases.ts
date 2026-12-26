import { createEditor } from '../../command/editor.js';
import { importDdl } from '../../ddl-import/import.js';
import type { ReadonlyModel } from '../../model/types.js';

type Dialect = 'mysql' | 'postgresql';

/** Changes whose draft once failed on a database (`docs/decisions/codex-review.md`). */
export interface NamedCase {
  name: string;
  dialects: readonly Dialect[];
  before: string;
  commands: readonly unknown[];
  /** Rows of the earlier version. */
  insert?: string;
  /** Run after the draft as it is. */
  then?: string;
}

const PG = ['postgresql'] as const;
const MY = ['mysql'] as const;
const renameTable = (id: string, name: string, schema?: string) => ({
  type: 'entity.update',
  id,
  set: { physical: { name, ...(schema === undefined ? {} : { schema }) } },
});
const renameColumn = (entity: string, id: string, name: string) => ({
  type: 'attribute.update',
  entity,
  id,
  set: { physical: { name } },
});
const renameLink = (id: string, name: string) => ({
  type: 'relationship.update',
  id,
  set: { physical: { name } },
});

export const NAMED_CASES: readonly NamedCase[] = [
  {
    name: 'two columns change names where the passing name is taken',
    dialects: [...PG, ...MY],
    before: `CREATE TABLE t (a integer, b integer, erdmaker_tmp_2 integer);`,
    commands: [
      renameColumn('t', 'a', 'x'),
      renameColumn('t', 'b', 'a'),
      renameColumn('t', 'a', 'b'),
    ],
  },
  {
    name: 'a table moves to another schema and name, and the name is taken here',
    dialects: PG,
    before: `CREATE SCHEMA a; CREATE SCHEMA b;
      CREATE TABLE a.invoices (x integer); CREATE TABLE a.archive (y integer); CREATE TABLE b.other (z integer);`,
    commands: [renameTable('invoices', 'archive', 'b')],
  },
  {
    name: 'the same with both names in between taken',
    dialects: PG,
    before: `CREATE SCHEMA a; CREATE SCHEMA b;
      CREATE TABLE a.one (x integer); CREATE TABLE a.two (y integer); CREATE TABLE b.one (z integer);`,
    commands: [renameTable('a_one', 'two', 'b')],
  },
  {
    name: 'a new index takes the name of a removed table',
    dialects: PG,
    before: `CREATE TABLE history (x integer); CREATE TABLE t (a integer);`,
    commands: [
      { type: 'entity.delete', id: 'history' },
      {
        type: 'key.create',
        entity: 't',
        id: 'k',
        kind: 'inversion',
        attributes: ['a'],
        physical: { name: 'history' },
      },
    ],
  },
  {
    name: 'a new index takes the name of an index of a removed table',
    dialects: PG,
    before: `CREATE TABLE history (x integer, CONSTRAINT keep_me PRIMARY KEY (x)); CREATE TABLE t (a integer);
      CREATE INDEX ix ON history (x);`,
    commands: [
      { type: 'entity.delete', id: 'history' },
      ...['ix', 'keep_me'].map((name) => ({
        type: 'key.create',
        entity: 't',
        id: name,
        kind: name === 'ix' ? 'inversion' : 'alternate',
        attributes: ['a'],
        physical: { name },
      })),
    ],
  },
  {
    name: 'two places that read the same with a dot between',
    dialects: PG,
    before: `CREATE SCHEMA "a.b"; CREATE SCHEMA a;
      CREATE TABLE "a.b".c (x integer); CREATE TABLE a.other (y integer);`,
    commands: [renameTable('c', 'b.c', 'a')],
  },
  {
    name: 'two foreign keys change names',
    dialects: [...PG, ...MY],
    before: `CREATE TABLE p (id integer NOT NULL, PRIMARY KEY (id));
      CREATE TABLE q (id integer NOT NULL, PRIMARY KEY (id));
      CREATE TABLE c (a integer, b integer);
      ALTER TABLE c ADD CONSTRAINT fk_a FOREIGN KEY (a) REFERENCES p (id);
      ALTER TABLE c ADD CONSTRAINT fk_b FOREIGN KEY (b) REFERENCES q (id);`,
    commands: [
      renameLink('fk_a', 'x'),
      renameLink('fk_b', 'fk_a'),
      renameLink('fk_a', 'fk_b'),
    ],
  },
  {
    name: 'a new foreign key takes the name of a removed table’s',
    dialects: [...PG, ...MY],
    before: `CREATE TABLE p (id integer NOT NULL, PRIMARY KEY (id));
      CREATE TABLE old_child (a integer);
      CREATE TABLE new_child (b integer);
      ALTER TABLE old_child ADD CONSTRAINT fk_parent FOREIGN KEY (a) REFERENCES p (id);`,
    commands: [
      { type: 'entity.delete', id: 'old_child' },
      {
        type: 'relationship.create',
        id: 'link',
        kind: 'non-identifying',
        parent: 'p',
        child: 'new_child',
        adopt: { id: 'b' },
        physical: { name: 'fk_parent' },
      },
    ],
  },
  {
    name: 'a table gets a new name and its foreign key keeps the one made of the earlier',
    dialects: [...PG, ...MY],
    before: `CREATE TABLE p (id integer NOT NULL, PRIMARY KEY (id));
      CREATE TABLE child (a integer);
      ALTER TABLE child ADD CONSTRAINT child_ibfk_1 FOREIGN KEY (a) REFERENCES p (id);`,
    commands: [
      renameTable('child', 'renamed'),
      renameLink('ibfk_1', 'child_ibfk_1'),
    ],
  },
  {
    name: 'a table takes its index to a schema where the name is taken',
    dialects: PG,
    before: `CREATE SCHEMA a; CREATE SCHEMA b;
      CREATE TABLE a.t (x integer); CREATE INDEX taken ON a.t (x); CREATE TABLE b.taken (y integer);`,
    commands: [
      renameTable('t', 't', 'b'),
      {
        type: 'key.update',
        entity: 't',
        id: 'taken',
        set: { physical: { name: 'next' } },
      },
    ],
  },
  {
    name: 'two tables come to one schema with an index of one name',
    dialects: PG,
    before: `CREATE SCHEMA a; CREATE SCHEMA b; CREATE SCHEMA c;
      CREATE TABLE a.t (x integer); CREATE INDEX ix ON a.t (x); CREATE TABLE b.u (y integer); CREATE INDEX ix ON b.u (y); CREATE TABLE c.z (z integer);`,
    commands: [
      renameTable('t', 't', 'c'),
      renameTable('u', 'u', 'c'),
      ...(['t', 'u'] as const).map((entity) => ({
        type: 'key.update',
        entity,
        id: 'ix',
        set: { physical: { name: `ix_${entity}` } },
      })),
    ],
  },
  {
    name: 'a unique key and a foreign key change names',
    dialects: PG,
    before: `CREATE TABLE p (id integer, CONSTRAINT p_pk PRIMARY KEY (id)); CREATE TABLE erdmaker_tmp_2 (z integer);
      CREATE TABLE c (x integer, y integer, CONSTRAINT u UNIQUE (y), CONSTRAINT f FOREIGN KEY (x) REFERENCES p (id));`,
    commands: [
      {
        type: 'key.update',
        entity: 'c',
        id: 'u',
        set: { physical: { name: 'f' } },
      },
      renameLink('f', 'u'),
    ],
  },
  {
    name: 'a name with public and one without are in one schema',
    dialects: PG,
    before: `CREATE TABLE public.a (x integer); CREATE TABLE b (y integer);`,
    commands: [
      renameTable('a', 'tmp', 'public'),
      renameTable('b', 'a'),
      renameTable('a', 'b', 'public'),
    ],
  },
  {
    name: 'a serial becomes a bigserial and goes on counting',
    dialects: PG,
    before: `CREATE TABLE t (id serial, x integer, CONSTRAINT t_pk PRIMARY KEY (id));`,
    commands: [
      {
        type: 'attribute.update',
        entity: 't',
        id: 'id',
        set: { physical: { types: { postgresql: 'bigserial' } } },
      },
    ],
    insert: `INSERT INTO t (x) VALUES (1), (2);`,
    then: `INSERT INTO t (x) VALUES (3);`,
  },
  {
    name: 'an identity gets another mode and goes on counting',
    dialects: PG,
    before: `CREATE TABLE t (id integer GENERATED ALWAYS AS IDENTITY, x integer, CONSTRAINT t_pk PRIMARY KEY (id));`,
    commands: [
      {
        type: 'attribute.update',
        entity: 't',
        id: 'id',
        set: {
          physical: {
            types: {
              postgresql: 'integer GENERATED BY DEFAULT AS IDENTITY',
            },
          },
        },
      },
    ],
    insert: `INSERT INTO t (x) VALUES (1), (2);`,
    then: `INSERT INTO t (x) VALUES (3);`,
  },
  {
    name: 'a column with values becomes an identity',
    dialects: PG,
    before: `CREATE TABLE t (id integer NOT NULL, x integer, CONSTRAINT t_pk PRIMARY KEY (id));`,
    commands: [
      {
        type: 'attribute.update',
        entity: 't',
        id: 'id',
        set: {
          physical: {
            types: { postgresql: 'integer GENERATED ALWAYS AS IDENTITY' },
          },
        },
      },
    ],
    insert: `INSERT INTO t VALUES (1, 1), (2, 2);`,
    then: `INSERT INTO t (x) VALUES (3);`,
  },
];

export function namedVersions(one: NamedCase, dialect: Dialect) {
  const { model, issues } = importDdl(one.before, dialect, {
    subjectAreas: false,
  });
  if (!model) throw new Error(JSON.stringify(issues));
  const result = createEditor(model).execute({
    type: 'batch',
    commands: one.commands as never,
  });
  if (!result.ok) throw new Error(result.message);
  return { before: model as ReadonlyModel, after: result.model };
}
