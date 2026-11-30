import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { describe, expect, test } from 'vitest';
import { importDdl } from './import.js';
import { compareImportIssues, quote } from './issues.js';
import { Lexer, type LexStop, type Token } from './lexer.js';
import { splitStatements, type SplitStatement } from './statements.js';
import type { DdlImportDialect } from './types.js';

const pg: DdlImportDialect = 'postgresql';
const my: DdlImportDialect = 'mysql';
const both: DdlImportDialect[] = [pg, my];

/** Every statement's tokens, until the lexer stops at the end or at an unclosed thing. */
function lex(
  text: string,
  dialect: DdlImportDialect,
): { statements: Token[][]; stop: LexStop } {
  const lexer = new Lexer(text, dialect);
  const statements: Token[][] = [];
  let current: Token[] = [];
  for (;;) {
    const token = lexer.next();
    if (token) {
      current.push(token);
      continue;
    }
    const stop = lexer.stop;
    if (current.length > 0) statements.push(current);
    current = [];
    if (stop.kind !== 'end') return { statements, stop };
  }
}

/** The tokens as `<kind> <source text>`, statements split by `|`. */
const shown = (text: string, dialect: DdlImportDialect): string[] =>
  lex(text, dialect)
    .statements.map((statement) =>
      statement.map((token) => `${token.kind} ${token.text}`),
    )
    .reduce<string[]>(
      (all, statement, at) =>
        at === 0 ? statement : [...all, '|', ...statement],
      [],
    );

/** The one token of `text`. */
function only(text: string, dialect: DdlImportDialect): Token {
  const { statements, stop } = lex(text, dialect);
  expect(stop).toEqual({ kind: 'eof' });
  expect(statements).toHaveLength(1);
  expect(statements[0]).toHaveLength(1);
  return statements[0]![0]!;
}

const split = (text: string, dialect: DdlImportDialect): SplitStatement[] => [
  ...splitStatements(text, dialect),
];

/** The classification of the one statement of `text`, without its tokens. */
function classified(text: string, dialect: DdlImportDialect) {
  const statements = split(text, dialect);
  expect(statements).toHaveLength(1);
  const statement = statements[0]!;
  if (statement.type === 'read') return { type: 'read', read: statement.read };
  return statement;
}

describe('렉서와 문장: 토큰', () => {
  test.each(both)(
    '%s: a number followed by word characters is one word',
    (d) => {
      expect(shown('0x1F 2fa_code 1e 12$ 1.5abc', d)).toEqual([
        'word 0x1F',
        'word 2fa_code',
        'word 1e',
        'word 12$',
        'word 1.5abc',
      ]);
    },
  );

  test.each(both)('%s: numbers', (d) => {
    expect(shown('1 1.5 .5 1e3 1.5E+3 2e-7 1. 1e+', d)).toEqual([
      'number 1',
      'number 1.5',
      'number .5',
      'number 1e3',
      'number 1.5E+3',
      'number 2e-7',
      'number 1',
      'symbol .',
      'word 1e',
      'symbol +',
    ]);
  });

  test.each(both)('%s: symbols are one character, but :: is one token', (d) => {
    expect(shown('a::int>=b(c),:', d)).toEqual([
      'word a',
      'symbol ::',
      'word int',
      'symbol >',
      'symbol =',
      'word b',
      'symbol (',
      'word c',
      'symbol )',
      'symbol ,',
      'symbol :',
    ]);
  });

  test.each(both)(
    '%s: words take $, digits, _ and characters from U+0080',
    (d) => {
      expect(shown('a$b _x9 한글_1 a\u00a0b \u{1F600}x', d)).toEqual([
        'word a$b',
        'word _x9',
        'word 한글_1',
        'word a\u00a0b',
        'word \u{1F600}x',
      ]);
    },
  );

  test.each(both)('%s: the six white space characters', (d) => {
    expect(shown('a b\tc\nd\re\ff\vg', d)).toEqual(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((w) => `word ${w}`),
    );
  });

  test('postgresql: $ that opens no dollar quote is a symbol', () => {
    expect(shown('$1 $a b', pg)).toEqual([
      'symbol $',
      'number 1',
      'symbol $',
      'word a',
      'word b',
    ]);
  });

  test.each(both)('%s: tokens keep their start and end', (d) => {
    const { statements } = lex("  ab 'c''d' x", d);
    expect(
      statements[0]!.map((token) => [token.start, token.end, token.text]),
    ).toEqual([
      [2, 4, 'ab'],
      [5, 11, "'c''d'"],
      [12, 13, 'x'],
    ]);
  });
});

describe('렉서와 문장: 주석', () => {
  test.each(both)('%s: -- with a space runs to the end of the line', (d) => {
    expect(shown('a -- b ; c\nd', d)).toEqual(['word a', 'word d']);
  });

  test('postgresql: --x is a comment', () => {
    expect(shown('a --x\nb', pg)).toEqual(['word a', 'word b']);
  });

  test('mysql: --x is not a comment', () => {
    expect(shown('a --x\nb', my)).toEqual([
      'word a',
      'symbol -',
      'symbol -',
      'word x',
      'word b',
    ]);
  });

  test.each([['a --\tb\nc'], ['a --\u0001b\nc'], ['a --\rb\nc'], ['a --\nc']])(
    'mysql: -- before white space or a control character is a comment: %j',
    (text) => {
      expect(shown(text, my)).toEqual(['word a', 'word c']);
    },
  );

  test('mysql: -- at the end of the text is a comment', () => {
    expect(shown('a --', my)).toEqual(['word a']);
  });

  test('mysql: # runs to the end of the line; in postgresql it is a symbol', () => {
    expect(shown('a #b\nc', my)).toEqual(['word a', 'word c']);
    expect(shown('a #b', pg)).toEqual(['word a', 'symbol #', 'word b']);
  });

  test('postgresql: block comments nest', () => {
    expect(shown('a /* x /* y */ z */ b', pg)).toEqual(['word a', 'word b']);
  });

  test('mysql: block comments do not nest', () => {
    expect(shown('a /* x /* y */ z */ b', my)).toEqual([
      'word a',
      'word z',
      'symbol *',
      'symbol /',
      'word b',
    ]);
  });

  test('mysql: the text of a conditional comment is read', () => {
    expect(shown('/*!50503 CREATE TABLE t */ x', my)).toEqual([
      'word CREATE',
      'word TABLE',
      'word t',
      'word x',
    ]);
    expect(shown('/*M!100100 SET a=1 */', my)).toEqual([
      'word SET',
      'word a',
      'symbol =',
      'number 1',
    ]);
    expect(shown('/*!SET b*/', my)).toEqual(['word SET', 'word b']);
  });

  test('mysql: a conditional comment may close after the end of a statement', () => {
    expect(shown('/*!40101 SET a=1 */;', my)).toEqual([
      'word SET',
      'word a',
      'symbol =',
      'number 1',
    ]);
    expect(shown('/*!50003 SELECT 1; */ SELECT 2;', my)).toEqual([
      'word SELECT',
      'number 1',
      '|',
      'word SELECT',
      'number 2',
    ]);
  });

  test('mysql: a plain comment inside a conditional one closes at its own */', () => {
    expect(shown('/*!40101 SELECT /* c */ 4 */', my)).toEqual([
      'word SELECT',
      'number 4',
    ]);
  });

  test('mysql: a conditional comment inside an open one does not nest (D-06)', () => {
    expect(shown('/*!40101 SELECT /*!40101 2 */ 3 */', my)).toEqual([
      'word SELECT',
      'number 2',
      'number 3',
      'symbol *',
      'symbol /',
    ]);
  });

  test('mysql: */ with no open conditional comment is two symbols', () => {
    expect(shown('a */', my)).toEqual(['word a', 'symbol *', 'symbol /']);
  });

  test('postgresql: /*! is a plain comment', () => {
    expect(shown('/*!50503 CREATE */ x', pg)).toEqual(['word x']);
  });
});

describe('렉서와 문장: 글 리터럴', () => {
  test.each([
    [String.raw`'\0'`, '\u0000'],
    [String.raw`'\b'`, '\b'],
    [String.raw`'\n'`, '\n'],
    [String.raw`'\r'`, '\r'],
    [String.raw`'\t'`, '\t'],
    [String.raw`'\Z'`, '\u001a'],
    [String.raw`'\z'`, 'z'],
    [String.raw`'\%'`, String.raw`\%`],
    [String.raw`'\_'`, String.raw`\_`],
    [String.raw`'\q'`, 'q'],
    [String.raw`'\\'`, '\\'],
    [String.raw`'a\'b'`, "a'b"],
    [String.raw`'a''b'`, "a'b"],
    [String.raw`"a""b"`, 'a"b'],
    [String.raw`"q"`, 'q'],
    [String.raw`"\""`, '"'],
  ])('mysql: %s is a string with value %j', (text, value) => {
    const token = only(text, my);
    expect(token.kind).toBe('string');
    expect(token.value).toBe(value);
  });

  test.each([
    [String.raw`'a\b'`, String.raw`a\b`],
    [String.raw`'a\'`, 'a\\'],
    [String.raw`'a''b'`, "a'b"],
    ["''", ''],
  ])(
    'postgresql: %s is a string with value %j (\\ is a character)',
    (text, value) => {
      const token = only(text, pg);
      expect(token.kind).toBe('string');
      expect(token.value).toBe(value);
    },
  );

  test('postgresql: "…" is a quoted identifier, in mysql a string', () => {
    expect(only('"a""b"', pg)).toMatchObject({ kind: 'quoted', value: 'a"b' });
    expect(only('"a""b"', my)).toMatchObject({ kind: 'string', value: 'a"b' });
  });

  test('mysql: `…` is a quoted identifier; in postgresql ` is a symbol', () => {
    expect(only('`a``b`', my)).toMatchObject({ kind: 'quoted', value: 'a`b' });
    expect(shown('`a`', pg)).toEqual(['symbol `', 'word a', 'symbol `']);
  });

  test.each([
    ['""', pg],
    ['``', my],
  ] as const)('an empty quoted identifier %s is a token', (text, d) => {
    expect(only(text, d)).toMatchObject({ kind: 'quoted', value: '' });
  });

  test.each([
    [String.raw`E'a\nb'`, 'a\nb'],
    [String.raw`e'\b\f\r\t'`, '\b\f\r\t'],
    [String.raw`E'\101'`, 'A'],
    [String.raw`E'\1011'`, 'A1'],
    [String.raw`E'\7'`, '\u0007'],
    [String.raw`E'\x41'`, 'A'],
    [String.raw`E'\x411'`, 'A1'],
    [String.raw`E'\x4'`, '\u0004'],
    [String.raw`E'A'`, 'A'],
    [String.raw`E'\U00000041'`, 'A'],
    [String.raw`E'\U0001F600'`, '\u{1F600}'],
    [String.raw`E'\8\9'`, '89'],
    [String.raw`E'\\'`, '\\'],
    [String.raw`E'\''`, "'"],
    [String.raw`E'a''b'`, "a'b"],
    [String.raw`E'\q'`, 'q'],
    [String.raw`E'\x41\101A'`, 'AAA'],
  ])('postgresql: %s is an escape literal with value %j', (text, value) => {
    const token = only(text, pg);
    expect(token).toMatchObject({ kind: 'string', text, value });
  });

  test.each([
    [String.raw`E'\0'`],
    [String.raw`E'\x80'`],
    [String.raw`E'\xEA'`],
    [String.raw`E'\377'`],
    [String.raw`E'\u00'`],
    [String.raw`E'\xg'`],
    [String.raw`E'\x'`],
    [String.raw`E'\uD800'`],
    [String.raw`E'\U00110000'`],
    [String.raw`E'\u0000'`],
  ])('postgresql: %s is a literal that cannot be read', (text) => {
    const token = only(text, pg);
    expect(token.kind).toBe('string');
    expect(token.text).toBe(text);
    expect(token.value).toBeUndefined();
  });

  test('mysql: E is a word before a string', () => {
    expect(shown(String.raw`E'\x41'`, my)).toEqual([
      'word E',
      String.raw`string '\x41'`,
    ]);
  });

  test('postgresql: E inside a longer word does not open an escape literal', () => {
    expect(shown("xe'a'", pg)).toEqual(['word xe', "string 'a'"]);
  });

  test('postgresql: dollar quotes are one string literal with the text between the tags', () => {
    expect(only("$$a;'b$$", pg)).toMatchObject({
      kind: 'string',
      value: "a;'b",
    });
    expect(only('$tag$x$$y;$tag$', pg)).toMatchObject({
      kind: 'string',
      value: 'x$$y;',
    });
    expect(only('$_é$x$_é$', pg)).toMatchObject({ kind: 'string', value: 'x' });
  });

  test.each([
    ["U&'x'", pg, ['word U', 'symbol &', "string 'x'"]],
    ["B'01'", pg, ['word B', "string '01'"]],
    ["X'1F'", pg, ['word X', "string '1F'"]],
    ["_utf8mb4'x'", my, ['word _utf8mb4', "string 'x'"]],
    ["N'x'", my, ['word N', "string 'x'"]],
    ["b'0'", my, ['word b', "string '0'"]],
  ] as const)(
    'a prefixed literal %s is more than one token',
    (text, d, tokens) => {
      expect(shown(text, d)).toEqual(tokens);
    },
  );
});

describe('렉서와 문장: 문장의 끝', () => {
  test.each(both)(
    '%s: ; ends a statement; ;; makes no empty statement',
    (d) => {
      expect(shown('a;;; b ; c', d)).toEqual([
        'word a',
        '|',
        'word b',
        '|',
        'word c',
      ]);
    },
  );

  test.each(both)(
    '%s: ; inside quotes and comments does not end a statement',
    (d) => {
      expect(shown("a ';' /* ; */ b", d)).toEqual([
        'word a',
        "string ';'",
        'word b',
      ]);
    },
  );

  test('postgresql: ; inside dollar quotes does not end a statement', () => {
    expect(shown('a $$ ; $$ b; c', pg)).toEqual([
      'word a',
      'string $$ ; $$',
      'word b',
      '|',
      'word c',
    ]);
  });

  test('mysql: DELIMITER changes the end text and is a statement of its own line', () => {
    const text =
      'DELIMITER ;;\nCREATE TRIGGER x BEGIN SET a=1; END;;\nDELIMITER ;\nSELECT 1;';
    expect(shown(text, my)).toEqual([
      'line DELIMITER ;;',
      '|',
      'word CREATE',
      'word TRIGGER',
      'word x',
      'word BEGIN',
      'word SET',
      'word a',
      'symbol =',
      'number 1',
      'symbol ;',
      'word END',
      '|',
      'line DELIMITER ;',
      '|',
      'word SELECT',
      'number 1',
    ]);
  });

  test('mysql: an empty DELIMITER line keeps the end text', () => {
    expect(shown('delimiter \t\nSELECT 1; SELECT 2', my)).toEqual([
      'line delimiter \t',
      '|',
      'word SELECT',
      'number 1',
      '|',
      'word SELECT',
      'number 2',
    ]);
  });

  test('mysql: the end text is found inside a word', () => {
    expect(shown('DELIMITER $$\nBEGIN x; END$$ SELECT 1$$', my)).toEqual([
      'line DELIMITER $$',
      '|',
      'word BEGIN',
      'word x',
      'symbol ;',
      'word END',
      '|',
      'word SELECT',
      'number 1',
    ]);
  });

  test('mysql: DELIMITER only counts as the first token of a statement', () => {
    expect(shown('SELECT DELIMITER ;;\n', my)).toEqual([
      'word SELECT',
      'word DELIMITER',
    ]);
  });

  test('postgresql: DELIMITER is a word', () => {
    expect(shown('DELIMITER ;;', pg)).toEqual(['word DELIMITER']);
  });

  test('postgresql: a psql meta command line is one statement', () => {
    expect(shown("\\restrict abc 'x\nSELECT 1;", pg)).toEqual([
      "line \\restrict abc 'x",
      '|',
      'word SELECT',
      'number 1',
    ]);
    expect(shown('SELECT 1; /* c */ \\connect db', pg)).toEqual([
      'word SELECT',
      'number 1',
      '|',
      'line \\connect db',
    ]);
  });

  test('postgresql: \\ that is not the first token is a symbol', () => {
    expect(shown('SELECT \\x;', pg)).toEqual([
      'word SELECT',
      'symbol \\',
      'word x',
    ]);
  });

  test('postgresql: the data of COPY … FROM stdin is skipped to the \\. line', () => {
    const lexer = new Lexer(
      "COPY t FROM stdin; tail\n1\t;'x\n\\. \n\\.\nb",
      pg,
    );
    const tokens: string[] = [];
    for (let token = lexer.next(); token; token = lexer.next()) {
      tokens.push(token.text);
    }
    expect(lexer.stop).toEqual({ kind: 'end' });
    lexer.skipCopyData();
    expect(lexer.next()?.text).toBe('b');
    expect(tokens).toEqual(['COPY', 't', 'FROM', 'stdin']);
  });

  test('postgresql: a \\. line with a carriage return ends the data (D-06)', () => {
    const lexer = new Lexer('COPY t FROM stdin;\r\n1\r\n\\.\r\nb', pg);
    while (lexer.next());
    lexer.skipCopyData();
    expect(lexer.next()?.text).toBe('b');
  });

  test('postgresql: without a \\. line the data runs to the end', () => {
    const lexer = new Lexer('COPY t FROM stdin;\n1\n\\.x\n', pg);
    while (lexer.next());
    lexer.skipCopyData();
    expect(lexer.next()).toBeUndefined();
    expect(lexer.stop).toEqual({ kind: 'eof' });
  });
});

describe('렉서와 문장: 닫히지 않은 것', () => {
  test.each([
    ["a; b 'x", pg, 'string', 5],
    ["a; b 'x\\'", my, 'string', 5],
    ['a; b "x', pg, 'quoted identifier', 5],
    ['a; b "x', my, 'string', 5],
    ['a; b `x', my, 'quoted identifier', 5],
    ['a; b /* x', pg, 'comment', 5],
    ['a; b /* x', my, 'comment', 5],
    ['a; b /* /* */', pg, 'comment', 5],
    ['a; b $t$ x $$', pg, 'dollar-quoted string', 5],
    ["a; b E'x\\'", pg, 'string', 5],
  ] as const)('%j (%s) stops as an unclosed %s at %i', (text, d, what, at) => {
    expect(lex(text, d).stop).toEqual({ kind: 'unterminated', what, at });
  });

  test('mysql: a conditional comment open at the end is an unclosed comment at its mark (D-06)', () => {
    expect(lex('/*!40101 SELECT 1', my).stop).toEqual({
      kind: 'unterminated',
      what: 'comment',
      at: 0,
    });
    const { statements, stop } = lex("x; /*M!1 SET a=1; SELECT 'b", my);
    expect(stop).toEqual({ kind: 'unterminated', what: 'comment', at: 3 });
    expect(statements.map((s) => s.map((t) => t.text))).toEqual([
      ['x'],
      ['SET', 'a', '=', '1'],
      ['SELECT'],
    ]);
  });
});

describe('렉서와 문장: 분류', () => {
  test.each([
    ['\\connect db', pg],
    ['DELIMITER ;;', my],
  ] as const)('%s is skipped silently', (text, d) => {
    expect(classified(text, d)).toEqual({ type: 'ignored' });
  });

  test.each([
    ['CREATE TEMPORARY TABLE t (a int)', both, 'CREATE TEMPORARY TABLE'],
    ['CREATE GLOBAL TEMP table t (a int)', both, 'CREATE TEMPORARY TABLE'],
    [
      'CREATE OR REPLACE LOCAL TEMPORARY VIEW v AS SELECT 1',
      [pg],
      'CREATE TEMPORARY VIEW',
    ],
    ['CREATE TEMP sequence s', [pg], 'CREATE TEMPORARY SEQUENCE'],
    ['CREATE TEMP "t" (a int)', [pg], 'CREATE TEMPORARY'],
    ['CREATE TEMPORARY', both, 'CREATE TEMPORARY'],
  ] as const)(
    '%s is a notice %j and keeps no name (D-06)',
    (text, ds, label) => {
      for (const d of ds) {
        expect(classified(text, d)).toEqual({
          type: 'unsupported',
          label,
          at: 0,
        });
      }
    },
  );

  test.each([
    ['CREATE TABLE t (a) AS SELECT 1', pg, 'CREATE TABLE … AS', { table: 't' }],
    [
      'create table s.T (a int) with (x=1) as select 1',
      pg,
      'CREATE TABLE … AS',
      { schema: 's', table: 't' },
    ],
    [
      'CREATE TABLE t (b int) SELECT 2 AS a',
      my,
      'CREATE TABLE … AS',
      { table: 't' },
    ],
    [
      'CREATE TABLE t (b int) ENGINE=InnoDB SELECT 2',
      my,
      'CREATE TABLE … AS',
      { table: 't' },
    ],
    ['CREATE TABLE t2 (LIKE t1)', my, 'CREATE TABLE … LIKE', { table: 't2' }],
    [
      'CREATE TABLE IF NOT EXISTS p1 PARTITION OF p FOR VALUES IN (1)',
      pg,
      'CREATE TABLE … PARTITION OF',
      { table: 'p1' },
    ],
    ['CREATE TABLE t LIKE s', my, 'CREATE TABLE … LIKE', { table: 't' }],
    [
      'CREATE UNLOGGED TABLE t AS SELECT 1',
      pg,
      'CREATE TABLE … AS',
      { table: 't' },
    ],
    [
      'CREATE TABLE x',
      pg,
      'CREATE TABLE without a column list',
      { table: 'x' },
    ],
    [
      'CREATE TABLE x SELECT 1',
      my,
      'CREATE TABLE without a column list',
      { table: 'x' },
    ],
    [
      'CREATE TABLE db.Sch.T AS SELECT 1',
      pg,
      'CREATE TABLE … AS',
      { schema: 'sch', table: 't' },
    ],
    [
      'CREATE TABLE db.Sch.T AS SELECT 1',
      my,
      'CREATE TABLE … AS',
      { schema: 'Sch', table: 'T' },
    ],
    [
      'CREATE TABLE public."ADDRESS" AS SELECT 1',
      pg,
      'CREATE TABLE … AS',
      { schema: 'public', table: 'ADDRESS' },
    ],
    [
      'CREATE TABLE `S`.`a``b` LIKE c',
      my,
      'CREATE TABLE … LIKE',
      { schema: 'S', table: 'a`b' },
    ],
  ] as const)(
    '%s (%s) is "%s" and keeps the name',
    (text, d, label, remember) => {
      expect(classified(text, d)).toEqual({
        type: 'unsupported',
        label,
        at: 0,
        remember,
      });
    },
  );

  test.each([
    ['CREATE TABLE t (a int)', both],
    ['CREATE TABLE IF NOT EXISTS t (a int) ENGINE=InnoDB', both],
    ['CREATE UNLOGGED TABLE public.t (a int)', both],
    ['CREATE OR REPLACE TABLE t (a int)', both],
    ['CREATE TABLE t2 (LIKE t1)', [pg]],
    ['CREATE TABLE t (b int) SELECT 2', [pg]],
    ['CREATE TABLE t (a int', both],
    ['CREATE TABLE;', both],
    ['CREATE TABLE (a int)', both],
    ['CREATE TABLE IF NOT EXISTS', both],
    ['CREATE TABLE a.b.c.d (x int)', both],
    ['CREATE TABLE a. (x int)', both],
    ['CREATE TABLE a.b.c.d AS SELECT 1', both],
  ] as const)('%s is a CREATE TABLE the import reads', (text, ds) => {
    for (const d of ds) {
      expect(classified(text, d)).toEqual({
        type: 'read',
        read: 'create-table',
      });
    }
  });

  test.each([
    ['CREATE INDEX i ON t (a)', both],
    ['CREATE UNIQUE INDEX i ON t (a)', both],
    ['CREATE FULLTEXT INDEX i ON t (a)', [my]],
    ['CREATE SPATIAL INDEX i ON t (a)', [my]],
  ] as const)('%s is a CREATE INDEX the import reads', (text, ds) => {
    for (const d of ds) {
      expect(classified(text, d)).toEqual({
        type: 'read',
        read: 'create-index',
      });
    }
  });

  test.each(
    [
      'SCHEMA',
      'DATABASE',
      'SEQUENCE',
      'EXTENSION',
      'ROLE',
      'USER',
      'TABLESPACE',
      'COLLATION',
      'PUBLICATION',
      'SUBSCRIPTION',
      'SERVER',
      'LANGUAGE',
      'STATISTICS',
      'OPERATOR',
      'CAST',
      'CONVERSION',
      'ACCESS',
      'TEXT',
      'LOGFILE',
    ].map((word) => [word]),
  )('CREATE %s is skipped silently', (word) => {
    for (const d of both) {
      expect(classified(`CREATE ${word} x`, d)).toEqual({ type: 'ignored' });
      expect(
        classified(`create or replace ${word.toLowerCase()} x`, d),
      ).toEqual({
        type: 'ignored',
      });
    }
  });

  test.each([
    ['CREATE VIEW v AS SELECT 1', my, 'CREATE VIEW'],
    [
      'CREATE OR REPLACE FUNCTION f() RETURNS int AS $$ x $$',
      pg,
      'CREATE FUNCTION',
    ],
    ['CREATE trigger x', both, 'CREATE TRIGGER'],
    ['CREATE PROCEDURE p() BEGIN END', my, 'CREATE PROCEDURE'],
    ['CREATE DOMAIN d AS int', pg, 'CREATE DOMAIN'],
    [
      '/*!50003 CREATE*/ /*!50017 DEFINER=`r`@`l`*/ /*!50003 TRIGGER t */',
      my,
      'CREATE DEFINER',
    ],
    [
      '/*!50001 CREATE ALGORITHM=UNDEFINED */ /*!50001 VIEW v AS select 1 */',
      my,
      'CREATE ALGORITHM',
    ],
    ['CREATE MATERIALIZED (', pg, 'CREATE MATERIALIZED'],
    ['CREATE FOREIGN', pg, 'CREATE FOREIGN'],
    ['CREATE', both, 'CREATE'],
    ['CREATE (a)', both, 'CREATE'],
    ['CREATE "VIEW" v', pg, 'CREATE'],
    ['CREATE FULLTEXT INDEX i ON t (a)', pg, 'CREATE FULLTEXT'],
    ['CREATE UNIQUE CLUSTERED INDEX i', both, 'CREATE UNIQUE'],
    ['CREATE OR x', both, 'CREATE OR'],
    ['CREATE straße_é x', both, 'CREATE STRAßE_é'],
    ['CREATE VIEW a.b.c.d AS SELECT 1', pg, 'CREATE VIEW'],
    ['CREATE VIEW (', pg, 'CREATE VIEW'],
  ] as const)(
    '%s (%s) is unsupported with the label %s and keeps no name',
    (text, ds, label) => {
      for (const d of typeof ds === 'string' ? [ds] : ds) {
        expect(classified(text, d)).toEqual({
          type: 'unsupported',
          label,
          at: text.indexOf('CREATE'),
        });
      }
    },
  );

  test.each([
    ['CREATE VIEW v AS SELECT 1', 'CREATE VIEW', { table: 'v' }],
    [
      'CREATE OR REPLACE RECURSIVE VIEW s.v (a) AS SELECT 1',
      'CREATE RECURSIVE VIEW',
      { schema: 's', table: 'v' },
    ],
    [
      'CREATE MATERIALIZED VIEW IF NOT EXISTS "MV" AS SELECT 1',
      'CREATE MATERIALIZED VIEW',
      { table: 'MV' },
    ],
    [
      'CREATE MATERIALIZED VIEW mv AS SELECT 1',
      'CREATE MATERIALIZED VIEW',
      { table: 'mv' },
    ],
    [
      'CREATE TYPE public.Comp AS (a int)',
      'CREATE TYPE',
      { schema: 'public', table: 'comp' },
    ],
    [
      'CREATE FOREIGN TABLE IF NOT EXISTS f (a int) SERVER s',
      'CREATE FOREIGN TABLE',
      { table: 'f' },
    ],
  ] as const)(
    'postgresql: %s is %s and keeps the name',
    (text, label, remember) => {
      expect(classified(text, pg)).toEqual({
        type: 'unsupported',
        label,
        at: 0,
        remember,
      });
    },
  );

  test.each([
    ['ALTER TABLE ONLY public.t OWNER TO x', both],
    ['/*!40000 ALTER TABLE `t` DISABLE KEYS */', [my]],
    ['ALTER TABLE t ENGINE=InnoDB, AUTO_INCREMENT=5, ROW_FORMAT=DYNAMIC', both],
    [
      'ALTER TABLE t ALTER COLUMN c SET STATISTICS 5, ALTER c SET STORAGE PLAIN',
      both,
    ],
    [
      'ALTER TABLE t ALTER c SET COMPRESSION lz4, ALTER COLUMN c SET (n_distinct = 1)',
      both,
    ],
    ['ALTER TABLE IF EXISTS t * ALTER c RESET (n_distinct)', both],
    ['ALTER TABLE t SET (fillfactor = 50), SET LOGGED, RESET (x)', both],
    [
      'ALTER TABLE t ENABLE TRIGGER ALL, DISABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY',
      both,
    ],
    [
      'ALTER TABLE t CLUSTER ON i, REPLICA IDENTITY FULL, NO FORCE ROW LEVEL SECURITY',
      both,
    ],
    [
      'ALTER TABLE t VALIDATE CONSTRAINT c, DEFAULT CHARSET=utf8, CONVERT TO CHARACTER SET x',
      both,
    ],
    ['ALTER TABLE t', both],
    ['ALTER TABLE t ,', both],
  ] as const)('%s has only silent actions and is skipped', (text, ds) => {
    for (const d of ds)
      expect(classified(text, d)).toEqual({ type: 'ignored' });
  });

  test.each([
    ['ALTER TABLE ONLY public.t ADD CONSTRAINT t_pkey PRIMARY KEY (id)'],
    ['ALTER TABLE t OWNER TO x, ADD COLUMN y int'],
    ['ALTER TABLE t SET SCHEMA s'],
    ['ALTER TABLE t DROP COLUMN c'],
    ['ALTER TABLE t ALTER COLUMN c TYPE int'],
    ['ALTER TABLE t ALTER c SET DEFAULT 1'],
    ['ALTER TABLE t ALTER COLUMN c SET NOT NULL'],
    ['ALTER TABLE t ALTER COLUMN c ADD GENERATED ALWAYS AS IDENTITY'],
    ['ALTER TABLE t RENAME TO u'],
    ['ALTER TABLE t MODIFY c int'],
    ['ALTER TABLE t (x)'],
    ['ALTER TABLE'],
    ['ALTER TABLE a.b.c.d OWNER TO x'],
  ])('%s is an ALTER TABLE the import reads', (text) => {
    for (const d of both) {
      expect(classified(text, d)).toEqual({
        type: 'read',
        read: 'alter-table',
      });
    }
  });

  test('postgresql: ALTER SEQUENCE … OWNED BY is read; other ALTER SEQUENCE is skipped', () => {
    expect(
      classified('ALTER SEQUENCE IF EXISTS public.s OWNED BY public.t.id', pg),
    ).toEqual({ type: 'read', read: 'alter-sequence' });
    expect(classified('ALTER SEQUENCE s OWNED BY NONE', pg)).toEqual({
      type: 'read',
      read: 'alter-sequence',
    });
    expect(classified('ALTER SEQUENCE s RESTART', pg)).toEqual({
      type: 'ignored',
    });
    expect(classified('ALTER SEQUENCE s OWNED BY t.id', my)).toEqual({
      type: 'ignored',
    });
  });

  test.each([
    ['ALTER DATABASE d OWNER TO x'],
    ['ALTER SCHEMA s OWNER TO x'],
    ['ALTER VIEW v OWNER TO x'],
    ['ALTER'],
  ])('%s is skipped silently', (text) => {
    for (const d of both)
      expect(classified(text, d)).toEqual({ type: 'ignored' });
  });

  test('DROP TABLE is read, DROP INDEX unsupported, other DROP skipped', () => {
    for (const d of both) {
      expect(classified('DROP TABLE IF EXISTS t', d)).toEqual({
        type: 'read',
        read: 'drop-table',
      });
      expect(classified('drop index i', d)).toEqual({
        type: 'unsupported',
        label: 'DROP INDEX',
        at: 0,
      });
      expect(classified('DROP VIEW v', d)).toEqual({ type: 'ignored' });
      expect(classified('DROP TEMPORARY TABLE t', d)).toEqual({
        type: 'ignored',
      });
    }
  });

  test('postgresql: COMMENT ON TABLE and COLUMN are read, other COMMENT ON skipped', () => {
    expect(classified("COMMENT ON TABLE t IS 'x'", pg)).toEqual({
      type: 'read',
      read: 'comment-on',
    });
    expect(classified("comment on column t.c is 'x'", pg)).toEqual({
      type: 'read',
      read: 'comment-on',
    });
    expect(classified("COMMENT ON INDEX i IS 'x'", pg)).toEqual({
      type: 'ignored',
    });
  });

  test('mysql: COMMENT ON is not a statement the import reads', () => {
    expect(classified("COMMENT ON TABLE t IS 'x'", my)).toEqual({
      type: 'unparsed',
      reason: 'not a statement the import reads',
      at: 0,
    });
  });

  test('USE is read in mysql only', () => {
    expect(classified('USE shop', my)).toEqual({ type: 'read', read: 'use' });
    expect(classified('USE shop', pg)).toEqual({
      type: 'unparsed',
      reason: 'not a statement the import reads',
      at: 0,
    });
  });

  test('SET search_path is read in postgresql only, with search_path second', () => {
    expect(classified('SET search_path = public', pg)).toEqual({
      type: 'read',
      read: 'search-path',
    });
    expect(classified('set SEARCH_PATH to a, b', pg)).toEqual({
      type: 'read',
      read: 'search-path',
    });
    expect(classified('SET LOCAL search_path = a', pg)).toEqual({
      type: 'ignored',
    });
    expect(classified('SET search_path = a', my)).toEqual({ type: 'ignored' });
    expect(
      classified("SELECT pg_catalog.set_config('search_path', '', false)", pg),
    ).toEqual({ type: 'ignored' });
  });

  test.each(
    [
      'SET',
      'SELECT',
      'BEGIN',
      'START',
      'COMMIT',
      'ROLLBACK',
      'SAVEPOINT',
      'RELEASE',
      'LOCK',
      'UNLOCK',
      'GRANT',
      'REVOKE',
      'INSERT',
      'UPDATE',
      'DELETE',
      'REPLACE',
      'TRUNCATE',
      'COPY',
      'ANALYZE',
      'VACUUM',
      'REINDEX',
      'CLUSTER',
      'REFRESH',
      'RESET',
      'SHOW',
      'CALL',
      'DO',
      'FLUSH',
      'SECURITY',
    ].map((word) => [word]),
  )('%s … is skipped silently', (word) => {
    for (const d of both) {
      expect(classified(`${word} x`, d)).toEqual({ type: 'ignored' });
      expect(classified(word.toLowerCase(), d)).toEqual({ type: 'ignored' });
    }
  });

  test.each([
    ['hello world', 0],
    ['  (SELECT 1)', 2],
    ['WITH x AS (SELECT 1) SELECT 1', 0],
    ["'x'", 0],
    ['1 2 3', 0],
    ['COMMENT x', 0],
  ])(
    '%j is not a statement the import reads, at its first token',
    (text, at) => {
      for (const d of both) {
        expect(classified(text, d)).toEqual({
          type: 'unparsed',
          reason: 'not a statement the import reads',
          at,
        });
      }
    },
  );

  test('an unclosed thing makes the statement unparsed whatever its first words', () => {
    expect(split("SELECT 1; INSERT INTO t VALUES ('x", pg)).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'unterminated string', at: 32 },
    ]);
    expect(split('CREATE VIEW v AS SELECT "a', pg)).toEqual([
      { type: 'unparsed', reason: 'unterminated quoted identifier', at: 24 },
    ]);
    expect(split('SELECT 1; /* x', my)).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'unterminated comment', at: 10 },
    ]);
  });

  test('a read statement carries all of its tokens', () => {
    const [statement] = split('CREATE TABLE t (a int) /* c */', pg);
    expect(statement?.type).toBe('read');
    if (statement?.type !== 'read') return;
    expect(statement.tokens.map((token) => token.text)).toEqual([
      'CREATE',
      'TABLE',
      't',
      '(',
      'a',
      'int',
      ')',
    ]);
  });

  test('postgresql: the statement after COPY … FROM stdin data is classified', () => {
    expect(split('COPY t (a) FROM stdin;\nhello;\n\\.\nhello;', pg)).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'not a statement the import reads', at: 33 },
    ]);
    expect(
      split('COPY t FROM stdin WITH (FORMAT csv);\nhello;\n\\.\nhello;', pg),
    ).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'not a statement the import reads', at: 47 },
    ]);
    expect(split('COPY t FROM stdin;\nhello;', my)).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'not a statement the import reads', at: 19 },
    ]);
  });
});

describe('렉서와 문장: 인용', () => {
  test('a name in a message keeps 50 code points', () => {
    const face = '\u{1F600}';
    expect(quote(face.repeat(50))).toBe(`"${face.repeat(50)}"`);
    expect(quote(face.repeat(51))).toBe(`"${face.repeat(50)}…"`);
    expect(quote('a'.repeat(51))).toBe(`"${'a'.repeat(50)}…"`);
  });
});

describe('렉서와 문장: 단계 1 리뷰', () => {
  test('mysql: a long end text that fails late is matched in linear steps (FR-15)', () => {
    const end = `${'a'.repeat(3999)}b`;
    const body = 'a'.repeat(2_000_000);
    const text = `DELIMITER ${end}\n${body}${end}x`;
    const lexer = new Lexer(text, my);
    expect(lexer.next()?.kind).toBe('line');
    expect(lexer.next()).toBeUndefined();
    const word = lexer.next()!;
    expect([word.kind, word.text.length]).toEqual(['word', body.length]);
    expect(lexer.next()).toBeUndefined();
    expect(lexer.stop).toEqual({ kind: 'end' });
    expect(lexer.delimiterSteps).toBeLessThanOrEqual(2 * text.length);
  });

  test('mysql: an end text found again after a DELIMITER back to ;', () => {
    expect(shown('DELIMITER $$\nx $$ y; z $$\nDELIMITER ;\na; b', my)).toEqual([
      'line DELIMITER $$',
      '|',
      'word x',
      '|',
      'word y',
      'symbol ;',
      'word z',
      '|',
      'line DELIMITER ;',
      '|',
      'word a',
      '|',
      'word b',
    ]);
  });

  test('postgresql: CREATE TABLE t (a int)) AS SELECT 1 is read and refused at the unmatched ) (D-06)', () => {
    const text = 'CREATE TABLE t (a int)) AS SELECT 1';
    expect(classified(text, pg).type).toBe('read');
    expect(importDdl(text, pg).issues).toContainEqual({
      code: 'unparsed-statement',
      severity: 'warning',
      line: 1,
      column: 23,
      message: 'CREATE TABLE: unexpected ")"',
    });
  });

  test('postgresql: after an unmatched ) no later AS makes CTAS, even back at level 0 (D-06)', () => {
    expect(classified('CREATE TABLE t (a int)) ( AS SELECT 1', pg).type).toBe(
      'read',
    );
  });

  test.each([
    ['COPY c FROM stdin WITH (FORMAT text);\n1\t;\n\\.\nhello;', 45],
    ['copy c (a) from STDIN;  x\n1\n\\.\nhello;', 31],
  ])('postgresql: %j opens data lines (D-06)', (text, at) => {
    expect(split(text, pg)).toEqual([
      { type: 'ignored' },
      { type: 'unparsed', reason: 'not a statement the import reads', at },
    ]);
  });

  test.each([
    ['COPY (SELECT 1 FROM stdin) TO stdout;\nhello;'],
    ['COPY c FROM "stdin";\nhello;'],
    ['COPY c FROM x stdin;\nhello;'],
  ])('postgresql: %j does not open data lines', (text) => {
    expect(split(text, pg).map((s) => s.type)).toEqual(['ignored', 'unparsed']);
  });

  test('postgresql: U+0080 starts a word', () => {
    expect(only('\u0080a', pg).kind).toBe('word');
  });

  test('mysql: -- then U+001F is a comment', () => {
    expect(lex('x --\u001f; y', my)).toEqual({
      statements: [[expect.objectContaining({ kind: 'word', text: 'x' })]],
      stop: { kind: 'eof' },
    });
  });

  test("postgresql: E'\\uDFFF' cannot be read", () => {
    const token = only("E'\\uDFFF'", pg);
    expect([token.kind, token.value]).toEqual(['string', undefined]);
  });

  test('postgresql: a dollar tag cannot start with a digit', () => {
    expect(lex('$1$x$1$', pg).statements[0]![0]).toMatchObject({
      kind: 'symbol',
      text: '$',
    });
  });

  test('mysql: an unclosed conditional comment is at its first mark', () => {
    expect(split('/*!1 SELECT /*!2 x', my)).toEqual([
      { type: 'unparsed', reason: 'unterminated comment', at: 0 },
    ]);
  });

  test('postgresql: AS inside a bracket after the list does not make CTAS', () => {
    expect(
      classified(
        'CREATE TABLE t (a int) PARTITION BY LIST (a) (PARTITION p VALUES IN ((SELECT 1 AS x)))',
        pg,
      ).type,
    ).toBe('read');
  });

  test('RESET without ( is not a silent ALTER COLUMN action', () => {
    expect(classified('ALTER TABLE t ALTER a RESET x', pg).type).toBe('read');
  });

  test('issues at the same place are ordered by code', () => {
    const issue = (code: 'unknown-table' | 'option-ignored') => ({
      code,
      severity: 'warning' as const,
      line: 1,
      column: 1,
      message: 'm',
    });
    expect(
      compareImportIssues(issue('option-ignored'), issue('unknown-table')),
    ).toBeLessThan(0);
    expect(
      compareImportIssues(issue('unknown-table'), issue('option-ignored')),
    ).toBeGreaterThan(0);
  });

  test('only one byte order mark is removed', () => {
    expect(importDdl('﻿﻿SELECT 1', pg).counts.statements).toEqual({
      imported: 0,
      ignored: 0,
      unsupported: 0,
      unparsed: 1,
    });
  });
});

describe('렉서와 문장: 단계 2 리뷰', () => {
  test('mysql: an end text found again right after a full match (M18)', () => {
    const result = importDdl(
      'DELIMITER a*/a\nCREATE TABLE t (x int)/* a*/a*/a CREATE TABLE u (y int)a*/a',
      my,
    );
    expect(result.issues).toEqual([]);
    expect(result.model!.entities.map((e) => e.data.id)).toEqual(['t', 'u']);
  });
});

describe('렉서와 문장: 단계 9 메모리', () => {
  // FR-02, FR-15: a skipped statement's tokens are let go before the next
  // statement. Counted with weak references and a full collection while the
  // split is still open (not by time), so an array that keeps them until the
  // text ends fails here.
  test.each(['postgresql', 'mysql'] as const)(
    '%s: the tokens of skipped statements are let go before the text ends',
    async (dialect) => {
      setFlagsFromString('--expose-gc');
      const gc = runInNewContext('gc') as () => void;
      const refs: WeakRef<Token>[] = [];
      // Not vi.spyOn: a mock keeps every result it returned.
      const next = Lexer.prototype.next;
      Lexer.prototype.next = function (this: Lexer) {
        const token = next.call(this);
        if (token) refs.push(new WeakRef(token));
        return token;
      };
      try {
        const n = 2000;
        const statements = splitStatements(
          'INSERT INTO t VALUES (1, 2, 3);\n'.repeat(n) +
            'CREATE TABLE t (a int);',
          dialect,
        );
        for (let k = 0; k < n; k += 1) {
          expect(statements.next().value).toEqual({ type: 'ignored' });
        }
        // A new job: weak targets of this one are kept until it ends.
        await new Promise((resolve) => setTimeout(resolve, 0));
        gc();
        expect(refs.length).toBe(11 * n);
        const alive = refs.filter((ref) => ref.deref() !== undefined);
        expect(alive.length).toBeLessThanOrEqual(11);
        expect(statements.next().value).toMatchObject({ type: 'read' });
      } finally {
        Lexer.prototype.next = next;
      }
    },
  );
});

describe('렉서와 문장: 단계 8 리뷰', () => {
  // FR-02, FR-15 (D-06, stage 8 review): only read statements keep all
  // their tokens; a skipped or noticed statement keeps the few the
  // classifier asks for.
  test.each(['postgresql', 'mysql'] as const)(
    '%s: the tokens kept are few per statement besides those of read statements (R2)',
    (dialect) => {
      const values = Array.from({ length: 50 }, (_, k) => `${k}`).join(', ');
      const lines = ['CREATE TABLE t (a int, b int);'];
      for (let k = 0; k < 10_000; k += 1) {
        lines.push(`INSERT INTO t VALUES (${values}), (${values});`);
      }
      lines.push('CREATE VIEW v AS SELECT 1;');
      const work = { kept: 0 };
      let statements = 0;
      let readTokens = 0;
      for (const statement of splitStatements(
        lines.join('\n'),
        dialect,
        work,
      )) {
        statements += 1;
        if (statement.type === 'read') readTokens += statement.tokens.length;
      }
      expect(statements).toBe(10_002);
      expect(readTokens).toBe(10);
      expect(work.kept).toBeLessThanOrEqual(8 * statements + readTokens);
    },
  );
});

describe('렉서와 문장: 최종 리뷰', () => {
  test('mysql: an end text inside a number ends the statement (FR-02)', () => {
    const text = 'DELIMITER 2\nSELECT 12\nCREATE TABLE ok (x int)2';
    const result = importDdl(text, my);
    expect(result.issues).toEqual([]);
    expect(result.model!.entities.map((e) => e.data.id)).toEqual(['ok']);
    expect(result.counts.statements).toEqual({
      imported: 1,
      ignored: 2,
      unsupported: 0,
      unparsed: 0,
    });
  });

  test.each([
    ['DELIMITER 2\nSELECT 12', ['word SELECT', 'number 1']],
    ['DELIMITER .\nSELECT 1.5', ['word SELECT', 'number 1', '|', 'number 5']],
    ['DELIMITER 5\nSELECT 1.5', ['word SELECT', 'number 1', 'symbol .']],
    ['DELIMITER 5\nSELECT .5', ['word SELECT', 'symbol .']],
    ['DELIMITER 3\nSELECT 1.23', ['word SELECT', 'number 1.2']],
    ['DELIMITER 3\nSELECT 1e23', ['word SELECT', 'number 1e2']],
    ['DELIMITER e\nSELECT 1e5', ['word SELECT', 'number 1', '|', 'number 5']],
    ['DELIMITER +\nSELECT 1e+5', ['word SELECT', 'word 1e', '|', 'number 5']],
    ['DELIMITER -\nSELECT 1e-5', ['word SELECT', 'word 1e', '|', 'number 5']],
    ['DELIMITER E\nselect 1E5', ['word select', 'number 1', '|', 'number 5']],
    ['DELIMITER 5\nSELECT 1e5', ['word SELECT', 'word 1e']],
    ['DELIMITER x\nSELECT 12x3', ['word SELECT', 'number 12', '|', 'number 3']],
    [
      'DELIMITER :;\nSELECT a::;\nCREATE TABLE ok (x int):;',
      [
        'word SELECT',
        'word a',
        'symbol :',
        '|',
        'word CREATE',
        'word TABLE',
        'word ok',
        'symbol (',
        'word x',
        'word int',
        'symbol )',
      ],
    ],
  ])('mysql: %j ends where its end text starts', (text, tokens) => {
    expect(shown(text, my)).toEqual([
      `line ${text.split('\n')[0]}`,
      '|',
      ...tokens,
    ]);
  });

  test('postgresql: the numbers are as before', () => {
    expect(shown('SELECT 12, 1.5, .5, 1e+5, 1e5x, a::b', pg)).toEqual([
      'word SELECT',
      'number 12',
      'symbol ,',
      'number 1.5',
      'symbol ,',
      'number .5',
      'symbol ,',
      'number 1e+5',
      'symbol ,',
      'word 1e5x',
      'symbol ,',
      'word a',
      'symbol ::',
      'word b',
    ]);
  });

  test('mysql: a long end text that fails late inside a number is matched in linear steps (FR-15)', () => {
    const end = `${'1'.repeat(3999)}b`;
    const body = '1'.repeat(2_000_000);
    const text = `DELIMITER ${end}\n${body}${end}x`;
    const lexer = new Lexer(text, my);
    expect(lexer.next()?.kind).toBe('line');
    expect(lexer.next()).toBeUndefined();
    const number = lexer.next()!;
    expect([number.kind, number.text.length]).toEqual(['number', body.length]);
    expect(lexer.next()).toBeUndefined();
    expect(lexer.stop).toEqual({ kind: 'end' });
    expect(lexer.delimiterSteps).toBeLessThanOrEqual(2 * text.length);
  });
});

describe('렉서와 문장: 최종 리뷰 재확인', () => {
  test('mysql: numbers cut by an end text are read once, not again per statement (FR-15)', () => {
    const N = 8000;
    const text = `DELIMITER 2\n${'12'.repeat(N)}\nCREATE TABLE ok(x int)2`;
    const lexer = new Lexer(text, my);
    let statements = 0;
    let tokens = 0;
    for (;;) {
      if (lexer.next()) {
        tokens += 1;
        continue;
      }
      if (lexer.stop.kind !== 'end') break;
      statements += 1;
    }
    expect(lexer.stop).toEqual({ kind: 'eof' });
    expect(statements).toBe(N + 2);
    expect(tokens).toBeGreaterThan(N);
    expect(lexer.numberSteps).toBeGreaterThan(0);
    expect(lexer.numberSteps).toBeLessThanOrEqual(2 * text.length);
    expect(lexer.delimiterSteps).toBeLessThanOrEqual(2 * text.length);
  });

  test('mysql: the import of that text keeps its result', () => {
    const N = 2000;
    const result = importDdl(
      `DELIMITER 2\n${'12'.repeat(N)}\nCREATE TABLE ok(x int)2`,
      my,
      { subjectAreas: false },
    );
    expect(result.model!.entities.map((e) => e.data.id)).toEqual(['ok']);
    expect(result.counts.statements).toEqual({
      imported: 1,
      ignored: 1,
      unsupported: 0,
      unparsed: N,
    });
  });
});
