import { describe, expect, test } from 'vitest';
import { createEditor } from '../command/editor.js';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import { importDdl } from '../ddl-import/import.js';
import type { DdlImportDialect } from '../ddl-import/types.js';
import type { ReadonlyModel } from '../model/types.js';
import { ddlMergeCommand } from './command.js';
import { planDdlMerge } from './plan.js';

/** What a review found of `docs/specs/ddl-merge.md` (`docs/decisions/codex-review.md`). */

const imported = (text: string, dialect: DdlImportDialect = 'postgresql') => {
  const { model, issues } = importDdl(text, dialect, { subjectAreas: false });
  if (!model) throw new Error(JSON.stringify(issues));
  return model as ReadonlyModel;
};
const edited = (model: ReadonlyModel, ...commands: unknown[]) => {
  const result = createEditor(model).execute({
    type: 'batch',
    commands: commands as never,
  });
  if (!result.ok) throw new Error(result.message);
  return result.model;
};
const plan = (now: ReadonlyModel, next: ReadonlyModel) =>
  planDdlMerge(now, next, 'postgresql');
const short = (now: ReadonlyModel, next: ReadonlyModel) =>
  plan(now, next).items.map(
    ({ change, kind, table, name, suggested }) =>
      `${suggested ? '' : '? '}${change} ${kind} ${table}.${name}`,
  );
/** The model with the items `pick` takes; the suggested ones when absent. */
function merged(
  now: ReadonlyModel,
  next: ReadonlyModel,
  pick?: (item: ReturnType<typeof plan>['items'][number]) => boolean,
) {
  const chosen = plan(now, next)
    .items.filter(pick ?? (({ suggested }) => suggested))
    .map(({ id }) => id);
  const command = ddlMergeCommand(now, next, 'postgresql', { chosen });
  if (!command) return now;
  const result = createEditor(now).execute(command);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.model;
}
const entity = (model: ReadonlyModel, id: string) =>
  model.entities.find(({ data }) => data.id === id)!.data;
const errors = (model: ReadonlyModel) =>
  exportDdl(model, ddlDialects.postgresql).issues.filter(
    ({ severity }) => severity === 'error',
  );

const P = `CREATE TABLE p (id integer NOT NULL, code integer NOT NULL, CONSTRAINT p_pk PRIMARY KEY (id));`;

describe('planDdlMerge, reviewed', () => {
  test('a primary key a logical relationship stands on is not suggested, and says what goes', () => {
    const now = edited(imported(`${P} CREATE TABLE c (x integer);`), {
      type: 'relationship.create',
      id: 'r',
      kind: 'non-identifying',
      parent: 'p',
      child: 'c',
      scope: 'logical',
    });
    const next = imported(
      `${P.replace('PRIMARY KEY (id)', 'PRIMARY KEY (code)')} CREATE TABLE c (x integer);`,
    );
    const { items } = plan(now, next);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'key', suggested: false });
    expect(items[0]!.loses).toHaveLength(1);
    expect(entity(merged(now, next), 'c').attributes).toHaveLength(2);
  });

  test('a table without a schema is no one’s when two could be it', () => {
    const now = imported(`CREATE SCHEMA a; CREATE SCHEMA b;
      CREATE TABLE a.t (a integer); CREATE TABLE b.t (b text);`);
    const next = imported('CREATE TABLE t (b text);');
    expect(short(now, next)).toEqual([
      '? removed entity a.t.t',
      '? removed entity b.t.t',
      expect.stringContaining('added entity t.t'),
    ]);
  });

  const TWO = (b: string, extra = '') => `${P}
    CREATE TABLE c (x integer, y integer);
    ALTER TABLE c ADD CONSTRAINT ${b} FOREIGN KEY (x) REFERENCES p (id);${extra}`;

  test('of two foreign keys over the same columns the name decides', () => {
    const now = imported(
      TWO(
        'fk_a',
        'ALTER TABLE c ADD CONSTRAINT fk_b FOREIGN KEY (x) REFERENCES p (id);',
      ),
    );
    const next = imported(
      TWO(
        'fk_b',
        'ALTER TABLE c ADD CONSTRAINT fk_c FOREIGN KEY (x) REFERENCES p (id);',
      ),
    );
    const { items } = plan(now, next);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'fk_a',
      fields: [{ field: 'physical.name', before: 'fk_a', after: 'fk_c' }],
    });
  });

  test('a foreign key does not take the name of one that stays', () => {
    const now = imported(
      TWO(
        'fk_a',
        'ALTER TABLE c ADD CONSTRAINT fk_b FOREIGN KEY (y) REFERENCES p (id);',
      ),
    );
    const next = imported(TWO('fk_b'));
    expect(errors(merged(now, next))).toEqual([]);
    expect(errors(merged(now, next, () => true))).toEqual([]);
    expect(
      errors(merged(now, next, ({ change }) => change === 'modified')),
    ).toEqual([]);
  });

  test('a unique key a foreign key stands on becomes an index only with it', () => {
    const of = (key: string, fk = '') =>
      imported(`CREATE TABLE p (id integer NOT NULL, x integer, CONSTRAINT p_pk PRIMARY KEY (id)${key});
        CREATE TABLE c (px integer);${fk}`);
    const now = of(
      ', CONSTRAINT ux UNIQUE (x)',
      'ALTER TABLE c ADD CONSTRAINT fk FOREIGN KEY (px) REFERENCES p (x);',
    );
    const next = of('', 'CREATE INDEX ux ON p (x);');
    expect(() => merged(now, next)).not.toThrow();
    const after = merged(now, next, ({ kind }) => kind === 'key');
    expect(short(after, next)).toEqual([]);
  });

  test('a foreign key on what was the primary key takes the key with it', () => {
    const now = imported(
      `${P} CREATE TABLE c (pid integer NOT NULL, CONSTRAINT c_pk PRIMARY KEY (pid));`,
    );
    const next = imported(`${P} CREATE TABLE c (pid integer);
      ALTER TABLE c ADD CONSTRAINT fk FOREIGN KEY (pid) REFERENCES p (id);`);
    const after = merged(now, next, ({ kind }) => kind === 'relationship');
    expect(after.relationships).toHaveLength(1);
    expect(entity(after, 'c').keys ?? []).toEqual([]);
  });

  test('a foreign key between the tables of a subtype is seen', () => {
    const base = `${P} CREATE TABLE c (id integer NOT NULL, reviewer integer, CONSTRAINT c_pk PRIMARY KEY (id));
      ALTER TABLE c ADD CONSTRAINT c_m FOREIGN KEY (id) REFERENCES p (id);`;
    const plain = imported(base);
    const now = edited(
      plain,
      {
        type: 'relationship.delete',
        id: plain.relationships[0]!.data.id,
      },
      {
        type: 'subtype.create',
        id: 's',
        supertype: 'p',
        exclusivity: 'exclusive',
        completeness: 'incomplete',
        members: [{ id: 'c_m', entity: 'c' }],
      },
    );
    const next = imported(
      `${base} ALTER TABLE c ADD CONSTRAINT fk_r FOREIGN KEY (reviewer) REFERENCES p (id);`,
    );
    expect(short(now, next).join()).toContain('relationship c.fk_r');
  });

  test('a foreign key’s column of another type than the parent’s is said', () => {
    const of = (type: string) =>
      imported(`CREATE TABLE p (id varchar(40) NOT NULL, CONSTRAINT p_pk PRIMARY KEY (id));
        CREATE TABLE c (pid ${type});
        ALTER TABLE c ADD CONSTRAINT fk FOREIGN KEY (pid) REFERENCES p (id);`);
    const { items, notes } = plan(of('varchar(40)'), of('varchar(20)'));
    expect(items).toEqual([]);
    expect(notes).toEqual([
      {
        table: 'c',
        name: 'pid',
        field: 'type',
        before: 'varchar(40)',
        after: 'varchar(20)',
      },
    ]);
  });

  test('a table of a schema model.yaml does not list is not suggested', () => {
    const now = imported('CREATE SCHEMA app; CREATE TABLE app.t (a integer);');
    const next = imported(`CREATE SCHEMA app; CREATE SCHEMA audit;
      CREATE TABLE app.t (a integer); CREATE TABLE audit.events (a integer);`);
    const { items } = plan(now, next);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      suggested: false,
      missingSchema: 'audit',
    });
  });

  test('a default the domain gives', () => {
    const now = edited(
      imported('CREATE TABLE t (amount integer);'),
      {
        type: 'domain.create',
        id: 'd',
        name: 'd',
        dataType: { base: 'integer' },
        default: 1,
      },
      {
        type: 'attribute.update',
        entity: 't',
        id: 'amount',
        set: { domain: 'd' },
        unset: ['type'],
      },
    );
    for (const text of ['integer', 'bigint DEFAULT 1', 'integer DEFAULT 2']) {
      const next = imported(`CREATE TABLE t (amount ${text});`);
      expect(short(now, next), text).toHaveLength(1);
      expect(short(merged(now, next), next), text).toEqual([]);
    }
  });

  test('names and defaults that only read the same differ', () => {
    const now = imported(
      'CREATE TABLE t (a integer, b integer, "a, b" integer, CONSTRAINT u UNIQUE ("a, b"));',
    );
    const next = imported(
      'CREATE TABLE t (a integer, b integer, "a, b" integer, CONSTRAINT u UNIQUE (a, b));',
    );
    expect(short(now, next)).toEqual(['modified key t.u']);
    const call = (name: string) =>
      imported(`CREATE TABLE t (a text DEFAULT "${name}"());`);
    expect(short(call('GetCode'), call('getcode'))).toEqual([
      'modified attribute t.a',
    ]);
  });

  test('a new table’s foreign key waits for the name another has in MySQL', () => {
    const read = (text: string) => {
      const { model, issues } = importDdl(text, 'mysql', {
        subjectAreas: false,
      });
      if (!model) throw new Error(JSON.stringify(issues));
      return model;
    };
    const parent = 'CREATE TABLE p (id int PRIMARY KEY);';
    const child = (name: string, more = '') =>
      `CREATE TABLE ${name} (a int${more});`;
    const link = ', CONSTRAINT fk FOREIGN KEY (a) REFERENCES p (id)';
    const now = read(parent + child('oldc', link));
    const next = read(parent + child('oldc') + child('newc', link));
    const { items } = planDdlMerge(now, next, 'mysql');
    const linkOf = (change: string) =>
      items.find(
        (one) => one.kind === 'relationship' && one.change === change,
      )!;
    expect(linkOf('added').needs).toContain(linkOf('removed').id);
  });

  test('a foreign key goes over to the other key of its columns', () => {
    const base = (keys: string) =>
      `CREATE TABLE p (x integer${keys}); CREATE TABLE c (x integer, CONSTRAINT f FOREIGN KEY (x) REFERENCES p (x));`;
    const now = imported(
      base(', CONSTRAINT ux UNIQUE (x), CONSTRAINT u2 UNIQUE (x)'),
    );
    const next = imported(base(', CONSTRAINT u2 UNIQUE (x)'));
    expect(short(now, next).length).toBeGreaterThan(0);
    expect(short(merged(now, next), next)).toEqual([]);
  });

  test('a key a logical relationship refers to is not suggested to become an index', () => {
    const plain = imported(
      `CREATE TABLE p (x integer, CONSTRAINT ux UNIQUE (x)); CREATE TABLE c (x integer, CONSTRAINT f FOREIGN KEY (x) REFERENCES p (x));`,
    );
    const now = edited(plain, {
      type: 'relationship.update',
      id: plain.relationships[0]!.data.id,
      set: { scope: 'logical' },
    });
    const next = imported(
      'CREATE TABLE p (x integer); CREATE INDEX ux ON p (x); CREATE TABLE c (x integer);',
    );
    const item = planDdlMerge(now, next, 'postgresql').items.find(
      ({ kind }) => kind === 'key',
    );
    expect(item).toMatchObject({
      suggested: false,
      usedBy: [expect.anything()],
    });
  });

  test('a default in dollar quotes is compared as it is written', () => {
    const call = (text: string) =>
      imported(`CREATE TABLE t (a text DEFAULT concat($$${text}$$, $$!$$));`);
    expect(short(call('HELLO'), call('hello'))).toEqual([
      'modified attribute t.a',
    ]);
  });

  test('a key that gives its column to another keeps the child’s own', () => {
    const base = (keys: string) =>
      `CREATE TABLE p (x integer, y integer, ${keys}); CREATE TABLE c (x integer, CONSTRAINT f FOREIGN KEY (x) REFERENCES p (x));`;
    const now = edited(imported(base('CONSTRAINT ux UNIQUE (x)')), {
      type: 'attribute.update',
      entity: 'c',
      id: 'x',
      set: { definition: '뜻' },
    });
    const next = imported(
      base('CONSTRAINT ux UNIQUE (y), CONSTRAINT ua UNIQUE (x)'),
    );
    const after = merged(now, next);
    expect(entity(after, 'c').attributes).toMatchObject([
      { id: 'x', definition: '뜻' },
    ]);
    expect(short(after, next)).toEqual([]);
  });

  test('a name with a dollar in it is no quote', () => {
    const call = (name: string) =>
      imported(`CREATE TABLE t (a text DEFAULT ${name}());`);
    expect(short(call('MY$FUNCTION'), call('my$function'))).toEqual([]);
  });

  test('a table that changes its name takes no schema nobody was told of', () => {
    const now = imported('CREATE TABLE orders (x integer);');
    const next = imported('CREATE TABLE public.purchase (x integer);');
    const options = {
      renames: [{ entity: 'orders', to: 'public.purchase' }],
    };
    const { items } = planDdlMerge(now, next, 'postgresql', options);
    const command = ddlMergeCommand(now, next, 'postgresql', {
      ...options,
      chosen: items.map(({ id }) => id),
    });
    const after = edited(now, ...command!.commands);
    expect(entity(after, 'orders').physical).toEqual({ name: 'purchase' });
  });

  test('a column that leaves the primary key stays NOT NULL', () => {
    const now = edited(
      imported(
        'CREATE TABLE t (a integer, b integer, CONSTRAINT t_pk PRIMARY KEY (a, b));',
      ),
      ...['a', 'b'].map((id) => ({
        type: 'attribute.update',
        entity: 't',
        id,
        unset: ['nullable'],
      })),
    );
    const next = imported(
      'CREATE TABLE t (id integer NOT NULL, a integer NOT NULL, b integer NOT NULL, CONSTRAINT t_pk PRIMARY KEY (id), CONSTRAINT t_uk UNIQUE (a, b));',
    );
    expect(short(merged(now, next), next)).toEqual([]);
  });

  test('a domain whose default goes leaves its types for every DBMS', () => {
    const now = edited(
      imported('CREATE TABLE t (a bigint NOT NULL);'),
      {
        type: 'domain.create',
        id: 'd',
        name: '번호',
        dataType: { base: 'integer' },
        physicalTypes: { mysql: 'bigint', postgresql: 'bigint' },
        default: 0,
      },
      {
        type: 'attribute.update',
        entity: 't',
        id: 'a',
        set: { domain: 'd' },
        unset: ['type', 'physical.types'],
      },
    );
    const next = imported('CREATE TABLE t (a bigint NOT NULL);');
    expect(plan(now, next).items).toMatchObject([{ detaches: '번호' }]);
    const after = merged(now, next);
    expect(short(after, next)).toEqual([]);
    expect(exportDdl(after, ddlDialects.mysql).text).toContain(
      '`a` bigint NOT NULL',
    );
  });
});
