import { asciiLower } from '../../ddl/dialects/raw-type.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import type { AttributeData } from '../../model/types.js';
import type { Token, TokenKind } from '../lexer.js';
import type { Column } from '../tables.js';
import { logicalTypeOf } from '../type-table.js';
import type { DdlImportDialect } from '../types.js';

/** A token of a type text; `glued` when it touched the token before it in the input. */
export interface TypePiece {
  kind: TokenKind;
  text: string;
  glued: boolean;
  /** A quoted identifier's name. */
  value?: string;
}

/** The pieces of `tokens`, glued where the input had nothing between them (FR-05). */
export function piecesOf(tokens: readonly Token[]): TypePiece[] {
  return tokens.map((token, k) => {
    const piece: TypePiece = {
      kind: token.kind,
      text: token.text,
      glued: k > 0 && tokens[k - 1]!.end === token.start,
    };
    if (token.kind === 'quoted') piece.value = token.value!;
    return piece;
  });
}

/** Words that follow the text with one space before them. */
export const wordPieces = (text: string): TypePiece[] =>
  text.split(' ').map((word) => ({ kind: 'word', text: word, glued: false }));

/**
 * The type text of a column as the input writes it (FR-05): its type tokens
 * and the words of `ALTER … ADD GENERATED`. A column with no type tokens
 * takes the words alone (D-06).
 */
export function inputTypeOf(column: Column): TypePiece[] {
  const pieces = piecesOf(column.definition.typeTokens);
  for (const words of column.identity) pieces.push(...wordPieces(words));
  return pieces;
}

/** FR-05's joining: glued pieces touch, the others have one U+0020 between them. */
export function joinPieces(pieces: readonly TypePiece[]): string {
  let text = '';
  pieces.forEach((piece, k) => {
    text += k === 0 || piece.glued ? piece.text : ` ${piece.text}`;
  });
  return text;
}

const isSymbolText = (piece: TypePiece | undefined, symbols: string): boolean =>
  piece?.kind === 'symbol' && symbols.includes(piece.text);

/**
 * Appendix B.1: words in ASCII lower case, other tokens as written; one
 * U+0020 between pieces that were apart, but none around `(` and `,` and
 * none before `)`.
 */
export function normalizePieces(pieces: readonly TypePiece[]): string {
  let text = '';
  pieces.forEach((piece, k) => {
    const value = piece.kind === 'word' ? asciiLower(piece.text) : piece.text;
    const apart =
      k > 0 &&
      !piece.glued &&
      !isSymbolText(pieces[k - 1], '(,') &&
      !(
        piece.kind === 'symbol' &&
        (piece.text === '(' || piece.text === ',' || piece.text === ')')
      );
    text += apart ? ` ${value}` : value;
  });
  return text;
}

/**
 * Step 10 of FR-01 for a column that is not an FK child: the type of
 * appendix B and the own-text rule of FR-05 for `physical.types`.
 */
export function applyType(
  attribute: AttributeData,
  pieces: readonly TypePiece[],
  dialect: DdlImportDialect,
): void {
  if (pieces.length === 0) return;
  const { type, spelling } = logicalTypeOf(normalizePieces(pieces), dialect);
  if (type !== undefined) attribute.type = type;
  const mapped =
    type === undefined ? undefined : ddlDialects[dialect].mapType(type);
  if (mapped !== undefined && 'text' in mapped && mapped.text === spelling) {
    return;
  }
  attribute.physical = {
    ...attribute.physical,
    types: { [dialect]: joinPieces(pieces) },
  };
}
