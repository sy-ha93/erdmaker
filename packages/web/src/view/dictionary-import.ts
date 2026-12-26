import {
  markedDefault,
  markedList,
  markedValidValues,
  markedWords,
  readWorkbook,
  slugify,
  type Command,
  type ReadonlyModel,
  type WorkbookRow,
  type WorkbookSheet,
} from '@erdmaker/core';
import {
  domainsOf,
  domainType,
  KIND_LABEL,
  listText,
  termsOf,
  wordsOf,
  type DictionaryKind,
  type Domain,
  type Term,
  type Word,
} from './dictionary';
import {
  linesOf,
  readDefault,
  readValidValues,
  validValuesText,
} from './edit-commands';
import { logicalTypeText } from './types';

/** Dictionary items off a workbook or a CSV file (`docs/specs/dictionary-import.md`). */

export const IMPORT_KINDS = ['word', 'domain', 'term'] as const;

export type ImportField =
  | 'name'
  | 'englishName'
  | 'abbreviation'
  | 'classifier'
  | 'synonyms'
  | 'forbiddenWords'
  | 'definition'
  | 'category'
  | 'type'
  | 'length'
  | 'scale'
  | 'physicalTypes'
  | 'default'
  | 'validValues'
  | 'physicalName'
  | 'words'
  | 'domain';

/** Each kind's fields: the label, and the heads read as it besides (`headKey` of them). */
const FIELDS: Record<
  DictionaryKind,
  readonly (readonly [ImportField, string, readonly string[]])[]
> = {
  word: [
    [
      'name',
      '단어명',
      ['명', '한글명', '한글단어명', '논리명', 'word', 'name'],
    ],
    ['englishName', '영문명', ['영문', '영어명', 'englishname']],
    [
      'abbreviation',
      '약어',
      ['영문약어명', '영문약어', '약어명', '물리명', 'abbreviation'],
    ],
    ['classifier', '분류어', ['분류어여부', '형식단어여부', 'classifier']],
    [
      'synonyms',
      '동의어',
      ['이음동의어', '이음동의어목록', '유의어', 'synonyms'],
    ],
    ['forbiddenWords', '금칙어', ['금칙어목록', '금지어', 'forbiddenwords']],
    ['definition', '정의', ['설명', '의미', 'definition', 'description']],
  ],
  domain: [
    ['name', '도메인명', ['명', '한글명', 'domain', 'name']],
    [
      'category',
      '분류',
      ['분류명', '그룹', '그룹명', '도메인그룹', '도메인분류', 'category'],
    ],
    ['type', '타입', ['데이터타입', '논리타입', '자료형', 'datatype', 'type']],
    ['length', '길이', ['데이터길이', '전체길이', 'length']],
    [
      'scale',
      '소수점 길이',
      ['소수점', '소수점자리', '데이터소수점길이', 'scale'],
    ],
    ['physicalTypes', '물리 타입', ['physicaltypes']],
    ['default', '기본값', ['default']],
    ['validValues', '유효값', ['허용값', '코드값', 'validvalues']],
    ['definition', '정의', ['설명', '의미', 'definition', 'description']],
  ],
  term: [
    [
      'name',
      '용어명',
      ['명', '한글명', '한글용어명', '논리명', 'term', 'name'],
    ],
    [
      'physicalName',
      '물리명',
      ['영문약어명', '영문약어', '약어', 'physicalname'],
    ],
    ['words', '단어 조합', ['구성단어', 'words']],
    ['domain', '도메인', ['도메인명', 'domain']],
    [
      'synonyms',
      '동의어',
      ['이음동의어', '이음동의어목록', '유의어', 'synonyms'],
    ],
    ['definition', '정의', ['설명', '의미', 'definition', 'description']],
  ],
};

export const importFields = (
  kind: DictionaryKind,
): readonly (readonly [ImportField, string])[] =>
  FIELDS[kind].map(([field, label]) => [field, label] as const);

/** Which column a field is of, from 0. */
export type ImportColumns = Partial<Record<ImportField, number>>;

/** Where the items of a kind are: a sheet, the number of its row of heads, and its columns. */
export interface ImportChoice {
  sheet: number;
  head: number;
  columns: ImportColumns;
}
export type ImportChoices = Record<DictionaryKind, ImportChoice | null>;

export type SheetsRead =
  { sheets: WorkbookSheet[]; encoding?: 'CP949' } | { error: string };

/** The sheets of an `.xlsx` file, or the one table of a CSV file: UTF-8, UTF-16 or CP949. */
export function readSheets(name: string, bytes: Uint8Array): SheetsRead {
  const starts = (...head: number[]) =>
    head.every((one, k) => bytes[k] === one);
  if (starts(0x50, 0x4b)) {
    const read = readWorkbook(bytes);
    if (read.ok) return { sheets: read.sheets };
    return {
      error:
        read.problem === 'too-large'
          ? '파일이 너무 큽니다.'
          : '엑셀 파일(.xlsx)로 읽지 못했습니다. 엑셀에서 열어 .xlsx로 다시 저장해 보세요.',
    };
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    return {
      error:
        '옛 엑셀 파일(.xls)이거나 암호가 걸린 파일입니다. 암호 없는 .xlsx로 저장한 뒤 고르세요.',
    };
  }
  const as = (encoding: string) => {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      return undefined;
    }
  };
  let text: string | undefined;
  let korean = false;
  if (starts(0xff, 0xfe)) text = as('utf-16le');
  else if (starts(0xfe, 0xff)) text = as('utf-16be');
  else {
    text = as('utf-8');
    if (text === undefined) {
      text = as('euc-kr');
      korean = true;
    }
  }
  if (text === undefined || text.includes('\0')) {
    return { error: '엑셀(.xlsx)이나 CSV 파일로 읽지 못했습니다.' };
  }
  return {
    sheets: [{ name, rows: csvRows(text) }],
    ...(korean ? { encoding: 'CP949' as const } : {}),
  };
}

/** How far down a row of heads is looked for. */
const HEAD_ROWS = 30;

/** The rows of a CSV text; numbered as Excel numbers them, a break in a cell adding none. */
export function csvRows(text: string): WorkbookRow[] {
  // The mark the heads are read with, else the one that cuts the most rows
  // alike: the first may be a title, and a text may have more of another.
  const top = text
    .slice(0, 20_000)
    .replace(/"((?:[^"]|"")*)"/g, (_, inside: string) =>
      inside.replace(/[,;\t\r\n]/g, ' '),
    )
    .split(/\r\n?|\n/)
    .slice(0, HEAD_ROWS);
  const heads = (mark: string) =>
    Math.max(
      ...top.flatMap((line, at) =>
        IMPORT_KINDS.map((kind) => {
          const row = { number: at + 1, cells: line.split(mark) };
          const columns = columnsOf(kind, row);
          return columns.name === undefined ? 0 : Object.keys(columns).length;
        }),
      ),
    );
  const known = [',', '\t', ';'].some((mark) => heads(mark) > 0);
  const alike = (mark: string) => {
    const rows = new Map<number, number>();
    for (const line of top.slice(0, 10)) {
      const cells = line.split(mark).length;
      if (cells > 1) rows.set(cells, (rows.get(cells) ?? 0) + 1);
    }
    return Math.max(0, ...rows.values());
  };
  const count = known ? heads : alike;
  const mark = [',', '\t', ';'].reduce((best, one) =>
    count(one) > count(best) ? one : best,
  );
  const rows: WorkbookRow[] = [];
  let number = 1;
  let cells: string[] = [];
  const end = () => {
    if (cells.some((cell) => cell !== '')) rows.push({ number, cells });
    number += 1;
    cells = [];
  };
  const other = mark === '\t' ? '\\t' : mark;
  const CELL = new RegExp(
    `(?:"((?:[^"]|"")*)"([^${other}\\r\\n]*)|([^${other}\\r\\n]*))(${other}|\\r\\n|\\r|\\n|$)`,
    'y',
  );
  while (CELL.lastIndex < text.length || cells.length > 0) {
    // Always matches: at worst an unclosed quote is read as a plain cell.
    const [, quoted, after = '', plain = '', stop] = CELL.exec(text)!;
    cells.push(
      quoted === undefined
        ? plain
        : quoted.replaceAll('""', '"').replace(/\r\n?/g, '\n') + after,
    );
    if (stop !== mark) {
      end();
      if (CELL.lastIndex >= text.length) break;
    }
  }
  return rows;
}

/** A head as it is compared: no spaces, brackets, marks or 표준. */
const headKey = (text: string): string =>
  text
    .replace(/\([^)]*\)|\[[^\]]*\]|[\s*_]/g, '')
    .replace(/^(?:공통)?표준/, '')
    .toLowerCase();

/** The columns whose heads are read as a field of `kind`. */
function columnsOf(kind: DictionaryKind, row: WorkbookRow): ImportColumns {
  const heads = row.cells.map(headKey);
  const label = KIND_LABEL[kind];
  const columns: ImportColumns = {};
  const used = new Set<number>();
  // The label itself first, so that another head does not take its field.
  for (const own of [true, false]) {
    for (const [field, name, others] of FIELDS[kind]) {
      if (columns[field] !== undefined) continue;
      const names = own
        ? [headKey(name)]
        : [...others, ...(field === 'name' ? [label] : [])];
      const at = names
        .flatMap((one) => [one, `${label}${one}`])
        .map((one) =>
          heads.findIndex((head, k) => head === one && !used.has(k)),
        )
        .find((k) => k >= 0);
      if (at === undefined) continue;
      columns[field] = at;
      used.add(at);
    }
  }
  return columns;
}

/** The choice for `kind` in a sheet: the row with the most heads of it, or the first. */
export function choiceIn(
  sheets: readonly WorkbookSheet[],
  sheet: number,
  kind: DictionaryKind,
): ImportChoice {
  const rows = sheets[sheet]!.rows.slice(0, HEAD_ROWS);
  let best: ImportChoice = { sheet, head: rows[0]?.number ?? 1, columns: {} };
  let most = 0;
  for (const row of rows) {
    const columns = columnsOf(kind, row);
    const found = Object.keys(columns).length;
    if (columns.name !== undefined && found > most) {
      most = found;
      best = { sheet, head: row.number, columns };
    }
  }
  return best;
}

/** The choice with its row of heads at `head`. */
export function choiceAt(
  sheets: readonly WorkbookSheet[],
  { sheet }: ImportChoice,
  head: number,
  kind: DictionaryKind,
): ImportChoice {
  const row = sheets[sheet]!.rows.find(({ number }) => number === head);
  return {
    sheet,
    head,
    columns: row === undefined ? {} : columnsOf(kind, row),
  };
}

/** What each kind is read from, as the heads say: a sheet with 단어명, 도메인명 or 용어명, each once. */
export function guessChoices(sheets: readonly WorkbookSheet[]): ImportChoices {
  const taken = new Set<number>();
  const choices: ImportChoices = { word: null, domain: null, term: null };
  // Terms first: their sheet may name a domain too.
  for (const kind of ['term', 'word', 'domain'] as const) {
    const own = `${KIND_LABEL[kind]}명`;
    const find = (hidden: boolean) =>
      sheets.findIndex(
        ({ rows, hidden: is = false }, k) =>
          is === hidden &&
          !taken.has(k) &&
          rows
            .slice(0, HEAD_ROWS)
            .some(({ cells }) => cells.some((cell) => headKey(cell) === own)),
      );
    // One a person sees before one the file hides.
    const shown = find(false);
    const at = shown < 0 ? find(true) : shown;
    if (at < 0) continue;
    taken.add(at);
    choices[kind] = choiceIn(sheets, at, kind);
  }
  return choices;
}

/** Under what the core takes in one command (`copy.ts`: values and characters of text). */
const MOST_VALUES = 400_000;
const MOST_TEXT = 4_000_000;

/** Whether the rows are more than one edit holds, so that the file must be split. */
export function tooLarge({ command }: ImportPlan): boolean {
  let values = 0;
  let text = 0;
  const walk = (value: unknown) => {
    if (typeof value === 'string') text += value.length;
    if (typeof value !== 'object' || value === null) return;
    for (const [key, inside] of Object.entries(value)) {
      values += 1;
      if (!Array.isArray(value)) text += key.length;
      walk(inside);
    }
  };
  walk(command);
  return values > MOST_VALUES || text > MOST_TEXT;
}

export type ImportState = 'add' | 'update' | 'same' | 'skip' | 'error';

/** What comes of a row of the file. */
export interface ImportRow {
  kind: DictionaryKind;
  sheet: string;
  row: number;
  name: string;
  state: ImportState;
  /** Why an `error` is one. */
  message?: string;
}

export interface ImportPlan {
  rows: ImportRow[];
  counts: Record<ImportState, number>;
  /** One `batch`, or `null` with nothing to do. */
  command: Command | null;
}

type SubCommand = Extract<Command, { type: 'batch' }>['commands'][number];
type Item = Word | Term | Domain;
type Fields = Record<string, unknown>;

/** Why a row cannot be taken. */
class RowProblem extends Error {}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sorted = (value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))
    : value;

const YES = /^(?:y|yes|예|네|o|○|v|true|1|분류어)$/i;
const NO = /^(?:n|no|아니오|아니요|x|×|false|0|-)$/i;
/** `now()` or `CURRENT_TIMESTAMP`: the workbook has an expression without a mark. */
const EXPRESSION = /^(?:current_\w+|[a-z_]\w*\(.*\))$/i;
/** The types a length says something of; `DATE` with 8 is a `DATE`. */
const SIZED = new Set(['string', 'binary', 'decimal']);
const MAX_ID = 63;

/** `4,000`, `100 byte` and `20자` as the number. */
const sizeText = (text: string): string =>
  text
    .replace(/,(?=\d{3}(?:\D|$))/g, '')
    .replace(/\s*(?:bytes?|chars?|바이트|자리?)$/i, '');

/** The lines of a valid values cell; what opens a quote goes on to its end. */
function valueLines(text: string): string[] {
  const open =
    /^\s*(?:'(?:[^']|'')*|(?:'(?:[^']|'')*'|[^':\n][^:\n]*)\s*:\s*'(?:[^']|'')*)$/;
  const closed =
    /^\s*(?:'(?:[^']|'')*'\s*(?::.*)?|(?:'(?:[^']|'')*'|[^':\n][^:\n]*)\s*:\s*'(?:[^']|'')*'\s*)$/;
  const lines = text.split('\n');
  const out: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    let whole = lines[at]!;
    let end = at;
    while (open.test(whole) && end + 1 < lines.length) {
      end += 1;
      whole = `${whole}\n${lines[end]!}`;
    }
    // One never closed is a mark of its own (`'23년 이전`).
    if (end > at && !closed.test(whole)) whole = lines[at]!;
    else at = end;
    if (whole.trim() !== '') out.push(whole.trim());
  }
  return out;
}

/** A list in a cell: by `,`, `;` or line, one in double quotes whole. */
const listOf = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\s*"((?:[^"]|"")*)"\s*(?=[,;\n]|$)|[^,;\n]+/g)]
      .map(([whole, quoted]) =>
        quoted === undefined ? whole.trim() : quoted.replaceAll('""', '"'),
      )
      .filter((one) => one !== '' && one !== '-'),
  ),
];

/** Ids for new items, none twice. */
function idMaker(kind: DictionaryKind, items: readonly Item[]) {
  const taken = new Set(items.map(({ id }) => id));
  const next = new Map<string, number>();
  return (...from: (string | undefined)[]): string => {
    const base =
      from.map((text) => slugify(text ?? '')).find((slug) => slug !== '') ??
      kind;
    let id = base;
    let n = next.get(base) ?? 2;
    while (taken.has(id)) {
      const end = `_${n}`;
      id = `${base.slice(0, MAX_ID - end.length).replace(/_+$/, '')}${end}`;
      n += 1;
    }
    next.set(base, n);
    taken.add(id);
    return id;
  };
}

/** The items by name, and by id for one no name has. */
class Names<T extends { id: string; name: string }> {
  private readonly names = new Map<string, T[]>();
  private readonly ids = new Map<string, T>();
  constructor(items: readonly T[]) {
    items.forEach((item) => this.add(item));
  }
  add(item: T) {
    const list = this.names.get(item.name);
    if (list === undefined) this.names.set(item.name, [item]);
    else list.push(item);
    this.ids.set(item.id, item);
  }
  named = (name: string): readonly T[] => this.names.get(name) ?? [];
  /** The one item `text` names; none or several is the row's problem. */
  one(text: string, label: string): T {
    const found = this.named(text);
    if (found.length > 1) {
      throw new RowProblem(`같은 이름의 ${label}이(가) 둘 이상입니다: ${text}`);
    }
    const item = found[0] ?? this.ids.get(text);
    if (item === undefined) {
      throw new RowProblem(`사전에 없는 ${label}입니다: ${text}`);
    }
    return item;
  }
}

/**
 * What the rows of the file do to the dictionary (FR-03, FR-04): an item of a
 * new name is added, one of a name it has is changed when `overwrite`, and
 * one the file has not is left. A blank cell says nothing. A row with a
 * problem is left out, and the others are still taken.
 */
export function planImport(
  model: ReadonlyModel,
  sheets: readonly WorkbookSheet[],
  choices: ImportChoices,
  overwrite: boolean,
): ImportPlan {
  const rows: ImportRow[] = [];
  const commands: SubCommand[] = [];
  const words = wordsOf(model);
  const domains = domainsOf(model);
  const terms = termsOf(model);
  const wordNames = new Names<{ id: string; name: string }>(words);
  const domainNames = new Names<{ id: string; name: string }>(domains);
  const wordById = new Map(words.map((word) => [word.id, word]));
  const domainById = new Map(domains.map((domain) => [domain.id, domain]));
  const types = new Map<string, ReturnType<typeof domainType>>();
  const typeOf = (text: string) => {
    if (!types.has(text)) types.set(text, domainType(model, text));
    return types.get(text);
  };

  /** The fields of `now` (or of a new item) that the cells change. */
  function changes(
    kind: DictionaryKind,
    get: (field: ImportField) => string,
    now: Item | undefined,
  ): { set: Fields; unset: string[] } {
    const set: Fields = {};
    const unset: string[] = [];
    const old = (now ?? {}) as Partial<Word & Term & Domain>;
    for (const field of [
      'englishName',
      'abbreviation',
      'category',
      'definition',
    ] as const) {
      const text = get(field);
      if (text !== '' && text !== (old[field] ?? '').trim()) set[field] = text;
    }
    for (const field of ['synonyms', 'forbiddenWords'] as const) {
      const text = get(field);
      if (
        text === '' ||
        text === listText(old[field]) ||
        text === markedList(old[field])
      )
        continue;
      const list = listOf(text);
      if (list.length > 0 && !same(list, old[field])) set[field] = list;
    }
    if (kind === 'word') {
      const text = get('classifier');
      if (YES.test(text)) {
        if (old.classifier !== true) set.classifier = true;
      } else if (NO.test(text)) {
        if (old.classifier === true) unset.push('classifier');
      } else if (text !== '') {
        throw new RowProblem(`분류어는 Y나 N으로 적어 주세요: ${text}`);
      }
    }
    if (kind === 'term') termFields(get, old as Partial<Term>, set);
    if (kind === 'domain')
      domainFields(get, old as Partial<Domain>, set, unset);
    return { set, unset };
  }

  function termFields(
    get: (field: ImportField) => string,
    old: Partial<Term>,
    set: Fields,
  ) {
    const parts = (old.words ?? []).map((id) => wordById.get(id));
    const abbreviations = parts.map((word) => word?.abbreviation);
    // The workbook writes the name the words make where the term has none.
    const made =
      abbreviations.length > 0 && !abbreviations.includes(undefined)
        ? abbreviations.join('_')
        : '';
    const physicalName = get('physicalName');
    if (
      physicalName !== '' &&
      physicalName !== (old.physicalName?.trim() ?? made)
    ) {
      set.physicalName = physicalName;
    }
    const text = get('words');
    const had = (old.words ?? []).map((id, k) => parts[k]?.name ?? id);
    if (text !== '' && text !== markedWords(had).trim()) {
      const split = (by: RegExp) =>
        text
          .split(by)
          .flatMap((one) => (one.trim() === '' ? [] : [one.trim()]));
      // As the workbook writes them first: a word's name may have a `+`.
      const marked = [
        ...text.matchAll(/\s*"((?:[^"]|"")*)"\s*(?=\+|$)|[^+]+/g),
      ].map(([whole, quoted]) => quoted?.replaceAll('""', '"') ?? whole.trim());
      const known = (names: readonly string[]) =>
        names.every((name) => wordNames.named(name).length > 0);
      const names = text.includes('"')
        ? marked
        : ([split(/ \+ /), [text], split(/[+,;\n]/), split(/[\s_/]/)].find(
            known,
          ) ?? split(/[+,;\n]/));
      // Written by ids where a word is gone: as it was.
      if (!known(names) && text === had.join(' + ')) return;
      const ids = names.map((name) => wordNames.one(name, '단어').id);
      if (ids.length > 0 && !same(ids, old.words)) set.words = ids;
    }
    const domain = get('domain');
    if (
      domain !== '' &&
      domain !== '-' &&
      domain !== (domainById.get(old.domain ?? '')?.name ?? old.domain)
    ) {
      const { id } = domainNames.one(domain, '도메인');
      if (id !== old.domain) set.domain = id;
    }
  }

  function domainFields(
    get: (field: ImportField) => string,
    old: Partial<Domain>,
    set: Fields,
    unset: string[],
  ) {
    const size = (field: 'length' | 'scale') => sizeText(get(field));
    let [length, scale] = [size('length'), size('scale')];
    let name = get('type');
    if (name === '' && old.type && (length !== '' || scale !== '')) {
      // A size alone is one of the type it has.
      const { base, precision, scale: digits } = old.type;
      if (SIZED.has(base)) {
        name = base;
        if (length === '') length = String(old.type.length ?? precision ?? '');
        if (base !== 'decimal') scale = '';
        else if (scale === '') scale = String(digits ?? '');
      }
    }
    const sized =
      name !== '' && length !== '' && !name.includes('(')
        ? `${name}(${length}${/^0*$/.test(scale) ? '' : `,${scale}`})`
        : name;
    let base = old.type?.base;
    if (sized !== '' && !(old.type && sized === logicalTypeText(old.type))) {
      // A length written for a type that takes none, as `DATE` with 8.
      const plain = typeOf(name);
      const read =
        typeOf(sized) ??
        (plain && !SIZED.has(plain.type.base) ? plain : undefined);
      if (read === undefined) {
        throw new RowProblem(
          `타입을 읽지 못했습니다: ${sized}. 예: varchar(100), decimal(12,2)`,
        );
      }
      base = read.type.base;
      const changed = !same(read.type, old.type);
      if (changed) set.type = read.type;
      if (read.physicalTypes !== undefined) {
        if (!same(read.physicalTypes, old.physicalTypes)) {
          set.physicalTypes = read.physicalTypes;
        }
      } else if (changed && old.physicalTypes !== undefined) {
        // They win over the type in the DDL.
        unset.push('physicalTypes');
      }
    } else if (sized === '' && old.type === undefined) {
      throw new RowProblem('타입이 비었습니다');
    }
    const physical = linesOf(get('physicalTypes'));
    if (physical.length > 0) {
      const own = Object.fromEntries(
        physical.map((line) => {
          const found = /^([a-z][a-z0-9]*)\s*:\s*(\S.*)$/i.exec(line);
          if (found === null) {
            throw new RowProblem(
              `물리 타입은 "mysql: varchar(100)"처럼 적어 주세요: ${line}`,
            );
          }
          return [found[1]!.toLowerCase(), found[2]!];
        }),
      );
      const at = unset.indexOf('physicalTypes');
      // As the workbook had it with the old type: the new type's stands.
      if (!same(own, old.physicalTypes)) {
        set.physicalTypes = own;
        if (at >= 0) unset.splice(at, 1);
      } else if (set.type === undefined) delete set.physicalTypes;
    }
    const given = get('default');
    const was =
      typeof old.default === 'object'
        ? old.default.expression
        : String(old.default ?? '');
    if (
      given !== '' &&
      given !== was &&
      given !== markedDefault(old.default, base)
    ) {
      const read = readDefault(
        base,
        EXPRESSION.test(given) ? `=${given}` : given,
      );
      if ('error' in read) throw new RowProblem(read.error);
      set.default = read.value;
    }
    const lines = valueLines(get('validValues'));
    // Whole first: a value with a break in it is not one of its lines.
    const whole = markedValidValues(old.validValues, base)
      .replace(/\r\n?/g, '\n')
      .trim();
    if (
      lines.length > 0 &&
      get('validValues') !== whole &&
      lines.join('\n') !== validValuesText(old.validValues) &&
      lines.join('\n') !== markedValidValues(old.validValues, base)
    ) {
      const read = readValidValues(base, lines, old.validValues);
      if ('error' in read) throw new RowProblem(read.error);
      set.validValues = read.values;
    }
  }

  const read = (
    kind: DictionaryKind,
    items: readonly Item[],
    names: Names<{ id: string; name: string }>,
  ) => {
    const choice = choices[kind];
    if (choice === null || choice.columns.name === undefined) return;
    const { name: sheet, rows: lines } = sheets[choice.sheet]!;
    const newId = idMaker(kind, items);
    const byId = new Map(items.map((item) => [item.id, item]));
    const seen = new Map<string, number>();
    const fields = FIELDS[kind].map(([field]) => field);
    for (const { number, cells } of lines) {
      if (number <= choice.head) continue;
      const get = (field: ImportField): string => {
        const at = choice.columns[field];
        const text = at === undefined ? '' : (cells[at] ?? '').trim();
        // A dash says there is none; a classifier's says no.
        return text === '-' && field !== 'classifier' ? '' : text;
      };
      if (fields.every((field) => get(field) === '')) continue;
      const name = get('name');
      const say = (state: ImportState, message?: string) =>
        rows.push({
          kind,
          sheet,
          row: number,
          name,
          state,
          ...(message === undefined ? {} : { message }),
        });
      try {
        if (name === '') throw new RowProblem('이름이 비었습니다');
        const before = seen.get(name);
        if (before !== undefined) {
          throw new RowProblem(`${before}행에 같은 이름이 있습니다`);
        }
        seen.set(name, number);
        const having = names
          .named(name)
          .flatMap(({ id }) => byId.get(id) ?? []);
        if (having.length === 0) {
          const { set } = changes(kind, get, undefined);
          const { type, ...rest } = set;
          const id = newId(
            ...(kind === 'word'
              ? [get('abbreviation'), get('englishName')]
              : [get('physicalName')]),
            name,
          );
          commands.push({
            type: `${kind}.create`,
            id,
            name,
            ...(type === undefined ? {} : { dataType: type }),
            ...rest,
          } as SubCommand);
          names.add({ id, name });
          say('add');
          continue;
        }
        if (having.length > 1) {
          if (!overwrite) {
            say('skip');
            continue;
          }
          throw new RowProblem(
            '사전에 같은 이름이 둘 이상이라 어느 것을 고칠지 정할 수 없습니다',
          );
        }
        const [now] = having as [Item];
        const { set, unset } = changes(kind, get, now);
        if (Object.keys(set).length === 0 && unset.length === 0) say('same');
        else if (!overwrite) say('skip');
        else {
          commands.push({
            type: `${kind}.update`,
            id: now.id,
            ...(Object.keys(set).length === 0 ? {} : { set }),
            ...(unset.length === 0 ? {} : { unset }),
          } as SubCommand);
          say('update');
        }
      } catch (problem) {
        if (!(problem instanceof RowProblem)) throw problem;
        say('error', problem.message);
      }
    }
  };
  // Terms last: they name the words and the domains of the file.
  read('word', words, wordNames);
  read('domain', domains, domainNames);
  read('term', terms, new Names<{ id: string; name: string }>(terms));

  const counts: ImportPlan['counts'] = {
    add: 0,
    update: 0,
    same: 0,
    skip: 0,
    error: 0,
  };
  for (const { state } of rows) counts[state] += 1;
  return {
    rows,
    counts,
    command: commands.length === 0 ? null : { type: 'batch', commands },
  };
}
