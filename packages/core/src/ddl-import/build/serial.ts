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

/** A column of a remaining table on its way to the model. */
export interface Typing {
  table: Table;
  column: Column;
  /** The type text now: after step 3 and step 5. */
  pieces: TypePiece[];
  /** FR-04 (가) for now; (나) joins in stage 5. */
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
  const users = new Map<string, Typing[]>();
  for (const typing of typings) {
    const tokens = typing.column.default;
    if (!tokens) continue;
    const match = NEXTVAL.exec(joinPieces(piecesOf(tokens)));
    if (!match) continue;
    const name = sequenceName(match[1]!);
    if (!name) continue;
    const key = sequenceKeyOf(name);
    const list = users.get(key);
    if (list) list.push(typing);
    else users.set(key, [typing]);
  }
  for (const [key, using] of users) {
    if (using.length !== 1) continue;
    const typing = using[0]!;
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
