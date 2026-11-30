import type { DataType } from '../model/types.js';
import { isWordPart } from './lexer.js';
import type { DdlImportDialect } from './types.js';

/**
 * The "매개변수" column of appendix B: `n` length, `n1` length or 1, `p`
 * precision, `ps` precision and scale, `width` a display width that is
 * dropped, `none` no parameter (`pairs`: mysql `double` takes `(m,d)` and
 * then has no spelling).
 */
type Parameters = 'n' | 'n1' | 'p' | 'ps' | 'width' | 'none' | 'pairs';

interface Row {
  base: DataType['base'];
  parameters: Parameters;
  /** The "철자" column without its parameters; none when the row has none. */
  spelling?: string;
}

const row = (
  base: DataType['base'],
  parameters: Parameters,
  spelling?: string,
): Row =>
  spelling === undefined
    ? { base, parameters }
    : { base, parameters, spelling };

const rows = (names: string[], value: Row): [string, Row][] =>
  names.map((name) => [name, value]);

const POSTGRESQL = new Map<string, Row>([
  ...rows(['integer', 'int4', 'int'], row('integer', 'none', 'integer')),
  ...rows(['smallint', 'int2', 'bigint', 'int8'], row('integer', 'none')),
  ...rows(
    ['smallserial', 'serial2', 'serial', 'serial4', 'bigserial', 'serial8'],
    row('integer', 'none'),
  ),
  ...rows(['numeric', 'decimal'], row('decimal', 'ps', 'numeric')),
  ...rows(
    ['double precision', 'float8'],
    row('float', 'none', 'double precision'),
  ),
  ...rows(['float'], row('float', 'p', 'float')),
  ...rows(['real', 'float4'], row('float', 'none')),
  ...rows(['boolean', 'bool'], row('boolean', 'none', 'boolean')),
  ...rows(['character varying', 'varchar'], row('string', 'n', 'varchar')),
  ...rows(['bpchar'], row('string', 'n')),
  ...rows(['character', 'char'], row('string', 'n1')),
  ...rows(['text'], row('string', 'none', 'text')),
  ...rows(['bytea'], row('binary', 'none', 'bytea')),
  ...rows(['date'], row('date', 'none', 'date')),
  ...rows(['time without time zone', 'time'], row('time', 'p', 'time')),
  ...rows(['time with time zone', 'timetz'], row('time', 'p')),
  ...rows(
    ['timestamp without time zone', 'timestamp'],
    row('datetime', 'p', 'timestamp'),
  ),
  ...rows(['timestamp with time zone', 'timestamptz'], row('datetime', 'p')),
  ...rows(['json'], row('json', 'none', 'json')),
  ...rows(['jsonb'], row('json', 'none')),
  ...rows(['uuid'], row('uuid', 'none', 'uuid')),
]);

const MYSQL = new Map<string, Row>([
  ...rows(['int', 'integer'], row('integer', 'width', 'int')),
  ...rows(
    ['tinyint', 'smallint', 'mediumint', 'bigint'],
    row('integer', 'width'),
  ),
  ...rows(['year'], row('integer', 'width')),
  ...rows(
    ['decimal', 'numeric', 'dec', 'fixed'],
    row('decimal', 'ps', 'decimal'),
  ),
  ...rows(
    ['double precision', 'double', 'real'],
    row('float', 'pairs', 'double'),
  ),
  ...rows(['float'], row('float', 'p', 'float')),
  ...rows(['boolean', 'bool'], row('boolean', 'none', 'tinyint(1)')),
  ...rows(['varchar'], row('string', 'n', 'varchar')),
  ...rows(['char'], row('string', 'n1')),
  ...rows(['tinytext', 'text', 'mediumtext'], row('string', 'none')),
  ...rows(['longtext'], row('string', 'none', 'longtext')),
  ...rows(['varbinary'], row('binary', 'n', 'varbinary')),
  ...rows(['binary'], row('binary', 'n1')),
  ...rows(['tinyblob', 'blob', 'mediumblob'], row('binary', 'none')),
  ...rows(['longblob'], row('binary', 'none', 'longblob')),
  ...rows(['date'], row('date', 'none', 'date')),
  ...rows(['time'], row('time', 'p', 'time')),
  ...rows(['datetime'], row('datetime', 'p', 'datetime')),
  ...rows(['timestamp'], row('datetime', 'p')),
  ...rows(['json'], row('json', 'none', 'json')),
]);

const TABLES: Readonly<Record<DdlImportDialect, ReadonlyMap<string, Row>>> = {
  postgresql: POSTGRESQL,
  mysql: MYSQL,
};

/** The names of each table, longest first: the first that fits is the longest (appendix B.2). */
const NAMES: Readonly<Record<DdlImportDialect, readonly string[]>> = {
  postgresql: [...POSTGRESQL.keys()].sort((a, b) => b.length - a.length),
  mysql: [...MYSQL.keys()].sort((a, b) => b.length - a.length),
};

/** Whether `text` has `word` at `at`, not followed by a word character of the lexer (D-06). */
const wordAt = (text: string, at: number, word: string): boolean =>
  text.startsWith(word, at) &&
  (at + word.length === text.length ||
    !isWordPart(text.charCodeAt(at + word.length)));

/**
 * D-06 (stage 3 review): an array when the token after the type name (and
 * its parameters) is `[` or the word `array`, with or without a space.
 */
const isArray = (rest: string): boolean => {
  const from = rest.startsWith(' ') ? 1 : 0;
  return rest.startsWith('[', from) || wordAt(rest, from, 'array');
};

const PARAMETERS = /^\((\d+)(?:,(\d+))?\)/;

const ZONES = [' with time zone', ' without time zone'] as const;

/**
 * The logical type and the spelling of a normalized type text (appendix B,
 * 2 to 5). The spelling is only compared, never written.
 */
export function logicalTypeOf(
  normalized: string,
  dialect: DdlImportDialect,
): { type?: DataType; spelling: string } {
  if (dialect === 'mysql' && normalized === 'tinyint(1)') {
    return { type: { base: 'boolean' }, spelling: 'tinyint(1)' };
  }
  const name = NAMES[dialect].find((candidate) =>
    wordAt(normalized, 0, candidate),
  );
  if (name === undefined) return { spelling: normalized };
  let found = TABLES[dialect].get(name)!;
  let at = name.length;
  const match = PARAMETERS.exec(normalized.slice(at));
  const numbers: string[] = [];
  let parameters = '';
  if (match) {
    parameters = match[0];
    numbers.push(match[1]!);
    if (match[2] !== undefined) numbers.push(match[2]);
    at += parameters.length;
  }
  if (dialect === 'postgresql' && (name === 'timestamp' || name === 'time')) {
    for (const zone of ZONES) {
      if (wordAt(normalized, at, zone)) {
        found = TABLES.postgresql.get(`${name}${zone}`)!;
        at += zone.length;
        break;
      }
    }
  }
  const rest = normalized.slice(at);
  const type = typeOf(found, numbers);
  // D-06 (fix recheck): mysql has no arrays.
  if (type === undefined || (dialect === 'postgresql' && isArray(rest))) {
    return { spelling: normalized };
  }
  if (found.parameters === 'pairs' && numbers.length > 0) {
    return { type, spelling: normalized };
  }
  const spelling =
    rest === '' && found.spelling !== undefined
      ? found.spelling + (found.parameters === 'width' ? '' : parameters)
      : normalized;
  return { type, spelling };
}

/** Row 4 of appendix B: the logical type, or none when the parameters do not fit the row. */
function typeOf(found: Row, numbers: readonly string[]): DataType | undefined {
  const values = numbers.map(Number);
  if (!values.every(Number.isSafeInteger)) return undefined;
  const [first, second] = values;
  const type: DataType = { base: found.base };
  switch (found.parameters) {
    case 'none':
      return values.length === 0 ? type : undefined;
    case 'pairs':
      return values.length === 0 || values.length === 2 ? type : undefined;
    case 'width':
      return values.length <= 1 ? type : undefined;
    case 'n':
    case 'n1': {
      if (values.length > 1) return undefined;
      const length = first ?? (found.parameters === 'n1' ? 1 : undefined);
      if (length === undefined) return type;
      return length < 1 ? undefined : { ...type, length };
    }
    case 'p':
      if (values.length > 1) return undefined;
      if (first === undefined) return type;
      return first < 1 ? undefined : { ...type, precision: first };
    case 'ps':
      if (first === undefined) return type;
      if (first < 1) return undefined;
      return second === undefined
        ? { ...type, precision: first }
        : { ...type, precision: first, scale: second };
  }
}
