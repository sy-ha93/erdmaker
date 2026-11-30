import { asciiLower } from '../ddl/dialects/raw-type.js';
import { quote } from './issues.js';
import type { Token } from './lexer.js';
import type { DdlImportDialect } from './types.js';

/** Why a read statement is not read (FR-02, FR-10): the place and the reason. */
export class Unparsed {
  constructor(
    readonly at: number,
    readonly reason: string,
    /** A grammar error; the others are the value problems of FR-02. */
    readonly grammar = true,
  ) {}
}

/** `unexpected "<the token's source>"` at the token. */
export const unexpected = (token: Token): Unparsed =>
  new Unparsed(token.start, `unexpected ${quote(token.text)}`);

/** The keyword of a word token (ASCII case folded), or `undefined`. */
export const keyword = (token: Token | undefined): string | undefined =>
  token?.kind === 'word' ? asciiLower(token.text) : undefined;

export const isName = (token: Token | undefined): token is Token =>
  token?.kind === 'word' || token?.kind === 'quoted';

export const isSymbol = (token: Token | undefined, symbol: string): boolean =>
  token?.kind === 'symbol' && token.text === symbol;

/** `(` and `[` open, `)` and `]` close a bracket level (D-06: both count). */
export const opens = (token: Token | undefined): boolean =>
  isSymbol(token, '(') || isSymbol(token, '[');
export const closes = (token: Token | undefined): boolean =>
  isSymbol(token, ')') || isSymbol(token, ']');

/** What a token does to the brackets open before it. */
export type BracketStep = 'open' | 'close' | 'mismatch' | 'below' | 'other';

/**
 * The brackets open so far (D-06, stage 2 review): `(` closes only with `)`
 * and `[` only with `]`. A closer of the other kind is a `mismatch` and
 * closes nothing; a closer with nothing open is `below`.
 */
export class Brackets {
  private readonly open: string[] = [];

  get depth(): number {
    return this.open.length;
  }

  step(token: Token | undefined): BracketStep {
    if (opens(token)) {
      this.open.push(token!.text === '(' ? ')' : ']');
      return 'open';
    }
    if (!closes(token)) return 'other';
    const want = this.open[this.open.length - 1];
    if (want === undefined) return 'below';
    if (want !== token!.text) return 'mismatch';
    this.open.pop();
    return 'close';
  }
}

/**
 * The first closer in `tokens` that does not close the bracket open before
 * it, and the opener of that bracket.
 */
export function firstMismatch(
  tokens: readonly Token[],
): { closer: Token; opener: Token } | undefined {
  const brackets = new Brackets();
  const openers: Token[] = [];
  for (const token of tokens) {
    const step = brackets.step(token);
    if (step === 'open') openers.push(token);
    else if (step === 'close') openers.pop();
    else if (step === 'mismatch') {
      return { closer: token, opener: openers[openers.length - 1]! };
    }
  }
  return undefined;
}

/** Whether `text` has U+0000 or a lone surrogate: a character the model cannot store (FR-02). */
export function unstorable(text: string): boolean {
  for (let k = 0; k < text.length; k += 1) {
    const c = text.charCodeAt(k);
    if (c === 0) return true;
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = text.charCodeAt(k + 1);
      if (d >= 0xdc00 && d <= 0xdfff) k += 1;
      else return true;
    } else if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

/** A name as FR-03 folds it, and its token. */
export interface NameRef {
  value: string;
  token: Token;
}

/** A qualified name (appendix A.3): the last part is the table. */
export interface QualifiedRef {
  schema?: string;
  table: string;
  /** The first token of the qualified name: the place of its issues (D-06). */
  first: Token;
}

/** A part of a statement split at the commas of bracket level 0. */
export interface Part {
  from: number;
  to: number;
  /** The comma or closing token after the part; none at the end of the statement. */
  after?: Token;
}

/**
 * What one read statement found: the value problems of FR-02 found so far,
 * kept so that the first in the input wins over a later grammar error.
 */
export class Reading {
  readonly problems: Unparsed[] = [];
  readonly postgresql: boolean;

  constructor(
    readonly tokens: readonly Token[],
    dialect: DdlImportDialect,
  ) {
    this.postgresql = dialect === 'postgresql';
  }

  get last(): Token {
    return this.tokens[this.tokens.length - 1]!;
  }

  problem(token: Token, reason: string): void {
    this.problems.push(new Unparsed(token.start, reason, false));
  }

  /** The source of a type or default token must be storable (FR-02 (다)). */
  checkSource(token: Token): void {
    if (unstorable(token.text)) {
      this.problem(token, 'a character that cannot be stored');
    }
  }

  /** A value of a literal or a name the model holds (FR-02 (가), (나)). */
  checkValue(token: Token, value: string): void {
    if (unstorable(value)) {
      this.problem(token, 'a character that cannot be stored');
    }
  }

  /**
   * A name the grammar wants (FR-02 (가)): a quoted one must not be empty, and
   * its value, quoted or not, must be storable (D-08).
   */
  checkName(token: Token): void {
    if (token.kind === 'quoted' && token.value === '') {
      this.problem(token, 'an empty quoted identifier');
    }
    this.checkValue(token, token.kind === 'quoted' ? token.value! : token.text);
  }

  /** FR-03: postgresql folds unquoted names; mysql keeps them. */
  fold(token: Token): string {
    if (token.kind === 'quoted') return token.value!;
    return this.postgresql ? asciiLower(token.text) : token.text;
  }

  /**
   * The parts of `tokens[from..to)` split at the commas of bracket level 0;
   * `after` is the token after the range (none at the end of the statement).
   */
  split(from: number, to: number, after: Token | undefined): Part[] {
    const parts: Part[] = [];
    let depth = 0;
    let start = from;
    for (let k = from; k < to; k += 1) {
      const token = this.tokens[k];
      if (opens(token)) depth += 1;
      else if (closes(token)) depth -= 1;
      else if (depth === 0 && isSymbol(token, ',')) {
        parts.push({ from: start, to: k, after: token });
        start = k + 1;
      }
    }
    parts.push(after ? { from: start, to, after } : { from: start, to });
    return parts;
  }

  cursor(from: number, to: number, after?: Token): Cursor {
    return new Cursor(this, from, to, after);
  }
}

/** A reader over `tokens[from..to)` of a statement. */
export class Cursor {
  i: number;

  constructor(
    readonly reading: Reading,
    readonly from: number,
    readonly to: number,
    /** The token right after the range; none when the range ends the statement. */
    readonly after?: Token,
  ) {
    this.i = from;
  }

  get tokens(): readonly Token[] {
    return this.reading.tokens;
  }

  peek(k = 0): Token | undefined {
    const j = this.i + k;
    return j < this.to ? this.reading.tokens[j] : undefined;
  }

  word(k = 0): string | undefined {
    return keyword(this.peek(k));
  }

  done(): boolean {
    return this.i >= this.to;
  }

  /** The error when the range has no more token. */
  missing(): Unparsed {
    return this.after
      ? unexpected(this.after)
      : new Unparsed(this.reading.last.start, 'unexpected end of statement');
  }

  next(): Token {
    const token = this.peek();
    if (!token) throw this.missing();
    this.i += 1;
    return token;
  }

  /** Takes one of `words` if it is next. */
  take(...words: string[]): Token | undefined {
    const token = this.peek();
    const word = keyword(token);
    if (word !== undefined && words.includes(word)) {
      this.i += 1;
      return token;
    }
    return undefined;
  }

  expect(...words: string[]): Token {
    const token = this.next();
    const word = keyword(token);
    if (word === undefined || !words.includes(word)) throw unexpected(token);
    return token;
  }

  takeSymbol(symbol: string): Token | undefined {
    const token = this.peek();
    if (isSymbol(token, symbol)) {
      this.i += 1;
      return token;
    }
    return undefined;
  }

  expectSymbol(symbol: string): Token {
    const token = this.next();
    if (!isSymbol(token, symbol)) throw unexpected(token);
    return token;
  }

  /** Takes `IF NOT EXISTS` when all three words are next. */
  takeIfNotExists(): void {
    if (
      this.word() === 'if' &&
      this.word(1) === 'not' &&
      this.word(2) === 'exists'
    ) {
      this.i += 3;
    }
  }

  end(): void {
    const token = this.peek();
    if (token) throw unexpected(token);
  }

  /** A name: a word or a quoted identifier (FR-02: not empty, storable). */
  name(): NameRef {
    const token = this.next();
    if (!isName(token)) throw unexpected(token);
    this.reading.checkName(token);
    return { value: this.reading.fold(token), token };
  }

  /** One to three names joined by `.` (appendix A.3; D-06: a fourth is unexpected `.`). */
  qualified(): QualifiedRef {
    const parts = [this.name()];
    while (isSymbol(this.peek(), '.')) {
      if (parts.length === 3) throw unexpected(this.peek()!);
      this.i += 1;
      parts.push(this.name());
    }
    const table = parts[parts.length - 1]!.value;
    const first = parts[0]!.token;
    return parts.length === 1
      ? { table, first }
      : { schema: parts[parts.length - 2]!.value, table, first };
  }

  /** Two to four names joined by `.`: a qualified name and its last part, the column. */
  columnPath(): { table: QualifiedRef; column: NameRef } {
    const parts = [this.name()];
    while (parts.length < 4 && isSymbol(this.peek(), '.')) {
      this.i += 1;
      parts.push(this.name());
    }
    if (parts.length === 1) {
      const token = this.peek();
      throw token ? unexpected(token) : this.missing();
    }
    const column = parts.pop()!;
    const table = parts[parts.length - 1]!.value;
    const first = parts[0]!.token;
    return {
      table:
        parts.length === 1
          ? { table, first }
          : { schema: parts[parts.length - 2]!.value, table, first },
      column,
    };
  }

  /** `(` … `)`: the index after the opening bracket and the index of its closer. */
  group(): { from: number; to: number; close: Token } {
    this.expectSymbol('(');
    return this.rest();
  }

  /** The bracket opened at the next token (`(` or `[`), as `group`. */
  bracket(): { from: number; to: number; close: Token } {
    const token = this.next();
    if (!opens(token)) throw unexpected(token);
    return this.rest();
  }

  private rest(): { from: number; to: number; close: Token } {
    const from = this.i;
    const brackets = new Brackets();
    brackets.step(this.reading.tokens[from - 1]);
    for (let k = from; k < this.to; k += 1) {
      const token = this.reading.tokens[k];
      const step = brackets.step(token);
      // A closer of the other kind ends the group here; `parseStatement` refuses it (D-06).
      if (step === 'mismatch' || (step === 'close' && brackets.depth === 0)) {
        this.i = k + 1;
        return { from, to: k, close: token! };
      }
    }
    this.i = this.to;
    throw this.missing();
  }
}
