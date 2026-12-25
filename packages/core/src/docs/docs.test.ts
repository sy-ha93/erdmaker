import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { importDdl } from '../ddl-import/import.js';
import { loadModel } from '../model/load.js';
import type { Model } from '../model/types.js';
import {
  SYNTHETIC_SEED,
  SYNTHETIC_TABLES,
  syntheticDdl,
  syntheticSchema,
} from '../testing/ddl-import/synthetic.js';
import { exampleFileSystem } from '../testing/example.js';
import { exportDocs } from './export.js';
import { docsTemplate } from './template.js';

const example = async () => (await loadModel(exampleFileSystem(), '')).model;

const partsOf = (bytes: Uint8Array) =>
  Object.fromEntries(
    Object.entries(unzipSync(bytes)).map(([path, part]) => [
      path,
      strFromU8(part),
    ]),
  );

const unescape = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

/** `A5` → its text or number, of the sheet at `path`. */
function cellsOf(bytes: Uint8Array, path = 'xl/worksheets/sheet1.xml') {
  const cells: Record<string, string | number> = {};
  for (const [, ref, inside] of partsOf(bytes)[path]!.matchAll(
    /<c r="([A-Z]+\d+)"[^>]*?(?:\/>|>([^]*?)<\/c>)/g,
  )) {
    const texts = [...(inside ?? '').matchAll(/<t[^>]*>([^]*?)<\/t>/g)];
    const formula = /<f>([^]*?)<\/f>/.exec(inside ?? '');
    const number = /<v>([^]*?)<\/v>/.exec(inside ?? '');
    if (formula) cells[ref!] = `=${unescape(formula[1]!)}`;
    else if (texts.length > 0) {
      cells[ref!] = unescape(texts.map(([, text]) => text).join(''));
    }
    else if (number) cells[ref!] = Number(number[1]);
  }
  return cells;
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL =
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** A template as Excel saves one: texts shared, one or more sheets. */
function template(
  sheets: Record<string, { rows: string; after?: string; table?: string }>,
  shared: string[] = [],
  workbookTail = '',
): Uint8Array {
  const names = Object.keys(sheets);
  const parts: Record<string, string> = {
    '[Content_Types].xml':
      '<Types><Override PartName="/xl/calcChain.xml" ContentType="x.calcChain+xml"/></Types>',
    '_rels/.rels': `<Relationships><Relationship Id="r1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${MAIN}"><sheets>${names.map((name, k) => `<sheet name="${name}" sheetId="${k + 1}" r:id="s${k + 1}"/>`).join('')}</sheets>${workbookTail}</workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${names.map((_, k) => `<Relationship Id="s${k + 1}" Type="${REL}/worksheet" Target="/xl/worksheets/sheet${k + 1}.xml"/>`).join('')}<Relationship Id="t" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/><Relationship Id="c" Type="${REL}/calcChain" Target="calcChain.xml"/></Relationships>`,
    'xl/sharedStrings.xml': `<sst>${shared.map((text) => (text.startsWith('<') ? `<si>${text}</si>` : `<si><t>${text}</t></si>`)).join('')}</sst>`,
    'xl/calcChain.xml': '<calcChain/>',
  };
  names.forEach((name, k) => {
    const { rows, after = '', table } = sheets[name]!;
    parts[`xl/worksheets/sheet${k + 1}.xml`] =
      `<worksheet xmlns="${MAIN}"><dimension ref="A1:C9"/><sheetData>${rows}</sheetData>${after}</worksheet>`;
    if (table === undefined) return;
    parts[`xl/worksheets/_rels/sheet${k + 1}.xml.rels`] =
      `<Relationships><Relationship Id="r1" Type="${REL}/table" Target="../tables/table1.xml"/></Relationships>`;
    parts['xl/tables/table1.xml'] = table;
  });
  return zipSync(
    Object.fromEntries(
      Object.entries(parts).map(([path, xml]) => [path, strToU8(xml)]),
    ),
  );
}

describe('엑셀 산출물 (F15)', () => {
  test('the example: the four documents, their rows and values', async () => {
    const { bytes, problems, counts } = exportDocs(await example(), {
      date: '2026-12-24',
    });
    expect(problems).toEqual([]);
    expect(counts).toEqual({
      tables: 10,
      columns: 35,
      indexes: 4,
      entities: 9,
      terms: 4,
      words: 5,
      domains: 8,
    });
    const tables = cellsOf(bytes!);
    expect(tables.A1).toBe('테이블 정의서');
    expect(tables.A2).toBe('쇼핑몰 · 테이블 10개 2026-12-24');
    expect([tables.A5, tables.D5, tables.E5, tables.F5]).toEqual([
      1,
      'ADDRESS',
      '주소',
      4,
    ]);
    expect(tables.D14).toBe('TAG');
    expect(tables.A15).toBeUndefined();
    const columns = cellsOf(bytes!, 'xl/worksheets/sheet2.xml');
    // ADDRESS.CUST_NO: the second row.
    expect(
      ['A', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].map(
        (column) => columns[`${column}6`],
      ),
    ).toEqual([
      2,
      'ADDRESS',
      '주소',
      2,
      'CUST_NO',
      '고객번호',
      'bigint',
      'N',
      'FK',
      'CUSTOMER.CUST_NO',
    ]);
    // U-19
    const indexes = cellsOf(bytes!, 'xl/worksheets/sheet3.xml');
    const at = Object.keys(indexes).find(
      (cell) => indexes[cell] === 'IX_ORDERS_CUST_DTM',
    )!;
    expect(
      ['C', 'D', 'F', 'G', 'H'].map((column) => indexes[column + at.slice(1)]),
    ).toEqual([
      'ORDERS',
      '주문',
      undefined,
      'CUST_NO, ORD_DTM',
      '고객번호, 주문일시',
    ]);
    const terms = cellsOf(bytes!, 'xl/worksheets/sheet5.xml');
    expect(terms.D8).toBe('주문 + 일시');
    const sheet = partsOf(bytes!)['xl/worksheets/sheet2.xml']!;
    expect(sheet).toContain('<autoFilter ref="A4:P39"/>');
    expect(partsOf(bytes!)['xl/workbook.xml']).toContain(
      "'컬럼 정의서'!$A$4:$P$39",
    );
  });

  test('the same model gives the same bytes', async () => {
    const model = await example();
    expect(exportDocs(model).bytes).toEqual(exportDocs(model).bytes);
    expect(docsTemplate()).toEqual(docsTemplate());
  });

  test('363 tables: every table and column has its row', () => {
    const schema = syntheticSchema(SYNTHETIC_SEED, SYNTHETIC_TABLES);
    const { model, counts } = importDdl(
      syntheticDdl(schema, 'postgresql'),
      'postgresql',
    );
    const docs = exportDocs(model!);
    expect(docs.counts.tables).toBe(363);
    expect(docs.counts.columns).toBe(counts.attributes);
    const rows = (sheet: number) =>
      partsOf(docs.bytes!)[`xl/worksheets/sheet${sheet}.xml`]!.match(/<row /g)!
        .length;
    // The title, the line under it and the heads.
    expect(rows(1)).toBe(363 + 3);
    expect(rows(2)).toBe(counts.attributes + 3);
  });

  test('a model the DDL export refuses still has its documents', async () => {
    const model = structuredClone(await example()) as Model;
    const { data } = model.entities.find(({ data }) => data.id === 'tag')!;
    delete data.attributes[0]!.domain;
    delete data.attributes[0]!.type;
    expect(exportDocs(model).problems).toEqual([]);
  });

  test('texts Excel or XML would read otherwise', async () => {
    const model = structuredClone(await example()) as Model;
    const { data } = model.entities.find(({ data }) => data.id === 'address')!;
    data.name = '=1+1 <&> "q" _x0041_ \u0001';
    data.definition = 'ㄱ'.repeat(40_000);
    const cells = cellsOf(exportDocs(model).bytes!);
    // A text cell, not a formula; `_x0001_` is Excel's own way to write it.
    expect(cells.E5).toBe('=1+1 <&> "q" _x005F_x0041_ _x0001_');
    expect(cells.G5).toHaveLength(32_767);
  });
});

describe('서식 템플릿 (F15)', () => {
  test('styles, merged cells, filters, tables, names and formulas follow the rows', async () => {
    const bytes = template(
      {
        표지: {
          rows: `<row r="1"><c r="A1"><f>COUNTA('목록'!B3:B3)</f><v>1</v></c></row>`,
        },
        목록: {
          rows:
            `<row r="1"><c r="A1" s="7" t="s"><v>0</v></c></row>` +
            `<row r="2"><c r="A2" t="s"><v>4</v></c></row>` +
            `<row r="3" ht="99"><c r="A3" s="3" t="s"><v>1</v></c><c r="B3" s="4" t="s"><v>2</v></c><c r="C3"><f>A3*2</f><v>0</v></c></row>` +
            `<row r="4" ht="20" customHeight="1"><c r="A4" t="s"><v>3</v></c><c r="B4" s="9"/></row>` +
            `<row r="6"><c r="A6" t="s"><v>4</v></c><c r="C6"><f>SUM(C3:C3)&amp;"C3"</f></c></row>`,
          after:
            `<autoFilter ref="A2:C3"/><mergeCells count="3"><mergeCell ref="A1:C1"/><mergeCell ref="A4:B4"/><mergeCell ref="A6:B6"/></mergeCells>` +
            `<conditionalFormatting sqref="A3:A3 C6"><cfRule/></conditionalFormatting>`,
          table: `<table ref="A2:C3"><autoFilter ref="A2:C3"/></table>`,
        },
      },
      [
        '{{model.name}} 목록',
        '{{word.no}}',
        '<r><t>{{word.</t></r><r><rPr><b/></rPr><t>name}} (약어 {{word.abbreviation}})</t></r>',
        '{{ word.definition }}',
        '그대로 &lt;둔다&gt;',
      ],
      `<definedNames><definedName name="_xlnm.Print_Area">목록!$A$1:$C$6</definedName></definedNames><calcPr calcId="1"/>`,
    );
    const { bytes: filled, problems } = exportDocs(await example(), {
      template: bytes,
    });
    expect(problems).toEqual([]);
    const parts = partsOf(filled!);
    const xml = parts['xl/worksheets/sheet2.xml']!;
    const cells = cellsOf(filled!, 'xl/worksheets/sheet2.xml');
    // Five words of two rows each: 3 to 12, and row 6 is now row 14.
    expect(cells.A1).toBe('쇼핑몰 목록');
    expect([cells.A3, cells.A5, cells.A11]).toEqual([1, 2, 5]);
    expect(cells.B11).toBe('일시 (약어 DTM)');
    expect([cells.C3, cells.C11]).toEqual(['=A3*2', '=A11*2']);
    expect(cells.C14).toBe('=SUM(C3:C11)&"C3"');
    expect(xml).toContain('<c r="A14" t="s"><v>4</v></c>');
    expect(xml).toContain('<c r="A5" s="3"><v>2</v></c>');
    expect(xml).toContain('<c r="B12" s="9"/>');
    expect(xml).toContain('<row r="5">');
    expect(xml).toContain('<row r="6" ht="20" customHeight="1">');
    expect(xml).toContain('<autoFilter ref="A2:C11"/>');
    expect(xml).toContain('sqref="A3:A11 C14"');
    expect(xml).toContain(
      '<mergeCells count="7"><mergeCell ref="A1:C1"/><mergeCell ref="A4:B4"/><mergeCell ref="A6:B6"/>',
    );
    expect(xml).toContain('<mergeCell ref="A12:B12"/><mergeCell ref="A14:B14"/>');
    expect(parts['xl/tables/table1.xml']).toContain('<table ref="A2:C11">');
    expect(cellsOf(filled!).A1).toBe("=COUNTA('목록'!B3:B11)");
    expect(parts['xl/workbook.xml']).toContain('목록!$A$1:$C$14');
    expect(parts['xl/workbook.xml']).toContain(
      '<calcPr calcId="1" fullCalcOnLoad="1"/>',
    );
    expect(parts['xl/calcChain.xml']).toBeUndefined();
    expect(parts['[Content_Types].xml']).not.toContain('calcChain');
  });

  test('fonts inside a cell, columns of a table and the cells a rule names', async () => {
    const bytes = template(
      {
        목록: {
          rows:
            `<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3"><f>SUM(점수[F6],'x'!A1,점수[[#All],[F6]])+B6</f></c></row>` +
            `<row r="6"><c r="B6"><v>1</v></c></row>`,
          after:
            `<conditionalFormatting sqref="A3"><cfRule><formula>A3&gt;$B$6</formula></cfRule></conditionalFormatting>` +
            `<dataValidations><dataValidation sqref="A3"><formula1>$B$6</formula1></dataValidation></dataValidations>`,
        },
      },
      [
        '<r><rPr><b/></rPr><t>단어: </t></r><r><rPr><i/></rPr><t>{{word.na</t></r><r><t>me}} 끝</t></r>',
      ],
    );
    const { bytes: filled } = exportDocs(await example(), { template: bytes });
    const xml = partsOf(filled!)['xl/worksheets/sheet1.xml']!;
    // Five words: 3 to 7, and row 6 is now row 10.
    expect(cellsOf(filled!).A7).toBe('단어: 일시 끝');
    expect(xml).toContain(
      '<r><rPr><b/></rPr><t xml:space="preserve">단어: </t></r><r><rPr><i/></rPr><t xml:space="preserve">일시</t></r><r><t xml:space="preserve"> 끝</t></r>',
    );
    expect(cellsOf(filled!).B3).toBe(
      "=SUM(점수[F6],'x'!A1,점수[[#All],[F6]])+B10",
    );
    expect(xml).toContain('<formula>A3&gt;$B$10</formula>');
    expect(xml).toContain('<formula1>$B$10</formula1>');
    expect(xml).toContain('sqref="A3:A7"');
  });

  test('a list with nothing in it keeps one empty row', async () => {
    const model = structuredClone(await example()) as Model;
    model.dictionaries = [];
    const cells = cellsOf(
      exportDocs(model).bytes!,
      'xl/worksheets/sheet5.xml',
    );
    expect(cells.B4).toBe('용어명');
    expect(cells.B5).toBeUndefined();
  });

  test('what cannot be filled is told with its cell, and nothing is made', async () => {
    const model = await example();
    const { bytes, problems } = exportDocs(model, {
      template: template(
        {
          가: {
            rows:
              `<row r="1"><c r="B1" t="s"><v>0</v></c></row>` +
              `<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c></row>` +
              `<row r="5"><c r="A5"><f t="shared" si="0"/></c></row>`,
          },
        },
        ['{{table.nam}}', '{{table.name}}', '{{word.name}}'],
      ),
    });
    expect(bytes).toBeUndefined();
    expect(problems.map(({ sheet, cell }) => [sheet, cell])).toEqual([
      ['가', 'B1'],
      ['가', 'A3'],
      ['가', 'A5'],
    ]);
    const only = (file: Uint8Array) =>
      exportDocs(model, { template: file }).problems.map(
        ({ message }) => message,
      );
    expect(only(strToU8('not a zip'))).toEqual([
      'the template is not an .xlsx file',
    ]);
    expect(only(zipSync({ 'a.txt': strToU8('x') }))).toEqual([
      'the template is not an .xlsx file',
    ]);
    expect(only(template({ 가: { rows: '' } }))).toEqual([
      'the template has no {{…}} to fill',
    ]);
  });
});
