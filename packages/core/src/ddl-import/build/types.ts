import { asciiLower } from '../../ddl/dialects/raw-type.js';
import { ddlDialects } from '../../ddl/dialects/index.js';
import { compareCodeUnits } from '../../compare.js';
import type {
  AttributeData,
  DataType,
  PhysicalTypes,
} from '../../model/types.js';
import { quote } from '../issues.js';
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
  for (const words of column.identity) {
    for (const piece of wordPieces(words)) pieces.push(piece);
  }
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

/** The spelling of appendix B (2 to 5) of a type text. */
export const spellingOf = (
  pieces: readonly TypePiece[],
  dialect: DdlImportDialect,
): string => logicalTypeOf(normalizePieces(pieces), dialect).spelling;

/**
 * F06's `foreignKeyType` on a type text as pieces (FR-05). The text it
 * changes has no quote or comment: a `serial` name becomes words, or
 * whole words `AUTO_INCREMENT` go. The pieces keep what was glued.
 */
export function foreignKeyPieces(
  pieces: readonly TypePiece[],
  dialect: DdlImportDialect,
): readonly TypePiece[] {
  const before = joinPieces(pieces);
  const { text } = ddlDialects[dialect].foreignKeyType(before);
  if (text === before) return pieces;
  // The words between spaces, each a run of glued pieces.
  const runs: TypePiece[][] = [];
  pieces.forEach((piece, k) => {
    if (k === 0 || !piece.glued) runs.push([]);
    runs[runs.length - 1]!.push(piece);
  });
  const kept = runs
    .filter(
      (run) =>
        asciiLower(run.map((piece) => piece.text).join('')) !==
        'auto_increment',
    )
    .flatMap((run) =>
      run.map((piece, k) => (k === 0 ? { ...piece, glued: false } : piece)),
    );
  return joinPieces(kept) === text ? kept : wordPieces(text);
}

/**
 * The own-text rule of FR-05: no `physical.types` when `type` maps to the
 * column's own spelling; else its type text, if it has one.
 */
function ownTypes(
  type: DataType | undefined,
  pieces: readonly TypePiece[],
  dialect: DdlImportDialect,
): PhysicalTypes | undefined {
  if (pieces.length === 0) return undefined;
  const mapped =
    type === undefined ? undefined : ddlDialects[dialect].mapType(type);
  if (
    mapped !== undefined &&
    'text' in mapped &&
    mapped.text === spellingOf(pieces, dialect)
  ) {
    return undefined;
  }
  return { [dialect]: joinPieces(pieces) };
}

/** A column for step 10, in the order of the model (tables, then columns). */
export interface TypedColumn {
  column: Column;
  /** `<t>` of FR-10. */
  table: string;
  attribute: AttributeData;
  /** The type text after step 9. */
  pieces: readonly TypePiece[];
}

/** A pair of a relationship: `child` takes its value from `parent`. */
export interface TypeLink {
  child: Column;
  parent: Column;
  /** The relationship id: the order of `migratedFrom` (FR-08). */
  relationship: string;
}

/**
 * Step 10 of FR-01 (FR-05): each column's own type of appendix B; the
 * logical type of each group of columns joined by relationships (decision
 * 20); `physical.types` from the parent or by the own-text rule, parents
 * first and columns in a cycle by their own text; `foreign-key-type`.
 */
export function applyTypes(
  columns: readonly TypedColumn[],
  links: readonly TypeLink[],
  dialect: DdlImportDialect,
  warn: (at: number, message: string) => void,
): void {
  const index = new Map<Column, number>();
  columns.forEach(({ column }, k) => index.set(column, k));
  const own = columns.map(({ pieces }) =>
    pieces.length === 0
      ? { type: undefined, spelling: '' }
      : logicalTypeOf(normalizePieces(pieces), dialect),
  );

  // Groups: union-find over the pairs.
  const root = columns.map((_, k) => k);
  const find = (k: number): number => {
    while (root[k] !== k) {
      root[k] = root[root[k]!]!;
      k = root[k]!;
    }
    return k;
  };
  const sources: TypeLink[][] = columns.map(() => []);
  for (const link of links) {
    const child = index.get(link.child)!;
    const parent = index.get(link.parent)!;
    sources[child]!.push(link);
    const a = find(child);
    const b = find(parent);
    if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
  }
  for (const list of sources) {
    list.sort((a, b) => compareCodeUnits(a.relationship, b.relationship));
  }
  const chosen = new Map<number, number>();
  columns.forEach((_, k) => {
    const group = find(k);
    if (sources[k]!.length === 0 && !chosen.has(group)) chosen.set(group, k);
  });
  columns.forEach(({ attribute }, k) => {
    const group = find(k);
    // A cycle has no column that is not a child: its first column then.
    const type = own[chosen.get(group) ?? group]!.type;
    if (type !== undefined) attribute.type = type;
  });

  const gives = new Map<number, string>();
  const givenSpelling = (k: number): string => {
    let spelling = gives.get(k);
    if (spelling === undefined) {
      spelling = spellingOf(
        foreignKeyPieces(columns[k]!.pieces, dialect),
        dialect,
      );
      gives.set(k, spelling);
    }
    return spelling;
  };
  const fits = (k: number, link: TypeLink): boolean =>
    own[k]!.spelling === givenSpelling(index.get(link.parent)!);
  const rawOf = (k: number): string | undefined =>
    columns[k]!.attribute.physical?.types?.[dialect];
  const setTypes = (k: number, types: PhysicalTypes | undefined) => {
    if (types === undefined) return;
    const { attribute } = columns[k]!;
    attribute.physical = { ...attribute.physical, types: { ...types } };
  };

  for (const component of parentsFirst(sources, index)) {
    const [k] = component;
    if (component.length > 1 || sources[k!]!.length === 0) {
      for (const m of component) {
        setTypes(
          m,
          ownTypes(columns[m]!.attribute.type, columns[m]!.pieces, dialect),
        );
      }
      continue;
    }
    const list = sources[k!]!;
    const parents = list.map((link) => index.get(link.parent)!);
    const first = rawOf(parents[0]!);
    if (
      list.every((link) => fits(k!, link)) &&
      parents.every((p) => rawOf(p) === first)
    ) {
      const types = columns[parents[0]!]!.attribute.physical?.types;
      setTypes(
        k!,
        types === undefined ? undefined : { [dialect]: types[dialect]! },
      );
    } else {
      setTypes(
        k!,
        ownTypes(columns[k!]!.attribute.type, columns[k!]!.pieces, dialect),
      );
    }
  }

  // FR-05's foreign-key-type, with the finished physical.types.
  const written = (k: number): string => {
    const raw = rawOf(k);
    if (raw !== undefined) return raw;
    const type = columns[k]!.attribute.type;
    const mapped =
      type === undefined ? undefined : ddlDialects[dialect].mapType(type);
    return mapped !== undefined && 'text' in mapped ? mapped.text : '';
  };
  const name = (k: number) =>
    `${quote(columns[k]!.table)}.${quote(columns[k]!.column.name)}`;
  columns.forEach(({ column }, k) => {
    const list = sources[k]!;
    if (list.length === 0) return;
    const at = column.definition.name.token.start;
    const misfit = list.find((link) => !fits(k, link));
    if (misfit) {
      const p = index.get(misfit.parent)!;
      warn(
        at,
        `column ${name(k)} has the type ${quote(own[k]!.spelling)}, but the referenced column ${name(p)} gives ${quote(givenSpelling(p))}; the column keeps its type until the relationship is edited`,
      );
      return;
    }
    const parents = list.map((link) => index.get(link.parent)!);
    const other = parents.find((p) => rawOf(p) !== rawOf(parents[0]!));
    if (other === undefined) return;
    warn(
      at,
      `column ${name(k)} references ${name(parents[0]!)} and ${name(other)}, whose types are written differently (${quote(written(parents[0]!))} and ${quote(written(other))}); the relationships cannot be edited until one of them gets a rolename`,
    );
  });
}

/**
 * The strongly connected components of the graph child → parent, each after
 * the components of its parents (Tarjan's, without recursion).
 */
function parentsFirst(
  sources: readonly (readonly TypeLink[])[],
  index: ReadonlyMap<Column, number>,
): number[][] {
  const n = sources.length;
  const order = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const stack: number[] = [];
  const out: number[][] = [];
  let counter = 0;
  for (let start = 0; start < n; start += 1) {
    if (order[start] !== -1) continue;
    const frames: { node: number; next: number }[] = [{ node: start, next: 0 }];
    order[start] = low[start] = counter++;
    stack.push(start);
    onStack[start] = true;
    while (frames.length > 0) {
      const frame = frames[frames.length - 1]!;
      const edges = sources[frame.node]!;
      if (frame.next < edges.length) {
        const to = index.get(edges[frame.next]!.parent)!;
        frame.next += 1;
        if (order[to] === -1) {
          order[to] = low[to] = counter++;
          stack.push(to);
          onStack[to] = true;
          frames.push({ node: to, next: 0 });
        } else if (onStack[to]) {
          low[frame.node] = Math.min(low[frame.node]!, order[to]!);
        }
        continue;
      }
      frames.pop();
      const { node } = frame;
      if (frames.length > 0) {
        const up = frames[frames.length - 1]!.node;
        low[up] = Math.min(low[up]!, low[node]!);
      }
      if (low[node] === order[node]) {
        const component: number[] = [];
        let m: number;
        do {
          m = stack.pop()!;
          onStack[m] = false;
          component.push(m);
        } while (m !== node);
        out.push(component);
      }
    }
  }
  return out;
}
