/** A token of DBML. `value` is a quoted one's text without its quotes. */
export interface Token {
  kind:
    'word' | 'name' | 'string' | 'expression' | 'symbol' | 'newline' | 'end';
  text: string;
  value: string;
  start: number;
  end: number;
}

/** DBML the import cannot read, and where. */
export class DbmlError extends Error {
  constructor(
    readonly at: number,
    readonly reason: string,
  ) {
    super(reason);
  }
}

const SPACE = /[^\S\n]+|\/\/[^\n]*|\/\*[^]*?\*\//y;
const NUMBER = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\p{L}\p{N}_])/uy;
const WORD = /[\p{L}\p{N}\p{M}_$#]+/uy;

const UNESCAPED: Readonly<Record<string, string>> = {
  n: '\n',
  r: '\r',
  t: '\t',
  '\n': '',
};

const unescape = (text: string): string =>
  text.replace(
    /\\(?:u([0-9a-fA-F]{4})|([^]))/g,
    (_, hex: string, char: string) =>
      hex === undefined
        ? (UNESCAPED[char] ?? char)
        : String.fromCharCode(parseInt(hex, 16)),
  );

/** `'''…'''` without the indent its lines share and the line breaks at its ends. */
function dedent(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const indents = lines
    .filter((line) => line.trim() !== '')
    .map((line) => line.length - line.trimStart().length);
  const indent = indents.length === 0 ? 0 : Math.min(...indents.slice(0, 1e4));
  const cut = lines.map((line) => line.slice(indent));
  if (cut[0]!.trim() === '') cut.shift();
  if (cut.at(-1)?.trim() === '') cut.pop();
  return cut.join('\n');
}

/**
 * Where the quoted text from `from` ends: the first `quote` not after a
 * backslash. Only `'''` goes over the end of a line.
 */
function closing(text: string, quote: string, from: number): number {
  for (let at = from; at < text.length; at += 1) {
    if (text[at] === '\\') at += 1;
    else if (text.startsWith(quote, at)) return at;
    else if (text[at] === '\n' && quote !== "'''") return -1;
  }
  return -1;
}

const QUOTED: Readonly<Record<string, Token['kind']>> = {
  '"': 'name',
  "'": 'string',
  '`': 'expression',
};

/**
 * The tokens of `text`, an `end` last. A line with a quote that does not
 * close is a problem and left out from the `{` it opened, if any: the lines
 * after it are read.
 */
export function tokenize(text: string): {
  tokens: Token[];
  problems: DbmlError[];
  /** Where the comments that begin `// Ref ` are. */
  leftOut: number[];
} {
  const tokens: Token[] = [];
  const problems: DbmlError[] = [];
  const leftOut: number[] = [];
  let at = 0;
  /** The `{` still open. */
  let depth = 0;
  const match = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    return pattern.exec(text)?.[0];
  };
  const push = (kind: Token['kind'], end: number, value?: string) => {
    const slice = text.slice(at, end);
    if (kind === 'symbol') depth += slice === '{' ? 1 : slice === '}' ? -1 : 0;
    tokens.push({ kind, text: slice, value: value ?? slice, start: at, end });
    at = end;
  };
  while (at < text.length) {
    const space = match(SPACE);
    if (space !== undefined) {
      if (space.startsWith('// Ref ')) leftOut.push(at);
      at += space.length;
      continue;
    }
    const char = text[at]!;
    const kind = QUOTED[char];
    if (char === '\n') push('newline', at + 1);
    else if (kind !== undefined) {
      const quote = text.startsWith("'''", at) ? "'''" : char;
      const from = at + quote.length;
      const close = closing(text, quote, from);
      if (close < 0) {
        problems.push(new DbmlError(at, `unterminated ${quote}`));
        while (tokens.length > 0) {
          const { kind, text } = tokens.at(-1)!;
          if (kind === 'newline' || (kind === 'symbol' && text === '{')) break;
          tokens.pop();
          if (kind === 'symbol' && text === '}') depth += 1;
        }
        const end = text.indexOf('\n', at);
        const line = text.slice(at, end < 0 ? text.length : end).trimEnd();
        at += line.length;
        // `Table a { x int [note: 'open] }`: the block ends here all the same.
        if (depth > 0 && line.endsWith('}')) {
          at -= 1;
          push('symbol', at + 1);
        }
        continue;
      }
      const inside = text.slice(from, close);
      push(
        kind,
        close + quote.length,
        unescape(quote === "'''" ? dedent(inside) : inside),
      );
    } else {
      const word = match(NUMBER) ?? match(WORD);
      if (word !== undefined) push('word', at + word.length);
      else push('symbol', at + (text.startsWith('<>', at) ? 2 : 1));
    }
  }
  push('end', at);
  return { tokens, problems, leftOut };
}
