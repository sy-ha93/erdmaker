import { asciiLower } from '../../ddl/dialects/raw-type.js';
import type { DdlImportDialect } from '../types.js';
import type { TypePiece } from './types.js';

const SERIALS: ReadonlySet<string> = new Set([
  'smallserial',
  'serial2',
  'serial',
  'serial4',
  'bigserial',
  'serial8',
]);

const IDENTITIES: readonly (readonly string[])[] = [
  ['generated', 'always', 'as', 'identity'],
  ['generated', 'by', 'default', 'as', 'identity'],
];

/** The words of `pieces` at bracket level 0, ASCII lower case; `null` for any other piece there. */
function levelZero(pieces: readonly TypePiece[]): (string | null)[] {
  const out: (string | null)[] = [];
  let depth = 0;
  for (const piece of pieces) {
    if (piece.kind === 'symbol' && (piece.text === '(' || piece.text === '[')) {
      if (depth === 0) out.push(null);
      depth += 1;
    } else if (
      piece.kind === 'symbol' &&
      (piece.text === ')' || piece.text === ']')
    ) {
      depth = Math.max(depth - 1, 0);
    } else if (depth === 0) {
      out.push(piece.kind === 'word' ? asciiLower(piece.text) : null);
    }
  }
  return out;
}

/**
 * The type name when it is one unqualified name (D-06, stage 3 review): a
 * word in ASCII lower case, or a quoted identifier's value as it is.
 */
function typeName(pieces: readonly TypePiece[]): string | undefined {
  const [first, second] = pieces;
  if (second?.kind === 'symbol' && second.text === '.') return undefined;
  if (first?.kind === 'word') return asciiLower(first.text);
  if (first?.kind === 'quoted') return first.value;
  return undefined;
}

/**
 * FR-04 (다): the type text as the input writes it says the column counts
 * up by itself (decision 41). The word `identity` alone does not.
 */
export function declaresAutoIncrement(
  pieces: readonly TypePiece[],
  dialect: DdlImportDialect,
): boolean {
  const tokens = levelZero(pieces);
  const name = typeName(pieces);
  if (dialect === 'mysql') {
    return name === 'serial' || tokens.includes('auto_increment');
  }
  if (name !== undefined && SERIALS.has(name)) return true;
  return tokens.some((_, k) =>
    IDENTITIES.some((words) =>
      words.every((word, j) => tokens[k + j] === word),
    ),
  );
}
