import {
  createEditor,
  createMemoryFileSystem,
  docsTemplate,
  exportDocs,
  loadModel,
  type ReadonlyModel,
} from '@erdmaker/core';
import { beforeAll, describe, expect, test } from 'vitest';
import { example } from '../testing/app';
import { domainsOf, termsOf, wordsOf } from './dictionary';
import {
  csvRows,
  guessChoices,
  planImport,
  readSheets,
  type ImportPlan,
} from './dictionary-import';

/** `docs/specs/dictionary-import.md`. */

let shop: ReadonlyModel;
let empty: ReadonlyModel;
const load = async (files: Record<string, string>) =>
  (await loadModel(createMemoryFileSystem(files), '')).model;

beforeAll(async () => {
  shop = await load(example());
  empty = await load({
    'model.yaml': 'formatVersion: "0.1"\nid: empty\nname: 빈 모델\n',
  });
});

const utf8 = (text: string) => new TextEncoder().encode(text);

function sheetsOf(bytes: Uint8Array, name = 'a.csv') {
  const read = readSheets(name, bytes);
  if ('error' in read) throw new Error(read.error);
  return read.sheets;
}

function plan(
  model: ReadonlyModel,
  source: string | Uint8Array,
  overwrite = false,
): ImportPlan {
  const sheets = sheetsOf(typeof source === 'string' ? utf8(source) : source);
  return planImport(model, sheets, guessChoices(sheets), overwrite);
}

function applied(model: ReadonlyModel, { command }: ImportPlan): ReadonlyModel {
  const result = createEditor(model).execute(command!);
  if (!result.ok) throw new Error(result.message);
  return result.model;
}

const workbook = (model: ReadonlyModel) =>
  exportDocs(model, { template: docsTemplate('dictionary'), readBack: true })
    .bytes!;

describe('파일 읽기 (FR-01)', () => {
  test('CSV: quotes, breaks in cells, blank lines, other separators', () => {
    expect(csvRows('a,b\r\n"x, ""y""","1\r\n2"\r\n\r\n,z')).toEqual([
      { number: 1, cells: ['a', 'b'] },
      { number: 2, cells: ['x, "y"', '1\n2'] },
      { number: 4, cells: ['', 'z'] },
    ]);
    expect(csvRows('a\tb\n1\t"2,3"\n')[1]!.cells).toEqual(['1', '2,3']);
    expect(csvRows('a;b\n1;2')[1]!.cells).toEqual(['1', '2']);
    expect(csvRows('a,\n"열린,1')).toHaveLength(2);
    expect(csvRows('')).toEqual([]);
  });

  test('CP949, as Excel saves CSV in Korea, and UTF-16', () => {
    // 단어명,약어 / 고객,CUST
    const cp949 = new Uint8Array([
      0xb4, 0xdc, 0xbe, 0xee, 0xb8, 0xed, 0x2c, 0xbe, 0xe0, 0xbe, 0xee, 0x0a,
      0xb0, 0xed, 0xb0, 0xb4, 0x2c, 0x43,
    ]);
    expect(readSheets('a.csv', cp949)).toEqual({
      sheets: [
        {
          name: 'a.csv',
          rows: [
            { number: 1, cells: ['단어명', '약어'] },
            { number: 2, cells: ['고객', 'C'] },
          ],
        },
      ],
      encoding: 'CP949',
    });
    const text = '\ufeff단어명\t약어';
    const utf16 = new Uint8Array(text.length * 2);
    [...text].forEach((char, k) => {
      utf16[2 * k] = char.charCodeAt(0) & 0xff;
      utf16[2 * k + 1] = char.charCodeAt(0) >> 8;
    });
    expect(sheetsOf(utf16)[0]!.rows[0]!.cells).toEqual(['단어명', '약어']);
    expect(sheetsOf(utf8('\ufeff단어명'))[0]!.rows[0]!.cells).toEqual([
      '단어명',
    ]);
  });

  test('what cannot be read says so', () => {
    expect(
      readSheets('a.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])),
    ).toMatchObject({ error: expect.stringContaining('.xlsx로 저장') });
    expect(
      readSheets('a.xlsx', new Uint8Array([0x50, 0x4b, 3, 4])),
    ).toHaveProperty('error');
    expect(readSheets('a.png', new Uint8Array([0x89, 0, 0xff]))).toHaveProperty(
      'error',
    );
  });
});

describe('왕복 (AC-1)', () => {
  test('the dictionary received and given back changes nothing', () => {
    const { counts, command } = plan(shop, workbook(shop), true);
    expect(command).toBeNull();
    expect(counts).toEqual({ add: 0, update: 0, same: 17, skip: 0, error: 0 });
  });

  test('in an empty model it makes the same dictionary, but for the ids', () => {
    const made = applied(empty, plan(empty, workbook(shop)));
    const names = (model: ReadonlyModel) => {
      const word = new Map(wordsOf(model).map(({ id, name }) => [id, name]));
      const domain = new Map(
        domainsOf(model).map(({ id, name }) => [id, name]),
      );
      return {
        words: wordsOf(model).map((one) => ({ ...one, id: '' })),
        domains: domainsOf(model).map((one) => ({ ...one, id: '' })),
        terms: termsOf(model).map((one) => ({
          ...one,
          id: '',
          words: one.words?.map((id) => word.get(id)),
          domain: domain.get(one.domain ?? ''),
        })),
      };
    };
    expect(names(made)).toEqual(names(shop));
  });

  test('a blank form is read as nothing', () => {
    const { rows, command } = plan(empty, workbook(empty));
    expect({ rows, command }).toEqual({ rows: [], command: null });
  });
});

describe('겹치는 것과 오류 (FR-03, FR-04)', () => {
  const WORDS = '단어명,약어,영문명\n고객,CSTM,\n상품,PRD,product\n';

  test('the same name is skipped, or changed as the file has it; a blank cell clears nothing', () => {
    const skipped = plan(shop, WORDS);
    expect(skipped.counts).toMatchObject({ add: 1, skip: 1, update: 0 });
    const after = applied(shop, plan(shop, WORDS, true));
    expect(wordsOf(after)[0]).toMatchObject({
      id: 'cust',
      abbreviation: 'CSTM',
      englishName: 'customer',
      synonyms: ['손님'],
    });
    expect(wordsOf(after).at(-1)).toEqual({
      id: 'prd',
      name: '상품',
      englishName: 'product',
      abbreviation: 'PRD',
    });
    expect(wordsOf(after)).toHaveLength(wordsOf(shop).length + 1);
  });

  test('a row with a problem is left out by its number, the others taken', () => {
    const { rows, counts, command } = plan(
      shop,
      '표준용어명,구성단어,도메인명,약어\n' +
        '고객일시,고객+일시,일시,CUST_DTM\n' +
        '상품번호,상품+번호,번호,PRD_NO\n' +
        '주문코드,,없는것,ORD_CD\n' +
        ',고객,,\n' +
        '고객일시,,,X\n',
    );
    expect(counts).toMatchObject({ add: 1, error: 4 });
    expect(
      rows
        .filter(({ state }) => state === 'error')
        .map((r) => [r.row, r.message]),
    ).toEqual([
      [3, '사전에 없는 단어입니다: 상품'],
      [4, '사전에 없는 도메인입니다: 없는것'],
      [5, '이름이 비었습니다'],
      [6, '2행에 같은 이름이 있습니다'],
    ]);
    expect(command).toEqual({
      type: 'batch',
      commands: [
        {
          type: 'term.create',
          id: 'cust_dtm',
          name: '고객일시',
          physicalName: 'CUST_DTM',
          words: ['cust', 'dtm'],
          domain: 'datetime',
        },
      ],
    });
  });

  test('a domain: type and length in columns, SQL types, defaults, values', () => {
    const after = applied(
      empty,
      plan(
        empty,
        '공통표준도메인명,공통표준도메인그룹명,데이터타입,데이터길이,데이터소수점길이,기본값,허용값\n' +
          '명V100,명,VARCHAR,100,-,,\n' +
          '금액N15,금액,NUMERIC,15,2,0,\n' +
          '연월일D,날짜,DATE,8,-,CURRENT_DATE,\n' +
          '여부C1,여부,CHAR,1,,Y,"Y: 예\nN: 아니오"\n',
      ),
    );
    expect(domainsOf(after)).toMatchObject([
      { name: '명V100', category: '명', type: { base: 'string', length: 100 } },
      { type: { base: 'decimal', precision: 15, scale: 2 }, default: 0 },
      { type: { base: 'date' }, default: { expression: 'CURRENT_DATE' } },
      {
        default: 'Y',
        validValues: [
          { value: 'Y', meaning: '예' },
          { value: 'N', meaning: '아니오' },
        ],
      },
    ]);
    expect(
      plan(empty, '도메인명,타입\n가,varchar(\n나,\n').rows.map(
        (r) => r.message,
      ),
    ).toEqual([
      '타입을 읽지 못했습니다: varchar(. 예: varchar(100), decimal(12,2)',
      '타입이 비었습니다',
    ]);
  });

  test('a new type of a domain takes the DBMS types of the old one with it', () => {
    const after = applied(
      shop,
      plan(shop, '도메인명,타입\n번호,varchar(20)\n', true),
    );
    expect(domainsOf(after)[0]).toEqual({
      id: 'number',
      name: '번호',
      category: '번호',
      type: { base: 'string', length: 20 },
    });
  });

  test('items of one abbreviation, or none, get ids of their own', () => {
    const after = applied(
      empty,
      plan(empty, '단어명,약어\n고객,CUST\n거래처,CUST\n번호,\n!,\n?,\n'),
    );
    expect(wordsOf(after).map(({ id }) => id)).toEqual([
      'cust',
      'cust_2',
      'beonho',
      'word',
      'word_2',
    ]);
  });
});

test('a dictionary of a public standard: 4,000 words and 13,000 terms at once', () => {
  const words = Array.from(
    { length: 4000 },
    (_, k) => `단어${k},W${k},word ${k},Y,"뜻 ${'가'.repeat(40)}"`,
  );
  const terms = Array.from(
    { length: 13_000 },
    (_, k) =>
      `용어${k},단어${k % 4000} + 단어${(k * 7) % 4000},W${k % 4000}_W${(k * 7) % 4000},"뜻 ${'나'.repeat(60)}"`,
  );
  const sheets = [
    ...sheetsOf(utf8(`단어명,약어,영문명,분류어,정의\n${words.join('\n')}`)),
    ...sheetsOf(utf8(`용어명,단어 조합,물리명,정의\n${terms.join('\n')}`)),
  ];
  const made = planImport(empty, sheets, guessChoices(sheets), false);
  expect(made.counts).toMatchObject({ add: 17_000, error: 0 });
  expect(termsOf(applied(empty, made))).toHaveLength(13_000);
});

describe('리뷰에서 나온 것 (2026-12-26)', () => {
  const domain = (source: string, model = empty, overwrite = false) =>
    plan(model, source, overwrite);
  const withDomain = (type: object, more: object = {}) =>
    applied(empty, {
      rows: [],
      counts: { add: 0, update: 0, same: 0, skip: 0, error: 0 },
      command: {
        type: 'domain.create',
        id: 'd',
        name: '문구',
        dataType: type,
        ...more,
      } as never,
    });

  test('a length: with a thousands mark or a unit it is read, else the row is a problem', () => {
    for (const [length, now] of [
      ['"4,000"', 4000],
      ['4000 BYTE', 4000],
      ['100byte', 100],
    ] as const) {
      const [made] = domainsOf(
        applied(empty, domain(`도메인명,타입,길이\n명,varchar,${length}`)),
      );
      expect(made!.type).toEqual({ base: 'string', length: now });
    }
    for (const length of ['max', '20.5', '열']) {
      const { counts, command } = domain(
        `도메인명,타입,길이\n명,varchar,${length}`,
      );
      expect([length, counts.error, command]).toEqual([length, 1, null]);
    }
    const [date] = domainsOf(
      applied(empty, domain('도메인명,타입,길이\n일자,DATE,8')),
    );
    expect(date!.type).toEqual({ base: 'date' });
  });

  test('a length alone is one of the type it has', () => {
    const had = withDomain({ base: 'string', length: 20 });
    const [now] = domainsOf(
      applied(had, domain('도메인명,길이\n문구,50', had, true)),
    );
    expect(now!.type).toEqual({ base: 'string', length: 50 });
  });

  test('a dash says there is none', () => {
    const [made] = domainsOf(
      applied(
        empty,
        domain(
          '도메인명,데이터타입,데이터길이,허용값,기본값,도메인설명\na,VARCHAR,10,-,-,-',
        ),
      ),
    );
    expect(made).not.toHaveProperty('default');
    expect(made).not.toHaveProperty('validValues');
    expect(made).not.toHaveProperty('definition');
  });

  test('a DBMS name the format has not is the row’s problem alone', () => {
    const read = domain(
      '도메인명,타입,물리 타입\n가,varchar(10),\n나,int,sql_server: int',
    );
    expect(read.counts).toMatchObject({ add: 1, error: 1 });
    expect(domainsOf(applied(empty, read))).toHaveLength(1);
  });

  test('what would read as something else comes back as it was', () => {
    for (const more of [
      { default: { expression: "now() + interval '1 day'" } },
      { default: 'now()' },
      { default: '-' },
      { default: '1e-7' },
      { default: "it's" },
      {
        validValues: [
          { value: '09:00', meaning: '아침' },
          { value: "'a'" },
          { value: '-' },
        ],
      },
    ]) {
      const had = withDomain({ base: 'string', length: 50 }, more);
      const [back] = domainsOf(applied(empty, plan(empty, workbook(had))));
      expect(back).toMatchObject(more);
      expect(plan(had, workbook(had), true).command).toBeNull();
    }
  });

  test('words and terms of odd names come back; a name the words make stays theirs', () => {
    const had = applied(
      empty,
      plan(empty, '단어명,약어,동의어\nC+언어,CL,"""a, b"",c"\n번호,NO,\n'),
    );
    const ids = wordsOf(had).map(({ id }) => id);
    expect(wordsOf(had)[0]!.synonyms).toEqual(['a, b', 'c']);
    const full = applied(had, {
      rows: [],
      counts: { add: 0, update: 0, same: 0, skip: 0, error: 0 },
      command: { type: 'term.create', id: 't', name: '언어번호', words: ids },
    });
    const back = applied(empty, plan(empty, workbook(full)));
    expect(wordsOf(back)[0]!.synonyms).toEqual(['a, b', 'c']);
    const [term] = termsOf(back);
    expect(term!.words).toHaveLength(2);
    expect(term).not.toHaveProperty('physicalName');
  });

  test('a word named as two others, a number in powers, a value with a break', () => {
    const had = applied(empty, plan(empty, '단어명,약어\nA,A\nB,B\nA + B,AB'));
    const full = applied(had, {
      rows: [],
      counts: { add: 0, update: 0, same: 0, skip: 0, error: 0 },
      command: {
        type: 'term.create',
        id: 't',
        name: '셋째',
        words: [wordsOf(had)[2]!.id],
      },
    });
    const back = applied(empty, plan(empty, workbook(full)));
    expect(termsOf(back)[0]!.words).toEqual([wordsOf(back)[2]!.id]);
    const small = withDomain({ base: 'float' }, { default: 1e-7 });
    expect(
      domainsOf(applied(empty, plan(empty, workbook(small))))[0]!.default,
    ).toBe(1e-7);
    const broken = withDomain(
      { base: 'string' },
      { validValues: [{ value: 'A\n B' }] },
    );
    expect(plan(broken, workbook(broken), true).command).toBeNull();
  });

  test('two words over one named as both, and texts of several lines', () => {
    const words = applied(
      empty,
      plan(empty, '단어명,약어\nA,A\nB,B\nA + B,AB'),
    );
    const had = applied(words, {
      rows: [],
      counts: { add: 0, update: 0, same: 0, skip: 0, error: 0 },
      command: {
        type: 'term.create',
        id: 't',
        name: '셋째',
        words: [wordsOf(words)[2]!.id],
      },
    });
    const next = applied(had, plan(had, '용어명,단어 조합\n셋째,A + B', true));
    expect(termsOf(next)[0]!.words).toEqual(
      wordsOf(words)
        .slice(0, 2)
        .map(({ id }) => id),
    );

    const validValues = [
      { value: 'A', meaning: '정상 주문\n(결제 완료)' },
      { value: 'x\n y' },
      { value: "it's", meaning: "'따옴표'" },
      { value: '01', meaning: "'23년 이전" },
      { value: '02', meaning: "'24년 이후" },
    ];
    const several = withDomain({ base: 'string' }, { validValues });
    const [back] = domainsOf(applied(empty, plan(empty, workbook(several))));
    expect(back!.validValues).toEqual(validValues);
  });

  test('a scale of 0 under no length leaves the length of a text', () => {
    const had = withDomain({ base: 'string', length: 10 }, {});
    const { name } = domainsOf(had)[0]!;
    const read = plan(had, `도메인명,길이,소수점길이\n${name},,0`, true);
    expect(read.command).toBeNull();
  });

  test('meanings that start with an apostrophe stay values of their own', () => {
    const cell = "01: '23년 이전\n02: '24년 이후\n03: 기타";
    const read = plan(empty, `도메인명,타입,유효값\n가,string,"${cell}"`);
    expect(domainsOf(applied(empty, read))[0]!.validValues).toEqual([
      { value: '01', meaning: "'23년 이전" },
      { value: '02', meaning: "'24년 이후" },
      { value: '03', meaning: '기타' },
    ]);
  });

  test('commas in a text do not take the place of the tab under unknown heads', () => {
    expect(
      csvRows('업무용어\t업무설명\n고객\t물건을 사는 사람, 기업, 단체')[1]!
        .cells,
    ).toEqual(['고객', '물건을 사는 사람, 기업, 단체']);
  });

  test('a number the format does not hold is a text, and the others still go in', () => {
    const read = plan(
      empty,
      '도메인명,타입,기본값\n가,float,6.022e+23\n나,int,1',
    );
    expect(domainsOf(applied(empty, read))).toHaveLength(2);
  });

  test('a title over heads of another company: the tab is found', () => {
    expect(
      csvRows('전사 용어사전\n업무용어\t영문코드\n고객\tCUST')[1]!.cells,
    ).toEqual(['업무용어', '영문코드']);
  });

  test('more marks in a text than in the heads do not take their place', () => {
    expect(csvRows('단어명,정의\n고객,검색;수정;삭제;더')[1]!.cells).toEqual([
      '고객',
      '검색;수정;삭제;더',
    ]);
  });

  test('a title above the heads does not hide the separator; 영문명 is no physical name', () => {
    const sheets = sheetsOf(
      utf8('용어, 목록\n용어명\t영문명\t정의\n고객\tCustomer\t손님'),
    );
    const { term } = guessChoices(sheets);
    expect(term).toMatchObject({
      head: 2,
      columns: { name: 0, definition: 2 },
    });
    expect(term!.columns).not.toHaveProperty('physicalName');
  });

  test('the full size with domains and synonyms goes in at once', () => {
    const words = Array.from({ length: 4000 }, (_, k) => `단어${k},W${k}`);
    const terms = Array.from(
      { length: 13_000 },
      (_, k) =>
        `용어${k},단어${k % 4000} + 단어${(k + 1) % 4000} + 단어${(k + 2) % 4000},T${k},금액,뜻 ${k},다른${k}`,
    );
    const start = applied(empty, plan(empty, '도메인명,타입\n금액,int'));
    const one = applied(start, plan(start, `단어명,약어\n${words.join('\n')}`));
    const read = plan(
      one,
      `용어명,단어 조합,물리명,도메인,정의,동의어\n${terms.join('\n')}`,
    );
    expect(read.counts.add).toBe(13_000);
    expect(termsOf(applied(one, read))).toHaveLength(13_000);
  }, 30_000);
});
