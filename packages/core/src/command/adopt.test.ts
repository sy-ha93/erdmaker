import { describe, expect, test } from 'vitest';
import { importDdl } from '../ddl-import/import.js';
import type { ReadonlyModel } from '../model/types.js';
import { createEditor } from './editor.js';

/** `docs/specs/ddl-merge.md` FR-01: `adopt` and `keepAttributes`. */

const model = (sql: string): ReadonlyModel =>
  importDdl(sql, 'postgresql', { subjectAreas: false }).model!;

const TWO = `
  CREATE TABLE a (a_id varchar(9) NOT NULL, CONSTRAINT a_pk PRIMARY KEY (a_id));
  CREATE TABLE b (b_id integer NOT NULL, ref integer, CONSTRAINT b_pk PRIMARY KEY (b_id, ref));
`;

const b = (from: ReadonlyModel) =>
  from.entities.find(({ data }) => data.id === 'b')!.data;

describe('adopt', () => {
  const create = {
    type: 'relationship.create',
    id: 'a_b',
    kind: 'identifying',
    parent: 'a',
    child: 'b',
    adopt: { a_id: 'ref' },
  };

  test('the attribute keeps its id, place and name and takes the type', () => {
    const editor = createEditor(model(TWO));
    expect(editor.execute(create)).toMatchObject({ ok: true, id: 'a_b' });
    expect(b(editor.model).attributes).toMatchObject([
      { id: 'b_id' },
      {
        id: 'ref',
        name: 'ref',
        type: { base: 'string', length: 9 },
        nullable: false,
        rolenamed: true,
        migratedFrom: [{ relationship: 'a_b', attribute: 'a_id' }],
      },
    ]);
    expect(b(editor.model).keys![0]!.attributes).toEqual(['b_id', 'ref']);
  });

  test.each([
    [{ a_id: 'none' }, 'not-found'],
    [{ none: 'ref' }, 'not-found'],
  ])('%j is refused: %s', (adopt, code) => {
    const editor = createEditor(model(TWO));
    expect(editor.execute({ ...create, adopt })).toMatchObject({
      ok: false,
      code,
    });
  });

  test('one attribute cannot be two targets of one relationship', () => {
    const editor = createEditor(
      model(
        `CREATE TABLE a (x integer NOT NULL, y integer NOT NULL, PRIMARY KEY (x, y));
         CREATE TABLE b (b_id integer NOT NULL, ref integer);`,
      ),
    );
    expect(
      editor.execute({
        ...create,
        kind: 'non-identifying',
        adopt: { x: 'ref', y: 'ref' },
      }),
    ).toMatchObject({ ok: false, code: 'validation' });
  });
});

describe('keepAttributes', () => {
  const THREE = `
    CREATE TABLE a (a_id integer NOT NULL, CONSTRAINT a_pk PRIMARY KEY (a_id));
    CREATE TABLE b (b_id integer NOT NULL, a_id integer NOT NULL, CONSTRAINT b_pk PRIMARY KEY (b_id, a_id));
    CREATE TABLE c (c_id integer NOT NULL, b_id integer, a_id integer, CONSTRAINT c_pk PRIMARY KEY (c_id));
    ALTER TABLE b ADD CONSTRAINT b_fk FOREIGN KEY (a_id) REFERENCES a (a_id);
    ALTER TABLE c ADD CONSTRAINT c_fk FOREIGN KEY (b_id, a_id) REFERENCES b (b_id, a_id);
  `;

  test('the attribute stays, in its key, and so do those below', () => {
    const editor = createEditor(model(THREE));
    const before = editor.model.entities.find(({ data }) => data.id === 'c');
    expect(
      editor.execute({
        type: 'relationship.delete',
        id: 'b_fk',
        keepAttributes: true,
      }).ok,
    ).toBe(true);
    const kept = b(editor.model);
    expect(kept.attributes[1]).not.toHaveProperty('migratedFrom');
    expect(kept.keys![0]!.attributes).toEqual(['b_id', 'a_id']);
    expect(editor.model.entities.find(({ data }) => data.id === 'c')).toBe(
      before,
    );
  });

  test('without it the attribute goes, as before', () => {
    const editor = createEditor(model(THREE));
    expect(editor.execute({ type: 'relationship.delete', id: 'b_fk' }).ok).toBe(
      true,
    );
    expect(b(editor.model).attributes.map(({ id }) => id)).toEqual(['b_id']);
  });
});
