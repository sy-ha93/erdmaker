import {
  type ColumnDef,
  columnDefinition,
  createIndex,
  readDefault,
  type Definitions,
  definitions,
  isTableConstraint,
  type KeyDef,
  type Note,
  optionNote,
  tableConstraint,
  tableOptions,
} from './column.js';
import {
  Brackets,
  type Cursor,
  firstMismatch,
  isName,
  isSymbol,
  keyword,
  type NameRef,
  type QualifiedRef,
  Reading,
  unexpected,
  Unparsed,
} from './cursor.js';
import { quote } from './issues.js';
import type { Token } from './lexer.js';
import { asciiUpper, type ReadKind } from './statements.js';
import type { DdlImportDialect } from './types.js';

/** One element of `CREATE TABLE`: definitions, or PostgreSQL's `LIKE` (dropped with a note). */
export interface CreateTable {
  kind: 'create-table';
  name: QualifiedRef;
  elements: Definitions[];
  comment?: string;
  /** `LIKE` and `INHERITS`. */
  notes: Note[];
}

/** An action of `ALTER TABLE` (appendix A.2's table). */
export type AlterAction =
  | { kind: 'silent' }
  | { kind: 'unsupported'; at: number; label: string }
  | { kind: 'add'; definitions: Definitions; notes: Note[] }
  | { kind: 'modify'; column: ColumnDef; notes: Note[] }
  | { kind: 'set-default'; column: NameRef; value: Token[] }
  | { kind: 'drop-default'; column: NameRef }
  | { kind: 'not-null'; column: NameRef; notNull: boolean }
  | { kind: 'identity'; column: NameRef; text: string };

export type ParsedStatement =
  | CreateTable
  | { kind: 'create-index'; table: QualifiedRef; key: KeyDef }
  | { kind: 'alter-table'; table: QualifiedRef; actions: AlterAction[] }
  | {
      kind: 'comment-on';
      table: QualifiedRef;
      column?: NameRef;
      /** `undefined`: `IS NULL` or an empty text, no comment. */
      comment?: string;
    }
  | { kind: 'drop-table'; tables: QualifiedRef[] }
  | {
      kind: 'alter-sequence';
      sequence: QualifiedRef;
      owner?: { table: QualifiedRef; column: NameRef };
    }
  | { kind: 'use'; schema: NameRef }
  | { kind: 'search-path'; schemas: string[] };

/** `<종류>` of FR-10's `unparsed-statement`. */
export const STATEMENT_LABELS: Readonly<Record<ReadKind, string>> = {
  'create-table': 'CREATE TABLE',
  'create-index': 'CREATE INDEX',
  'alter-table': 'ALTER TABLE',
  'comment-on': 'COMMENT ON',
  'drop-table': 'DROP TABLE',
  use: 'USE',
  'search-path': 'SET search_path',
  'alter-sequence': 'statement',
};

/**
 * Reads one statement of a read kind by appendix A.3. Not read: the
 * earliest of the grammar error and the value problems of FR-02 (a grammar
 * error wins at the same place).
 */
export function parseStatement(
  read: ReadKind,
  tokens: readonly Token[],
  dialect: DdlImportDialect,
): ParsedStatement | Unparsed {
  const reading = new Reading(tokens, dialect);
  const c = reading.cursor(0, tokens.length);
  let parsed: ParsedStatement | undefined;
  let error: Unparsed | undefined;
  try {
    parsed = PARSERS[read](c);
  } catch (thrown) {
    if (!(thrown instanceof Unparsed)) throw thrown;
    error = thrown;
  }
  let first = error;
  for (const problem of reading.problems) {
    if (first === undefined || problem.at < first.at) first = problem;
  }
  // D-06 (stage 2 review, fix recheck): a closer of the other kind is a
  // grammar error at it. Only an error before the opener of the bracket it
  // tried to close beats it: the errors from that bracket on come of
  // cutting the bracket there.
  const mismatch = firstMismatch(tokens);
  if (mismatch) {
    const before = [error, ...reading.problems].filter(
      (found): found is Unparsed =>
        found !== undefined && found.at < mismatch.opener.start,
    );
    first = before.reduce<Unparsed | undefined>(
      (best, found) =>
        best === undefined || found.at < best.at ? found : best,
      undefined,
    );
    return first ?? unexpected(mismatch.closer);
  }
  return first ?? parsed!;
}

const PARSERS: Readonly<Record<ReadKind, (c: Cursor) => ParsedStatement>> = {
  'create-table': createTable,
  'create-index': (c) => {
    const { table, key } = createIndex(c);
    return { kind: 'create-index', table, key };
  },
  'alter-table': alterTable,
  'comment-on': commentOn,
  'drop-table': dropTable,
  'alter-sequence': alterSequence,
  use: (c) => {
    c.expect('use');
    const schema = c.name();
    c.end();
    return { kind: 'use', schema };
  },
  'search-path': searchPath,
};

function createTable(c: Cursor): CreateTable {
  const reading = c.reading;
  c.expect('create');
  if (c.word() === 'or' && c.word(1) === 'replace') c.i += 2;
  c.take('global', 'local', 'unlogged');
  c.expect('table');
  c.takeIfNotExists();
  const name = c.qualified();
  c.expectSymbol('(');
  const open = c.i;
  const brackets = new Brackets();
  brackets.step(reading.tokens[open - 1]);
  let close = -1;
  for (let k = open; k < c.to; k += 1) {
    const token = reading.tokens[k];
    const step = brackets.step(token);
    // A closer of the other kind ends the list here; the check below refuses it (D-06).
    if (step === 'mismatch' || (step === 'close' && brackets.depth === 0)) {
      close = k;
      break;
    }
  }
  const end = close < 0 ? c.to : close;
  const parts = reading.split(
    open,
    end,
    close < 0 ? undefined : reading.tokens[close],
  );
  const statement: CreateTable = {
    kind: 'create-table',
    name,
    elements: [],
    notes: [],
  };
  for (const part of parts) {
    const inner = reading.cursor(part.from, part.to, part.after);
    if (inner.done()) throw inner.missing();
    if (reading.postgresql && inner.word() === 'like') {
      statement.notes.push(optionNote(inner.peek()!, 'LIKE'));
      continue;
    }
    statement.elements.push(definitions(inner));
  }
  if (close < 0) throw c.missing();
  c.i = close + 1;
  const comment = tableOptions(c, statement.notes);
  if (comment !== undefined) statement.comment = comment;
  return statement;
}

/** The words after which a second word joins the label of `unsupported-alter` (FR-10). */
const LABEL_SECOND: ReadonlySet<string> = new Set([
  'column',
  'constraint',
  'index',
  'key',
  'primary',
  'foreign',
  'check',
  'partition',
  'to',
  'schema',
]);

const SILENT_ACTIONS: ReadonlySet<string> = new Set([
  'owner',
  'enable',
  'disable',
  'cluster',
  'replica',
  'force',
  'no',
  'validate',
  'reset',
  'auto_increment',
  'engine',
  'default',
  'convert',
  'row_format',
]);

function alterTable(c: Cursor): ParsedStatement {
  const reading = c.reading;
  c.expect('alter');
  c.expect('table');
  if (c.word() === 'if' && c.word(1) === 'exists') c.i += 2;
  c.take('only');
  const table = c.qualified();
  c.takeSymbol('*');
  const actions = reading
    .split(c.i, c.to, undefined)
    .map((part) => alterAction(reading.cursor(part.from, part.to, part.after)));
  return { kind: 'alter-table', table, actions };
}

function unsupported(c: Cursor, label?: string): AlterAction {
  const first = c.peek()!;
  if (label === undefined) {
    // D-06 (stage 2 review): only words are upper-cased; another token is shown as written.
    label = first.kind === 'word' ? asciiUpper(first.text) : first.text;
    // D-06 (fix recheck): the second word joins whatever the first token is.
    const second = c.peek(1);
    const word = keyword(second);
    if (word !== undefined && LABEL_SECOND.has(word)) {
      label += ` ${asciiUpper(second!.text)}`;
    }
  }
  return { kind: 'unsupported', at: first.start, label };
}

/** MySQL's `FIRST` or `AFTER <column>` at the end of a column definition: taken off with a note. */
function placement(c: Cursor, notes: Note[]): Cursor {
  if (c.reading.postgresql) return c;
  const last = c.to - 1;
  const tokens = c.reading.tokens;
  let cut = -1;
  // D-06 (stage 2 review): only after the column name and its type.
  const earliest = c.i + 2;
  if (last >= earliest && keyword(tokens[last]) === 'first') cut = last;
  else if (
    last - 1 >= earliest &&
    keyword(tokens[last - 1]) === 'after' &&
    isName(tokens[last])
  ) {
    cut = last - 1;
  }
  if (cut < 0) return c;
  const word = tokens[cut]!;
  notes.push({
    code: 'option-ignored',
    at: word.start,
    message: (table, column) =>
      `column ${quote(table)}.${quote(column!)}: ${keyword(word) === 'first' ? 'FIRST' : 'AFTER'} is not imported`,
  });
  return c.reading.cursor(c.i, cut, word);
}

function alterAction(c: Cursor): AlterAction {
  if (c.done()) return { kind: 'silent' };
  const word = c.word();
  const pg = c.reading.postgresql;
  if (word === 'add') {
    const after = c.reading.cursor(c.i + 1, c.to, c.after);
    if (isTableConstraint(after)) {
      const out: Definitions = { keys: [], foreignKeys: [], notes: [] };
      tableConstraint(after, out);
      return { kind: 'add', definitions: out, notes: [] };
    }
    if (after.word() === 'partition') return unsupported(c, 'ADD PARTITION');
    after.take('column');
    after.takeIfNotExists();
    const notes: Note[] = [];
    const column = columnDefinition(placement(after, notes));
    return {
      kind: 'add',
      definitions: { column, keys: [], foreignKeys: [], notes: [] },
      notes,
    };
  }
  if (word === 'modify' && !pg) {
    const after = c.reading.cursor(c.i + 1, c.to, c.after);
    after.take('column');
    const notes: Note[] = [];
    const column = columnDefinition(placement(after, notes));
    return { kind: 'modify', column, notes };
  }
  if (word === 'alter') return alterColumn(c);
  if (word !== undefined && SILENT_ACTIONS.has(word)) return { kind: 'silent' };
  if (word === 'set' && c.word(1) !== 'schema') return { kind: 'silent' };
  return unsupported(c);
}

/** `ALTER [COLUMN] <c> …` (appendix A.2). */
function alterColumn(c: Cursor): AlterAction {
  const pg = c.reading.postgresql;
  let k = 1;
  if (c.word(1) === 'column') k = 2;
  if (!isName(c.peek(k))) return unsupported(c);
  const w = (j: number) => c.word(k + 1 + j);
  const rest = (from: number) =>
    c.reading.cursor(c.i + k + 1 + from, c.to, c.after);
  const column = () =>
    c.reading.cursor(c.i + k, c.i + k + 1, c.peek(k + 1)).name();
  if (w(0) === 'set' && w(1) === 'default') {
    const name = column();
    return {
      kind: 'set-default',
      column: name,
      value: readDefault(rest(2), true),
    };
  }
  if (w(0) === 'drop' && w(1) === 'default') {
    const name = column();
    rest(2).end();
    return { kind: 'drop-default', column: name };
  }
  if (
    (w(0) === 'set' || w(0) === 'drop') &&
    w(1) === 'not' &&
    w(2) === 'null'
  ) {
    const name = column();
    rest(3).end();
    return { kind: 'not-null', column: name, notNull: w(0) === 'set' };
  }
  if (pg && w(0) === 'add' && w(1) === 'generated') {
    const words = c.reading.tokens.slice(c.i + k + 2);
    const always = w(2) === 'always' && w(3) === 'as' && w(4) === 'identity';
    const byDefault =
      w(2) === 'by' &&
      w(3) === 'default' &&
      w(4) === 'as' &&
      w(5) === 'identity';
    if (always || byDefault) {
      const count = always ? 4 : 5;
      const tail = rest(1 + count);
      let ok = true;
      if (isSymbol(tail.peek(), '(')) {
        try {
          tail.group();
        } catch {
          ok = false;
        }
      }
      if (ok && tail.done()) {
        const name = column();
        const text = words
          .slice(0, count)
          .map((token) => token.text)
          .join(' ');
        return { kind: 'identity', column: name, text };
      }
    }
    return unsupported(c, 'ALTER COLUMN');
  }
  const next = c.peek(k + 2);
  if (
    w(0) === 'set' &&
    (w(1) === 'statistics' ||
      w(1) === 'storage' ||
      w(1) === 'compression' ||
      isSymbol(next, '('))
  ) {
    return { kind: 'silent' };
  }
  if (w(0) === 'reset' && isSymbol(next, '(')) return { kind: 'silent' };
  return unsupported(c, 'ALTER COLUMN');
}

function commentOn(c: Cursor): ParsedStatement {
  c.expect('comment');
  c.expect('on');
  const what = keyword(c.expect('table', 'column'));
  let table: QualifiedRef;
  let column: NameRef | undefined;
  if (what === 'table') table = c.qualified();
  else ({ table, column } = c.columnPath());
  c.expect('is');
  const value = c.next();
  let comment: string | undefined;
  if (value.kind === 'string') {
    if (value.value === undefined) {
      c.reading.problem(value, 'an escape that cannot be read');
    } else {
      c.reading.checkValue(value, value.value);
      if (value.value !== '') comment = value.value;
    }
    const following = c.peek();
    if (following?.kind === 'string') throw unexpected(following);
  } else if (keyword(value) !== 'null') {
    throw unexpected(value);
  }
  c.end();
  const out: ParsedStatement = { kind: 'comment-on', table };
  if (column) out.column = column;
  if (comment !== undefined) out.comment = comment;
  return out;
}

function dropTable(c: Cursor): ParsedStatement {
  c.expect('drop');
  c.expect('table');
  if (c.word() === 'if' && c.word(1) === 'exists') c.i += 2;
  const tables = [c.qualified()];
  while (c.takeSymbol(',')) tables.push(c.qualified());
  c.take('cascade', 'restrict');
  c.end();
  return { kind: 'drop-table', tables };
}

function alterSequence(c: Cursor): ParsedStatement {
  c.expect('alter');
  c.expect('sequence');
  if (c.word() === 'if' && c.word(1) === 'exists') c.i += 2;
  const sequence = c.qualified();
  c.expect('owned');
  c.expect('by');
  if (c.word() === 'none' && c.peek(1) === undefined) {
    c.i += 1;
    return { kind: 'alter-sequence', sequence };
  }
  const owner = c.columnPath();
  c.end();
  return { kind: 'alter-sequence', sequence, owner };
}

/** `"$user"`, `pg_catalog` and the empty text are left out (FR-03). */
const LEFT_OUT: ReadonlySet<string> = new Set(['$user', 'pg_catalog', '']);

function searchPath(c: Cursor): ParsedStatement {
  c.expect('set');
  c.expect('search_path');
  if (!c.takeSymbol('=')) c.expect('to');
  const schemas: string[] = [];
  // D-06 (stage 2 review): an unquoted DEFAULT as the whole value goes back to the state the text began in; in a list it is refused.
  if (c.word() === 'default' && c.i + 1 === c.to) {
    c.i += 1;
    return { kind: 'search-path', schemas };
  }
  for (;;) {
    const token = c.peek();
    if (keyword(token) === 'default') throw unexpected(token!);
    let value: string;
    if (token?.kind === 'string') {
      c.i += 1;
      if (token.value === undefined) {
        c.reading.problem(token, 'an escape that cannot be read');
        value = '';
      } else {
        c.reading.checkValue(token, token.value);
        value = token.value;
      }
      const following = c.peek();
      if (following?.kind === 'string') throw unexpected(following);
    } else {
      value = c.name().value;
    }
    if (!LEFT_OUT.has(value)) schemas.push(value);
    if (!c.takeSymbol(',')) break;
  }
  c.end();
  return { kind: 'search-path', schemas };
}
