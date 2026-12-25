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
  exportDocs(model, { template: docsTemplate('dictionary') }).bytes!;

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
