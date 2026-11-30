/**
 * The synthetic schema of F07 (FR-14, appendix E): a deterministic stand-in
 * for a real schema of 363 tables, written as `pg_dump` or `mysqldump`
 * would. Two functions: `syntheticSchema` builds the dialect-neutral data
 * from a seed and a table count, `syntheticDdl` writes it in a dialect.
 * The only source of chance is `Prng` below (32-bit integer arithmetic).
 * The text is not committed; tests pin its SHA-256 instead.
 */

/** The seed of the schema the tests pin. */
export const SYNTHETIC_SEED = 20261201;

/** The table count of appendix E. */
export const SYNTHETIC_TABLES = 363;

export type SyntheticType =
  | { name: 'bigint' }
  | { name: 'integer' }
  | { name: 'varchar'; length: number }
  | { name: 'char' }
  | { name: 'numeric'; precision: 15 | 5; scale: 2 }
  | { name: 'date' }
  | { name: 'timestamp' }
  | { name: 'text' };

export type SyntheticDefault =
  | { kind: 'text'; value: string }
  | { kind: 'integer'; value: string }
  | { kind: 'decimal'; value: string }
  | { kind: 'now' };

export interface SyntheticColumn {
  name: string;
  type: SyntheticType;
  notNull: boolean;
  /** Only on a primary key of one `bigint` column. */
  autoIncrement: boolean;
  default?: SyntheticDefault;
  /** Korean. */
  comment: string;
}

export interface SyntheticKey {
  name: string;
  columns: string[];
}

export type SyntheticAction = 'CASCADE' | 'RESTRICT' | 'SET NULL' | 'NO ACTION';

export interface SyntheticForeignKey {
  name: string;
  columns: string[];
  /** The index of the parent table in `SyntheticSchema.tables`. */
  parent: number;
  /** The parent's primary key, in its order. */
  parentColumns: string[];
  onDelete?: SyntheticAction;
  onUpdate?: 'CASCADE';
}

export interface SyntheticTable {
  /** Only in the variant of two schemas. */
  schema?: 'app' | 'ref';
  name: string;
  /** Korean. */
  comment: string;
  columns: SyntheticColumn[];
  primaryKey: SyntheticKey;
  uniques: SyntheticKey[];
  indexes: SyntheticKey[];
  foreignKeys: SyntheticForeignKey[];
}

export interface SyntheticSchema {
  seed: number;
  schemas: 1 | 2;
  tables: SyntheticTable[];
}

/** mulberry32: a 32-bit state, integer arithmetic only. */
class Prng {
  private state: number;

  constructor(seed: number) {
    this.state = seed | 0;
  }

  /** The next unsigned 32-bit integer. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** An integer in `[0, n)`. */
  below(n: number): number {
    return this.next() % n;
  }

  /** An integer in `[low, high]`. */
  between(low: number, high: number): number {
    return low + this.below(high - low + 1);
  }

  /** True `perMille` times in a thousand. */
  chance(perMille: number): boolean {
    return this.below(1000) < perMille;
  }

  item<T>(list: readonly T[]): T {
    return list[this.below(list.length)]!;
  }

  /** One of the values, by integer weights. */
  weighted<T>(choices: readonly (readonly [T, number])[]): T {
    let total = 0;
    for (const [, weight] of choices) total += weight;
    let at = this.below(total);
    for (const [value, weight] of choices) {
      if (at < weight) return value;
      at -= weight;
    }
    return choices[choices.length - 1]![0];
  }
}

/**
 * The business prefixes (first tokens) and their weights in a thousand.
 * The first is the large one; `RARE` gets a fixed two tables. The last
 * three and `RARE` go to the schema `ref` in the variant of two schemas.
 */
const PREFIXES: readonly (readonly [string, number])[] = [
  ['ord', 200],
  ['cust', 120],
  ['prod', 110],
  ['inv', 90],
  ['pay', 80],
  ['ship', 70],
  ['hr', 70],
  ['acct', 70],
  ['mkt', 60],
  ['sys', 50],
  ['cs', 40],
  ['stat', 40],
];
const RARE = 'audit';
const REF_PREFIXES = new Set(['sys', 'cs', 'stat', RARE]);

const NOUNS: readonly string[] = [
  'base',
  'item',
  'hist',
  'addr',
  'grade',
  'code',
  'log',
  'line',
  'det',
  'map',
  'plan',
  'rule',
  'cat',
  'type',
  'stat',
  'note',
  'file',
  'req',
  'resp',
  'batch',
  'price',
  'stock',
  'box',
  'unit',
  'team',
  'role',
  'perm',
  'msg',
  'evt',
  'task',
  'cfg',
  'tag',
  'link',
  'rate',
  'fee',
  'tax',
  'slot',
  'zone',
  'site',
  'dept',
];

const KOREAN: Readonly<Record<string, string>> = {
  ord: '주문',
  cust: '고객',
  prod: '상품',
  inv: '재고',
  pay: '결제',
  ship: '배송',
  hr: '인사',
  acct: '회계',
  mkt: '마케팅',
  sys: '시스템',
  cs: '상담',
  stat: '통계',
  audit: '감사',
  base: '기본',
  item: '항목',
  hist: '이력',
  addr: '주소',
  grade: '등급',
  code: '코드',
  log: '기록',
  line: '줄',
  det: '상세',
  map: '매핑',
  plan: '계획',
  rule: '규칙',
  cat: '분류',
  type: '유형',
  note: '메모',
  file: '파일',
  req: '요청',
  resp: '응답',
  batch: '일괄',
  price: '가격',
  stock: '수량',
  box: '상자',
  unit: '단위',
  team: '팀',
  role: '역할',
  perm: '권한',
  msg: '메시지',
  evt: '행사',
  task: '작업',
  cfg: '설정',
  tag: '태그',
  link: '연결',
  rate: '요율',
  fee: '수수료',
  tax: '세금',
  slot: '구간',
  zone: '지역',
  site: '사이트',
  dept: '부서',
};

/** Words of plain columns and their Korean. */
const WORDS: readonly (readonly [string, string])[] = [
  ['reg', '등록'],
  ['upd', '수정'],
  ['use', '사용'],
  ['del', '삭제'],
  ['disp', '표시'],
  ['sort', '정렬'],
  ['memo', '메모'],
  ['title', '제목'],
  ['email', '이메일'],
  ['phone', '전화'],
  ['zip', '우편'],
  ['city', '도시'],
  ['price', '가격'],
  ['qty', '수량'],
  ['total', '합계'],
  ['tax', '세금'],
  ['disc', '할인'],
  ['point', '포인트'],
  ['score', '점수'],
  ['level', '단계'],
  ['start', '시작'],
  ['finish', '종료'],
  ['open', '개시'],
  ['close', '마감'],
  ['apply', '신청'],
  ['confirm', '확정'],
  ['cancel', '취소'],
  ['send', '발송'],
  ['recv', '수신'],
  ['buy', '구매'],
  ['sell', '판매'],
  ['grp', '그룹'],
  ['mgr', '관리자'],
  ['note', '비고'],
  ['stat', '상태'],
  ['kind', '종류'],
];

/** The plain column types, the suffix of their names, its Korean, and the weight. */
const PLAIN: readonly (readonly [SyntheticType, string, string, number])[] = [
  [{ name: 'varchar', length: 100 }, 'nm', '명', 140],
  [{ name: 'varchar', length: 20 }, 'cd', '코드', 110],
  [{ name: 'varchar', length: 200 }, 'txt', '글', 60],
  [{ name: 'varchar', length: 500 }, 'desc', '설명', 30],
  [{ name: 'integer' }, 'cnt', '수', 120],
  [{ name: 'bigint' }, 'no', '번호', 50],
  [{ name: 'char' }, 'yn', '여부', 100],
  [{ name: 'numeric', precision: 15, scale: 2 }, 'amt', '금액', 100],
  [{ name: 'numeric', precision: 5, scale: 2 }, 'rt', '율', 50],
  [{ name: 'date' }, 'dt', '일자', 80],
  [{ name: 'timestamp' }, 'dtm', '일시', 100],
  [{ name: 'text' }, 'cn', '내용', 60],
];

/** Words of role names, so that a foreign key column differs from its parent's. */
const ROLES: readonly (readonly [string, string])[] = [
  ['src', '출발'],
  ['dst', '도착'],
  ['prev', '이전'],
  ['next', '다음'],
  ['own', '소유'],
  ['chg', '변경'],
  ['main', '대표'],
  ['sub', '보조'],
];

/** How deep identifying children go: a parent's primary key of this many columns has none. */
const MAX_KEY_COLUMNS = 4;

/** `count` prefixes as the weights share them, `RARE` twice, in an order `rng` picks. */
function prefixes(rng: Prng, count: number): string[] {
  const rare = Math.min(2, count);
  const rest = count - rare;
  const list: string[] = [];
  for (const [prefix, weight] of PREFIXES) {
    const n = Math.floor((rest * weight) / 1000);
    for (let i = 0; i < n; i += 1) list.push(prefix);
  }
  while (list.length < rest) list.push(PREFIXES[0]![0]);
  for (let i = 0; i < rare; i += 1) list.push(RARE);
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = rng.below(i + 1);
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** A new name of the prefix and one to three nouns. */
function tableName(rng: Prng, prefix: string, used: Set<string>): string[] {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const nouns = rng.weighted([
      [1, 45],
      [2, 40],
      [3, 15],
    ] as const);
    const tokens = [prefix];
    for (let i = 0; i < nouns; i += 1) tokens.push(rng.item(NOUNS));
    if (!used.has(tokens.join('_'))) return tokens;
  }
  const tokens = [prefix, rng.item(NOUNS)];
  for (let n = 2; ; n += 1) {
    const numbered = [prefix, `${tokens[1]}${n}`];
    if (!used.has(numbered.join('_'))) return numbered;
  }
}

/** `text`, or `text <n>` with the first `n` from 2 that is not in `used`. */
function unique(text: string, used: Set<string>, join = ' '): string {
  let out = text;
  for (let n = 2; used.has(out); n += 1) out = `${text}${join}${n}`;
  used.add(out);
  return out;
}

/** The plain column of a type, with a default and NOT NULL as `rng` picks. */
function plainColumn(
  rng: Prng,
  names: Set<string>,
  comments: Set<string>,
): SyntheticColumn {
  const [type, suffix, suffixKorean] = rng.weighted(
    PLAIN.map(([t, s, k, w]) => [[t, s, k] as const, w] as const),
  );
  const [word, wordKorean] = rng.item(WORDS);
  let name = `${word}_${suffix}`;
  for (let n = 2; names.has(name); n += 1) name = `${word}${n}_${suffix}`;
  names.add(name);
  const comment = unique(`${wordKorean}${suffixKorean}`, comments);
  let fallback: SyntheticDefault | undefined;
  switch (type.name) {
    case 'char':
      if (rng.chance(500))
        fallback = { kind: 'text', value: rng.item(['Y', 'N']) };
      break;
    case 'varchar':
      if (rng.chance(50)) fallback = { kind: 'text', value: 'NEW' };
      break;
    case 'integer':
      if (rng.chance(300)) fallback = { kind: 'integer', value: '0' };
      break;
    case 'numeric':
      if (rng.chance(250)) {
        fallback = {
          kind: 'decimal',
          value: type.precision === 5 ? '1.50' : '0.00',
        };
      }
      break;
    case 'timestamp':
      if (rng.chance(400)) fallback = { kind: 'now' };
      break;
    default:
      break;
  }
  const notNull = rng.chance(fallback ? 700 : 400);
  return {
    name,
    type,
    notNull,
    autoIncrement: false,
    ...(fallback ? { default: fallback } : {}),
    comment,
  };
}

/** The referential actions of a non-identifying foreign key. */
function actions(
  rng: Prng,
  nullable: boolean,
): Pick<SyntheticForeignKey, 'onDelete' | 'onUpdate'> {
  const onDelete = rng.weighted<SyntheticAction | undefined>([
    [undefined, 500],
    ['CASCADE', 120],
    ['RESTRICT', 120],
    ['SET NULL', 120],
    ['NO ACTION', 140],
  ]);
  const onUpdate = rng.chance(100) ? ('CASCADE' as const) : undefined;
  return {
    ...(onDelete && (onDelete !== 'SET NULL' || nullable) ? { onDelete } : {}),
    ...(onUpdate ? { onUpdate } : {}),
  };
}

/** Whether `columns` may be an index or a unique key: no text, no long varchar. */
function indexable(column: SyntheticColumn): boolean {
  const { type } = column;
  return (
    type.name !== 'text' && !(type.name === 'varchar' && type.length > 200)
  );
}

/**
 * The schema of `seed` and `count` tables (appendix E). `schemas: 2` puts
 * the tables of four prefixes in the schema `ref` and the rest in `app`,
 * and gives the first four tables of `ref` the names of the first four of
 * `app`; everything else is the same as with one schema. Same arguments,
 * same schema.
 */
export function syntheticSchema(
  seed: number,
  count: number = SYNTHETIC_TABLES,
  schemas: 1 | 2 = 1,
): SyntheticSchema {
  const rng = new Prng(seed);
  const order = prefixes(rng, count);
  const usedNames = new Set<string>();
  const usedComments = new Set<string>();
  const drafts: SyntheticTable[] = [];

  for (let i = 0; i < count; i += 1) {
    const prefix = order[i]!;
    const tokens = tableName(rng, prefix, usedNames);
    const name = tokens.join('_');
    usedNames.add(name);
    const comment = unique(
      tokens.map((t) => KOREAN[t] ?? t).join(' '),
      usedComments,
    );
    const names = new Set<string>();
    const comments = new Set<string>();
    const columns: SyntheticColumn[] = [];
    const foreignKeys: SyntheticForeignKey[] = [];
    const add = (column: SyntheticColumn): void => {
      names.add(column.name);
      comments.add(column.comment);
      columns.push(column);
    };

    // An identifying child: the parent's primary key and a number of its own.
    const parents = drafts.filter(
      (d) => d.primaryKey.columns.length < MAX_KEY_COLUMNS,
    );
    const identifying = parents.length > 0 && rng.chance(180);
    const primaryKey: string[] = [];
    if (identifying) {
      const parentIndex = drafts.indexOf(rng.item(parents));
      const parent = drafts[parentIndex]!;
      for (const key of parent.primaryKey.columns) {
        const from = parent.columns.find((c) => c.name === key)!;
        add({ ...from, autoIncrement: false, notNull: true });
        primaryKey.push(key);
      }
      add({
        name: `${name}_sn`,
        type: { name: 'integer' },
        notNull: true,
        autoIncrement: false,
        comment: `${comment} 순번`,
      });
      primaryKey.push(`${name}_sn`);
      foreignKeys.push({
        name: '',
        columns: [...parent.primaryKey.columns],
        parent: parentIndex,
        parentColumns: [...parent.primaryKey.columns],
        ...(rng.chance(500) ? { onDelete: 'CASCADE' as const } : {}),
      });
    } else {
      const kind = rng.weighted([
        ['auto', 650],
        ['bigint', 200],
        ['code', 150],
      ] as const);
      const code = kind === 'code';
      add({
        name: `${name}_${code ? 'cd' : 'id'}`,
        type: code ? { name: 'varchar', length: 20 } : { name: 'bigint' },
        notNull: true,
        autoIncrement: kind === 'auto',
        comment: `${comment} ${code ? '코드' : '번호'}`,
      });
      primaryKey.push(columns[0]!.name);
    }

    // Non-identifying foreign keys to earlier tables.
    const references =
      i === 0
        ? 0
        : rng.weighted([
            [0, 250],
            [1, 400],
            [2, 250],
            [3, 100],
          ] as const);
    for (let r = 0; r < references; r += 1) {
      const parentIndex = rng.below(i);
      const parent = drafts[parentIndex]!;
      const nullable =
        parent.primaryKey.columns.length === 1 && rng.chance(500);
      const childColumns: string[] = [];
      for (const key of parent.primaryKey.columns) {
        const from = parent.columns.find((c) => c.name === key)!;
        let column: SyntheticColumn;
        if (!names.has(key) && rng.chance(700)) {
          column = { ...from, autoIncrement: false, notNull: !nullable };
          delete column.default;
        } else {
          const [role, roleKorean] = rng.item(ROLES);
          let roleName = `${role}_${key}`;
          for (let n = 2; names.has(roleName); n += 1)
            roleName = `${role}${n}_${key}`;
          column = {
            name: roleName,
            type: from.type,
            notNull: !nullable,
            autoIncrement: false,
            comment: unique(`${roleKorean} ${from.comment}`, comments),
          };
        }
        add(column);
        childColumns.push(column.name);
      }
      foreignKeys.push({
        name: '',
        columns: childColumns,
        parent: parentIndex,
        parentColumns: [...parent.primaryKey.columns],
        ...actions(rng, nullable),
      });
    }

    // A self reference.
    if (!identifying && rng.chance(40)) {
      const key = columns[0]!;
      const upper: SyntheticColumn = {
        name: `upper_${key.name}`,
        type: key.type,
        notNull: false,
        autoIncrement: false,
        comment: unique(`상위 ${key.comment}`, comments),
      };
      add(upper);
      foreignKeys.push({
        name: '',
        columns: [upper.name],
        parent: i,
        parentColumns: [key.name],
        ...(rng.chance(500) ? { onDelete: 'SET NULL' as const } : {}),
      });
    }

    // Plain columns up to the size `rng` picks.
    const size = rng.weighted([
      ['wide', 40],
      ['middle', 70],
      ['narrow', 890],
    ] as const);
    const target =
      size === 'wide'
        ? rng.between(25, 38)
        : size === 'middle'
          ? rng.between(16, 24)
          : rng.between(4, 15);
    const plain: SyntheticColumn[] = [];
    while (columns.length < Math.max(target, primaryKey.length + 1)) {
      const column = plainColumn(rng, names, comments);
      add(column);
      plain.push(column);
    }

    // Unique keys and indexes on plain columns.
    const candidates = plain.filter(indexable);
    const taken = new Set<string>();
    const keyOf = (list: string[]): string | undefined => {
      const id = [...list].sort().join(',');
      if (taken.has(id)) return undefined;
      taken.add(id);
      return id;
    };
    const uniques: SyntheticKey[] = [];
    const indexes: SyntheticKey[] = [];
    const pickColumns = (two: boolean): string[] | undefined => {
      if (candidates.length < (two ? 2 : 1)) return undefined;
      const first = rng.item(candidates).name;
      if (!two) return [first];
      const second = rng.item(candidates).name;
      return second === first ? undefined : [first, second];
    };
    if (rng.chance(130)) {
      const list = pickColumns(rng.chance(200));
      if (list && keyOf(list)) uniques.push({ name: '', columns: list });
    }
    for (const [perMille, two] of [
      [320, false],
      [120, true],
    ] as const) {
      if (!rng.chance(perMille)) continue;
      const list = pickColumns(two);
      if (list && keyOf(list)) indexes.push({ name: '', columns: list });
    }

    drafts.push({
      name,
      comment,
      columns,
      primaryKey: { name: '', columns: primaryKey },
      uniques,
      indexes,
      foreignKeys,
    });
  }

  if (schemas === 2) {
    const app = drafts.filter((_, i) => !REF_PREFIXES.has(order[i]!));
    const ref = drafts.filter((_, i) => REF_PREFIXES.has(order[i]!));
    for (const d of app) d.schema = 'app';
    for (const d of ref) d.schema = 'ref';
    for (
      let pair = 0;
      pair < 4 && pair < app.length && pair < ref.length;
      pair += 1
    ) {
      ref[pair]!.name = app[pair]!.name;
    }
  }

  const tables = drafts.map((table): SyntheticTable => {
    const t = table.name;
    return {
      ...table,
      primaryKey: { ...table.primaryKey, name: `${t}_pkey` },
      uniques: table.uniques.map((k, n) => ({ ...k, name: `${t}_uk${n + 1}` })),
      indexes: table.indexes.map((k, n) => ({ ...k, name: `${t}_ix${n + 1}` })),
      foreignKeys: table.foreignKeys.map((k, n) => ({
        ...k,
        name: `${t}_fk${n + 1}`,
      })),
    };
  });
  return { seed, schemas, tables };
}

/** The sequence `pg_dump` names for an auto-increment column. */
export function sequenceName(
  table: SyntheticTable,
  column: SyntheticColumn,
): string {
  return `${table.name}_${column.name}_seq`;
}

const pgTypes = (type: SyntheticType): string => {
  switch (type.name) {
    case 'varchar':
      return `character varying(${type.length})`;
    case 'char':
      return 'character(1)';
    case 'numeric':
      return `numeric(${type.precision},${type.scale})`;
    case 'timestamp':
      return 'timestamp without time zone';
    default:
      return type.name;
  }
};

const mysqlTypes = (type: SyntheticType): string => {
  switch (type.name) {
    case 'integer':
      return 'int';
    case 'varchar':
      return `varchar(${type.length})`;
    case 'char':
      return 'char(1)';
    case 'numeric':
      return `decimal(${type.precision},${type.scale})`;
    case 'timestamp':
      return 'datetime';
    default:
      return type.name;
  }
};

function pgDefault(value: SyntheticDefault, type: SyntheticType): string {
  switch (value.kind) {
    case 'text':
      return `'${value.value}'::${type.name === 'char' ? 'bpchar' : 'character varying'}`;
    case 'now':
      return 'CURRENT_TIMESTAMP';
    default:
      return value.value;
  }
}

function mysqlDefault(value: SyntheticDefault): string {
  return value.kind === 'now' ? 'CURRENT_TIMESTAMP' : `'${value.value}'`;
}

function actionText(
  key: SyntheticForeignKey,
  order: 'update-first' | 'delete-first',
): string {
  const update = key.onUpdate ? ` ON UPDATE ${key.onUpdate}` : '';
  const remove = key.onDelete ? ` ON DELETE ${key.onDelete}` : '';
  return order === 'update-first' ? update + remove : remove + update;
}

function postgresql(schema: SyntheticSchema): string[] {
  const two = schema.schemas === 2;
  const q = (table: SyntheticTable, name = table.name): string =>
    two ? `${table.schema}.${name}` : name;
  const out = [
    '--',
    '-- PostgreSQL database dump',
    '--',
    '',
    `-- Synthetic schema of ${schema.tables.length} tables, seed ${schema.seed}`,
    '',
    "SET client_encoding = 'UTF8';",
  ];
  if (two) {
    out.push(
      "SELECT pg_catalog.set_config('search_path', '', false);",
      '',
      'CREATE SCHEMA app;',
      '',
      'CREATE SCHEMA ref;',
    );
  }
  out.push('');
  for (const table of schema.tables) {
    out.push(`CREATE TABLE ${q(table)} (`);
    table.columns.forEach((column, n) => {
      const fallback = column.default
        ? ` DEFAULT ${pgDefault(column.default, column.type)}`
        : '';
      const notNull = column.notNull ? ' NOT NULL' : '';
      const comma = n < table.columns.length - 1 ? ',' : '';
      out.push(
        `    ${column.name} ${pgTypes(column.type)}${fallback}${notNull}${comma}`,
      );
    });
    out.push(');', '');
    out.push(`COMMENT ON TABLE ${q(table)} IS '${table.comment}';`, '');
    for (const column of table.columns) {
      out.push(
        `COMMENT ON COLUMN ${q(table)}.${column.name} IS '${column.comment}';`,
        '',
      );
    }
    for (const column of table.columns) {
      if (!column.autoIncrement) continue;
      const sequence = q(table, sequenceName(table, column));
      out.push(
        `CREATE SEQUENCE ${sequence}`,
        '    START WITH 1',
        '    INCREMENT BY 1',
        '    NO MINVALUE',
        '    NO MAXVALUE',
        '    CACHE 1;',
        '',
        `ALTER SEQUENCE ${sequence} OWNED BY ${q(table)}.${column.name};`,
        '',
      );
    }
  }
  for (const table of schema.tables) {
    for (const column of table.columns) {
      if (!column.autoIncrement) continue;
      const sequence = q(table, sequenceName(table, column));
      out.push(
        `ALTER TABLE ONLY ${q(table)} ALTER COLUMN ${column.name} SET DEFAULT nextval('${sequence}'::regclass);`,
        '',
      );
    }
  }
  const constraint = (table: SyntheticTable, text: string): void => {
    out.push(`ALTER TABLE ONLY ${q(table)}`, `    ADD CONSTRAINT ${text};`, '');
  };
  for (const table of schema.tables) {
    const { primaryKey } = table;
    constraint(
      table,
      `${primaryKey.name} PRIMARY KEY (${primaryKey.columns.join(', ')})`,
    );
    for (const key of table.uniques) {
      constraint(table, `${key.name} UNIQUE (${key.columns.join(', ')})`);
    }
  }
  for (const table of schema.tables) {
    for (const key of table.indexes) {
      out.push(
        `CREATE INDEX ${key.name} ON ${q(table)} USING btree (${key.columns.join(', ')});`,
        '',
      );
    }
  }
  for (const table of schema.tables) {
    for (const key of table.foreignKeys) {
      const parent = schema.tables[key.parent]!;
      constraint(
        table,
        `${key.name} FOREIGN KEY (${key.columns.join(', ')}) REFERENCES ${q(parent)}(${key.parentColumns.join(', ')})${actionText(key, 'update-first')}`,
      );
    }
  }
  out.push('--', '-- PostgreSQL database dump complete', '--');
  return out;
}

function mysql(schema: SyntheticSchema): string[] {
  const two = schema.schemas === 2;
  const tick = (name: string): string => `\`${name}\``;
  const q = (table: SyntheticTable): string =>
    two ? `${tick(table.schema!)}.${tick(table.name)}` : tick(table.name);
  const list = (columns: string[]): string => columns.map(tick).join(',');
  const out = [
    '-- MySQL dump 10.13  Distrib 8.4.13',
    '--',
    `-- Synthetic schema of ${schema.tables.length} tables, seed ${schema.seed}`,
    '-- ------------------------------------------------------',
    '',
    '/*!40101 SET NAMES utf8mb4 */;',
    '/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;',
    '',
  ];
  for (const table of schema.tables) {
    out.push(
      '--',
      `-- Table structure for table ${tick(table.name)}`,
      '--',
      '',
      `DROP TABLE IF EXISTS ${q(table)};`,
      `CREATE TABLE ${q(table)} (`,
    );
    const lines: string[] = [];
    for (const column of table.columns) {
      const nullText = column.notNull
        ? ' NOT NULL'
        : column.default
          ? ''
          : ' DEFAULT NULL';
      const auto = column.autoIncrement ? ' AUTO_INCREMENT' : '';
      const fallback = column.default
        ? ` DEFAULT ${mysqlDefault(column.default)}`
        : '';
      lines.push(
        `  ${tick(column.name)} ${mysqlTypes(column.type)}${nullText}${auto}${fallback} COMMENT '${column.comment}'`,
      );
    }
    lines.push(`  PRIMARY KEY (${list(table.primaryKey.columns)})`);
    for (const key of table.uniques) {
      lines.push(`  UNIQUE KEY ${tick(key.name)} (${list(key.columns)})`);
    }
    for (const key of table.indexes) {
      lines.push(`  KEY ${tick(key.name)} (${list(key.columns)})`);
    }
    for (const key of table.foreignKeys) {
      lines.push(`  KEY ${tick(key.name)} (${list(key.columns)})`);
    }
    for (const key of table.foreignKeys) {
      const parent = schema.tables[key.parent]!;
      lines.push(
        `  CONSTRAINT ${tick(key.name)} FOREIGN KEY (${list(key.columns)}) REFERENCES ${q(parent)} (${list(key.parentColumns)})${actionText(key, 'delete-first')}`,
      );
    }
    out.push(
      lines.join(',\n'),
      `) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='${table.comment}';`,
      '',
    );
  }
  out.push(
    '/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;',
    '',
    '-- Dump completed',
  );
  return out;
}

/**
 * `schema` as `pg_dump --schema-only` (`postgresql`) or `mysqldump
 * --no-data` (`mysql`) would write it (appendix E): LF line ends and one
 * line feed at the end.
 */
export function syntheticDdl(
  schema: SyntheticSchema,
  dialect: 'postgresql' | 'mysql',
): string {
  const lines = dialect === 'postgresql' ? postgresql(schema) : mysql(schema);
  return `${lines.join('\n')}\n`;
}
