import { describe, expect, test } from 'vitest';
import { ddlDialects } from '../ddl/dialects/index.js';
import { exportDdl } from '../ddl/export.js';
import type { KeyData } from '../model/types.js';
import { importDdl } from './import.js';
import type { DdlImport, DdlImportDialect, DdlImportIssue } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

const ID = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** The place of the `nth` `marker` (at its `^`, if it has one) in a text of one line. */
const at = (text: string, marker: string, nth = 1) => {
  const shift = Math.max(marker.indexOf('^'), 0);
  const plain = marker.replace('^', '');
  let index = -1;
  for (let k = 0; k < nth; k += 1) index = text.indexOf(plain, index + 1);
  if (index < 0) throw new Error(`no ${marker} in ${text}`);
  return { line: 1, column: index + shift + 1 };
};

const warning = (
  code: DdlImportIssue['code'],
  text: string,
  marker: string,
  message: string,
  nth = 1,
): DdlImportIssue => ({
  code,
  severity: 'warning',
  ...at(text, marker, nth),
  message,
});

/** The keys of the entity `entity` (the only one if not given). */
const keysOf = (result: DdlImport, entity?: string): KeyData[] | undefined => {
  expect(result.model, JSON.stringify(result.issues)).toBeDefined();
  const found =
    entity === undefined
      ? result.model!.entities[0]
      : result.model!.entities.find((e) => e.data.id === entity);
  return found!.data.keys;
};

const key = (
  id: string,
  kind: KeyData['kind'],
  attributes: string[],
  name?: string,
): KeyData => ({
  id,
  kind,
  attributes,
  ...(name === undefined ? {} : { physical: { name } }),
});

const pk = (attributes: string[], id = 'pk', name?: string) =>
  key(id, 'primary', attributes, name);
const ak = (id: string, attributes: string[], name?: string) =>
  key(id, 'alternate', attributes, name);
const ie = (id: string, attributes: string[], name?: string) =>
  key(id, 'inversion', attributes, name);

describe('키와 ID', () => {
  describe('종류와 순서', () => {
    test('postgresql: an index, a unique index, then a primary key give PK, alternate, inversion', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, c int); CREATE INDEX i ON t (c); CREATE UNIQUE INDEX u ON t (b); ALTER TABLE t ADD PRIMARY KEY (a);',
        pg,
      );
      expect(keysOf(result)).toEqual([
        pk(['a']),
        ak('u', ['b'], 'u'),
        ie('i', ['c'], 'i'),
      ]);
      expect(result.issues).toEqual([]);
    });

    test('mysql: KEY, UNIQUE KEY, PRIMARY KEY in the table', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, c int, KEY i (c), UNIQUE KEY u (b), PRIMARY KEY (a));',
        my,
      );
      expect(keysOf(result)).toEqual([
        pk(['a']),
        ak('u', ['b'], 'u'),
        ie('i', ['c'], 'i'),
      ]);
      expect(result.issues).toEqual([]);
    });

    test.each(both)('%s: keys of one kind keep the order of the input', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, c int, UNIQUE (c), UNIQUE (a)); CREATE UNIQUE INDEX z ON t (b); CREATE INDEX y ON t (a); CREATE INDEX x ON t (b);',
        d,
      );
      expect(keysOf(result)).toEqual([
        ak('ak', ['c']),
        ak('ak_2', ['a']),
        ak('z', ['b'], 'z'),
        ie('y', ['a'], 'y'),
        ie('x', ['b'], 'x'),
      ]);
    });

    test.each(both)(
      '%s: the attributes are the columns as written, in order',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, c int, PRIMARY KEY (c, a, b));',
          d,
        );
        expect(keysOf(result)).toEqual([pk(['c', 'a', 'b'])]);
      },
    );

    test.each(both)('%s: the counts of the three kinds', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int PRIMARY KEY, b int UNIQUE, c int UNIQUE); CREATE TABLE u (a int PRIMARY KEY); CREATE INDEX i ON t (b);',
        d,
      );
      expect(result.counts).toMatchObject({
        primaryKeys: 2,
        alternateKeys: 2,
        inversionKeys: 1,
      });
    });

    test('mysql: the word KEY alone in a column is PRIMARY KEY', () => {
      expect(
        keysOf(importDdl('CREATE TABLE t (a int KEY, b int);', my)),
      ).toEqual([pk(['a'])]);
    });

    test.each(both)('%s: a table without keys has no keys', (d) => {
      expect(keysOf(importDdl('CREATE TABLE t (a int);', d))).toBeUndefined();
    });
  });

  describe('키의 이름', () => {
    test('mysql drops the name of a primary key', () => {
      for (const name of ['pk_t', 't_pk', '`PRIMARY`']) {
        const result = importDdl(
          `CREATE TABLE t (a int, CONSTRAINT ${name} PRIMARY KEY (a));`,
          my,
        );
        expect(keysOf(result)).toEqual([pk(['a'])]);
      }
    });

    test('postgresql keeps the name of a primary key', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, CONSTRAINT pk_t PRIMARY KEY (a));',
        pg,
      );
      expect(keysOf(result)).toEqual([pk(['a'], 'pk_t', 'pk_t')]);
    });

    test('postgresql: a column clause CONSTRAINT n PRIMARY KEY is named', () => {
      expect(
        keysOf(
          importDdl('CREATE TABLE t (a int CONSTRAINT k PRIMARY KEY);', pg),
        ),
      ).toEqual([pk(['a'], 'k', 'k')]);
    });

    test.each(both)('%s: a column clause CONSTRAINT n UNIQUE is named', (d) => {
      expect(
        keysOf(importDdl('CREATE TABLE t (a int CONSTRAINT k UNIQUE);', d)),
      ).toEqual([ak('k', ['a'], 'k')]);
    });

    test('mysql (decision 48): the index name of UNIQUE, else the name of CONSTRAINT', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, CONSTRAINT c UNIQUE KEY i (a), CONSTRAINT c5 UNIQUE (b)); ALTER TABLE t ADD CONSTRAINT c4 UNIQUE KEY i4 (a);',
        my,
      );
      expect(keysOf(result)).toEqual([
        ak('i', ['a'], 'i'),
        ak('c5', ['b'], 'c5'),
        ak('i4', ['a'], 'i4'),
      ]);
    });
  });

  describe('버리는 키 (decision 27, 53)', () => {
    test.each([
      [pg, 'CREATE INDEX i ON t (lower(b))', 'it has an expression'],
      [my, 'CREATE INDEX i ON t ((a + 1))', 'it has an expression'],
      [pg, 'CREATE INDEX i ON t (a, (a + 1))', 'it has an expression'],
      [my, 'CREATE INDEX i ON t (b(10))', 'it has a prefix length'],
      [pg, 'CREATE INDEX i ON t (a) WHERE a > 0', 'it has a WHERE clause'],
      [my, 'CREATE FULLTEXT INDEX i ON t (b)', 'it is a FULLTEXT index'],
      [my, 'CREATE SPATIAL INDEX i ON t (g)', 'it is a SPATIAL index'],
      [pg, 'CREATE INDEX i ON t (a, b, a)', 'it lists a column twice'],
      [my, 'CREATE INDEX i ON t (a, A)', 'it lists a column twice'],
    ])('%s: %s: %s', (d, statement, reason) => {
      const text = `CREATE TABLE t (a int, b varchar(20), g geometry); ${statement};`;
      const result = importDdl(text, d);
      expect(keysOf(result)).toBeUndefined();
      expect(result.issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          `key "i" of table "t": not imported: ${reason}`,
          2,
        ),
      ]);
    });

    test('mysql: FULLTEXT and SPATIAL in the table, named and not', () => {
      const text =
        'CREATE TABLE t (a text, g geometry NOT NULL, FULLTEXT KEY f (a), SPATIAL INDEX s (g), FULLTEXT (a));';
      const result = importDdl(text, my);
      expect(keysOf(result)).toBeUndefined();
      expect(result.issues).toEqual([
        warning(
          'index-skipped',
          text,
          'FULLTEXT KEY',
          'key "f" of table "t": not imported: it is a FULLTEXT index',
        ),
        warning(
          'index-skipped',
          text,
          'SPATIAL',
          'key "s" of table "t": not imported: it is a SPATIAL index',
        ),
        warning(
          'index-skipped',
          text,
          'FULLTEXT (',
          'an index of table "t": not imported: it is a FULLTEXT index',
        ),
      ]);
    });

    test('mysql: a prefix length in a table key', () => {
      const text = 'CREATE TABLE t (a varchar(20), UNIQUE KEY k (a(10)));';
      const result = importDdl(text, my);
      expect(keysOf(result)).toBeUndefined();
      expect(result.issues).toEqual([
        warning(
          'index-skipped',
          text,
          'UNIQUE',
          'key "k" of table "t": not imported: it has a prefix length',
        ),
      ]);
    });

    test.each(both)('%s: a column the key lists is not there', (d) => {
      const text =
        'CREATE TABLE t (a int); CREATE INDEX i ON t (a, nope, gone);';
      const result = importDdl(text, d);
      expect(keysOf(result)).toBeUndefined();
      expect(result.issues).toEqual([
        warning(
          'unknown-column',
          text,
          'CREATE',
          'key "i" of table "t": table "t" has no column "nope"',
          2,
        ),
      ]);
    });

    test('postgresql: the missing column is named as written and folded', () => {
      const text = 'CREATE TABLE t (a int, UNIQUE (a, Nope, "Gone"));';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unknown-column',
          text,
          'UNIQUE',
          'a unique key of table "t": table "t" has no column "nope"',
        ),
      ]);
    });

    test.each(both)(
      '%s: the unnamed keys are a primary key, a unique key, an index',
      (d) => {
        const text =
          'CREATE TABLE t (a int, PRIMARY KEY (a, a), UNIQUE (a, a)); CREATE INDEX ON t (a, a);';
        const index =
          d === pg
            ? text
            : 'CREATE TABLE t (a int, PRIMARY KEY (a, a), UNIQUE (a, a), KEY (a, a));';
        const result = importDdl(index, d);
        expect(result.issues).toEqual([
          warning(
            'index-skipped',
            index,
            'PRIMARY',
            'a primary key of table "t": not imported: it lists a column twice',
          ),
          warning(
            'index-skipped',
            index,
            'UNIQUE',
            'a unique key of table "t": not imported: it lists a column twice',
          ),
          d === pg
            ? warning(
                'index-skipped',
                index,
                'CREATE',
                'an index of table "t": not imported: it lists a column twice',
                2,
              )
            : warning(
                'index-skipped',
                index,
                ', ^KEY (',
                'an index of table "t": not imported: it lists a column twice',
              ),
        ]);
      },
    );

    test('a key of a table with a schema names it', () => {
      const text = 'CREATE TABLE s.t (a int); CREATE INDEX i ON s.t (a, a);';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          'key "i" of table "s.t": not imported: it lists a column twice',
          2,
        ),
      ]);
    });

    test('mysql: the table of the message is as it was made (D-06)', () => {
      const text = 'CREATE TABLE Tb (a int); CREATE INDEX i ON TB (a, A);';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          'key "i" of table "Tb": not imported: it lists a column twice',
          2,
        ),
      ]);
    });
  });

  describe('버리는 키는 문제 하나 (decision 53)', () => {
    test('mysql: FULLTEXT with a missing column is FULLTEXT only', () => {
      const text = 'CREATE TABLE t (a text, FULLTEXT KEY f (nope));';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'FULLTEXT',
          'key "f" of table "t": not imported: it is a FULLTEXT index',
        ),
      ]);
    });

    test('an expression and WHERE is the expression only', () => {
      const text =
        'CREATE TABLE t (a int); CREATE INDEX i ON t (lower(a)) WHERE a > 0;';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          'key "i" of table "t": not imported: it has an expression',
          2,
        ),
      ]);
    });

    test('mysql: a prefix length and a missing column is the prefix length only', () => {
      const text = 'CREATE TABLE t (a text, KEY k (nope, a(5)));';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'KEY',
          'key "k" of table "t": not imported: it has a prefix length',
        ),
      ]);
    });

    test('WHERE and a missing column is WHERE only', () => {
      const text =
        'CREATE TABLE t (a int); CREATE INDEX i ON t (nope) WHERE a > 0;';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          'key "i" of table "t": not imported: it has a WHERE clause',
          2,
        ),
      ]);
    });

    test.each(both)(
      '%s: a missing column and a column twice is the missing column only',
      (d) => {
        const text = 'CREATE TABLE t (a int, UNIQUE (a, a, nope));';
        expect(importDdl(text, d).issues).toEqual([
          warning(
            'unknown-column',
            text,
            'UNIQUE',
            'a unique key of table "t": table "t" has no column "nope"',
          ),
        ]);
      },
    );

    test.each(both)(
      '%s: a second primary key with a missing column is the missing column only',
      (d) => {
        const text =
          'CREATE TABLE t (a int, PRIMARY KEY (a)); ALTER TABLE t ADD PRIMARY KEY (nope);';
        const result = importDdl(text, d);
        expect(result.issues).toEqual([
          warning(
            'unknown-column',
            text,
            'PRIMARY',
            'a primary key of table "t": table "t" has no column "nope"',
            2,
          ),
        ]);
        expect(keysOf(result)).toEqual([pk(['a'])]);
      },
    );

    test('a key that is not imported gives no option warning', () => {
      const text =
        'CREATE TABLE t (a int); CREATE INDEX i ON t (a DESC) WHERE a > 0; CREATE INDEX j ON t USING hash (nope DESC) INCLUDE (a);';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'index-skipped',
          text,
          'CREATE',
          'key "i" of table "t": not imported: it has a WHERE clause',
          2,
        ),
        warning(
          'unknown-column',
          text,
          'CREATE',
          'key "j" of table "t": table "t" has no column "nope"',
          3,
        ),
      ]);
    });

    test.each(both)(
      '%s: a primary key after a first one that is not imported is imported',
      (d) => {
        const text =
          'CREATE TABLE t (a int, PRIMARY KEY (nope)); ALTER TABLE t ADD PRIMARY KEY (a);';
        const result = importDdl(text, d);
        expect(keysOf(result)).toEqual([pk(['a'])]);
        expect(result.issues).toEqual([
          warning(
            'unknown-column',
            text,
            'PRIMARY',
            'a primary key of table "t": table "t" has no column "nope"',
          ),
        ]);
      },
    );

    test.each(both)(
      '%s: a primary key after a first one listing a column twice is imported',
      (d) => {
        const text =
          'CREATE TABLE t (a int, b int, PRIMARY KEY (a, a), PRIMARY KEY (b));';
        const result = importDdl(text, d);
        expect(keysOf(result)).toEqual([pk(['b'])]);
        expect(result.issues.map((i) => i.code)).toEqual(['index-skipped']);
      },
    );
  });

  describe('둘째 PK', () => {
    test.each(both)('%s: a column clause, then a table constraint', (d) => {
      const text =
        'CREATE TABLE t (a int PRIMARY KEY, b int, PRIMARY KEY (b));';
      const result = importDdl(text, d);
      expect(keysOf(result)).toEqual([pk(['a'])]);
      expect(result.issues).toEqual([
        warning(
          'duplicate-primary-key',
          text,
          'PRIMARY',
          'table "t" already has a primary key; this one is not imported',
          2,
        ),
      ]);
    });

    test.each(both)('%s: ALTER TABLE … ADD, at the token after ADD', (d) => {
      const text =
        'CREATE TABLE t (a int, b int, CONSTRAINT k PRIMARY KEY (a)); ALTER TABLE t ADD CONSTRAINT k2 PRIMARY KEY (b);';
      const result = importDdl(text, d);
      expect(keysOf(result)).toEqual([
        d === pg ? pk(['a'], 'k', 'k') : pk(['a']),
      ]);
      expect(result.issues).toEqual([
        warning(
          'duplicate-primary-key',
          text,
          'ADD ^CONSTRAINT',
          'table "t" already has a primary key; this one is not imported',
        ),
      ]);
    });

    test('mysql: each MODIFY with PRIMARY KEY adds one', () => {
      const text =
        'CREATE TABLE t (a int, b int); ALTER TABLE t MODIFY a int PRIMARY KEY; ALTER TABLE t MODIFY a int PRIMARY KEY;';
      const result = importDdl(text, my);
      expect(keysOf(result)).toEqual([pk(['a'])]);
      expect(result.issues).toEqual([
        warning(
          'duplicate-primary-key',
          text,
          'PRIMARY',
          'table "t" already has a primary key; this one is not imported',
          2,
        ),
      ]);
    });

    test('mysql: each MODIFY with UNIQUE adds one', () => {
      const result = importDdl(
        'CREATE TABLE t (a int); ALTER TABLE t MODIFY a int UNIQUE; ALTER TABLE t MODIFY a int UNIQUE;',
        my,
      );
      expect(keysOf(result)).toEqual([ak('ak', ['a']), ak('ak_2', ['a'])]);
    });
  });

  describe('키의 컬럼은 글이 끝났을 때의 것', () => {
    test.each(both)('%s: a key finds a column added later', (d) => {
      const text =
        'CREATE TABLE t (a int, UNIQUE (b)); ALTER TABLE t ADD COLUMN b int;';
      const result = importDdl(text, d);
      expect(keysOf(result)).toEqual([ak('ak', ['b'])]);
      expect(result.issues).toEqual([]);
    });

    test('mysql: the column is found folded', () => {
      const result = importDdl(
        'CREATE TABLE t (Ab int, PRIMARY KEY (aB));',
        my,
      );
      expect(keysOf(result)).toEqual([pk(['ab'])]);
    });

    test('postgresql: a quoted column is not folded', () => {
      const text = 'CREATE TABLE t ("A" int, PRIMARY KEY (A));';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'unknown-column',
          text,
          'PRIMARY',
          'a primary key of table "t": table "t" has no column "a"',
        ),
      ]);
    });
  });

  describe('옵션 (FR-07의 표)', () => {
    const option = (text: string, marker: string, message: string, nth = 1) =>
      warning('option-ignored', text, marker, message, nth);

    test.each([
      [pg, 'CREATE INDEX i ON t (a DESC, b DESC)', 'DESC'],
      [my, 'CREATE INDEX i ON t (a DESC)', 'DESC'],
      [pg, 'CREATE INDEX i ON t (a NULLS FIRST)', 'NULLS'],
      [pg, 'CREATE INDEX i ON t (a DESC NULLS LAST)', 'DESC', 'NULLS'],
      [pg, 'CREATE INDEX i ON t USING hash (a)', 'USING HASH'],
      [pg, 'CREATE INDEX i ON t USING GiST (a)', 'USING GIST'],
      [my, 'CREATE INDEX i ON t (a) USING hash', 'USING HASH'],
      [my, 'CREATE INDEX i USING hash ON t (a)', 'USING HASH'],
      [pg, 'CREATE INDEX i ON t (a) INCLUDE (b)', 'INCLUDE'],
      [
        pg,
        'CREATE UNIQUE INDEX i ON t (a) NULLS NOT DISTINCT',
        'NULLS NOT DISTINCT',
      ],
    ])('%s: %s', (d, statement, ...options) => {
      const text = `CREATE TABLE t (a int, b int); ${statement};`;
      const result = importDdl(text, d);
      expect(keysOf(result)).toHaveLength(1);
      expect(result.issues).toEqual(
        options.map((o) =>
          option(
            text,
            'CREATE',
            `key "i" of table "t": ${o} is not imported`,
            2,
          ),
        ),
      );
    });

    test.each([
      [pg, 'CREATE INDEX i ON t (a ASC)'],
      [my, 'CREATE INDEX i ON t (a ASC)'],
      [pg, 'CREATE INDEX i ON t USING btree (a)'],
      [pg, 'CREATE INDEX i ON t USING BTREE (a)'],
      [pg, 'CREATE INDEX i ON t (a) USING hash'],
      [my, 'CREATE INDEX i ON t (a) USING BTREE'],
      [my, 'CREATE INDEX i USING btree ON t (a)'],
      [pg, 'CREATE UNIQUE INDEX i ON t (a) NULLS DISTINCT'],
      [pg, 'CREATE INDEX i ON t (a) WITH (fillfactor = 70) TABLESPACE ts'],
      [my, "CREATE INDEX i ON t (a) COMMENT 'x' INVISIBLE KEY_BLOCK_SIZE = 8"],
    ])('%s: %s is silent', (d, statement) => {
      const result = importDdl(
        `CREATE TABLE t (a int, b int); ${statement};`,
        d,
      );
      expect(keysOf(result)).toHaveLength(1);
      expect(result.issues).toEqual([]);
    });

    test('mysql: USING in the four places of a table key', () => {
      for (const [method, upper] of [
        ['HASH', 'USING HASH'],
        ['hash', 'USING HASH'],
        ['BTREE', undefined],
        ['btree', undefined],
      ] as const) {
        const text = `CREATE TABLE t (a int, b int, c int, KEY k USING ${method} (a), KEY l (b) USING ${method}, PRIMARY KEY USING ${method} (c), UNIQUE KEY u USING ${method} (b));`;
        const result = importDdl(text, my);
        expect(keysOf(result)).toEqual([
          pk(['c']),
          ak('u', ['b'], 'u'),
          ie('k', ['a'], 'k'),
          ie('l', ['b'], 'l'),
        ]);
        expect(result.issues).toEqual(
          upper === undefined
            ? []
            : [
                option(
                  text,
                  'KEY k',
                  `key "k" of table "t": ${upper} is not imported`,
                ),
                option(
                  text,
                  'KEY l',
                  `key "l" of table "t": ${upper} is not imported`,
                ),
                option(
                  text,
                  'PRIMARY',
                  `a primary key of table "t": ${upper} is not imported`,
                ),
                option(
                  text,
                  'UNIQUE',
                  `key "u" of table "t": ${upper} is not imported`,
                ),
              ],
        );
      }
    });

    test('mysql: USING on both sides of the brackets is one warning', () => {
      const text = 'CREATE TABLE t (a int, KEY k USING HASH (a) USING HASH);';
      expect(importDdl(text, my).issues).toEqual([
        option(text, 'KEY', 'key "k" of table "t": USING HASH is not imported'),
      ]);
    });

    test('INCLUDE in CREATE INDEX and in ALTER TABLE … ADD CONSTRAINT … UNIQUE', () => {
      const text =
        'CREATE TABLE t (a int, b int); CREATE INDEX i ON t (a) INCLUDE (b); ALTER TABLE t ADD CONSTRAINT u UNIQUE (a) INCLUDE (b);';
      const result = importDdl(text, pg);
      expect(keysOf(result)).toEqual([
        ak('u', ['a'], 'u'),
        ie('i', ['a'], 'i'),
      ]);
      expect(result.issues).toEqual([
        option(
          text,
          'CREATE',
          'key "i" of table "t": INCLUDE is not imported',
          2,
        ),
        option(
          text,
          'CONSTRAINT',
          'key "u" of table "t": INCLUDE is not imported',
        ),
      ]);
    });

    test('postgresql: a primary key constraint with INCLUDE, DEFERRABLE and INITIALLY DEFERRED', () => {
      const text =
        'CREATE TABLE t (a int, b int, PRIMARY KEY (a) INCLUDE (b) DEFERRABLE INITIALLY DEFERRED);';
      const result = importDdl(text, pg);
      expect(keysOf(result)).toEqual([pk(['a'])]);
      expect(result.issues).toEqual([
        option(
          text,
          'PRIMARY',
          'a primary key of table "t": DEFERRABLE is not imported',
        ),
        option(
          text,
          'PRIMARY',
          'a primary key of table "t": INCLUDE is not imported',
        ),
        option(
          text,
          'PRIMARY',
          'a primary key of table "t": INITIALLY DEFERRED is not imported',
        ),
      ]);
    });

    test('postgresql: UNIQUE … DEFERRABLE INITIALLY DEFERRED is two warnings', () => {
      const text =
        'CREATE TABLE t (a int, CONSTRAINT u UNIQUE (a) DEFERRABLE INITIALLY DEFERRED);';
      expect(importDdl(text, pg).issues).toEqual([
        option(
          text,
          'CONSTRAINT',
          'key "u" of table "t": DEFERRABLE is not imported',
        ),
        option(
          text,
          'CONSTRAINT',
          'key "u" of table "t": INITIALLY DEFERRED is not imported',
        ),
      ]);
    });

    test('postgresql: NOT DEFERRABLE, INITIALLY IMMEDIATE, USING INDEX TABLESPACE and NULLS DISTINCT are silent', () => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE NULLS DISTINCT (a) USING INDEX TABLESPACE ts NOT DEFERRABLE INITIALLY IMMEDIATE, PRIMARY KEY (b) USING INDEX TABLESPACE ts);',
        pg,
      );
      expect(keysOf(result)).toEqual([pk(['b']), ak('u', ['a'], 'u')]);
      expect(result.issues).toEqual([]);
    });

    test('postgresql: UNIQUE NULLS NOT DISTINCT before the brackets', () => {
      const text = 'CREATE TABLE t (a int, UNIQUE NULLS NOT DISTINCT (a));';
      expect(importDdl(text, pg).issues).toEqual([
        option(
          text,
          'UNIQUE',
          'a unique key of table "t": NULLS NOT DISTINCT is not imported',
        ),
      ]);
    });

    test('the elements of a table constraint and of ALTER TABLE … ADD', () => {
      const text =
        'CREATE TABLE t (a int, b int, CONSTRAINT u UNIQUE (a DESC)); ALTER TABLE t ADD UNIQUE (b DESC);';
      for (const d of both) {
        expect(importDdl(text, d).issues).toEqual([
          option(
            text,
            'CONSTRAINT',
            'key "u" of table "t": DESC is not imported',
          ),
          option(
            text,
            'ADD ^UNIQUE',
            'a unique key of table "t": DESC is not imported',
          ),
        ]);
      }
    });

    test('mysql: KEY (a DESC) and ALTER TABLE … ADD INDEX', () => {
      const text =
        'CREATE TABLE t (a int, KEY k (a DESC)); ALTER TABLE t ADD INDEX j (a DESC);';
      expect(importDdl(text, my).issues).toEqual([
        option(text, 'KEY', 'key "k" of table "t": DESC is not imported'),
        option(text, 'INDEX', 'key "j" of table "t": DESC is not imported'),
      ]);
    });

    test('qualified names: COLLATE and an operator class keep the key', () => {
      const text =
        'CREATE TABLE t (a text); CREATE INDEX i ON t (a COLLATE pg_catalog."C" pg_catalog.text_pattern_ops);';
      const result = importDdl(text, pg);
      expect(keysOf(result)).toEqual([ie('i', ['a'], 'i')]);
      expect(result.issues).toEqual([
        option(
          text,
          'CREATE',
          'key "i" of table "t": COLLATE is not imported',
          2,
        ),
        option(
          text,
          'CREATE',
          'key "i" of table "t": an operator class is not imported',
          2,
        ),
      ]);
    });

    test('an operator class alone and one of three parts', () => {
      const text =
        'CREATE TABLE t (a text, b text); CREATE INDEX i ON t (a text_ops, b db.s.ops);';
      expect(importDdl(text, pg).issues).toEqual([
        option(
          text,
          'CREATE',
          'key "i" of table "t": an operator class is not imported',
          2,
        ),
      ]);
    });
  });

  describe('컬럼절의 키', () => {
    const text =
      'CREATE TABLE t (a int UNIQUE NULLS NOT DISTINCT, b int PRIMARY KEY DEFERRABLE INITIALLY DEFERRED, c int UNIQUE USING INDEX TABLESPACE ts, d int UNIQUE INCLUDE (a));';

    test('postgresql: four keys, the type text of each is int', () => {
      const result = importDdl(text, pg);
      expect(keysOf(result)).toEqual([
        pk(['b']),
        ak('ak', ['a']),
        ak('ak_2', ['c']),
        ak('ak_3', ['d']),
      ]);
      for (const attribute of result.model!.entities[0]!.data.attributes) {
        expect(attribute.type).toEqual({ base: 'integer' });
        expect(attribute.physical?.types).toBeUndefined();
      }
    });

    test('postgresql: the warnings are those of the table', () => {
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'option-ignored',
          text,
          'UNIQUE',
          'a unique key of table "t": NULLS NOT DISTINCT is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'PRIMARY',
          'a primary key of table "t": DEFERRABLE is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'PRIMARY',
          'a primary key of table "t": INITIALLY DEFERRED is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'UNIQUE',
          'a unique key of table "t": INCLUDE is not imported',
          3,
        ),
      ]);
    });

    test('postgresql: the exported column lines have no option words', () => {
      const exported = exportDdl(
        importDdl(text, pg).model!,
        ddlDialects.postgresql,
      ).text;
      const lines = exported
        .split('\n')
        .filter((line) => /^\s+"?[abcd]"? /.test(line));
      expect(lines).toHaveLength(4);
      for (const line of lines) {
        expect(line).not.toMatch(
          /NULLS|DEFERRABLE|INITIALLY|TABLESPACE|INCLUDE|UNIQUE|PRIMARY/,
        );
      }
    });

    test.each(both)('%s: CONSTRAINT n PRIMARY KEY is at PRIMARY', (d) => {
      const text2 =
        'CREATE TABLE t (a int PRIMARY KEY, b int CONSTRAINT n PRIMARY KEY);';
      expect(importDdl(text2, d).issues).toEqual([
        warning(
          'duplicate-primary-key',
          text2,
          'PRIMARY',
          'table "t" already has a primary key; this one is not imported',
          2,
        ),
      ]);
    });

    test('mysql: the column clause KEY', () => {
      const text2 = 'CREATE TABLE t (a int KEY, b int KEY);';
      expect(importDdl(text2, my).issues).toEqual([
        warning(
          'duplicate-primary-key',
          text2,
          'KEY',
          'table "t" already has a primary key; this one is not imported',
          2,
        ),
      ]);
    });
  });

  describe('자리 ("첫 토큰"의 키 행)', () => {
    test('postgresql: each place of a key', () => {
      const text =
        'CREATE TABLE t (a int PRIMARY KEY, b int CONSTRAINT n UNIQUE DEFERRABLE, c int, CONSTRAINT u UNIQUE (c DESC), UNIQUE (b DESC)); ALTER TABLE t ADD CONSTRAINT v UNIQUE (a DESC), ADD UNIQUE (c DESC); CREATE INDEX i ON t (a DESC);';
      expect(importDdl(text, pg).issues).toEqual([
        warning(
          'option-ignored',
          text,
          'UNIQUE DEF',
          'key "n" of table "t": DEFERRABLE is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT u',
          'key "u" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'UNIQUE (b',
          'a unique key of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT v',
          'key "v" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'UNIQUE (c DESC);',
          'a unique key of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CREATE INDEX',
          'key "i" of table "t": DESC is not imported',
        ),
      ]);
    });

    test('mysql: each place of a key', () => {
      const text =
        'CREATE TABLE t (a int, b int, KEY k (a DESC), INDEX j (b DESC), CONSTRAINT u UNIQUE (a DESC)); ALTER TABLE t ADD KEY l (a DESC), ADD CONSTRAINT v UNIQUE KEY w (b DESC); CREATE INDEX i ON t (a DESC);';
      expect(importDdl(text, my).issues).toEqual([
        warning(
          'option-ignored',
          text,
          'KEY k',
          'key "k" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'INDEX j',
          'key "j" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT u',
          'key "u" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'KEY l',
          'key "l" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CONSTRAINT v',
          'key "w" of table "t": DESC is not imported',
        ),
        warning(
          'option-ignored',
          text,
          'CREATE INDEX',
          'key "i" of table "t": DESC is not imported',
        ),
      ]);
    });

    test('the line and column of a key on a later line', () => {
      const text = 'CREATE TABLE t (a int);\n  CREATE INDEX i\n ON t (a DESC);';
      expect(importDdl(text, pg).issues).toEqual([
        {
          code: 'option-ignored',
          severity: 'warning',
          line: 2,
          column: 3,
          message: 'key "i" of table "t": DESC is not imported',
        },
      ]);
    });
  });

  describe('ID와 physical.name: 세 무리 (decision 23)', () => {
    test.each([
      [
        'CREATE TABLE "ORDERS" (a int, CONSTRAINT "ORDERS_pk" PRIMARY KEY (a))',
        pk(['a']),
      ],
      [
        'CREATE TABLE customer (a int, CONSTRAINT "PK_CUSTOMER" PRIMARY KEY (a))',
        pk(['a'], 'pk_customer', 'PK_CUSTOMER'),
      ],
      [
        'CREATE TABLE orders (a int, CONSTRAINT orders_pkey PRIMARY KEY (a))',
        pk(['a'], 'pkey'),
      ],
    ])('postgresql: %s', (text, expected) => {
      expect(keysOf(importDdl(text, pg))).toEqual([expected]);
    });

    test('postgresql: T_pk, an unnamed UNIQUE and an index named PK are pk, ak, pk_2', () => {
      const result = importDdl(
        'CREATE TABLE "T" (a int, b int, c int, CONSTRAINT "T_pk" PRIMARY KEY (a), UNIQUE (b)); CREATE INDEX "PK" ON "T" (c);',
        pg,
      );
      expect(keysOf(result)).toEqual([
        pk(['a']),
        ak('ak', ['b']),
        ie('pk_2', ['c'], 'PK'),
      ]);
    });

    test('mysql: T_pk, an unnamed UNIQUE and an index named PK are pk, ak, pk_2', () => {
      const result = importDdl(
        'CREATE TABLE T (a int, b int, c int, CONSTRAINT T_pk PRIMARY KEY (a), UNIQUE (b), KEY PK (c));',
        my,
      );
      expect(keysOf(result)).toEqual([
        pk(['a']),
        ak('ak', ['b']),
        ie('pk_2', ['c'], 'PK'),
      ]);
    });

    test.each(both)(
      '%s: a made name whose rest is not an id is in the third group',
      (d) => {
        const result = importDdl(
          `CREATE TABLE t (a int, b int, c int, CONSTRAINT ${d === pg ? '"t_AK"' : 't_AK'} UNIQUE (a), CONSTRAINT t_ UNIQUE (b), CONSTRAINT t__x UNIQUE (c));`,
          d,
        );
        expect(keysOf(result)).toEqual([
          ak('t_ak', ['a'], 't_AK'),
          ak('t', ['b'], 't_'),
          ak('t_x', ['c'], 't__x'),
        ]);
      },
    );

    test('the table name is compared as written', () => {
      const result = importDdl(
        'CREATE TABLE "Tb" (a int, b int, CONSTRAINT tb_x UNIQUE (a), CONSTRAINT "Tb_y" UNIQUE (b));',
        pg,
      );
      expect(keysOf(result)).toEqual([
        ak('tb_x', ['a'], 'tb_x'),
        ak('y', ['b']),
      ]);
    });

    test('mysql: the table name is compared as written, not folded', () => {
      const result = importDdl(
        'CREATE TABLE Tb (a int, b int, CONSTRAINT tb_x UNIQUE (a), CONSTRAINT Tb_y UNIQUE (b));',
        my,
      );
      expect(keysOf(result)).toEqual([
        ak('tb_x', ['a'], 'tb_x'),
        ak('y', ['b']),
      ]);
    });

    test.each(both)(
      '%s: the second group takes ids in the order of the input',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, c int, CONSTRAINT t_ak UNIQUE (a), UNIQUE (b), UNIQUE (c));',
          d,
        );
        expect(keysOf(result)).toEqual([
          ak('ak', ['a']),
          ak('ak_2', ['b']),
          ak('ak_3', ['c']),
        ]);
      },
    );

    test.each(both)(
      '%s: the third group is in the order of the names, then of the input',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, c int, d int, CONSTRAINT "Z-1" UNIQUE (a), CONSTRAINT z_1 UNIQUE (b), CONSTRAINT "Z 1" UNIQUE (c), CONSTRAINT "Z 1" UNIQUE (d));'.replace(
            /"/g,
            d === pg ? '"' : '`',
          ),
          d,
        );
        expect(keysOf(result)).toEqual([
          ak('z_1_3', ['a'], 'Z-1'),
          ak('z_1_4', ['b'], 'z_1'),
          ak('z_1', ['c'], 'Z 1'),
          ak('z_1_2', ['d'], 'Z 1'),
        ]);
      },
    );

    test.each(both)(
      '%s: a rest written twice: not the second group, the third may use it',
      (d) => {
        const q = d === pg ? '"' : '`';
        const result = importDdl(
          `CREATE TABLE t (a int, b int, c int, d int, CONSTRAINT t_ak UNIQUE (a), CONSTRAINT t_ak UNIQUE (b), UNIQUE (c)); CREATE INDEX ${q}AK${q} ON t (d);`,
          d,
        );
        expect(keysOf(result)).toEqual([
          ak('t_ak', ['a'], 't_ak'),
          ak('t_ak_2', ['b'], 't_ak'),
          ak('ak_2', ['c']),
          ie('ak', ['d'], 'AK'),
        ]);
      },
    );

    test.each(both)('%s: a first group id is not given again', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, c int, CONSTRAINT t_x UNIQUE (a), CONSTRAINT x UNIQUE (b), CONSTRAINT t_ie UNIQUE (c)); CREATE INDEX ON t (a);',
        d,
      );
      expect(keysOf(result)).toEqual([
        ak('x', ['a']),
        ak('x_2', ['b'], 'x'),
        ak('ie', ['c']),
        ie('ie_2', ['a']),
      ]);
    });

    test.each(both)('%s: the name of a key with no slug is key', (d) => {
      const q = d === pg ? '"' : '`';
      const result = importDdl(
        `CREATE TABLE t (a int, b int, CONSTRAINT ${q}--${q} UNIQUE (a), CONSTRAINT ${q}__${q} UNIQUE (b));`,
        d,
      );
      expect(keysOf(result)).toEqual([
        ak('key', ['a'], '--'),
        ak('key_2', ['b'], '__'),
      ]);
    });

    test.each(both)(
      '%s: a key named con keeps the id con (decision 4)',
      (d) => {
        const result = importDdl(
          'CREATE TABLE t (a int, b int, CONSTRAINT t_aux UNIQUE (b)); CREATE INDEX con ON t (a);',
          d,
        );
        expect(keysOf(result)).toEqual([
          ak('aux', ['b']),
          ie('con', ['a'], 'con'),
        ]);
      },
    );

    test('every Windows name is a key id as it is (decision 4)', () => {
      const names = ['con', 'prn', 'aux', 'nul'];
      for (let n = 0; n <= 9; n += 1) names.push(`com${n}`, `lpt${n}`);
      expect(names).toHaveLength(24);
      const text = `CREATE TABLE t (a int);\n${names.map((name) => `CREATE INDEX ${name} ON t (a);`).join('\n')}`;
      const ids = keysOf(importDdl(text, pg))!.map((k) => k.id);
      expect(ids).toEqual(names);
    });

    test.each(both)(
      '%s: 63 characters: two names alike in their first 63',
      (d) => {
        const head = 'k'.repeat(63);
        const result = importDdl(
          `CREATE TABLE t (a int); CREATE INDEX ${head}_two ON t (a); CREATE INDEX ${head}_one ON t (a);`,
          d,
        );
        expect(keysOf(result)).toEqual([
          ie(`${'k'.repeat(61)}_2`, ['a'], `${head}_two`),
          ie(head, ['a'], `${head}_one`),
        ]);
      },
    );

    test.each(both)(
      '%s: 63 characters: a rest of 63 is the id, one of 64 is not',
      (d) => {
        const rest = 'r'.repeat(63);
        const result = importDdl(
          `CREATE TABLE t (a int, b int, CONSTRAINT t_${rest} UNIQUE (a), CONSTRAINT t_${rest}s UNIQUE (b));`,
          d,
        );
        expect(keysOf(result)).toEqual([
          ak(rest, ['a']),
          ak(`t_${'r'.repeat(61)}`, ['b'], `t_${rest}s`),
        ]);
      },
    );

    test.each(both)('%s: every key id fits the id pattern', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int, b int, CONSTRAINT "가나" UNIQUE (a), CONSTRAINT "a.b" UNIQUE (b)); CREATE INDEX "x--y" ON t (a);'.replace(
          /"/g,
          d === pg ? '"' : '`',
        ),
        d,
      );
      const keys = keysOf(result)!;
      expect(keys).toHaveLength(3);
      for (const k of keys) expect(k.id).toMatch(ID);
    });

    test.each(both)('%s: the keys of each table have their own ids', (d) => {
      const result = importDdl(
        'CREATE TABLE t (a int PRIMARY KEY, b int UNIQUE); CREATE TABLE u (a int PRIMARY KEY, b int UNIQUE);',
        d,
      );
      expect(keysOf(result, 't')).toEqual([pk(['a']), ak('ak', ['b'])]);
      expect(keysOf(result, 'u')).toEqual([pk(['a']), ak('ak', ['b'])]);
    });
  });

  describe('MySQL이 만든 인덱스 (decision 26)', () => {
    const P = 'CREATE TABLE p (id int PRIMARY KEY);';
    const childKeys = (text: string, d: DdlImportDialect) =>
      keysOf(importDdl(text, d), 'c');

    test('mysql: KEY f (a) and CONSTRAINT f FOREIGN KEY (a): no index', () => {
      const text = `${P} CREATE TABLE c (a int, b int, KEY f (a), CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id));`;
      const result = importDdl(text, my);
      expect(keysOf(result, 'c')).toBeUndefined();
      expect(result.counts.inversionKeys).toBe(0);
      expect(result.issues).toEqual([]);
    });

    test('mysql: the names are compared as mysql compares them', () => {
      const text = `${P} CREATE TABLE c (a int, KEY F (a), CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id));`;
      expect(childKeys(text, my)).toBeUndefined();
    });

    test('mysql: KEY f (b) with other columns stays', () => {
      const text = `${P} CREATE TABLE c (a int, b int, KEY f (b), CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id));`;
      expect(childKeys(text, my)).toEqual([ie('f', ['b'], 'f')]);
    });

    test('mysql: the index of an FK that is not a relationship stays', () => {
      const text =
        'CREATE TABLE c (a int, KEY f (a), CONSTRAINT f FOREIGN KEY (a) REFERENCES nope (id));';
      expect(childKeys(text, my)).toEqual([ie('f', ['a'], 'f')]);
    });

    test('postgresql: the index stays', () => {
      const text = `${P} CREATE TABLE c (a int, CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id)); CREATE INDEX f ON c (a);`;
      expect(childKeys(text, pg)).toEqual([ie('f', ['a'], 'f')]);
    });

    test('mysql: an index dropped so gives no option warning', () => {
      const text = `${P} CREATE TABLE c (a int, KEY f (a DESC) USING HASH, CONSTRAINT f FOREIGN KEY (a) REFERENCES p (id));`;
      const result = importDdl(text, my);
      expect(keysOf(result, 'c')).toBeUndefined();
      expect(result.issues).toEqual([]);
    });
  });

  describe('63자: 관계', () => {
    test.each(both)(
      '%s: two FKs of other tables whose slugs are the same 63 characters',
      (d) => {
        const long = 'x'.repeat(70);
        const text = `CREATE TABLE p (id int PRIMARY KEY); CREATE TABLE c2 (a int, CONSTRAINT ${long}b FOREIGN KEY (a) REFERENCES p (id)); CREATE TABLE c1 (a int, CONSTRAINT ${long}a FOREIGN KEY (a) REFERENCES p (id));`;
        const result = importDdl(text, d);
        expect(result.issues).toEqual([]);
        expect(
          result.model!.relationships.map((r) => [
            r.data.id,
            r.data.child,
            r.data.physical,
          ]),
        ).toEqual([
          ['x'.repeat(61) + '_2', 'c2', { name: `${long}b` }],
          ['x'.repeat(63), 'c1', { name: `${long}a` }],
        ]);
      },
    );

    test.each(both)(
      '%s: two unnamed FKs between entities of 40 characters',
      (d) => {
        const parent = 'p'.repeat(40);
        const child = 'c'.repeat(40);
        const text = `CREATE TABLE ${parent} (id int PRIMARY KEY); CREATE TABLE ${child} (a int, b int, FOREIGN KEY (a) REFERENCES ${parent} (id), FOREIGN KEY (b) REFERENCES ${parent} (id));`;
        const result = importDdl(text, d);
        const base = `${parent}_${child}`.slice(0, 63);
        // In id order: `_` sorts before the letters.
        expect(result.model!.relationships.map((r) => r.data.id)).toEqual([
          `${base.slice(0, 61)}_2`,
          base,
        ]);
        expect(ID.test(base)).toBe(true);
      },
    );
  });

  describe('왕복', () => {
    test.each(both)('%s: the keys come back the same through export', (d) => {
      const text =
        'CREATE TABLE t (a int, b int, c int, CONSTRAINT t_pk PRIMARY KEY (a), CONSTRAINT "UQ_B" UNIQUE (b), UNIQUE (c)); CREATE INDEX t_ix ON t (b); CREATE INDEX other ON t (c);'.replace(
          /"/g,
          d === pg ? '"' : '`',
        );
      const first = importDdl(text, d);
      const exported = exportDdl(first.model!, ddlDialects[d]);
      expect(exported.issues.filter((i) => i.severity === 'error')).toEqual([]);
      const second = importDdl(exported.text, d);
      expect(keysOf(second)).toEqual(keysOf(first));
      expect(keysOf(first)).toEqual([
        pk(['a']),
        ak('uq_b', ['b'], 'UQ_B'),
        ak('ak', ['c']),
        ie('ix', ['b']),
        ie('other', ['c'], 'other'),
      ]);
    });
  });
});

describe('키와 ID: 단계 5 리뷰', () => {
  test('postgresql: the third group ties in the written order (K3)', () => {
    const result = importDdl(
      'CREATE TABLE t (a int, b int); CREATE INDEX foo ON t (a); ALTER TABLE t ADD CONSTRAINT foo UNIQUE (b);',
      pg,
    );
    expect(keysOf(result)).toEqual([
      ak('foo_2', ['b'], 'foo'),
      ie('foo', ['a'], 'foo'),
    ]);
  });

  test('mysql: the first element that is an expression or has a prefix gives the reason (M1)', () => {
    const text = 'CREATE TABLE t (a int, b text, KEY k (b(10), (a+1)));';
    expect(importDdl(text, my).issues).toEqual([
      warning(
        'index-skipped',
        text,
        'KEY',
        'key "k" of table "t": not imported: it has a prefix length',
      ),
    ]);
  });

  test('postgresql: an id blocked for the second group is free for the third (M13)', () => {
    const result = importDdl(
      'CREATE TABLE t (a int, b int, c int); CREATE INDEX t_ak_2 ON t (a); CREATE INDEX t_ak_2 ON t (b); ALTER TABLE t ADD UNIQUE (a); ALTER TABLE t ADD UNIQUE (b); CREATE INDEX ak ON t (c);',
      pg,
    );
    expect(keysOf(result)!.map((k) => k.id)).toEqual([
      'ak',
      'ak_3',
      't_ak_2',
      't_ak_2_2',
      'ak_2',
    ]);
  });

  test('postgresql: two blocked ids (M22)', () => {
    const result = importDdl(
      'CREATE TABLE t (a int, b int, c int); CREATE INDEX t_ak_2 ON t (a); CREATE INDEX t_ak_2 ON t (b); ALTER TABLE t ADD UNIQUE (a); ALTER TABLE t ADD UNIQUE (b); CREATE INDEX t_ak_3 ON t (a); CREATE INDEX t_ak_3 ON t (b); CREATE INDEX ak ON t (c);',
      pg,
    );
    expect(keysOf(result)!.map((k) => k.id)).toEqual([
      'ak',
      'ak_4',
      't_ak_2',
      't_ak_2_2',
      't_ak_3',
      't_ak_3_2',
      'ak_2',
    ]);
  });
});
