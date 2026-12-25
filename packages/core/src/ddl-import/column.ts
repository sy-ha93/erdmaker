import { asciiUpper } from './statements.js';
import {
  closes,
  type Cursor,
  isName,
  isSymbol,
  keyword,
  type NameRef,
  opens,
  type QualifiedRef,
  type Reading,
  unexpected,
  Unparsed,
} from './cursor.js';
import { quote } from './issues.js';
import type { Token } from './lexer.js';
import type { DdlImportIssueCode } from './types.js';

/**
 * A warning a statement gives once it is read and applied (FR-01: those of
 * reading). `message` gets the table (`<t>`) and, for a column, its name.
 */
export interface Note {
  code: DdlImportIssueCode;
  at: number;
  message(table: string, column?: string): string;
}

/** An element of a key (appendix A.3 `키요소`). */
export interface KeyElement {
  /** The column, for a name element. */
  name?: NameRef;
  expression: boolean;
  prefix: boolean;
  /** `DESC`, `NULLS`, `COLLATE`, `an operator class`, in order. */
  options: string[];
}

/** A key as written: a constraint, a MySQL index, a column clause or `CREATE INDEX`. */
export interface KeyDef {
  kind: 'primary' | 'alternate' | 'inversion';
  name?: string;
  /** The first token of FR-10's table. */
  first: Token;
  elements: KeyElement[];
  /** FR-07's options: `USING <METHOD>`, `INCLUDE`, `NULLS NOT DISTINCT`, `DEFERRABLE`, `INITIALLY DEFERRED`. */
  options: string[];
  where: boolean;
  fulltext?: 'FULLTEXT' | 'SPATIAL';
}

/** A foreign key as written (FR-08). */
export interface ForeignKeyDef {
  name?: string;
  first: Token;
  columns: NameRef[];
  parent: QualifiedRef;
  parentColumns?: NameRef[];
  onDelete?: string;
  onUpdate?: string;
  /** FR-08's options, in order. */
  options: string[];
  /** Set by the statement: the search path when it was read (FR-03). */
  searchPath?: readonly string[];
  /** Set by the statement: the place of the FK among all FKs of the input (FR-07, FR-08). */
  order?: number;
}

/** A column definition (appendix A.3 `컬럼`). */
export interface ColumnDef {
  name: NameRef;
  typeTokens: Token[];
  notNull: boolean;
  default?: Token[];
  comment?: string;
  keys: KeyDef[];
  foreignKeys: ForeignKeyDef[];
  notes: Note[];
}

/** What one element of `CREATE TABLE` or one `ADD` of `ALTER TABLE` holds. */
export interface Definitions {
  column?: ColumnDef;
  keys: KeyDef[];
  foreignKeys: ForeignKeyDef[];
  notes: Note[];
}

const ATTRIBUTE_WORDS = {
  postgresql: new Set(['collate', 'generated', 'storage', 'compression']),
  mysql: new Set([
    'auto_increment',
    'on',
    'character',
    'charset',
    'collate',
    'generated',
    'as',
    'virtual',
    'stored',
    'unsigned',
    'zerofill',
    'visible',
    'invisible',
    'column_format',
    'storage',
    'srid',
    'engine_attribute',
    'secondary_engine_attribute',
  ]),
};

const COMMON_STOPS = [
  'not',
  'null',
  'default',
  'primary',
  'unique',
  'references',
  'check',
  'constraint',
  'collate',
  'generated',
  'storage',
  'compression',
  'deferrable',
  'initially',
];
const STOP_WORDS = {
  postgresql: new Set(COMMON_STOPS),
  mysql: new Set([
    ...COMMON_STOPS,
    'comment',
    'key',
    'on',
    'as',
    'auto_increment',
    'character',
    'charset',
    'visible',
    'invisible',
    'column_format',
    'srid',
    'engine_attribute',
    'secondary_engine_attribute',
  ]),
};

/** The words a cut default value cannot end with (FR-06). */
const CUT_WORDS: ReadonlySet<string> = new Set([
  'is',
  'not',
  'and',
  'or',
  'in',
  'like',
  'ilike',
  'between',
  'similar',
  'distinct',
  'from',
  'case',
  'when',
  'then',
  'else',
]);

/** The words after `CONSTRAINT <name>` in a column (appendix A.3). */
const NAMED_CLAUSES: ReadonlySet<string> = new Set([
  'null',
  'primary',
  'unique',
  'references',
  'check',
]);

const dialectOf = (reading: Reading) =>
  reading.postgresql ? 'postgresql' : 'mysql';

/** Whether the element of `CREATE TABLE` (or what follows `ADD`) at `c` is a table constraint (appendix A.3). */
export function isTableConstraint(c: Cursor): boolean {
  const word = c.word();
  switch (word) {
    case 'constraint':
    case 'primary':
    case 'unique':
    case 'foreign':
    case 'check':
      return true;
    case 'key':
    case 'index':
    case 'fulltext':
    case 'spatial':
      return !c.reading.postgresql;
    case 'exclude':
      return (
        c.reading.postgresql &&
        (c.word(1) === 'using' || isSymbol(c.peek(1), '('))
      );
    default:
      return false;
  }
}

/** `USING <word>`: the option of FR-07 unless the method is `btree`. */
function method(c: Cursor, options: string[]): void {
  const token = c.next();
  if (token.kind !== 'word') throw unexpected(token);
  if (keyword(token) !== 'btree')
    options.push(`USING ${asciiUpper(token.text)}`);
}

/**
 * The checks of a default value (FR-06, appendix A.3) on `tokens[from..to)`:
 * an empty value, `()`, a cut expression, adjacent literals; the earliest
 * wins. `start` is the `DEFAULT` token. The value's tokens are checked for
 * characters that cannot be stored.
 */
function defaultValue(
  c: Cursor,
  from: number,
  to: number,
  found: readonly Unparsed[],
): Token[] {
  const reading = c.reading;
  const value = reading.tokens.slice(from, to);
  if (value.length === 0) throw found[0] ?? c.missing();
  checkDefaultValue(reading, value);
  const errors: Unparsed[] = [...found];
  if (value.length === 2 && opens(value[0]) && isSymbol(value[1], ')')) {
    errors.push(unexpected(value[1]!));
  }
  // D-06 (stage 4 review, fix recheck): MySQL's `(())` and `((()))` are
  // brackets only once their brackets are off: empty, refused at the first closer.
  const inner = unwrapDefault(value, reading.postgresql);
  if (
    inner !== value &&
    inner.length > 0 &&
    inner.every((token) => opens(token) || closes(token))
  ) {
    errors.push(unexpected(inner.find((token) => closes(token))!));
  }
  const last = value[value.length - 1]!;
  const lastWord = keyword(last);
  if (
    (last.kind === 'symbol' && !closes(last)) ||
    (lastWord !== undefined && CUT_WORDS.has(lastWord))
  ) {
    errors.push(unexpected(last));
  }
  for (let k = 0; k + 1 < value.length; k += 1) {
    if (value[k]!.kind === 'string' && value[k + 1]!.kind === 'string') {
      errors.push(unexpected(value[k + 1]!));
      break;
    }
  }
  if (errors.length > 0) {
    throw errors.reduce((a, b) => (b.at < a.at ? b : a));
  }
  return value;
}

/** FR-02 on a default: the value of row 4's literal, the source of every other token. */
function checkDefaultValue(reading: Reading, value: Token[]): void {
  const inner = unwrapDefault(value, reading.postgresql);
  const literal = inner[0];
  const rowFour =
    literal?.kind === 'string' &&
    literal.value !== undefined &&
    literalOnly(inner, reading.postgresql);
  for (const token of value) {
    if (rowFour && token === literal) reading.checkValue(token, literal.value!);
    else reading.checkSource(token);
  }
}

/** The index of the bracket closing `tokens[0]`, or -1. */
function matchingClose(tokens: readonly Token[]): number {
  let depth = 0;
  for (let k = 0; k < tokens.length; k += 1) {
    if (opens(tokens[k])) depth += 1;
    else if (closes(tokens[k])) {
      depth -= 1;
      if (depth === 0) return k;
    }
  }
  return -1;
}

/**
 * FR-06's MySQL brackets: the tokens without the one pair that wraps them
 * all, once. PostgreSQL keeps them. Brackets are `(` and `[` as for the
 * depth (D-06).
 */
export function unwrapDefault(
  value: readonly Token[],
  postgresql: boolean,
): readonly Token[] {
  return !postgresql &&
    opens(value[0]) &&
    matchingClose(value) === value.length - 1
    ? value.slice(1, -1)
    : value;
}

/** One token, or in PostgreSQL a token then `::` and a type text only (FR-06 rows 1 and 4). */
export const literalOnly = (
  tokens: readonly Token[],
  postgresql: boolean,
): boolean => tokens.length === 1 || (postgresql && castOnly(tokens));

/** A literal then `::` and a type text only (FR-06 row 4). */
function castOnly(tokens: readonly Token[]): boolean {
  if (tokens.length < 3 || !isSymbol(tokens[1], '::')) return false;
  for (let k = 2; k < tokens.length; k += 1) {
    const token = tokens[k]!;
    if (
      token.kind === 'word' ||
      token.kind === 'quoted' ||
      token.kind === 'number'
    ) {
      continue;
    }
    if (token.kind === 'symbol' && '.(),[]'.includes(token.text)) continue;
    return false;
  }
  return true;
}

/** A MySQL `COMMENT [=] <literal>` (appendix A.3's places that use a value). */
function commentValue(c: Cursor): string {
  const literal = c.next();
  if (literal.kind !== 'string') throw unexpected(literal);
  c.reading.checkValue(literal, literal.value ?? '');
  const following = c.peek();
  if (following?.kind === 'string') throw unexpected(following);
  return literal.value!;
}

/** `REFERENCES …` (appendix A.3 `참조`) after its word. */
function references(c: Cursor, fk: ForeignKeyDef): void {
  fk.parent = c.qualified();
  if (isSymbol(c.peek(), '(')) fk.parentColumns = names(c);
  for (;;) {
    const word = c.word();
    if (word === 'match') {
      c.i += 1;
      const kind = c.next();
      if (kind.kind !== 'word') throw unexpected(kind);
      const upper = asciiUpper(kind.text);
      if (upper === 'FULL' || upper === 'PARTIAL')
        fk.options.push(`MATCH ${upper}`);
    } else if (
      word === 'on' &&
      (c.word(1) === 'delete' || c.word(1) === 'update')
    ) {
      const which = c.word(1);
      c.i += 2;
      const action = referentialAction(c, fk);
      if (which === 'delete') fk.onDelete = action;
      else fk.onUpdate = action;
    } else if (word === 'deferrable') {
      c.i += 1;
      fk.options.push('DEFERRABLE');
    } else if (word === 'not' && c.word(1) === 'deferrable') {
      c.i += 2;
    } else if (word === 'initially') {
      c.i += 1;
      const when = c.next();
      if (when.kind !== 'word') throw unexpected(when);
      if (keyword(when) === 'deferred') fk.options.push('INITIALLY DEFERRED');
    } else if (word === 'not' && c.word(1) === 'valid') {
      c.i += 2;
      fk.options.push('NOT VALID');
    } else {
      return;
    }
  }
}

function referentialAction(c: Cursor, fk: ForeignKeyDef): string {
  const token = c.next();
  switch (keyword(token)) {
    case 'cascade':
      return 'cascade';
    case 'restrict':
      return 'restrict';
    case 'no':
      c.expect('action');
      return 'none';
    case 'set': {
      const what = c.expect('null', 'default');
      const which = keyword(what) === 'null' ? 'NULL' : 'DEFAULT';
      if (isSymbol(c.peek(), '(')) {
        c.group();
        fk.options.push(`the column list of SET ${which}`);
      }
      return which === 'NULL' ? 'set-null' : 'set-default';
    }
    default:
      throw unexpected(token);
  }
}

/** `"(" 이름 {"," 이름} ")"`. */
function names(c: Cursor): NameRef[] {
  const group = c.group();
  const out: NameRef[] = [];
  for (const part of c.reading.split(group.from, group.to, group.close)) {
    const inner = c.reading.cursor(part.from, part.to, part.after);
    out.push(inner.name());
    inner.end();
  }
  return out;
}

/** `"(" 키요소 {"," 키요소} ")"`. */
function keyElements(c: Cursor): KeyElement[] {
  const group = c.group();
  return c.reading.split(group.from, group.to, group.close).map((part) => {
    if (part.from === part.to) throw unexpected(part.after!);
    return keyElement(c.reading, c.reading.tokens.slice(part.from, part.to));
  });
}

/**
 * A key element: `이름 {ASC | DESC | NULLS 낱말 | COLLATE 한정이름 | 한정이름}`,
 * MySQL's `이름 "(" 수 ")"` (a prefix length, modifiers may follow), or else
 * an expression, whose tokens are not checked (FR-02).
 */
function keyElement(reading: Reading, tokens: readonly Token[]): KeyElement {
  const expression: KeyElement = {
    expression: true,
    prefix: false,
    options: [],
  };
  const first = tokens[0]!;
  if (!isName(first)) return expression;
  const named: Token[] = [first];
  const options: string[] = [];
  let prefix = false;
  let k = 1;
  if (
    !reading.postgresql &&
    isSymbol(tokens[1], '(') &&
    tokens[2]?.kind === 'number' &&
    isSymbol(tokens[3], ')')
  ) {
    prefix = true;
    k = 4;
  }
  /** A qualified name from `k`, its names added to `named`; the index after it, or -1. */
  const qualified = (at: number): number => {
    let j = at;
    for (let parts = 1; ; parts += 1) {
      if (!isName(tokens[j])) return -1;
      named.push(tokens[j]!);
      j += 1;
      if (!isSymbol(tokens[j], '.') || parts === 3) return j;
      j += 1;
    }
  };
  while (k < tokens.length) {
    const word = keyword(tokens[k]);
    if (word === 'asc') k += 1;
    else if (word === 'desc') {
      options.push('DESC');
      k += 1;
    } else if (word === 'nulls' && tokens[k + 1]?.kind === 'word') {
      options.push('NULLS');
      k += 2;
    } else if (word === 'collate') {
      options.push('COLLATE');
      k = qualified(k + 1);
      if (k < 0) return expression;
    } else if (isName(tokens[k])) {
      options.push('an operator class');
      k = qualified(k);
    } else {
      return expression;
    }
  }
  for (const token of named) reading.checkName(token);
  return {
    name: { value: reading.fold(first), token: first },
    expression: false,
    prefix,
    options,
  };
}

/** Options after a key's `)` (appendix A.3 `꼬리`): words of bracket level 0 only; the rest is silent. */
function keyTail(c: Cursor, key: KeyDef, createIndex: boolean): void {
  while (!c.done()) {
    const token = c.peek()!;
    if (opens(token)) {
      c.bracket();
      continue;
    }
    c.i += 1;
    switch (keyword(token)) {
      case 'using':
        if (c.word() === 'index') break;
        if (c.peek()?.kind === 'word') {
          const name = c.next();
          if (
            keyword(name) !== 'btree' &&
            (createIndex ? !c.reading.postgresql : true)
          ) {
            key.options.push(`USING ${asciiUpper(name.text)}`);
          }
        }
        break;
      case 'include':
        if (c.reading.postgresql) key.options.push('INCLUDE');
        break;
      case 'nulls':
        if (
          c.reading.postgresql &&
          c.word() === 'not' &&
          c.word(1) === 'distinct'
        ) {
          c.i += 2;
          key.options.push('NULLS NOT DISTINCT');
        }
        break;
      case 'not':
        if (c.word() === 'deferrable') c.i += 1;
        break;
      case 'deferrable':
        if (c.reading.postgresql) key.options.push('DEFERRABLE');
        break;
      case 'initially':
        if (c.reading.postgresql && c.word() === 'deferred') {
          c.i += 1;
          key.options.push('INITIALLY DEFERRED');
        }
        break;
      case 'where':
        if (createIndex) {
          key.where = true;
          c.i = c.to;
        }
        break;
    }
  }
}

/** A table constraint at `c` to its end (appendix A.3 `테이블제약`). */
export function tableConstraint(c: Cursor, out: Definitions): void {
  const reading = c.reading;
  const first = c.peek()!;
  let named = false;
  let name: string | undefined;
  if (c.take('constraint')) {
    named = true;
    const word = c.word();
    const unnamed =
      word === 'primary' ||
      word === 'unique' ||
      word === 'foreign' ||
      word === 'check' ||
      (reading.postgresql && word === 'exclude');
    if (!unnamed) name = c.name().value;
  }
  const token = c.next();
  const newKey = (kind: KeyDef['kind']): KeyDef => ({
    kind,
    first,
    elements: [],
    options: [],
    where: false,
  });
  switch (keyword(token)) {
    case 'primary': {
      c.expect('key');
      const key = newKey('primary');
      if (reading.postgresql && name !== undefined) key.name = name;
      if (!reading.postgresql && c.take('using')) method(c, key.options);
      key.elements = keyElements(c);
      keyTail(c, key, false);
      out.keys.push(key);
      return;
    }
    case 'unique': {
      const key = newKey('alternate');
      let indexName: string | undefined;
      if (!reading.postgresql) {
        c.take('key', 'index');
        if (isName(c.peek()) && c.word() !== 'using')
          indexName = c.name().value;
      } else if (c.take('nulls')) {
        if (c.take('not')) {
          c.expect('distinct');
          key.options.push('NULLS NOT DISTINCT');
        } else c.expect('distinct');
      }
      if (c.take('using')) method(c, key.options);
      const keyName = indexName ?? name;
      if (keyName !== undefined) key.name = keyName;
      key.elements = keyElements(c);
      keyTail(c, key, false);
      out.keys.push(key);
      return;
    }
    case 'foreign': {
      c.expect('key');
      if (!reading.postgresql && isName(c.peek())) c.name();
      const fk: ForeignKeyDef = {
        first,
        columns: names(c),
        parent: undefined as unknown as QualifiedRef,
        options: [],
      };
      if (name !== undefined) fk.name = name;
      c.expect('references');
      references(c, fk);
      out.foreignKeys.push(fk);
      return;
    }
    case 'check':
      c.group();
      out.notes.push(constraintIgnored(first, 'CHECK'));
      return;
    case 'exclude':
      if (reading.postgresql) {
        out.notes.push(constraintIgnored(first, 'EXCLUDE'));
        return;
      }
      throw unexpected(token);
    case 'key':
    case 'index':
    case 'fulltext':
    case 'spatial': {
      if (reading.postgresql || named) throw unexpected(token);
      const key = newKey('inversion');
      const word = keyword(token);
      if (word === 'fulltext' || word === 'spatial') {
        key.fulltext = word === 'fulltext' ? 'FULLTEXT' : 'SPATIAL';
        c.take('key', 'index');
      }
      if (isName(c.peek()) && c.word() !== 'using') key.name = c.name().value;
      if (key.fulltext === undefined && c.take('using')) method(c, key.options);
      key.elements = keyElements(c);
      keyTail(c, key, false);
      out.keys.push(key);
      return;
    }
    default:
      throw unexpected(token);
  }
}

const constraintIgnored = (first: Token, what: string): Note => ({
  code: 'constraint-ignored',
  at: first.start,
  message: (table) =>
    `table ${quote(table)}: a ${what} constraint is not imported`,
});

/** The start of a read clause of a column at `c` (appendix A.3 `컬럼절`), or `undefined`. */
function clauseWord(c: Cursor): string | undefined {
  const word = c.word();
  const pg = c.reading.postgresql;
  switch (word) {
    case 'not': {
      const next = c.word(1);
      return next === 'null' ||
        next === 'enforced' ||
        (pg && next === 'deferrable')
        ? word
        : undefined;
    }
    case 'null':
    case 'default':
    case 'primary':
    case 'unique':
    case 'constraint':
    case 'references':
    case 'check':
    case 'enforced':
      return word;
    case 'comment':
    case 'key':
      return pg ? undefined : word;
    case 'nulls':
    case 'deferrable':
    case 'initially':
    case 'include':
      return pg ? word : undefined;
    case 'using':
      return pg && c.word(1) === 'index' && c.word(2) === 'tablespace'
        ? word
        : undefined;
    case 'with':
      return pg && isSymbol(c.peek(1), '(') ? word : undefined;
    case 'no':
      return pg && c.word(1) === 'inherit' ? word : undefined;
    default:
      return undefined;
  }
}

/** A column definition from `c` to its end (appendix A.3 `컬럼`). */
export function columnDefinition(c: Cursor): ColumnDef {
  const reading = c.reading;
  const dialect = dialectOf(reading);
  const name = c.name();
  const column: ColumnDef = {
    name,
    typeTokens: [],
    notNull: false,
    keys: [],
    foreignKeys: [],
    notes: [],
  };
  const afterName = c.i;
  let fragment = false;
  /** The constraint just read: its options belong to it (decision 42). */
  let last: KeyDef | ForeignKeyDef | 'other' | undefined;
  let constraintName: string | undefined;
  const typeToken = (token: Token) => {
    reading.checkSource(token);
    column.typeTokens.push(token);
  };
  const takeTypeGroup = () => {
    const start = c.i;
    const group = c.bracket();
    for (let k = start; k <= group.to; k += 1) typeToken(reading.tokens[k]!);
  };

  while (!c.done()) {
    const token = c.peek()!;
    const word = keyword(token);
    const typeName =
      c.i === afterName || isSymbol(reading.tokens[c.i - 1], '.');
    if (
      !typeName &&
      (word === 'generated' ||
        word === 'storage' ||
        (word === 'compression' && reading.postgresql) ||
        (word === 'column_format' && !reading.postgresql))
    ) {
      fragment = true;
      const start = c.i;
      c.i += 1;
      if (word === 'generated') generatedClause(c);
      else c.next();
      for (let k = start; k < c.i; k += 1) typeToken(reading.tokens[k]!);
      continue;
    }
    const clause = clauseWord(c);
    if (clause === undefined) {
      if (!fragment) {
        if (
          c.i !== afterName &&
          !(word !== undefined && ATTRIBUTE_WORDS[dialect].has(word))
        ) {
          throw unexpected(token);
        }
        fragment = true;
      }
      if (closes(token)) throw unexpected(token);
      if (
        !reading.postgresql &&
        word === 'serial' &&
        c.word(1) === 'default' &&
        c.word(2) === 'value'
      ) {
        throw unexpected(token);
      }
      if (opens(token)) takeTypeGroup();
      else {
        c.i += 1;
        typeToken(token);
      }
      continue;
    }
    fragment = false;
    c.i += 1;
    const pending = constraintName;
    constraintName = undefined;
    switch (clause) {
      case 'not': {
        const what = keyword(c.next());
        if (what === 'null') column.notNull = true;
        break;
      }
      case 'null':
        // D-06 (stage 2 review): of NULL and NOT NULL, the later one wins.
        column.notNull = false;
        break;
      case 'enforced':
        break;
      case 'default':
        column.default = columnDefault(c);
        break;
      case 'comment':
        column.comment = commentValue(c);
        break;
      case 'primary':
      case 'key': {
        if (clause === 'primary') c.expect('key');
        const key: KeyDef = {
          kind: 'primary',
          first: token,
          elements: [{ name, expression: false, prefix: false, options: [] }],
          options: [],
          where: false,
        };
        if (reading.postgresql && pending !== undefined) key.name = pending;
        column.keys.push(key);
        last = key;
        break;
      }
      case 'unique': {
        if (!reading.postgresql) c.take('key');
        const key: KeyDef = {
          kind: 'alternate',
          first: token,
          elements: [{ name, expression: false, prefix: false, options: [] }],
          options: [],
          where: false,
        };
        if (pending !== undefined) key.name = pending;
        column.keys.push(key);
        last = key;
        break;
      }
      case 'constraint': {
        constraintName = c.name().value;
        const next = c.word();
        if (
          next === undefined ||
          !(NAMED_CLAUSES.has(next) || (next === 'not' && c.word(1) === 'null'))
        ) {
          const following = c.peek();
          throw following ? unexpected(following) : c.missing();
        }
        break;
      }
      case 'references': {
        const fk: ForeignKeyDef = {
          first: token,
          columns: [name],
          parent: undefined as unknown as QualifiedRef,
          options: [],
        };
        if (pending !== undefined) fk.name = pending;
        references(c, fk);
        if (reading.postgresql) column.foreignKeys.push(fk);
        else {
          column.notes.push({
            code: 'option-ignored',
            at: token.start,
            message: (table, col) =>
              `column ${quote(table)}.${quote(col!)}: REFERENCES in a column definition is not a foreign key in mysql and is not imported`,
          });
        }
        last = fk;
        break;
      }
      case 'check':
        c.group();
        column.notes.push(constraintIgnored(token, 'CHECK'));
        last = 'other';
        break;
      case 'nulls': {
        const not = c.take('not') !== undefined;
        c.expect('distinct');
        if (not && isKey(last)) last.options.push('NULLS NOT DISTINCT');
        break;
      }
      case 'deferrable':
        if (last !== undefined && last !== 'other')
          last.options.push('DEFERRABLE');
        break;
      case 'initially': {
        const when = keyword(c.expect('deferred', 'immediate'));
        if (when === 'deferred' && last !== undefined && last !== 'other') {
          last.options.push('INITIALLY DEFERRED');
        }
        break;
      }
      case 'include':
        c.group();
        if (isKey(last)) last.options.push('INCLUDE');
        break;
      case 'using':
        c.i += 2;
        c.name();
        break;
      case 'with':
        c.group();
        break;
      case 'no':
        c.i += 1;
        break;
    }
  }
  return column;
}

const isKey = (
  last: KeyDef | ForeignKeyDef | 'other' | undefined,
): last is KeyDef => last !== undefined && last !== 'other' && 'kind' in last;

/** `GENERATED …` after its word (decision 47); the tokens become type tokens. */
function generatedClause(c: Cursor): void {
  const pg = c.reading.postgresql;
  const what = c.next();
  const word = keyword(what);
  if (word === 'always') {
    c.expect('as');
    if (pg && c.word() === 'identity') {
      c.i += 1;
      if (isSymbol(c.peek(), '(')) c.group();
      return;
    }
    const open = c.peek();
    if (!isSymbol(open, '(')) throw open ? unexpected(open) : c.missing();
    c.group();
    c.take('stored', 'virtual');
    return;
  }
  if (pg && word === 'by') {
    c.expect('default');
    c.expect('as');
    c.expect('identity');
    if (isSymbol(c.peek(), '(')) c.group();
    return;
  }
  throw unexpected(what);
}

/** The value of a `DEFAULT` clause in a column (FR-06): to a stop word at level 0, `CASE … END` counted. */
/**
 * A default value from `c` (FR-06): of a `DEFAULT` clause up to a stop
 * word, or of `SET DEFAULT` (`action`) to the end of the action. Both take
 * the same checks (D-06, stage 4 review): a `CASE` or a bracket left open,
 * an `END` at level 0 with no open `CASE`.
 */
export function readDefault(c: Cursor, action: boolean): Token[] {
  const stops = STOP_WORDS[dialectOf(c.reading)];
  const from = c.i;
  let depth = 0;
  const cases: Token[] = [];
  const found: Unparsed[] = [];
  while (!c.done()) {
    const token = c.peek()!;
    const word = keyword(token);
    if (
      !action &&
      c.i > from &&
      depth === 0 &&
      cases.length === 0 &&
      word !== undefined &&
      stops.has(word)
    ) {
      break;
    }
    if (word === 'end' && depth === 0 && cases.length === 0) {
      found.push(unexpected(token));
      break;
    }
    if (opens(token)) depth += 1;
    else if (closes(token)) {
      if (depth === 0) throw unexpected(token);
      depth -= 1;
    }
    if (word === 'case') cases.push(token);
    else if (word === 'end' && cases.length > 0) cases.pop();
    c.i += 1;
  }
  if (cases[0]) found.push(unexpected(cases[0]));
  if (found.length === 0 && depth > 0) found.push(c.missing());
  return defaultValue(c, from, c.i, found);
}

const columnDefault = (c: Cursor): Token[] => readDefault(c, false);

/** A whole element or `ADD` target: a table constraint or a column. */
export function definitions(c: Cursor): Definitions {
  const out: Definitions = { keys: [], foreignKeys: [], notes: [] };
  if (isTableConstraint(c)) tableConstraint(c, out);
  else out.column = columnDefinition(c);
  return out;
}

/** The table options after `)` (appendix A.3 `테이블옵션`): a MySQL comment, PostgreSQL's `INHERITS`, `PARTITION BY`. */
export function tableOptions(c: Cursor, notes: Note[]): string | undefined {
  let comment: string | undefined;
  let inherits = false;
  let partition = false;
  while (!c.done()) {
    const token = c.peek()!;
    if (opens(token)) {
      c.bracket();
      continue;
    }
    if (closes(token)) throw unexpected(token);
    c.i += 1;
    const word = keyword(token);
    if (word === 'comment' && !c.reading.postgresql) {
      c.takeSymbol('=');
      comment = commentValue(c);
    } else if (word === 'inherits' && c.reading.postgresql && !inherits) {
      inherits = true;
      notes.push(optionNote(token, 'INHERITS'));
    } else if (word === 'partition' && !partition) {
      partition = true;
      notes.push(optionNote(token, 'PARTITION BY'));
    }
  }
  return comment;
}

export const optionNote = (token: Token, option: string): Note => ({
  code: 'option-ignored',
  at: token.start,
  message: (table) => `table ${quote(table)}: ${option} is not imported`,
});

/** `CREATE INDEX` (appendix A.3 `create-index`): the key and its table. */
export function createIndex(c: Cursor): { table: QualifiedRef; key: KeyDef } {
  const first = c.expect('create');
  const key: KeyDef = {
    kind: 'inversion',
    first,
    elements: [],
    options: [],
    where: false,
  };
  const pg = c.reading.postgresql;
  if (c.take('unique')) key.kind = 'alternate';
  if (!pg) {
    const full = c.take('fulltext', 'spatial');
    if (full)
      key.fulltext = keyword(full) === 'fulltext' ? 'FULLTEXT' : 'SPATIAL';
  }
  c.expect('index');
  c.take('concurrently');
  if (c.word() === 'if' && c.word(1) === 'not' && c.word(2) === 'exists')
    c.i += 3;
  if (c.word() !== 'on' && !(!pg && c.word() === 'using'))
    key.name = c.name().value;
  if (!pg && c.take('using')) method(c, key.options);
  c.expect('on');
  c.take('only');
  const table = c.qualified();
  if (c.take('using')) method(c, key.options);
  key.elements = keyElements(c);
  keyTail(c, key, true);
  return { table, key };
}
