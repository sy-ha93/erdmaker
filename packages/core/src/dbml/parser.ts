import { DbmlError, type Token, tokenize } from './lexer.js';

export interface DbmlName {
  schema?: string;
  name: string;
}

export interface DbmlDefault {
  kind: 'string' | 'number' | 'boolean' | 'expression';
  text: string;
}

export interface DbmlColumn {
  name: string;
  type: string;
  at: number;
  primary: boolean;
  unique: boolean;
  increment: boolean;
  notNull: boolean;
  default?: DbmlDefault;
  note?: string;
}

export interface DbmlIndex {
  columns: string[];
  kind: 'primary' | 'unique' | 'index';
  name?: string;
  at: number;
}

export interface DbmlTable extends DbmlName {
  at: number;
  columns: DbmlColumn[];
  indexes: DbmlIndex[];
  note?: string;
}

export interface DbmlEnd {
  table: DbmlName;
  columns: string[];
}

/** A foreign key: `child` holds the columns. */
export interface DbmlRef {
  name?: string;
  child: DbmlEnd;
  parent: DbmlEnd;
  onDelete?: string;
  onUpdate?: string;
  at: number;
}

export interface DbmlProblem {
  kind: 'unparsed' | 'unsupported';
  at: number;
  message: string;
}

export interface Dbml {
  databaseType?: string;
  tables: DbmlTable[];
  enums: (DbmlName & { values: string[] })[];
  refs: DbmlRef[];
  problems: DbmlProblem[];
  /** Where the `// Ref ` comments are: our export's for a table it does not have. */
  leftOut: number[];
}

interface Setting {
  key: string;
  value: Token[];
  at: number;
}

const ACTIONS = new Set([
  'cascade',
  'restrict',
  'set null',
  'set default',
  'no action',
]);

const isWord = (token: Token, ...words: string[]): boolean =>
  token.kind === 'word' && words.includes(token.text.toLowerCase());

const isSymbol = (token: Token, text: string): boolean =>
  token.kind === 'symbol' && token.text === text;

const isName = (token: Token): boolean =>
  token.kind === 'word' || token.kind === 'name';

const OPENERS = new Set(['{', '[', '(']);
const CLOSERS = new Set(['}', ']', ')']);

/** The elements DBML has that a model has no place for. */
const UNSUPPORTED = new Set(['tablegroup', 'tablepartial', 'records', 'note']);

class Parser {
  private at = 0;
  readonly out: Dbml = {
    tables: [],
    enums: [],
    refs: [],
    problems: [],
    leftOut: [],
  };
  private readonly aliases = new Map<string, DbmlName>();

  constructor(private readonly tokens: readonly Token[]) {}

  parse(): Dbml {
    for (;;) {
      this.skipNewlines();
      const start = this.at;
      const token = this.peek();
      if (token.kind === 'end') break;
      this.recover(() => this.element(), start, false);
    }
    // An alias may stand in a reference before the table it is of.
    for (const ref of this.out.refs) {
      for (const end of [ref.child, ref.parent]) {
        if (end.table.schema !== undefined) continue;
        end.table = this.aliases.get(end.table.name) ?? end.table;
      }
    }
    // A table without a schema is one of `public`, and may be named either way.
    const written = new Set(
      this.out.tables.map((table) =>
        JSON.stringify([table.schema, table.name]),
      ),
    );
    const has = ({ schema, name }: DbmlName) =>
      written.has(JSON.stringify([schema, name]));
    this.out.tables = this.out.tables.filter((table) => {
      if (table.schema !== 'public' || !has({ name: table.name })) return true;
      this.problem(
        'unparsed',
        table.at,
        `table "public.${table.name}" is "${table.name}", which is declared too`,
      );
      written.delete(JSON.stringify(['public', table.name]));
      return false;
    });
    for (const { child, parent } of this.out.refs) {
      for (const end of [child, parent]) {
        const { schema, name } = end.table;
        if (has(end.table) || (schema !== undefined && schema !== 'public')) {
          continue;
        }
        const other: DbmlName =
          schema === undefined ? { schema: 'public', name } : { name };
        if (has(other)) end.table = other;
      }
    }
    return this.out;
  }

  private peek(ahead = 0): Token {
    return this.tokens[Math.min(this.at + ahead, this.tokens.length - 1)]!;
  }

  private next(): Token {
    const token = this.peek();
    if (token.kind !== 'end') this.at += 1;
    return token;
  }

  private skipNewlines() {
    while (this.peek().kind === 'newline') this.at += 1;
  }

  private problem(kind: DbmlProblem['kind'], at: number, message: string) {
    this.out.problems.push({ kind, at, message });
  }

  /** Runs `read`; what it cannot read is told and skipped: a line, with the blocks opened on it. */
  private recover(read: () => void, start: number, inside: boolean) {
    try {
      read();
    } catch (error) {
      if (!(error instanceof DbmlError)) throw error;
      this.problem('unparsed', error.at, error.reason);
      this.at = start;
      this.skipLine(inside);
    }
  }

  /** To the end of the line, blocks and brackets opened on it included. */
  private skipLine(inside: boolean) {
    let depth = 0;
    for (;;) {
      const token = this.peek();
      if (token.kind === 'end') return;
      if (depth === 0) {
        if (token.kind === 'newline') return;
        if (inside && isSymbol(token, '}')) return;
      }
      if (token.kind === 'symbol') {
        if (OPENERS.has(token.text)) depth += 1;
        else if (CLOSERS.has(token.text) && depth > 0) depth -= 1;
      }
      this.at += 1;
    }
  }

  private expected(what: string, token = this.peek()): DbmlError {
    const found =
      token.kind === 'end'
        ? 'the end of the text'
        : token.kind === 'newline'
          ? 'the end of the line'
          : `"${token.text.slice(0, 50)}"`;
    return new DbmlError(token.start, `expected ${what}, found ${found}`);
  }

  private symbol(text: string) {
    if (!isSymbol(this.peek(), text)) throw this.expected(`"${text}"`);
    this.at += 1;
  }

  private name(what: string): string {
    const token = this.peek();
    if (!isName(token)) throw this.expected(what);
    this.at += 1;
    return token.value;
  }

  private qualified(what: string): DbmlName {
    const first = this.name(what);
    if (!isSymbol(this.peek(), '.')) return { name: first };
    this.at += 1;
    return { schema: first, name: this.name(what) };
  }

  /** Each line of a `{ … }` block, one that cannot be read told and skipped. */
  private block(line: () => void) {
    this.skipNewlines();
    this.symbol('{');
    for (;;) {
      this.skipNewlines();
      if (isSymbol(this.peek(), '}')) {
        this.at += 1;
        return;
      }
      if (this.peek().kind === 'end') throw this.expected('"}"');
      const start = this.at;
      this.recover(
        () => {
          line();
          const token = this.peek();
          if (token.kind !== 'newline' && !isSymbol(token, '}')) {
            throw this.expected('the end of the line');
          }
        },
        start,
        true,
      );
    }
  }

  private element() {
    const first = this.next();
    const kind = first.kind === 'word' ? first.text.toLowerCase() : '';
    switch (kind) {
      case 'project':
        if (isName(this.peek())) this.at += 1;
        this.block(() => {
          const key = this.next();
          if (isWord(key, 'database_type') && isSymbol(this.peek(), ':')) {
            this.at += 1;
            this.out.databaseType = this.string('a text');
          } else this.skipLine(true);
        });
        break;
      case 'table':
        this.table(first.start);
        break;
      case 'enum':
        this.enumeration();
        break;
      case 'ref':
        this.reference(first.start);
        break;
      default:
        if (!UNSUPPORTED.has(kind)) throw this.expected('an element', first);
        this.problem(
          'unsupported',
          first.start,
          `${first.text} is not imported`,
        );
        this.skipLine(false);
        this.skipBlockBelow();
    }
  }

  /** A block whose `{` stands on a line of its own. */
  private skipBlockBelow() {
    const start = this.at;
    this.skipNewlines();
    if (isSymbol(this.peek(), '{')) this.skipLine(false);
    else this.at = start;
  }

  private string(what: string): string {
    const token = this.peek();
    if (token.kind !== 'string') throw this.expected(what);
    this.at += 1;
    return token.value;
  }

  /** The `[ … ]` at this place, if there is one. */
  private settings(): Setting[] {
    if (!isSymbol(this.peek(), '[')) return [];
    this.at += 1;
    const settings: Setting[] = [];
    for (;;) {
      this.skipNewlines();
      const at = this.peek().start;
      const words: string[] = [];
      while (this.peek().kind === 'word') {
        words.push(this.next().text.toLowerCase());
        this.skipNewlines();
      }
      const value: Token[] = [];
      if (isSymbol(this.peek(), ':')) {
        this.at += 1;
        let depth = 0;
        for (;;) {
          const token = this.peek();
          if (token.kind === 'end') throw this.expected('"]"');
          if (depth === 0 && (isSymbol(token, ',') || isSymbol(token, ']'))) {
            break;
          }
          if (isSymbol(token, '(')) depth += 1;
          if (isSymbol(token, ')')) depth -= 1;
          if (token.kind !== 'newline') value.push(token);
          this.at += 1;
        }
      }
      if (words.length > 0) settings.push({ key: words.join(' '), value, at });
      if (isSymbol(this.peek(), ',')) this.at += 1;
      else {
        this.symbol(']');
        return settings;
      }
    }
  }

  /** `Note: '…'` or `Note { '…' }`, after the word. */
  private note(): string {
    if (isSymbol(this.peek(), ':')) {
      this.at += 1;
      this.skipNewlines();
      return this.string('a text');
    }
    this.symbol('{');
    this.skipNewlines();
    const text = this.string('a text');
    this.skipNewlines();
    this.symbol('}');
    return text;
  }

  private table(at: number) {
    const name = this.qualified('a table name');
    const table: DbmlTable = { ...name, at, columns: [], indexes: [] };
    let alias: string | undefined;
    if (isWord(this.peek(), 'as')) {
      this.at += 1;
      alias = this.name('an alias');
    }
    for (const setting of this.settings()) {
      if (setting.key === 'note') table.note = setting.value[0]?.value;
    }
    this.block(() => {
      const token = this.peek();
      const after = this.peek(1);
      const opens = isSymbol(after, '{');
      if (isWord(token, 'note') && (opens || isSymbol(after, ':'))) {
        this.at += 1;
        table.note = this.note();
      } else if (isWord(token, 'indexes') && opens) {
        this.at += 1;
        this.block(() => this.index(table));
      } else if (
        isSymbol(token, '~') ||
        (isWord(token, 'checks', 'records') && opens)
      ) {
        this.problem(
          'unsupported',
          token.start,
          isSymbol(token, '~')
            ? 'a table partial is not imported'
            : `${token.text} is not imported`,
        );
        this.skipLine(true);
      } else this.column(table);
    });
    this.out.tables.push(table);
    if (alias !== undefined) this.aliases.set(alias, name);
  }

  private type(): string {
    const first = this.peek();
    if (first.kind === 'name' && !isSymbol(this.peek(1), '.')) {
      this.at += 1;
      return first.value;
    }
    let text = this.name('a type');
    while (isSymbol(this.peek(), '.')) {
      this.at += 1;
      text += `.${this.name('a type')}`;
    }
    if (isSymbol(this.peek(), '(')) {
      let depth = 0;
      do {
        const token = this.next();
        if (token.kind === 'end' || token.kind === 'newline') {
          throw this.expected('")"', token);
        }
        if (isSymbol(token, '(')) depth += 1;
        if (isSymbol(token, ')')) depth -= 1;
        text += token.text;
      } while (depth > 0);
    }
    // An array's `[]` or `[3]`, not the settings.
    for (;;) {
      if (!isSymbol(this.peek(), '[')) return text;
      const size = /^\d+$/.test(this.peek(1).text) ? 1 : 0;
      if (!isSymbol(this.peek(1 + size), ']')) return text;
      text += size === 1 ? `[${this.peek(1).text}]` : '[]';
      this.at += 2 + size;
    }
  }

  private column(table: DbmlTable) {
    const at = this.peek().start;
    const name = this.name('a column');
    const column: DbmlColumn = {
      name,
      type: this.type(),
      at,
      primary: false,
      unique: false,
      increment: false,
      notNull: false,
    };
    const settings: Setting[] = [];
    // The old form: `id int pk`.
    while (isWord(this.peek(), 'pk', 'unique')) {
      const token = this.next();
      settings.push({ key: token.text.toLowerCase(), value: [], at });
    }
    settings.push(...this.settings());
    const refs: DbmlRef[] = [];
    for (const setting of settings) {
      const { key, value } = setting;
      if (key === 'pk' || key === 'primary key') column.primary = true;
      else if (key === 'unique') column.unique = true;
      else if (key === 'increment') column.increment = true;
      else if (key === 'not null') column.notNull = true;
      else if (key === 'note') column.note = value[0]?.value;
      else if (key === 'default') this.default(column, setting);
      else if (key === 'ref') {
        const other = new Parser([
          ...value,
          { ...this.tokens.at(-1)!, start: setting.at },
        ]);
        const operator = other.operator();
        const end = other.end();
        if (operator === '<>') this.manyToMany(setting.at);
        else {
          const own: DbmlEnd = {
            table:
              table.schema === undefined
                ? { name: table.name }
                : { schema: table.schema, name: table.name },
            columns: [name],
          };
          refs.push(
            operator === '<'
              ? { child: end, parent: own, at: setting.at }
              : { child: own, parent: end, at: setting.at },
          );
        }
      } else if (key !== 'null') {
        this.problem(
          'unsupported',
          setting.at,
          `the setting "${key}" is not imported`,
        );
      }
    }
    table.columns.push(column);
    this.out.refs.push(...refs);
  }

  private default(column: DbmlColumn, { value, at }: Setting) {
    const token = value[0];
    const word = token?.text.toLowerCase();
    if (value.length !== 1 || token === undefined) {
      this.problem('unsupported', at, 'this default is not imported');
    } else if (token.kind === 'string') {
      column.default = { kind: 'string', text: token.value };
    } else if (token.kind === 'expression') {
      column.default = { kind: 'expression', text: token.value };
    } else if (word === 'true' || word === 'false') {
      column.default = { kind: 'boolean', text: word };
    } else if (/^-?\d/.test(token.text)) {
      column.default = { kind: 'number', text: token.text };
    } else if (word !== 'null') {
      this.problem('unsupported', at, 'this default is not imported');
    }
  }

  private index(table: DbmlTable) {
    const at = this.peek().start;
    const parts: Token[] = [];
    if (isSymbol(this.peek(), '(')) {
      this.at += 1;
      for (;;) {
        this.skipNewlines();
        parts.push(this.next());
        this.skipNewlines();
        if (!isSymbol(this.peek(), ',')) break;
        this.at += 1;
      }
      this.symbol(')');
    } else parts.push(this.next());
    const settings = this.settings();
    if (parts.some((part) => part.kind === 'expression')) {
      this.problem(
        'unsupported',
        at,
        'an index on an expression is not imported',
      );
      return;
    }
    const wrong = parts.find((part) => !isName(part));
    if (wrong !== undefined) throw this.expected('a column', wrong);
    const index: DbmlIndex = {
      columns: parts.map(({ value }) => value),
      kind: 'index',
      at,
    };
    for (const { key, value, at } of settings) {
      if (key === 'pk' || key === 'primary key') index.kind = 'primary';
      else if (key === 'unique' && index.kind === 'index')
        index.kind = 'unique';
      else if (key === 'name' && value[0] !== undefined)
        index.name = value[0].value;
      else if (key !== 'type' || value[0]?.text.toLowerCase() !== 'btree') {
        this.problem(
          'unsupported',
          at,
          `the index setting "${key}" is not imported`,
        );
      }
    }
    table.indexes.push(index);
  }

  private enumeration() {
    const name = this.qualified('an enum name');
    const values: string[] = [];
    this.block(() => {
      values.push(this.name('a value'));
      this.settings();
    });
    this.out.enums.push({ ...name, values });
  }

  private operator(): string {
    const token = this.next();
    if (token.kind === 'symbol' && ['<', '>', '-', '<>'].includes(token.text)) {
      return token.text;
    }
    throw this.expected('one of > < -', token);
  }

  /** `table.column`, `schema.table.column` or `table.(a, b)`. */
  private end(): DbmlEnd {
    const names = [this.name('a table')];
    while (isSymbol(this.peek(), '.')) {
      this.at += 1;
      if (isSymbol(this.peek(), '(')) {
        this.at += 1;
        const columns = [this.name('a column')];
        while (isSymbol(this.peek(), ',')) {
          this.at += 1;
          columns.push(this.name('a column'));
        }
        this.symbol(')');
        return this.endOf(names, columns);
      }
      names.push(this.name('a column'));
    }
    return this.endOf(names, [names.pop()!]);
  }

  private endOf(names: readonly string[], columns: string[]): DbmlEnd {
    if (names.length === 0 || names.length > 2) {
      throw this.expected('<table>.<column>');
    }
    return {
      table:
        names.length === 1
          ? { name: names[0]! }
          : { schema: names[0]!, name: names[1]! },
      columns,
    };
  }

  private manyToMany(at: number) {
    this.problem(
      'unsupported',
      at,
      'a many-to-many reference (<>) is not imported: it has no foreign key',
    );
  }

  private reference(at: number) {
    const name = isName(this.peek()) ? this.name('a name') : undefined;
    this.settings();
    const one = (from: number) => {
      const left = this.end();
      const operator = this.operator();
      const right = this.end();
      const settings = this.settings();
      if (operator === '<>') {
        this.manyToMany(from);
        return;
      }
      const ref: DbmlRef =
        operator === '>'
          ? { child: left, parent: right, at: from }
          : { child: right, parent: left, at: from };
      if (name !== undefined) ref.name = name;
      for (const { key, value, at: place } of settings) {
        const action = value.map(({ text }) => text.toLowerCase()).join(' ');
        if (key !== 'delete' && key !== 'update') continue;
        if (!ACTIONS.has(action)) {
          this.problem(
            'unsupported',
            place,
            `the action "${action}" is not imported`,
          );
        } else if (key === 'delete') ref.onDelete = action;
        else ref.onUpdate = action;
      }
      this.out.refs.push(ref);
    };
    if (isSymbol(this.peek(), ':')) {
      this.at += 1;
      this.skipNewlines();
      one(at);
    } else this.block(() => one(this.peek().start));
  }
}

/** Reads DBML; what cannot be read is a problem, the rest goes on. */
export function parseDbml(text: string): Dbml {
  const { tokens, problems, leftOut } = tokenize(text);
  const read = new Parser(tokens).parse();
  read.problems = problems
    .map(({ at, reason }): DbmlProblem => ({
      kind: 'unparsed',
      at,
      message: reason,
    }))
    .concat(read.problems);
  read.leftOut = leftOut;
  return read;
}
