import { asciiLower } from '../../ddl/dialects/raw-type.js';
import { Reading, Unparsed, type QualifiedRef } from '../cursor.js';
import { Lexer, type Token } from '../lexer.js';
import {
  sequenceKeyOf,
  type Catalog,
  type Column,
  type Table,
} from '../tables.js';
import {
  joinPieces,
  normalizePieces,
  piecesOf,
  wordPieces,
  type TypePiece,
} from './types.js';

/**
 * Step 3 of FR-01, the type text half (decision 44): a mysql type text whose
 * first token is the word `serial` has it replaced by
 * `bigint unsigned AUTO_INCREMENT`; the tokens after it stay.
 */
export function unfoldSerial(pieces: readonly TypePiece[]): {
  pieces: TypePiece[];
  serial: boolean;
} {
  const first = pieces[0];
  if (first?.kind !== 'word' || asciiLower(first.text) !== 'serial') {
    return { pieces: [...pieces], serial: false };
  }
  return {
    pieces: [
      ...wordPieces('bigint unsigned AUTO_INCREMENT'),
      ...pieces.slice(1),
    ],
    serial: true,
  };
}

const NEXTVAL = /^nextval\('([^']+)'::regclass\)$/;

const RESTORED: ReadonlyMap<string, string> = new Map([
  ['smallint', 'smallserial'],
  ['int2', 'smallserial'],
  ['integer', 'serial'],
  ['int', 'serial'],
  ['int4', 'serial'],
  ['bigint', 'bigserial'],
  ['int8', 'bigserial'],
]);

/** The text between the quotes read as one qualified name by the postgresql lexer, or none. */
function sequenceName(text: string): QualifiedRef | undefined {
  const lexer = new Lexer(text, 'postgresql');
  const tokens: Token[] = [];
  for (let token = lexer.next(); token; token = lexer.next())
    tokens.push(token);
  if (lexer.stop.kind !== 'eof' || tokens.length === 0) return undefined;
  const reading = new Reading(tokens, 'postgresql');
  const c = reading.cursor(0, tokens.length);
  try {
    const name = c.qualified();
    c.end();
    return reading.problems.length === 0 ? name : undefined;
  } catch (thrown) {
    if (thrown instanceof Unparsed) return undefined;
    throw thrown;
  }
}

/**
 * The calls of `nextval` in a default (D-06): the word `nextval`, ASCII case
 * folded and with no qualifier but `pg_catalog`, then `(`. Each gives the
 * value of the string literal right after the bracket, if there is one.
 */
export function nextvalCalls(tokens: readonly Token[]): { value?: string }[] {
  const calls: { value?: string }[] = [];
  for (let k = 0; k + 1 < tokens.length; k += 1) {
    const token = tokens[k]!;
    if (token.kind !== 'word' || asciiLower(token.text) !== 'nextval') continue;
    const open = tokens[k + 1]!;
    if (open.kind !== 'symbol' || open.text !== '(') continue;
    const dot = tokens[k - 1];
    if (dot?.kind === 'symbol' && dot.text === '.') {
      const schema = tokens[k - 2];
      const named =
        schema?.kind === 'word'
          ? asciiLower(schema.text)
          : schema?.kind === 'quoted'
            ? schema.value
            : undefined;
      if (named !== 'pg_catalog') continue;
    }
    const literal = tokens[k + 2];
    calls.push(
      literal?.kind === 'string' && literal.value !== undefined
        ? { value: literal.value }
        : {},
    );
  }
  return calls;
}

/** A column of a remaining table on its way to the model. */
export interface Typing {
  table: Table;
  column: Column;
  /** The type text now: after step 3 and step 5. */
  pieces: TypePiece[];
  /** FR-04 (가) or (나): the condition (2) of step 5. */
  notNull: boolean;
  /** FR-04: `nullable: false` by (가), (나) or (다). */
  required: boolean;
  /** Step 3: the last definition of the column was mysql's `SERIAL`. */
  serial: boolean;
  /** Step 5 restored a serial type; step 11 drops its default. */
  restored: boolean;
}

/**
 * Step 5 of FR-01, the type half (decision 13, postgresql only): a default
 * `nextval('<sequence>'::regclass)` of a column whose type text is one of
 * the three integers, that is not nullable by (가) or (나), whose sequence
 * is owned by this very column and used by no other column of a remaining
 * table (D-06: their final defaults) gives the serial type. The default is
 * dropped by step 11 through `restored`.
 */
export function restoreSerials(
  typings: readonly Typing[],
  catalog: Catalog,
): void {
  const users = new Map<string, number>();
  const candidates: [Typing, string][] = [];
  for (const typing of typings) {
    const tokens = typing.column.default;
    if (!tokens) continue;
    const keys = new Set<string>();
    for (const call of nextvalCalls(tokens)) {
      const name =
        call.value === undefined ? undefined : sequenceName(call.value);
      if (name) keys.add(sequenceKeyOf(name));
    }
    for (const key of keys) users.set(key, (users.get(key) ?? 0) + 1);
    const match = NEXTVAL.exec(joinPieces(piecesOf(tokens)));
    if (!match) continue;
    const name = sequenceName(match[1]!);
    if (name) candidates.push([typing, sequenceKeyOf(name)]);
  }
  for (const [typing, key] of candidates) {
    // D-06 (stage 3 review): any nextval of the sequence in another default counts.
    if (users.get(key) !== 1) continue;
    const serial = RESTORED.get(normalizePieces(typing.pieces));
    if (serial === undefined || !typing.notNull) continue;
    const owner = catalog.sequences.get(key);
    if (!owner) continue;
    if (catalog.find(owner.table, owner.searchPath) !== typing.table) continue;
    if (
      catalog.columnKey(owner.column.value) !==
      catalog.columnKey(typing.column.name)
    ) {
      continue;
    }
    typing.pieces = wordPieces(serial);
    typing.restored = true;
  }
}
